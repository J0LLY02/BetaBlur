// Finds eyes inside faces, with two small models. YuNet (MIT) finds which way up a face is and about
// where its eyes are. It is only right about upright faces, so a face is tried at up to eight angles.
// The face mesh (MediaPipe, Apache 2.0) then marks the eyelids themselves on the straightened face.
// It holds on with hair over the eyes, a low camera or the head down, where YuNet alone drifts.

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
 * tall are the bar's own size and tilt its angle. `thin` is how tall a Block bar is, so her
 * eyebrows and nose show.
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
  return bar((a[0] + b[0]) / 2 + ux * push, (a[1] + b[1]) / 2 + uy * push, gap + 0.75 * u + first + second, 0.55 * u, Math.atan2(b[1] - a[1], b[0] - a[0]), 0.42 * u);
}

// The points of the mesh that go round each eye.
const LIDS = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
];

/** Do the mesh's eyes and YuNet's match, within `off` of the space between them and `turn` degrees? The mesh alone can be sure of a face that is the wrong way up. */
export function agree(points, f, off, turn) {
  const eyes = LIDS.map((ids) => middle(ids, points));
  const gap = Math.hypot(eyes[0][0] - eyes[1][0], eyes[0][1] - eyes[1][1]);
  return eyes.every((e, i) => Math.hypot(e[0] - f.eyes[i][0], e[1] - f.eyes[i][1]) < gap * off) && Math.cos(tiltOf(eyes) - tiltOf(f.eyes)) > Math.cos((turn * Math.PI) / 180);
}
/** From -1 to 1: does the chin point the way her body is? */
function chinWay({ eyes: [a, b], nose }, down) {
  const [x, y] = [nose[0] - (a[0] + b[0]) / 2, nose[1] - (a[1] + b[1]) / 2];
  return (x * down[0] + y * down[1]) / ((Math.hypot(x, y) || 1) * Math.hypot(...down));
}
/** Is the nose past the eyes, as it is from the side? */
function isSideOn({ eyes: [a, b], nose }) {
  const at = ((nose[0] - a[0]) * (b[0] - a[0]) + (nose[1] - a[1]) * (b[1] - a[1])) / ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 || 1);
  return at < 0 || at > 1;
}

/**
 * Where the eyes of a head would be if none were made out: a taller bar. Null if they are above the picture.
 * `down` is which way her body is.
 */
export function guessBar(f, down = [0, 0.04]) {
  const cut = f.y < f.w * 0.03 && f.h < f.w && down[1] > Math.abs(down[0]); // the top of her head is out of the picture: go by her chin
  const y = cut ? f.y + f.h - f.w * 0.74 : f.y + f.h * 0.36;
  return cut && y < f.w * -0.1 ? null : bar(f.x + f.w / 2, y, f.w, cut ? f.w * 0.3 : f.h * 0.44, 0, cut ? f.w * 0.3 : f.h * 0.33);
}

const middle = (ids, points) => [0, 1].map((k) => ids.reduce((n, i) => n + points[i][k], 0) / ids.length);
const tiltOf = ([a, b]) => Math.atan2(b[1] - a[1], b[0] - a[0]);

/**
 * The same bar, going by the eyelids themselves: `points` are the face mesh's [x, y]. Knowing just where they
 * are, it can be thinner: with the usual cover size, 0.425 as tall as her eyes are apart, as the owner asked.
 */
export function lidBar(points) {
  const [a, b] = LIDS.map((ids) => middle(ids, points));
  const gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const tilt = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
  const along = [];
  const across = [];
  for (const i of LIDS.flat()) {
    along.push(points[i][0] * c + points[i][1] * s);
    across.push(points[i][1] * c - points[i][0] * s);
  }
  const [l, r, t, d] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)];
  const span = (i, j) => Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]);
  const u = Math.max(gap, span(234, 454) * 0.38, span(10, 152) * 0.32); // a turned head's eyes look closer together: go by its width, or its height from the side
  const [x, y] = [(l + r) / 2, (t + d) / 2];
  const edge = Math.min(a[1], b[1]) < 0.15 * u ? 0.2 * u : 0; // half out of the top of the picture, they are harder to place
  return bar(x * c - y * s, x * s + y * c, Math.max(1.3 * u, r - l + 0.3 * u), Math.max(0.55 * u, d - t + 0.2 * u) + edge, tilt, Math.max(0.327 * u, d - t + 0.1 * u) + edge);
}

