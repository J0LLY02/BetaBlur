// Works out an outline from the looks before and after it, by following how the
// picture moved. Far cheaper than running the model again. Says how sure it is,
// so that anything it cannot follow gets a real look instead.
const N = 256;
const CELL = 8; // of N pixels: how finely movement is worked out
const G = N / CELL;

/** Small grey copies of a 256 x 256 picture: 128, 64 and 32 across. */
export function greys(px) {
  const big = new Float32Array(128 * 128);
  const grey = new Float64Array(N * N);
  for (let i = 0, p = 0; i < N * N; i++, p += 4) grey[i] = px[p] * 0.3 + px[p + 1] * 0.59 + px[p + 2] * 0.11;
  const half = (from, out, n) => {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = y * 2 * n * 2 + x * 2;
        out[y * n + x] = (from[i] + from[i + 1] + from[i + n * 2] + from[i + n * 2 + 1]) / 4;
      }
    }
    return out;
  };
  half(grey, big, 128);
  const small = half(big, new Float32Array(64 * 64), 64);
  return { big, small, least: half(small, new Float32Array(32 * 32), 32) };
}

/** Whether something as big as an arm is somewhere else in the second of two 256 x 256 pictures. `least`: how many squares of 1024 have to change. */
export function rushed(a, b, least = 50) {
  let cells = 0;
  for (let y = 0; y < N; y += CELL) {
    for (let x = 0; x < N; x += CELL) {
      let same = 0;
      for (let j = 1; j < CELL && same < 3; j += 2) {
        for (let i = 1; i < CELL; i += 2) {
          const k = ((y + j) * N + x + i) * 4;
          if (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) < 70) same++;
        }
      }
      if (same < 3 && ++cells >= least) return true; // measured: arms too fast to follow change 58 or more
    }
  }
  return false;
}

/**
 * One size of picture ready for comparing: with `pad` more pixels like the outermost ones on every side,
 * and for every spot the sum of the part x part pixels from there on.
 */
function level(from, real, pad, size, part) {
  const n = real + 2 * pad;
  const a = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    const row = Math.max(0, Math.min(real - 1, y - pad)) * real;
    for (let x = 0; x < n; x++) a[y * n + x] = from[row + Math.max(0, Math.min(real - 1, x - pad))];
  }
  const rows = new Float64Array(n * n);
  const sums = new Float64Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x <= n - part; x++) for (let k = 0; k < part; k++) rows[y * n + x] += a[y * n + x + k];
  for (let y = 0; y <= n - part; y++) for (let k = 0; k < part; k++) for (let x = 0; x <= n - part; x++) sums[y * n + x] += rows[(y + k) * n + x];
  return { a, n, pad, size, half: part < size ? part : 0, sums };
}
/** All three sizes. Kept with the picture, as each is used many times. */
const levels = (g) => (g.levels ??= [level(g.big, 128, 32, 8, 4), level(g.small, 64, 16, 6, 3), level(g.least, 32, 8, 5, 5)]);

/** Mean difference between a block of `now` at x, y and one of `then` moved by u, v. Gives up past `limit`. */
function differ(now, then, x, y, u, v, limit) {
  const { a, n, pad, size, half, sums } = now;
  const { a: b, sums: other } = then;
  const most = limit * size * size;
  // Past the extra pixels nothing changes any more.
  const X = Math.max(-pad, Math.min(n - pad - size, x + u));
  const Y = Math.max(-pad, Math.min(n - pad - size, y + v));
  let p = (y + pad) * n + x + pad;
  let q = (Y + pad) * n + X + pad;
  // Blocks differ by at least as much as their sums do, so many need no closer look.
  let least = Math.abs(sums[p] - other[q]);
  if (half) {
    const d = half * n;
    least += Math.abs(sums[p + half] - other[q + half]) + Math.abs(sums[p + d] - other[q + d]) + Math.abs(sums[p + d + half] - other[q + d + half]);
  }
  if (least > most + 1e-3) return Infinity;
  let sum = 0;
  for (let j = 0; j < size; j++, p += n, q += n) {
    for (let i = 0; i < size; i++) sum += Math.abs(a[p + i] - b[q + i]);
    if (sum > most) return Infinity;
  }
  return sum / (size * size);
}

