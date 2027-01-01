// Made-up pictures only: patches of plain colour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LABELS } from '../js/covers.js';
import { SIDE, dropSpills, findWhole, gainFor, partsOf } from '../js/whole.js';

const N = 256;
const [SKIN, ROOM, BLACK, TEAL, PINK] = [[215, 165, 145], [90, 110, 150], [25, 25, 28], [40, 160, 170], [215, 90, 190]];
const HEAD = [100, 10, 56, 50];
const BODY = [70, 60, 116, 190];
const TOP = [80, 90, 96, 40];
const fill = (to, [x, y, w, h], put) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(to, j * N + i, i, j); };
/** `paint`: [[box, colour]]. `seen`: [[box, 'skin' | 'clothes']], what the first model makes of it. */
const scene = (paint, seen, parts) => {
  const px = new Uint8ClampedArray(N * N * 4);
  for (const [box, c] of [[[0, 0, N, N], ROOM], ...paint]) fill(px, box, (a, i, x, y) => a.set(typeof c === 'function' ? c(x, y) : c, i * 4));
  const look = { person: new Float32Array(N * N), head: new Float32Array(N * N), skin: new Uint8Array(N * N) };
  for (const [box, what] of seen) fill(look, box, (l, i) => { l.person[i] = 1; l.skin[i] = what === 'skin' ? 15 << 4 : 0; });
  const hers = parts.map(([name, [x, y, w, h]]) => ({ name, s: 0.8, x: x / N, y: y / N, w: w / N, h: h / N }));
  return [px, look, { hers, him: false }];
};
let asked = 0;
/** A second model that knows her: everything in `boxes`. */
const knows = (...boxes) => async () => { asked++; const t = new Float32Array(SIDE * SIDE); for (const [x, y, w, h] of boxes) for (let j = y * 2; j < (y + h) * 2; j++) t.fill(1, j * SIDE + x * 2, j * SIDE + (x + w) * 2); return t; };
const share = (look, [x, y, w, h]) => { let n = 0; fill(look, [x, y, w, h], (l, i) => { if (l.skin[i] >> 4 >= 8) n++; }); return n / (w * h); };
const PARTS = [['FACE_FEMALE', HEAD], ['FEMALE_BREAST_COVERED', TOP]];
const LEGS = [72, 140, 112, 100];

