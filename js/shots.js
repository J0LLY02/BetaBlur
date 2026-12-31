// Where the picture cuts to something else, so covers can stop dead there.
import { JUMP, apart } from './body.js';

const ALIKE = 0.6; // measured: a dancer keeps two looks above 0.7, a cut drops them below 0.55
const FLAT = 8; // a flash or a black frame says nothing about the shot

/** How alike two tinyOf pictures are in shape, whatever their brightness: 1 = the same. */
function alike(a, b) {
  let n = 0; let ma = 0; let mb = 0;
  const on = (i) => a[i] > 0.5 || b[i] > 0.5; // leaves out the black border
  for (let i = 0; i < a.length; i++) if (on(i)) { n++; ma += a[i]; mb += b[i]; }
  ma /= n || 1; mb /= n || 1;
  let ab = 0; let aa = 0; let bb = 0;
  for (let i = 0; i < a.length; i++) if (on(i)) { const p = a[i] - ma; const q = b[i] - mb; ab += p * q; aa += p * p; bb += q * q; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
function isFlat(a) {
  let n = 0; let m = 0; let v = 0;
  for (const x of a) if (x > 0.5) { n++; m += x; }
  if (!n) return true;
  m /= n;
  for (const x of a) if (x > 0.5) v += (x - m) ** 2;
  return Math.sqrt(v / n) < FLAT;
}

/**
 * The sure cuts in `frames`: [{ from, to, a, b }], between the looks at `from` and `to`,
 * which looked like `a` and `b`. Flashes and fast movement do not count.
 */
export function cutsIn(frames) {
  const cuts = [];
  let last = null; // the last look with something in it
  let before = null;
  for (const f of frames) {
    if (f.tiny && !isFlat(f.tiny)) {
      if (last && apart(last, f.tiny) > JUMP && alike(last, f.tiny) < ALIKE) cuts.push({ from: before.t, to: f.t, a: last, b: f.tiny });
      last = f.tiny;
    }
    before = f;
  }
  return cuts;
}

/**
 * Which shot time t is in, counting from 0. Between two looks only the frame
 * itself can tell: `tiny()` gives it. Without that the answer is null: either.
 */
export function shotAt(cuts, t, tiny) {
  let n = 0;
  for (const c of cuts || []) {
    if (t >= c.to - 1e-4) { n++; continue; }
    if (t <= c.from + 1e-4) break;
    if (!tiny) return null;
    const now = tiny();
    return apart(now, c.a) <= apart(now, c.b) ? n : n + 1;
  }
  return n;
}
