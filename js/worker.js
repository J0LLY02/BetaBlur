// Does all the heavy work off the main thread, one frame at a time.
import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output,
  Quality, StreamTarget, VideoSampleSink, canEncodeAudio, canEncodeVideo,
} from '../lib/mediabunny/mediabunny.min.mjs';
import { createBodyFinder, createGpuFinder, createGpuReader, createKeeper, mendBodies, sameLook } from './body.js';
import { LOOKAHEAD, isWhole, makeBrushes, makePlan, needsEyes, paintFrame, planKey, settled } from './covers.js';
import { createCrew, crewSize, shareLooks } from './crew.js';
import { createDetector } from './detector.js';
import { device } from './device.js';
import { findDoubts } from './doubts.js';
import { drawBadge, makeMark } from './badge.js';
import { createPool, ghostLooks } from './ghostlooks.js';
import { begun, clearOldParts, forgetParts, makeLong } from './long.js';
import { makePmv } from './join.js';
import { followThrough, outlineOf } from './marks.js';
import { startScan } from './scan.js';
import { createStrays } from './strays.js';

const MAX_SECONDS = 90;
const OUT_DIR = self.name || 'finished'; // this window's own, see app.js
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

/** Says what to do next. `why`: the technical reason, for the details. */
class UserError extends Error {
  constructor(message, why) { super(message); this.friendly = true; this.why = why; }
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
    throw new UserError('This file could not be read as a video. Download it again, or pick another one.', e?.message || e);
  }
  if (!track) throw new UserError('There is no video in this file, only sound or nothing. Pick another one.');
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
    throw new UserError(`Chrome on this ${device} cannot play this kind of video (${info.codec || 'unknown type'}). Save a copy as a normal MP4 with a video app, then pick that.`);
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
  body.job = findOutlines(style, file, scan, (s, p) => body.report(s, p), () => { if (body.cancelled) throw new Error('Outlines cancelled'); })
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

const chips = { // the outline models on the graphics chip. `get`: a promise, or false if it is no good. `good`: its answers have been checked
  glass: { make: createGpuReader, get: null, good: false },
  solid: { make: createGpuFinder, get: null, good: false },
};
/** `main(picture)` is asked once, to check it against the main chip. */
async function chipLook(style, main) {
  const chip = chips[style];
  if (chip.get === false) throw new Error('Not usable');
  chip.get ??= chip.make();
  try {
    const look = await chip.get;
    return async (picture) => {
      let seen;
      try {
        seen = await look(picture);
        if (seen.doubt) return main(picture); // it needs the second model, which this chip cannot run
      } catch (e) {
        chip.get = null; // taken away: try again for the next clip
        throw e;
      }
      if (!chip.good) {
        if (!sameLook(seen, await main(picture))) {
          chip.get = false;
          throw new Error('It gave wrong outlines');
        }
        chip.good = true;
      }
      return seen;
    };
  } catch (e) {
    chip.get = false;
    throw e;
  }
}
let helpless = false; // extra helpers failed here: do without
/** Outlines for a whole-body style: the graphics chip and the main chip's helpers all look at once. */
async function findOutlines(style, file, data, report, check, range = [0, Infinity]) {
  report('body', 0);
  const began = performance.now();
  const glass = style === 'glass';
  const det = await getDetector();
  const pool = createPool();
  let trouble = det.gpuWorks ? '' : 'not usable'; // with the graphics chip
  // On phones where the graphics chip does the rest, helpers are only here for this.
  let extra = null;
  let team = null;
  if (det.kind !== 'webgpu') team = getCrew();
  else if (crewSize() && !helpless) team = extra = createCrew(crewSize(), () => {}, 'outlines');
  let opened = null;
  try {
    if (team) {
      const look = glass ? (picture) => team.read(picture) : (sample) => team.look(sample, { body: true });
      for (let i = 0; i < team.size; i++) pool.add('main chip', look);
      // It may be the quicker one here even if it was not at finding parts.
      if (det.gpuWorks) chipLook(style, look).then((l) => pool.add('graphics chip', l, true), (e) => { trouble = String(e?.message || e).slice(0, 150); });
    } else {
      bodyFinder ??= await createBodyFinder(det.kind === 'webgpu');
      pool.add(bodyFinder.kind === 'webgpu' ? 'graphics chip' : 'main chip', glass ? bodyFinder.read : bodyFinder.infer);
    }
    opened = await open(file, range[0] > 0 || range[1] < Infinity);
    const looks = await (glass ? ghostLooks : wholeBodies)({ ...opened, data, pool, check, range, progress: (p) => report('body', p) });
    const who = Object.entries(pool.stats).map(([name, { n, ms }]) => `${name} ${n} at ${Math.round(ms / n)} ms`);
    trouble ||= pool.trouble;
    const busy = Object.values(pool.stats).reduce((sum, s) => sum + s.ms, 0) / ((performance.now() - began) * Math.max(1, team ? team.size + ('graphics chip' in pool.stats ? 1 : 0) : 1));
    looks.note = `${[...who, ...(glass ? [`worked out ${looks.followed}`] : []), `helpers busy ${Math.round(busy * 100)}%`, ...(glass ? [looks.room ? 'still camera' : 'moving camera'] : []), ...(trouble ? [`graphics chip: ${trouble}`] : [])].join(', ')}, ${((performance.now() - began) / 1000).toFixed(1)} s`;
    delete looks.followed;
    (data.looks ??= {})[style] = looks;
  } catch (e) {
    check();
    if (!extra) throw e;
    helpless = true;
    extra.end();
    extra = null;
    await findOutlines(style, file, data, report, check, range);
  } finally {
    opened?.input.dispose();
    extra?.end();
  }
}

