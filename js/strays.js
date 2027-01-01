// Bits of her the outline model does not see at all: fingers against a pale ceiling, an arm beside her hair. They have
// colours that are common on her and rare in the room, they touch her, and they are gone when she is somewhere else.
import { histogram, pieces, spread } from './outline.js';

const N = 256; // side of a look
const BINS = 12;
const AROUND = 3; // seconds either side to see what the room looks like without her
const RARE = 4; // times more common on her than in the room
const COMMON = 0.15; // of how common a colour of hers is on average
const LEAST = 12; // such spots in a piece
// Joined on to those: shaded skin, which is rarer on her.
const SHADED = 1.5;
const SELDOM = 0.03;
// Measured on dancing: a thin hand touches her along 0.14 of its border, a wall that only meets her hand 0.09. What is beside
// her and also there without her is the room: 0.9 of its spots or more. Of hers, 0.1 at most.
const TOUCHES = 0.1;
const ROOM = 0.4;
const SOME = Uint16Array.from({ length: (N * N) / 4 }, (_, k) => Math.floor(k / (N / 2)) * 2 * N + (k % (N / 2)) * 2); // enough to know the colours

const kindOf = (px, i) => (((px[i * 4] * BINS) >> 8) * BINS + ((px[i * 4 + 1] * BINS) >> 8)) * BINS + ((px[i * 4 + 2] * BINS) >> 8);

/** Pieces that may be hers, in one look: [{ at, by }], the spots of each and the spots of someone beside it. */
export function findStrays(px, person, skin) {
  const sure = (i) => Math.max(skin[i] >> 4, skin[i] & 15);
  const kinds = SOME.map((i) => kindOf(px, i));
  let n = 0;
  const hers = histogram(kinds, (k) => (sure(SOME[k]) >= 13 ? (n++, 1) : 0));
  if (n < 75) return [];
  const room = histogram(kinds, (k) => (person[SOME[k]] < 0.2 ? 1 : 0));
  let usual = 0;
  for (const v of hers) usual += v * v;
  const maybe = new Float32Array(N * N);
  const open = (i) => person[i] < 0.5 && sure(i) < 13; // surely skin but not counted as someone: keepSkin turned it down, as a wall
  const clear = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    if (!open(i)) continue;
    const k = kindOf(px, i);
    if (hers[k] > SHADED * room[k] && hers[k] > SELDOM * usual) maybe[i] = 1;
    if (hers[k] > RARE * room[k] && hers[k] > COMMON * usual) clear[i] = 1;
  }
  const even = spread(maybe, N, N, 1); // without specks and pinholes
  for (let i = 0; i < N * N; i++) maybe[i] = even[i] > 0.5 && open(i) ? 1 : 0;
  const { mark, sizes } = pieces(maybe, N, 0.5);
  const sharp = new Uint32Array(sizes.length);
  for (let i = 0; i < N * N; i++) if (clear[i]) sharp[mark[i]]++;
  const found = sizes.map((size, m) => (m && sharp[m] >= LEAST && sharp[m] > size * 0.5 ? { at: [], by: [], border: 0, refused: 0 } : null));
  for (let i = 0; i < N * N; i++) {
    const piece = found[mark[i]];
    if (!piece) continue;
    piece.at.push(i);
    const x = i % N;
    for (const j of [x > 1 ? i - 2 : -1, x < N - 2 ? i + 2 : -1, i - 2 * N, i + 2 * N]) {
      if (j < 0 || j >= N * N || mark[j] === mark[i]) continue;
      piece.border++;
      if (person[j] > 0.5) piece.by.push(j);
      else if (sure(j) >= 13) piece.refused++;
    }
  }
  return found.filter((p) => p && p.by.length >= p.border * TOUCHES && p.refused < p.border * 0.1); // or the rim of that wall
}

/** Puts them back in the outlines of a clip, given in time order. Only the pictures of the last few seconds are held. */
export function createStrays() {
  const held = [];
  let shot = 0;
  const small = (px) => Uint16Array.from({ length: N * N }, (_, i) => ((px[i * 4] >> 3) << 11) | ((px[i * 4 + 1] >> 2) << 5) | (px[i * 4 + 2] >> 3));
  const far = (p, q, i) => { const a = p[i]; const b = q[i]; return Math.abs((a >> 11) - (b >> 11)) * 8 + Math.abs(((a >> 5) & 63) - ((b >> 5) & 63)) * 4 + Math.abs((a & 31) - (b & 31)) * 8; };
  /** Whether a piece looks the same when nobody is there. */
  const isRoom = (look, at) => {
    const others = held.filter((o) => o.shot === look.shot && Math.abs(o.t - look.t) >= 0.15 && Math.abs(o.t - look.t) <= AROUND);
    let known = 0;
    let same = 0;
    for (const i of at) {
      let n = 0;
      let like = 0;
      for (const o of others) if (o.empty[i >> 3] >> (i & 7) & 1) { n++; if (far(o.px, look.px, i) < 45) like++; }
      if (n < 3) continue;
      known++;
      if (like > n * 0.3) same++;
    }
    return known > at.length * 0.3 && same >= known * ROOM;
  };
  const settle = (look) => {
    const { body: { skin, p, w, h, him } } = look;
    const k = (i) => Math.floor((Math.floor(i / N) + 0.5) / N * h) * w + Math.floor(((i % N) + 0.5) / N * w);
    for (const { at, by } of look.found) {
      if (him && by.filter((i) => him[k(i)]).length > by.length / 2 || isRoom(look, at)) continue; // his, or the room
      for (const i of at) {
        if (skin) skin[i] = (13 << 4) | (skin[i] & 15);
        if (p[k(i)] >> 4 < 13) p[k(i)] = (13 << 4) | (p[k(i)] & 15);
      }
    }
    look.found = null;
  };
  return {
    /** `body`: the stored outline to put right, a few seconds from now. */
    add(t, body, px, person, skin) {
      if (body.cut) shot++;
      const empty = new Uint8Array((N * N) / 8);
      for (let i = 0; i < N * N; i++) if (person[i] < 0.5) empty[i >> 3] |= 1 << (i & 7);
      held.push({ t, shot, body, px: small(px), empty, found: findStrays(px, person, skin) });
      for (const look of held) if (look.found && look.t < t - AROUND) settle(look);
      while (held[0].t < t - 2 * AROUND) held.shift();
    },
    end() { for (const look of held) if (look.found) settle(look); held.length = 0; },
  };
}
