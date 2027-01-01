// Whole-body styles: finds everyone in the picture and tells him from her. Two models: one knows heads from bodies,
// the other draws better outlines. Together they flicker far less.
import { histogram, pieces, spread } from './outline.js';
import { LABELS } from './covers.js';
import { crewSize } from './crew.js';
import { download, getOrt, mainChipModel, onnxModel, pace } from './lite.js';
import { SIDE, findWhole, gainFor } from './whole.js';

const N = 256; // both models see the picture squashed to a square
const BODY = new URL('../models/body-outline', import.meta.url).href;
const TOUCH = new URL('../models/touch-outline', import.meta.url).href;
export const LONG = 256; // long side of a stored outline
const SHAPES = [[1, N, N, 3], [1, SIDE, SIDE, 4]]; // what each model takes
const PLATE = 640; // long side of the still picture of the room

/** Sets the small pieces of p above `floor` to 0. */
export function dropScraps(p, w, h, floor = 0.4, share = 0.05) {
  const { mark, sizes } = pieces(p, w, floor);
  const least = Math.max(...sizes) * share;
  for (let i = 0; i < p.length; i++) if (mark[i] && sizes[mark[i]] < least) p[i] = 0;
  return p;
}

const HIS = ['FACE_MALE', 'MALE_BREAST_EXPOSED', 'MALE_GENITALIA_EXPOSED'];
const HERS = ['FACE_FEMALE', 'FEMALE_BREAST_EXPOSED', 'FEMALE_BREAST_COVERED', 'FEMALE_GENITALIA_EXPOSED', 'FEMALE_GENITALIA_COVERED'];

/** A number for the rough colour of each spot, for histogram(). */
function coloursOf(rgba, n) {
  const q = (v) => (v * 12) >> 8;
  return Uint16Array.from({ length: n }, (_, i) => (q(rgba[i * 4]) * 12 + q(rgba[i * 4 + 1])) * 12 + q(rgba[i * 4 + 2]));
}

/**
 * Splits people into him and her by how near each spot is to parts the detector
 * is sure about, and by colours learnt from those parts as the clip goes on.
 * Anything unsure counts as her, so it is covered.
 */
export function createSplitter(w = N, h = N) {
  let his = null;
  let hers = null;
  let lastHis = [];
  let lastHers = [];
  let unseen = 0;
  return (rgba, person, dets) => {
    const pick = (names, test) => dets
      .filter((d) => d.s >= 0.25 && names.includes(LABELS[d.c]) && test(d))
      .map((d) => ({ x: d.x * w, y: d.y * h, w: d.w * w, h: d.h * h }));
    let him = pick(HIS, (d) => d.male && d.sure);
    const her = [...pick(HERS, (d) => !d.male), ...pick(HIS, (d) => d.male && !d.sure)];
    if (her.length) lastHers = her;
    if (him.length) { lastHis = him; unseen = 0; } else if (++unseen <= 6) him = lastHis;
    if (!him.length) return null;
    const bins = coloursOf(rgba, w * h);
    const learn = (old, boxes) => {
      if (!boxes.length) return old;
      const now = histogram(bins, (i) => {
        const x = i % w;
        const y = Math.floor(i / w);
        return person[i] > 0.5 && boxes.some((b) => Math.abs(x - b.x - b.w / 2) < b.w * 0.33 && Math.abs(y - b.y - b.h / 2) < b.h * 0.33) ? 1 : 0;
      });
      if (!now.some((v) => v > 0)) return old;
      return old ? old.map((v, i) => v * 0.85 + now[i] * 0.15) : now;
    };
    if (!unseen) his = learn(his, him);
    hers = learn(hers, her);
    let same = 1; // how alike their colours are, 0..1
    if (his && hers) { same = 0; for (let i = 0; i < his.length; i++) same += Math.min(his[i], hers[i]); }
    const far = (boxes, x, y) => Math.min(...boxes.map((b) => Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h))));
    const near = her.length ? her : lastHers;
    const out = new Float32Array(w * h);
    for (let i = 0; i < out.length; i++) {
      if (person[i] <= 0.2) { out[i] = 0.5; continue; }
      const x = i % w;
      const y = Math.floor(i / w);
      const toHim = far(him, x, y);
      const toHer = near.length ? far(near, x, y) : w * 0.35;
      let score = 1.2 * Math.max(-1.5, Math.min(1.5, (toHer - toHim) / (w * 0.15)));
      if (his && hers) score += (1 - same) * 1.6 * Math.max(-2, Math.min(2, Math.log((his[bins[i]] + 1e-4) / (hers[bins[i]] + 1e-4))));
      out[i] = score > 0.4 ? 1 : 0;
    }
    const even = spread(out, w, h, 3);
    return Uint8Array.from(even, (v, i) => (person[i] > 0.2 && v > 0.55 ? 1 : 0));
  };
}

/**
 * Turns the first model's answers into outlines. `model(input)` runs it.
 * Gives `read(px)`: where people, heads and bare skin (body and face, 0..15
 * each) are in a 256 x 256 picture.
 */
