// For Glass: finds the rest of her when the outline model sees only some. It can take bare hips between straps for
// clothes, or a whole body in front of a busy room for the room. The parts that were found say where she is, the second
// outline model (the one Solid uses) says how far she reaches, and the colour of her own skin says what is bare.
import { LABELS } from './covers.js';
import { pieces, spread } from './outline.js';

const N = 256;
export const SIDE = 512; // what the second model takes
const PARTS = ['FACE_FEMALE', 'FEMALE_GENITALIA_COVERED', 'FEMALE_GENITALIA_EXPOSED', 'BUTTOCKS_EXPOSED', 'BUTTOCKS_COVERED', 'FEMALE_BREAST_EXPOSED', 'FEMALE_BREAST_COVERED', 'ANUS_EXPOSED', 'ANUS_COVERED', 'BELLY_EXPOSED', 'BELLY_COVERED'];
const WORN = ['FEMALE_GENITALIA_COVERED', 'BUTTOCKS_COVERED', 'FEMALE_BREAST_COVERED'];
const DOUBT = 0.0025; // this much of the picture, beside her and of the colour of her skin but not taken for her: look again. Measured: 0 to 0.003 when all is well
const UNSURE = 0.008; // or this much taken for her, but for clothes
const MOST = 12; // points the second model is given

/** What is known of her in a look, small enough to send along with its picture. */
export function partsOf(dets) {
  const out = [];
  for (const d of dets) {
    const name = LABELS[d.c];
    if (d.s >= 0.2 && !d.male && !d.cage && PARTS.includes(name)) out.push({ name, s: d.s, x: d.x, y: d.y, w: d.w, h: d.h });
  }
  return { hers: out, him: dets.some((d) => d.male && d.sure) };
}

const DARK = 95; // of 255: a picture whose lighter quarter starts below this
const LIT = 150; // gets as light as this, so that the models know what they see
/** How much lighter a picture should be made before it is looked at. 1 for most. */
export function gainFor(px) {
  const count = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < px.length; i += 16) { count[Math.max(px[i], px[i + 1], px[i + 2])]++; n++; }
  let sum = 0;
  let level = 255;
  for (; level > 0 && sum < n / 4; level--) sum += count[level];
  return level < DARK ? Math.min(4, LIT / Math.max(level, 1)) : 1;
}

const bare = (v) => (v >> 4) + (v & 15); // 0..15
const inBox = (b, i) => { const x = ((i % N) + 0.5) / N; const y = (Math.floor(i / N) + 0.5) / N; return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h; };

/** Which spots have the colour of her skin, in light and shade. Null if that cannot be told. */
function skinLike(px, skin, { hers, him }) {
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < N * N; i++) {
    if (bare(skin[i]) < 13 || him && !hers.some((b) => inBox(b, i))) continue; // with him there, only where she surely is
    for (let k = 0; k < 3; k++) sum[k] += px[i * 4 + k];
    n++;
  }
  const all = sum[0] + sum[1] + sum[2];
  const r = sum[0] / all;
  const g = sum[1] / all;
  if (n < 150 || r < 0.36) return null; // too little, or coloured light
  const like = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const t = px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2] + 0.001;
    const light = (t * n) / all;
    if (light < 0.3 || light > 1.6) continue;
    const deep = Math.max(0, 0.9 - light) * 0.25; // shade makes skin redder
    const red = px[i * 4] / t - r;
    const green = px[i * 4 + 1] / t - g;
    if (red > -0.05 && red < 0.05 + deep && green > -0.035 - deep / 2 && green < 0.03) like[i] = 1;
  }
  return like;
}

/** Points on her for the second model: the middle of each part, and her hips and thighs where they look bare. */
function pointsOn(hers, like) {
  const points = hers.map((b) => [b.x + b.w / 2, b.y + b.h / 2]);
  const plain = (x, y) => {
    const [u, v] = [Math.floor(x * N), Math.floor(y * N)];
    if (u < 3 || v < 3 || u > N - 4 || v > N - 4) return false;
    let n = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) n += like[(v + j) * N + u + i];
    return n > 20;
  };
  for (const b of hers) {
    if (!/GENITALIA|BUTTOCKS/.test(b.name)) continue;
    for (const [dx, dy] of [[-0.8, 1], [0.8, 1], [-0.7, 1.6], [0.7, 1.6], [-0.9, 0.5], [0.9, 0.5]]) {
      const p = [b.x + b.w * (0.5 + dx), b.y + b.h * dy];
      if (plain(...p)) points.push(p);
    }
  }
  return points.slice(0, MOST);
}

