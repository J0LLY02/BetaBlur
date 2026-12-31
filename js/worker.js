// Does all the heavy work off the main thread, one frame at a time.
import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output,
  Quality, StreamTarget, VideoSampleSink, canEncodeAudio, canEncodeVideo,
} from '../lib/mediabunny/mediabunny.min.mjs';
import { createBodyFinder, createGpuReader, createKeeper, mendBodies, sameLook } from './body.js';
import { LOOKAHEAD, isWhole, makeBrushes, makePlan, needsEyes, paintFrame, planKey, settled } from './covers.js';
import { createCrew, crewSize, shareLooks } from './crew.js';
import { createDetector } from './detector.js';
import { device } from './device.js';
import { findDoubts } from './doubts.js';
import { createPool, ghostLooks } from './ghostlooks.js';
import { begun, clearOldParts, forgetParts, makeLong } from './long.js';
import { makePmv } from './join.js';
import { FOLLOW, followMark, outlineDrawing, outlineTap } from './marks.js';
import { startScan } from './scan.js';

const MAX_SECONDS = 90;
const OUT_DIR = 'finished';
let detector = null;
let crew = null; // helpers, for phones without a usable graphics chip
let bodyFinder = null;
let stopping = false;
let making = 0; // clips being made, or about to be
let conversion = null;
let hidden = false; // is the page in the background now?
let wasHidden = false; // has it been, since this clip started?
let onVisible = null;
let away = 0; // ms the page was not on screen while the clip was being made
let left = null; // since when it has not been
let clock = {}; // where the time went for the clip being made, in ms
const spent = (name, since) => { clock[name] = (clock[name] || 0) + performance.now() - since; };
const scans = new Map(); // clip id -> what was seen in it, so exporting again is quick
const saved = new Map(); // clip id -> name of its finished file

// Tell the encoder the real frame rate. Without it, 60 fps clips come out at
// about twice the size they should.
let frameRate;
const configure = self.VideoEncoder?.prototype.configure;
if (configure) {
  VideoEncoder.prototype.configure = function (c) {
    return configure.call(this, { ...c, framerate: c.framerate ?? frameRate });
  };
}

class UserError extends Error {
  constructor(message) { super(message); this.friendly = true; }
}
class Stopped extends Error {}
class GraphicsLost extends Error {}
class Replanned extends Error {}
const checkStop = () => { if (stopping) throw new Stopped('Stopped'); };

async function open(file, anyLength = false) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let track;
  try {
    track = await input.getPrimaryVideoTrack();
  } catch (e) {
    throw new UserError(`This file could not be read as a video. (${e?.message || e})`);
  }
  if (!track) throw new UserError('There is no video in this file.');
  const audio = await input.getPrimaryAudioTrack();
  const duration = await track.computeDuration();
  const info = {
    codec: await track.getCodec(),
    width: await track.getDisplayWidth(),
    height: await track.getDisplayHeight(),
    rotation: await track.getRotation(),
    duration,
    audio: audio ? await audio.getCodec() || 'unknown' : null,
  };
  if (duration > MAX_SECONDS + 1 && !anyLength) {
    throw new UserError(`This clip is ${Math.round(duration)} seconds long. The limit is ${MAX_SECONDS}. Tap Trim to pick the part you want.`);
  }
  if (!(await track.canDecode())) {
    throw new UserError(`Chrome on this ${device} cannot play this kind of video (${info.codec || 'unknown type'}).`);
  }
  return { input, track, audio, info };
}

let loading = null;
let modelReport = () => {}; // whoever is waiting for the detector now
async function getDetector(report = () => {}) {
  modelReport = report;
  loading ??= createDetector({ onProgress: (p) => modelReport('model', p), helped: crew !== false && crewSize() > 0 });
  try {
    detector = await loading;
  } catch (e) {
    loading = null;
    throw e;
  }
  if (detector.kind === 'wasm') getCrew();
  return detector;
}
function getCrew() {
  if (crew === null && crewSize()) crew = createCrew(crewSize(), (p) => modelReport('model', p));
  return crew || null;
}
/** Carries on without helpers. */
function dropCrew() {
  crew?.end();
  crew = false;
}

