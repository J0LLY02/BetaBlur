// The picture at the top of Cover style: a drawing in the style of the logo, covered by the same
// code as a clip, so it always shows what the settings really do.
import { EYES, LABELS, makeBrushes, makePlan, paintFrame } from './covers.js';

const [WIDE, TALL] = [520, 490]; // the drawing's own measure
const FRONT = -65; // both are drawn round x = 200, then moved: she stands on the left,
const BACK = 185; // and with her back to us on the right
const ROOM = '#f4bccb';
const INK = '#120f16';
const SKIN = '#f3f0f2';
const path = (d) => new Path2D(d);
const HAIR = path('M200 18C146 18 124 58 124 104C124 150 104 176 92 214C80 252 96 292 122 300C142 262 140 240 150 214L250 214C260 240 258 262 278 300C304 292 320 252 308 214C296 176 276 150 276 104C276 58 254 18 200 18Z');
const FRINGE = path('M200 26C160 26 146 62 148 112C156 84 172 66 206 60C232 66 246 84 252 112C254 62 240 26 200 26Z');
const FACE = path('M200 46C168 46 152 72 153 106C154 140 178 170 200 170C222 170 246 140 247 106C248 72 232 46 200 46Z');
const BODY = path('M182 158L182 186C176 198 150 202 130 210C110 218 102 236 98 262L84 352C82 380 84 410 88 440C90 452 108 452 112 440C112 400 116 360 122 334L136 272C142 290 148 306 148 324C146 344 130 364 125 396C122 424 128 458 134 490L195 490C197 470 198 450 200 430C202 450 203 470 205 490L266 490C272 458 278 424 275 396C270 364 254 344 252 324C252 306 258 290 264 272L278 334C284 360 288 400 288 440C292 452 310 452 312 440C316 410 318 380 316 352L302 262C298 236 290 218 270 210C250 202 224 198 218 186L218 158Z');
const TOP = path('M138 262C142 240 156 230 172 226C188 240 194 252 196 268C186 288 148 290 138 262ZM262 262C258 240 244 230 228 226C212 240 206 252 204 268C214 288 252 290 262 262Z');
const STRAPS = path('M172 228C176 214 180 202 184 190M228 228C224 214 220 202 216 190M196 268L204 268M138 262L133 268M262 262L267 268');
const BOTTOM = path('M130 378C158 384 178 400 190 426L210 426C222 400 242 384 270 378L271 372C244 378 222 380 200 380C178 380 156 378 129 372Z');
// From behind
const LONG_HAIR = path('M200 18C146 18 124 58 126 106C128 150 126 180 130 210C134 240 158 256 200 258C242 256 266 240 270 210C274 180 272 150 274 106C276 58 254 18 200 18Z');
const BAND = path('M134 266C160 274 240 274 266 266');
const THONG = path('M127 380C152 388 176 394 190 404C196 410 198 424 199 440L201 440C202 424 204 410 210 404C224 394 248 388 273 380L272 373C244 382 222 386 200 386C178 386 156 382 128 373Z');
const CHEEKS = path('M200 404L200 462M139 462C158 474 186 470 200 456M261 462C242 474 214 470 200 456');

