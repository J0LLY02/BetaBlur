// Finds parts with the NudeNet 320n model, on whichever chip is quicker. A computer
// with a good graphics chip also uses the bigger 640m, which sees finer detail.
import { tinyOf } from './body.js';
import { EYES, LABELS, addSecond, addTurned, markMen, bumScore, iou, readOutput, turnPicture } from './covers.js';
import { crewSize } from './crew.js';
import { isPhone } from './device.js';
import { pickOut } from './outline.js';
import { createEyeFinder, overlap } from './eyes.js';
import { addTones } from './tone.js';
import { createCageFinder, isTurn } from './cage.js';
import { download, getLite, getOrt, liteModel, noLite, onnxModel, pace } from './lite.js';

export const SIZE = 320;
const BIG = 640;
const ALONE = 25; // ms: a graphics chip this quick finds parts by itself
const BIG_LIMIT = 80; // ms: slower than this and the bigger model is not worth the wait
const CAGED = ['FEMALE_GENITALIA_EXPOSED', 'MALE_GENITALIA_EXPOSED', 'ANUS_EXPOSED'];
const TORSO = ['FEMALE_BREAST_EXPOSED', 'FEMALE_BREAST_COVERED', 'MALE_BREAST_EXPOSED', 'BELLY_EXPOSED', 'BELLY_COVERED', 'FEMALE_GENITALIA_EXPOSED', 'FEMALE_GENITALIA_COVERED', 'MALE_GENITALIA_EXPOSED'];
const SURE = 0.35; // a bum scoring this is clear enough
const MODELS = new URL('../models/', import.meta.url).href;

/** A drawn face with a known answer, computed so it is the same everywhere. Colour planes one after another. */
export function testPicture(N = SIZE) {
  const a = new Float32Array(3 * N * N);
  const bg = [0.55, 0.65, 0.75];
  for (let c = 0; c < 3; c++) a.fill(bg[c], c * N * N, (c + 1) * N * N);
  const oval = (cx, cy, rx, ry, col, shade = 0) => {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        const m = Math.max(0, Math.min(1, ((1 - d) * Math.min(rx, ry)) / 2));
        if (!m) continue;
        for (let c = 0; c < 3; c++) {
          const i = c * N * N + y * N + x;
          a[i] = a[i] * (1 - m) + col[c] * (1 - shade * Math.min(1, d)) * m;
        }
      }
    }
  };
  const hair = [0.22, 0.13, 0.08];
  oval(160, 330, 130, 90, [0.2, 0.25, 0.45], 0.3);
  oval(160, 235, 30, 45, [0.78, 0.57, 0.46], 0.2);
  oval(160, 140, 84, 100, hair, 0.2);
  oval(160, 155, 66, 84, [0.9, 0.7, 0.58], 0.35);
  oval(160, 75, 60, 28, hair, 0.2);
  for (const s of [-1, 1]) {
    oval(160 + s * 27, 140, 13, 7, [0.97, 0.97, 0.97]);
    oval(160 + s * 27, 140, 6, 6.5, [0.25, 0.15, 0.1]);
    oval(160 + s * 27, 140, 2.6, 2.6, [0, 0, 0]);
    oval(160 + s * 27, 124, 16, 3.4, [0.25, 0.15, 0.1]);
    oval(160 + s * 7, 180, 3, 2.2, [0.45, 0.25, 0.2]);
  }
  oval(160, 168, 8, 14, [0.95, 0.76, 0.64], 0.15);
  oval(160, 203, 22, 8, [0.75, 0.3, 0.3], 0.2);
  oval(160, 202, 18, 2, [0.4, 0.1, 0.1]);
  return a;
}

/** Colour planes to colours side by side. */
function sideBySide(planes) {
  const n = planes.length / 3;
  const out = new Float32Array(planes.length);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = planes[c * n + i];
  return out;
}

/** Some phone graphics chips give wrong answers without an error. Catch that. */
function selfTest(out, anchors, ref) {
  let worst = 0;
  for (const { i, v } of ref) {
    v.forEach((want, r) => {
      const diff = Math.abs(out[r * anchors + i] - want) / (r < 4 ? 8 : 0.05);
      worst = Number.isFinite(diff) ? Math.max(worst, diff) : Infinity;
    });
  }
  return worst <= 1;
}

