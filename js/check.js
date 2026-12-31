// The quick check: plays each moment that may need a cover, and asks.
import { PARTS, boxesAt, makeBrushes, paintFrame } from './covers.js';
import { $ } from './pages.js';

const PINK = '#f5a9b8';
const video = $('check-video');
const view = $('check-view').getContext('2d');
let brushes = null;

/**
 * Goes through clip.result.doubts, taking each one off as it is answered. A yes goes in clip.checked, a no in
 * clip.fine. `done()` runs after the last one, `draw()` when they would rather draw it. Gives a way to close it.
 */
export function openCheck(clip, { report, done, draw }) {
  brushes ??= makeBrushes();
  const { doubts } = clip.result;
  const all = doubts.length;
  const { width, height, duration } = clip.info;
  const k = Math.min(1, 960 / Math.max(width, height));
  const W = view.canvas.width = Math.round(width * k);
  const H = view.canvas.height = Math.round(height * k);
  $('check-box').style.setProperty('--ratio', width / height);
  const source = URL.createObjectURL(clip.file);
  let open = true;
  let start = 0;
  let end = 0;

  const paint = () => {
    const now = doubts[0];
    if (!open || !now || video.readyState < 2) return;
    const t = video.currentTime;
    view.drawImage(video, 0, 0, W, H);
    paintFrame(view, W, H, clip.plan, [...clip.manual, ...clip.checked], t, clip.used, brushes);
    if (t < now.from || t > now.to) return;
    const [b] = boxesAt([now], Math.max(now.points[0].t, Math.min(t, now.points.at(-1).t)), { cover: 130 });
    view.strokeStyle = PINK;
    view.lineWidth = Math.max(3, W / 110);
    view.beginPath();
    view.roundRect(b.x * W, b.y * H, b.w * W, b.h * H, W / 40);
    view.stroke();
  };
  const each = () => {
    if (!open) return;
    if (video.currentTime >= end) video.currentTime = start;
    paint();
    video.requestVideoFrameCallback(each);
  };
  const show = () => {
    const now = doubts[0];
    if (!now) { done(); return; }
    const name = PARTS.find((p) => p.id === now.part).name;
    const n = all > 1 ? `${all - doubts.length + 1} of ${all}. ` : '';
    $('check-says').textContent = now.kind === 'lost'
      ? `${n}The cover stops here (${name.toLowerCase()}). Keep it on?` : `${n}${name}: should this be covered?`;
    $('check-yes').textContent = now.kind === 'lost' ? 'Keep it on' : 'Cover it';
    start = Math.max(0, now.from - 0.4);
    end = Math.min(duration - 0.05, Math.max(start + 1, now.to + 0.4));
    video.currentTime = start;
    video.play().catch(() => {}); // the picture still shows
  };
  const answer = (yes) => {
    const now = doubts.shift();
    if (!now) return;
    if (yes) clip.checked.push({ mode: 'cover', from: now.from, to: now.to, points: now.points });
    else clip.fine.push(now);
    show();
  };
  $('check-yes').onclick = () => answer(true);
  $('check-no').onclick = () => answer(false);
  $('check-draw').onclick = draw;
  video.onseeked = paint;
  video.onended = () => { video.currentTime = start; video.play().catch(() => {}); };
  video.onerror = () => { report('Chrome could not play this clip for checking.', { stage: 'quick check', error: video.error?.message }); done(); };
  video.src = source;
  video.requestVideoFrameCallback(each);
  show();
  return () => {
    if (!open) return;
    open = false;
    video.onerror = video.onseeked = video.onended = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(source);
  };
}
