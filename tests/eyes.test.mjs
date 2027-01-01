import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyWay, eyeBar, fits } from '../js/eyes.js';
import { DEFAULTS, EYES, boxesAt, buildTracks } from '../js/covers.js';

// Taken from a clip of someone looking down: a face is seen both ways up, and the wrong way scored more.
const box = { x: 100, y: 100, w: 100, h: 130 };
const seen = (s, size, ey, ex = 0.5) => ({ s, size: size * box.w, eyes: [[box.x + ex * box.w - 20, box.y + ey * box.h], [box.x + ex * box.w + 20, box.y + ey * box.h]] });
test('a face too big for the head, with eyes at its chin, loses to one that fits', () => {
  for (const [right, wrong] of [
    [seen(0.79, 1.14, 0.6), seen(0.8, 1.44, 1.12)],
    [seen(0.87, 1.06, 0.53), seen(0.88, 1.37, 0.97)],
    [seen(0.77, 1.15, 0.59), seen(0.81, 1.17, 0.88)],
    [seen(0.72, 1.19, 0.53), seen(0.78, 1.42, 0.91)],
  ]) assert.ok(fits(right, box) > fits(wrong, box), JSON.stringify([fits(right, box), fits(wrong, box)]));
});
test('someone really upside down is still found that way up', () => {
  assert.ok(fits(seen(0.9, 1, 0.64), box) > fits(seen(0.7, 1.35, 0.1), box));
});
test('the cover reaches further round the near eye of a turned head', () => {
  const straight = eyeBar([[100, 100], [140, 100]], 100, [120, 120]);
  assert.ok(Math.abs(straight.x + straight.w / 2 - 120) < 1e-6);
  // Turned to the right: the nose is nearly under the far eye.
  const turned = eyeBar([[100, 100], [128, 100]], 100, [122, 115]);
  assert.ok(100 - turned.x > (100 - straight.x) * 1.3, `${100 - turned.x} against ${100 - straight.x}`);
  assert.ok(turned.x + turned.w > 128 + 10);
  // The same with the picture upside down.
  const flipped = eyeBar([[128, 100], [100, 100]], 100, [122, 85]);
  assert.ok(Math.abs(flipped.x - turned.x) < 1e-6 && Math.abs(flipped.w - turned.w) < 1e-6);
});
test('a faint look keeps a cover going, but never starts one', () => {
  const D = { ...structuredClone(DEFAULTS), parts: { eyes: true } };
  const eye = (faint) => ({ c: EYES, s: 0.6, x: 0.4, y: 0.3, w: 0.2, h: 0.05, long: 0.2, tall: 0.05, tilt: 0, ...(faint && { faint }) });
  const clip = (list) => list.map((d, i) => ({ t: i / 5, dets: d ? [d] : [] }));
  assert.equal(buildTracks(clip([eye(true), eye(true), eye(true)]), D).length, 0);
  const tr = buildTracks(clip([eye(), ...Array.from({ length: 9 }, () => eye(true)), eye()]), D);
  assert.equal(tr.length, 1);
  assert.equal(boxesAt(tr, 1.1, D).length, 1);
});
test('a faint look that does not match the rest is left out', () => {
  const D = { ...structuredClone(DEFAULTS), parts: { eyes: true } };
  const eye = (more) => ({ c: EYES, s: 0.6, x: 0.4, y: 0.3, w: 0.2, h: 0.05, long: 0.2, tall: 0.05, tilt: 0.2, ...more });
  const [tr] = buildTracks([eye(), eye({ faint: true, tilt: -2.1 }), eye({ faint: true, long: 0.31 }), eye({ faint: true, tilt: 0.2 - Math.PI }), eye()].map((d, i) => ({ t: i / 5, dets: [d] })), D);
  assert.deepEqual(tr.points.map((p) => p.t), [0, 0.6, 0.8]);
});
test('with hair over her eyes, her body says which way up her face is', () => {
  const face = { x: 400, y: 200, w: 200, h: 260 };
  const chest = { s: 0.7, x: 380, y: 560, w: 120, h: 120 };
  // Taken from a clip: eyes where they are, and "eyes" at her mouth with a chin that points up. The wrong one scored as much or more.
  const look = (s, ey, chin) => ({ s, size: 190, eyes: [[450, 200 + ey * 260], [550, 200 + ey * 260]], nose: [500, 200 + ey * 260 + chin * 50] });
  const right = look(0.82, 0.32, 1);
  const wrong = look(0.86, 0.57, -1);
  assert.ok(fits(wrong, face) > fits(right, face));
  assert.ok(fits(right, face, bodyWay(face, [chest])) > fits(wrong, face, bodyWay(face, [chest])));
  assert.ok(fits(right, face, bodyWay(face, [])) > fits(wrong, face, bodyWay(face, [])), 'no body in view: the right way up');
  const above = { ...chest, y: -100 }; // lying with her head towards the camera
  assert.ok(fits(wrong, face, bodyWay(face, [above])) > fits(right, face, bodyWay(face, [above])));
});
