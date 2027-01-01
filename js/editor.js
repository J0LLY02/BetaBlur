import { drawShape, isReverse, isWhole, makeBrushes, markAt, paintFrame, sceneAt } from './covers.js';
import { $, el } from './pages.js';

// Adding and removing covers by hand. Shows the original clip with the covers painted on live, by the same code
// that makes the finished clip, so what you see is what you get.
let edit = null; // { clip, marks, picked, stroke, waiting, timing, moving }
let tool = 'draw';
let mode = 'cover';
let brushes = null;
let app = null;
let drag = null; // { id, at, box }: a finger on the picture
const video = $('edit-video');
const overlay = $('overlay');
const preview = $('preview').getContext('2d');
const length = () => edit.clip.info.duration;
const BLUE = '#5bcefa';
const PINK = '#f5a9b8';
const HINTS = {
  draw: 'Pause where it should start, then draw round the part.',
  tap: 'Pause where it should start, then tap her.',
  box: 'Pause where it should start, then drag a box.',
};

/** `app.outline(message, transfer)` asks the engine for a shape, `app.follow(clip, mark, onStep)` for where it goes. `app.save(clip)` makes the clip again. */
export function openEditor(clip, using) {
  app = using;
  edit = { clip, marks: clip.draft || clip.manual.map((m) => ({ ...m })), picked: null, stroke: null, waiting: 0, source: URL.createObjectURL(clip.file) };
  brushes ??= makeBrushes();
  video.src = edit.source;
  $('stagebox').style.setProperty('--ratio', clip.info.width / clip.info.height);
  const k = Math.min(1, 960 / Math.max(clip.info.width, clip.info.height));
  preview.canvas.width = Math.round(clip.info.width * k);
  preview.canvas.height = Math.round(clip.info.height * k);
  $('editor').showModal();
  drawEditor();
}
const plain = (list) => JSON.stringify(list, (k, v) => (k === 'mask' || k === 'path' || k === 'points' ? undefined : v));
/** Covers that were not used yet are kept for next time. */
function closeEditor() {
  drag = null;
  edit.clip.draft = plain(edit.marks) === plain(edit.clip.manual) ? null : edit.marks;
  video.pause();
  video.removeAttribute('src');
  video.load();
  URL.revokeObjectURL(edit.source);
  $('editor').close();
  edit = null;
}
video.onerror = () => {
  if (!edit) return;
  const error = video.error?.message;
  closeEditor();
  app.report('Chrome could not open this clip for editing.', { stage: 'editor', error });
};