function createReader(model) {
  const input = new Float32Array(N * N * 3);
  return async (px, clean = true) => {
    const k = gainFor(px) / 255; // in the dark it finds next to nobody, so it gets a lighter copy
    for (let i = 0, j = 0; i < N * N * 4; i += 4) {
      input[j++] = Math.min(1, px[i] * k);
      input[j++] = Math.min(1, px[i + 1] * k);
      input[j++] = Math.min(1, px[i + 2] * k);
    }
    const raw = await model(input);
    const person = new Float32Array(N * N);
    const head = new Float32Array(N * N);
    const skin = new Uint8Array(N * N);
    for (let i = 0, j = 0; i < N * N; i++, j += 6) { // room, hair, body, face, clothes, other
      const room = Math.exp(raw[j]);
      const hair = Math.exp(raw[j + 1]);
      const body = Math.exp(raw[j + 2]);
      const face = Math.exp(raw[j + 3]);
      const sum = room + hair + body + face + Math.exp(raw[j + 4]) + Math.exp(raw[j + 5]);
      person[i] = 1 - room / sum;
      head[i] = (hair + face) / sum;
      skin[i] = (Math.round((body / sum) * 15) << 4) | Math.round((face / sum) * 15);
    }
    if (clean) dropScraps(person, N, N);
    return { person, head, skin };
  };
}

/**
 * The first model on the graphics chip. There are two of it: one works in 16-bit
 * numbers, which is quicker, but not every chip can.
 */
async function gpuBody() {
  const ort = await getOrt('webgpu');
  const adapter = await navigator.gpu.requestAdapter();
  const names = [`${BODY}.onnx`, `${BODY}-32.onnx`];
  if (!adapter?.features.has('shader-f16')) names.shift();
  for (;;) {
    try {
      const run = await onnxModel(ort, await download(names.shift()), 'webgpu');
      await run(new Float32Array(N * N * 3), [1, N, N, 3]); // the first go is slow, and shows whether it works
      return run;
    } catch (e) {
      if (!names.length) throw e;
    }
  }
}
/** For Glass: a look at a 256 x 256 picture. `picture`: { px, parts }, see whole.js. `run(which, input)`: `touch` false if it only has the first model. */
function createSeer(run, touch = true) {
  const read = createReader((input) => run(0, input));
  return async ({ px, parts }) => {
    const look = await read(px);
    return parts ? findWhole(px, look, parts, touch ? (input) => run(1, input) : null) : look;
  };
}
/** `read(picture)`, as above, on the graphics chip. */
export async function createGpuReader() {
  const models = [await gpuBody()];
  if ((await navigator.gpu.requestAdapter())?.features.has('shader-f16')) { // the second model needs 16-bit numbers
    try {
      const second = await onnxModel(await getOrt('webgpu'), await download(`${TOUCH}.onnx`), 'webgpu');
      await second(new Float32Array(SIDE * SIDE * 4), SHAPES[1]); // the first go is slow, and shows whether it works
      models.push(second);
    } catch { /* then the main chip does the looks that need it */ }
  }
  return createSeer((which, input) => models[which](input, SHAPES[which]), models.length > 1);
}
/** Whether two answers for the same picture are the same, give or take. */
export function sameLook(a, b) {
  let off = 0;
  for (let i = 0; i < N * N; i += 3) if (!(Math.abs(a.person[i] - b.person[i]) < 0.3) || a.skin && Math.abs((a.skin[i] >> 4) - (b.skin[i] >> 4)) > 5) off++;
  return off < (N * N) / 3 / 50;
}

/**
 * `gpu`: use the graphics chip if that is quicker than the main chip. Its first
 * answers are checked against the main chip's.
 */
export async function createBodyFinder(gpu, report = () => {}) {
  // Glass only needs the second model where the first misses some of her, so it waits until asked for.
  const slow = [await mainChipModel(BODY), null];
  report(0.5);
  let fast = null;
  const checked = [false, false];
  if (gpu) {
    try {
      const ort = await getOrt('webgpu');
      fast = [await gpuBody(), null];
      const blank = new Float32Array(N * N * 3);
      const one = await pace(() => fast[0](blank, SHAPES[0]));
      const main = await pace(() => slow[0](blank, SHAPES[0]));
      if (one < main / Math.max(1, crewSize() * 0.7)) fast[1] = async (...a) => { fast[1] = await onnxModel(ort, await download(`${TOUCH}.onnx`), 'webgpu'); return fast[1](...a); };
      else { fast[0].end(); fast = null; }
    } catch { fast = null; } // this chip cannot run them
  }
  const run = async (which, input) => {
    const surely = async () => (slow[which] ??= await mainChipModel(TOUCH))(input, SHAPES[which]);
    if (!fast) return surely();
    try {
      const a = await fast[which](input, SHAPES[which]);
      if (!checked[which]) {
        const b = await surely();
        let off = 0;
        for (let i = 0; i < b.length; i += 7) if (!(Math.abs(a[i] - b[i]) < 0.25)) off++;
        if (off > b.length / 7 / 200) { fast = null; return b; }
        checked[which] = true;
      }
      return a;
    } catch { // the chip was taken away
      fast = null;
      return surely();
    }
  };
  report(1);
  return {
    get kind() { return fast ? 'webgpu' : 'wasm'; },
    /** For Glass: see createSeer. */
    read: createSeer(run),
    infer: createInfer(run),
  };
}