/** What is in a clip: from before, under way, or started now. */
async function scanFor(id, file, eyes, report, long = null) {
  const old = scans.get(id);
  if (old && !long && !old.failed && !old.cancelled && (old.eyes || !eyes)) return old;
  old?.cancel();
  await old?.settled;
  report?.('model', 0);
  const det = await getDetector(report);
  const crew = det.kind === 'wasm' ? getCrew() : null;
  const team = crew && shareLooks(crew, det);
  const scan = startScan({
    file, eyes, open: long ? (f) => open(f, true) : open, ...long,
    detect: team ? (sample) => team.look(sample, eyes) : (sample) => det.detect(sample, eyes),
    together: team ? team.size : 1,
  });
  scan.shared = team;
  scans.set(id, scan);
  return scan;
}

// Clips are looked through as soon as they are picked, one at a time, and only
// while nothing else needs the detector.
let early = [];
let holds = 0;
let turn = Promise.resolve(); // starting and pausing scans happen in order
const inTurn = (fn) => {
  const job = turn.then(fn);
  turn = job.catch(() => {});
  return job;
};
let looking = false;
async function lookEarly() {
  if (looking) return;
  looking = true;
  try {
    while (early.length && !holds) {
      let m;
      const scan = await inTurn(() => {
        m = holds ? null : early.shift();
        return m && scanFor(m.id, m.file, m.eyes);
      }).catch(() => null); // if it matters it will fail again, and be reported, when asked for
      await scan?.settled;
      if (scan?.done && isWhole(m.style) && !holds && scans.get(m.id) === scan && [...scans.values()].filter((s) => s.looks).length < 2) await bodiesFor(m.file, scan, m.style).catch(() => {});
    }
  } finally {
    looking = false;
  }
}
/** Outlines for a whole-body style: from before, under way, or started now. */
async function bodiesFor(file, scan, style, report = () => {}) {
  if (scan.body?.cancelled) await stopBodies(scan);
  if (scan.looks?.[style]) return undefined;
  if (scan.body && scan.body.style === style) { scan.body.report = report; return scan.body.job; }
  const body = { style, report, cancelled: false };
  scan.body = body;
  body.job = (style === 'glass' ? findGlass : findBodies)(file, scan, (s, p) => body.report(s, p), () => { if (body.cancelled) throw new Error('Outlines cancelled'); })
    .finally(() => { if (scan.body === body) scan.body = null; });
  return body.job;
}
async function stopBodies(scan) {
  if (!scan.body) return false;
  scan.body.cancelled = true;
  await scan.body.job.catch(() => {});
  return true;
}
/** Has the detector to itself. A scan of `id` may carry on. */
async function alone(id, fn, style = null) {
  holds++;
  try {
    await inTurn(async () => {
      for (const [other, scan] of scans) {
        if (scan.body && !(other === id && scan.body.style === style)) {
          const was = scan.body.style;
          await stopBodies(scan);
          if (other !== id) early.unshift({ id: other, file: scan.file, eyes: scan.eyes, style: was });
        }
        if (other === id || scan.done || scan.failed) continue;
        scan.cancel();
        await scan.settled;
        if (scans.get(other) === scan) scans.delete(other);
        early.unshift({ id: other, file: scan.file, eyes: scan.eyes });
      }
    });
    return await fn();
  } finally {
    holds--;
    lookEarly();
  }
}