/** For each wanted cell of `now`: where it was in `then`, and how badly it fits. */
function movement(now, then, wanted) {
  const u = new Float32Array(G * G);
  const v = new Float32Array(G * G);
  const off = new Float32Array(G * G);
  const [big, mid, least] = levels(now);
  const [big2, mid2, least2] = levels(then);
  let cx = 0;
  let cy = 0;
  let best = Infinity;
  let bu = 0;
  let bv = 0;
  const small = (du, dv) => { // 64 across: cells of 2, blocks of 6
    const more = 0.25 * (Math.abs(du) + Math.abs(dv));
    if (more >= best) return;
    const cost = differ(mid, mid2, cx * 2 - 2, cy * 2 - 2, du, dv, best - more + 1e-4) + more;
    if (cost < best) { best = cost; bu = du; bv = dv; }
  };
  for (let c = 0; c < G * G; c++) {
    if (!wanted[c]) continue;
    cx = c % G;
    cy = Math.floor(c / G);
    best = Infinity;
    bu = 0;
    bv = 0;
    small(0, 0);
    if (cx && wanted[c - 1]) small(Math.round(u[c - 1] / 4), Math.round(v[c - 1] / 4)); // probably as its neighbours
    if (cy && wanted[c - G]) small(Math.round(u[c - G] / 4), Math.round(v[c - G] / 4));
    if (best > 1.5) { // 32 across: blocks of 5, anywhere nearby, then closer
      // Starting from the middle's cost only saves time: whatever beats it is still found, in the same order.
      let far = differ(least, least2, cx - 2, cy - 2, 0, 0, Infinity) + 1e-4;
      let fu = 0;
      let fv = 0;
      const { n, pad, sums } = least2;
      const at = (cy - 2 + pad) * n + cx - 2 + pad;
      const sum = least.sums[at];
      for (let dv = -5; dv <= 5; dv++) {
        for (let du = -5; du <= 5; du++) {
          const more = 0.25 * (Math.abs(du) + Math.abs(dv));
          if (more >= far || Math.abs(sum - sums[at + dv * n + du]) > (far - more) * 25 + 0.01) continue;
          const cost = differ(least, least2, cx - 2, cy - 2, du, dv, far - more + 1e-4) + more;
          if (cost < far) { far = cost; fu = du; fv = dv; }
        }
      }
      const [nu, nv] = [bu, bv];
      for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) small(fu * 2 + du, fv * 2 + dv);
      for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) small(nu + du, nv + dv);
    }
    const mu = bu * 2;
    const mv = bv * 2;
    best = differ(big, big2, cx * 4 - 2, cy * 4 - 2, mu, mv, Infinity) + 1e-4;
    for (let dv = -2; dv <= 2; dv++) { // 128 across: cells of 4, blocks of 8
      for (let du = -2; du <= 2; du++) {
        const more = 0.1 * (Math.abs(du) + Math.abs(dv));
        if (more >= best) continue;
        const cost = differ(big, big2, cx * 4 - 2, cy * 4 - 2, mu + du, mv + dv, best - more + 1e-4) + more;
        if (cost < best) { best = cost; bu = mu + du; bv = mv + dv; }
      }
    }
    u[c] = bu * 2;
    v[c] = bv * 2;
    off[c] = best;
  }
  return { u, v, off };
}

// Where each row or column of the picture falls between the cells: the cell before it, and how far past.
const CELL_AT = new Int32Array(N);
const PAST = new Float64Array(N);
const STARTS = new Int32Array(G); // first pixel of each cell; the last cell has none of its own
for (let i = N - 1; i >= 0; i--) {
  const g = Math.max(0, Math.min(G - 1.001, (i + 0.5) / CELL - 0.5));
  CELL_AT[i] = Math.floor(g);
  PAST[i] = g - CELL_AT[i];
  STARTS[CELL_AT[i]] = i;
}
STARTS[G - 1] = N;

/**
 * The outline for the frame with greys `now`, from looks `a` and `b` at either
 * side: { greys, person, head, skin }. `share`: how far along it is, 0..1.
 * `lost`: how much of her could not be followed, 0..1.
 */
