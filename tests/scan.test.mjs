import test from 'node:test';
import assert from 'node:assert/strict';
import { crewSize } from '../js/crew.js';
import { DEFAULTS, LABELS, LOOKAHEAD, makePlan, planKey } from '../js/covers.js';

test('a plan made part way matches the finished one, up to the look-ahead', () => {
  // Parts that wander, vanish and come back, seen 10 times a second. No men.
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const names = ['FEMALE_BREAST_EXPOSED', 'BUTTOCKS_EXPOSED', 'FEMALE_GENITALIA_EXPOSED'].map((n) => LABELS.indexOf(n));
  const frames = Array.from({ length: 200 }, (_, i) => ({
    t: i / 10,
    dets: names.flatMap((c, k) => (Math.sin(i / 9 + k * 2) > -0.3 && rnd() > 0.35
      ? [{ c, s: 0.08 + rnd() * 0.6, x: 0.3 + 0.2 * Math.sin(i / 20 + k), y: 0.2 * k + 0.1, w: 0.15 + rnd() * 0.03, h: 0.12, male: false }] : [])),
  }));
  const settings = structuredClone(DEFAULTS);
  const whole = makePlan(frames, settings);
  let some = 0;
  for (let n = 25; n < frames.length; n += 7) {
    const part = makePlan(frames.slice(0, n), settings);
    for (let t = 0; t <= frames[n - 1].t - LOOKAHEAD; t += 0.033) {
      const key = planKey(whole, t, settings);
      assert.equal(planKey(part, t, settings), key, `at ${t} of ${n}`);
      if (key) some++;
    }
  }
  assert.ok(some > 1000);
});

test('helpers suit the phone', () => {
  assert.equal(crewSize({ hardwareConcurrency: 8, deviceMemory: 8 }), 4);
  assert.equal(crewSize({ hardwareConcurrency: 6, deviceMemory: 8 }), 3);
  assert.equal(crewSize({ hardwareConcurrency: 8, deviceMemory: 4 }), 2);
  assert.equal(crewSize({ hardwareConcurrency: 8, deviceMemory: 2 }), 0);
  assert.equal(crewSize({ hardwareConcurrency: 2, deviceMemory: 8 }), 0);
});
