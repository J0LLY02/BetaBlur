// Covers videos of any length. The picture is made in short parts, and each is
// saved as soon as it is finished, so if Android closes the app it can carry on
// from there. At the end the parts are joined and the original sound goes back on.
import {
  ALL_FORMATS, AudioSampleSink, AudioSampleSource, BlobSource, CanvasSource, EncodedAudioPacketSource,
  EncodedPacketSink, EncodedVideoPacketSource, Input, Mp4OutputFormat, Output, Quality, StreamTarget, VideoSampleSink,
} from '../lib/mediabunny/mediabunny.min.mjs';
import { drawBadge, loadBadge } from './badge.js';
import { LOOKAHEAD, isWhole, makeBrushes, makePlan, paintFrame } from './covers.js';

const DIR = 'parts';
const PART = 30; // seconds
const BACK = 4; // covers are worked out from this long before
const AHEAD = LOOKAHEAD + 0.75;
const KEEP_DAYS = 3; // unfinished videos are cleared away after this

const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create: true });
/** A name for a video that says nothing about it. */
async function nameOf(file) {
  const text = new TextEncoder().encode(`${file.name}|${file.size}|${file.lastModified}`);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', text))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Parts are named number-covered-frames-start-careful, with the start in microseconds. */
async function partsIn(dir) {
  const parts = new Map();
  for await (const name of dir.keys()) {
    const m = /^(\d+)-(\d+)-(\d+)-(\d+)-([01])\.mp4$/.exec(name);
    if (m) parts.set(Number(m[1]), { name, covered: Number(m[2]), count: Number(m[3]), start: Number(m[4]) / 1e6, careful: m[5] === '1' });
  }
  return parts;
}

/** What was done to this video before the app closed: { p, settings }, or null. */
export async function begun(file, duration) {
  try {
    const dir = await (await folder()).getDirectoryHandle(await nameOf(file));
    const settings = JSON.parse(await (await (await dir.getFileHandle('settings.json')).getFile()).text());
    const { size } = await partsIn(dir);
    return size ? { p: Math.min(0.99, (size * PART) / duration), settings } : null;
  } catch { return null; }
}
export async function forgetParts(file) {
  await (await folder()).removeEntry(await nameOf(file), { recursive: true }).catch(() => {});
}
export async function clearOldParts() {
  const all = await folder();
  for await (const [name, dir] of all.entries()) {
    let newest = 0;
    if (dir.kind === 'directory') for await (const f of dir.values()) if (f.kind === 'file') newest = Math.max(newest, (await f.getFile()).lastModified);
    if (Date.now() - newest > KEEP_DAYS * 864e5) await all.removeEntry(name, { recursive: true }).catch(() => {});
  }
}

const gb = (n) => (n / 1e9).toFixed(1);

/**
 * `using` is what the engine lends: open(file), look(from) starts a scan,
 * outline(scan, [from, to], progress)
 * finds whole bodies in one stretch, retry(ways), check() throws when stopped, bitrateFor(), target() for the
 * finished file, aacReady(), rate(fps), fail(message), lost(message).
 */
export async function makeLong(file, settings, using, report) {
  const { check } = using;
  const { input, track, audio, info } = await using.open(file);
  const dir = await (await folder()).getDirectoryHandle(await nameOf(file), { create: true });
  // Left as it always was unless Reverse is on, so videos begun in an older version still carry on.
  const { reverse, show, ...rest } = settings;
  const wanted = JSON.stringify(reverse ? settings : rest);
  let scan = null;
  let flow = null; // frames being read
  let held = null; // a frame that belongs to the next part
  const rewind = async (t) => {
    held?.close();
    held = null;
    await flow?.return();
    flow = t === null ? null : new VideoSampleSink(track).samples(t);
  };
  try {
    const before = await dir.getFileHandle('settings.json').then((h) => h.getFile()).then((f) => f.text(), () => null);
    if (before !== wanted) { // other settings: start again
      for await (const name of dir.keys()) await dir.removeEntry(name);
      const w = await (await dir.getFileHandle('settings.json', { create: true })).createWritable();
      await w.write(wanted);
      await w.close();
    }
    const first = Math.max(0, await input.getFirstTimestamp(audio ? [track, audio] : [track]));
    const stats = await track.computePacketStats(1000);
    const fps = stats.averagePacketRate || 30;
    const total = Math.max(1, Math.ceil((info.duration - first) / PART - 0.02));
    const bitrate = using.bitrateFor({ bitrate: stats.averageBitrate, info, fps });
    let parts = await partsIn(dir);

    // The parts and the joined video are both kept until it is finished.
    const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
    const need = ((info.duration * bitrate) / 8) * (2 - parts.size / total);
    if (quota - usage < need) throw using.fail(`This video needs about ${gb(need)} GB of free space while it is made, and Chrome has ${gb(Math.max(0, quota - usage))} GB. Free up some space, or use Trim to pick a part.`);

    const W = Math.ceil(info.width / 2) * 2;
    const H = Math.ceil(info.height / 2) * 2;
    using.rate(Math.round(fps));
    const startOf = (n) => first + n * PART;

    const makePart = async (n, careful) => {
      check();
      const from = startOf(n);
      const to = n === total - 1 ? Infinity : startOf(n + 1);
      if (!scan || scan.failed || scan.cancelled) scan = await using.look(Math.max(0, from - BACK));
      let plan = null;
      let good = -Infinity;
      const upTo = Math.min(to, info.duration);
      const tell = (p) => report('long', Math.min(1, (from + (upTo - from) * p - first) / (info.duration - first)));
      // Outlines are found a part at a time, as a whole long video of them would not fit in memory.
      let bodies = null;
      if (isWhole(settings.style)) {
        await scan.until(upTo + 1);
        bodies = await using.outline(scan, [Math.max(0, from - 1), to + 1], (p) => tell(p * 0.7));
      }
      const planTo = async (t) => {
        if (t <= good) return;
        await scan.until(t + AHEAD);
        good = t + AHEAD - LOOKAHEAD;
        plan = makePlan(scan.seen().filter((f) => f.t >= t - BACK && f.t <= t + AHEAD), settings);
        if (bodies) Object.assign(plan, bodies);
      };
      const canvas = new OffscreenCanvas(W, H);
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: careful });
      const brushes = makeBrushes({ willReadFrequently: careful });
      const badge = settings.logo ? await loadBadge() : null;
      const temp = await dir.getFileHandle('making', { create: true });
      const source = new CanvasSource(canvas, {
        codec: 'avc', quality: new Quality({ bitrate }), keyFrameInterval: 2, hardwareAcceleration: careful ? 'prefer-software' : 'no-preference',
      });
      let output = null;
      let start = 0;
      let count = 0;
      let covered = 0;
      try {
        for (;;) {
          const sample = held || (await flow.next()).value;
          held = null;
          if (!sample) break;
          let t;
          try {
            check();
            t = Math.max(first, sample.timestamp);
            if (n > 0 && t < from - 1e-6) continue; // the part before has this one
            if (t >= to - 1e-6) { held = sample; break; }
            await planTo(t);
            sample.draw(ctx, 0, 0, W, H);
          } finally {
            if (held !== sample) sample.close();
          }
          if (paintFrame(ctx, W, H, plan, [], t, settings, brushes)) covered++;
          drawBadge(ctx, W, H, settings, badge);
          // Never let through a frame whose covers may not have been painted.
          if ([ctx, ...Object.values(brushes)].some((c) => c?.isContextLost?.())) throw using.lost('The graphics chip was taken away while painting');
          if (!output) {
            output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new StreamTarget(await temp.createWritable(), { chunked: true, chunkSize: 4 * 1024 * 1024 }) });
            output.addVideoTrack(source);
            await output.start();
            start = t;
          }
          await source.add(t - start, sample.duration || 1 / fps);
          count++;
          const p = (t - from) / Math.max(0.1, upTo - from);
          tell(bodies ? 0.7 + 0.3 * p : p);
        }
        if (output) await output.finalize();
        else await (await temp.createWritable({ keepExistingData: false })).close(); // no pictures in this stretch
      } catch (e) {
        await output?.cancel().catch(() => {});
        throw e;
      } finally {
        brushes.glass?.end(); // each part has its own, and the graphics chip only has room for so many
      }
      // Only a finished part gets a name.
      await temp.move(`${n}-${covered}-${count}-${Math.round((start - first) * 1e6)}-${careful ? 1 : 0}.mp4`);
      scan.drop(startOf(n + 1) - BACK - 1);
    };

    let careful = false;
    for (let round = 0; ; round++) {
      // Everything that is missing, in stretches.
      for (let n = 0, going = false; n < total; n++) {
        if (parts.has(n)) { going = false; continue; }
        if (!going) { scan?.cancel(); await scan?.settled; scan = null; await rewind(startOf(n)); }
        going = true;
        let tries = 0;
        const go = (slow) => async () => {
          if (tries++) await rewind(startOf(n));
          await makePart(n, slow);
        };
        await using.retry([go(careful), go(true)], go(careful));
      }
      parts = await partsIn(dir);
      // Parts can only be joined if the same encoder made them.
      const odd = await mismatched(dir, parts);
      if (!odd.length) break;
      if (round) throw new Error('The parts do not fit together');
      careful = true;
      for (const n of odd) { await dir.removeEntry(parts.get(n).name); parts.delete(n); }
    }
    await rewind(null);
    scan?.cancel();
    const made = await join(dir, parts, { audio, info, first }, using, report);
    await forgetParts(file);
    const sum = (k) => [...parts.values()].reduce((a, p) => a + p[k], 0);
    return { ...made, covered: sum('covered'), count: sum('count'), info };
  } finally {
    await rewind(null).catch(() => {});
    scan?.cancel();
    input.dispose();
  }
}

