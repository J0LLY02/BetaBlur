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

/** Marks a spot of a look as her skin. */
function markSkin({ skin, p, w, h }, at) {
  skin[at] = (13 << 4) | (skin[at] & 15);
  const k = Math.floor((Math.floor(at / N) + 0.5) / N * h) * w + Math.floor(((at % N) + 0.5) / N * w);
  if (p[k] >> 4 < 13) p[k] = (13 << 4) | (p[k] & 15);
}

const BELLY = LABELS.indexOf('BELLY_EXPOSED');
const NO_BELLY = LABELS.indexOf('BELLY_COVERED');
/**
 * A pale belly is sometimes taken for clothes by the outline, while the parts are found by another model that sees
 * it is bare. Then what has the colour of the middle of it, and joins up with it, is skin too.
 */
export function bareBelly(px, person, head, look, dets) {
  const d = dets.filter((o) => o.c === BELLY && o.s >= 0.45).sort((a, b) => b.s - a.s)[0];
  if (!d || dets.some((o) => o.c === NO_BELLY && o.s * 1.3 > d.s)) return;
  const x0 = cell(d.x); const x1 = cell(d.x + d.w); const y0 = cell(d.y); const y1 = cell(d.y + d.h);
  const middle = [[], [], []];
  for (let y = cell(d.y + d.h * 0.25); y <= cell(d.y + d.h * 0.75); y += 2) {
    for (let x = cell(d.x + d.w * 0.25); x <= cell(d.x + d.w * 0.75); x += 2) for (let k = 0; k < 3; k++) middle[k].push(px[(y * N + x) * 4 + k]);
  }
  const [r, g, b] = middle.map((v) => v.sort((p, q) => p - q)[v.length >> 1]);
  const all = r + g + b;
  if (all < 60) return; // too dark to tell
  // Above and below the box too, up to her clothes, but there only where someone is.
  const reach = [cell(d.x - d.w * 0.3), cell(d.x + d.w * 1.3), cell(d.y - d.h * 0.8), cell(d.y + d.h * 1.6)];
  let her = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (person[y * N + x] > 0.5) her++;
  const found = her > (x1 - x0 + 1) * (y1 - y0 + 1) * 0.5;
  // If she is missed altogether, a wall of her colour could join in: then go no further to the sides than the box.
  if (!found) { reach[0] = x0; reach[1] = x1; }
  const done = new Uint8Array(N * N);
  for (const o of dets) { // never into what she wears
    if (o.s < 0.25 || !KINDS.some(([clothed]) => clothed === o.c)) continue;
    for (let y = cell(o.y); y <= cell(o.y + o.h); y++) done.fill(1, y * N + cell(o.x), y * N + cell(o.x + o.w) + 1);
  }
  const todo = [];
  const go = (x, y) => {
    if (x < reach[0] || x > reach[1] || y < reach[2] || y > reach[3]) return;
    const i = y * N + x;
    if (done[i]) return;
    done[i] = 1;
    const t = px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2];
    const light = t / all;
    const deep = Math.max(0, 0.9 - light) * 0.2;
    if (light < 0.4 || light > 1.5 || Math.abs(px[i * 4] / t - r / all) > 0.035 + deep || Math.abs(px[i * 4 + 1] / t - g / all) > 0.025 + deep / 2) return;
    if (head[i] > 0.3 || (found && person[i] < 0.5)) return;
    todo.push(i);
  };
  for (let y = cell(d.y + d.h * 0.35); y <= cell(d.y + d.h * 0.65); y++) for (let x = cell(d.x + d.w * 0.35); x <= cell(d.x + d.w * 0.65); x++) go(x, y);
  for (let k = 0; k < todo.length; k++) {
    const x = todo[k] % N;
    const y = (todo[k] - x) / N;
    go(x + 1, y); go(x - 1, y); go(x, y + 1); go(x, y - 1);
  }
  for (const i of todo) if (look.skin[i] >> 4 < 13) markSkin(look, i);
}

/**
 * A pale top can be taken for skin as a whole, and then its colour counts as hers. So clothes are held against her
 * skin elsewhere: what is far bluer or greener than that, where she is seen to be dressed, is not skin.
 */
export function otherColour(px, skin, dets) {
  const worn = [];
  for (const [clothed, bare] of KINDS) {
    for (const d of dets) {
      if (d.c !== clothed || d.s < 0.3) continue;
      const over = (o) => Math.min(o.x + o.w, d.x + d.w) > Math.max(o.x, d.x) && Math.min(o.y + o.h, d.y + d.h) > Math.max(o.y, d.y);
      if (!dets.some((o) => o.c === bare && o.s * 1.3 > d.s && over(o))) worn.push([cell(d.x), cell(d.y), cell(d.x + d.w), cell(d.y + d.h)]);
    }
  }
  if (!worn.length) return;
  const inside = (x, y) => worn.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
  const hers = [[], [], []];
  for (let y = 0; y < N; y += 4) {
    for (let x = 0; x < N; x += 4) {
      const i = y * N + x;
      if (Math.max(skin[i] >> 4, skin[i] & 15) >= 13 && !inside(x, y)) for (let k = 0; k < 3; k++) hers[k].push(px[i * 4 + k]);
    }
  }
  if (hers[0].length < 50) return;
  const [r, g, b] = hers.map((v) => v.sort((p, q) => p - q)[v.length >> 1] + 5);
  for (const [x0, y0, x1, y1] of worn) {
    const spots = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * N + x;
        const red = (px[i * 4] + 5) / r;
        const other = Math.max((px[i * 4 + 1] + 5) / g, ((px[i * 4 + 2] + 5) / b) * 0.92);
        // Not in deep shade, where colours say little.
        if (skin[i] >> 4 > 1 && other > red * 1.5 && other > 0.5) spots.push(i);
      }
    }
    // A few spots may be skin in coloured light. A whole cup is not.
    if (spots.length <= 300) continue;
    const all = new Float32Array(N * N);
    for (const i of spots) all[i] = 1;
    // Not right up to its edge: the skin beside it would show.
    const deep = spread(all, N, N, 3);
    for (const i of spots) if (deep[i] > 0.97) skin[i] = 16 | (skin[i] & 15);
  }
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
  bodies.forEach((look, i) => { for (const at of change[i]) markSkin(look, at); });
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
