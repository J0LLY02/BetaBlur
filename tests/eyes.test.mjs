import test from 'node:test';
import assert from 'node:assert/strict';
import { agree, bodyWay, calmEyes, eyeBar, fits, guessBar, lidBar } from '../js/eyes.js';
import { DEFAULTS, EYES, LABELS, boxesAt, buildTracks } from '../js/covers.js';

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
  const eye = (faint) => ({ c: EYES, s: 0.6, x: 0.4, y: 0.3, w: 0.2, h: 0.05, long: 0.2, tall: 0.05, thin: 0.04, tilt: 0, ...(faint && { faint }) });
  const clip = (list) => list.map((d, i) => ({ t: i / 5, dets: d ? [d] : [] }));
  assert.equal(buildTracks(clip([eye(true), eye(true), eye(true)]), D).length, 0);
  const tr = buildTracks(clip([eye(), ...Array.from({ length: 9 }, () => eye(true)), eye()]), D);
  assert.equal(tr.length, 1);
  assert.equal(boxesAt(tr, 1.1, D).length, 1);
});
test('a faint look that does not match the rest is left out', () => {
  const D = { ...structuredClone(DEFAULTS), parts: { eyes: true } };
  const eye = (more) => ({ c: EYES, s: 0.6, x: 0.4, y: 0.3, w: 0.2, h: 0.05, long: 0.2, tall: 0.05, thin: 0.04, tilt: 0.2, ...more });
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

// A made-up face mesh: eyes 40 apart at (x, y), each 18 long and 8 tall, on a face 88 wide and 110 tall, turned by `tilt`.
const LID = [[33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]];
function mesh(x = 200, y = 100, tilt = 0) {
  const points = Array.from({ length: 478 }, () => [0, 35]);
  LID.forEach((ids, e) => ids.forEach((id, i) => { const a = (i / 16) * 2 * Math.PI; points[id] = [(e ? 20 : -20) + 9 * Math.cos(a), 4 * Math.sin(a)]; }));
  Object.assign(points, { 234: [-44, 10], 454: [44, 10], 10: [0, -40], 152: [0, 70], 1: [0, 25] });
  return points.map(([u, v]) => [x + u * Math.cos(tilt) - v * Math.sin(tilt), y + u * Math.sin(tilt) + v * Math.cos(tilt)]);
}
test('a bar over eyes is slim, so eyebrows and nose show, but covers both eyelids', () => {
  for (const tilt of [0, 0.6, -2.5]) {
    const b = lidBar(mesh(200, 100, tilt));
    const grown = DEFAULTS.cover / 100;
    assert.ok(Math.abs(b.thin * grown - 40 * 0.425) < 0.5, `${b.thin}`);
    assert.ok(b.long > 40 + 18 + 8 && Math.abs(Math.sin(b.tilt - tilt)) < 0.01);
    assert.ok(Math.abs(b.x + b.w / 2 - 200) < 0.1 && Math.abs(b.y + b.h / 2 - 100) < 0.1);
  }
  const guess = guessBar({ x: 100, y: 200, w: 100, h: 130 });
  assert.ok(guess.thin > lidBar(mesh(0, 0)).thin * 2, 'taller where the eyes are only guessed');
});
test('from the side, the bar is as big as it would be from the front', () => {
  const side = mesh().map(([x, y]) => [200 + (x - 200) * 0.3, y]);
  assert.ok(lidBar(side).thin > lidBar(mesh()).thin * 0.85);
});
test('the mesh is not believed when it puts the eyes elsewhere, or the face another way up', () => {
  const eyes = [[180, 100], [220, 100]];
  assert.ok(agree(mesh(), { eyes }, 0.35, 10));
  assert.ok(!agree(mesh(200, 125), { eyes }, 0.35, 10));
  assert.ok(!agree(mesh(200, 100, Math.PI), { eyes }, 0.6, 20));
});
test('no bar is guessed on the neck of someone whose eyes are out of the picture', () => {
  const up = [0, 0.12];
  assert.equal(guessBar({ x: 100, y: 0, w: 100, h: 40 }, up), null);
  const edge = guessBar({ x: 100, y: 0, w: 100, h: 76 }, up); // just about in it
  assert.ok(edge.y < 0 && edge.y + edge.h > 5 && edge.y + edge.h < 30);
  assert.ok(guessBar({ x: 100, y: 0, w: 100, h: 130 }, up).y > 10, 'a whole head at the top is as usual');
});

const HEAD = LABELS.indexOf('FACE_FEMALE');
const isHead = (d) => d.c === HEAD;
/** Looks 0.1 s apart at a head that moves right, in a picture twice as tall as wide. `eye(i)` gives what is different about the eyes, or null for none. */
function looksAt(n, eye, head = {}) {
  return Array.from({ length: n }, (_, i) => {
    const h = { c: HEAD, s: 0.8, x: 0.2 + i * 0.02, y: 0.2, w: 0.2, h: 0.11, ...head };
    const at = { x: h.x + 0.1, y: h.y + 0.04, tilt: 0.1, ...eye(i) };
    const size = { long: 0.16, tall: 0.05, thin: 0.03 };
    const [w, hh] = [size.long * Math.cos(at.tilt) + size.tall * Math.sin(Math.abs(at.tilt)), (size.long * Math.sin(Math.abs(at.tilt)) + size.tall * Math.cos(at.tilt)) / 2];
    return { t: i / 10, dets: eye(i) ? [h, { c: EYES, s: 0.9, ...size, ...at, x: at.x - w / 2, y: at.y - hh / 2, w, h: hh }] : [h] };
  });
}
const mid = (d) => [d.x + d.w / 2, d.y + d.h / 2];
const flat = (n) => Array(n).fill(0);
test('while eyes are hard to see, they stay in their place on her head', () => {
  // Sure at both ends. In between: on her chin and turned, on her chest, taken for nothing, and about right.
  const odd = { 3: { x: 0.36, y: 0.3, tilt: 1.4 }, 4: { x: 0.4, y: 0.34, tilt: -0.5 }, 5: null, 6: { x: 0.43, y: 0.245, tilt: 0.15 } };
  const seen = calmEyes(looksAt(10, (i) => (i in odd ? odd[i] : { lids: true })), flat(10), isHead);
  seen.forEach((f, i) => {
    const eyes = f.dets.filter((d) => d.long);
    assert.equal(eyes.length, 1, `look ${i}`);
    const [x, y] = mid(eyes[0]);
    assert.ok(Math.abs(x - (0.3 + i * 0.02)) < 0.012 && Math.abs(y - 0.24) < 0.004 && Math.abs(eyes[0].tilt - 0.1) < 0.05, `look ${i}: ${x} ${y} ${eyes[0].tilt}`);
  });
  assert.ok(seen[3].dets[1].thin > seen[0].dets[1].thin, 'and the bar is a bit bigger there');
});
test('one sure look that is upside down between two others is a mistake', () => {
  const seen = calmEyes(looksAt(5, (i) => (i === 2 ? { lids: true, tilt: 2.9, y: 0.27 } : { lids: true })), flat(5), isHead);
  assert.equal(seen[2].dets.filter((d) => d.long).length, 1);
  assert.ok(Math.abs(seen[2].dets.find((d) => d.long).tilt - 0.1) < 0.05);
});
test('eyes are not carried across a cut, and without a sure look nothing changes', () => {
  const list = looksAt(6, (i) => (i < 3 ? { lids: true } : { x: 0.4, y: 0.34, tilt: -0.5 }));
  assert.equal(calmEyes(list, [0, 0, 0, 1, 1, 1], isHead)[3], list[3]);
  const few = looksAt(2, () => ({}));
  assert.deepEqual(calmEyes(few, flat(2), isHead), few);
});
test('with no sure look at all, one that is far off goes by the others', () => {
  const seen = calmEyes(looksAt(7, (i) => (i === 3 ? { x: 0.3, y: 0.3, tilt: -1 } : { tilt: 0.1 + (i % 2) * 0.06 })), flat(7), isHead);
  const d = seen[3].dets.find((q) => q.long);
  assert.ok(Math.abs(mid(d)[0] - 0.36) < 0.01 && Math.abs(mid(d)[1] - 0.24) < 0.01 && Math.abs(d.tilt - 0.13) < 0.05);
});
test('a lone sure look has to match the rest, and a face with no head has to be seen twice', () => {
  const lone = calmEyes(looksAt(7, (i) => (i === 3 ? { lids: true, tilt: 1.3, y: 0.28 } : {})), flat(7), isHead);
  for (const f of lone) assert.ok(Math.abs(f.dets.find((q) => q.long).tilt - 0.1) < 0.05);
  const list = looksAt(7, () => ({ lids: true }));
  const tattoo = { c: EYES, s: 0.8, x: 0.1, y: 0.85, w: 0.16, h: 0.03, long: 0.16, tall: 0.05, thin: 0.03, tilt: 3, lids: true };
  list[3].dets.push({ ...tattoo });
  assert.equal(calmEyes(list, flat(7), isHead)[3].dets.length, 2);
  list[4].dets.push({ ...tattoo });
  assert.equal(calmEyes(list, flat(7), isHead)[3].dets.length, 3);
});
test('a second face beside her keeps its own bar', () => {
  const list = looksAt(4, () => ({ lids: true }));
  const other = { c: HEAD, s: 0.7, x: 0.7, y: 0.2, w: 0.2, h: 0.11 };
  const his = { c: EYES, s: 0.6, x: 0.72, y: 0.22, w: 0.16, h: 0.03, long: 0.16, tall: 0.05, thin: 0.05, tilt: 0 };
  for (const f of list) f.dets.push({ ...other }, { ...his });
  for (const f of calmEyes(list, flat(4), isHead)) assert.equal(f.dets.filter((d) => d.long).length, 2);
});
test('a bar gets thicker and thinner smoothly', () => {
  const D = { ...structuredClone(DEFAULTS), parts: { eyes: true } };
  const eye = (thin) => ({ c: EYES, s: 0.9, x: 0.4, y: 0.3, w: 0.2, h: 0.05, long: 0.2, tall: 0.06, thin, tilt: 0 });
  const tracks = buildTracks([0.03, 0.03, 0.03, 0.03, 0.06, 0.06].map((thin, i) => ({ t: i / 5, dets: [eye(thin)] })), D);
  const thin = (t) => boxesAt(tracks, t, D)[0].thin;
  assert.ok(thin(0.4) < thin(0.5) && thin(0.5) < thin(0.6));
  assert.ok(thin(0.8) >= 0.06 && thin(0.7) >= 0.06, 'and is never thinner than what was seen');
});