export function bar(cx, cy, long, tall, tilt, thin = tall) {
  const c = Math.abs(Math.cos(tilt));
  const s = Math.abs(Math.sin(tilt));
  const w = long * c + tall * s;
  const h = long * s + tall * c;
  return { x: cx - w / 2, y: cy - h / 2, w, h, long, tall, tilt, thin };
}

const LONG = 960; // working copy of the frame
const SEARCH = 160;
const MEASURE = 320;
const MESH = 256;
const TURNS = [0, 1, -1, 2, -2, 3, -3, 4].map((n) => (n * Math.PI) / 4); // most people are the right way up: try that first

/** Without `mesh`, eyes are only found by YuNet. */
export async function createEyeFinder(ort, model, mesh = null) {
  const marker = mesh && await ort.InferenceSession.create(mesh, { executionProviders: ['wasm'] });
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  const surface = (w, h) => {
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true, alpha: false });
    ctx.imageSmoothingQuality = 'medium';
    return ctx;
  };
  const whole = surface(LONG, LONG);
  const crops = { [SEARCH]: surface(SEARCH, SEARCH), [MEASURE]: surface(MEASURE, MEASURE), [MESH]: surface(MESH, MESH) };

  /** The square of `side` round (cx, cy), straightened by `angle`: its pixels, and `back` to go from its places to the frame's. */
  function crop(N, cx, cy, side, angle) {
    const ctx = crops[N];
    const k = N / side;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, N, N);
    ctx.setTransform(k * c, -k * s, k * s, k * c, N / 2 - k * (c * cx + s * cy), N / 2 - k * (c * cy - s * cx));
    ctx.drawImage(whole.canvas, 0, 0);
    const back = ([x, y]) => {
      const u = (x - N / 2) / k;
      const v = (y - N / 2) / k;
      return [cx + c * u - s * v, cy + s * u + c * v];
    };
    return { k, back, px: ctx.getImageData(0, 0, N, N).data };
  }

  /** Faces in a canvas, looking at the square of `side` round (cx, cy) turned by `angle`. */
  async function look(N, cx, cy, side, angle, floor) {
    const { k, back, px } = crop(N, cx, cy, side, angle);
    const n = N * N;
    const input = new Float32Array(3 * n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      input[i] = px[p + 2];
      input[n + i] = px[p + 1];
      input[2 * n + i] = px[p];
    }
    const out = await session.run({ input: new ort.Tensor('float32', input, [1, 3, N, N]) });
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

  /** The face mesh on the square of `side` round (cx, cy), straightened by `angle`: { sure, points }. */
  async function mark(cx, cy, side, angle) {
    const { back, px } = crop(MESH, cx, cy, side, angle);
    const n = MESH * MESH;
    const input = new Float32Array(3 * n);
    for (let i = 0, p = 0; i < n; i++, p += 4) for (let c = 0; c < 3; c++) input[c * n + i] = px[p + c] / 255;
    const out = await marker.run({ input: new ort.Tensor('float32', input, [1, 3, MESH, MESH]) });
    const at = out.points.data;
    const points = [];
    for (let i = 0; i < at.length; i += 3) points.push(back([at[i], at[i + 1]]));
    return { sure: 1 / (1 + Math.exp(-out.out1.data[0])), points };
  }

  /** The eyelids of a face YuNet found, { sure, points }, or null if they cannot be made out. */
  async function lidsOf(f) {
    if (!marker) return null;
    const [a, b] = f.eyes;
    let angle = tiltOf(f.eyes);
    const u = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), f.size * 0.42);
    let at = [(a[0] + b[0]) / 2 - Math.sin(angle) * u * 0.45, (a[1] + b[1]) / 2 + Math.cos(angle) * u * 0.45]; // the middle of the face is below the eyes
    let side = u * 4.3;
    for (let go = 1; ; go++) { // each time the face is nearer the middle
      const seen = await mark(...at, side, angle);
      if (go > 1 && seen.sure >= 0.9 || go === 4) return seen.sure >= 0.5 ? seen : null;
      if (go === 2 && seen.sure < 0.005) return null;
      const was = { at, side, angle };
      angle = tiltOf([seen.points[33], seen.points[263]]);
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const along = seen.points.map(([x, y]) => x * c + y * s);
      const across = seen.points.map(([x, y]) => y * c - x * s);
      const [x0, x1, y0, y1] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)];
      const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
      at = [x * c - y * s, x * s + y * c];
      side = Math.max(x1 - x0, y1 - y0) * 1.5;
      const there = Math.hypot(at[0] - was.at[0], at[1] - was.at[1]) < side * 0.05 && Math.abs(side / was.side - 1) < 0.15 && Math.cos(angle - was.angle) > 0.99;
      if (seen.sure > 0.98 && there) return seen; // it was in the middle already
    }
  }

  async function eyesIn(box, down) {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const side = Math.max(box.w, box.h) * 1.5;
    const closer = async (f) => {
      const again = main(await look(MEASURE, cx, cy, side, tiltOf(f.eyes), 0.3), MEASURE);
      return again && fits(again, box, down) >= fits(f, box, down) - 0.1 ? again : f;
    };
    const chin = (f) => (Math.hypot(...down) > 0.1 ? chinWay(f, down) : 1); // does her chin point to her body, if that can be seen?
    let best = null;
    for (const turn of TURNS) {
      const f = main(await look(SEARCH, cx, cy, side, turn, 0.3), SEARCH);
      if (f && (!best || fits(f, box, down) > fits(best, box, down))) best = f;
      if (!marker || turn || !(f?.s > 0.6) || box.extra || box.s < 0.3) continue;
      // A clear face the right way up: no need to turn it.
      let lids = await lidsOf(f);
      if (lids?.sure >= 0.9 && agree(lids.points, f, 0.35, 10)) return { ...f, lids };
      if (!lids || fits(f, box, down) < 0.8) continue;
      const hit = await closer(f);
      lids = chin(hit) > 0 && await lidsOf(hit);
      if (lids?.sure >= 0.9 && agree(lids.points, hit, 0.5, 15)) return { ...hit, lids };
    }
    if (!best) return null;
    const hit = await closer(best);
    const fit = fits(hit, box, down);
    const way = chin(hit);
    const lids = fit >= 0.45 && way > -0.2 && await lidsOf(hit);
    if (lids && agree(lids.points, hit, 0.6, 20)) return { ...hit, lids };
    if (marker && (fit < 0.6 || way < 0.3)) return null; // without the eyelids it has to fit better, or it is a mistake
    return marker && !isSideOn(hit) ? { ...hit, ...await steady(hit) } : hit;
  }

  /**
   * For a face the mesh cannot read, such as one bowed right down. Each look by YuNet puts the eyes a bit off,
   * to one side or the other by how the face is turned: the middle of several is about three times nearer.
   */
  async function steady(hit) {
    const angle = tiltOf(hit.eyes);
    const [a, b] = hit.eyes;
    const u = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), hit.size * 0.42);
    const mid = [(a[0] + b[0]) / 2 - Math.sin(angle) * u * 0.25, (a[1] + b[1]) / 2 + Math.cos(angle) * u * 0.25];
    const seen = [hit];
    for (const [wide, turn] of [[2.6, -0.4], [2.6, 0.4], [4.2, -0.4], [4.2, 0.4]]) {
      const f = main(await look(MEASURE, ...mid, wide * u, angle + turn, 0.3), MEASURE);
      if (f && Math.cos(tiltOf(f.eyes) - angle) > 0.7 && Math.hypot(f.eyes[0][0] - a[0], f.eyes[0][1] - a[1]) < u) seen.push(f);
    }
    const typical = (pick) => { const v = seen.map(pick).sort((x, y) => x - y); return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2; };
    return { eyes: [0, 1].map((e) => [0, 1].map((k) => typical((f) => f.eyes[e][k]))), nose: [0, 1].map((k) => typical((f) => f.nose[k])) };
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
      let b = hit?.lids ? lidBar(hit.lids.points) : hit ? eyeBar(hit.eyes, hit.size, hit.nose) : guessBar(f, bodyWay(f, body));
      if (!b) continue; // her eyes are out of the picture
      if (doubtful) b = bar(b.x + b.w / 2, b.y + b.h / 2, b.long * 1.3, b.tall * 1.3, b.tilt, b.thin * 1.3); // not sure just where: cover more
      out.push({
        male: !!f.male,
        s: Math.max(f.s, hit?.s || 0), x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H,
        long: b.long / W, tall: b.tall / W, thin: b.thin / W, tilt: b.tilt, // sizes as a share of the width
        ...(doubtful ? { faint: true } : hit?.lids ? { lids: true } : !hit && { guess: true }),
      });
    }
    return out;
  };
}