/** Until it is known where a shape goes, it is shown staying put. */
const shown = (m) => (m.mask && !m.path ? { ...m, path: [m.from, m.to].map((t) => ({ t, m: [1, 0, 0, 0] })) } : m);
/** Paints the frame that is showing, with covers. */
function paintPreview() {
  if (!edit || video.readyState < 2) return;
  const { width: W, height: H } = preview.canvas;
  const t = video.currentTime;
  preview.drawImage(video, 0, 0, W, H);
  paintFrame(preview, W, H, edit.clip.plan, edit.marks.map(shown), t, edit.clip.used, brushes);
  const live = edit.picked && !edit.picked.below && !edit.timing && markAt(shown(edit.picked), t);
  if (live) { // tint the one being changed
    const { layer } = brushes;
    if (layer.canvas.width !== W || layer.canvas.height !== H) { layer.canvas.width = W; layer.canvas.height = H; }
    layer.globalCompositeOperation = 'source-over';
    layer.clearRect(0, 0, W, H);
    drawShape(layer, W, H, live);
    layer.globalCompositeOperation = 'source-in';
    layer.fillStyle = edit.picked.mode === 'uncover' ? BLUE : PINK;
    layer.fillRect(0, 0, W, H);
    preview.globalAlpha = 0.35;
    preview.drawImage(layer.canvas, 0, 0);
    preview.globalAlpha = 1;
  }
  if (edit.stroke?.length) {
    preview.lineWidth = W / 90;
    preview.lineCap = preview.lineJoin = 'round';
    preview.strokeStyle = mode === 'uncover' ? BLUE : PINK;
    preview.beginPath();
    edit.stroke.forEach(([x, y], i) => preview[i ? 'lineTo' : 'moveTo'](x * W, y * H));
    preview.stroke();
  }
}
function drawEditor() {
  if (!edit) return;
  const t = video.currentTime;
  paintPreview();
  const { picked, timing, moving } = edit;
  const word = (m) => (m.mode === 'uncover' ? 'uncovering' : 'covering');
  $('edit-hint').textContent = timing ? `Tap the button when it should stop ${word(timing)}.`
    : edit.waiting ? 'Finding the edges…'
      : moving ? `Following the movement… ${Math.floor(moving.p * 100)}%` : edit.note || (picked ? '' : HINTS[tool]);
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode);
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', b.dataset.tool === tool);
  $('edit-scene').hidden = mode !== 'uncover' || isWhole(edit.clip.used.style) || isReverse(edit.clip.used);
  $('edit-play').textContent = video.paused ? 'Play' : 'Pause';
  if (document.activeElement !== $('edit-seek') || !video.paused) $('edit-seek').value = (t / length()) * 1000;
  $('edit-time').textContent = `${t.toFixed(1)}s`;
  $('edit-marks').replaceChildren(...edit.marks.map((m, i) => {
    const b = el('button', { className: 'chip', textContent: `${m.below ? 'Boobs only' : m.mode === 'uncover' ? 'Uncover' : 'Cover'} ${i + 1}` });
    b.setAttribute('aria-pressed', m === edit.picked);
    b.onclick = () => {
      edit.picked = m === edit.picked ? null : m;
      if (edit.picked && !markAt(m, video.currentTime)) video.currentTime = m.at ?? m.from;
      drawEditor();
    };
    return b;
  }));
  $('edit-box').hidden = !picked || !!timing;
  $('edit-tools').hidden = $('edit-marks').hidden = !!picked;
  $('edit-stop').hidden = !timing;
  $('edit-stop').textContent = timing ? `Stop ${word(timing)} here` : '';
  $('edit-seek').disabled = !!timing;
  $('edit-play').hidden = !!timing;
  $('edit-strip').hidden = !picked;
  if (edit.picked) {
    const { from, path } = picked;
    const to = timing ? Math.max(from, t) : picked.to;
    const whole = from <= 0 && to >= length();
    // It can lose sight of what it follows, or come to a cut.
    const lost = path?.length && path.at(-1).t < Math.min(to, length()) - 0.6 ? ` It loses sight of it at ${path.at(-1).t.toFixed(1)}s, so draw it again there.` : '';
    $('edit-range').textContent = (picked.below ? 'Only boobs are covered. ' : '') + (whole ? 'How long should it stay?' : `Stays from ${from.toFixed(1)}s to ${to.toFixed(1)}s.`) + lost;
    $('edit-all').setAttribute('aria-pressed', whole);
    $('edit-part').setAttribute('aria-pressed', !whole);
    $('edit-part').disabled = moving?.mark === picked;
    $('edit-strip').style.setProperty('--from', from / length());
    $('edit-strip').style.setProperty('--to', Math.min(1, to / length()));
  }
  const same = plain(edit.marks) === plain(edit.clip.manual);
  $('edit-save').disabled = !!edit.waiting || !!moving || same;
  $('edit-save').hidden = same || !!timing;
}
for (const ev of ['timeupdate', 'seeked', 'play', 'pause', 'loadeddata']) video.addEventListener(ev, drawEditor);
video.addEventListener('play', () => {
  const each = () => { if (edit && !video.paused) { paintPreview(); video.requestVideoFrameCallback(each); } };
  video.requestVideoFrameCallback?.(each);
});
$('edit-play').onclick = () => (video.paused ? video.play().catch(() => {}) : video.pause());
$('edit-seek').oninput = () => { video.pause(); video.currentTime = ($('edit-seek').value / 1000) * length(); drawEditor(); };
$('edit-cancel').onclick = closeEditor;
$('editor').addEventListener('cancel', (e) => { e.preventDefault(); closeEditor(); });
for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => { mode = b.dataset.mode; edit.picked = null; edit.note = ''; drawEditor(); };
for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => { tool = b.dataset.tool; edit.picked = null; edit.note = ''; drawEditor(); };
// Only part of it: the clip plays from here with the cover on, until the big button is tapped.
$('edit-part').onclick = () => {
  const mark = edit.picked;
  const from = video.currentTime < length() - 0.3 ? video.currentTime : 0;
  if (from !== video.currentTime) video.currentTime = from;
  delete mark.scene;
  Object.assign(mark, { from, to: length() });
  edit.timing = mark;
  drawEditor();
  video.play().catch(() => stopTiming());
};
function stopTiming() {
  const mark = edit?.timing;
  if (!mark) return;
  edit.timing = null;
  video.pause();
  // If in doubt, cover a little more or uncover a little less.
  const extra = mark.mode === 'uncover' ? -0.1 : 0.1;
  mark.to = video.ended ? length() : Math.min(length(), Math.max(mark.from + 0.1, video.currentTime + extra));
  video.currentTime = mark.from; // back to its start, so playing shows it and choosing again starts there
  drawEditor();
}
$('edit-stop').onclick = stopTiming;
video.addEventListener('ended', stopTiming);
$('edit-all').onclick = () => { delete edit.picked.scene; Object.assign(edit.picked, { from: 0, to: length() }); drawEditor(); };
/** For anyone the rules get wrong: nothing below the waist is covered until the picture cuts to something else. */
$('edit-scene').onclick = () => {
  if (edit.waiting || edit.moving || video.readyState < 2) return;
  video.pause();
  const { width: W, height: H } = preview.canvas;
  preview.drawImage(video, 0, 0, W, H);
  const { scene, from, to } = sceneAt(preview, W, H, edit.clip.plan, video.currentTime, brushes.small);
  edit.picked = { mode: 'uncover', below: true, scene, at: video.currentTime, from, to: Math.min(to, length()), x: 0, y: 0, w: 1, h: 1 };
  edit.marks.push(edit.picked);
  drawEditor();
};
$('edit-remove').onclick = () => { edit.marks.splice(edit.marks.indexOf(edit.picked), 1); edit.picked = null; drawEditor(); };
$('edit-done').onclick = () => { edit.picked = null; drawEditor(); };
$('edit-save').onclick = () => {
  const { clip, marks } = edit;
  clip.manual = marks;
  closeEditor();
  app.save(clip);
};