/** Draws her, with `body` and `clothes` in those colours. Without `head`, that is one of `body`'s colour too. */
function draw(ctx, { body = SKIN, clothes = INK, head = true } = {}) {
  ctx.fillStyle = head ? INK : body;
  ctx.fill(HAIR);
  ctx.fillStyle = body;
  ctx.fill(BODY);
  if (body === SKIN) {
    ctx.save();
    ctx.clip(BODY);
    shade(ctx);
    ctx.restore();
  }
  ctx.fillStyle = clothes;
  ctx.strokeStyle = clothes;
  ctx.fill(TOP);
  ctx.lineWidth = 3;
  ctx.stroke(STRAPS);
  ctx.fill(BOTTOM);
  if (!head) return;
  ctx.fillStyle = SKIN;
  ctx.fill(FACE);
  ctx.save();
  ctx.clip(FACE);
  ctx.fillStyle = '#0000001c';
  ctx.beginPath(); ctx.ellipse(232, 120, 30, 60, 0.15, 0, 7); ctx.fill();
  ctx.restore();
  ctx.fillStyle = INK;
  ctx.fill(FRINGE);
  // brows, eyes, nose, lips
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.translate(200, 0);
    ctx.scale(s, 1);
    ctx.lineWidth = 3.4;
    ctx.stroke(path('M11 90C18 84 28 83 36 88'));
    ctx.fillStyle = '#fff';
    ctx.fill(path('M10 106C16 98 28 97 36 104C30 111 18 112 10 106Z'));
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.arc(23, 104.5, 5.4, 0, 7); ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.stroke(path('M9 107C16 97 28 96 38 102L41 98'));
    ctx.restore();
  }
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.45;
  ctx.stroke(path('M198 112C196 120 194 126 197 129C200 131 203 131 206 129'));
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#e0759a';
  ctx.fill(path('M182 146C188 140 195 140 200 142C205 140 212 140 218 146C212 155 206 158 200 158C194 158 188 155 182 146Z'));
}
/** And from behind. */
function drawBack(ctx, { body = SKIN, clothes = INK, head = true } = {}) {
  ctx.fillStyle = body;
  ctx.fill(BODY);
  if (body === SKIN) {
    ctx.save();
    ctx.clip(BODY);
    shade(ctx, true);
    ctx.restore();
  }
  ctx.fillStyle = clothes;
  ctx.fill(THONG);
  ctx.strokeStyle = clothes;
  ctx.lineWidth = 4;
  ctx.stroke(BAND);
  ctx.fillStyle = head ? INK : body;
  ctx.fill(LONG_HAIR);
  if (!head) return;
  ctx.strokeStyle = '#ffffff24'; // strands
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke(path('M168 54C150 96 152 150 148 212M198 42C195 110 194 170 190 236M232 56C250 100 248 156 252 214'));
}
/** Soft grey down her sides, which also gives pixels something to show. */
function shade(ctx, back = false) {
  ctx.fillStyle = '#00000022';
  for (const d of back ? ['M98 262L136 272L122 334L112 452L84 452Z', 'M252 300C240 330 246 400 244 490L266 490C282 420 272 364 252 324Z', 'M302 262L264 272L290 452L316 452Z'] : ['M182 160C186 176 200 184 218 176L218 190C206 196 192 194 182 186Z', 'M98 262L136 272L122 334L112 452L84 452Z', 'M252 300C240 330 246 400 244 490L266 490C282 420 272 364 252 324Z', 'M302 262L264 272L290 452L316 452Z', 'M146 284C164 296 186 292 196 276C194 300 160 306 146 284ZM254 284C236 296 214 292 204 276C206 300 240 306 254 284Z']) ctx.fill(path(d));
  ctx.strokeStyle = '#00000038';
  ctx.lineWidth = 2;
  ctx.stroke(back ? CHEEKS : path('M200 290L200 344M196 350C198 353 202 353 204 350'));
}

/** Where the parts are on her, in the drawing's measure: [x, y, width, height, moved by]. */
const PLACES = {
  face: ['FACE_FEMALE', 153, 50, 94, 122, FRONT],
  breasts: ['FEMALE_BREAST_EXPOSED', 134, 224, 132, 62, FRONT],
  belly: ['BELLY_EXPOSED', 152, 300, 96, 62, FRONT],
  genitals: ['FEMALE_GENITALIA_EXPOSED', 168, 384, 64, 48, FRONT],
  armpits: ['ARMPITS_EXPOSED', 120, 244, 24, 34, FRONT],
  bum: ['BUTTOCKS_EXPOSED', 134, 384, 132, 86, BACK],
  anus: ['ANUS_EXPOSED', 184, 424, 32, 30, BACK],
};
function seen(s) {
  const list = [];
  for (const [id, [label, x, y, w, h, by]] of Object.entries(PLACES)) {
    const at = { x: (x + by) / WIDE, y: y / TALL, w: w / WIDE, h: h / TALL, s: 0.9 };
    const open = s.reverse && s.show[id];
    if (s.parts[id] || open) list.push({ c: LABELS.indexOf(label), ...at });
    else if (s.parts[`${id}-c`]) list.push({ c: LABELS.indexOf(label.replace('EXPOSED', 'COVERED')), ...at });
  }
  const [long, tall, thin] = [86, 25, 15.5];
  if (s.parts.eyes || s.reverse && s.show.eyes) list.push({ c: EYES, s: 0.9, x: (200 + FRONT - long / 2) / WIDE, y: (104 - tall / 2) / TALL, w: long / WIDE, h: tall / TALL, long: long / WIDE, tall: tall / WIDE, thin: thin / WIDE, tilt: 0 });
  return list;
}

