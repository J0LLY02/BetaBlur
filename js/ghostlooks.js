// Glass needs an outline 15 times a second. This gets them quickly: every chip in the
// phone looks at the same time, and frames where little happens are worked out from
// their neighbours (motion.js) instead of being looked at.
import { VideoSampleSink } from '../lib/mediabunny/mediabunny.min.mjs';
import { apart, createKeeper, createRoom, jumped, mendBodies, sceneOf, sureOf, tinyOf } from './body.js';
import { settled } from './covers.js';
import { bareBelly, note, otherColour, printedFaces, steady } from './steady.js';
import { between, greys, rushed } from './motion.js';
import { createStrays } from './strays.js';
import { dropSpills, partsOf } from './whole.js';

const N = 256;
// Only frames where nearly nothing happens are worked out. Measured on dancing: looser than this loses hands and whole
// arms. It goes by the pictures alone, never by how busy the phone is, so a clip comes out the same every time.
const CALM = 12; // this like the last look (of 255)
const STIR = 30; // and fewer squares than this changed: see rushed()
const MOST = 4; // one look for this many frames
// More of her than this could not be followed: look after all.
const LOST = 0.04; // right between two looks
const LOST_FAR = 0.024; // further from them
const AHEAD = 24; // most frames held at once

/** Shares looks out over whoever is free. */
export function createPool() {
  const idle = [];
  const queue = [];
  const stats = {};
  let hands = 0;
  let over = null; // why nobody is left
  let wake = [];
  const pump = () => {
    while (queue.length && idle.length) {
      const who = idle.shift();
      const job = queue.shift();
      const began = performance.now();
      who.read(job.picture).then((r) => {
        const s = stats[who.name] ??= { n: 0, ms: 0 };
        s.n++;
        s.ms += performance.now() - began;
        if (who.first) idle.unshift(who); else idle.push(who);
        job.resolve(r);
      }, (e) => { // someone else can do it, if anyone is left
        pool.trouble ||= String(e?.message || e).slice(0, 150);
        hands--;
        if (hands > 0) queue.unshift(job);
        else { over = e; job.reject(e); for (const j of queue.splice(0)) j.reject(e); }
      }).finally(pump);
    }
    if (idle.length || over) for (const w of wake.splice(0)) w();
  };
  const pool = {
    stats,
    trouble: '',
    /** `first`: give this one work before the others. */
    add(name, read, first = false) { hands++; over = null; idle.push({ name, read, first }); pump(); },
    /** Waits until somebody has nothing to do. */
    async free() { while (!idle.length && !over) await new Promise((r) => { wake.push(r); }); },
    /** `t`: when in the clip it is. The earliest go first, as the rest is waiting for them. */
    look(picture, t = 0) {
      if (over) return Promise.reject(over);
      return new Promise((resolve, reject) => {
        let at = queue.length;
        while (at && queue[at - 1].t > t) at--;
        queue.splice(at, 0, { picture, t, resolve, reject });
        pump();
      });
    },
  };
  return pool;
}

/**
 * Works out the frames in `list` from the looks `a` and `z` either side of them.
 * Any that cannot be followed are looked at, and then help with the rest. The two
 * halves do not wait for each other.
 * Returns how many that was.
 */
async function fill(list, a, z, see) {
  if (!list.length) return 0;
  const m = list.length >> 1;
  const f = list[m];
  const guess = between(a, z, f.greys, (f.t - a.t) / (z.t - a.t));
  if (guess.lost <= (list.length === 1 ? LOST : LOST_FAR)) {
    Object.assign(f, guess, { real: false });
    const [p, q] = await Promise.all([fill(list.slice(0, m), a, z, see), fill(list.slice(m + 1), a, z, see)]);
    return p + q;
  }
  Object.assign(f, await see(f), { real: true });
  const [p, q] = await Promise.all([fill(list.slice(0, m), a, f, see), fill(list.slice(m + 1), f, z, see)]);
  return 1 + p + q;
}