/** For Solid: both models on the graphics chip, as one of several that look. Gives `infer(sample)`, as below. Fails if the chip cannot do 16-bit numbers. */
export async function createGpuFinder() {
  const ort = await getOrt('webgpu');
  if (!(await navigator.gpu.requestAdapter())?.features.has('shader-f16')) throw new Error('No 16-bit numbers');
  const models = [await gpuBody(), await onnxModel(ort, await download(`${TOUCH}.onnx`), 'webgpu')];
  await models[1](new Float32Array(SIDE * SIDE * 4), SHAPES[1]); // the first go is slow, and shows whether it works
  return createInfer((which, input) => models[which](input, SHAPES[which]));
}

/** Points well inside people, spread out. */
function insides(person) {
  const deep = Float32Array.from(person, (v) => (v > 0.7 ? 1 : 0));
  const out = [];
  for (const r of [16, 8, 4]) {
    const d = spread(deep, N, N, r);
    for (let y = r; y < N - r && out.length < 7; y += 4) {
      for (let x = r; x < N - r && out.length < 7; x += 4) {
        if (d[y * N + x] > 0.97 && out.every(([u, v]) => Math.hypot(u - x, v - y) > r * 3)) out.push([x, y]);
      }
    }
  }
  return out;
}

/**
 * The second model can drop an arm or a leg where it leaves the picture. This puts back into `person` bare skin that
 * the first is sure of. Not if its colour is nowhere else on her (a red chair gets taken for skin too), or if it
 * hardly touches her (a wall that only meets her hand).
 */
export function keepSkin(px, person, skin) {
  const bare = (i) => (skin[i] >> 4) + (skin[i] & 15); // 0..15
  const sure = (i) => bare(i) >= 13;
  const lost = Float32Array.from(person, (v, i) => (v <= 0.5 && sure(i) ? 1 : 0));
  if (!lost.includes(1)) return;
  const bins = coloursOf(px, person.length);
  const hers = histogram(bins, (i) => (person[i] > 0.5 && sure(i) ? 1 : 0));
  let usual = 0; // how common a colour of hers is, on average
  for (const v of hers) usual += v * v;
  const like = spread(lost.map((v, i) => (v && hers[bins[i]] > usual * LIKE_HERS ? 1 : 0)), N, N, 4);
  const all = spread(lost, N, N, 4);
  const back = lost.map((v, i) => (v && like[i] > all[i] / 2 ? 1 : 0));
  const { mark, sizes } = pieces(back, N, 0.5);
  const border = new Float32Array(sizes.length);
  const against = new Float32Array(sizes.length); // as much of its border as lies against her
  for (let i = 0; i < back.length; i++) {
    if (!back[i]) continue;
    const x = i % N;
    for (const j of [x > 1 ? i - 2 : -1, x < N - 2 ? i + 2 : -1, i - 2 * N, i + 2 * N]) {
      if (j < 0 || j >= back.length || back[j]) continue;
      border[mark[i]]++;
      if (person[j] > 0.5) against[mark[i]]++;
    }
  }
  for (let i = 0; i < back.length; i++) if (back[i] && against[mark[i]] < border[mark[i]] * TOUCHES) back[i] = 0;
  const near = spread(back, N, N, 2); // and the softer rim round it
  for (let i = 0; i < person.length; i++) if (back[i] || near[i] > 0.01 && bare(i) >= 8) person[i] = Math.max(person[i], bare(i) / 15);
}
const LIKE_HERS = 0.04; // measured: real skin is above 0.1, the chair at 0
const TOUCHES = 0.25; // measured: arms and legs are above 0.4, the wall below 0.15

/** `run(which, input)` runs one of the two models. Gives `infer(sample)`: where people and heads are in one frame, 0..1, and the small picture used. */
function createInfer(run) {
  const canvas = (s) => {
    const c = new OffscreenCanvas(s, s).getContext('2d', { willReadFrequently: true, alpha: false });
    c.imageSmoothingQuality = 'medium';
    return c;
  };
  const a = canvas(N);
  const b = canvas(SIDE);
  const tap = new Float32Array(SIDE * SIDE * 4);
  const read = createReader((input) => run(0, input));
  return async (sample) => {
    sample.draw(a, 0, 0, N, N);
    const px = a.getImageData(0, 0, N, N).data;
    const { person, head, skin } = await read(px, false);
    const points = insides(person);
    if (points.length) {
      sample.draw(b, 0, 0, SIDE, SIDE);
      const big = b.getImageData(0, 0, SIDE, SIDE).data;
      const k = gainFor(px) / 255;
      for (let i = 0; i < SIDE * SIDE; i++) { for (let j = 0; j < 3; j++) tap[i * 4 + j] = Math.min(1, big[i * 4 + j] * k); tap[i * 4 + 3] = 0; }
      for (const [x, y] of points) {
        for (let v = -8; v <= 8; v++) for (let u = -8; u <= 8; u++) if (u * u + v * v <= 64) tap[((2 * y + v) * SIDE + 2 * x + u) * 4 + 3] = 1;
      }
      const t = await run(1, tap);
      let both = 0;
      let either = 0;
      for (let i = 0; i < N * N; i++) {
        const v = t[(Math.floor(i / N) * SIDE + (i % N)) * 2];
        if (v > 0.5 && person[i] > 0.5) both++;
        if (v > 0.5 || person[i] > 0.5) either++;
      }
      const lead = both > either * 0.6 ? 0.65 : 0; // only trust it when the two roughly agree
      for (let i = 0; i < N * N; i++) person[i] = person[i] * (1 - lead) + t[(Math.floor(i / N) * SIDE + (i % N)) * 2] * lead;
      if (lead) keepSkin(px, person, skin);
    }
    dropScraps(person, N, N);
    return { px, person, head, skin };
  };
}