const same = (a, b) => a.byteLength === b.byteLength && new Uint8Array(a).every((v, i) => v === new Uint8Array(b)[i]);
const bytes = (d) => (d ? (ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d) : new ArrayBuffer(0));
async function openPart(dir, part) {
  const input = new Input({ source: new BlobSource(await (await dir.getFileHandle(part.name)).getFile()), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  return { input, track, config: await track.getDecoderConfig() };
}
/** Numbers of the parts to make again, so that all came from the same encoder. */
async function mismatched(dir, parts) {
  const kinds = [];
  for (const [n, part] of parts) {
    if (!part.count) continue;
    const { input, config } = await openPart(dir, part);
    input.dispose();
    const kind = kinds.find((k) => same(k.key, bytes(config.description)));
    if (kind) kind.parts.push(n);
    else kinds.push({ key: bytes(config.description), parts: [n] });
  }
  if (kinds.length < 2) return [];
  // They will be made the slow way, so keep only what was made that way already.
  return [...parts].filter(([, p]) => !p.careful && p.count).map(([n]) => n);
}

async function join(dir, parts, { audio, info, first }, using, report) {
  const format = new Mp4OutputFormat({ fastStart: false });
  const out = await using.target();
  const output = new Output({ format, target: out.target });
  let part = null;
  let sound = null;
  try {
    const picture = new EncodedVideoPacketSource('avc');
    output.addVideoTrack(picture);
    // AAC and MP3 are copied untouched. The rest become AAC where possible.
    const plays = [null, 'aac', 'mp3'].includes(info.audio);
    const convert = !plays && await audio.canDecode() && await using.aacReady();
    const copy = !convert && audio && format.getSupportedAudioCodecs().includes(info.audio);
    let addSound = null;
    if (convert) {
      const source = new AudioSampleSource({ codec: 'aac', quality: new Quality({ bitrate: 192000 }) });
      output.addAudioTrack(source);
      sound = new AudioSampleSink(audio).samples();
      addSound = async (s, t) => { try { if (t >= 0) { s.setTimestamp(t); await source.add(s); } } finally { s.close(); } };
    } else if (copy) {
      const source = new EncodedAudioPacketSource(info.audio);
      output.addAudioTrack(source);
      const decoderConfig = await audio.getDecoderConfig() ?? undefined;
      sound = new EncodedPacketSink(audio).packets();
      addSound = async (p, t) => { if (t >= 0) await source.add(p.clone({ timestamp: t }), { decoderConfig }); };
    }
    let next = null;
    const soundTo = async (t) => { // keeps the sound in step with the picture in the file
      while (sound) {
        next ??= (await sound.next()).value;
        if (!next) { sound = null; return; }
        const at = next.timestamp - first;
        if (at > t) return;
        const now = next;
        next = null;
        await addSound(now, Math.abs(at) < 1e-4 ? 0 : at);
      }
    };
    output.setMetadataTags({});
    await output.start();
    for (const n of [...parts.keys()].sort((a, b) => a - b)) {
      const { count, start } = parts.get(n);
      if (!count) continue;
      part = await openPart(dir, parts.get(n));
      for await (const p of new EncodedPacketSink(part.track).packets()) {
        using.check();
        const t = p.timestamp + start;
        await soundTo(t + 0.5);
        await picture.add(p.clone({ timestamp: t }), { decoderConfig: part.config });
      }
      part.input.dispose();
      part = null;
      report('join', (n + 1) / parts.size);
    }
    await soundTo(Infinity);
    await output.finalize();
    const file = await out.result();
    await out.done();
    return { file, soundOdd: !plays && !convert && !!copy, soundLost: info.audio !== null && !convert && !copy };
  } catch (e) {
    await output.cancel().catch(() => {});
    await out.discard();
    throw e;
  } finally {
    part?.input.dispose();
    await sound?.return?.();
  }
}
