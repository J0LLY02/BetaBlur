// Turns taps and finger drawings into outlines, inside the worker.
import { VideoSampleSink } from '../lib/mediabunny/mediabunny.min.mjs';
import { mainChipModel } from './lite.js';
import { follow, snap, spread } from './outline.js';

const MODEL = new URL('../models/touch-outline', import.meta.url).href;
const SIDE = 512;
let model = null;

const canvas = (w, h) => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });

/** Makes the mask bigger by a hair for covers, and gives it a soft edge. */
function finish(p, w, h, box, grow) {
  let area = 0; let sx = 0; let sy = 0;
  let inside = p;
  for (let i = 0; i < p.length; i++) if (p[i] > 0.5) { area++; sx += i % w; sy += Math.floor(i / w); }
  if (area < 12) return null;
  if (grow) {
    const r = Math.max(1, Math.round(Math.sqrt(area) * 0.04));
    inside = spread(p.map((v) => (v > 0.5 ? 1 : 0)), w, h, r).map((v) => (v > 0.04 ? 1 : 0));
  }
  return {
    ...box, mw: w, mh: h,
    cx: box.x + (sx / area / w) * box.w, cy: box.y + (sy / area / h) * box.h, // its middle
    a: Uint8Array.from(inside, (v) => Math.max(0, Math.min(255, ((v - 0.5) * 3 + 0.5) * 255))),
  };
}

/** Did the finger come back to where it started? */
function isLoop(points, ratio) {
  let long = 0;
  const step = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) / ratio);
  for (let i = 1; i < points.length; i++) long += step(points[i], points[i - 1]);
  return points.length > 8 && step(points[0], points.at(-1)) < long * 0.25;
}

/** `points` are fractions of the picture. A loop is filled; a line is painted thick. */
function outlineDrawing(picture, points, grow) {
  const { width: W, height: H } = picture;
  const loop = isLoop(points, W / H);
  const thick = loop ? 0 : Math.min(W, H) * 0.09;
  const xs = points.map((p) => p[0] * W);
  const ys = points.map((p) => p[1] * H);
  const left = Math.min(...xs) - thick / 2;
  const top = Math.min(...ys) - thick / 2;
  const right = Math.max(...xs) + thick / 2;
  const bottom = Math.max(...ys) + thick / 2;
  const pad = Math.max(right - left, bottom - top) * 0.3 + 8;
  const x0 = Math.max(0, left - pad);
  const y0 = Math.max(0, top - pad);
  const x1 = Math.min(W, right + pad);
  const y1 = Math.min(H, bottom + pad);
  const k = Math.min(1, 220 / Math.max(x1 - x0, y1 - y0));
  const w = Math.max(8, Math.round((x1 - x0) * k));
  const h = Math.max(8, Math.round((y1 - y0) * k));
  const pic = canvas(w, h);
  pic.drawImage(picture, x0, y0, x1 - x0, y1 - y0, 0, 0, w, h);
  const ink = canvas(w, h);
  ink.beginPath();
  points.forEach(([x, y], i) => ink[i ? 'lineTo' : 'moveTo']((x * W - x0) * k, (y * H - y0) * k));
  if (loop) ink.fill();
  else {
    ink.lineWidth = thick * k;
    ink.lineCap = ink.lineJoin = 'round';
    if (points.length === 1) ink.lineTo((points[0][0] * W - x0) * k + 0.1, (points[0][1] * H - y0) * k);
    ink.stroke();
  }
  const drawn = ink.getImageData(0, 0, w, h).data;
  const rough = new Float32Array(w * h);
  for (let i = 0; i < rough.length; i++) rough[i] = drawn[i * 4 + 3] > 127 ? 1 : 0;
  const p = snap(pic.getImageData(0, 0, w, h).data, w, h, rough);
  return finish(p, w, h, { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: (y1 - y0) / H }, grow);
}

