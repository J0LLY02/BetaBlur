// Made-up pictures only: a face and patches of plain colour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, LABELS, boxesAt, makePlan, markMen } from '../js/covers.js';
import { findDoubts } from '../js/doubts.js';
import { addTones } from '../js/tone.js';

const SIZE = 320;
const [LIGHT, DARK, LACE, RED, SHADE] = [[225, 185, 165], [95, 60, 42], [40, 38, 40], [110, 15, 25], [110, 75, 62]];
const det = (label, s, x, y, w, h) => ({ c: LABELS.indexOf(label), s, x, y, w, h });
const FACE = [0.35, 0.6, 0.3, 0.25];
const HIGH = [0.25, 0.02, 0.5, 0.12]; // at the top edge
const LOW = [0.3, 0.25, 0.4, 0.2];
/** `paint`: [[box, colour]], `dets`: what is found in every look. */
const look = (t, paint, dets) => {
  const px = new Uint8ClampedArray(SIZE * SIZE * 4).fill(255);
  for (const [[x, y, w, h], c] of paint) {
    for (let j = Math.round(y * SIZE); j < (y + h) * SIZE; j++) for (let i = Math.round(x * 180); i < (x + w) * 180; i++) px.set(c, (j * SIZE + i) * 4);
  }
  return { t, dets: addTones(markMen(dets.map((d) => ({ ...d }))), px, SIZE, 180, SIZE) };
};
const clip = (paint, dets) => Array.from({ length: 21 }, (_, i) => look(i / 10, paint, dets));
const S = { ...structuredClone(DEFAULTS), cover: 100, parts: { ...DEFAULTS.parts, belly: true } };
const covers = (frames, more = {}) => { const s = { ...S, ...more }; const plan = makePlan(frames, s); return boxesAt(plan.tracks, 1, s); };
const face = det('FACE_FEMALE', 0.8, ...FACE);

test('skin of clearly another colour than her face is left alone, whichever is lighter', () => {
  for (const [hers, his] of [[LIGHT, DARK], [DARK, LIGHT]]) {
    const dets = [face, det('BELLY_EXPOSED', 0.7, ...HIGH), det('BUTTOCKS_EXPOSED', 0.6, ...LOW)];
    const frames = clip([[FACE, hers], [HIGH, his], [LOW, hers]], dets);
    assert.deepEqual(covers(frames).map((b) => b.part), ['bum']);
    assert.deepEqual(covers(frames, { men: false }).map((b) => b.part).sort(), ['belly', 'bum']);
    assert.equal(findDoubts(frames, makePlan(frames, S), S).length, 0, 'and Quick check does not ask about it');
  }
});
test('a second find of hers that is him does not pull the cover up', () => {
  const both = clip([[FACE, LIGHT], [HIGH, DARK], [LOW, LIGHT]], [face, det('BUTTOCKS_EXPOSED', 0.5, ...HIGH), det('BUTTOCKS_EXPOSED', 0.6, ...LOW)]);
  const [b, ...rest] = covers(both);
  assert.equal(rest.length, 0);
  assert.ok(Math.abs(b.y - LOW[1]) < 1e-6);
});
test('the top of a cover on her comes off where it is all him, and never more than half', () => {
  const frames = clip([[FACE, LIGHT], [LOW, LIGHT], [[0.3, 0.25, 0.4, 0.05], DARK]], [face, det('BUTTOCKS_EXPOSED', 0.6, ...LOW)]);
  assert.ok(Math.abs(covers(frames)[0].y - 0.3) < 0.006, covers(frames)[0].y);
  assert.ok(Math.abs(covers(frames)[0].y + covers(frames)[0].h - 0.45) < 1e-6);
  const most = clip([[FACE, LIGHT], [LOW, LIGHT], [[0.3, 0.25, 0.4, 0.09], DARK], [[0.3, 0.36, 0.4, 0.09], DARK]], [face, det('BUTTOCKS_EXPOSED', 0.6, ...LOW)]);
  assert.ok(covers(most)[0].h >= 0.1 - 1e-6);
});
test('everything unsure stays covered', () => {
  const bum = [face, det('BUTTOCKS_EXPOSED', 0.6, ...LOW)];
  const stays = (frames, why, more) => { const c = covers(frames, more); assert.ok(c.length && Math.abs(c[0].y - LOW[1]) < 1e-6 && Math.abs(c[0].h - LOW[3]) < 1e-6, why); };
  stays(clip([[FACE, LIGHT], [LOW, LIGHT]], bum), 'the same colour');
  stays(clip([[FACE, DARK], [LOW, DARK]], bum), 'the same colour, both dark');
  stays(clip([[FACE, LIGHT], [LOW, LACE]], bum), 'black lace');
  stays(clip([[FACE, LIGHT], [LOW, RED]], bum), 'red lace');
  stays(clip([[FACE, LIGHT], [LOW, SHADE], [[0.3, 0.25, 0.14, 0.2], LIGHT]], bum), 'partly in the shade');
  stays(clip([[LOW, DARK]], bum.slice(1)), 'no face in view');
  stays(clip([[FACE, LIGHT], [[0.02, 0.6, 0.25, 0.2], DARK], [LOW, DARK]], [...bum, det('FACE_FEMALE', 0.8, 0.02, 0.6, 0.25, 0.2)]), 'the colour of one of two women');
  const odd = clip([[FACE, LIGHT], [LOW, LIGHT]], bum);
  odd[10] = look(1, [[FACE, LIGHT], [LOW, DARK]], bum);
  stays(odd, 'one look alone, as when a shadow goes past');
  const gen = clip([[FACE, LIGHT], [LOW, DARK]], [face, det('FEMALE_GENITALIA_EXPOSED', 0.6, ...LOW)]);
  stays(gen, 'genitals, whatever the colour');
});