const TINY = 16;
/** A frame shrunk to 16 x 16 greys, from any square picture. */
export function tinyOf(px, n) {
  const out = new Float32Array(TINY * TINY);
  const f = n / TINY;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      out[Math.floor(y / f) * TINY + Math.floor(x / f)] += (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / (f * f);
    }
  }
  return out;
}
/** How different two tinyOf pictures are, of 255. */
export const apart = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
export const JUMP = 14; // this different (of 255) between two looks: the clip may have cut to another shot

const ALIKE = 0.6; // measured: a dancer keeps two looks above 0.7, a cut drops them below 0.55
/** How alike two tinyOf pictures are in shape, whatever their brightness: 1 = the same. */
function alike(a, b) {
  let n = 0; let ma = 0; let mb = 0;
  const on = (i) => a[i] > 0.5 || b[i] > 0.5; // leaves out the black border
  for (let i = 0; i < a.length; i++) if (on(i)) { n++; ma += a[i]; mb += b[i]; }
  ma /= n || 1; mb /= n || 1;
  let ab = 0; let aa = 0; let bb = 0;
  for (let i = 0; i < a.length; i++) if (on(i)) { const p = a[i] - ma; const q = b[i] - mb; ab += p * q; aa += p * p; bb += q * q; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
/** Whether the clip cuts to another shot between these two tinyOf pictures. A fast arm changes a lot too, but not the shape of it all. */
export const isCut = (a, b) => apart(a, b) > JUMP && alike(a, b) < ALIKE;

/** The last look at or before t, by number. */
function lookAt(bodies, t) {
  let k = 0;
  let hi = bodies.length - 1;
  while (k < hi) { const m = (k + hi + 1) >> 1; if (bodies[m].t <= t + 1e-4) k = m; else hi = m - 1; }
  return k;
}

/**
 * Whether the clip cuts between the looks either side of t. If so, `tiny()`
 * gives this very frame, and the answer is the look it is most like; else null.
 */
export function sideOfCut(bodies, t, tiny) {
  const k = lookAt(bodies, t);
  const next = bodies[k + 1];
  if (!next?.cut || t <= bodies[k].t + 1e-4) return null;
  const now = tiny();
  return apart(now, bodies[k].tiny) <= apart(now, next.tiny) ? k : k + 1;
}

/** Turns what infer() saw into stored outlines. Feed it one clip, in time order. */
export function createKeeper(width, height) {
  const split = createSplitter();
  const k = LONG / Math.max(width, height);
  const w = Math.max(8, Math.round(width * k));
  const h = Math.max(8, Math.round(height * k));
  let last = null;
  return ({ px, person, head, skin }, dets) => {
    const his = split(px, person, dets);
    const tiny = tinyOf(px, N);
    const cut = !!last && isCut(last, tiny);
    last = tiny;
    // Two values to a byte: person and head, 0..15 each.
    const p = new Uint8Array(w * h);
    const him = his && new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = Math.floor(((y + 0.5) / h) * N) * N + Math.floor(((x + 0.5) / w) * N);
        p[y * w + x] = (Math.round(person[i] * 15) << 4) | Math.round(head[i] * 15);
        if (him) him[y * w + x] = his[i];
      }
    }
    return { w, h, p, him, ...(skin && { skin, tiny, cut }) };
  };
}

