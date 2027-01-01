import test from 'node:test';
import assert from 'node:assert/strict';
import { LABELS, leaveClothes } from '../js/covers.js';
import { glassAt, isCut } from '../js/body.js';
import { jumped, sureOf } from '../js/body.js';
import { bareBelly, note, otherColour, printedFaces, steady } from '../js/steady.js';

const N = 256;
const id = (name) => LABELS.indexOf(name);
const CLOTHED = id('FEMALE_BREAST_COVERED');
const BARE = id('FEMALE_BREAST_EXPOSED');
const box = { x: 0.3, y: 0.3, w: 0.3, h: 0.2 };
const at = (x, y) => Math.floor(y * N) * N + Math.floor(x * N);
const within = (x, y, b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;

/** Looks of a woman in the middle of the picture. `paint(i, x, y)` gives [colour, skin 0..15, hair 0..1] or nothing for plain skin. `room(i, x, y)`: the colour beside her, and how much it is taken for skin. */
function looks(count, paint, detsOf = () => [], room = () => [[60, 70, 120], 0]) {
  let before = null;
  return Array.from({ length: count }, (_, i) => {
    const head = new Float32Array(N * N);
    const px = new Uint8ClampedArray(N * N * 4);
    const person = new Float32Array(N * N);
    const skin = new Uint8Array(N * N);
    for (let k = 0; k < N * N; k++) {
      const x = (k % N) / N;
      const y = Math.floor(k / N) / N;
      const her = x > 0.2 && x < 0.8;
      const [colour, bare, hair = 0] = (her && paint(i, x, y)) || (her ? [[200, 140, 115], 15] : room(i, x, y));
      px.set([...colour, 255], k * 4);
      person[k] = her || bare > 8 ? 1 : 0;
      head[k] = hair;
      skin[k] = bare << 4;
    }
    const seen = note(px, person, head, skin, detsOf(i), before);
    before = px;
    return { t: i / 15, w: 64, h: 64, p: new Uint8Array(64 * 64).fill(0xf0), him: null, cut: false, skin, seen };
  });
}

test('a blink of "bare" among clear looks at a bikini does not count', () => {
  const frames = Array.from({ length: 30 }, (_, i) => ({ t: i / 15, dets: [{ c: i === 15 ? BARE : CLOTHED, s: 0.75, ...box }] }));
  assert.equal(leaveClothes(frames)[15].dets.length, 0);
  assert.equal(leaveClothes(frames)[14].dets.length, 1);
});

test('a real flash of a fifth of a second still counts', () => {
  const frames = Array.from({ length: 30 }, (_, i) => ({ t: i / 15, dets: [{ c: i >= 14 && i < 17 ? BARE : CLOTHED, s: 0.75, ...box }] }));
  for (const i of [14, 15, 16]) assert.equal(leaveClothes(frames)[i].dets.length, 1);
});

test('clothes in another shot say nothing about this one', () => {
  const frames = Array.from({ length: 30 }, (_, i) => ({ t: i / 15, dets: [{ c: i === 15 ? BARE : CLOTHED, s: 0.75, ...box }] }));
  assert.equal(leaveClothes(frames, (t) => (t >= 1 && t < 1.05 ? 1 : 0))[15].dets.length, 1);
});

test('a print taken for skin in one look goes back to clothes, an arm in front does not', () => {
  const dets = () => [{ c: CLOTHED, s: 0.8, ...box }];
  const print = [[60, 120, 200], 1];
  const wrong = looks(15, (i, x, y) => within(x, y, box) && (i === 7 ? [print[0], 14] : print), dets);
  assert.ok(steady(wrong)[7].skin[at(0.45, 0.4)] >> 4 < 4);
  const arm = looks(15, (i, x, y) => within(x, y, box) && (i === 7 ? null : print), dets);
  assert.equal(steady(arm)[7].skin[at(0.45, 0.4)] >> 4, 15);
});

test('a bare chest is never put back to clothes', () => {
  const bare = looks(15, () => null, (i) => [{ c: i % 3 ? BARE : CLOTHED, s: 0.6, ...box }]);
  for (const b of steady(bare)) assert.equal(b.skin[at(0.45, 0.4)] >> 4, 15);
});

test('a leg that goes missing for two looks is put back', () => {
  const leg = { x: 0.3, y: 0.6, w: 0.2, h: 0.3 };
  const b = steady(looks(15, (i, x, y) => within(x, y, leg) && (i === 7 || i === 8) && [[190, 133, 109], 1]));
  for (const i of [7, 8]) assert.ok(b[i].skin[at(0.4, 0.75)] >> 4 > 10);
});

test('skin in shade counts as skin, a garment of that colour all through does not', () => {
  const shade = [[100, 64, 50], 3];
  const some = steady(looks(20, (i, x, y) => y > 0.7 && i < 5 && shade));
  assert.ok(some[2].skin[at(0.5, 0.85)] >> 4 > 10);
  const always = steady(looks(20, (i, x, y) => y > 0.7 && shade));
  assert.equal(always[2].skin[at(0.5, 0.85)] >> 4, 3);
});

test('a box that reaches past her is not filled as a square', () => {
  const p = new Uint8Array(64 * 64);
  for (let k = 0; k < p.length; k++) if (k % 64 >= 32) p[k] = 0xf0;
  const body = { t: 0, w: 64, h: 64, p, him: null, skin: new Uint8Array(N * N) };
  const must = (g, x, y) => g[((N - 1 - Math.floor(y * N)) * N + Math.floor(x * N)) * 4 + 1];
  const half = glassAt([body], 0, { boxes: [{ x: 0.3, y: 0.3, w: 0.4, h: 0.4 }] });
  assert.ok(must(half, 0.35, 0.5) < 60); // the room beside her
  assert.equal(must(half, 0.6, 0.5), 255); // her
  const nobody = glassAt([{ ...body, p: new Uint8Array(64 * 64) }], 0, { boxes: [{ x: 0.3, y: 0.3, w: 0.4, h: 0.4 }] });
  assert.equal(must(nobody, 0.5, 0.5), 255); // not sure: covered
  assert.ok(must(nobody, 0.31, 0.31) < 60); // but no corners
});

test('a fast arm is not a cut', () => {
  const room = Float32Array.from({ length: 256 }, (_, i) => 40 + (i % 16) * 12);
  const arm = room.map((v, i) => (i % 16 < 5 ? v + 75 : v));
  const other = room.map((v, i) => 40 + (15 - (i % 16)) * 12);
  assert.equal(isCut(room, arm), false);
  assert.equal(isCut(room, other), true);
});

test('a pale belly taken for clothes is skin when the parts say it is bare, up to the clothes', () => {
  const px = new Uint8ClampedArray(N * N * 4);
  for (let k = 0; k < N * N; k++) px.set(k / N / N > 0.7 ? [30, 35, 70, 255] : [235, 205, 192, 255], k * 4);
  const belly = { s: 0.8, x: 0.4, y: 0.5, w: 0.2, h: 0.15 };
  const look = () => ({ skin: new Uint8Array(N * N).fill(16), p: new Uint8Array(64 * 64), w: 64, h: 64 });
  const bare = look();
  bareBelly(px, new Float32Array(N * N).fill(1), new Float32Array(N * N), bare, [{ c: id('BELLY_EXPOSED'), ...belly }]);
  assert.equal(bare.skin[at(0.5, 0.57)] >> 4, 13);
  assert.equal(bare.skin[at(0.5, 0.45)] >> 4, 13); // her ribs
  assert.equal(bare.skin[at(0.5, 0.72)] >> 4, 1); // a dark bikini
  const top = look();
  bareBelly(px, new Float32Array(N * N).fill(1), new Float32Array(N * N), top, [{ c: id('BELLY_COVERED'), ...belly }]);
  assert.equal(top.skin[at(0.5, 0.57)] >> 4, 1);
});

test('a belly where no one was seen at all is covered up to the top and the bottoms, but not beside it', () => {
  const px = new Uint8ClampedArray(N * N * 4);
  for (let k = 0; k < N * N; k++) { const y = k / N / N; px.set(y > 0.7 || y < 0.42 ? [30, 35, 70, 255] : [235, 205, 192, 255], k * 4); }
  const bare = { skin: new Uint8Array(N * N).fill(16), p: new Uint8Array(64 * 64), w: 64, h: 64 };
  bareBelly(px, new Float32Array(N * N), new Float32Array(N * N), bare, [{ c: id('BELLY_EXPOSED'), s: 0.8, x: 0.4, y: 0.5, w: 0.2, h: 0.1 }]);
  assert.equal(bare.skin[at(0.5, 0.45)] >> 4, 13); // above the box
  assert.equal(bare.skin[at(0.5, 0.64)] >> 4, 13); // below it
  assert.equal(bare.skin[at(0.35, 0.55)] >> 4, 1); // the wall
  assert.equal(bare.skin[at(0.5, 0.72)] >> 4, 1);
});

test('an arm in another place is worth a look in between, a small move is not', () => {
  const look = (x0) => { const skin = new Uint8Array(N * N); for (let y = 60; y < 160; y++) skin.fill(208, y * N + x0, y * N + x0 + 40); return { skin }; };
  assert.equal(jumped(look(20), look(120)), true);
  assert.equal(jumped(look(20), look(30)), false);
});

test('a pale blue top taken for skin is not skin, but skin in it stays, and so does a bare one', () => {
  const px = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) px.set(y > 128 && x > 128 && y < 200 && x < 200 ? [120, 190, 208, 255] : [205, 155, 130, 255], (y * N + x) * 4);
  const top = { x: 0.45, y: 0.45, w: 0.35, h: 0.35 };
  const after = (...dets) => { const skin = new Uint8Array(N * N).fill(14 << 4); otherColour(px, skin, dets); return skin; };
  const clothed = { c: id('FEMALE_BREAST_COVERED'), s: 0.6, ...top };
  const worn = after(clothed);
  assert.ok(worn[at(0.65, 0.65)] >> 4 < 4);
  assert.equal(worn[at(0.47, 0.47)] >> 4, 14); // skin beside the cup
  assert.equal(worn[at(130.5 / N, 0.65)] >> 4, 14); // just inside its edge: cleared up to there, the skin beside it shows
  assert.equal(after({ ...clothed, c: id('FEMALE_BREAST_EXPOSED') })[at(0.65, 0.65)] >> 4, 14);
  assert.equal(after(clothed, { ...clothed, c: id('FEMALE_BREAST_EXPOSED'), s: 0.55 })[at(0.65, 0.65)] >> 4, 14); // not sure enough
  for (let k = 0; k < N * N; k++) if (k % N > 145) px.set([205, 155, 130, 255], k * 4); // only a strip of it left
  assert.equal(after({ ...clothed, y: 0.7, h: 0.05 })[at(0.53, 0.72)] >> 4, 14);
});