/** Outlines everyone for Solid, about 12 times a second. */
async function wholeBodies({ input, track, audio, info, data, pool, check, range, progress }) {
  const ends = Math.min(range[1], info.duration);
  const first = Math.max(range[0], await input.getFirstTimestamp(audio ? [track, audio] : [track]));
  const every = Math.max(1, Math.round(data.fps / 12));
  const keep = createKeeper(info.width, info.height);
  const frames = settled(data.frames);
  const bodies = [];
  const strays = createStrays();
  const under = []; // looks asked for, oldest first
  let near = 0;
  const settle = async () => {
    const { t, seen } = under.shift();
    const raw = await seen;
    while (near < data.frames.length - 1 && Math.abs(data.frames[near + 1].t - t) <= Math.abs(data.frames[near].t - t)) near++;
    const { skin, tiny, cut, ...body } = keep(raw, frames[near].dets);
    bodies.push({ t, ...body });
    strays.add(t, { ...body, cut }, raw.px, raw.person, raw.skin); // it shares the outline
    progress(Math.min(1, (t - range[0]) / (ends - range[0])));
  };
  const look = async (sample, t) => {
    await pool.free(); // no more pictures are held than there are chips looking
    const own = sample.clone();
    const seen = pool.look(own, t).finally(() => own.close());
    seen.catch(() => {}); // reported when its turn comes
    under.push({ t, seen });
    while (under.length > 8) await settle();
  };
  let tail = null;
  try {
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
    strays.end();
    return { bodies: mendBodies(bodies) };
  } finally {
    tail?.close();
  }
}

/** Follows the outlines drawn by hand through the clip, both ways from where they were drawn. */
async function followMarks(file, data, marks, report) {
  const todo = marks.filter((m) => m.mask && !m.path);
  if (!todo.length) return;
  report('follow', 0);
  const opened = await open(file);
  try {
    await followThrough(opened, data.fps, todo, (p) => report('follow', p), checkStop);
  } finally {
    opened.input.dispose();
  }
}