const F = N / 4;
const fastOnes = new WeakMap(); // both frames between two looks ask for the same
/** Where skin came or went between two looks and a little round it, in F x F squares. Null: nowhere. */
function fastSpots(a, b) {
  const known = fastOnes.get(a);
  if (known?.b === b) return known.spots;
  let spots = null;
  for (let Y = 0; Y < F; Y++) {
    for (let X = 0; X < F; X++) {
      let n = 0;
      for (let y = Y * 4; y < Y * 4 + 4; y++) for (let i = y * N + X * 4, end = i + 4; i < end; i++) if (Math.abs((a.skin[i] >> 4) - (b.skin[i] >> 4)) > 7) n++;
      if (n < 14) continue; // thin edges do not count
      spots ??= new Uint8Array(F * F);
      for (let y = Math.max(0, Y - 3); y <= Math.min(F - 1, Y + 3); y++) spots.fill(1, y * F + Math.max(0, X - 3), y * F + Math.min(F - 1, X + 3) + 1);
    }
  }
  fastOnes.set(a, { b, spots });
  return spots;
}
/** Whether her skin is somewhere else altogether in the second look, as when an arm flies past: then neither shows where it was in between. */
export function jumped(a, b) {
  let squares = 0;
  for (let y = 0; y < N; y += 4) {
    for (let x = 0; x < N; x += 4) {
      let n = 0;
      for (let j = y; j < y + 4; j++) for (let i = j * N + x, end = i + 4; i < end; i++) if (Math.abs((a.skin[i] >> 4) - (b.skin[i] >> 4)) > 7) n++;
      if (n >= 14 && ++squares > 240) return true; // measured: dancing stays below, arms that were missed are above 290
    }
  }
  return false;
}
/** Puts back into `half` the skin that the looks on both sides of it, `a` and `b`, saw. */
export function sureOf(a, half, b) {
  const { skin, person } = half;
  for (let i = 0; i < skin.length; i++) {
    const both = Math.min(a.skin[i] >> 4, b.skin[i] >> 4);
    if (both > skin[i] >> 4) { skin[i] = (both << 4) | (skin[i] & 15); person[i] = Math.max(person[i], Math.min(a.person[i], b.person[i])); }
  }
  return half;
}
const BY_COLOUR = 28; // for glass.js: hide what is skin-coloured here, but not the room
const WORN = 150; // for glass.js: not hers by its colour, as a print may have that of her skin
const IN_BOX = 40; // the same in a box round a part: even if the room is that colour too
/**
 * Where to put glass at time t, for glass.js: N x N sets of [skin, must hide,
 * leave alone, anyone], bottom row first. `boxes` are ticked parts: the person inside them is always
 * hidden, or the whole box if nobody is clearly seen there. `side`: the look to
 * go by, from sideOfCut.
 */
export function glassAt(bodies, t, { head: keepHead, men, boxes, side = null }) {
  const before = lookAt(bodies, t);
  const k = side ?? before;
  const next = side === before ? k : Math.min(bodies.length - 1, before + 1);
  const gap = Math.max(0.01, (bodies[before + 1]?.t ?? 0) - bodies[before].t || 0.1);
  const used = [];
  let total = 0;
  let from = k; // looks from another shot are no use
  let to = k;
  while (from > 0 && from > before - 1 && !bodies[from].cut) from--;
  while (to < bodies.length - 1 && to < before + 2 && !bodies[to + 1].cut) to++;
  for (let j = from; j <= to; j++) {
    const weight = Math.exp(-(((bodies[j].t - t) / gap) ** 2) * 2.2); // mostly the nearest look, so it keeps up with her
    used.push([bodies[j].skin, weight / 15]);
    total += weight;
  }
  while (used.length < 4) used.push([used[0][0], 0]); // always four: this runs for every frame, so it has to be quick
  const [[s0, w0], [s1, w1], [s2, w2], [s3, w3]] = used;
  const out = new Uint8Array(N * N * 4);
  const { w, h, him } = bodies[k];
  const near = [bodies[k], bodies[next]];
  const p0 = near[0].p;
  const p1 = near[1].p;
  const across = new Int32Array(N);
  for (let x = 0; x < N; x++) across[x] = Math.floor(((x + 0.5) / N) * w);
  for (let y = 0; y < N; y++) {
    const row = (N - 1 - y) * N;
    const Y = Math.floor(((y + 0.5) / N) * h) * w;
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const j = (row + x) * 4;
      const at = Y + across[x];
      const who = (p0[at] > p1[at] ? p0[at] : p1[at]) | 15;
      if (who !== 15) out[j + 3] = who;
      if (men && him?.[at]) { out[j + 2] = 255; continue; }
      const a = s0[i];
      const b = s1[i];
      const c = s2[i];
      const d = s3[i];
      if (!(a | b | c | d)) continue;
      const v = (a >> 4) * w0 + (b >> 4) * w1 + (c >> 4) * w2 + (d >> 4) * w3;
      const face = (a & 15) * w0 + (b & 15) * w1 + (c & 15) * w2 + (d & 15) * w3;
      out[j] = Math.min(255, ((keepHead ? v : v + face) / total) * 255);
      out[j + 2] = keepHead ? Math.min(255, (face / total) * 255) : face > total * 0.5 ? 40 : 0; // 40: a face, for glass.js
    }
  }
  // What she is known to wear is left alone, whatever colour a print on it is.
  const worn = near[0].worn && near[1].worn;
  if (worn) {
    for (let i = 0; i < N * N; i++) {
      if (!(i & 7) && !(near[0].worn[i >> 3] & worn[i >> 3])) { i |= 7; continue; }
      if (!((near[0].worn[i >> 3] & worn[i >> 3]) >> (i & 7) & 1)) continue;
      const j = ((N - 1 - (i >> 8)) * N + (i & 255)) * 4;
      if (out[j + 2] === 255) continue;
      out[j] = 0;
      out[j + 2] = WORN;
    }
  }
  // An arm that is only here in one of the two looks moves fast: round there, go by the colour of her skin.
  const fast = near[0] !== near[1] && fastSpots(near[0], near[1]);
  if (fast) {
    for (let y = 0; y < N; y++) {
      const from = (N - 1 - y) * N;
      const Y = Math.floor(((y + 0.5) / N) * h) * w;
      for (let x = 0; x < N; x++) {
        if (!fast[(y >> 2) * F + (x >> 2)]) { x |= 3; continue; }
        const at = Y + Math.floor(((x + 0.5) / N) * w);
        if (Math.min(near[0].p[at], near[1].p[at]) >> 4 < 9) out[(from + x) * 4 + 1] = BY_COLOUR; // not over her clothes and hair
      }
    }
  }
  for (const b of boxes) {
    const x0 = Math.max(0, Math.floor(b.x * N));
    const y0 = Math.max(0, Math.floor(b.y * N));
    const x1 = Math.min(N, Math.ceil((b.x + b.w) * N));
    const y1 = Math.min(N, Math.ceil((b.y + b.h) * N));
    const seen = (x, y) => {
      const i = Math.floor(((y + 0.5) / N) * h) * w + Math.floor(((x + 0.5) / N) * w);
      return Math.max(near[0].p[i] >> 4, near[1].p[i] >> 4) / 15;
    };
    let sum = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += seen(x, y);
    // A box reaches past her: only hide her in it. If hardly anyone is seen there, hide it all, but as an oval: square corners show.
    const all = sum < 0.2 * (x1 - x0) * (y1 - y0);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const oval = all && ((x + 0.5 - (b.x + b.w / 2) * N) / (b.w * N / 2)) ** 2 + ((y + 0.5 - (b.y + b.h / 2) * N) / (b.h * N / 2)) ** 2 < 1;
        const j = ((N - 1 - y) * N + x) * 4 + 1;
        out[j] = Math.max(out[j], oval || seen(x, y) > 0.3 ? b.hide ?? 255 : IN_BOX);
      }
    }
  }
  return out;
}
export const GLASS = N; // size of what glassAt gives

