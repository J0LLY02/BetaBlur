// For Glass: puts right what the outline model gets wrong for a moment, going by the looks around it.
// A bikini top must not turn to glass for a blink, and skin in deep shade is still skin.
import { LABELS } from './covers.js';
import { spread } from './outline.js';

const N = 256; // side of a look
const G = 16; // side of the small copy of a piece of clothing
const WINDOW = 0.45; // seconds either side to go by
const GAP = 0.21; // the same, for a leg that goes missing
const KINDS = [
  ['FEMALE_BREAST_COVERED', 'FEMALE_BREAST_EXPOSED'],
  ['FEMALE_GENITALIA_COVERED', 'FEMALE_GENITALIA_EXPOSED'],
  ['BUTTOCKS_COVERED', 'BUTTOCKS_EXPOSED'],
].map((pair) => pair.map((name) => LABELS.indexOf(name)));

/** Which spots have the colour of her skin, give or take shade. Null if that says nothing, as in coloured light. */
function skinColoured(px, skin) {
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < N * N; i++) {
    if (skin[i] >> 4 < 13) continue;
    for (let k = 0; k < 3; k++) sum[k] += px[i * 4 + k];
    n++;
  }
  const all = sum[0] + sum[1] + sum[2];
  const r = sum[0] / all;
  const g = sum[1] / all;
  if (n < N * N * 0.02 || r < 0.36) return null;
  const like = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const t = px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2];
    const light = (t * n) / all;
    if (light < 0.2 || light > 1.5) continue;
    const deep = Math.max(0, 0.9 - light) * 0.25; // shade makes skin redder
    const red = px[i * 4] / t - r;
    const green = px[i * 4 + 1] / t - g;
    if (red > -0.05 && red < 0.05 + deep && green > -0.035 - deep / 2 && green < 0.03) like[i] = 1;
  }
  return like;
}

const cell = (v) => Math.max(0, Math.min(N - 1, Math.floor(v * N)));

/** What `steady` needs to remember of one look: shaded skin, and her clothes. */
export function note(px, person, head, skin, dets) {
  const like = skinColoured(px, skin);
  const wide = like && spread(like, N, N, 5);
  const shade = [];
  if (like) for (let i = 0; i < N * N; i++) if (like[i] && wide[i] > 0.8 && skin[i] >> 4 < 10 && person[i] > 0.85 && head[i] < 0.15) shade.push(i);
  const worn = [];
  KINDS.forEach(([clothed, bare], kind) => {
    const boxes = [];
    for (const d of dets.filter((o) => (o.c === clothed || o.c === bare) && o.s >= 0.25).sort((a, b) => b.s - a.s)) {
      const same = boxes.find((b) => Math.abs(b.x + b.w / 2 - d.x - d.w / 2) < b.w * 0.4 && Math.abs(b.y + b.h / 2 - d.y - d.h / 2) < b.h * 0.4);
      const box = same ?? { kind, x: d.x, y: d.y, w: d.w, h: d.h, clothed: 0, bare: 0 };
      if (d.c === clothed) box.clothed = Math.max(box.clothed, d.s); else box.bare = Math.max(box.bare, d.s);
      if (!same) boxes.push(box);
    }
    for (const b of boxes) {
      b.skin = new Uint8Array(G * G);
      b.flesh = new Uint8Array(G * G); // a good piece of plain skin, such as an arm in front
      for (let j = 0; j < G * G; j++) {
        const i = cell(b.y + ((Math.floor(j / G) + 0.5) / G) * b.h) * N + cell(b.x + (((j % G) + 0.5) / G) * b.w);
        b.skin[j] = skin[i] >> 4;
        b.flesh[j] = !like || wide[i] > 0.85 ? 1 : 0;
      }
      worn.push(b);
    }
  });
  const lost = []; // has her colour, but no one was seen there
  if (like) for (let i = 0; i < N * N; i++) if (like[i] && wide[i] > 0.5 && skin[i] >> 4 < 7) lost.push(i);
  return { shade: Uint16Array.from(shade), lost: Uint16Array.from(lost), worn };
}

/** Skin taken for clothes is marked as skin, unless it is there most of the clip: then she wears something of that colour. */
function addShade(bodies) {
  const sizes = bodies.map((b) => b.seen.shade.length).sort((a, b) => a - b);
  const usual = sizes[sizes.length >> 1];
  for (const { skin, seen: { shade } } of bodies) {
    if (shade.length > 400 && shade.length > usual * 3) for (const i of shade) skin[i] = (12 << 4) | (skin[i] & 15);
  }
}

