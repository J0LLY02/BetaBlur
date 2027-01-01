import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULTS, blocksFor } from '../js/covers.js';
import { bodyAt } from '../js/body.js';
import { CLIP_PRESETS, STYLE_PRESETS, presetOn, withPreset, withStyle } from '../js/presets.js';

const named = (name) => [...STYLE_PRESETS, ...CLIP_PRESETS].find((p) => p.name === name);
const ticked = (s) => Object.keys(s.parts).filter((id) => s.parts[id]).sort();

test('a blowjob scene covers her parts and eyes, not her face', () => {
  const s = withPreset(DEFAULTS, named('BBC blowjob'));
  assert.deepEqual(ticked(s), ['anus', 'breasts', 'bum', 'eyes', 'genitals']);
  assert.equal(s.men, true);
});

test('any clip preset goes with any style preset, whichever comes first', () => {
  for (const a of STYLE_PRESETS) {
    for (const b of CLIP_PRESETS) {
      const s = withPreset(withPreset(DEFAULTS, b), a);
      assert.equal(presetOn(s, a), true, `${b.name}, ${a.name}`);
      const t = withPreset(withPreset(DEFAULTS, a), b);
      assert.equal(presetOn(t, b), true);
      if (a.set.style === 'glass') assert.equal(t.style, 'pixelate'); // Glass picks its own parts
      else { assert.equal(presetOn(t, a), true); assert.equal(presetOn(s, b), true); }
    }
  }
  assert.equal(DEFAULTS.parts.eyes, false); // and the usual settings are left as they were
});

test('picking a style puts its best settings on, and leaves what is covered, the words and the colour', () => {
  const mine = { ...DEFAULTS, pixel: 12, cover: 200, sensitivity: 90, head: false, message: 'MINE', colour: '#ff0000', men: false, reverse: true, parts: { ...DEFAULTS.parts, eyes: true } };
  for (const p of STYLE_PRESETS) {
    const s = withStyle(mine, p.set.style);
    assert.equal(presetOn(s, p), true, p.name);
    assert.deepEqual([s.message, s.colour, s.men, s.parts], ['MINE', '#ff0000', false, mine.parts]);
    assert.equal(s.reverse, p.set.style !== 'solid'); // Solid cannot do it. Glass does not use it, but it comes back after
  }
  assert.deepEqual([mine.style, mine.pixel], ['pixelate', 12]); // what it was given is left as it was
  const after = withStyle(withStyle(mine, 'glass'), 'blur');
  assert.deepEqual([after.pixel, after.cover, after.sensitivity, after.parts, after.reverse], [6, 130, 50, mine.parts, true]);
  // A clip preset swaps Glass for Pixelate, at its best too.
  assert.equal(presetOn(withPreset({ ...mine, style: 'glass' }, named('BBC scene')), named('Pixelate default')), true);
});

test('presets know when they are not on', () => {
  assert.equal(presetOn({ ...DEFAULTS, pixel: 9 }, named('Pixelate default')), false);
  assert.equal(presetOn(withPreset(DEFAULTS, named('BBC scene')), named('BBC blowjob')), false);
  assert.equal(presetOn({ ...DEFAULTS, reverse: true }, named('BBC scene')), false);
});

test('blocks always hold the whole box, and leave out far corners', () => {
  const [W, H, cols, rows] = [1080, 1920, 17, 30];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 400; n++) {
    const b = { x: rnd() - 0.1, y: rnd() - 0.1, w: 0.03 + rnd() * 0.5, h: 0.03 + rnd() * 0.4 };
    if (n % 2) Object.assign(b, { long: 0.05 + rnd() * 0.4, tall: 0.02 + rnd() * 0.1, tilt: rnd() * 3 });
    const on = blocksFor([b], cols, rows, W, H);
    const [cx, cy] = [(b.x + b.w / 2) * W, (b.y + b.h / 2) * H];
    const [w, h, a] = b.long ? [b.long * W, b.tall * W, b.tilt] : [b.w * W, b.h * H, 0];
    for (let i = 0; i <= 20; i++) {
      for (let j = 0; j <= 20; j++) {
        const [u, v] = [(i / 20 - 0.5) * w, (j / 20 - 0.5) * h];
        const x = cx + u * Math.cos(a) - v * Math.sin(a);
        const y = cy + u * Math.sin(a) + v * Math.cos(a);
        if (x < 0.01 || y < 0.01 || x > W - 0.01 || y > H - 0.01) continue;
        assert.equal(on[Math.floor((y / H) * rows) * cols + Math.floor((x / W) * cols)], 1, `box ${n}`);
      }
    }
  }
  const all = blocksFor([{ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }], 40, 40, 400, 400);
  assert.equal(all[9 * 40 + 9], 0); // the corner just outside is left
  assert.equal(all[9 * 40 + 20], 1); // the side is a little fuller
});

test('pinholes in a body are filled, a head that is kept is not', () => {
  const [w, h] = [144, 256];
  const p = new Uint8Array(w * h);
  for (let y = 40; y < 250; y++) for (let x = 40; x < 100; x++) p[y * w + x] = 15 << 4;
  for (let y = 20; y < 44; y++) for (let x = 60; x < 80; x++) p[y * w + x] = (15 << 4) | 15;
  for (let y = 150; y < 155; y++) for (let x = 70; x < 75; x++) p[y * w + x] = 0;
  const bodies = [0, 0.1, 0.2].map((t) => ({ t, w, h, p, him: null }));
  const { a } = bodyAt(bodies, 0.1, { head: true, men: true });
  assert.ok(a[152 * w + 72] > 0.5);
  assert.ok(a[30 * w + 70] < 0.5);
});
