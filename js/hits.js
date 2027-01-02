// What happens on a hard beat, and words over the picture. Used for the finished PMV and for the editor, so both look the same.
const LONG = { zoom: 0.22, flash: 0.2, shake: 0.32 }; // seconds until it is over
const ZOOM = 0.07; // how much closer it jumps
const WHITE = 0.7; // how bright a flash begins
const SHAKE = 0.028; // how far it goes, of the picture's short side
const POP = 0.14; // how long words take to land
const STILL = 128; // how big the small pictures of the pieces are, for the editor

/** Paints a frame `t` seconds into its piece. `draw(ctx, x, y, w, h)` draws the frame, which is `width` x `height`. `small`: a little canvas to blur on. */
export function paintPiece(ctx, small, draw, { width, height }, hit, t) {
  const { width: W, height: H } = ctx.canvas;
  const k = Math.min(W / width, H / height);
  const [w, h] = [width * k, height * k];
  const left = hit ? Math.max(0, 1 - t / LONG[hit]) : 0;
  let z = 1;
  let [x, y] = [0, 0];
  if (hit === 'zoom') z = 1 + ZOOM * left ** 2;
  if (hit === 'shake' && left) {
    const far = Math.min(W, H) * SHAKE * left ** 1.5;
    x = far * Math.sin(t * 82);
    y = far * 0.7 * Math.cos(t * 69);
    z = 1 + (2.1 * far) / Math.min(w, h); // no edge comes into view
  }
  if (!(W - w < W * 0.02 && H - h < H * 0.02)) { // another shape: a soft copy of itself fills the edges
    const s = Math.max(small.canvas.width / w, small.canvas.height / h);
    draw(small, (small.canvas.width - w * s) / 2, (small.canvas.height - h * s) / 2, w * s, h * s);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small.canvas, 0, 0, W, H);
    ctx.fillStyle = '#0006';
    ctx.fillRect(0, 0, W, H);
  }
  draw(ctx, (W - w * z) / 2 + x, (H - h * z) / 2 + y, w * z, h * z);
  if (hit === 'flash' && left) {
    ctx.fillStyle = `rgba(255,255,255,${WHITE * left ** 2})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/** The line in two where it is most even. */
function halves(text) {
  const words = text.split(' ');
  let best = [text];
  let least = Infinity;
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const most = Math.max(...two.map((l) => l.length));
    if (most < least) { least = most; best = two; }
  }
  return best;
}
/** Writes what is said at `t` seconds into the PMV. `words`: from planWords. The letters come from badge.js. */
export function paintWords(ctx, words, t) {
  const one = words.find((w) => t >= w.from - 1e-6 && t < w.from + w.long - 1e-6);
  if (!one) return;
  const { width: W, height: H } = ctx.canvas;
  const short = Math.min(W, H);
  const font = (size) => `700 ${size}px Mark, Quicksand, sans-serif`;
  ctx.save();
  const sizeFor = (lines) => {
    ctx.font = font(100);
    return Math.min(short * 0.15, (W * 0.88 * 100) / Math.max(...lines.map((l) => ctx.measureText(l).width)));
  };
  let lines = [one.text];
  let size = sizeFor(lines);
  if (size < short * 0.085 && one.text.includes(' ')) { lines = halves(one.text); size = sizeFor(lines); } // too small to read in time
  const age = t - one.from;
  const pop = 1 + 0.3 * Math.max(0, 1 - age / POP) ** 2;
  ctx.translate(W / 2, H * 0.72);
  ctx.scale(pop, pop);
  ctx.font = font(size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.2;
  ctx.strokeStyle = 'rgba(20, 14, 26, .85)';
  ctx.fillStyle = '#fff';
  lines.forEach((l, i) => {
    const y = (i - (lines.length - 1) / 2) * size * 1.1;
    ctx.strokeText(l, 0, y);
    ctx.fillText(l, 0, y);
  });
  ctx.restore();
}

/** A small picture of a frame, for the editor. */
export function stillOf(draw, { width, height }) {
  const k = STILL / Math.max(width, height);
  const c = new OffscreenCanvas(Math.round(width * k), Math.round(height * k));
  const ctx = c.getContext('2d', { alpha: false });
  ctx.imageSmoothingQuality = 'high';
  draw(ctx, 0, 0, c.width, c.height);
  return c.transferToImageBitmap();
}
