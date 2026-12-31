import test from 'node:test';
import assert from 'node:assert/strict';
import { KEEP, allTimings, keepTiming, readTimings, timingOf } from '../js/timings.js';

const store = (start) => { const m = new Map(start ? [['clip-cover-timings', start]] : []); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const result = { clock: { finding: 7600, outlines: 45700, painting: 63800, all: 125400 }, info: { width: 1080, height: 1838, duration: 21.3, codec: 'avc' }, count: 1278, engine: 'wasm', team: 4, chip: 'x', file: { name: 'someone.mp4' } };

test('the last 20 are kept, newest first', () => {
  const s = store();
  for (let n = 0; n < 25; n++) keepTiming({ ...timingOf(result, 'glass', '1.2.2'), at: n }, s);
  assert.equal(KEEP, 20);
  assert.deepEqual(readTimings(s).map((e) => e.at), Array.from({ length: 20 }, (_, i) => 24 - i));
});
test('says what the numbers were, never what the clip was called', () => {
  const s = store();
  keepTiming(timingOf(result, 'glass', '1.2.2', 1e12), s);
  const text = allTimings(readTimings(s), ['browser: b']);
  assert.match(text, /V1\.2\.2/);
  assert.match(text, /1080 x 1838, 21\.3 s, 1278 frames, avc/);
  assert.match(text, /total: 125\.4 s \(finding 7\.6, outlines 45\.7, painting 63\.8\)/);
  assert.equal(text.match(/browser: b/g).length, 1);
  assert.doesNotMatch(text, /someone/);
});
test('damaged storage, or none, is an empty list', () => {
  for (const bad of ['{', '5', '[1,null,{"x":1}]']) assert.deepEqual(readTimings(store(bad)), []);
  const off = { getItem() { throw new Error('off'); }, setItem() { throw new Error('off'); } };
  assert.deepEqual(readTimings(off), []);
  keepTiming(timingOf(result, 'glass', '1'), off);
});
