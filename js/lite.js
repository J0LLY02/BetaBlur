// Runs models on the phone's main chip. LiteRT is about twice as quick there as
// onnxruntime-web, and more with the outline models, whose big layers are 8-bit.
// The detector is not: 8-bit moved its scores enough to lose covers. onnxruntime-web is
// kept for older versions of Chrome, the graphics chip and the eye finder.
const DIR = new URL('../lib/litert/', import.meta.url).href;
const ORT = new URL('../lib/ort/', import.meta.url).href;

export async function download(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url.split('/').pop()} (HTTP ${res.status})`);
  const total = Number(res.headers.get('content-length')) || 6e6;
  const chunks = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress?.(Math.min(1, got / total));
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

export async function getOrt(kind = 'wasm') {
  const ort = await import(ORT + (kind === 'webgpu' ? 'ort.webgpu.min.mjs' : 'ort.wasm.min.mjs'));
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = 1; // GitHub Pages cannot send the headers threads need
  ort.env.logLevel = 'error';
  return ort;
}

/** Runs an ONNX model: `run(input, shape)` gives its first answer. */
export async function onnxModel(ort, bytes, kind = 'wasm') {
  const session = await ort.InferenceSession.create(bytes, { executionProviders: [kind], graphOptimizationLevel: 'all' });
  const run = async (input, shape) => (await session.run({
    [session.inputNames[0]]: new ort.Tensor('float32', input, shape),
  }))[session.outputNames[0]].data;
  run.end = () => session.release();
  return run;
}

let ready;
/** Fails on phones that cannot run it. */
export function getLite() {
  ready ??= import(`${DIR}litert.mjs`).then(async (L) => {
    if (!(await L.supportsFeature('relaxedSimd'))) throw new Error('This version of Chrome is too old for the quick engine');
    await L.loadLiteRt(DIR);
    return L;
  }).catch((e) => {
    if (!navigator.onLine) ready = null; // it could not be fetched: try again once the internet is back
    throw e;
  });
  return ready;
}
/** Stops this worker using it: it gave wrong answers here. */
export function noLite() {
  if (!navigator.onLine) return; // it could not even be fetched
  ready = Promise.reject(new Error('The quick engine is not used'));
  ready.catch(() => {});
}

/** Runs a TFLite model: `run(input, shape)` gives a copy of its first answer. */
export async function liteModel(bytes) {
  const L = await getLite();
  const model = await L.loadAndCompile(bytes, { accelerator: 'wasm' });
  return async (input, shape) => {
    const tensor = new L.Tensor(input, shape);
    let out = [];
    try {
      out = await model.run(tensor);
      return Float32Array.from(await out[0].data());
    } finally {
      tensor.delete();
      for (const t of out) t.delete();
    }
  };
}

/** The model at `url` (no ending) the quick way if possible, otherwise the old way. */
export async function mainChipModel(url) {
  try {
    await getLite();
    return await liteModel(await download(`${url}.tflite`));
  } catch {
    return onnxModel(await getOrt(), await download(`${url}.onnx`));
  }
}

/** Milliseconds one go takes. The first go is only a warm-up. A slow chip is not asked again. */
export async function pace(go) {
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const t = performance.now();
    await go();
    const took = performance.now() - t;
    if (i) best = Math.min(best, took);
    if (took > 400 && i) break;
  }
  return best;
}
