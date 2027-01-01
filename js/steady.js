// For Glass: puts right what the outline model gets wrong for a moment, going by the looks around it.
// A bikini top must not turn to glass for a blink, and skin in deep shade is still skin.
import { LABELS } from './covers.js';
import { histogram, pieces, spread } from './outline.js';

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

const FACES = ['FACE_FEMALE', 'FACE_MALE'].map((name) => LABELS.indexOf(name));
/** A face printed on a top is half taken for a real one. Where she is clearly dressed and no face is seen, faint ones do not count. */
export function printedFaces(skin, dets) {
  const over = (o, d) => Math.min(o.x + o.w, d.x + d.w) > Math.max(o.x, d.x) && Math.min(o.y + o.h, d.y + d.h) > Math.max(o.y, d.y);
  for (const [clothed, bare] of KINDS) {
    for (const d of dets) {
      if (d.c !== clothed || d.s < 0.4 || dets.some((o) => (o.c === bare && o.s * 1.3 > d.s || FACES.includes(o.c) && o.s >= 0.15) && over(o, d))) continue;
      for (let y = cell(d.y); y <= cell(d.y + d.h); y++) for (let i = y * N + cell(d.x), end = y * N + cell(d.x + d.w); i <= end; i++) if ((skin[i] & 15) < 10) skin[i] &= 240;
    }
  }
}

const cell = (v) => Math.max(0, Math.min(N - 1, Math.floor(v * N)));

const BINS = 12; // as in outline.js
/** Which of the 12 x 12 x 12 kinds of colour a spot has. */
const kindOf = (px, i) => (((px[i * 4] * BINS) >> 8) * BINS + ((px[i * 4 + 1] * BINS) >> 8)) * BINS + ((px[i * 4 + 2] * BINS) >> 8);
const SOME = Uint16Array.from({ length: (N * N) / 4 }, (_, k) => Math.floor(k / (N / 2)) * 2 * N + (k % (N / 2)) * 2); // every fourth spot is enough to know her colours
/** Keeps the colours of her plain skin (`worn.hers`), and of each piece of clothing, with what cannot be skin in any light marked. */
function noteColours(px, person, head, skin, worn) {
  if (!worn.length) return;
  const on = new Uint8Array(N * N);
  for (const b of worn) for (let y = cell(b.y); y <= cell(b.y + b.h); y++) on.fill(1, y * N + cell(b.x), y * N + cell(b.x + b.w) + 1);
  const plain = (i) => !on[i] && Math.max(skin[i] >> 4, skin[i] & 15) >= 13;
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < N * N; i += 3) if (plain(i)) { for (let k = 0; k < 3; k++) sum[k] += px[i * 4 + k]; n++; }
  if (n < 200) return;
  const [r, g, b] = sum.map((v) => v / n + 5);
  worn.hers = histogram(SOME.map((i) => kindOf(px, i)), (k) => (plain(SOME[k]) ? 1 : 0));
  for (const box of worn) {
    box.x0 = cell(box.x);
    box.y0 = cell(box.y);
    box.wide = cell(box.x + box.w) - box.x0 + 1;
    box.high = cell(box.y + box.h) - box.y0 + 1;
    box.kinds = new Uint16Array(box.wide * box.high);
    box.other = new Uint8Array(box.wide * box.high); // 1: someone's, and not skin, going by the colour
    for (let j = 0; j < box.kinds.length; j++) {
      const i = (box.y0 + Math.floor(j / box.wide)) * N + box.x0 + (j % box.wide);
      box.kinds[j] = kindOf(px, i);
      if (person[i] < 0.8 || head[i] > 0.15) continue;
      const red = (px[i * 4] + 5) / r;
      const green = (px[i * 4 + 1] + 5) / g;
      const blue = (px[i * 4 + 2] + 5) / b;
      const light = red * 0.3 + green * 0.59 + blue * 0.11;
      if (light < 0.3 || Math.max(green, blue * 0.92) > red * 1.15) box.other[j] = 1;
    }
  }
}