const REACH = 1.6; // seconds between two sure looks to fill in. LOOKAHEAD in covers.js must leave room for it
const ALONE = 0.8; // how long one sure look counts for by itself
const AROUND = 0.6; // with no sure look about: go by the other looks this close in time
const near = (a, b, by) => Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, (a.y + a.h / 2 - b.y - b.h / 2) * by);

/**
 * Evens out eyes over time. With her head bowed, side on, or a hand over her face, one frame does not say where her
 * eyes are, but just before and after it does. Her head box is steady all along, so each unsure look takes the
 * eyes' place on her head from the sure looks round it, and the look itself only counts if it comes close.
 * `shots` is which shot each frame is in, `isFace` says if something seen is a head.
 */
export function calmEyes(frames, shots, isFace) {
  const looks = frames.map((f) => f.dets.filter((d) => d.long));
  const one = looks.flat()[0];
  if (!one) return frames;
  const by = (one.long * Math.abs(Math.sin(one.tilt)) + one.tall * Math.abs(Math.cos(one.tilt))) / one.h; // how tall the picture is for its width
  const heads = frames.map((f) => f.dets.filter(isFace).sort((a, b) => b.s - a.s).filter((d, i, all) => all.slice(0, i).every((o) => overlap(o, d) < 0.5)));
  const headOf = (k, d, far = 0.8) => heads[k].filter((h) => near(h, d, by) < h.w * far).sort((a, b) => near(a, d, by) - near(b, d, by))[0];
  /** Where a bar is on its head, in head widths: from its middle, its top and its chin. */
  const onHead = (d, h) => {
    const y = (d.y + d.h / 2) * by;
    return { x: (d.x + d.w / 2 - h.x - h.w / 2) / h.w, top: (y - h.y * by) / h.w, chin: ((h.y + h.h) * by - y) / h.w, long: d.long / h.w, tall: d.tall / h.w, thin: d.thin / h.w, tilt: d.tilt };
  };
  const mix = (a, b, k) => {
    const out = {};
    for (const key of Object.keys(a)) out[key] = a[key] + (b[key] - a[key]) * k;
    if ('tilt' in a) out.tilt = a.tilt + Math.atan2(Math.sin(b.tilt - a.tilt), Math.cos(b.tilt - a.tilt)) * k;
    return out;
  };
  const box = ({ x, y, w, h }) => ({ x, y, w, h });
  const place = (cx, cy, { long, tall, thin, tilt }) => { // cy in widths
    const [c, s] = [Math.abs(Math.cos(tilt)), Math.abs(Math.sin(tilt))];
    const [w, h] = [long * c + tall * s, (long * s + tall * c) / by];
    return { x: cx - w / 2, y: cy / by - h / 2, w, h, long, tall, thin, tilt };
  };
  /** The bar that `on` says, on head `h`. Cut off by the picture's edge, a head is measured from its other end. */
  const expected = (on, h) => {
    const top = h.y * by + on.top * h.w;
    const chin = (h.y + h.h) * by - on.chin * h.w;
    const y = h.y * by < h.w * 0.03 ? chin : h.y + h.h > 0.99 ? top : (top + chin) / 2;
    return place(h.x + h.w / 2 + on.x * h.w, y, { long: on.long * h.w, tall: on.tall * h.w, thin: on.thin * h.w, tilt: on.tilt });
  };
  const turned = (a, b) => Math.abs(Math.atan2(Math.sin(a.tilt - b.tilt), Math.cos(a.tilt - b.tilt)));
  /** An unsure look `d` (or none) with where the eyes should be. */
  const settle = (e, d, like) => {
    const u = e.long / 1.77; // about how far apart her eyes are
    const off = d && !d.guess ? near(e, d, by) / u : 9;
    const base = { ...like, s: Math.max(d?.s || 0, like.s * 0.8), lids: undefined, faint: undefined, guess: undefined, calm: true };
    if (off > 0.5 || turned(e, d) > 0.45) return { ...base, ...e, thin: Math.max(e.thin, 0.45 * u) };
    const [px, py] = [d.x + d.w / 2 - e.x - e.w / 2, (d.y + d.h / 2 - e.y - e.h / 2) * by];
    const [along, across] = [Math.abs(px * Math.cos(e.tilt) + py * Math.sin(e.tilt)), Math.abs(py * Math.cos(e.tilt) - px * Math.sin(e.tilt))];
    const m = mix({ x: e.x + e.w / 2, y: (e.y + e.h / 2) * by, tilt: e.tilt }, { x: d.x + d.w / 2, y: (d.y + d.h / 2) * by, tilt: d.tilt }, 0.5);
    return { ...base, ...place(m.x, m.y, { long: Math.max(e.long, d.long * 0.9) + along * 0.5, tall: Math.max(e.tall, 0.55 * u + across), thin: Math.max(e.thin, 0.35 * u + across * 0.8), tilt: m.tilt }) }; // room for both
  };

  // Follow each head through the shot, and note where its eyes seemed to be in each look.
  const tracks = [];
  const trackOf = new Map();
  heads.forEach((list, k) => {
    for (const h of list) {
      const track = tracks.filter((q) => q.k < k && shots[q.k] === shots[k] && frames[k].t - frames[q.k].t <= 0.5 && near(q.h, h, by) < h.w * 0.6 && Math.max(q.h.w / h.w, h.w / q.h.w) < 1.6)
        .sort((a, b) => near(a.h, h, by) - near(b.h, h, by))[0] || { seen: [] };
      if (!track.h) tracks.push(track);
      Object.assign(track, { k, h });
      trackOf.set(h, track);
      const d = looks[k].filter((q) => !q.guess && headOf(k, q) === h).sort((a, b) => !!b.lids - !!a.lids || near(a, h, by) - near(b, h, by))[0];
      if (d) track.seen.push({ k, d, on: onHead(d, h) });
    }
  });
  const wrong = new Set();
  /** Where the eyes are on head `h` going by the unsure looks at it about then: the middle one each way. Null if there are too few. */
  const usual = (k, h) => {
    const seen = trackOf.get(h).seen.filter((q) => Math.abs(frames[q.k].t - frames[k].t) <= AROUND && (!q.d.lids || wrong.has(q.d)));
    if (seen.length < 3) return null;
    const middle = (pick) => { const v = seen.map(pick).sort((a, b) => a - b); return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2; };
    const way = Math.atan2(seen.reduce((n, q) => n + Math.sin(q.on.tilt), 0), seen.reduce((n, q) => n + Math.cos(q.on.tilt), 0));
    const on = { tilt: way + middle((q) => Math.atan2(Math.sin(q.on.tilt - way), Math.cos(q.on.tilt - way))) };
    for (const key of ['x', 'top', 'chin', 'long', 'tall', 'thin']) on[key] = middle((q) => q.on[key]);
    const spread = middle((q) => Math.abs(q.on.top - on.top));
    return { ...on, long: on.long + 2 * middle((q) => Math.abs(q.on.x - on.x)), thin: on.thin + spread, tall: on.tall + spread };
  };
  // A face with no head round it, such as a tattoo, has to be there more than once.
  looks.forEach((list, k) => {
    for (const d of list) {
      if (headOf(k, d, 1.2)) continue;
      let again = false;
      for (const step of [-1, 1]) {
        for (let j = k + step; frames[j] && shots[j] === shots[k] && Math.abs(frames[j].t - frames[k].t) <= 0.35; j += step) again ||= looks[j].some((o) => near(o, d, by) < d.long * 0.6 && turned(o, d) < 0.6);
      }
      if (!again) wrong.add(d);
    }
  });

  // Follow each head from one sure look to the next.
  const lines = [];
  looks.forEach((list, k) => {
    for (const d of list) {
      if (!d.lids || wrong.has(d)) continue;
      const h = headOf(k, d);
      if (!h) continue;
      const t = frames[k].t;
      const line = lines.filter((l) => l.at(-1).k < k && shots[l.at(-1).k] === shots[k] && t - frames[l.at(-1).k].t <= REACH && near(l.at(-1).h, h, by) < h.w * 1.2 && Math.max(l.at(-1).h.w / h.w, h.w / l.at(-1).h.w) < 1.6)
        .sort((a, b) => near(a.at(-1).h, h, by) - near(b.at(-1).h, h, by))[0];
      const now = { k, d, h, on: onHead(d, h) };
      if (line) line.push(now); else lines.push([now]);
    }
  });
  const swaps = frames.map(() => new Map());
  const more = frames.map(() => []);
  for (const line of lines) {
    // A sure look or two among many that are not has to match them.
    if (line.length < 3) {
      const other = line.map(({ k, h }) => { const on = usual(k, h); return on && expected(on, h); });
      if (line.every(({ d }, i) => other[i] && (turned(other[i], d) > 0.45 || near(other[i], d, by) > (d.long / 1.77) * 0.7))) {
        for (const { d } of line) wrong.add(d);
        continue;
      }
    }
    // One odd look between two that match each other is a mistake too.
    for (let i = 1; i < line.length - 1; i++) {
      const [p, q, n] = [line[i - 1], line[i], line[i + 1]];
      const [a, b] = [frames[q.k].t - frames[p.k].t, frames[n.k].t - frames[q.k].t];
      if (a > 0.35 || b > 0.35) continue;
      const e = expected(mix(p.on, n.on, a / (a + b)), q.h);
      const odd = turned(p.d, n.d) < 0.3 && (near(e, q.d, by) > (e.long / 1.77) * 0.6 || turned(e, q.d) > 0.45);
      if (odd || Math.min(turned(p.d, q.d), turned(n.d, q.d)) > 0.9) wrong.add(line.splice(i--, 1)[0].d);
    }
    const unsure = (k, e) => looks[k].filter((d) => !d.lids && !swaps[k].has(d) && near(d, e, by) < e.long * 0.7).sort((a, b) => near(a, e, by) - near(b, e, by))[0]
      || looks[k].find((d) => wrong.has(d) && !swaps[k].has(d) && near(d, e, by) < e.long * 0.7);
    for (let i = 0; i < line.length - 1; i++) {
      const [p, n] = [line[i], line[i + 1]];
      const long = frames[n.k].t - frames[p.k].t;
      const at = (k) => (frames[k].t - frames[p.k].t) / long;
      const known = [{ k: p.k, h: p.h }];
      for (let k = p.k + 1; k < n.k; k++) {
        const last = known.at(-1);
        const guess = mix(box(last.h), box(n.h), (frames[k].t - frames[last.k].t) / (frames[n.k].t - frames[last.k].t));
        const h = headOf(k, guess, 0.5);
        if (h && Math.max(h.w / guess.w, guess.w / h.w) < 1.5) known.push({ k, h });
      }
      known.push({ k: n.k, h: n.h });
      for (let j = 0, k = p.k + 1; k < n.k; k++) {
        while (known[j + 1].k <= k) j++;
        const [a, b] = [known[j], known[j + 1]];
        const h = mix(box(a.h), box(b.h), (frames[k].t - frames[a.k].t) / (frames[b.k].t - frames[a.k].t));
        const e = expected(mix(p.on, n.on, at(k)), h);
        const d = unsure(k, e);
        if (!d && a.k !== k && long > 1) continue; // nothing was seen of her here
        if (d) swaps[k].set(d, settle(e, d, p.d)); else more[k].push(settle(e, null, p.d));
      }
    }
    for (const [from, step] of [[line[0], -1], [line.at(-1), 1]]) { // before the first and after the last
      for (let k = from.k + step; frames[k] && shots[k] === shots[from.k] && Math.abs(frames[k].t - frames[from.k].t) <= ALONE; k += step) {
        const h = headOf(k, from.h, 1.2);
        const e = h && expected(from.on, h);
        const d = h && unsure(k, e);
        if (d) swaps[k].set(d, settle(e, d, from.d));
      }
    }
  }
  // Where nothing sure is near, the looks go by each other.
  looks.forEach((list, k) => {
    for (const d of list) {
      if (d.lids && !wrong.has(d) || swaps[k].has(d)) continue;
      const h = headOf(k, d);
      const on = h && usual(k, h);
      if (on) swaps[k].set(d, { ...d, ...expected(on, h), lids: undefined, guess: undefined, calm: true });
    }
  });
  return frames.map((f, k) => {
    const placed = [...swaps[k].values(), ...more[k], ...looks[k].filter((d) => d.lids && !wrong.has(d))];
    // A head whose eyes are known has no others, such as a hand or a neck that looked like a face.
    const spare = (d) => d.long && (!d.lids || wrong.has(d)) && !swaps[k].has(d) && placed.some((o) => {
      const mine = headOf(k, d, 1.2);
      return mine ? mine === headOf(k, o, 1.2) : near(d, o, by) < o.long;
    });
    const gone = (d) => spare(d) || wrong.has(d) && !swaps[k].has(d);
    if (!placed.some((d) => d.calm) && !looks[k].some(gone)) return f;
    return { ...f, dets: [...f.dets.filter((d) => !gone(d)).map((d) => swaps[k].get(d) || d), ...more[k]].filter((d) => !d.calm || d.y + d.h > 0) }; // not once they are above the picture
  });
}
