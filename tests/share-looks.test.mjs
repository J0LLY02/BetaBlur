import test from 'node:test';
import assert from 'node:assert/strict';
import { shareLooks } from '../js/crew.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const samples = () => {
  const open = { n: 0 };
  const make = (id) => ({ id, clone() { open.n++; return { ...make(id), close() { open.n--; } }; } });
  return { open, make };
};
const team = (ms, size = 4) => ({ size, looks: 0, async look() { this.looks++; await wait(ms); return { by: 'main' }; } });

test('the graphics chip and the helpers all look', async () => {
  const { open, make } = samples();
  const crew = team(10);
  const chip = { shares: true, async detect() { await wait(10); return { by: 'chip' }; } };
  const both = shareLooks(crew, chip);
  assert.equal(both.size, 5);
  const got = await Promise.all([1, 2, 3, 4, 5].map((i) => both.look(make(i), true)));
  assert.equal(got.filter((g) => g.by === 'chip').length, 1);
  assert.equal(crew.looks, 4);
  assert.equal(both.byChip, 1);
  assert.equal(open.n, 0); // its copies are closed
});
test('a slow graphics chip holds nothing up', async () => {
  const { make } = samples();
  const crew = team(2);
  const both = shareLooks(crew, { shares: true, async detect() { await wait(60); return {}; } });
  const slow = both.look(make(0), false);
  for (let i = 0; i < 12; i++) await both.look(make(i), false);
  assert.equal(crew.looks, 12);
  await slow;
});
test('a graphics chip that fails is left alone, and its frame is looked at again', async () => {
  const { open, make } = samples();
  const crew = team(1);
  const chip = { shares: true, async detect() { throw new Error('taken away'); } };
  const both = shareLooks(crew, chip);
  assert.deepEqual(await both.look(make(1), false), { by: 'main' });
  await both.look(make(2), false);
  assert.equal(crew.looks, 2);
  assert.equal(both.byChip, 0);
  assert.equal(open.n, 0);
});
test('without a graphics chip to share with, only the helpers look', async () => {
  const { make } = samples();
  const crew = team(1);
  const both = shareLooks(crew, { shares: false });
  assert.equal(both.size, 4);
  assert.deepEqual(await both.look(make(1), false), { by: 'main' });
});
test('while a clip is being saved, only the helpers look', async () => {
  const { make } = samples();
  const crew = team(1);
  const both = shareLooks(crew, { shares: true, async detect() { return { by: 'chip' }; } });
  both.saving = true;
  assert.deepEqual(await both.look(make(1), true), { by: 'main' });
  both.saving = false;
  assert.deepEqual(await both.look(make(2), true), { by: 'chip' });
});
