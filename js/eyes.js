// Finds eyes inside faces, using the small YuNet model (MIT).
// YuNet is only right about eyes on upright faces, so each face is tried at
// eight angles, then straightened and measured again.

/** Reads YuNet output into faces [{s, x, y, w, h, eyes: [[x, y], [x, y]]}], in input pixels. */
export function readFaces(out, N, floor) {
  const found = [];
  for (const st of [8, 16, 32]) {
    const cols = N / st;
    const cls = out[`cls_${st}`].data;
    const obj = out[`obj_${st}`].data;
    const box = out[`bbox_${st}`].data;
    const kps = out[`kps_${st}`].data;
    for (let i = 0; i < cls.length; i++) {
      const s = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])));
      if (!(s >= floor)) continue;
      const c = i % cols;
      const r = Math.floor(i / cols);
      const w = Math.exp(box[i * 4 + 2]) * st;
      const h = Math.exp(box[i * 4 + 3]) * st;
      found.push({
        s, w, h,
        x: (c + box[i * 4]) * st - w / 2,
        y: (r + box[i * 4 + 1]) * st - h / 2,
        eyes: [0, 1].map((k) => [(kps[i * 10 + 2 * k] + c) * st, (kps[i * 10 + 2 * k + 1] + r) * st]),
        nose: [(kps[i * 10 + 4] + c) * st, (kps[i * 10 + 5] + r) * st],
      });
    }
  }
  found.sort((a, b) => b.s - a.s);
  const kept = [];
  for (const f of found) if (kept.every((k) => overlap(k, f) < 0.3)) kept.push(f);
  return kept;
}

/** Share of the smaller box that the two boxes have in common. */
export function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
}

/**
 * How likely a face found in a head's `box` is the right way up. Looking down, a chin and neck can
 * pass for a face the other way up, with a better score. But that face is too big for the head, and
 * its eyes are at the edge of it or outside. Hair over the eyes or a low camera can make it a tie, so `down` says which
 * way her body is from her head, and how much to go by it: from bodyWay.
 */
export function fits(f, box, down = [0, 0]) {
  const head = Math.min(box.w, box.h);
  const [a, b] = f.eyes;
  const off = Math.hypot((a[0] + b[0]) / 2 - box.x - box.w / 2, (a[1] + b[1]) / 2 - box.y - box.h / 2) / head;
  let way = 0;
  if (f.nose) {
    const [x, y] = [f.nose[0] - (a[0] + b[0]) / 2, f.nose[1] - (a[1] + b[1]) / 2];
    way = (x * down[0] + y * down[1]) / (Math.hypot(x, y) || 1);
  }
  return f.s - 0.5 * Math.max(0, f.size / head - 1.15) - 0.5 * Math.max(0, off - 0.4) + way;
}

/** Which way the body is from a `face`, going by the `parts` seen: for `fits`. With none nearby, people are more often the right way up. All in pixels. */
export function bodyWay(face, parts) {
  const size = Math.max(face.w, face.h);
  let x = 0;
  let y = 0;
  for (const p of parts) {
    const u = p.x + p.w / 2 - face.x - face.w / 2;
    const v = p.y + p.h / 2 - face.y - face.h / 2;
    const far = Math.hypot(u, v);
    if (far < size * 0.5 || far > size * 6) continue;
    x += (u / far) * p.s * (size / far); // the nearest count most: there may be someone else
    y += (v / far) * p.s * (size / far);
  }
  const all = Math.hypot(x, y);
  return all > 0.1 ? [(x / all) * 0.12, (y / all) * 0.12] : [0, 0.04];
}

/**
 * A bar over both eyes that tilts with the head. `face` is the face width, for
 * heads turned sideways, and `nose` says which eye is nearer: that one looks wider,
 * so the bar goes further round it. x, y, w, h is the upright box round the bar; long and
 * tall are the bar's own size and tilt its angle.
 */
export function eyeBar([a, b], face, nose = null) {
  const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const u = Math.max(gap, face * 0.38);
  const [ux, uy] = gap ? [(b[0] - a[0]) / gap, (b[1] - a[1]) / gap] : [1, 0];
  // Where the nose is between the eyes: 0.5 is straight on, 1 is right under the second eye.
  const at = nose && gap ? ((nose[0] - a[0]) * ux + (nose[1] - a[1]) * uy) / gap : 0.5;
  const more = 0.6 * u * Math.max(-0.5, Math.min(0.5, at - 0.5));
  const [first, second] = [Math.max(0, more), Math.max(0, -more)]; // how much further past each eye
  const push = (second - first) / 2;
  return bar((a[0] + b[0]) / 2 + ux * push, (a[1] + b[1]) / 2 + uy * push, gap + 0.75 * u + first + second, 0.55 * u, Math.atan2(b[1] - a[1], b[0] - a[0]));
}

export function bar(cx, cy, long, tall, tilt) {
  const c = Math.abs(Math.cos(tilt));
  const s = Math.abs(Math.sin(tilt));
  const w = long * c + tall * s;
  const h = long * s + tall * c;
  return { x: cx - w / 2, y: cy - h / 2, w, h, long, tall, tilt };
}