/** Fills the holes of a small picture smoothly from what is around them. rgb: floats, open: 1 = known. */
export function fillIn(rgb, open, w, h) {
  const levels = [{ rgb, a: open, w, h }];
  while (levels.at(-1).w > 1 || levels.at(-1).h > 1) {
    const s = levels.at(-1);
    const W = Math.ceil(s.w / 2);
    const H = Math.ceil(s.h / 2);
    const c = new Float32Array(W * H * 3);
    const a = new Float32Array(W * H);
    for (let y = 0; y < s.h; y++) {
      for (let x = 0; x < s.w; x++) {
        const i = y * s.w + x;
        const j = (y >> 1) * W + (x >> 1);
        a[j] += s.a[i];
        for (let k = 0; k < 3; k++) c[j * 3 + k] += s.rgb[i * 3 + k] * s.a[i];
      }
    }
    for (let j = 0; j < a.length; j++) {
      if (a[j] > 0) for (let k = 0; k < 3; k++) c[j * 3 + k] /= a[j];
      a[j] = Math.min(1, a[j]);
    }
    levels.push({ rgb: c, a, w: W, h: H });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const s = levels[l];
    const up = levels[l + 1];
    const hole = [];
    for (let i = 0; i < s.a.length; i++) {
      if (s.a[i] >= 1) continue;
      hole.push(i);
      const x = Math.max(0, Math.min(up.w - 1, ((i % s.w) + 0.5) / 2 - 0.5));
      const y = Math.max(0, Math.min(up.h - 1, (Math.floor(i / s.w) + 0.5) / 2 - 0.5));
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const x1 = Math.min(up.w - 1, x0 + 1);
      const y1 = Math.min(up.h - 1, y0 + 1);
      const u = x - x0;
      const v = y - y0;
      for (let k = 0; k < 3; k++) {
        const g = (X, Y) => up.rgb[(Y * up.w + X) * 3 + k];
        const val = (g(x0, y0) * (1 - u) + g(x1, y0) * u) * (1 - v) + (g(x0, y1) * (1 - u) + g(x1, y1) * u) * v;
        s.rgb[i * 3 + k] = s.rgb[i * 3 + k] * s.a[i] + val * (1 - s.a[i]);
      }
    }
    for (let n = 0; n < 24; n++) { // iron out the blocks
      for (const i of hole) {
        const x = i % s.w;
        const l1 = x > 0 ? i - 1 : i;
        const r = x < s.w - 1 ? i + 1 : i;
        const t = i >= s.w ? i - s.w : i;
        const d = i + s.w < s.a.length ? i + s.w : i;
        for (let k = 0; k < 3; k++) {
          const mean = (s.rgb[l1 * 3 + k] + s.rgb[r * 3 + k] + s.rgb[t * 3 + k] + s.rgb[d * 3 + k]) / 4;
          s.rgb[i * 3 + k] += (mean - s.rgb[i * 3 + k]) * (1 - s.a[i]);
        }
      }
    }
  }
  return rgb;
}

