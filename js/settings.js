// What to cover and how. Kept in this browser.
import { DEFAULTS, PARTS, hasBar, inUse, isReverse, isWhole } from './covers.js';
import { $, el, linkTo, onPage, say } from './pages.js';
import { withStyle } from './presets.js';

const KEY = 'clip-cover-settings';
// Buttons, not sliders: a slider moves when a thumb brushes it while scrolling.
const DIALS = { pixel: { min: 3, max: 15, by: 1 }, cover: { min: 50, max: 250, by: 10 }, barCover: { min: 50, max: 250, by: 10 }, sensitivity: { min: 0, max: 100, by: 10 } };
export const STYLES = {
  pixelate: { name: 'Pixelate', does: 'Big blocks over each part' },
  blur: { name: 'Blur', does: 'A soft smudge over each part' },
  black: { name: 'Block bar', button: 'Block', does: 'A black bar with your words' },
  glass: { name: 'Glass', does: 'Turns skin and face to glass, keeps hair and clothes. Picks its own best settings. Takes longest' },
  solid: { name: 'Solid', button: 'Fill', does: 'The whole body in one colour' },
};
const LISTS = ['parts', 'show', 'bar'];
/** A full set of settings from saved ones, leaving out anything that makes no sense. */
export function tidy(old) {
  const s = structuredClone(DEFAULTS);
  for (const k of Object.keys(DEFAULTS)) if (typeof old?.[k] === typeof DEFAULTS[k] && !LISTS.includes(k)) s[k] = old[k];
  if (typeof old?.barCover !== 'number') s.barCover = s.cover; // one size did both until 1.4.4
  if (s.style === 'ghost') s.style = 'glass'; // its name until 1.25
  if (!STYLES[s.style]) s.style = DEFAULTS.style;
  if (!/^#[\da-f]{6}$/i.test(s.colour)) s.colour = DEFAULTS.colour;
  for (const [k, { min, max }] of Object.entries(DIALS)) s[k] = Math.max(min, Math.min(max, s[k]));
  for (const k of LISTS) for (const id of Object.keys(DEFAULTS[k])) s[k][id] = !!(old?.[k]?.[id] ?? DEFAULTS[k][id]);
  return s;
}
export const settings = tidy(null);
try { Object.assign(settings, tidy(JSON.parse(localStorage.getItem(KEY)))); } catch { /* first visit, or storage is off */ }

let changed = () => {};
/** `fn` runs after every change. */
export const onSettings = (fn) => { changed = fn; };

// The same pages set up one clip when opened with its number, as in #parts/c3.
let clip = null;
let clipCalled = () => null;
/** What was picked for a clip, and what is used for it. They differ for Glass, which brings its own settings. */
export const pickedFor = (c) => c.own || settings;
export const settingsOf = (c) => inUse(pickedFor(c));
const now = () => (clip ? pickedFor(clip) : settings);
/** What is about to change. A clip gets its own copy the first time. */
const mine = () => (clip ? clip.own ??= structuredClone(settings) : settings);
/** The settings now, for the clip these pages are about if there is one. */
export const settingsNow = now;
/** Takes on a whole set of settings at once. Gives a way to undo it. */
export function useSettings(next) {
  const about = clip;
  const before = about ? about.own : structuredClone(settings);
  const put = (s) => {
    if (about) { about.own = s; showSettings(); changed(about); } else { Object.assign(settings, structuredClone(s), { background: settings.background }); save(); }
  };
  put(tidy(next));
  return () => put(before);
}
const plain = (s) => { const { reverse, show, background, bar, barCover, ...rest } = tidy(inUse(s)); return JSON.stringify([rest, isReverse(s) && show, s.style === 'black' && !isReverse(s) && barCover, s.style === 'black' && PARTS.map((p) => s.parts[p.id] && hasBar(s, p.id))]); };
export const sameSettings = (a, b) => plain(a) === plain(b);
/** What makes these different from the usual ones, in a few words. */
export function inShort(s) {
  const name = (p) => p.name.toLowerCase();
  if (isReverse(s)) return `${STYLES[s.style].name}, all but ${PARTS.filter((p) => s.show[p.id]).map(name).join(', ') || 'nothing'}`;
  const parts = PARTS.filter((p) => s.parts[p.id] && !(s.men && MEN.includes(p.id))).map((p) => (p.clothed ? `clothed ${name(p)}` : name(p)));
  const what = isWhole(s.style) ? '' : parts.length > 3 ? `, ${parts.length} parts` : `, ${parts.join(', ') || 'nothing ticked'}`;
  return `${STYLES[s.style].name}${s.style === 'black' && !allBars(s) ? ' and Pixelate' : ''}${what}`;
}
const MEN = ['malegenitals', 'malechest'];
/** The parts that get covered, dressed or bare, by the name they share. */
const covered = (s) => Object.keys(DEFAULTS.bar).filter((id) => (s.parts[id] || s.parts[`${id}-c`]) && !(s.men && MEN.includes(id)));
const allBars = (s) => covered(s).every((id) => hasBar(s, id));
const barName = (id) => PARTS.find((p) => p.id === id).name.replace(' only', '');
const BY_GLASS = 'Set by Glass';

// What these settings do, shown on a drawing. It is only fetched and painted where it can be seen.
const picture = el('canvas', { id: 'picture', width: 832, height: 784 });
picture.setAttribute('role', 'img');
picture.setAttribute('aria-label', 'How it will look');
const painted = new Map(); // small picture -> what it shows
let due = false;
function paint() {
  if (due) return;
  due = true;
  requestAnimationFrame(async () => {
    const { paintPreview, paintThumb } = await import('./preview.js');
    due = false;
    const s = settingsNow();
    if (picture.isConnected) paintPreview(picture, inUse(s));
    const thumb = (canvas, look) => {
      const key = [look.style, look.colour, look.head, look.pixel].join();
      if (!canvas.checkVisibility() || painted.get(canvas) === key) return;
      paintThumb(canvas, look);
      painted.set(canvas, key);
    };
    for (const c of document.querySelectorAll('#style canvas')) thumb(c, c.dataset.look === s.style ? s : withStyle(s, c.dataset.look));
    thumb($('style-swatch'), s);
    thumb($('bar-swatch'), settings);
  });
}
export const paintSwatches = paint;

/** `find(id)` gives the clip with that number. */
export function onClipSettings(find) {
  clipCalled = find;
  const open = (title, page) => (id) => {
    clip = id ? clipCalled(id) : null;
    if (id && !clip) return false;
    if (page) document.querySelector(`[data-page=${page}] .stage`).append(picture);
    for (const a of document.querySelectorAll('[data-same]')) a.href = linkTo(a.dataset.same, id);
    showSettings();
    return clip && title ? title : undefined;
  };
  const leave = () => {
    clip = null;
    picture.remove();
    for (const a of document.querySelectorAll('[data-same]')) a.href = linkTo(a.dataset.same);
    showSettings();
  };
  onPage('style', open('Style for this clip', 'style'), leave);
  onPage('parts', open('Cover in this clip', 'parts'), leave);
  onPage('bars', open('Bar, this clip', 'bars'), leave);
  onPage('clothed', open('Clothed, this clip', 'clothed'), leave);
  onPage('tuning', open('Size, this clip', 'tuning'), leave);
  onPage('reverse', open('Reverse, this clip', 'reverse'), leave);
  const own = open('Settings for this clip');
  onPage('own', (id) => {
    const title = own(id);
    if (!clip) return false;
    $('own-rows').prepend($('main-rows'));
    return title;
  }, () => { document.querySelector('section[data-page=settings]').prepend($('main-rows')); leave(); });
  return { open: open(), leave };
}

let shown = false; // the first time, no page is open yet
export function showSettings() {
  const usual = settings;
  const s = inUse(now());
  const { style } = s;
  const locked = style === 'glass';
  for (const a of document.querySelectorAll('[data-lock]')) a.toggleAttribute('aria-disabled', locked);
  for (const p of PARTS) {
    $(`part-${p.id}`).checked = s.parts[p.id];
    $(`part-${p.id}`).disabled = locked || s.men && MEN.includes(p.id);
  }
  for (const id of Object.keys(s.show)) $(`show-${id}`).checked = s.show[id];
  $('reverse').checked = isReverse(s);
  $('reverse').disabled = locked;
  $('shows').hidden = !isReverse(s);
  $('reverse-now').textContent = locked ? BY_GLASS : isReverse(s) ? 'On' : 'Off';
  $('tuning-now').textContent = locked ? BY_GLASS : '';
  document.querySelector(`#style input[value="${style}"]`).checked = true;
  for (const i of document.querySelectorAll('#style input')) i.disabled = !!clip?.full && isWhole(i.value);
  $('own-usual').hidden = !clip?.own;
  for (const b of document.querySelectorAll('[data-dial]')) {
    const { min, max } = DIALS[b.dataset.dial];
    const v = s[b.dataset.dial];
    b.disabled = locked && b.dataset.dial !== 'pixel' || (b.dataset.by < 0 ? v <= min : v >= max);
  }
  $('pixel-row').hidden = style !== 'pixelate' && style !== 'blur' && (style !== 'black' || allBars(s));
  const mixed = style === 'black' && !isReverse(s); // bars have a size of their own
  $('bar-cover-row').hidden = !mixed;
  $('cover-row').hidden = mixed && allBars(s);
  $('cover-name').textContent = mixed ? 'Pixelate cover size' : 'Cover size';
  $('pixel-name').textContent = style === 'blur' ? 'Blur strength' : 'Pixel size';
  $('words').hidden = style !== 'black';
  $('bars-row').hidden = style !== 'black';
  const barred = covered(s).filter((id) => hasBar(s, id));
  $('bars-now').textContent = allBars(s) ? 'Everything' : barred.length > 2 ? `${barred.length} parts` : barred.map(barName).join(', ') || 'Nothing';
  for (const id of Object.keys(s.bar)) {
    $(`bar-${id}`).checked = barred.includes(id);
    $(`bar-${id}`).parentElement.hidden = s.men && MEN.includes(id);
  }
  $('head-row').hidden = style !== 'solid';
  $('colour-row').hidden = style !== 'solid';
  $('head').checked = s.head;
  $('colour').value = s.colour;
  const listed = [...$('message').options].some((o) => o.value === s.message && o.value !== 'own');
  const own = !listed || document.activeElement === $('own');
  $('message').value = own ? 'own' : s.message;
  $('own').hidden = !own;
  if (own && $('own').value !== s.message) $('own').value = s.message;
  $('background').checked = usual.background;
  $('men').checked = s.men;
  $('men').disabled = locked;
  $('pixel-out').textContent = `${s.pixel}%`;
  $('cover-out').textContent = `${s.cover}%`;
  $('bar-cover-out').textContent = `${s.barCover}%`;
  $('sensitivity-out').textContent = `${s.sensitivity}`;
  const count = (clothed) => PARTS.filter((p) => !!p.clothed === clothed && s.parts[p.id] && !(s.men && MEN.includes(p.id))).length;
  const parts = (n) => (n ? `${n} ${n === 1 ? 'part' : 'parts'}` : 'Off');
  $('style-now').textContent = STYLES[style].name;
  $('clothed-now').textContent = parts(count(true));
  $('parts-now').textContent = locked ? BY_GLASS : parts(count(false) + count(true));
  $('style-does').textContent = STYLES[style].does;
  if (shown) paint();
}
function save() {
  if (clip) { showSettings(); changed(clip); return; }
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* still works for this visit */ }
  showSettings();
  changed();
}