test('what the looks on both sides saw is not lost in the one between, what only one saw may be', () => {
  const look = (...v) => ({ skin: Uint8Array.from(v, (n) => n << 4), person: Float32Array.from(v, (n) => n / 15) });
  const half = sureOf(look(14, 14, 0), look(0, 0, 3), look(13, 1, 0));
  assert.deepEqual([...half.skin].map((v) => v >> 4), [13, 1, 3]);
  assert.ok(half.person[0] > 0.8);
});

const skinAt = (look, x, y) => look.skin[at(x, y)] >> 4;
test('hair an arm went past is not skin, though it has the colour of skin in shade', () => {
  const hair = { x: 0.3, y: 0.1, w: 0.2, h: 0.2 };
  // An arm is in front of it in every look but one.
  const b = steady(looks(15, (i, x, y) => within(x, y, hair) && i === 7 && [[120, 76, 58], 1, 0.9]));
  assert.ok(skinAt(b[7], 0.4, 0.2) < 5);
});
test('the wall an arm just left is not skin, a leg that was there all along is', () => {
  const beside = { x: 0.84, y: 0.3, w: 0.1, h: 0.4 };
  const cream = [205, 175, 150]; // close to her colour
  // Her arm waves past a cream wall: there in most looks, gone in the one between.
  const wall = steady(looks(15, () => null, () => [], (i, x, y) => (within(x, y, beside) && i !== 7 ? [[200, 140, 115], 15] : [cream, 0])));
  assert.ok(skinAt(wall[7], 0.89, 0.5) < 5);
  // The same place, looking the same all the while: it was only missed.
  const leg = steady(looks(15, () => null, () => [], (i, x, y) => (within(x, y, beside) ? [[200, 140, 115], i === 7 ? 0 : 15] : [[60, 70, 120], 0])));
  assert.ok(skinAt(leg[7], 0.89, 0.5) > 8);
});
test('a face printed on a top is not hers, a real one in front of it is', () => {
  const skin = () => new Uint8Array(N * N).fill((3 << 4) | 6);
  const top = { c: CLOTHED, s: 0.7, ...box };
  const print = skin();
  printedFaces(print, [top]);
  assert.equal(print[at(0.4, 0.4)], 3 << 4);
  assert.equal(print[at(0.8, 0.8)], (3 << 4) | 6);
  const real = skin();
  printedFaces(real, [top, { c: id('FACE_FEMALE'), s: 0.5, ...box, y: 0.15 }]);
  assert.equal(real[at(0.4, 0.4)], (3 << 4) | 6);
  const bare = skin();
  printedFaces(bare, [top, { ...top, c: BARE, s: 0.6 }]);
  assert.equal(bare[at(0.4, 0.4)], (3 << 4) | 6);
});