test('a body taken for the room is found by the second model', async () => {
  const s = scene([[HEAD, SKIN], [BODY, SKIN], [TOP, BLACK]], [[HEAD, 'skin']], PARTS);
  const look = await findWhole(...s, knows(HEAD, BODY));
  assert.ok(share(look, LEGS) > 0.97);
  assert.ok(share(look, [90, 100, 76, 20]) < 0.02, 'and her black top stays');
});
test('without that model it says so, and changes nothing', async () => {
  const [px, look, parts] = scene([[HEAD, SKIN], [BODY, SKIN], [TOP, BLACK]], [[HEAD, 'skin']], PARTS);
  const was = look.skin.slice();
  assert.ok((await findWhole(px, look, parts, null)).doubt);
  assert.deepEqual(look.skin, was);
});
test('a second model that misses her, or takes everything, is not believed', async () => {
  for (const wrong of [[0, 200, 60, 50], [0, 0, N, N]]) {
    const look = await findWhole(...scene([[HEAD, SKIN], [BODY, SKIN], [TOP, BLACK]], [[HEAD, 'skin']], PARTS), knows(wrong));
    assert.equal(share(look, LEGS), 0);
  }
});
test('bare hips taken for clothes are skin, without asking when it is little', async () => {
  asked = 0;
  const gap = [90, 150, 20, 20];
  const look = await findWhole(...scene([[HEAD, SKIN], [BODY, SKIN], [TOP, BLACK]], [[HEAD, 'skin'], [BODY, 'skin'], [TOP, 'clothes'], [gap, 'clothes']], PARTS), knows(HEAD, BODY));
  assert.ok(share(look, gap) > 0.97);
  assert.equal(asked, 0);
});
test('clothes stay: another colour, skin-coloured, and prints with skin colours in them', async () => {
  const print = (x, y) => [SKIN, TEAL, [230, 200, 40], BLACK][((x >> 3) + (y >> 3) * 3) % 4];
  for (const [what, c] of [['teal', TEAL], ['black', BLACK], ['nude', SKIN], ['print', print]]) {
    const look = await findWhole(...scene([[HEAD, SKIN], [BODY, SKIN], [TOP, c]], [[HEAD, 'skin'], [BODY, 'skin'], [TOP, 'clothes']], PARTS), knows(HEAD, BODY));
    assert.ok(share(look, [86, 96, 84, 28]) < 0.05, `${what}: ${share(look, [86, 96, 84, 28])}`);
  }
});
test('a patch of her in coloured light is skin', async () => {
  const lit = [110, 170, 24, 50];
  const look = await findWhole(...scene([[HEAD, SKIN], [BODY, SKIN], [TOP, BLACK], [lit, PINK]], [[HEAD, 'skin'], [BODY, 'skin'], [TOP, 'clothes'], [lit, 'clothes']], PARTS), knows(HEAD, BODY));
  assert.ok(share(look, lit) > 0.97);
});
test('only dark pictures are made lighter', () => {
  const plain = (v) => new Uint8ClampedArray(N * N * 4).fill(v);
  assert.equal(gainFor(plain(180)), 1);
  assert.equal(gainFor(plain(110)), 1);
  assert.ok(gainFor(plain(50)) > 2.5 && gainFor(plain(50)) < 3.5);
  assert.equal(gainFor(plain(2)), 4);
});
test('only parts of hers are pointed at', () => {
  const det = (label, more = {}) => ({ c: LABELS.indexOf(label), s: 0.6, x: 0, y: 0, w: 0.1, h: 0.1, ...more });
  const { hers, him } = partsOf([det('FACE_FEMALE'), det('FACE_MALE', { male: true, sure: true }), det('BELLY_EXPOSED', { s: 0.1 }), det('FEMALE_BREAST_EXPOSED', { male: true }), det('FEMALE_GENITALIA_EXPOSED', { cage: true })]);
  assert.deepEqual(hers.map((b) => b.name), ['FACE_FEMALE']);
  assert.ok(him);
});
test('a spill onto the bed for one look goes, and what stays for longer stays', () => {
  const look = (boxes, added, cut = false) => {
    const b = { cut, w: N, h: N, p: new Uint8Array(N * N), skin: new Uint8Array(N * N), ...(added && { added: new Uint8Array(N * N) }) };
    for (const box of [...boxes, ...(added ? [added] : [])]) fill(b, box, (o, i) => { o.skin[i] = 13 << 4; o.p[i] = 14 << 4; });
    if (added) fill(b.added, added, (a, i) => { a[i] = 1; });
    return b;
  };
  const leg = [100, 100, 40, 100];
  const bed = [150, 120, 40, 40];
  const once = dropSpills([0, 1, 2, 3, 4].map((k) => look([leg], k === 2 && bed)));
  assert.equal(share(once[2], bed), 0);
  assert.equal(share(once[2], leg), 1);
  assert.equal(once[2].p[140 * N + 170], 0);
  const arm = dropSpills([0, 1, 2, 3, 4].map((k) => look([leg], [150 + k * 4, 120, 40, 40])));
  arm.forEach((b, k) => assert.ok(share(b, [150 + k * 4, 120, 40, 40]) > 0.9, `moving arm, look ${k}`));
  const cuts = dropSpills([look([leg]), look([leg]), look([], bed, true), look([leg], null, true)]);
  assert.equal(share(cuts[2], bed), 1, 'a shot of one look has nothing to go by');
  assert.ok(once.every((b) => !b.added));
});