for (const p of PARTS) {
  const box = el('input', { type: 'checkbox', id: `part-${p.id}` });
  box.onchange = () => { mine().parts[p.id] = box.checked; save(); };
  $(p.clothed ? 'parts-clothed' : 'parts').append(el('label', { className: 'row' }, el('span', { textContent: p.name }), box));
}
$('parts').addEventListener('click', (e) => {
  if (e.target.closest('label')?.querySelector('input:disabled')) say('Turn off Never cover men first, at the top.');
});
for (const id of Object.keys(DEFAULTS.show)) {
  const box = el('input', { type: 'checkbox', id: `show-${id}` });
  box.onchange = () => { mine().show[id] = box.checked; save(); };
  $('show-list').append(el('label', { className: 'row' }, el('span', { textContent: PARTS.find((p) => p.id === id).name }), box));
}
for (const id of Object.keys(DEFAULTS.bar)) {
  const box = el('input', { type: 'checkbox', id: `bar-${id}` });
  box.onchange = () => {
    const before = structuredClone(now());
    const s = structuredClone(before);
    const fresh = box.checked && !covered(s).includes(id);
    if (fresh) s.parts[id] = true;
    // What is not covered yet is pixelated if it is ticked later, unless everything has the bar.
    for (const k of Object.keys(s.bar)) s.bar[k] = k === id ? box.checked : covered(before).includes(k) && hasBar(before, k);
    if (allBars(s)) s.bar = structuredClone(DEFAULTS.bar);
    const undo = useSettings(s);
    say(fresh ? `${barName(id)}: now covered too, with the bar.` : '', fresh && undo);
  };
  $('bar-list').append(el('label', { className: 'row' }, el('span', { textContent: barName(id) }), box));
}
$('reverse').onchange = () => {
  const s = mine();
  s.reverse = $('reverse').checked;
  if (s.reverse && isWhole(s.style)) {
    say(`${STYLES[s.style].name} cannot do Reverse, so the style is Pixelate now.`);
    Object.assign(s, withStyle(s, 'pixelate'));
  }
  save();
};
for (const [value, { name }] of Object.entries(STYLES)) {
  const swatch = el('canvas', { className: 'swatch', width: 132, height: 132 });
  swatch.dataset.look = value;
  $('style').append(el('label', {}, el('input', { type: 'radio', name: 'style', value }), swatch, name));
}
$('style').onchange = (e) => {
  const style = e.target.value;
  const { name } = STYLES[style];
  const noReverse = now().reverse && style === 'solid';
  const undo = useSettings(withStyle(now(), style));
  say(style === 'glass' ? 'Glass is on, with its best settings. They stay locked.'
    : `${name} is on, with its best settings. ${noReverse ? 'It cannot do Reverse, so that is off now.' : 'Change them if you like.'}`, undo);
};
for (const a of document.querySelectorAll('[data-lock]')) {
  a.addEventListener('click', (e) => {
    if (!a.hasAttribute('aria-disabled')) return;
    e.preventDefault();
    say('Glass sets this for you, so it looks its best. To change it, pick another cover style.');
  });
}
for (const b of document.querySelectorAll('[data-dial]')) {
  b.onclick = () => {
    const { min, max, by } = DIALS[b.dataset.dial];
    const v = now()[b.dataset.dial] / by;
    // From an in-between value, go to the next whole step.
    const to = b.dataset.by < 0 ? Math.ceil(v) - 1 : Math.floor(v) + 1;
    mine()[b.dataset.dial] = Math.max(min, Math.min(max, to * by));
    save();
  };
}
/** Puts the groups of lines in another order, with a different one on top than last time. */
function mixLines() {
  const list = $('message');
  const { value } = list;
  const groups = [...list.querySelectorAll('optgroup')];
  const last = groups[0];
  for (let i = groups.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [groups[i], groups[j]] = [groups[j], groups[i]];
  }
  if (groups[0] === last) groups.push(groups.shift());
  list.append(...groups);
  list.value = value; // moving the chosen line lets go of it
}
// Just before the list opens, by touch, mouse or keyboard.
$('message').addEventListener('pointerdown', mixLines);
$('message').addEventListener('keydown', (e) => { if ([' ', 'Enter'].includes(e.key) || (e.altKey && e.key.startsWith('Arrow'))) mixLines(); });
$('message').onchange = () => {
  if ($('message').value === 'own') { $('own').hidden = false; $('own').value = ''; $('own').focus(); return; }
  mine().message = $('message').value;
  save();
};
$('own').oninput = () => { mine().message = $('own').value; save(); };
$('colour').oninput = () => { mine().colour = $('colour').value; save(); };
for (const id of ['head', 'men']) $(id).onchange = () => { mine()[id] = $(id).checked; save(); };
$('background').onchange = () => { settings.background = $('background').checked; save(); };
$('own-usual').onclick = () => {
  const about = clip;
  const before = about.own;
  const put = (own) => { about.own = own; showSettings(); changed(about); };
  put(null);
  say('This clip uses your usual settings again.', () => put(before));
};
$('reset').onclick = () => {
  const before = structuredClone(settings);
  Object.assign(settings, structuredClone(DEFAULTS));
  save();
  say('Settings are back to how they started.', () => { Object.assign(settings, before); save(); });
};
showSettings();
shown = true;
onPage('settings', paint);
/** For changes made elsewhere. */
export const settingsChanged = () => { showSettings(); changed(); };