/** What `steady` needs to remember of one look: shaded skin, and her clothes. `before`: the picture of the look before it. */
export function note(px, person, head, skin, dets, before = null) {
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
  noteColours(px, person, head, skin, worn);
  const lost = []; // has her colour, but was not seen as skin. Not her hair: brown has the colour of skin in shade
  const beside = []; // the same, where no one was seen: her, or the room
  if (like) {
    const kinds = SOME.map((i) => kindOf(px, i));
    const hers = histogram(kinds, (k) => (Math.max(skin[SOME[k]] >> 4, skin[SOME[k]] & 15) >= 13 ? 1 : 0));
    const room = histogram(kinds, (k) => (person[SOME[k]] < 0.2 ? 1 : 0));
    const her = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) if (person[i] > 0.5 || skin[i] >> 4 > 8) her[i] = 1;
    const round = spread(her, N, N, 10); // hemmed in by her: hers too
    for (let i = 0; i < N * N; i++) {
      if (!like[i] || wide[i] <= 0.5 || skin[i] >> 4 > 6 || head[i] >= 0.3) continue;
      const kind = kindOf(px, i);
      (person[i] > 0.5 || round[i] > 0.3 || hers[kind] > room[kind] ? lost : beside).push(i);
    }
  }
  const moved = new Uint8Array((N * N) / 8); // where something else is now than in the look before
  if (before) for (let i = 0; i < N * N; i++) if (Math.abs(px[i * 4] - before[i * 4]) + Math.abs(px[i * 4 + 1] - before[i * 4 + 1]) + Math.abs(px[i * 4 + 2] - before[i * 4 + 2]) > 36) moved[i >> 3] |= 1 << (i & 7);
  return { moved, shade: Uint16Array.from(shade), lost: Uint16Array.from(lost), beside: Uint16Array.from(beside), worn, hers: worn.length ? worn.hers : null };
}

/** Skin taken for clothes is marked as skin, unless it is there most of the clip: then she wears something of that colour. */
function addShade(bodies) {
  const sizes = bodies.map((b) => b.seen.shade.length).sort((a, b) => a - b);
  const usual = sizes[sizes.length >> 1];
  for (const { skin, seen: { shade } } of bodies) {
    if (shade.length > 400 && shade.length > usual * 3) for (const i of shade) skin[i] = (12 << 4) | (skin[i] & 15);
  }
}

/**
 * A leg can go missing for a look or two. Where there was skin just before and just after, and its colour is still there, it
 * is put back. Where no one at all is seen, only if it has looked the same all the while. Otherwise she moved, and the room
 * beside her happens to have the colour.
 */