const TOP = { x: 0.34, y: 0.34, w: 0.22, h: 0.12 };
const dressedAs = (colour, missed) => looks(40, (i, x, y) => within(x, y, TOP) && [colour, missed(i) ? 14 : 0], () => [{ c: CLOTHED, s: 0.75, ...box }]);
const isWorn = (look, x, y) => !!(look.worn?.[at(x, y) >> 3] >> (at(x, y) & 7) & 1);
test('clothes taken for skin for a whole second are still clothes, by their colour', () => {
  const b = steady(dressedAs([30, 150, 190], (i) => i >= 12 && i < 27)); // a blue top
  for (const i of [5, 14, 19, 25]) {
    assert.ok(skinAt(b[i], 0.45, 0.4) < 3, `look ${i}`);
    assert.ok(isWorn(b[i], 0.45, 0.4));
    assert.ok(skinAt(b[i], 0.45, 0.48) > 12, 'the skin below it is skin');
    assert.ok(!isWorn(b[i], 0.45, 0.48));
  }
});
test('what has the colour of skin, or of a nipple, is never taken for clothes', () => {
  for (const colour of [[200, 140, 115], [150, 88, 78], [215, 130, 125], [120, 76, 62], [235, 180, 155]]) {
    const b = steady(dressedAs(colour, (i) => i >= 12 && i < 27));
    assert.ok(!isWorn(b[19], 0.45, 0.4), String(colour));
    assert.ok(skinAt(b[19], 0.45, 0.4) > 12, String(colour));
  }
});
test('nothing is taken for clothes where she is seen bare', () => {
  const b = steady(looks(40, (i, x, y) => within(x, y, TOP) && [[30, 150, 190], i % 2 ? 14 : 0], (i) => [{ c: CLOTHED, s: 0.75, ...box }, ...(i % 4 === 0 ? [{ c: BARE, s: 0.7, ...box }] : [])]));
  assert.ok(!b.some((look) => look.worn));
});
test('glass leaves alone what both looks around know she wears', () => {
  const b = steady(dressedAs([30, 150, 190], () => false));
  const g = glassAt(b, b[10].t + 0.01, { boxes: [] });
  const j = ((N - 1 - Math.floor(0.4 * N)) * N + Math.floor(0.45 * N)) * 4;
  assert.equal(g[j], 0);
  assert.equal(g[j + 2], 150);
});