let chip = null; // the outline model on the graphics chip: a promise, or false if it is no good
let chipGood = false; // its answers have been checked against the main chip's
/** `main(px)` is asked once, to check it. */
async function chipReader(main) {
  if (chip === false) throw new Error('Not usable');
  chip ??= createGpuReader();
  try {
    const read = await chip;
    return async (px) => {
      let seen;
      try {
        seen = await read(px);
      } catch (e) {
        chip = null; // taken away: try again for the next clip
        throw e;
      }
      if (!chipGood) {
        if (!sameLook(seen, await main(px))) {
          chip = false;
          throw new Error('It gave wrong outlines');
        }
        chipGood = true;
      }
      return seen;
    };
  } catch (e) {
    chip = false;
    throw e;
  }
}
let helpless = false; // extra helpers failed here: do without
/** Outlines for Glass: the graphics chip and the main chip's helpers all look at once. */
async function findGlass(file, data, report, check, range = undefined) {
  report('body', 0);
  const began = performance.now();
  const det = await getDetector();
  const pool = createPool();
  let trouble = det.gpuWorks ? '' : 'not usable'; // with the graphics chip
  const own = async () => { bodyFinder ??= await createBodyFinder(det.kind === 'webgpu'); return bodyFinder; };
  // On phones where the graphics chip does the rest, helpers are only here for this.
  let extra = null;
  let team = null;
  if (det.kind !== 'webgpu') team = getCrew();
  else if (crewSize() && !helpless) team = extra = createCrew(crewSize(), () => {}, 'outlines');
  let opened = null;
  try {
    if (team) {
      for (let i = 0; i < team.size; i++) pool.add('main chip', (px) => team.read(px));
      // It may be the quicker one here even if it was not at finding parts.
      if (det.gpuWorks) chipReader((px) => team.read(px)).then((read) => pool.add('graphics chip', read, true), (e) => { trouble = String(e?.message || e).slice(0, 150); });
    } else {
      const finder = await own();
      pool.add(finder.kind === 'webgpu' ? 'graphics chip' : 'main chip', (px) => finder.read(px));
    }
    opened = await open(file, !!range);
    const { followed, ...looks } = await ghostLooks({ ...opened, data, pool, check, range, progress: (p) => report('body', p) });
    const who = Object.entries(pool.stats).map(([name, { n, ms }]) => `${name} ${n} at ${Math.round(ms / n)} ms`);
    trouble ||= pool.trouble;
    const busy = Object.values(pool.stats).reduce((sum, s) => sum + s.ms, 0) / ((performance.now() - began) * Math.max(1, team ? team.size + ('graphics chip' in pool.stats ? 1 : 0) : 1));
    looks.note = `${[...who, `worked out ${followed}`, `helpers busy ${Math.round(busy * 100)}%`, looks.room ? 'still camera' : 'moving camera', ...(trouble ? [`graphics chip: ${trouble}`] : [])].join(', ')}, ${((performance.now() - began) / 1000).toFixed(1)} s`;
    (data.looks ??= {}).glass = looks;
  } catch (e) {
    check();
    if (!extra) throw e;
    helpless = true;
    extra.end();
    extra = null;
    await findGlass(file, data, report, check, range);
  } finally {
    opened?.input.dispose();
    extra?.end();
  }
}

/** Outlines everyone for the whole-body style, about 12 times a second. */
async function findBodies(file, data, report, check, range = [0, Infinity]) {
  report('body', 0);
  const det = await getDetector();
  // The graphics chip may win at one model and lose at the other.
  if (det.kind === 'webgpu' || !getCrew()) bodyFinder ??= await createBodyFinder(det.kind === 'webgpu', (p) => report('body', p * 0.1));
  const team = bodyFinder?.kind === 'webgpu' ? null : getCrew();
  if (!team) bodyFinder ??= await createBodyFinder(false);
  const infer = team ? (sample) => team.look(sample, { body: true }) : (sample) => bodyFinder.infer(sample);
  const { input, track, audio, info } = await open(file, range[0] > 0 || range[1] < Infinity);
  const ends = Math.min(range[1], info.duration);
  let tail = null;
  try {
    const first = Math.max(range[0], await input.getFirstTimestamp(audio ? [track, audio] : [track]));
    const every = Math.max(1, Math.round(data.fps / 12));
    const keep = createKeeper(info.width, info.height);
    const frames = settled(data.frames);
    const bodies = [];
    const under = []; // frames being looked at, oldest first
    let near = 0;
    const settle = async () => {
      const { t, seen } = under.shift();
      const raw = await seen;
      while (near < data.frames.length - 1 && Math.abs(data.frames[near + 1].t - t) <= Math.abs(data.frames[near].t - t)) near++;
      bodies.push({ t, ...keep(raw, frames[near].dets) });
      report('body', 0.1 + 0.9 * Math.min(1, (t - range[0]) / (ends - range[0])));
    };
    const look = async (sample, t) => {
      const seen = infer(sample);
      seen.catch(() => {}); // reported when its turn comes
      under.push({ t, seen });
      if (under.length >= (team ? team.size : 1)) await settle();
    };
    let n = 0;
    for await (const sample of new VideoSampleSink(track).samples(first, range[1])) {
      try {
        check();
        const t = Math.max(first, sample.timestamp);
        tail?.close();
        tail = null;
        if (n++ % every === 0) await look(sample, t);
        else tail = sample.clone();
      } finally {
        sample.close();
      }
    }
    if (tail) await look(tail, Math.max(first, tail.timestamp));
    while (under.length) await settle();
    (data.looks ??= {}).solid = { bodies: mendBodies(bodies) };
  } finally {
    tail?.close();
    input.dispose();
  }
}

