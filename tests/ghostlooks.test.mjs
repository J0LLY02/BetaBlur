import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../js/ghostlooks.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test('looks are shared out, and the quick one gets more', async () => {
  const pool = createPool();
  pool.add('main chip', async (px) => { await wait(40); return px; });
  pool.add('graphics chip', async (px) => { await wait(8); return px; }, true);
  assert.deepEqual(await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((n) => pool.look(n))), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(pool.stats['graphics chip'].n > pool.stats['main chip'].n);
});
test('if the graphics chip fails, the others do its work', async () => {
  const pool = createPool();
  pool.add('graphics chip', async () => { throw new Error('gone'); }, true);
  pool.add('main chip', async (px) => { await wait(1); return px; });
  assert.deepEqual(await Promise.all([1, 2, 3].map((n) => pool.look(n))), [1, 2, 3]);
  assert.equal(pool.trouble, 'gone');
});
test('fails when nobody is left', async () => {
  const pool = createPool();
  pool.add('main chip', async () => { throw new Error('gone'); });
  await assert.rejects(Promise.all([pool.look(1), pool.look(2)]), /gone/);
  await assert.rejects(Promise.race([pool.look(3), wait(100).then(() => 'hung')]).then((v) => { if (v === 'hung') throw new Error('hung'); }), /gone/);
});
test('the earliest frame waiting goes first', async () => {
  const pool = createPool();
  const order = [];
  pool.add('one', async (n) => { order.push(n); await wait(1); return n; });
  await Promise.all([pool.look('a', 1), pool.look('d', 9), pool.look('c', 5), pool.look('b', 2)]);
  assert.deepEqual(order, ['a', 'b', 'c', 'd']);
});