export function between(a, b, now, share) {
  const wanted = new Uint8Array(G * G);
  for (const { person } of [a, b]) {
    for (let y = 0; y < N; y += 4) {
      for (let x = 0; x < N; x += 4) {
        if (person[y * N + x] < 0.3) continue;
        const cx = x >> 3;
        const cy = y >> 3;
        for (let j = Math.max(0, cy - 1); j <= Math.min(G - 1, cy + 1); j++) for (let i = Math.max(0, cx - 1); i <= Math.min(G - 1, cx + 1); i++) wanted[j * G + i] = 1;
      }
    }
  }
  const { u: ua, v: va, off: oa } = movement(now, a.greys, wanted);
  const { u: ub, v: vb, off: ob } = movement(now, b.greys, wanted);
  const { person: pa, head: ha, skin: sa } = a;
  const { person: pb, head: hb, skin: sb } = b;
  const person = new Float32Array(N * N);
  const head = new Float32Array(N * N);
  const skin = new Uint8Array(N * N);
  const early = 1 - share;
  let her = 0;
  let lost = 0;
  for (let y0 = 0; y0 < G - 1; y0++) {
    for (let x0 = 0; x0 < G - 1; x0++) {
      const c = y0 * G + x0;
      const d = c + G;
      if (!wanted[c] && !wanted[c + 1] && !wanted[d] && !wanted[d + 1]) continue;
      const [a0, a1, a2, a3] = [ua[c], ua[c + 1], ua[d], ua[d + 1]];
      const [b0, b1, b2, b3] = [va[c], va[c + 1], va[d], va[d + 1]];
      const [c0, c1, c2, c3] = [oa[c], oa[c + 1], oa[d], oa[d + 1]];
      const [d0, d1, d2, d3] = [ub[c], ub[c + 1], ub[d], ub[d + 1]];
      const [e0, e1, e2, e3] = [vb[c], vb[c + 1], vb[d], vb[d + 1]];
      const [f0, f1, f2, f3] = [ob[c], ob[c + 1], ob[d], ob[d + 1]];
      for (let y = STARTS[y0]; y < STARTS[y0 + 1]; y++) {
        const fy = PAST[y];
        for (let x = STARTS[x0]; x < STARTS[x0 + 1]; x++) {
          const fx = PAST[x];
          const w0 = (1 - fx) * (1 - fy);
          const w1 = fx * (1 - fy);
          const w2 = (1 - fx) * fy;
          const w3 = fx * fy;
          const offA = c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3;
          const offB = f0 * w0 + f1 * w1 + f2 * w2 + f3 * w3;
          const wa = early / (2 + offA * offA); // go by the one that fits
          const wb = share / (2 + offB * offB);
          let sx = Math.floor(x + a0 * w0 + a1 * w1 + a2 * w2 + a3 * w3 + 0.5);
          let sy = Math.floor(y + b0 * w0 + b1 * w1 + b2 * w2 + b3 * w3 + 0.5);
          const i = (sy < 0 ? 0 : sy > N - 1 ? N - 1 : sy) * N + (sx < 0 ? 0 : sx > N - 1 ? N - 1 : sx);
          sx = Math.floor(x + d0 * w0 + d1 * w1 + d2 * w2 + d3 * w3 + 0.5);
          sy = Math.floor(y + e0 * w0 + e1 * w1 + e2 * w2 + e3 * w3 + 0.5);
          const j = (sy < 0 ? 0 : sy > N - 1 ? N - 1 : sy) * N + (sx < 0 ? 0 : sx > N - 1 ? N - 1 : sx);
          const total = wa + wb;
          const s = sa[i];
          const t = sb[j];
          const at = y * N + x;
          const p = Math.fround((pa[i] * wa + pb[j] * wb) / total);
          person[at] = p;
          head[at] = (ha[i] * wa + hb[j] * wb) / total;
          if (s | t) skin[at] = (Math.floor(((s >> 4) * wa + (t >> 4) * wb) / total + 0.5) << 4) | Math.floor(((s & 15) * wa + (t & 15) * wb) / total + 0.5);
          if (p > 0.3) { her++; if ((offA < offB ? offA : offB) > 9) lost++; }
        }
      }
    }
  }
  return { person, head, skin, lost: her ? lost / her : 0 };
}