// While clips are being made this worker is busy with those, so what is drawn meanwhile gets a helper of its own.
let hand = null;
let handJobs = 0;
let handRest = 0;
let handStep = () => {};
async function byHand(message) {
  clearTimeout(handRest);
  handJobs++;
  hand ??= createCrew(1, (p) => handStep(p), null);
  try {
    return await hand.draw(message);
  } finally {
    if (!--handJobs) handRest = setTimeout(() => { hand.end(); hand = null; }, 30000); // it takes up memory
  }
}
/** Helped if clips are being made, and done here if not, or if the helper cannot. */
const drawn = (message, here) => (making ? byHand(message).catch(here) : here());

async function outline({ id, picture, points, tap, grow }) {
  try {
    const mask = await drawn({ picture, points, tap, grow }, () => outlineOf({ picture, points, tap, grow }));
    postMessage({ type: 'outlined', id, mask });
  } catch (e) {
    postMessage({ type: 'outlined', id, mask: null, error: describe(e, 'outlining') });
  } finally {
    picture.close();
  }
}

async function followOne({ id, clip, file, mark }) {
  let sent = 0;
  const step = (p) => {
    if (performance.now() - sent < 100) return;
    sent = performance.now();
    postMessage({ type: 'following', id, p });
  };
  handStep = step;
  if (!making) stopping = false;
  const fps = scans.get(clip)?.fps || 30;
  const here = () => followMarks(file, { fps }, [mark], (_, p) => step(p)).then(() => mark.path);
  try {
    const path = await drawn({ follow: mark, file, fps }, () => (making ? here() : alone(clip, here)));
    postMessage({ type: 'outlined', id, path });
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
    const badge = await makeMark(W, H, settings);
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
          drawBadge(ctx, W, H, settings, badge);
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
      throw new UserError('This kind of video could not be covered. Save a copy as a normal MP4 with a video app, then pick that.', lost.map((d) => d.reason).join(', '));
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
      await findOutlines(settings.style, file, data, (_, p) => progress(p), () => { checkStop(); if (scan.failed) throw scan.failed; }, range);
      return data.looks[settings.style];
    },
    retry: attempt, check: checkStop, bitrateFor: pickBitrate, target: () => makeTarget(id), aacReady,
    rate: (fps) => { frameRate = fps; },
    fail: (message) => new UserError(message),
    lost: (message) => new GraphicsLost(message),
  }, report).finally(() => scans.delete(id));
}

/** Joins finished clips into one, with music. */
async function runPmv({ id, items, music, keep, cut = null }, report) {
  const make = (careful) => () => makePmv(items, music, keep, cut, {
    careful, open: (f) => open(f, true), check: checkStop, bitrateFor: pickBitrate, target: () => makeTarget(id), aacReady,
    rate: (fps) => { frameRate = fps; },
    fail: (message) => new UserError(message),
    lost: (message) => new GraphicsLost(message),
  }, report);
  return alone(id, () => attempt([make(false), make(true)], make(false)));
}

/** `lean`: keep no outlines. `planOnly`: make those again, for changing the covers, and nothing else. */
async function run({ id, file, settings, manual, full, pmv, lean, planOnly }) {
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
      if (planOnly) return { plan: Object.assign(makePlan(data.frames, settings), data.looks[settings.style]) };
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
    message: `${e?.name || 'Error'}: ${e?.why || e?.message || e}`,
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
  } else if (m.type === 'drawing') { // the editor is open: have the helper ready
    if (making) byHand({ soon: true }).catch(() => {});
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

/** Deletes finished clips from earlier visits, but not those of a window that is still open. */
async function clearFinished() {
  const root = await navigator.storage.getDirectory();
  const open = new Set((await navigator.locks.query()).held.map((l) => l.name));
  for await (const name of root.keys()) if (/^finished/.test(name) && name !== OUT_DIR && !open.has(name)) await root.removeEntry(name, { recursive: true }).catch(() => {});
}
postMessage({ type: 'ready' });
clearFinished().catch(() => {});
clearOldParts().catch(() => {});
