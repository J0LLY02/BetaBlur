// Turns a rough shape drawn with a finger into an outline that hugs what is
// underneath, and follows shapes from frame to frame. No model needed.

/** Blurs a mask with a box of radius r. Used to find "near the edge". */
export function spread(a, w, h, r) {
  const mid = new Float32Array(a.length);
  const out = new Float32Array(a.length);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) sum += a[y * w + x + r];
      if (x - r - 1 >= 0) sum -= a[y * w + x - r - 1];
      if (x >= 0) mid[y * w + x] = sum / n;
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) sum += mid[(y + r) * w + x];
      if (y - r - 1 >= 0) sum -= mid[(y - r - 1) * w + x];
      if (y >= 0) out[y * w + x] = sum / n;
    }
  }
  return out;
}

let todo = new Int32Array(0); // spots still to look round, kept as this runs for every frame
/** Joined-up pieces of p above `floor`: the piece each spot is in (0: none), and how big each is. */
export function pieces(p, w, floor) {
  const mark = new Int32Array(p.length);
  const sizes = [0];
  if (todo.length < p.length) todo = new Int32Array(p.length);
  for (let i = 0; i < p.length; i++) {
    if (mark[i] || p[i] <= floor) continue;
    const id = sizes.length;
    let n = 0;
    let size = 0;
    const go = (j) => { if (!mark[j] && p[j] > floor) { mark[j] = id; todo[n++] = j; } };
    go(i);
    while (n) {
      const k = todo[--n];
      size++;
      const x = k % w;
      if (x > 0) go(k - 1);
      if (x < w - 1) go(k + 1);
      if (k >= w) go(k - w);
      if (k + w < p.length) go(k + w);
    }
    sizes.push(size);
  }
  return { mark, sizes };
}

const BINS = 12;
export function histogram(bins, weight) {
  const h = new Float32Array(BINS ** 3);
  for (let i = 0; i < bins.length; i++) h[bins[i]] += weight(i);
  // Share with neighbouring colours, so shading does not matter so much.
  for (const step of [1, BINS, BINS * BINS]) {
    const old = h.slice();
    for (let i = 0; i < h.length; i++) {
      const at = Math.floor(i / step) % BINS;
      h[i] = old[i] * 0.5 + (at > 0 ? old[i - step] * 0.25 : 0) + (at < BINS - 1 ? old[i + step] * 0.25 : 0);
    }
  }
  let sum = 0;
  for (const v of h) sum += v;
  for (let i = 0; i < h.length; i++) h[i] /= sum || 1;
  return h;
}

/**
 * Snaps `rough` (0..1 per pixel) to edges in the picture.
 * `rgba` is w x h pixels. `trust` is how far the drawn line may be wrong, as a
 * share of the shape's size. Where colours do not help, the drawn line stays.
 * Returns 0..1 per pixel.
 */
