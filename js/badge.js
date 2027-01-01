// The small BetaBlur logo put into every finished clip, so it is still there when somebody copies it.
const FILE = new URL('../icons/badge.png', import.meta.url).href;
const WIDE = 0.26; // of the picture's short side
const EDGE = 0.025; // how far it stays from the sides
const SHAPE = 493 / 120;

let loading = null;
/** The logo, ready to draw. Null if it cannot be had: then there are plain letters instead. */
export const loadBadge = () => (loading ??= fetch(FILE).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.blob(); }).then(createImageBitmap)
  .catch(() => { loading = null; return null; }));

/** Where it goes in a W x H picture: { x, y, w, h }. `logoX` and `logoY`: 0 is left or top, 1 is right or bottom. */
export function badgeBox(W, H, { logoX, logoY }) {
  const short = Math.min(W, H);
  const w = Math.round(short * WIDE);
  const h = Math.round(w / SHAPE);
  const edge = Math.round(short * EDGE);
  return { x: Math.round(edge + (W - w - 2 * edge) * logoX), y: Math.round(edge + (H - h - 2 * edge) * logoY), w, h };
}

/** Puts it on a finished frame, over everything else. */
export function drawBadge(ctx, W, H, settings, badge) {
  if (!settings.logo) return;
  const { x, y, w, h } = badgeBox(W, H, settings);
  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (badge) ctx.drawImage(badge, x, y, w, h);
  else {
    ctx.font = `700 ${h * 0.8}px sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = h * 0.08;
    ctx.strokeStyle = '#000';
    ctx.strokeText('BetaBlur', x, y + h / 2, w);
    ctx.fillStyle = '#fff';
    ctx.fillText('BetaBlur', x, y + h / 2, w);
  }
  ctx.restore();
}