/** Everyone's outline through a clip, and the room behind them. `data`: what the scan found. `range`: only from one time to another. `all`: look at every one, for tests. */
export async function ghostLooks({ input, track, audio, info, data, pool, progress, check, all = false, range = [0, Infinity] }) {
  const first = Math.max(range[0], await input.getFirstTimestamp(audio ? [track, audio] : [track]));
  const ends = Math.min(range[1], info.duration);
  const every = Math.max(1, Math.round(data.fps / 15));
  const seen = settled(data.frames);
  const keep = createKeeper(info.width, info.height);
  const room = createRoom((Math.max(1, ends - range[0]) * data.fps) / every);
  const ctx = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true, alpha: false });
  ctx.imageSmoothingQuality = 'medium';
  const bodies = [];
  const strays = createStrays();
  /** Looks at a frame, knowing where the detector saw parts of her. */
  const see = (f) => {
    let lo = 0;
    let hi = seen.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (seen[mid].t < f.t) lo = mid + 1; else hi = mid; }
    if (lo && f.t - seen[lo - 1].t < seen[lo].t - f.t) lo--;
    return pool.look({ px: f.px, parts: partsOf(seen[lo]?.dets || []) }, f.t);
  };
  let near = 0;
  let followed = 0;
  let last = null; // the last frame looked at
  let waiting = []; // frames after it, not looked at
  let held = 0;
  let before = null; // the picture of the look finished last
  let wrong = null;
  let done = Promise.resolve();
  let wake = () => {};

  const finish = (f) => {
    while (near < data.frames.length - 1 && Math.abs(data.frames[near + 1].t - f.t) <= Math.abs(data.frames[near].t - f.t)) near++;
    const body = keep(f, seen[near].dets);
    body.skin = f.skin.slice(); // put right below, while others may still be going by what was seen
    printedFaces(body.skin, seen[near].dets);
    otherColour(f.px, body.skin, seen[near].dets);
    bareBelly(f.px, f.person, f.head, body, seen[near].dets);
    body.seen = note(f.px, f.person, f.head, body.skin, seen[near].dets, before);
    before = f.px;
    const stored = { t: f.t, ...body, added: f.added, scene: sceneOf(f.px, info.width, info.height) };
    bodies.push(stored);
    strays.add(f.t, stored, f.px, f.person, f.skin);
    if (f.view) room.add(f.view, body);
    held--;
    progress(Math.min(1, (f.t - range[0]) / (ends - range[0])));
    wake();
  };
  /** `f` is looked at. The frames waiting before it are worked out once that is done, whatever is still to do before them. `skipped`: the frame halfway since the last one, if that may be needed. */
  const look = (f, skipped) => {
    const from = last;
    const list = waiting;
    last = f;
    waiting = [];
    f.seen = see(f).then((r) => { Object.assign(f, r, { real: true }); });
    const work = Promise.all([f.seen, from?.seen]).then(() => Promise.all([
      fill(list, from, f, see),
      skipped && jumped(from, f) ? see(skipped) : null,
    ]));
    work.catch(() => {}); // reported below
    done = done.then(async () => { // in order
      if (wrong) return;
      const [lost, half] = await work;
      followed += list.length - lost;
      for (const g of list) finish(g);
      if (half) finish(Object.assign(skipped, sureOf(from, half, f), { real: true }));
      else if (skipped) held--;
      finish(f);
      // Only the newest look is needed again.
      if (from) for (const k of ['px', 'person', 'head', 'skin', 'greys', 'view']) from[k] = null;
    }).catch((e) => { wrong ??= e; wake(); });
  };
  const draw = (sample) => { sample.draw(ctx, 0, 0, N, N); return ctx.getImageData(0, 0, N, N).data; };
  /** `skipped`: the frame halfway since the last one taken. */
  const take = async (sample, t, end, skipped) => {
    while (held >= AHEAD && !wrong) await new Promise((r) => { wake = r; });
    if (wrong) throw wrong;
    const px = draw(sample);
    const f = { t, px, tiny: tinyOf(px, N), greys: greys(px), view: room.see(sample) };
    held++;
    const calm = () => apart(last.tiny, f.tiny) < CALM && !rushed(last.px, px, STIR);
    if (waiting.length && !calm()) look(waiting.pop()); // the one before needs its own look too
    if (!all && last && !end && waiting.length < MOST - 1 && calm()) { waiting.push(f); return; }
    let half = null;
    if (skipped && last && !waiting.length && rushed(last.px, px)) { half = { t: skipped.timestamp, px: draw(skipped), view: null }; held++; }
    look(f, half);
  };

  let n = 0;
  let tail = null;
  let middle = null; // halfway to the next one taken
  try {
    for await (const sample of new VideoSampleSink(track).samples(first, range[1])) {
      try {
        check();
        const t = Math.max(first, sample.timestamp);
        tail?.close();
        tail = null;
        const step = n++ % every;
        if (step === 0) {
          await take(sample, t, false, middle);
          middle?.close();
          middle = null;
        } else {
          tail = sample.clone();
          if (step === every >> 1) middle = sample.clone();
        }
      } finally {
        sample.close();
      }
    }
    if (tail) await take(tail, Math.max(first, tail.timestamp), true);
    else if (waiting.length) look(waiting.pop());
    await done;
    if (wrong) throw wrong;
  } finally {
    tail?.close();
    middle?.close();
    wrong ??= new Error('Outlines stopped');
  }
  dropSpills(bodies);
  strays.end();
  const still = room.finish();
  if (still) for (const b of bodies) delete b.scene; // only needed where the camera moves
  return { bodies: steady(mendBodies(bodies)), room: still, followed };
}