export function snap(rgba, w, h, rough, { trust = 0.14, rounds = 3 } = {}) {
  const n = w * h;
  let area = 0;
  for (let i = 0; i < n; i++) area += rough[i] > 0.5 ? 1 : 0;
  if (!area) return Float32Array.from(rough);
  const r = Math.max(2, Math.round(Math.sqrt(area) * trust));
  const near = spread(rough, w, h, r);
  const bins = new Uint16Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const q = (v) => Math.min(BINS - 1, (v * BINS) >> 8);
    bins[i] = q(rgba[p]) * BINS * BINS + q(rgba[p + 1]) * BINS + q(rgba[p + 2]);
  }
  // How alike neighbouring pixels are: 1 = same, near 0 = an edge.
  const right = new Float32Array(n);
  const down = new Float32Array(n);
  let total = 0;
  const gap = (a, b) => (rgba[a] - rgba[b]) ** 2 + (rgba[a + 1] - rgba[b + 1]) ** 2 + (rgba[a + 2] - rgba[b + 2]) ** 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x < w - 1) total += right[i] = gap(i * 4, i * 4 + 4);
      if (y < h - 1) total += down[i] = gap(i * 4, (i + w) * 4);
    }
  }
  const beta = 1 / (2 * Math.max(20, total / (2 * n)));
  for (let i = 0; i < n; i++) {
    right[i] = Math.exp(-right[i] * beta) + 0.002;
    down[i] = Math.exp(-down[i] * beta) + 0.002;
  }
  let p = Float32Array.from(rough);
  const want = new Float32Array(n);
  for (let round = 0; round < rounds; round++) {
    const local = (i) => (near[i] > 0 && near[i] < 1 ? 1 : near[i] >= 1 ? 0.6 : 0); // only colours close by count
    const inside = histogram(bins, (i) => p[i] * local(i));
    const wide = round === 0 ? spread(near, w, h, r) : null;
    const outside = histogram(bins, (i) => (1 - p[i]) * (near[i] > 0 || wide?.[i] > 0 ? 1 : 0.15));
    for (let i = 0; i < n; i++) {
      if (near[i] <= 0.001) { want[i] = 0; continue; }
      if (near[i] >= 0.999) { want[i] = 1; continue; }
      const a = inside[bins[i]] + 1e-5;
      const b = outside[bins[i]] + 1e-5;
      const colour = Math.max(-2.5, Math.min(2.5, Math.log(a / b)));
      const drawn = Math.log((near[i] + 0.02) / (1.02 - near[i]));
      want[i] = 1 / (1 + Math.exp(-(1.1 * colour + 0.9 * drawn)));
    }
    for (let k = 0; k < 40; k++) { // let neighbours that look alike agree
      for (let y = 0; y < h; y++) {
        for (let x = (y + k) & 1; x < w; x += 2) {
          const i = y * w + x;
          if (near[i] <= 0.001 || near[i] >= 0.999) { p[i] = want[i]; continue; }
          let sum = want[i] * 0.12;
          let weight = 0.12;
          if (x > 0) { sum += right[i - 1] * p[i - 1]; weight += right[i - 1]; }
          if (x < w - 1) { sum += right[i] * p[i + 1]; weight += right[i]; }
          if (y > 0) { sum += down[i - w] * p[i - w]; weight += down[i - w]; }
          if (y < h - 1) { sum += down[i] * p[i + w]; weight += down[i]; }
          p[i] = sum / weight;
        }
      }
    }
    if (round < rounds - 1) for (let i = 0; i < n; i++) p[i] = p[i] > 0.5 ? 1 : 0;
  }
  return p;
}

/**
 * Finds the thing inside `box` ({x, y, w, h} in pixels) by how its colours
 * differ from what is just outside. `keep` lists boxes that must stay covered
 * unless a pixel clearly belongs to the thing. Returns 0..1 per pixel, or null
 * when the colours do not tell them apart.
 */