/** Everyone in an outline, made bigger, on a w x h grid. 1 = room, 0 = someone. */
export function openRoom(body, w, h, grow) {
  const near = spread(Float32Array.from(body.p, (v) => ((v >> 4) > 4 ? 1 : 0)), body.w, body.h, grow);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[y * w + x] = near[Math.floor(((y + 0.5) / h) * body.h) * body.w + Math.floor(((x + 0.5) / w) * body.w)] < 0.02 ? 1 : 0;
    }
  }
  return out;
}

/** Collects pictures through the clip and makes one of the room without anyone in it. */
export function createRoom(expected = 0) {
  const views = [];
  let ctx = null;
  let every = Math.max(1, Math.floor(expected / 24)); // a full picture is slow to fetch, and 24 are plenty
  let n = 0;
  return {
    /** Takes a small copy of the frame, if one is wanted now. */
    see(sample) {
      if (n++ % every) return null;
      const k = PLATE / Math.max(sample.displayWidth, sample.displayHeight);
      const w = Math.max(8, Math.round(sample.displayWidth * k));
      const h = Math.max(8, Math.round(sample.displayHeight * k));
      ctx ??= new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true, alpha: false });
      sample.draw(ctx, 0, 0, w, h);
      return { w, h, px: ctx.getImageData(0, 0, w, h).data };
    },
    add(view, body) {
      views.push({ ...view, open: Uint8Array.from(openRoom(body, view.w, view.h, 7)) });
      if (views.length > 30) { // thin out, so long clips use no more memory
        for (let i = views.length - 1; i > 0; i -= 2) views.splice(i, 1);
        every *= 2;
      }
    },
    /** null if the camera moves: then each frame is filled by itself. */
    finish() {
      if (!views.length) return null;
      const { w, h } = views[0];
      const mid = views[views.length >> 1];
      let moved = 0;
      for (const v of views) {
        let both = 0;
        let off = 0;
        for (let i = 0; i < w * h; i += 3) {
          if (!v.open[i] || !mid.open[i]) continue;
          both++;
          if (Math.abs(v.px[i * 4] - mid.px[i * 4]) + Math.abs(v.px[i * 4 + 1] - mid.px[i * 4 + 1]) + Math.abs(v.px[i * 4 + 2] - mid.px[i * 4 + 2]) > 60) off++;
        }
        if (off > both * 0.06) moved++;
      }
      if (moved > views.length * 0.1) return null;
      const rgb = new Float32Array(w * h * 3);
      const open = new Float32Array(w * h);
      const list = [];
      const need = Math.max(1, Math.ceil(views.length * 0.06));
      for (let i = 0; i < w * h; i++) {
        for (let k = 0; k < 3; k++) {
          list.length = 0;
          for (const v of views) if (v.open[i]) list.push(v.px[i * 4 + k]);
          if (list.length < need) break;
          list.sort((p, q) => p - q);
          rgb[i * 3 + k] = list[list.length >> 1];
          open[i] = 1;
        }
      }
      return { w, h, rgb: Uint8ClampedArray.from(fillIn(rgb, open, w, h)) };
    },
  };
}

/** Fills in one small frame by itself, for clips where the camera moves. */
export function roomFrom(px, w, h, open) {
  const rgb = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) if (open[i]) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = px[i * 4 + k];
  return Uint8ClampedArray.from(fillIn(rgb, open, w, h));
}

const SOFT = 96; // long side of a guessed room: it is only seen bent, through glass
/** A small copy of a look's picture (N x N, squashed), for guessing the room from later. */
export function sceneOf(px, width, height) {
  const k = SOFT / Math.max(width, height);
  const w = Math.max(8, Math.round(width * k));
  const h = Math.max(8, Math.round(height * k));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y / h) * N);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) / h) * N));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x / w) * N);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) / w) * N));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const at = (j * N + i) * 4; r += px[at]; g += px[at + 1]; b += px[at + 2]; }
      const n = (y1 - y0) * (x1 - x0);
      out.set([r / n, g / n, b / n, 255], (y * w + x) * 4);
    }
  }
  return { w, h, px: out };
}
const guesses = new WeakMap(); // look -> the room behind her in it
const guess = (body) => {
  let rgb = guesses.get(body);
  if (!rgb) {
    const { w, h, px } = body.scene;
    rgb = roomFrom(px, w, h, openRoom(body, w, h, 7));
    guesses.set(body, rgb);
  }
  return rgb;
};
/**
 * The room at time t where the camera moves: { w, h, rgb }, evenly from one look's to the next's.
 * Fetching each frame from the graphics chip for this made it wait. `side`: as from sideOfCut.
 * null if the looks have no pictures.
 */
export function backdropAt(bodies, t, side = null) {
  const k = side ?? lookAt(bodies, t);
  const a = bodies[k];
  if (!a.scene) return null;
  const { w, h } = a.scene;
  const b = side === null ? bodies[k + 1] : null;
  const share = b?.scene && !b.cut ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
  if (!(share > 0)) return { w, h, rgb: guess(a) };
  const from = guess(a);
  const to = guess(b);
  const rgb = new Uint8ClampedArray(from.length);
  for (let i = 0; i < rgb.length; i++) rgb[i] = from[i] + (to[i] - from[i]) * share;
  return { w, h, rgb };
}

const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