/** Follows the outlines drawn by hand through the clip, both ways from where they were drawn. */
async function followMarks(file, data, marks, report) {
  const todo = marks.filter((m) => m.mask && !m.path);
  if (!todo.length) return;
  report('follow', 0);
  const { input, track, audio, info } = await open(file);
  try {
    const k = FOLLOW / Math.max(info.width, info.height);
    const w = Math.max(16, Math.round(info.width * k));
    const h = Math.max(16, Math.round(info.height * k));
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true, alpha: false });
    ctx.imageSmoothingQuality = 'medium';
    const first = Math.max(0, await input.getFirstTimestamp(audio ? [track, audio] : [track]));
    const every = Math.max(1, Math.round(data.fps / 15));
    const frames = [];
    let n = 0;
    for await (const sample of new VideoSampleSink(track).samples(first)) {
      try {
        checkStop();
        const t = Math.max(first, sample.timestamp);
        if (n++ % every === 0 || todo.some((m) => Math.abs(m.at - t) < 1.1 / data.fps)) {
          sample.draw(ctx, 0, 0, w, h);
          const px = ctx.getImageData(0, 0, w, h).data;
          const grey = new Uint8Array(w * h);
          for (let i = 0; i < grey.length; i++) grey[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
          frames.push({ t, grey });
        }
        report('follow', 0.4 * Math.min(1, t / info.duration));
      } finally {
        sample.close();
      }
    }
    let done = 0;
    for (const m of todo) {
      m.path = await followMark(m, frames, w, h, async () => {
        report('follow', 0.4 + 0.6 * Math.min(1, ++done / (frames.length * todo.length)));
        if (done % 10 === 0) await new Promise((r) => setTimeout(r)); // so Stop is heard
        checkStop();
      });
    }
  } finally {
    input.dispose();
  }
}

async function outline({ id, picture, points, tap, grow }) {
  try {
    const mask = tap
      ? await outlineTap(picture, points[0], grow)
      : outlineDrawing(picture, points, grow);
    postMessage({ type: 'outlined', id, mask });
  } catch (e) {
    postMessage({ type: 'outlined', id, mask: null, error: describe(e, 'outlining') });
  } finally {
    picture.close();
  }
}

async function followOne({ id, clip, file, mark }) {
  let sent = 0;
  if (!making) stopping = false;
  try {
    await (making ? (_, fn) => fn() : alone)(clip, () => followMarks(file, { fps: scans.get(clip)?.fps || 30 }, [mark], (_, p) => {
      if (performance.now() - sent < 100) return;
      sent = performance.now();
      postMessage({ type: 'following', id, p });
    }));
    postMessage({ type: 'outlined', id, path: mark.path });
  } catch (e) {
    postMessage({ type: 'outlined', id, error: describe(e, 'following') });
  }
}

/** Is there nothing much to see in it? */
function isBlank(canvas) {
  const small = new OffscreenCanvas(16, 16).getContext('2d', { willReadFrequently: true });
  small.drawImage(canvas, 0, 0, 16, 16);
  const px = small.getImageData(0, 0, 16, 16).data;
  let low = 255;
  let high = 0;
  for (let i = 0; i < px.length; i += 4) { const v = (px[i] + px[i + 1] + px[i + 2]) / 3; low = Math.min(low, v); high = Math.max(high, v); }
  return high - low < 40;
}
/** A small picture from a clip, to tell it from the others. Without one, its name has to do. */
async function pictureOf({ id, file }) {
  let input;
  let picture = null;
  try {
    const clip = await open(file, true);
    ({ input } = clip);
    const first = await input.getFirstTimestamp([clip.track]);
    const sink = new CanvasSink(clip.track, { width: 216, height: 288, fit: 'cover', poolSize: 1 });
    for (const share of [0.3, 0.6, 0.1]) { // some parts are black
      const seen = await sink.getCanvas(first + clip.info.duration * share);
      if (!seen) continue;
      picture = await seen.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
      if (!isBlank(seen.canvas)) break;
    }
  } catch { /* its name has to do */ } finally {
    input?.dispose();
  }
  postMessage({ type: 'picture', id, picture });
}