const PRINT = 28; // how much colours differ on a printed garment. Measured: plain ones 22 at most, prints 30 or more
/** Takes out of `add` what lies on printed clothes: letters or flowers of the colour of her skin. `cloth(i)`: is it something worn? */
function leavePrints(px, add, cloth) {
  const { mark, sizes } = pieces(add, N, 0.5);
  const boxes = sizes.map(() => [N, N, -1, -1]);
  for (let i = 0; i < add.length; i++) {
    if (!mark[i]) continue;
    const b = boxes[mark[i]];
    const x = i % N;
    const y = Math.floor(i / N);
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
  }
  const print = boxes.map(([x0, y0, x1, y1], m) => {
    if (!m || x1 < 0) return false;
    const s = [0, 0, 0, 0, 0]; // how many, and the sums for two differences between colours
    for (let y = Math.max(0, y0 - 8); y <= Math.min(N - 1, y1 + 8); y++) {
      for (let x = Math.max(0, x0 - 8); x <= Math.min(N - 1, x1 + 8); x++) {
        const i = y * N + x;
        if (mark[i] || !cloth(i)) continue;
        const a = px[i * 4] - px[i * 4 + 1];
        const b = px[i * 4 + 2] - px[i * 4 + 1];
        s[0]++; s[1] += a; s[2] += a * a; s[3] += b; s[4] += b * b;
      }
    }
    // A big bare place with a printed edge is still bare.
    return s[0] > 20 && sizes[m] < 2 * s[0] && Math.sqrt(Math.max(0, s[2] / s[0] - (s[1] / s[0]) ** 2 + s[4] / s[0] - (s[3] / s[0]) ** 2)) > PRINT;
  });
  for (let i = 0; i < add.length; i++) if (print[mark[i]]) add[i] = 0;
}

/** Bare places in coloured light: warm, not dark, no part of what she wears, and with her skin round most of them. */
function litPatches(px, skin, reach, worn) {
  let light = 0;
  let n = 0;
  for (let i = 0; i < N * N; i++) if (bare(skin[i]) >= 13) { light += px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]; n++; }
  const maybe = new Float32Array(N * N);
  if (n < 150) return maybe;
  for (let i = 0; i < N * N; i++) {
    const [r, g, b] = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
    if (bare(skin[i]) < 13 && reach(i) && (r + g + b) * n > light * 0.35 && r - g > r * 0.25 && r > b * 0.8 && !worn.some((w) => inBox(w, i))) maybe[i] = 1;
  }
  const { mark, sizes } = pieces(maybe, N, 0.5);
  const border = new Uint32Array(sizes.length);
  const against = new Uint32Array(sizes.length);
  for (let i = 0; i < maybe.length; i++) {
    if (!mark[i]) continue;
    const x = i % N;
    for (const j of [x > 1 ? i - 2 : -1, x < N - 2 ? i + 2 : -1, i - 2 * N, i + 2 * N]) {
      if (j < 0 || j >= maybe.length || mark[j] === mark[i]) continue;
      border[mark[i]]++;
      if (bare(skin[j]) >= 8) against[mark[i]]++;
    }
  }
  for (let i = 0; i < maybe.length; i++) if (mark[i] && (sizes[mark[i]] < 40 || sizes[mark[i]] > N * N * 0.05 || against[mark[i]] < border[mark[i]] * 0.45)) maybe[i] = 0;
  return maybe;
}

/** The second model's input: the picture at twice the size, and a dot on each point. */
function questionOf(px, points, gain) {
  const a = new Float32Array(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++) {
    const v = Math.max(0, Math.min(N - 1, y / 2 - 0.25));
    const y0 = Math.floor(v);
    const y1 = Math.min(N - 1, y0 + 1);
    for (let x = 0; x < SIDE; x++) {
      const u = Math.max(0, Math.min(N - 1, x / 2 - 0.25));
      const x0 = Math.floor(u);
      const x1 = Math.min(N - 1, x0 + 1);
      const [p, q] = [u - x0, v - y0];
      for (let k = 0; k < 3; k++) {
        const top = px[(y0 * N + x0) * 4 + k] * (1 - p) + px[(y0 * N + x1) * 4 + k] * p;
        const low = px[(y1 * N + x0) * 4 + k] * (1 - p) + px[(y1 * N + x1) * 4 + k] * p;
        a[(y * SIDE + x) * 4 + k] = Math.min(1, ((top * (1 - q) + low * q) * gain) / 255);
      }
    }
  }
  for (const [x, y] of points) {
    const [cx, cy] = [Math.round(x * SIDE), Math.round(y * SIDE)];
    for (let j = Math.max(0, cy - 8); j <= Math.min(SIDE - 1, cy + 8); j++) {
      for (let i = Math.max(0, cx - 8); i <= Math.min(SIDE - 1, cx + 8); i++) if ((i - cx) ** 2 + (j - cy) ** 2 <= 64) a[(j * SIDE + i) * 4 + 3] = 1;
    }
  }
  return a;
}

