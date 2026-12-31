import test from 'node:test';
import assert from 'node:assert/strict';
import { Tape, frameFor } from '../js/join.js';

const wave = (t) => Math.sin(2 * Math.PI * 200 * t);
/** A made-up sound: `long` seconds at `rate`, starting at `start`. */
const sound = (rate, long, start = 0, size = 1024) => async function* () {
  const all = Math.round(rate * long);
  for (let at = 0; at < all; at += size) {
    const n = Math.min(size, all - at);
    yield {
      numberOfFrames: n, numberOfChannels: 1, sampleRate: rate, timestamp: Math.round((start + at / rate) * 1e6) / 1e6, close() {},
      copyTo(to) { for (let i = 0; i < n; i++) to[i] = wave((at + i) / rate); },
    };
  }
};
async function play(tape, seconds, rate, step = 7001) {
  const n = Math.round(seconds * rate);
  const out = [new Float32Array(n), new Float32Array(n)];
  for (let at = 0; at < n; at += step) await tape.add(out, at, Math.min(step, n - at), () => 1);
  return out;
}
const worst = (out, rate, from, to, shift = 0) => {
  let most = 0;
  for (let i = Math.ceil(from * rate); i < to * rate; i++) most = Math.max(most, Math.abs(out[i] - wave(i / rate - shift)));
  return most;
};
test('sound keeps its pitch and time at another speed', async () => {
  for (const [a, b] of [[44100, 48000], [48000, 44100], [22050, 48000], [48000, 48000]]) {
    const [left, right] = await play(new Tape(sound(a, 1), b), 1, b);
    assert.ok(worst(left, b, 0.001, 0.99) < 0.01, `${a} to ${b}: ${worst(left, b, 0.001, 0.99)}`);
    assert.deepEqual(left, right);
  }
});
test('short music starts again, and sound that starts late stays late', async () => {
  const [again] = await play(new Tape(sound(44100, 0.5, 0.02), 48000, { loop: true }), 1.4, 48000);
  assert.ok(worst(again, 48000, 0.55, 0.95, 0.5) < 0.02);
  assert.ok(worst(again, 48000, 1.05, 1.35, 1) < 0.02);
  const [late] = await play(new Tape(sound(48000, 0.5, 5.25), 48000, { zero: 5 }), 1, 48000);
  assert.ok(late.slice(0, 11900).every((v) => v === 0) && late.slice(37000).every((v) => v === 0));
  assert.ok(worst(late, 48000, 0.26, 0.74, 0.25) < 0.01);
});
test('the PMV takes the shape most of the footage has', () => {
  assert.deepEqual(frameFor([{ width: 1080, height: 1920, duration: 9 }, { width: 720, height: 1280, duration: 5 }, { width: 3840, height: 2160, duration: 4 }]), { W: 1080, H: 1920 });
  assert.deepEqual(frameFor([{ width: 3840, height: 2160, duration: 4 }]), { W: 1920, H: 1080 });
});