async function makeTarget(id) {
  // Write to private on-device storage as we go, to keep memory use low.
  const name = `${id}-${Date.now()}.mp4`;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OUT_DIR, { create: true });
    const handle = await dir.getFileHandle(name, { create: true });
    const stream = await handle.createWritable();
    return {
      target: new StreamTarget(stream, { chunked: true, chunkSize: 4 * 1024 * 1024 }),
      result: () => handle.getFile(),
      discard: () => dir.removeEntry(name).catch(() => {}),
      done: async () => {
        const old = saved.get(id);
        saved.set(id, name);
        if (old) await dir.removeEntry(old).catch(() => {});
      },
    };
  } catch {
    const target = new BufferTarget();
    return {
      target,
      result: async () => new Blob([target.buffer], { type: 'video/mp4' }),
      discard: async () => {},
      done: async () => {},
    };
  }
}

/** Bitrate that keeps the look of the original when written as H.264. */
function pickBitrate({ bitrate, info, fps }) {
  const modern = info.codec === 'avc' ? 1.5 : 2; // newer formats need less data than H.264
  const least = info.width * info.height * Math.min(fps, 60) * 0.05;
  return Math.round(Math.min(80e6, Math.max(least, (bitrate || 0) * modern, 1e6)));
}

/** Uses Chrome's own AAC maker if it has one, otherwise the one in this repo. */
async function aacReady() {
  if (await canEncodeAudio('aac')) return true;
  try {
    const at = new URL('../lib/aac-encoder/', import.meta.url).href;
    globalThis[Symbol.for('@mediabunny/aac-encoder:workerUrl')] = `${at}mediabunny-aac-encoder.worker.js`;
    (await import(`${at}mediabunny-aac-encoder.min.mjs`)).registerAacEncoder();
    return await canEncodeAudio('aac');
  } catch {
    return false; // the original sound is copied instead
  }
}

const AHEAD = LOOKAHEAD + 0.75; // plan this much further than needed, so plans last a while