/**
 * Puts what was missed into `look` ({ person, head, skin }, from the first model). `parts`: from partsOf.
 * `ask(input)` runs the second model, null if there is none: then `look.doubt` says it was needed.
 */
export async function findWhole(px, look, parts, ask) {
  const { person, head, skin } = look;
  const like = skinLike(px, skin, parts);
  if (!like || !parts.hers.length) return look;
  const even = spread(like, N, N, 2); // plain skin all round: not a print, an edge or a seam
  // Inside what she wears a print may have her colour: there it has to be plain for further round.
  const wide = spread(like, N, N, 8);
  const worn = parts.hers.filter((b) => WORN.includes(b.name) && b.s >= 0.35);
  const plain = new Uint8Array(N * N);
  for (let i = 0; i < plain.length; i++) plain[i] = like[i] && even[i] > 0.72 ? 1 : 0;
  for (const b of worn) {
    for (let y = Math.max(0, Math.floor(b.y * N)); y < Math.min(N, (b.y + b.h) * N); y++) {
      for (let x = Math.max(0, Math.floor(b.x * N)); x < Math.min(N, (b.x + b.w) * N); x++) {
        const i = y * N + x;
        if (plain[i] && even[i] < 0.9 && wide[i] < 0.6) plain[i] = 0;
      }
    }
  }
  const beside = spread(Float32Array.from(person, (v) => (v > 0.5 ? 1 : 0)), N, N, 6);
  let missed = 0;
  let unsure = 0;
  for (let i = 0; i < plain.length; i++) {
    if (!plain[i] || bare(skin[i]) >= 8) continue;
    if (person[i] > 0.5) unsure++; else if (beside[i] > 0) missed++;
  }
  const points = pointsOn(parts.hers, like);
  const at = (list, [x, y]) => list[Math.min(N - 1, Math.max(0, Math.floor(y * N))) * N + Math.min(N - 1, Math.max(0, Math.floor(x * N)))];
  let reach = null;
  if (missed > N * N * DOUBT || unsure > N * N * UNSURE || points.some((p) => at(person, p) < 0.5)) {
    if (!ask) { look.doubt = true; return look; }
    const t = await ask(questionOf(px, points, gainFor(px)));
    const small = new Float32Array(N * N);
    let size = 0;
    for (let i = 0; i < small.length; i++) { small[i] = t[(Math.floor(i / N) * SIDE + (i % N)) * 2]; if (small[i] > 0.5) size++; }
    // Only if it is about her: on most of the points, and not simply everything.
    if (points.filter((p) => at(small, p) > 0.5).length >= points.length * 0.6 && size < N * N * 0.85) reach = small;
  }
  const hairy = (i) => head[i] - (skin[i] & 15) / 15 > 0.4;
  const add = new Float32Array(N * N);
  for (let i = 0; i < add.length; i++) {
    if (plain[i] && bare(skin[i]) < 8 && !hairy(i) && (reach ? reach[i] > 0.5 || reach[i] > 0.2 && person[i] > 0.5 : person[i] > 0.5)) add[i] = 1; // a curtain can pass for her clothes: `reach` knows better
  }
  leavePrints(px, add, (i) => person[i] > 0.5 && bare(skin[i]) < 8 && !hairy(i));
  const lit = litPatches(px, skin, (i) => (person[i] > 0.5 || reach?.[i] > 0.5) && !hairy(i), worn);
  for (let i = 0; i < add.length; i++) if (lit[i]) add[i] = 1;
  // Something worn that has the colour of her skin stays.
  const { mark } = pieces(add, N, 0.5);
  const garment = new Map();
  let cloth = 0;
  let same = 0;
  for (const b of worn) {
    const core = { x: b.x + b.w * 0.3, y: b.y + b.h * 0.3, w: b.w * 0.4, h: b.h * 0.4 };
    for (let y = Math.max(0, Math.floor(core.y * N)); y < Math.min(N, (core.y + core.h) * N); y++) {
      for (let x = Math.max(0, Math.floor(core.x * N)); x < Math.min(N, (core.x + core.w) * N); x++) {
        const i = y * N + x;
        if (bare(skin[i]) >= 8) continue;
        cloth++;
        if (like[i]) same++;
        if (mark[i]) garment.set(mark[i], (garment.get(mark[i]) || 0) + 1);
      }
    }
  }
  const nude = cloth > 20 && same > cloth * 0.75;
  for (let i = 0; i < add.length; i++) if (add[i] && nude && garment.get(mark[i]) > cloth * 0.3) add[i] = 0;
  const clean = spread(add, N, N, 1); // without specks and pinholes
  // `plain` keeps off the edges: from what is skin, go on over spots of its colour for a few steps. Fewer on what she wears.
  const rim = new Uint8Array(N * N);
  const on = new Uint8Array(N * N);
  for (const b of worn) for (let y = Math.max(0, Math.floor(b.y * N)); y < Math.min(N, (b.y + b.h) * N); y++) for (let x = Math.max(0, Math.floor(b.x * N)); x < Math.min(N, (b.x + b.w) * N); x++) on[y * N + x] = 1;
  let edge = [];
  for (let i = 0; i < add.length; i++) if (clean[i] > 0.5 || bare(skin[i]) >= 13) { rim[i] = 1; edge.push(i); }
  for (let step = 0; step < 4; step++) {
    const next = [];
    for (const i of edge) {
      const x = i % N;
      for (const j of [x ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N]) {
        if (j < 0 || j >= rim.length || rim[j] || !like[j] || step > 1 && on[j] || hairy(j)) continue;
        if (!(person[j] > 0.5 || reach?.[j] > 0.5) || nude && garment.get(mark[j]) > cloth * 0.3) continue;
        rim[j] = 1;
        clean[j] = 1;
        next.push(j);
      }
    }
    edge = next;
  }
  for (let i = 0; i < add.length; i++) {
    if (clean[i] > 0.5 && bare(skin[i]) < 13) {
      if (person[i] <= 0.5) (look.added ??= new Uint8Array(N * N))[i] = 1;
      skin[i] = (Math.max(skin[i] >> 4, 13 - (skin[i] & 15)) << 4) | (skin[i] & 15);
      person[i] = Math.max(person[i], 0.9);
    }
  }
  return look;
}