/** Glass: the room shows through her skin, bright round the rim. Gives a layer to lay over the picture. */
function glass(k, by, W, H, back) {
  const pane = new OffscreenCanvas(W, H).getContext('2d');
  pane.setTransform(k, 0, 0, k, by * k, 0);
  for (const shape of back ? [BODY] : [BODY, FACE]) {
    pane.save();
    pane.clip(shape);
    pane.fillStyle = '#ffffff40';
    pane.fillRect(0, 0, 400, TALL);
    for (const [width, alpha] of [[26, 0.12], [14, 0.2], [5, 0.55]]) {
      pane.strokeStyle = `rgba(255,255,255,${alpha})`;
      pane.lineWidth = width;
      pane.stroke(shape);
    }
    pane.restore();
  }
  pane.strokeStyle = '#ffffffb0';
  pane.lineCap = 'round';
  pane.lineWidth = 5;
  pane.stroke(path('M114 262C110 290 104 316 101 340M160 330C154 346 146 364 143 390'));
  if (!back) pane.stroke(path('M170 84C164 96 163 112 166 126'));
  return pane.canvas;
}

let brushes;
/** Paints the picture on `canvas` the way `s` (from settingsOf) would cover it. */
export function paintPreview(canvas, s) {
  const { width: W, height: H } = canvas;
  const k = W / WIDE;
  const ctx = canvas.getContext('2d');
  const plain = () => ctx.setTransform(1, 0, 0, 1, 0, 0);
  const move = (by) => ctx.setTransform(k, 0, 0, k, by * k, 0);
  plain();
  ctx.fillStyle = ROOM;
  ctx.fillRect(0, 0, W, H);
  const both = (look) => { move(BACK); drawBack(ctx, look); move(FRONT); draw(ctx, look); };
  if (s.style === 'solid') both({ body: s.colour, clothes: s.colour, head: s.head });
  else if (s.style === 'glass') {
    for (const by of [BACK, FRONT]) {
      const back = by === BACK;
      move(by);
      ctx.fillStyle = INK;
      if (!back) ctx.fill(HAIR);
      for (const shape of back ? [] : [BODY, FACE]) { // through her the room shows, not her hair
        move(by);
        ctx.save();
        ctx.clip(shape);
        plain();
        ctx.fillStyle = ROOM;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
      const pane = glass(k, by, W, H, back);
      plain();
      ctx.drawImage(pane, 0, 0);
      move(by);
      ctx.fillStyle = INK;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      for (const shape of back ? [THONG, LONG_HAIR] : [FRINGE, TOP, BOTTOM]) ctx.fill(shape);
      ctx.stroke(back ? BAND : STRAPS);
    }
  } else {
    both();
    plain();
    brushes ??= makeBrushes();
    paintFrame(ctx, W, H, makePlan([0, 0.1, 0.2].map((t) => ({ t, dets: seen(s) })), s), [], 0.1, s, brushes);
  }
  plain();
}

const big = new OffscreenCanvas(WIDE, TALL);
/** A small square of it: her head and shoulders in this style, whatever is ticked. */
export function paintThumb(canvas, s) {
  const parts = Object.fromEntries(Object.keys(s.parts).map((id) => [id, id === 'breasts' || id === 'eyes' && s.style === 'black']));
  paintPreview(big, { ...s, parts, bar: null, reverse: false, message: '', pixel: Math.max(6, s.pixel) });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(big, 200 + FRONT - 128, 22, 256, 256, 0, 0, canvas.width, canvas.height);
}