const LONG = 960; // working copy of the frame
const SEARCH = 160;
const MEASURE = 320;

export async function createEyeFinder(ort, model) {
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  const surface = (w, h) => {
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true, alpha: false });
    ctx.imageSmoothingQuality = 'medium';
    return ctx;
  };
  const whole = surface(LONG, LONG);
  const crops = { [SEARCH]: surface(SEARCH, SEARCH), [MEASURE]: surface(MEASURE, MEASURE) };

  /** Faces in a canvas, looking at the square of `side` round (cx, cy) turned by `angle`. */
  async function look(N, cx, cy, side, angle, floor) {
    const ctx = crops[N];
    const k = N / side;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, N, N);
    ctx.setTransform(k * c, -k * s, k * s, k * c, N / 2 - k * (c * cx + s * cy), N / 2 - k * (c * cy - s * cx));
    ctx.drawImage(whole.canvas, 0, 0);
    const px = ctx.getImageData(0, 0, N, N).data;
    const n = N * N;
    const input = new Float32Array(3 * n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      input[i] = px[p + 2];
      input[n + i] = px[p + 1];
      input[2 * n + i] = px[p];
    }
    const out = await session.run({ input: new ort.Tensor('float32', input, [1, 3, N, N]) });
    const back = ([x, y]) => {
      const u = (x - N / 2) / k;
      const v = (y - N / 2) / k;
      return [cx + c * u - s * v, cy + s * u + c * v];
    };
    return readFaces(out, N, floor).map((f) => ({
      ...f,
      size: f.w / k,
      mid: [f.x + f.w / 2, f.y + f.h / 2],
      eyes: f.eyes.map(back),
      nose: back(f.nose),
    }));
  }
  /** The face nearest the middle of the crop, preferring sure ones. */
  const main = (faces, N) => faces.map((f) => ({ f, v: f.s - 0.6 * Math.hypot(f.mid[0] / N - 0.5, f.mid[1] / N - 0.5) }))
    .sort((a, b) => b.v - a.v)[0]?.f;

  async function eyesIn(box, down) {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const side = Math.max(box.w, box.h) * 1.5;
    let best = null;
    for (let i = 0; i < 8; i++) {
      const f = main(await look(SEARCH, cx, cy, side, (i * Math.PI) / 4, 0.3), SEARCH);
      if (f && (!best || fits(f, box, down) > fits(best, box, down))) best = f;
    }
    if (!best) return null;
    const [a, b] = best.eyes;
    const again = main(await look(MEASURE, cx, cy, side, Math.atan2(b[1] - a[1], b[0] - a[0]), 0.3), MEASURE);
    return again && fits(again, box, down) >= fits(best, box, down) - 0.1 ? again : best;
  }

  /**
   * `faces` are the main detector's face boxes, as fractions of the picture, and `parts` what it saw of bodies.
   * Returns eye bars as fractions, each with a score.
   */
  return async (sample, faces, parts = []) => {
    const long = Math.max(sample.displayWidth, sample.displayHeight);
    const W = (sample.displayWidth / long) * LONG;
    const H = (sample.displayHeight / long) * LONG;
    whole.fillStyle = '#000';
    whole.fillRect(0, 0, LONG, LONG);
    sample.draw(whole, 0, 0, W, H);

    const todo = faces.map((f) => ({ male: f.male, s: f.s, x: f.x * W, y: f.y * H, w: f.w * W, h: f.h * H }));
    for (const f of await look(MEASURE, LONG / 2, LONG / 2, LONG, 0, 0.6)) { // faces the main detector missed
      const g = LONG / MEASURE;
      const b = { extra: true, s: f.s, x: f.x * g, y: f.y * g, w: f.w * g, h: f.h * g };
      if (todo.every((t) => overlap(t, b) < 0.4)) todo.push(b);
    }
    todo.sort((a, b) => b.s - a.s);
    const body = parts.map((p) => ({ s: p.s, x: p.x * W, y: p.y * H, w: p.w * W, h: p.h * H }));
    const out = [];
    for (const f of todo.slice(0, 8)) {
      const hit = await eyesIn(f, bodyWay(f, body));
      // Soft toys and patterns can look a bit like a face. Unless the main
      // detector is fairly sure, it must clearly have eyes to count.
      // Less sure than that is enough to keep a cover going, not to start one.
      const sure = hit ? fits(hit, f) : 0;
      const doubtful = (f.extra || f.s < 0.3) && sure < 0.75;
      if (doubtful && sure < 0.5) continue;
      // A face with no clear eyes: cover where eyes would be, a bit bigger.
      let b = hit ? eyeBar(hit.eyes, hit.size, hit.nose) : bar(f.x + f.w / 2, f.y + f.h * 0.36, f.w, f.h * 0.44, 0);
      if (doubtful) b = bar(b.x + b.w / 2, b.y + b.h / 2, b.long * 1.3, b.tall * 1.3, b.tilt); // not sure just where: cover more
      out.push({
        male: !!f.male,
        s: Math.max(f.s, hit?.s || 0), x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H,
        long: b.long / W, tall: b.tall / W, tilt: b.tilt, // both sizes as a share of the width
        ...(doubtful && { faint: true }),
      });
    }
    return out;
  };
}