/** `data` may still be being looked through: covers are then planned as it goes. */
async function exportClip(id, file, data, settings, manual, report, careful, stage = 'export') {
  const hardwareAcceleration = careful ? 'prefer-software' : 'no-preference';
  // Slower, but cannot be taken away when the page is in the background.
  const willReadFrequently = careful;
  const { input, track, info } = await open(file);
  const out = await makeTarget(id);
  let finished = false;
  let brushes;
  try {
    let plan;
    let good = -Infinity; // the plan is sure up to here
    const planned = data.done ? null : []; // [time, what was covered], checked at the end
    const planTo = async (t) => {
      if (t <= good) return;
      if (!data.done) await data.until(t + AHEAD);
      good = data.horizon - LOOKAHEAD;
      plan = makePlan(data.seen(), settings);
      if (isWhole(settings.style)) Object.assign(plan, data.looks[settings.style]);
    };
    const waited = performance.now();
    await planTo(data.t0);
    if (planned) spent('finding', waited); // the first few seconds of the clip
    const total = data.done ? data.count : Math.max(1, Math.round(info.duration * data.fps));
    const W = Math.ceil(info.width / 2) * 2;
    const H = Math.ceil(info.height / 2) * 2;
    frameRate = Math.round(data.fps);
    const quality = new Quality({ bitrate: pickBitrate(data) });
    if (!(await canEncodeVideo('avc', { width: W, height: H, quality, hardwareAcceleration }))) {
      throw new UserError(`Chrome on this ${device} cannot save video at this size (${W} x ${H}). Make a smaller copy in your gallery app, then try again.`);
    }
    const canvas = new OffscreenCanvas(W, H);
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently });
    brushes = makeBrushes({ willReadFrequently });
    let count = 0;
    let covered = 0;
    let shift = null;

    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: out.target });
    // AAC and MP3 are copied untouched. Other kinds of sound often play silently
    // in galleries and chat apps, so turn those into AAC where possible.
    const plays = [null, 'aac', 'mp3'].includes(info.audio);
    const convert = !plays && await (await input.getPrimaryAudioTrack()).canDecode() && await aacReady();
    const audio = convert ? { codec: 'aac', quality: new Quality({ bitrate: 192000 }) } : {};
    conversion = await Conversion.init({
      audio,
      input,
      output,
      tags: {}, // leave out details such as where the clip was filmed
      video: (t) => (t.id !== track.id ? { discard: true } : {
        codec: 'avc',
        quality,
        keyFrameInterval: 2,
        forceTranscode: true,
        hardwareAcceleration,
        processedWidth: W,
        processedHeight: H,
        process: async (sample) => {
          shift ??= sample.timestamp - data.t0;
          const time = sample.timestamp - shift;
          const asked = performance.now();
          await planTo(time);
          spent('waiting', asked);
          checkStop();
          const began = performance.now();
          planned?.push([time, planKey(plan, time, settings)]);
          sample.draw(ctx, 0, 0, W, H);
          try {
            if (paintFrame(ctx, W, H, plan, manual, time, settings, brushes)) covered++;
          } catch (e) {
            if (e.noGlass && !hidden) throw new UserError(`This ${device} cannot make the Glass style. Pick another cover style in Settings.`);
            throw e;
          }
          // Never let through a frame whose covers may not have been painted.
          if ([ctx, ...Object.values(brushes)].some((c) => c?.isContextLost?.())) {
            throw new GraphicsLost('The graphics chip was taken away while painting');
          }
          spent('painting', began);
          count++;
          report(stage, Math.min(1, count / total));
          return canvas;
        },
      }),
    });
    const lost = conversion.discardedTracks.filter((d) => d.reason !== 'discarded_by_user');
    if (lost.some((d) => d.track.type === 'video')) {
      throw new UserError(`This video could not be converted (${lost.map((d) => d.reason).join(', ')}).`);
    }
    checkStop();
    const began = performance.now();
    if (data.shared) data.shared.saving = true;
    try { await conversion.execute(); } finally { if (data.shared) data.shared.saving = false; }
    spent('saving', began);
    checkStop();
    if (planned) {
      await data.finished;
      plan = makePlan(data.frames, settings);
      // Something seen later can change what an earlier cover should have been.
      if (planned.some(([t, key]) => planKey(plan, t, settings) !== key)) throw new Replanned('A later part changed an earlier cover');
    }
    // Covers are timed from the first pass, so both passes must agree.
    if (count !== data.count) {
      throw new Error(`Frame count changed between passes (${data.count} then ${count})`);
    }
    const result = await out.result();
    finished = true;
    await out.done();
    return {
      file: result,
      covered,
      count,
      tracks: plan.tracks.length,
      plan,
      doubts: findDoubts(data.done ? data.frames : [], plan, settings, manual),
      paths: manual.map((m) => m.path || null),
      soundOdd: !plays && !convert,
      soundLost: info.audio !== null && lost.some((d) => d.track.type === 'audio'),
      info,
    };
  } finally {
    conversion = null;
    brushes?.glass?.end();
    if (!finished) {
      await out.discard();
    }
    input.dispose();
  }
}

/** Cuts out one part. The picture and sound are copied as they are, so nothing is lost. */
async function cut({ id, file, start, end }) {
  let input;
  let out;
  try {
    ({ input } = await open(file, true));
    out = await makeTarget(`cut-${id}`);
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: out.target });
    const job = await Conversion.init({ input, output, tags: {}, trim: { start, end } });
    if (!job.isValid || job.discardedTracks.some((d) => d.track.type === 'video')) throw new UserError('This kind of video could not be trimmed here. Trim it in your gallery app instead.');
    job.onProgress = (p) => postMessage({ type: 'cutting', id, p });
    await job.execute();
    const result = await out.result();
    await out.done();
    postMessage({ type: 'cut', id, file: result });
  } catch (e) {
    await out?.discard();
    postMessage({ type: 'cut', id, error: describe(e, 'trimming') });
  } finally {
    input?.dispose();
  }
}

