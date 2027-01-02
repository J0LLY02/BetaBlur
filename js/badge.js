// The small mark put into every finished clip, so it is still there when somebody copies it:
// the BetaBlur logo, and the names of the person who made it if they filled those in.
const FILE = new URL('../icons/badge.png', import.meta.url).href;
const LETTERS = new URL('../lib/quicksand/quicksand-latin-wght-normal.woff2', import.meta.url).href;
const WIDE = 0.26; // the logo, of the picture's short side
const MOST = 0.46; // the most a long name may take of it
const EDGE = 0.025; // how far it stays from the sides
const SHAPE = 493 / 120;
const LINE = 0.66; // height of a line with a name, of the logo's

let loading = null;
/** The logo and the letters, ready to draw. Without them there are plain letters instead. */
export const getLetters = () => (loading ??= (async () => {
  const logo = await fetch(FILE).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.blob(); }).then(createImageBitmap).catch(() => null);
  const face = await new FontFace('Mark', `url(${LETTERS})`, { weight: '300 700' }).load().catch(() => null);
  if (face) (self.fonts ?? document.fonts).add(face); // a worker has its own
  if (!logo || !face) loading = null; // try again for the next clip
  return logo;
})());

/** A name as it is typed or pasted, without the @ or the address round it. */
export const nameOf = (text) => String(text).trim().replace(/^.*\//, '').replace(/[?#].*$/, '').replace(/^@+/, '').replace(/[^\w.-]/g, '').slice(0, 30);
/** The lines under the logo. */
export const linesOf = ({ redgifs, xname }) => [redgifs && `RedGIFs: ${redgifs}`, xname && `X: @${xname}`].filter(Boolean);
export const hasMark = (s) => !!s.logo || linesOf(s).length > 0;

/** Where a mark goes in a W x H picture: { x, y, w, h }. `logoX` and `logoY`: 0 is left or top, 1 is right or bottom. `size`: from makeMark, the logo alone without it. */
export function badgeBox(W, H, { logoX, logoY }, size = null) {
  const short = Math.min(W, H);
  const w = size ? size.w : Math.round(short * WIDE);
  const h = size ? size.h : Math.round(w / SHAPE);
  const edge = Math.round(short * EDGE);
  return { x: Math.round(edge + (W - w - 2 * edge) * logoX), y: Math.round(edge + (H - h - 2 * edge) * logoY), w, h };
}

/** Makes the mark for a W x H picture: { canvas, w, h }, `sharp` times as fine. Null if there is nothing to put on. */
export async function makeMark(W, H, settings, sharp = 1) {
  if (!hasMark(settings)) return null;
  const logo = await getLetters();
  const short = Math.min(W, H);
  const lines = linesOf(settings);
  const one = badgeBox(W, H, { logoX: 0, logoY: 0 }); // the logo's own size
  const step = one.h * LINE;
  const ctx = new OffscreenCanvas(1, 1).getContext('2d');
  const font = (size) => `700 ${size}px Mark, sans-serif`;
  ctx.font = font(step * 0.74);
  const widest = Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
  const gap = one.h * 0.12;
  const fit = Math.min(1, (short * MOST - 2 * gap) / Math.max(1, widest));
  const w = Math.round(Math.max(settings.logo ? one.w : 0, widest * fit + 2 * gap));
  const h = Math.round((settings.logo ? one.h : 0) + lines.length * step);
  const right = settings.logoX > 0.5; // its lines start at the side it is on
  ctx.canvas.width = w * sharp;
  ctx.canvas.height = h * sharp;
  ctx.scale(sharp, sharp);
  ctx.imageSmoothingQuality = 'high';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.textAlign = right ? 'right' : 'left';
  const write = (text, y, size) => {
    ctx.font = font(size);
    ctx.lineWidth = size * 0.18;
    ctx.strokeStyle = 'rgba(20, 14, 26, .7)';
    ctx.fillStyle = '#fff';
    const x = right ? w - gap : gap;
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  };
  if (settings.logo && logo) ctx.drawImage(logo, right ? w - one.w : 0, 0, one.w, one.h);
  else if (settings.logo) write('BetaBlur', one.h / 2, one.h * 0.7);
  lines.forEach((l, i) => write(l, (settings.logo ? one.h : 0) + (i + 0.5) * step, step * 0.74 * fit));
  return { canvas: ctx.canvas, w, h };
}

/** Puts a mark on a finished frame, over everything else. */
export function drawBadge(ctx, W, H, settings, mark) {
  if (!mark) return;
  const { x, y, w, h } = badgeBox(W, H, settings, mark);
  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.drawImage(mark.canvas, x, y, w, h);
  ctx.restore();
}