export function pickOut(rgba, w, h, box, keep = []) {
  const n = w * h;
  const inBox = (b, x, y) => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;
  const zone = new Uint8Array(n); // 1 inside, 2 inside but guarded, 0 outside
  const bins = new Uint16Array(n);
  let room = 0;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      if (inBox(box, x, y)) { zone[i] = keep.some((k) => inBox(k, x, y)) ? 2 : 1; room++; }
      const q = (v) => Math.min(BINS - 1, (v * BINS) >> 8);
      bins[i] = q(rgba[i * 4]) * BINS * BINS + q(rgba[i * 4 + 1]) * BINS + q(rgba[i * 4 + 2]);
    }
  }
  const outside = histogram(bins, (i) => (zone[i] === 0 ? 1 : 0));
  // Start from colours seen more inside than out, away from the guarded part.
  let p = Float32Array.from(zone, (z) => (z === 1 ? 1 : 0));
  const middle = (i) => { // the thing is more likely in the middle than in a corner
    const u = ((i % w) - box.x - box.w / 2) / (box.w / 2);
    const v = (Math.floor(i / w) - box.y - box.h / 2) / (box.h / 2);
    return Math.exp(-(u * u + v * v) * 0.8);
  };
  let around = outside;
  for (let round = 0; round < 5; round++) {
    const thing = histogram(bins, (i) => (zone[i] === 1 ? p[i] * middle(i) : 0));
    if (round) around = histogram(bins, (i) => (zone[i] === 0 ? 1 : 1 - p[i]));
    const want = Float32Array.from(zone, (z, i) => {
      if (!z) return 0;
      const a = thing[bins[i]];
      const b = around[bins[i]] + 1e-5;
      if (z === 2 && !(a > 2 * b && a > 0.004)) return 0;
      return 1 / (1 + Math.exp(-2.5 * Math.log((a + 1e-5) / b)));
    });
    p = spread(want, w, h, 1).map((v, i) => (zone[i] && (zone[i] === 1 || want[i] > 0.5) ? v : 0));
  }
  // Keep the biggest joined-up piece.
  const mark = new Int32Array(n);
  let best = 0;
  let bestSize = 0;
  for (let i = 0, id = 0; i < n; i++) {
    if (mark[i] || p[i] <= 0.5) continue;
    const todo = [i];
    let size = 0;
    mark[i] = ++id;
    while (todo.length) {
      const k = todo.pop();
      size++;
      const x = k % w;
      for (const j of [x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1, k - w, k + w]) {
        if (j >= 0 && j < n && !mark[j] && p[j] > 0.5) { mark[j] = id; todo.push(j); }
      }
    }
    if (size > bestSize) { bestSize = size; best = id; }
  }
  const share = bestSize / Math.max(1, room);
  if (share < 0.12 || share > 0.85) return null;
  const only = p.map((v, i) => (mark[i] === best ? 1 : 0));
  // A solid shape has a middle. Thin scraps mean the colours were too alike.
  const solid = spread(only, w, h, 3);
  let core = 0;
  for (const v of solid) if (v > 0.98) core++;
  if (core < bestSize * 0.25) return null;
  const firm = spread(only, w, h, 1); // keep off the edge in the guarded part
  return p.map((v, i) => (mark[i] === best && (zone[i] === 1 || firm[i] > 0.98) ? v : 0));
}

// ---------- following ----------

/** Half-size copy of a grey picture. */
function half({ d, w, h }) {
  const W = w >> 1;
  const H = h >> 1;
  const o = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = 2 * y * w + 2 * x;
      o[y * W + x] = (d[i] + d[i + 1] + d[i + w] + d[i + w + 1] + 2) >> 2;
    }
  }
  return { d: o, w: W, h: H };
}
export function pyramid(grey, w, h) {
  const out = [{ d: grey, w, h }];
  while (out.length < 4 && Math.min(out.at(-1).w, out.at(-1).h) >= 32) out.push(half(out.at(-1)));
  return out;
}
const at = ({ d, w, h }, x, y) => {
  const cx = Math.max(0, Math.min(w - 1.001, x));
  const cy = Math.max(0, Math.min(h - 1.001, y));
  const i = cx | 0;
  const j = cy | 0;
  const u = cx - i;
  const v = cy - j;
  const k = j * w + i;
  return (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + w] * (1 - u) + d[k + w + 1] * u) * v;
};