async function askOutline(points) {
  const here = edit;
  const add = { mode, at: video.currentTime, from: 0, to: length() };
  const tap = tool === 'tap';
  here.waiting++;
  here.note = '';
  drawEditor();
  let answer = {};
  try {
    const { width, height } = here.clip.info;
    const k = Math.min(1, 1280 / Math.max(width, height));
    const picture = await createImageBitmap(video, { resizeWidth: Math.round(width * k), resizeHeight: Math.round(height * k), resizeQuality: 'high' });
    answer = await app.outline({ picture, points, tap, grow: add.mode === 'cover' }, [picture]);
  } catch (e) {
    answer = { error: { message: `${e.name}: ${e.message}` } };
  }
  if (edit !== here) return;
  here.waiting--;
  if (answer.mask) {
    here.picked = { ...add, mask: answer.mask };
    here.marks.push(here.picked);
    followPicked(here, here.picked);
  } else {
    here.note = answer.error ? `That did not work: ${answer.error.message}` : 'Nothing found there. Try drawing round it instead.';
  }
  drawEditor();
}

/** Finds out where it goes now, so what is shown is what the finished clip will have. */
async function followPicked(here, mark) {
  const moving = { mark, p: 0 };
  here.moving = moving;
  const { path } = await app.follow(here.clip, mark, (p) => { moving.p = p; if (edit === here) drawEditor(); });
  if (path?.length) mark.path = path; // if not, it is tried again when the clip is made
  if (here.moving === moving) here.moving = null;
  if (edit === here) drawEditor();
}

const spot = (e) => {
  const r = overlay.getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
};
overlay.onpointerdown = (e) => {
  if (drag || edit.waiting || edit.timing || edit.picked || edit.moving) return;
  video.pause();
  const at = spot(e);
  drag = { id: e.pointerId, at, box: null };
  if (tool === 'draw') edit.stroke = [[at.x, at.y]];
  overlay.setPointerCapture(e.pointerId);
};
overlay.onpointermove = (e) => {
  if (!edit || drag?.id !== e.pointerId || tool === 'tap') return;
  const p = spot(e);
  if (tool === 'draw') {
    const last = edit.stroke.at(-1);
    if (Math.hypot(p.x - last[0], p.y - last[1]) > 0.004) edit.stroke.push([p.x, p.y]);
    paintPreview();
    return;
  }
  const w = Math.abs(p.x - drag.at.x);
  const h = Math.abs(p.y - drag.at.y);
  if (!drag.box) {
    if (w < 0.02 && h < 0.02) return;
    drag.box = { mode, from: 0, to: length() };
    edit.marks.push(drag.box);
    edit.picked = drag.box;
  }
  Object.assign(drag.box, { x: Math.min(p.x, drag.at.x), y: Math.min(p.y, drag.at.y), w: Math.max(0.01, w), h: Math.max(0.01, h) });
  drawEditor();
};
overlay.onpointerup = overlay.onpointercancel = (e) => {
  if (drag?.id !== e.pointerId) return;
  const { at } = drag;
  const { stroke } = edit;
  drag = null;
  edit.stroke = null;
  if (e.type === 'pointerup') {
    if (tool === 'draw') { askOutline(stroke); return; }
    if (tool === 'tap') { askOutline([[at.x, at.y]]); return; }
  }
  drawEditor();
};