/** Covers a whole long video, or carries on where it was left. */
async function runLong(id, file, settings, report) {
  scans.get(id)?.cancel();
  return makeLong(file, settings, {
    open: (f) => open(f, true),
    look: async (from) => {
      if (scans.get(id)?.failed && crew) dropCrew(); // a helper may have been the trouble
      const scan = await scanFor(id, file, needsEyes(settings), report, { from, quick: true });
      checkStop();
      await scan.started;
      return scan;
    },
    /** Whole-body outlines for one stretch. `scan` must have seen it all. */
    outline: async (scan, range, progress) => {
      const data = { frames: scan.seen().filter((f) => f.t >= range[0] - 1 && f.t <= range[1] + 1), fps: scan.fps };
      await (settings.style === 'glass' ? findGlass : findBodies)(file, data, (_, p) => progress(p), () => { checkStop(); if (scan.failed) throw scan.failed; }, range);
      return data.looks[settings.style];
    },
    retry: attempt, check: checkStop, bitrateFor: pickBitrate, target: () => makeTarget(id), aacReady,
    rate: (fps) => { frameRate = fps; },
    fail: (message) => new UserError(message),
    lost: (message) => new GraphicsLost(message),
  }, report).finally(() => scans.delete(id));
}

/** Joins finished clips into one, with music. */
async function runPmv({ id, items, music, keep }, report) {
  const make = (careful) => () => makePmv(items, music, keep, {
    careful, open: (f) => open(f, true), check: checkStop, bitrateFor: pickBitrate, target: () => makeTarget(id), aacReady,
    rate: (fps) => { frameRate = fps; },
    fail: (message) => new UserError(message),
    lost: (message) => new GraphicsLost(message),
  }, report);
  return alone(id, () => attempt([make(false), make(true)], make(false)));
}

async function run({ id, file, settings, manual, full, pmv, lean }) {
  let stage = 'start';
  let sent = 0;
  const report = (s, p) => {
    const now = performance.now();
    if (s === stage && now - sent < 100) return;
    stage = s;
    sent = now;
    postMessage({ type: 'progress', id, stage: s, p, engine: detector?.kind });
  };
  try {
    checkStop(); // Stop was tapped before this could begin
    clock = {};
    const began = performance.now();
    wasHidden = hidden;
    away = 0;
    left = hidden ? began : null;
    if (pmv) {
      postMessage({ type: 'done', id, ...await runPmv({ id, ...pmv }, report) });
      return;
    }
    const eyes = needsEyes(settings);
    const whole = isWhole(settings.style);
    early = early.filter((m) => m.id !== id);
    const result = await alone(id, async () => {
      if (full) return runLong(id, file, settings, report);
      const look = async () => {
        const scan = await scanFor(id, file, eyes, report);
        checkStop();
        await scan.started;
        return scan;
      };
      // Save while still looking, unless something needs the whole clip first.
      if (!whole && !manual.some((m) => m.mask && !m.path)) {
        try {
          const scan = await look();
          return await exportClip(id, file, scan, settings, manual, report, false, 'make');
        } catch (e) {
          if (e.friendly || stopping) throw e;
          // Do it the slower way below, one step at a time.
        }
      }
      const find = async () => {
        const scan = await look();
        const tick = setInterval(() => report('find', scan.progress), 150);
        const t = performance.now();
        try { return await scan.finished; } finally { clearInterval(tick); spent('finding', t); }
      };
      const findAlone = () => { dropCrew(); return find(); };
      const data = await attempt(crew ? [find, findAlone] : [find], find);
      if (whole && !data.looks?.[settings.style]) {
        const bodies = async () => { const t = performance.now(); await bodiesFor(file, data, settings.style, report); spent('outlines', t); };
        await attempt(crew ? [bodies, () => { dropCrew(); return bodies(); }] : [bodies], bodies);
      }
      await followMarks(file, data, manual, report);
      // Some phones' video chips refuse certain clips, so the second go is the slower, safer way.
      const make = (careful) => () => exportClip(id, file, data, settings, manual, report, careful);
      return attempt([make(false), make(true)], make(false));
    }, settings.style);
    spent('all', began);
    const note = scans.get(id)?.looks?.[settings.style]?.note;
    if (lean && whole) { // outlines are big, and there are many clips to come
      if (scans.has(id)) delete scans.get(id).looks;
      Object.assign(result, { plan: null, doubts: [] });
    }
    postMessage({ type: 'done', id, ...result, clock: Object.fromEntries(Object.entries(clock).map(([k, v]) => [k, Math.round(v)])), outlines: note, away: Math.round(away + (left === null ? 0 : performance.now() - left)), chip: detector?.gpuNote + (scans.get(id)?.shared?.byChip ? `, helped with ${scans.get(id).shared.byChip} of ${scans.get(id).frames.length} looks` : ''), team: crew ? crew.size : 0, engine: detector?.kind, step: scans.get(id)?.step });
  } catch (e) {
    if (stopping) postMessage({ type: 'stopped', id });
    else postMessage({ type: 'error', id, error: describe(e, stage) });
  } finally {
    making--;
  }
}