/** Where the spot (x, y) in picture A went in picture B. null = lost. */
function chase(A, B, x, y, gx, gy) {
  const R = 4;
  const n = (2 * R + 1) ** 2;
  const T = new Float32Array(n);
  const Ix = new Float32Array(n);
  const Iy = new Float32Array(n);
  let dx = (gx - x) / 2 ** (A.length - 1);
  let dy = (gy - y) / 2 ** (A.length - 1);
  for (let l = A.length - 1; l >= 0; l--) {
    const s = 2 ** -l;
    const px = x * s;
    const py = y * s;
    let a = 0;
    let b = 0;
    let c = 0;
    for (let j = -R, k = 0; j <= R; j++) {
      for (let i = -R; i <= R; i++, k++) {
        T[k] = at(A[l], px + i, py + j);
        Ix[k] = (at(A[l], px + i + 1, py + j) - at(A[l], px + i - 1, py + j)) / 2;
        Iy[k] = (at(A[l], px + i, py + j + 1) - at(A[l], px + i, py + j - 1)) / 2;
        a += Ix[k] * Ix[k];
        b += Ix[k] * Iy[k];
        c += Iy[k] * Iy[k];
      }
    }
    const det = a * c - b * b;
    if (det > n) {
      for (let it = 0; it < 12; it++) {
        let e = 0;
        let f = 0;
        let mean = 0;
        const D = new Float32Array(n);
        for (let j = -R, k = 0; j <= R; j++) {
          for (let i = -R; i <= R; i++, k++) mean += D[k] = at(B[l], px + dx + i, py + dy + j) - T[k];
        }
        mean /= n; // ignore the light getting brighter or darker
        for (let k = 0; k < n; k++) { e += (D[k] - mean) * Ix[k]; f += (D[k] - mean) * Iy[k]; }
        const ux = (c * e - b * f) / det;
        const uy = (a * f - b * e) / det;
        dx -= ux;
        dy -= uy;
        if (ux * ux + uy * uy < 0.0004) break;
      }
    } else if (l === 0) return null;
    if (l) { dx *= 2; dy *= 2; }
  }
  const X = x + dx;
  const Y = y + dy;
  return X >= 0 && Y >= 0 && X < B[0].w && Y < B[0].h ? [X, Y] : null;
}

/** Spots with enough texture to follow, inside the shape. */
function spots(P, inside, max = 70) {
  const { d, w, h } = P[0];
  const all = [];
  for (let y = 5; y < h - 5; y += 2) {
    for (let x = 5; x < w - 5; x += 2) {
      if (!inside(x, y)) continue;
      let a = 0;
      let b = 0;
      let c = 0;
      for (let j = -3; j <= 3; j++) {
        for (let i = -3; i <= 3; i++) {
          const k = (y + j) * w + x + i;
          const gx = d[k + 1] - d[k - 1];
          const gy = d[k + w] - d[k - w];
          a += gx * gx;
          b += gx * gy;
          c += gy * gy;
        }
      }
      const v = (a + c - Math.sqrt((a - c) ** 2 + 4 * b * b)) / 2;
      if (v > 60) all.push([v, x, y]);
    }
  }
  all.sort((p, q) => q[0] - p[0]);
  const area = Math.max(1, all.length * 4);
  const apart = Math.max(3, Math.sqrt(area / max) * 0.8) ** 2;
  const out = [];
  for (const [, x, y] of all) {
    if (out.length >= max) break;
    if (out.every((o) => (o[0] - x) ** 2 + (o[1] - y) ** 2 >= apart)) out.push([x, y]);
  }
  return out;
}

/** Move, turn and resize that best explains the pairs: [a, b, x, y]. */
export const apply = ([a, b, tx, ty], x, y) => [a * x - b * y + tx, b * x + a * y + ty];
function fit(pairs) {
  const n = pairs.length;
  let mx = 0; let my = 0; let nx = 0; let ny = 0;
  for (const [x, y, X, Y] of pairs) { mx += x / n; my += y / n; nx += X / n; ny += Y / n; }
  let s = 0; let p = 0; let q = 0;
  for (const [x, y, X, Y] of pairs) {
    const u = x - mx; const v = y - my; const U = X - nx; const V = Y - ny;
    s += u * u + v * v; p += u * U + v * V; q += u * V - v * U;
  }
  const a = s > 1e-6 ? p / s : 1;
  const b = s > 1e-6 ? q / s : 0;
  return [a, b, nx - a * mx + b * my, ny - b * mx - a * my];
}
function robust(pairs, size) {
  if (pairs.length < 5) return null;
  const ok = Math.max(1.5, size * 0.05);
  let best = [];
  let seed = 7;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed % pairs.length; };
  for (let k = 0; k < 80; k++) {
    const i = next();
    const j = next();
    if (i === j) continue;
    const m = fit([pairs[i], pairs[j]]);
    const size2 = Math.hypot(m[0], m[1]);
    if (size2 < 0.7 || size2 > 1.4) continue;
    const good = pairs.filter(([x, y, X, Y]) => { const g = apply(m, x, y); return Math.hypot(g[0] - X, g[1] - Y) < ok; });
    if (good.length > best.length) best = good;
  }
  if (best.length < 5 || best.length < pairs.length * 0.35) return null;
  return { m: fit(best), share: best.length / pairs.length, n: best.length };
}