/** A leg can go missing for a look or two. Where there was skin just before and just after, and its colour is still there, it is put back. */
function fillGaps(bodies) {
  const change = bodies.map((look, i) => {
    const near = [-1, 1].map((step) => {
      const list = [];
      for (let j = i + step; bodies[j] && Math.abs(bodies[j].t - look.t) <= GAP && !(step < 0 ? bodies[j + 1] : bodies[j]).cut; j += step) list.push(bodies[j].skin);
      return list;
    });
    return look.seen.lost.filter((at) => near.every((list) => list.some((skin) => skin[at] >> 4 > 8)));
  });
  bodies.forEach((look, i) => {
    const { skin, p, w, h } = look;
    for (const at of change[i]) {
      skin[at] = (13 << 4) | (skin[at] & 15);
      const k = Math.floor((Math.floor(at / N) + 0.5) / N * h) * w + Math.floor(((at % N) + 0.5) / N * w);
      if (p[k] >> 4 < 13) p[k] = (13 << 4) | (p[k] & 15);
    }
  });
}

/** Clothes taken for skin in a look or two go back to how they were in the looks around, moved along with her. */
function keepClothes(bodies) {
  const change = [];
  const dressed = (b) => b.clothed >= 0.4 && b.clothed >= b.bare * 1.3;
  /** The same piece of clothing in the next look over, or null. */
  const next = (b, look) => {
    let best = null;
    let least = b.w * 0.55;
    for (const o of look.seen.worn) {
      const far = Math.hypot(o.x + o.w / 2 - b.x - b.w / 2, o.y + o.h / 2 - b.y - b.h / 2);
      if (o.kind === b.kind && far < least) { least = far; best = o; }
    }
    return best;
  };
  bodies.forEach((look, i) => {
    for (const b of look.seen.worn) {
      const same = [b];
      for (const step of [-1, 1]) {
        let at = b;
        for (let j = i + step; bodies[j] && Math.abs(bodies[j].t - look.t) <= WINDOW && !(step < 0 ? bodies[j + 1] : bodies[j]).cut; j += step) {
          const o = next(at, bodies[j]);
          if (o) same.push(at = o);
        }
      }
      const good = same.filter(dressed);
      if (same.length < 6 || good.length < same.length * 0.7 || same.filter((o) => o.bare >= 0.4 && o.bare > o.clothed).length > same.length * 0.15) continue;
      const usual = new Uint8Array(G * G);
      for (let j = 0; j < G * G; j++) usual[j] = good.map((o) => o.skin[j]).sort((p, q) => p - q)[good.length >> 1];
      change.push({ look, b, usual });
    }
  });
  for (const { look: { skin }, b, usual } of change) {
    const mix = (list, u, v) => { // between the middles of the small squares
      const x = Math.max(0, Math.min(G - 1, u * G - 0.5));
      const y = Math.max(0, Math.min(G - 1, v * G - 0.5));
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const x1 = Math.min(G - 1, x0 + 1);
      const y1 = Math.min(G - 1, y0 + 1);
      return (list[y0 * G + x0] * (x0 + 1 - x) + list[y0 * G + x1] * (x - x0)) * (y0 + 1 - y) + (list[y1 * G + x0] * (x0 + 1 - x) + list[y1 * G + x1] * (x - x0)) * (y - y0);
    };
    for (let y = cell(b.y); y <= cell(b.y + b.h); y++) {
      for (let x = cell(b.x); x <= cell(b.x + b.w); x++) {
        const i = y * N + x;
        const u = ((x + 0.5) / N - b.x) / b.w;
        const v = ((y + 0.5) / N - b.y) / b.h;
        const was = mix(usual, u, v);
        if ((skin[i] >> 4) - was > 3 && mix(b.flesh, u, v) < 0.5) skin[i] = (Math.round(was) << 4) | (skin[i] & 15);
      }
    }
  }
}

/** Puts the looks of a clip right, in place. */
export function steady(bodies) {
  if (!bodies.length) return bodies;
  fillGaps(bodies);
  addShade(bodies);
  keepClothes(bodies);
  for (const b of bodies) delete b.seen;
  return bodies;
}