const lately = new Map(); // look -> what bodyAt needs of it alone. Only the last few, as there can be a thousand
/** How much each spot of a look is something to hide (heads count as nothing when they stay), where its heads are, and how big they are. */
function sidesOf(body, keepHead) {
  let known = lately.get(body);
  if (known?.keepHead === keepHead) return known;
  const { p, w, h } = body;
  const part = new Uint8Array(p.length);
  const head = new Float32Array(p.length);
  let size = 0;
  for (let i = 0; i < p.length; i++) {
    const v = p[i];
    part[i] = keepHead && (v & 15) > Math.max(1, (v >> 4) * 0.4) ? 0 : v >> 4;
    if ((v & 15) > 7) { head[i] = 1; size++; }
  }
  const heads = new Uint8Array(p.length);
  const near = spread(head, w, h, 2);
  for (let i = 0; i < p.length; i++) if (near[i] > 0.12) heads[i] = 1;
  known = { keepHead, part, heads, size };
  lately.delete(body);
  lately.set(body, known);
  if (lately.size > 10) lately.delete(lately.keys().next().value);
  return known;
}

/**
 * What to hide at time t, 0..1 per spot of the stored outline, or null.
 * Evens out flicker over time, but never waits: where she is now is covered.
 */
export function bodyAt(bodies, t, { head: keepHead, men }) {
  if (!bodies?.length) return null;
  const k = lookAt(bodies, t);
  const next = Math.min(bodies.length - 1, k + 1);
  const gap = Math.max(0.01, bodies[next].t - bodies[k].t || 0.1);
  const used = [];
  let total = 0;
  for (let j = Math.max(0, k - 2); j <= Math.min(bodies.length - 1, k + 3); j++) {
    const far = (bodies[j].t - t) / gap;
    if (Math.abs(far) > 3) continue;
    const weight = Math.exp(-far * far * 0.6);
    used.push({ part: sidesOf(bodies[j], keepHead).part, him: men && bodies[j].him, weight });
    total += weight;
  }
  if (!used.length) return null;
  const { w, h, him } = bodies[k];
  const out = new Float32Array(w * h);
  const sum = new Float64Array(w * h);
  for (const { part, weight } of used) for (let i = 0; i < sum.length; i++) sum[i] += part[i] * weight;
  const his = used.some((u) => u.him) && new Float64Array(w * h);
  if (his) for (const u of used) if (u.him) for (let i = 0; i < his.length; i++) if (u.him[i]) his[i] += u.weight;
  const now = sidesOf(bodies[k], keepHead);
  const then = sidesOf(bodies[next], keepHead);
  for (let i = 0; i < out.length; i++) {
    const p = Math.max(sum[i] / total, 0.72 * Math.max(now.part[i], then.part[i])) / 15;
    if (p > 0.35 && !(his && his[i] / total > 0.5)) out[i] = smooth(p, 0.35, 0.55);
  }
  dropScraps(out, w, h, 0.05, 0.02); // specks left around a head
  const wide = spread(out, w, h, 1); // grow a little
  let any = false;
  for (let i = 0; i < out.length; i++) {
    // Do not grow over the head or him: that would nibble at what is kept.
    if (wide[i] > 0.2 && !(keepHead && now.heads[i]) && !(men && him?.[i])) out[i] = Math.max(out[i], smooth(wide[i], 0.2, 0.6));
    if (out[i] > 0.5) any = true;
  }
  if (!any) return null;
  // Pinholes: far smaller than a head, so never one that is kept.
  const not = new Float32Array(out.length);
  for (let i = 0; i < out.length; i++) not[i] = 1 - out[i];
  const { mark, sizes } = pieces(not, w, 0.5);
  const least = Math.min(w * h * 0.002, now.size ? now.size * 0.12 : Infinity);
  for (let i = 0; i < out.length; i++) if (mark[i] && sizes[mark[i]] < least && !(men && him?.[i])) out[i] = 1;
  return { w, h, a: out };
}

/**
 * When an outline suddenly loses a good part of someone, borrows that part from
 * the last or next full look, up to `hold` seconds away.
 */
export function mendBodies(bodies, hold = 0.6) {
  const areas = bodies.map(({ p }) => { let n = 0; for (const v of p) if (v >> 4 > 6) n++; return n; });
  const whole = bodies.map(({ p, him }) => ({ p: p.slice(), him: him && him.slice() }));
  bodies.forEach((b, i) => {
    const near = [];
    for (let j = 0; j < bodies.length; j++) if (Math.abs(bodies[j].t - b.t) <= hold) near.push(j);
    const usual = near.map((j) => areas[j]).sort((x, y) => x - y)[Math.floor(near.length * 0.7)];
    if (areas[i] >= usual * 0.85) return;
    const full = near.filter((j) => areas[j] >= usual * 0.85);
    for (const side of [full.filter((j) => j < i).at(-1), full.find((j) => j > i)]) {
      if (side === undefined) continue;
      const from = whole[side];
      for (let k = 0; k < b.p.length; k++) {
        if (from.p[k] >> 4 <= b.p[k] >> 4) continue;
        b.p[k] = from.p[k];
        if (b.him) b.him[k] = from.him?.[k] || 0;
      }
    }
  });
  return bodies;
}