/** Checks a way of running the model before it is trusted. `planes`: it wants colours one after another. */
async function createEngine(kind, planes, go, size = SIZE) {
  const reference = await (await fetch(`${MODELS}selftest${size === SIZE ? '' : `-${size}`}.json`)).json();
  const shape = planes ? [1, 3, size, size] : [1, size, size, 3];
  const run = async (input) => {
    const data = await go(input, shape);
    const anchors = data.length / (4 + LABELS.length);
    if (anchors !== 2100 * (size / SIZE) ** 2) throw new Error(`Unexpected model output ${data.length}`);
    return { data, anchors };
  };
  const face = size === SIZE ? testPicture() : enlarge(testPicture(), size / SIZE);
  const { data, anchors } = await run(planes ? face : sideBySide(face));
  if (!selfTest(data, anchors, reference)) {
    await go.end?.();
    throw new Error(`The detector self-test gave wrong answers on ${kind}`);
  }
  return { kind, planes, run, end: () => go.end?.() };
}

/** Each dot of a colour-planes picture becomes k x k dots. */
export function enlarge(a, k, N = SIZE) {
  const M = N * k;
  const out = new Float32Array(3 * M * M);
  for (let c = 0; c < 3; c++) for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) out[(c * M + y) * M + x] = a[(c * N + Math.floor(y / k)) * N + Math.floor(x / k)];
  return out;
}

async function graphicsChip() {
  return createEngine('webgpu', true, await onnxModel(await getOrt('webgpu'), await download(`${MODELS}320n.onnx`), 'webgpu'));
}

/** The bigger model, for computers. Gives { engine, ms }, or throws. */
async function bigEngine(onProgress, limit) {
  const engine = await createEngine('webgpu', true, await onnxModel(await getOrt('webgpu'), await download(`${MODELS}640m.onnx`, onProgress), 'webgpu'), BIG);
  const blank = new Float32Array(3 * BIG * BIG);
  const ms = limit === Infinity ? 0 : await pace(() => engine.run(blank)); // for tests
  if (ms <= limit) return { engine, ms };
  await engine.end();
  throw new Error(`too slow, ${Math.round(ms)} ms a look`);
}

async function mainChip(onProgress) {
  try {
    await getLite();
    return await createEngine('wasm', false, await liteModel(await download(`${MODELS}320n.tflite`, onProgress)));
  } catch { // an older Chrome, or wrong answers
    noLite();
    return createEngine('wasm', true, await onnxModel(await getOrt(), await download(`${MODELS}320n.onnx`, onProgress)));
  }
}

/**
 * `slow`: leave the graphics chip alone. `helped`: helpers do the looking if it
 * falls to the main chip, so do not load anything here until it is needed.
 */