/** a after b */
const chain = (p, q) => {
  const [x, y] = apply(p, q[2], q[3]);
  return [p[0] * q[0] - p[1] * q[1], p[1] * q[0] + p[0] * q[1], x, y];
};

/**
 * Follows a shape. `frames` is a list of { t, grey } pictures of w x h, `start`
 * the index it was drawn on, and inside(x, y) says which pixels belong to it.
 * Returns [{ t, m }] for as long as it could be followed. m moves a point from
 * the drawing to that frame.
 */
export async function follow(frames, w, h, start, inside, onStep = async () => {}) {
  const first = pyramid(frames[start].grey, w, h);
  const home = spots(first, inside);
  let area = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) area++;
  const size = Math.sqrt(area);
  const path = [{ t: frames[start].t, m: [1, 0, 0, 0] }];
  for (const dir of [1, -1]) {
    let last = first;
    let m = [1, 0, 0, 0];
    for (let k = start + dir; k >= 0 && k < frames.length; k += dir) {
      await onStep();
      const now = pyramid(frames[k].grey, w, h);
      // From the frame before...
      const inv = 1 / (m[0] ** 2 + m[1] ** 2);
      const back = (x, y) => [((x - m[2]) * m[0] + (y - m[3]) * m[1]) * inv, ((y - m[3]) * m[0] - (x - m[2]) * m[1]) * inv];
      const from = spots(last, (x, y) => inside(...back(x, y).map(Math.round)));
      const pairs = [];
      for (const [x, y] of from) {
        const g = chase(last, now, x, y, x, y);
        const r = g && chase(now, last, g[0], g[1], g[0], g[1]); // and back again, to be sure
        if (r && Math.hypot(r[0] - x, r[1] - y) < 1) pairs.push([x, y, ...g]);
      }
      const step = robust(pairs, size);
      if (!step || step.share < 0.4) break; // hidden, gone, or the scene changed
      m = chain(step.m, m);
      // ...then straight from the drawing, so small errors do not add up.
      const direct = [];
      for (const [x, y] of home) {
        const guess = apply(m, x, y);
        const g = chase(first, now, x, y, ...guess);
        if (g && Math.hypot(g[0] - guess[0], g[1] - guess[1]) < Math.max(3, size * 0.12)) direct.push([x, y, ...g]);
      }
      const whole = robust(direct, size);
      if (whole && whole.n >= home.length * 0.5) m = whole.m;
      const [cx, cy] = apply(m, ...centre(inside, w, h));
      const big = Math.hypot(m[0], m[1]);
      if (cx < 0 || cy < 0 || cx > w || cy > h || big < 0.3 || big > 3.5) break;
      path.push({ t: frames[k].t, m });
      last = now;
    }
  }
  return path.sort((a, b) => a.t - b.t);
}
const centres = new WeakMap();
function centre(inside, w, h) {
  if (!centres.has(inside)) {
    let sx = 0; let sy = 0; let n = 0;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (inside(x, y)) { sx += x; sy += y; n++; }
    centres.set(inside, [sx / n || 0, sy / n || 0]);
  }
  return centres.get(inside);
}
