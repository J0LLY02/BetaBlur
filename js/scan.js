// Looks through a clip for parts. Saving can start before it has finished:
// `until(t)` waits for everything up to t to have been looked at.
import { VideoSampleSink } from '../lib/mediabunny/mediabunny.min.mjs';

/** Looks 10 to 12 times a second, whatever the clip's own speed. */
export const stepFor = (fps) => Math.max(1, Math.round(fps / 12));

/**
 * `detect(sample)` finds the parts in one frame, as { dets }. `together` is how many
 * frames may be looked at at once. `from`: start this far in. `quick`: do not
 * measure the whole file first.
 */
export function startScan({ file, eyes, open, detect, together = 1, from = 0, quick = false }) {
  let waiting = [];
  let ready = 0; // how many of `frames` have been looked at, with no gaps
  let began;
  let broke;
  const scan = {
    file, frames: [], eyes, count: 0, done: false, failed: null, cancelled: false, progress: 0,
    started: new Promise((res, rej) => { began = res; broke = rej; }),
    /** Everything seen so far, in order, with no gaps. */
    seen: () => (scan.done ? scan.frames : scan.frames.slice(0, ready)),
    get horizon() { return scan.done ? Infinity : ready ? scan.frames[ready - 1].t : -Infinity; },
    until(t) {
      if (scan.failed) return Promise.reject(scan.failed);
      if (scan.horizon >= t) return Promise.resolve();
      return new Promise((resolve, reject) => waiting.push({ t, resolve, reject }));
    },
    /** Forgets everything before t, for long videos. */
    drop(t) {
      let n = 0;
      while (n < ready - 1 && scan.frames[n].t < t) n++;
      scan.frames.splice(0, n);
      ready -= n;
    },
    cancel() { if (!scan.done) scan.cancelled = true; },
  };
  const wake = () => {
    while (scan.frames[ready]?.dets) ready++;
    const at = scan.horizon;
    waiting = waiting.filter((w) => { if (w.t > at) return true; w.resolve(); return false; });
  };
  const check = () => { if (scan.cancelled) throw new Error('Scan cancelled'); };

  const work = async () => {
    const { input, track, audio, info } = await open(file);
    const busy = new Set();
    let wrong = null;
    let tail = null;
    const look = async (sample, t) => {
      while (busy.size >= together) await Promise.race(busy);
      if (wrong) throw wrong;
      const frame = { t, dets: null };
      scan.frames.push(frame);
      const job = detect(sample).then((seen) => { Object.assign(frame, seen); wake(); }, (e) => { wrong ??= e; }).finally(() => busy.delete(job));
      busy.add(job);
      if (together === 1) await job; // it may still be reading the sample
      if (wrong) throw wrong;
    };
    try {
      const stats = await track.computePacketStats(quick ? 1000 : undefined);
      const fps = stats.averagePacketRate || 30;
      // Same starting point the export uses, so both passes see the same frames.
      const first = Math.max(0, await input.getFirstTimestamp(audio ? [track, audio] : [track]));
      Object.assign(scan, { info, fps, step: stepFor(fps), bitrate: stats.averageBitrate });
      for await (const sample of new VideoSampleSink(track).samples(Math.max(first, from))) {
        try {
          check();
          const t = Math.max(first, sample.timestamp);
          if (!scan.count) { scan.t0 = t; began(scan); }
          tail?.close();
          tail = null;
          if (scan.count % scan.step === 0) await look(sample, t);
          else tail = sample.clone();
          scan.count++;
          scan.progress = Math.min(1, (t - first) / Math.max(0.1, info.duration - first));
        } finally {
          sample.close();
        }
      }
      if (tail) await look(tail, tail.timestamp);
      await Promise.all(busy);
      if (wrong) throw wrong;
      check();
      if (!scan.count) throw Object.assign(new Error('No pictures could be read from this clip, so it may be damaged. Download it again, or pick another one.'), { friendly: true });
      scan.done = true;
      wake();
      return scan;
    } finally {
      tail?.close();
      input.dispose();
    }
  };
  scan.finished = work().catch((e) => {
    scan.failed = e;
    broke(e);
    for (const w of waiting) w.reject(e);
    waiting = [];
    throw e;
  });
  scan.finished.catch(() => {});
  scan.started.catch(() => {});
  /** Never throws. */
  scan.settled = scan.finished.then(() => {}, () => {});
  return scan;
}