function fillGaps(bodies) {
  const change = bodies.map((look, i) => {
    const near = [-1, 1].map((step) => {
      const list = [];
      for (let j = i + step; bodies[j] && Math.abs(bodies[j].t - look.t) <= GAP && !(step < 0 ? bodies[j + 1] : bodies[j]).cut; j += step) list.push(j);
      return list;
    });
    const was = (j, at) => bodies[j].skin[at] >> 4 > 8;
    const moved = (j, at) => bodies[j].seen.moved[at >> 3] >> (at & 7) & 1;
    return [
      ...look.seen.lost.filter((at) => near.every((list) => list.some((j) => was(j, at)))),
      ...look.seen.beside.filter((at) => near.every((list) => {
        for (const j of list) { // nearest first
          if (moved(j < i ? j + 1 : j, at)) return false;
          if (was(j, at)) return true;
        }
        return false;
      })),
    ];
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

const AROUND = 1.5; // seconds either side that tell the colours of her clothes
const PIECE = 0.06; // a piece of clothing has such colours on at least this much of its box
/**
 * A hand in front, or a print with a face on it, makes the outline take clothes for skin in some looks and not in others.
 * So the colours of what she wears are learnt from the looks around, and what has them is left alone in all of them: marked
 * in `look.worn`. Only on a piece that is clearly clothing, and only colours that bare skin does not have in any light.
 */
function rememberClothes(bodies) {
  const shots = [];
  bodies.forEach((look, i) => shots.push(i ? shots[i - 1] + (look.cut ? 1 : 0) : 0));
  const marks = [];
  for (let kind = 0; kind < KINDS.length; kind++) {
    // The colours of each piece that the outline agrees is clothing.
    const bits = bodies.map(({ seen, skin }) => seen.worn.filter((b) => b.kind === kind && b.kinds && b.clothed >= 0.4 && b.clothed >= b.bare * 1.3).map((b) => {
      const colours = [];
      for (let j = 0; j < b.kinds.length; j++) if (b.other[j] && skin[(b.y0 + Math.floor(j / b.wide)) * N + b.x0 + (j % b.wide)] >> 4 < 3) colours.push(b.kinds[j]);
      return { b, colours, share: colours.length / b.kinds.length };
    }));
    bodies.forEach((look, i) => {
      if (!bits[i].length) return;
      const near = [];
      let bare = 0;
      for (const step of [-1, 1]) {
        for (let j = step < 0 ? i : i + 1; bodies[j] && shots[j] === shots[i] && Math.abs(bodies[j].t - look.t) <= AROUND; j += step) {
          near.push(j);
          if (bodies[j].seen.worn.some((b) => b.kind === kind && b.bare >= 0.3 && b.bare > b.clothed * 0.77)) bare++;
        }
      }
      const around = near.flatMap((j) => bits[j]);
      const shares = around.map((p) => p.share).sort((a, b) => a - b);
      if (around.length < 6 || shares[Math.floor(shares.length * 0.7)] < PIECE || bare > near.length * 0.1) return; // the outline may miss it in most of them
      const all = new Uint16Array(around.reduce((s, p) => s + p.colours.length, 0));
      let at = 0;
      for (const p of around) { all.set(p.colours, at); at += p.colours.length; }
      const clothes = histogram(all, () => 1);
      const hers = new Float32Array(BINS ** 3);
      let n = 0;
      for (const j of near) if (bodies[j].seen.hers) { n++; for (let k = 0; k < hers.length; k++) hers[k] += bodies[j].seen.hers[k]; }
      for (const { b } of bits[i]) {
        const is = Float32Array.from(b.kinds, (k, j) => (b.other[j] && clothes[k] > 4e-4 && clothes[k] > 3 * (hers[k] / n) ? 1 : 0));
        marks.push({ look, b, is: whole(is, b.wide, b.high) });
      }
    });
  }
  for (const { look, b, is } of marks) {
    look.worn ??= new Uint8Array((N * N) / 8);
    for (let j = 0; j < is.length; j++) {
      if (!is[j]) continue;
      const i = (b.y0 + Math.floor(j / b.wide)) * N + b.x0 + (j % b.wide);
      look.worn[i >> 3] |= 1 << (i & 7);
      look.skin[i] &= 15;
    }
  }
}
/** Drops specks, and fills small holes all the way round: part of a print may have the colour of skin. */
function whole(is, w, h) {
  const least = is.length * 0.01;
  const big = pieces(is, w, 0.5);
  const out = Float32Array.from(is, (v, i) => (v && big.sizes[big.mark[i]] >= least ? 1 : 0));
  const gaps = pieces(out.map((v) => 1 - v), w, 0.5);
  const open = new Set();
  for (let x = 0; x < w; x++) { open.add(gaps.mark[x]); open.add(gaps.mark[(h - 1) * w + x]); }
  for (let y = 0; y < h; y++) { open.add(gaps.mark[y * w]); open.add(gaps.mark[y * w + w - 1]); }
  for (let i = 0; i < out.length; i++) if (!out[i] && !open.has(gaps.mark[i]) && gaps.sizes[gaps.mark[i]] < out.length * 0.06) out[i] = 1;
  return out;
}

/** Puts the looks of a clip right, in place. */
export function steady(bodies) {
  if (!bodies.length) return bodies;
  fillGaps(bodies);
  addShade(bodies);
  keepClothes(bodies);
  rememberClothes(bodies);
  for (const b of bodies) delete b.seen;
  return bodies;
}