const REACH = 6; // how far she moves from one look to the next
/**
 * The second model can spill over onto a bed of the colour of her skin for a look or two. What it added to the room stays
 * only if two of the four looks around have skin about there too. `bodies`: stored looks, `added` is used up.
 */
export function dropSpills(bodies) {
  const shot = [];
  let n = 0;
  for (const b of bodies) { if (b.cut) n++; shot.push(n); }
  const wide = new Map(); // look -> skin and a little round it, from before any was dropped
  const around = (k) => {
    if (!wide.has(k)) {
      const near = spread(Float32Array.from(bodies[k].skin, (v) => (bare(v) >= 8 ? 1 : 0)), N, N, REACH);
      wide.set(k, Uint8Array.from(near, (v) => (v > 1e-4 ? 1 : 0)));
    }
    return wide.get(k);
  };
  const drops = bodies.map((b, k) => {
    wide.delete(k - 3);
    if (!b.added) return null;
    const near = [k - 2, k - 1, k + 1, k + 2].filter((j) => bodies[j] && shot[j] === shot[k]);
    if (near.length < 2) return null;
    const seen = near.map(around);
    const out = [];
    for (let i = 0; i < N * N; i++) if (b.added[i] && seen.reduce((s, a) => s + a[i], 0) < 2) out.push(i);
    return out;
  });
  drops.forEach((list, k) => {
    const b = bodies[k];
    delete b.added;
    for (const i of list || []) {
      b.skin[i] &= 15;
      const at = Math.floor((Math.floor(i / N) + 0.5) / N * b.h) * b.w + Math.floor(((i % N) + 0.5) / N * b.w);
      b.p[at] &= 15;
    }
  });
  return bodies;
}