/**
 * Tries each way in turn. Android can take the video or graphics chip away from
 * a page in the background, so if that may be why they failed, wait until the
 * page is on screen again and have one last go.
 */
async function attempt(ways, last) {
  let first;
  for (const way of ways) {
    try {
      return await way();
    } catch (e) {
      if (e.friendly || stopping) throw e;
      first ??= e;
    }
  }
  if (!wasHidden) throw first;
  if (hidden) {
    postMessage({ type: 'waiting' });
    await new Promise((r) => { onVisible = r; });
    onVisible = null;
    checkStop();
  }
  return last();
}

function describe(e, stage) {
  return {
    friendly: e?.friendly ? e.message : null,
    message: `${e?.name || 'Error'}: ${e?.message || e}`,
    stack: String(e?.stack || '').split('\n').slice(0, 6).join('\n'),
    stage,
    engine: detector ? `${detector.kind} (graphics chip: ${detector.gpuNote})` : 'not started',
  };
}

let queue = Promise.resolve(); // what needs the detector, one at a time
let side = Promise.resolve(); // small jobs that can be done while a clip is being made
let pictures = Promise.resolve();
/** Straight away if a clip is being made, as that can take minutes. Otherwise in turn with the rest. */
const soon = (fn) => { if (making) side = side.then(fn); else queue = queue.then(fn); };
onmessage = ({ data: m }) => {
  if (m.type === 'stop') {
    stopping = true;
    early = [];
    for (const scan of scans.values()) { scan.cancel(); if (scan.body) scan.body.cancelled = true; }
    onVisible?.();
    conversion?.cancel().catch(() => {});
  } else if (m.type === 'hidden') {
    hidden = m.hidden;
    if (hidden) left ??= performance.now();
    else if (left !== null) { away += performance.now() - left; left = null; }
    if (hidden) wasHidden = true;
    else onVisible?.();
  } else if (m.type === 'forget') {
    early = early.filter((e) => e.id !== m.id);
    const scan = scans.get(m.id);
    scan?.cancel();
    if (scan?.body) scan.body.cancelled = true;
    scans.delete(m.id);
    if (m.file) forgetParts(m.file).catch(() => {});
    for (const key of m.cut === false ? [m.id] : [m.id, `cut-${m.id}`]) {
      const name = saved.get(key);
      saved.delete(key);
      if (!name) continue;
      navigator.storage.getDirectory().then((r) => r.getDirectoryHandle(OUT_DIR))
        .then((d) => d.removeEntry(name)).catch(() => {});
    }
  } else if (m.type === 'probe') {
    open(m.file, true).then(async ({ input, info }) => {
      input.dispose();
      const long = info.duration > MAX_SECONDS + 1;
      postMessage({ type: 'probed', id: m.id, info, long, begun: long ? await begun(m.file, info.duration) : null });
      pictures = pictures.then(() => pictureOf(m));
    }, (e) => postMessage({ type: 'error', id: m.id, error: describe(e, 'opening') }));
  } else if (m.type === 'cut') {
    side = side.then(() => cut(m));
  } else if (m.type === 'outline') {
    soon(() => (making ? outline(m) : alone(null, () => outline(m))));
  } else if (m.type === 'follow') {
    soon(() => followOne(m));
  } else if (m.type === 'warm') {
    getDetector().catch(() => {}); // reported when it is really needed
  } else if (m.type === 'prepare') {
    early.push(m);
    lookEarly();
  } else if (m.type === 'run') {
    stopping = false;
    making++;
    queue = queue.then(() => run(m));
  }
};

// Finished clips from an earlier visit are deleted when the page opens.
navigator.storage?.getDirectory?.().then((r) => r.removeEntry(OUT_DIR, { recursive: true }))
  .catch(() => {}).finally(() => { postMessage({ type: 'ready' }); clearOldParts().catch(() => {}); });
