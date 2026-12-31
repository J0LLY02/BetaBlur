// Tells a chastity cage from everything else, so it is never covered. A small
// TinyCLIP picture model with one extra layer, trained on shop photos of cages.
const N = 224;
const EVERY = 4; // times a second

/** Is this frame one to look at closely? The same answer whichever helper has it. */
export const isTurn = (t) => (t * EVERY) % 1 < 0.42;

/** `run(input, shape)` gives the model's answer, 0..1. */
export function createCageFinder(run) {
  const ctx = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true, alpha: false });
  ctx.imageSmoothingQuality = 'medium';
  /** How much the place `d` in `sample` looks like a cage, 0..1. */
  return async (sample, d) => {
    const W = sample.displayWidth;
    const H = sample.displayHeight;
    const side = Math.min(Math.max(d.w * W, d.h * H) * 1.4, Math.max(W, H));
    const x = (d.x + d.w / 2) * W - side / 2;
    const y = (d.y + d.h / 2) * H - side / 2;
    const k = N / side;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, N, N);
    sample.draw(ctx, -x * k, -y * k, W * k, H * k);
    const px = ctx.getImageData(0, 0, N, N).data;
    const n = N * N;
    const input = new Float32Array(3 * n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      input[i] = px[p] / 255;
      input[n + i] = px[p + 1] / 255;
      input[2 * n + i] = px[p + 2] / 255;
    }
    return (await run(input, [1, 3, N, N]))[0];
  };
}