// `bigLimit`: use the bigger model as well if a look takes no longer than this many ms.
export async function createDetector({ onProgress, slow = false, helped = false, bigLimit = isPhone ? 0 : BIG_LIMIT } = {}) {
  const chip = !slow && await self.navigator.gpu?.requestAdapter().catch(() => null);
  let engine = helped && !chip ? null : await mainChip(onProgress);
  let gpuNote = 'not available';
  let gpuWorks = false; // even if it is not the quickest
  let big = null;
  let shares = false; // the graphics chip is one of several that look
  if (chip) {
    try {
      const gpu = await graphicsChip();
      const blank = new Float32Array(3 * SIZE * SIZE);
      const timed = (e) => pace(() => e.run(blank));
      const [one, main] = [await timed(gpu), await timed(engine)];
      gpuWorks = one < main * 2;
      gpuNote = `${Math.round(one)} ms a look, main chip ${Math.round(main)} ms shared by ${crewSize() || 1}`;
      if (bigLimit && (gpuWorks || bigLimit === Infinity)) {
        try {
          const found = await bigEngine(onProgress, bigLimit);
          big = found.engine;
          gpuNote += `, bigger model ${Math.round(found.ms)} ms`;
        } catch (e) { gpuNote += `, bigger model not used: ${String(e?.message || e).slice(0, 120)}`; }
      }
      // A very quick one needs no help. Others share the work with the helpers: which is
      // quicker cannot be told from one test, as the phone may have been busy just then.
      const quick = one <= ALONE && one < main / Math.max(1, crewSize() * 0.7);
      shares = helped && gpuWorks && !big && !quick;
      if (big || shares || quick || (!helped && one < main)) engine = gpu;
      else await gpu.end();
    } catch (e) {
      gpuNote = String(e?.message || e).slice(0, 200);
    }
  }

  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  ctx.imageSmoothingQuality = 'medium';

  /** Outlines a man's genitals, so covers can go round them. */
  const cut = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true, alpha: false });
  const outlineMan = (sample, d, hers) => {
    const W = sample.displayWidth;
    const H = sample.displayHeight;
    const x0 = Math.max(0, d.x - d.w * 0.3);
    const y0 = Math.max(0, d.y - d.h * 0.3);
    const x1 = Math.min(1, d.x + d.w * 1.3);
    const y1 = Math.min(1, d.y + d.h * 1.3);
    const k = Math.min(1, 128 / Math.max((x1 - x0) * W, (y1 - y0) * H));
    const w = Math.max(8, Math.round((x1 - x0) * W * k));
    const h = Math.max(8, Math.round((y1 - y0) * H * k));
    cut.canvas.width = w;
    cut.canvas.height = h;
    sample.draw(cut, -x0 * W * k, -y0 * H * k, W * k, H * k);
    const here = (b) => ({ x: ((b.x - x0) / (x1 - x0)) * w, y: ((b.y - y0) / (y1 - y0)) * h, w: (b.w / (x1 - x0)) * w, h: (b.h / (y1 - y0)) * h });
    const p = pickOut(cut.getImageData(0, 0, w, h).data, w, h, here(d), hers.map(here));
    return p && { x: x0, y: y0, w: x1 - x0, h: y1 - y0, mw: w, mh: h, a: Uint8Array.from(p, (v) => Math.max(0, Math.min(255, ((v - 0.5) * 4 + 0.5) * 255))) };
  };

  let findEyes = null;
  let isCage = null; // false if it cannot be had
  let way = 1; // which way round helped last
  let rest = false; // every other time is enough, and quicker
  const input = new Float32Array(3 * SIZE * SIZE);
  const infer = async (px) => {
    engine ??= await mainChip();
    const n = SIZE * SIZE;
    const [step, next] = engine.planes ? [1, n] : [3, 1];
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const k = i * step;
      input[k] = px[p] / 255;
      input[k + next] = px[p + 1] / 255;
      input[k + 2 * next] = px[p + 2] / 255;
    }
    return engine.run(input);
  };
  const wide = big && new OffscreenCanvas(BIG, BIG).getContext('2d', { willReadFrequently: true, alpha: false });
  if (wide) wide.imageSmoothingQuality = 'medium';
  /** What the bigger model finds, or nothing if it has to stop. */
  const lookCloser = async (sample, w, h) => {
    const k = BIG / SIZE;
    wide.fillStyle = '#000';
    wide.fillRect(0, 0, BIG, BIG);
    sample.draw(wide, 0, 0, w * k, h * k);
    const { data: px } = wide.getImageData(0, 0, BIG, BIG);
    const n = BIG * BIG;
    const planes = new Float32Array(3 * n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      planes[i] = px[p] / 255;
      planes[i + n] = px[p + 1] / 255;
      planes[i + 2 * n] = px[p + 2] / 255;
    }
    try {
      const { data, anchors } = await big.run(planes);
      return readOutput(data, anchors, 1 / (w * k), 1 / (h * k));
    } catch (e) {
      big = null; // the small one carries on
      gpuNote += `, bigger model stopped: ${String(e?.message || e).slice(0, 120)}`;
      return [];
    }
  };
  const look = async (px) => {
    try {
      return await infer(px);
    } catch (e) {
      if (engine.kind !== 'webgpu') throw e;
      // The graphics chip was taken away, often because the page went into the
      // background. Carry on from this same frame without it.
      shares = false;
      gpuWorks = false;
      gpuNote = `stopped part way: ${String(e?.message || e).slice(0, 150)}`;
      engine = await mainChip();
      return infer(px);
    }
  };

  return {
    /** Who looks when helpers do not. */
    get kind() { return shares ? 'wasm' : engine?.kind || 'wasm'; },
    get shares() { return shares; },
    get gpuNote() { return gpuNote; },
    get gpuWorks() { return gpuWorks; },
    /**
     * `sample` is a mediabunny VideoSample; drawing it applies the clip's rotation.
     * Gives { dets, tiny }: what was found, and a tiny grey copy for noticing cuts.
     */
    async detect(sample, eyes = false) {
      const long = Math.max(sample.displayWidth, sample.displayHeight);
      const w = (sample.displayWidth / long) * SIZE;
      const h = (sample.displayHeight / long) * SIZE;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, SIZE, SIZE);
      sample.draw(ctx, 0, 0, w, h);
      const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
      const full = (SIZE * SIZE) / (w * h); // the black border never changes, so make up for it
      const tiny = tinyOf(px, SIZE).map((v) => v * full);
      const { data, anchors } = await look(px);
      const dets = readOutput(data, anchors, 1 / w, 1 / h);
      // The model knows people who are upright best. If it is unsure, turn the picture both ways.
      const score = bumScore(data, anchors);
      if (score >= 0.03 && score < SURE && (rest = !rest)) {
        for (const side of [way, -way]) {
          const seen = await look(turnPicture(px, SIZE, Math.ceil(w), Math.ceil(h), side));
          addTurned(dets, readOutput(seen.data, seen.anchors, 1 / h, 1 / w), side);
          if (bumScore(seen.data, seen.anchors) >= SURE) { way = side; break; }
        }
      }
      if (big) addSecond(dets, await lookCloser(sample, w, h));
      markMen(dets);
      addTones(dets, px, SIZE, w, h);
      // A place about to be covered may be a chastity cage: look closer.
      const maybe = dets.filter((d) => d.s >= 0.08 && CAGED.includes(LABELS[d.c]));
      if (isCage !== false && isTurn(sample.timestamp) && maybe.some((d) => LABELS[d.c] !== 'MALE_GENITALIA_EXPOSED' || dets.some((q) => LABELS[q.c] === 'BUTTOCKS_EXPOSED'))) {
        try {
          isCage ??= createCageFinder(await onnxModel(await getOrt(), await download(`${MODELS}cage.onnx`)));
        } catch { isCage = false; } // offline, say: then it is covered like anything else
        const done = [];
        for (const d of maybe.sort((a, b) => b.s - a.s)) {
          const same = done.find((o) => iou(o, d) > 0.45);
          if (same) d.cage = same.cage;
          else if (isCage && done.length < 2) { d.cage = await isCage(sample, d); done.push(d); }
        }
      }
      const hers = dets.filter((d) => d.s >= 0.1 && LABELS[d.c] === 'FEMALE_GENITALIA_EXPOSED');
      for (const d of dets.filter((q) => LABELS[q.c] === 'MALE_GENITALIA_EXPOSED' && q.s >= 0.15).slice(0, 3)) {
        d.mask = outlineMan(sample, d, hers);
      }
      if (eyes) {
        findEyes ??= await createEyeFinder(await getOrt(), await download(`${MODELS}yunet-eyes.onnx`), await download(`${MODELS}face-mesh.onnx`).catch(() => null));
        const faces = [];
        for (const d of dets.filter((q) => LABELS[q.c].startsWith('FACE') && q.s >= 0.1).sort((a, b) => b.s - a.s)) {
          if (faces.every((f) => overlap(f, d) < 0.5)) faces.push(d);
        }
        for (const e of await findEyes(sample, faces, dets.filter((q) => TORSO.includes(LABELS[q.c]) && q.s >= 0.25))) dets.push({ c: EYES, ...e });
      }
      return { dets, tiny };
    },
  };
}