/** The whole person or thing under a tap. */
async function outlineTap(picture, [x, y], grow) {
  model ??= await mainChipModel(MODEL);
  const c = canvas(SIDE, SIDE);
  c.drawImage(picture, 0, 0, SIDE, SIDE);
  const px = c.getImageData(0, 0, SIDE, SIDE).data;
  const input = new Float32Array(SIDE * SIDE * 4);
  for (let i = 0; i < SIDE * SIDE; i++) {
    for (let j = 0; j < 3; j++) input[i * 4 + j] = px[i * 4 + j] / 255;
    const d = Math.hypot((i % SIDE) - x * SIDE, Math.floor(i / SIDE) - y * SIDE);
    input[i * 4 + 3] = d <= 8 ? 1 : 0;
  }
  const raw = await model(input, [1, SIDE, SIDE, 4]);
  const N = SIDE / 2;
  const p = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) p[j * N + i] = raw[2 * j * SIDE + 2 * i];
  // Only the piece that was tapped.
  const keep = new Float32Array(N * N);
  let start = -1;
  let close = 100;
  for (let i = 0; i < p.length; i++) {
    const d = Math.hypot((i % N) - x * N, Math.floor(i / N) - y * N);
    if (p[i] > 0.5 && d < close) { close = d; start = i; }
  }
  if (start < 0) return null;
  const todo = [start];
  keep[start] = p[start];
  while (todo.length) {
    const i = todo.pop();
    const u = i % N;
    for (const j of [u > 0 ? i - 1 : -1, u < N - 1 ? i + 1 : -1, i - N, i + N]) {
      if (j >= 0 && j < p.length && !keep[j] && p[j] > 0.3) { keep[j] = p[j]; if (p[j] > 0.5) todo.push(j); }
    }
  }
  return finish(keep, N, N, { x: 0, y: 0, w: 1, h: 1 }, grow);
}

/** The shape under a tap or a drawing on `picture`. `grow`: a little bigger, for covers. */
export const outlineOf = async ({ picture, points, tap, grow }) => (tap ? outlineTap(picture, points[0], grow) : outlineDrawing(picture, points, grow));

const FOLLOW = 288; // long side of the small grey pictures used to follow things

/** Works out where a mark goes. `frames` are [{ t, grey }] of w x h. */
async function followMark(mark, frames, w, h, onStep) {
  const { mask: k } = mark;
  let start = 0;
  while (start < frames.length - 1 && frames[start + 1].t <= mark.at + 0.002) start++;
  const inside = (x, y) => {
    const i = Math.floor(((x + 0.5) / w - k.x) / k.w * k.mw);
    const j = Math.floor(((y + 0.5) / h - k.y) / k.h * k.mh);
    return i >= 0 && j >= 0 && i < k.mw && j < k.mh && k.a[j * k.mw + i] > 127;
  };
  const path = await follow(frames, w, h, start, inside, onStep);
  return path.map(({ t, m }) => ({ t, m: [m[0], m[1], m[2] / w, m[3] / w] }));
}

/** Gives each of `marks` its path through an opened clip. `check()` throws when it has to stop. */
export async function followThrough({ input, track, audio, info }, fps, marks, report, check = () => {}) {
  const k = FOLLOW / Math.max(info.width, info.height);
  const w = Math.max(16, Math.round(info.width * k));
  const h = Math.max(16, Math.round(info.height * k));
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true, alpha: false });
  ctx.imageSmoothingQuality = 'medium';
  const first = Math.max(0, await input.getFirstTimestamp(audio ? [track, audio] : [track]));
  const every = Math.max(1, Math.round(fps / 15));
  const frames = [];
  let n = 0;
  for await (const sample of new VideoSampleSink(track).samples(first)) {
    try {
      check();
      const t = Math.max(first, sample.timestamp);
      if (n++ % every === 0 || marks.some((m) => Math.abs(m.at - t) < 1.1 / fps)) {
        sample.draw(ctx, 0, 0, w, h);
        const px = ctx.getImageData(0, 0, w, h).data;
        const grey = new Uint8Array(w * h);
        for (let i = 0; i < grey.length; i++) grey[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
        frames.push({ t, grey });
      }
      report(0.4 * Math.min(1, t / info.duration));
    } finally {
      sample.close();
    }
  }
  let done = 0;
  for (const m of marks) {
    m.path = await followMark(m, frames, w, h, async () => {
      report(0.4 + 0.6 * Math.min(1, ++done / (frames.length * marks.length)));
      if (done % 10 === 0) await new Promise((r) => setTimeout(r)); // so Stop is heard
      check();
    });
  }
}
