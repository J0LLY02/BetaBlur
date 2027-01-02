import { background } from './background.js';
import './button.js';
import { openCheck } from './check.js';
import { isReverse, isWhole, needsEyes } from './covers.js';
import { isPhone } from './device.js';
import { sameDoubt } from './doubts.js';
import { openEditor } from './editor.js';
import { addFavourites, isFavourite, posterOf } from './favourites.js';
import { createLeft, inWords } from './left.js';
import { addLinks, isClip, isOn, isRedgifs, linksIn, setLinks, waiting } from './links.js';
import { setUpLooks } from './looks.js';
import { $, el, go, goHome, here, linkTo, onPage, refreshPage, say, showPage } from './pages.js';
import { dropMix, keepMix, setUpMix } from './mix.js';
import { setUpPmv } from './pmv.js';
import { fileOf, picksOf, setUpShots } from './shotpage.js';
import { forgetPost, postLink, setUpPosts } from './posting.js';
import { allTimings, clearTimings, keepTiming, readTimings, timingOf } from './timings.js';
import { STYLES, inShort, onClipSettings, onSettings, paintSwatches, pickedFor, sameSettings, settings, settingsChanged, settingsOf, tidy } from './settings.js';

export const VERSION = '1.5.0';

// ---------- messages and errors ----------
function copyButton(label, text, pre, look = 'quiet') {
  const copy = el('button', { className: look, textContent: label });
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
    } catch {
      if (!pre.isConnected) copy.after(pre);
      getSelection().selectAllChildren(pre);
      copy.textContent = 'Selected: now copy it';
    }
  };
  return copy;
}
const phoneFacts = () => [
  `browser: ${navigator.userAgent}`,
  `memory: ${navigator.deviceMemory || '?'} GB, cores: ${navigator.hardwareConcurrency || '?'}, graphics: ${navigator.gpu ? 'WebGPU' : 'no WebGPU'}`,
];
/** Where the time went, for finding out what to speed up. Nothing about what the clip shows. */
function timings(clip) {
  const text = [clip.timing.text, ...phoneFacts()].join('\n');
  return copyButton('Copy timings', text, el('pre', { textContent: text }), 'row');
}
onPage('timings', () => {
  const list = readTimings();
  const text = allTimings(list, phoneFacts());
  $('timings-none').hidden = list.length > 0;
  $('timings-copy').replaceChildren(...(list.length ? [copyButton('Copy them all', text, el('pre', { textContent: text }), 'big')] : []));
  $('timings-list').replaceChildren(...list.map((e) => el('p', { className: 'row' }, el('span', { textContent: e.short }),
    el('span', { className: 'now', textContent: new Date(e.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }))));
  $('timings-clear').hidden = !list.length;
});
$('timings-clear').onclick = () => { clearTimings(); refreshPage('timings'); };
function report(title, details, holder = $('alerts')) {
  const text = [
    `Betablur V${VERSION} problem report`,
    title,
    ...Object.entries(details).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    ...phoneFacts(),
  ].join('\n');
  if ([...holder.querySelectorAll('.alert pre')].some((p) => p.textContent === text)) return; // once is enough
  const pre = el('pre', { textContent: text });
  const copy = copyButton('Copy details', text, pre);
  const box = el('div', { className: 'alert' },
    el('p', { textContent: title }),
    el('details', {}, el('summary', { textContent: 'Details' }), pre), copy);
  if (holder === $('alerts')) {
    const close = el('button', { className: 'quiet', textContent: 'Dismiss' });
    close.onclick = () => box.remove();
    box.append(close);
  }
  holder.append(box);
}
addEventListener('error', (e) => report('Something went wrong on the page.', { error: e.message, where: `${e.filename}:${e.lineno}` }));
addEventListener('unhandledrejection', (e) => report('Something went wrong on the page.', { error: e.reason?.message || e.reason, stack: e.reason?.stack }));

// ---------- clips ----------
const clips = [];
const asked = new Map(); // outline request -> what to do with the answer
const steps = new Map(); // the same, for progress
let nextId = 1;
let busy = null; // { list, index }
let worker = null;
const crashKey = 'clip-cover-working';
const flag = {
  set: (v) => { try { v ? localStorage.setItem(crashKey, v) : localStorage.removeItem(crashKey); } catch { /* fine */ } },
  get: () => { try { return localStorage.getItem(crashKey); } catch { return null; } },
};

// Finished clips are kept in a folder of this window's own. While it is open it holds a lock of the same name,
// so another window knows to leave that folder alone.
const folder = `finished-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
navigator.locks?.request(folder, () => new Promise(() => {})).catch(() => {});

let alive = false; // the engine has started
let starts = 0; // tries since it last did
function startWorker() {
  alive = false;
  starts++;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: folder });
  worker.onmessage = ({ data }) => onWorker(data);
  if (document.hidden) worker.postMessage({ type: 'hidden', hidden: true }); // it may be one started in the background
  worker.onerror = (e) => {
    e.preventDefault?.();
    const clip = busy?.list[busy.index];
    const error = { message: e.message || 'The video engine stopped', stage: 'running' };
    const dead = !alive && starts > 1;
    worker.terminate();
    if (!dead) startWorker();
    if (clip && !unplanned(clip)) { clip.state = 'error'; showError(clip, error); }
    if (dead) report('The video engine could not start. Update Chrome, then reload this page.', { error: e.message, where: `${e.filename}:${e.lineno}` });
    // Nothing may be left waiting for the old one.
    for (const answer of asked.values()) answer({ error });
    asked.clear();
    for (const c of clips) {
      if (c.trimming) trimmed(c, { error });
      else if (c.state === 'checking' && !dead && !c.again) { // once more
        c.again = true;
        worker.postMessage({ type: 'probe', id: c.id, file: c.file });
      } else if (c.state === 'checking') { c.state = 'error'; showError(c, { ...error, stage: 'opening' }); }
    }
    if (dead) stopped(busy?.index + 1);
    else advance(); // the others can still be made
  };
}

/** Gives the slow part a head start, while settings are being picked. */
const prepare = (clip) => {
  if (clip.full) return; // whole long videos are looked through as they are made
  const s = settingsOf(clip);
  worker.postMessage({ type: 'prepare', id: clip.id, file: clip.file, eyes: needsEyes(s), style: s.style });
};

/** Puts a card for a clip on the first page. */
function addCard(file, more) {
  const clip = { id: `c${nextId++}`, file, manual: [], checked: [], fine: [], ...more };
  clip.li = el('li');
  clip.body = el('div', { className: 'clip-body' });
  clip.more = el('a', { className: 'more', href: linkTo('clip', clip.id), textContent: 'More' });
  clip.more.setAttribute('aria-label', `More for ${file.name || 'this clip'}`);
  clip.status = el('p', { className: 'status', textContent: 'Checking…' });
  clip.mark = el('p', { className: 'own', hidden: true });
  clip.pic = el('div', { className: 'pic', hidden: !!more.pmv });
  clip.li.append(el('div', { className: 'clip-top' }, clip.pic,
    el('div', {}, el('strong', { textContent: file.name || 'Shared clip' }), clip.status, clip.mark), clip.more), clip.body);
  $('clips').append(clip.li);
  clips.push(clip);
  return clip;
}
/** Shows which clip it is, until there is a finished one to watch. */
function showPicture(clip, picture) {
  if (clip.picture) URL.revokeObjectURL(clip.picture);
  clip.picture = picture && URL.createObjectURL(picture);
  clip.pic.hidden = !picture;
  clip.pic.replaceChildren(...(picture ? [el('img', { src: clip.picture, alt: '' })] : []));
}
/** `stay`: they came by themselves, so do not leave the page that is open. */
function addFiles(list, stay = false) {
  for (const file of list) {
    if (!file.size) { report('One of those files is empty. Download it again, then pick it.', {}); continue; }
    const clip = addCard(file, { state: 'checking' });
    worker.postMessage({ type: 'probe', id: clip.id, file });
  }
  setLinks([]); // they are downloaded now
  refresh();
  if (!stay) goHome();
}
// Get the detector ready while a clip is being picked.
const warm = () => worker?.postMessage({ type: 'warm' });
$('files').addEventListener('click', warm);
for (const id of ['recent', 'web-add']) $(id).addEventListener('click', warm);

// The phone's picker is on top of the page. Opening the page again now would lose what is picked,
// so it never updates itself meanwhile, and it says so if Android closed it to make room.
let picking = false;
let newer = false; // a newer version is out, and this one could not be swapped for it yet
let arriving = false; // something was picked, and the phone is handing it over
let unanswered = 0;
const pickKey = 'clip-cover-picking';
const pickFlag = {
  set: (on) => { try { on ? sessionStorage.setItem(pickKey, '1') : sessionStorage.removeItem(pickKey); } catch { /* fine */ } },
  get: () => { try { return sessionStorage.getItem(pickKey); } catch { return null; } },
};
const NONE_PICKED = 'No clip came back. If you picked one, please try again.';
function pickerOpen(on) {
  picking = on;
  arriving = false;
  pickFlag.set(on);
  clearTimeout(unanswered);
}
document.addEventListener('visibilitychange', () => {
  clearTimeout(unanswered);
  if (document.hidden || !picking || arriving) return;
  unanswered = setTimeout(() => { pickFlag.set(false); say(NONE_PICKED); }, 10000); // it can still come
});
for (const id of ['files', 'recent-files']) {
  $(id).addEventListener('click', () => pickerOpen(true));
  $(id).addEventListener('cancel', () => { pickerOpen(false); say(NONE_PICKED); });
  $(id).onchange = (e) => {
    const files = [...e.target.files];
    pickerOpen(false);
    say(files.length ? '' : NONE_PICKED);
    if (files.length) addFiles(files);
    e.target.value = '';
  };
}

// The normal picker sorts by when a clip was filmed, which buries downloads.
// This one opens Android's Files list, where recent files come first. Android
// only filters by type when it knows every type listed, so no wildcards here.
$('recent').onclick = $('web-add').onclick = async () => {
  if (!window.showOpenFilePicker) { $('recent-files').click(); return; }
  let slow = 0;
  pickerOpen(true);
  try {
    const handles = await showOpenFilePicker({
      multiple: true,
      startIn: 'downloads',
      types: [{
        description: 'Videos',
        accept: { 'video/mp4': ['.mp4'], 'video/webm': ['.webm'], 'video/3gpp': ['.3gp'], 'video/quicktime': ['.mov'] },
      }],
    });
    clearTimeout(unanswered);
    arriving = true;
    slow = setTimeout(() => say(handles.length > 1 ? 'Getting your clips…' : 'Getting your clip…', null, true), 300);
    const files = await Promise.all(handles.map((h) => h.getFile()));
    say('');
    addFiles(files);
    setTip('recent', false); // they know where to look now
  } catch (e) {
    // Backing out and some failures look the same from here.
    say(e.name === 'AbortError' ? NONE_PICKED : '');
    if (e.name !== 'AbortError') report('That clip could not be opened. Tap Choose clips and pick it there instead.', { stage: 'recent downloads', error: `${e.name}: ${e.message}` });
  } finally {
    clearTimeout(slow);
    pickerOpen(false);
  }
};

// Everything but the clip being made can be used while a batch is going.
const making = (c) => !!busy && busy.list[busy.index] === c;
/** Its place among those still to come, or -1. */
const placeOf = (c) => { const at = busy ? busy.list.lastIndexOf(c) : -1; return at > (busy?.index ?? 0) ? at : -1; };
/** Takes it out of those still to come. */
function unqueue(c) { const at = placeOf(c); if (at >= 0) busy.list.splice(at, 1); }

const usable = () => clips.filter((c) => c.info && !c.pmv);
/** Long videos nobody has decided about. Among other clips, all of each is covered. */
const waitingLong = () => (clips.length > 1 ? clips.filter((c) => c.state === 'long') : []);
const AUTO = 'clip-cover-autosave';
try { $('auto').checked = localStorage.getItem(AUTO) !== 'no'; } catch { /* storage is off */ }
$('auto').onchange = () => { try { localStorage.setItem(AUTO, $('auto').checked ? 'yes' : 'no'); } catch { /* for this visit */ } };
// Choosing clips is the first page, and a page of its own once there are some.
onPage('add', () => { document.querySelector('section[data-page=add]').append($('picks')); }, () => $('clips').before($('picks')));
function refresh() {
  document.body.classList.toggle('busy', !!busy);
  document.body.classList.toggle('has-clips', clips.length > 0);
  for (const c of clips) c.li.classList.toggle('making', making(c));
  refreshPage('clip');
  if (clips.length) paintSwatches();
  $('save-all').hidden = isPhone || clips.filter((c) => c.out).length < 2;
  $('update').hidden = !newer || !!busy;
  $('to-pmv').hidden = !clips.some((c) => c.out && !c.pmv);
  const make = $('go');
  make.classList.toggle('stop', !!busy);
  if (busy) { make.disabled = false; make.textContent = 'Stop'; return; }
  const ready = [...usable(), ...waitingLong()].filter(worthIt);
  const nothing = usable().length > 0 && !ready.length;
  make.disabled = !ready.length;
  const styles = new Set((ready.length ? ready : [{}]).map((c) => settingsOf(c).style));
  const { name, button = name } = STYLES[[...styles][0]];
  const todo = ready.filter((c) => c.state !== 'done').length;
  make.textContent = nothing ? 'Nothing ticked to cover'
    : todo > 1 ? `Cover all ${todo}`
      : (styles.size > 1 ? 'Cover them' : button) + (ready.length && !todo ? ' again' : '');
}
/** Is there anything to cover in it? */
const worthIt = (c) => isWhole(settingsOf(c).style) || isReverse(settingsOf(c)) || Object.values(settingsOf(c).parts).some(Boolean) || c.manual.length > 0;
const showOwn = (c) => {
  c.mark.hidden = !c.own;
  if (c.own) c.mark.textContent = `Own settings: ${inShort(c.own)}`;
};
onSettings((about) => {
  if (about) showOwn(about);
  refresh();
  // Outlines and eyes take a while to find: start now.
  for (const c of busy ? [] : usable()) {
    const { style } = settingsOf(c);
    const eyes = needsEyes(settingsOf(c));
    const was = c.prepared || {};
    c.prepared = { style, eyes };
    if (isWhole(style) && style !== was.style || eyes && !was.eyes) prepare(c);
  }
});

function showError(clip, error) {
  clip.status.textContent = 'Not finished';
  clip.body.replaceChildren();
  const phone = /memory|allocation|quota|QuotaExceeded/i.test(error.message || '');
  const damaged = /decod|bitstream/i.test(error.message || '');
  const offline = !navigator.onLine && /fetch|import|load/i.test(error.message || '');
  report(error.friendly || (offline ? 'Betablur needs the internet the first time it does this, to get what it works with. Go online, then try again.' : phone
    ? 'There is no room left. Close other apps, free up some storage, then try again.'
    : damaged ? 'Part of this clip could not be read, so it may be damaged. Download it again, or trim it to the part that plays.'
    : 'This clip could not be finished. Tap Copy details and paste them to Claude.'),
  {
    error: error.message, stage: error.stage, engine: error.engine,
    clip: clip.info ? `${clip.info.codec} ${clip.info.width}x${clip.info.height} turned ${clip.info.rotation}, ${clip.info.duration.toFixed(1)}s, sound ${clip.info.audio}, ${(clip.file.size / 1e6).toFixed(1)} MB` : `${clip.file.type || 'unknown type'}, ${(clip.file.size / 1e6).toFixed(1)} MB`,
    stack: error.stack,
  }, clip.body);
  if (clip.info || clip.length) return;
  clip.pic.hidden = true; // nothing can be done with it
  clip.body.querySelector('.alert')?.append(el('button', { className: 'quiet', textContent: 'Remove it', onclick: () => removeClip(clip) }));
}

// ---------- running ----------
let wake = null;
async function stayAwake() {
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* battery saver */ }
}
document.addEventListener('visibilitychange', () => {
  worker?.postMessage({ type: 'hidden', hidden: document.hidden });
  if (busy && !document.hidden) {
    stayAwake();
    if (settings.background) background.resume();
  }
});

function run(list) {
  if (!list.length) return;
  if (busy) { // they go after the others
    busy.many = true;
    for (const c of list) if (placeOf(c) < 0) join(c);
    say(`Added. ${list.length > 1 ? 'They start' : 'It starts'} when the others are done.`);
    return;
  }
  const many = list.length > 1;
  busy = { list, index: 0, many, save: many && $('auto').checked, left: createLeft(readTimings) };
  $('batch').hidden = true;
  flag.set('1');
  stayAwake();
  if (settings.background) background.start(stop);
  // The site on the Download page takes memory the clip can use.
  if (here() !== 'download') closeSites();
  $('progress').hidden = false;
  for (const c of list) c.status.textContent = 'Waiting…';
  next();
}
function next() {
  const clip = busy.list[busy.index];
  clip.state = 'working';
  clip.status.textContent = 'Working…';
  setProgress(clip.pmv ? 'pmv' : 'model', 0);
  refresh();
  if (clip.pmv) {
    clip.began = Date.now();
    clip.body.replaceChildren();
    const { sources, music, keep, cut, plan } = clip.pmv;
    const { bars, duration } = clip.mix || {};
    worker.postMessage({
      type: 'run', id: clip.id, settings: {}, manual: [],
      pmv: { items: sources.map(fileOf), music, keep, cut, plan, known: sources.map((p, k) => ({ ...clip.mix?.clips[k], ...picksOf(p) })), tune: bars && { bars, duration } },
    });
    return;
  }
  if (clip.planning) {
    clip.status.textContent = 'Getting it ready to change…';
    worker.postMessage({ type: 'run', id: clip.id, file: clip.file, settings: clip.used, manual: [], planOnly: true });
    return;
  }
  takeChecked(clip);
  clip.marks = clip.manual; // more may be drawn meanwhile
  clip.asked = structuredClone(settingsOf(clip));
  if (clip.full && isPhone && isWhole(clip.asked.style)) clip.asked = { ...structuredClone(pickedFor(clip)), style: 'pixelate', reverse: false }; // it would take a phone hours
  clip.began = Date.now();
  worker.postMessage({
    type: 'run', id: clip.id, file: clip.file, settings: clip.full ? { ...clip.asked, background: true } : clip.asked, manual: clip.manual.map((m) => ({ ...m })), full: !!clip.full, lean: busy.list.length > 3,
  });
}
/** Puts a clip back as it was before getting it ready to change. False if that was not going on. */
function unplanned(clip) {
  if (!clip.planning) return false;
  clip.state = 'done';
  clip.status.textContent = clip.planning.status;
  clip.planning = null;
  return true;
}
/** Covers agreed to in the quick check become hand-made covers. */
function takeChecked(clip) {
  clip.manual.push(...clip.checked);
  clip.draft?.push(...clip.checked);
  clip.checked = [];
}
function finishRun() {
  busy = null;
  background.stop();
  flag.set('');
  wake?.release().catch(() => {});
  wake = null;
  $('progress').hidden = true;
  refresh();
  if (held) { held = false; takeFiles(true).catch(notArrived); }
  if (sent.length) addFiles(sent.splice(0), true);
}
/** Lets go of those still to be made, from number `from` on. */
function stopped(from) {
  for (const c of busy?.list.slice(from) || []) {
    if (unplanned(c)) continue;
    c.state = 'ready';
    c.status.textContent = c.full && c.reached ? `Stopped at ${Math.floor(c.reached * 97)}%. It carries on from there.` : 'Stopped';
    if (c.pmv) offerPmv(c);
  }
  if (busy) finishRun();
}
/** Says how a batch went, and leaves it on the page. */
function sumUp({ list: made, save }) {
  const list = [...new Set(made)]; // some are made again
  const good = list.filter((c) => c.state === 'done').length;
  const bad = list.length - good;
  $('batch').textContent = `${good} of ${list.length} clips covered${save && good ? ' and saved to your Downloads' : ''}.${bad ? ` ${bad} had a problem: scroll down to see why.` : ''}`;
  $('batch').hidden = false;
}
function advance() {
  if (!busy) return;
  if (busy.stopping) { stopped(busy.index + 1); return; } // tapped as the last one was finishing
  if (++busy.index < busy.list.length) { next(); return; }
  if (busy.many) sumUp(busy);
  if (here() !== 'cover') say(busy.list.every((c) => c.state === 'done') ? 'All done. Your clips are under Cover.' : 'Finished, but a clip had a problem. See under Cover.');
  finishRun();
}

const STAGE = { model: ['Getting ready', 0, 5], find: ['Finding what to cover', 5, 30], body: ['Finding her outline', 30, 50], follow: ['Following your marks', 50, 60], export: ['Making the new clip', 60, 100], make: ['Covering your clip', 5, 100], long: ['Covering your video', 0, 97], join: ['Putting it together', 97, 100], listen: ['Listening for the beat', 0, 5], shots: ['Finding the shots', 5, 10], pmv: ['Making your PMV', 10, 100] };
function setProgress(stage, p) {
  if (busy.stopping) return;
  const [name, a, b] = STAGE[stage];
  const pct = a + (b - a) * p;
  const n = busy.list.length;
  const total = (busy.index * 100 + pct) / n;
  $('fill').style.transform = `scaleX(${total / 100})`;
  $('track').ariaValueNow = Math.floor(total);
  $('stage').textContent = n > 1 ? `Clip ${busy.index + 1} of ${n}: ${name.toLowerCase()}` : name;
  $('percent').textContent = `${Math.floor(total)}%`;
  const clip = busy.list[busy.index];
  if (stage === 'long') clip.reached = p;
  const words = inWords(busy.left(busy.list.map((c) => ({ length: c.length || c.info?.duration, style: (c === clip && c.asked || settingsOf(c)).style })), busy.index, stage, p));
  if ($('left').textContent !== words) $('left').textContent = words;
  background.say(`${name}: ${Math.floor(total)}%. ${words}`);
}

function stop() {
  if (!busy) return;
  busy.stopping = true;
  worker.postMessage({ type: 'stop' });
  $('stage').textContent = 'Stopping…';
  $('left').textContent = '';
}
$('go').onclick = () => {
  if (busy) { stop(); return; }
  for (const c of clips) c.li.querySelector('video')?.pause();
  for (const c of waitingLong().filter(worthIt)) takeAll(c, c.long, false);
  const ready = usable().filter(worthIt);
  const fresh = ready.filter((c) => c.state !== 'done' || c.checked.length || !sameSettings(c.used, settingsOf(c)));
  run(fresh.length ? fresh : ready);
};

const secs = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function onWorker(m) {
  const clip = clips.find((c) => c.id === m.id);
  if (m.type === 'progress') { if (busy?.list[busy.index] === clip) setProgress(m.stage, m.p); return; }
  if (m.type === 'following') { steps.get(m.id)?.(m.p); return; }
  if (m.type === 'outlined') { asked.get(m.id)?.(m); asked.delete(m.id); return; }
  if (m.type === 'cutting') { if (clip) clip.status.textContent = `Trimming… ${Math.floor(m.p * 100)}%`; return; }
  if (m.type === 'cut') { if (clip) trimmed(clip, m); return; }
  if (m.type === 'waiting' && busy?.stopping) return;
  if (m.type === 'waiting') { $('stage').textContent = 'Paused by Android'; $('left').textContent = ''; background.say('Paused. Open Betablur to carry on.'); return; }
  if (m.type === 'ready') { alive = true; starts = 0; document.body.dataset.ready = '1'; return; }
  if (!clip) return; // it was removed
  if (m.type === 'picture') { showPicture(clip, m.picture); return; }
  if (m.type === 'probed') {
    if (m.long) {
      clip.state = 'long';
      clip.length = m.info.duration;
      clip.long = m;
      if (busy?.many) { takeAll(clip, m, false); join(clip); return; }
      clip.status.textContent = m.begun ? `${secs(m.info.duration)} long. ${Math.floor(m.begun.p * 100)}% was done last time.` : `${secs(m.info.duration)} long.`;
      clip.body.replaceChildren(
        el('button', { className: 'button', textContent: m.begun ? 'Carry on' : 'Cover all of it', onclick: () => takeAll(clip, m) }),
        el('a', { className: 'quiet', href: linkTo('trim', clip.id), textContent: 'Pick a part' }));
      refresh();
      return;
    }
    clip.info = m.info;
    clip.length ??= m.info.duration;
    clip.state = 'ready';
    clip.body.replaceChildren();
    clip.status.textContent = `${secs(m.info.duration)}, ${m.info.audio ? 'with sound' : 'no sound in this file'}`;
    refresh();
    refreshPage('clip');
    clip.prepared = { style: settingsOf(clip).style, eyes: needsEyes(settingsOf(clip)) };
    prepare(clip);
    if (busy?.many && (clip.rejoin || !clip.part)) join(clip);
    clip.rejoin = false;
  } else if (m.type === 'done' && clip.planning) {
    unplanned(clip);
    clip.plan = m.plan;
    advance();
    if (here() === 'cover') edit(clip);
  } else if (m.type === 'done') {
    clip.state = 'done';
    if (clip.pmv) showPmv(clip, m);
    else showResult(clip, m);
    if (busy?.save && clip.out) clip.body.querySelector('a[download]').click();
    advance();
  } else if (m.type === 'stopped') {
    stopped(busy?.index);
  } else if (m.type === 'error') {
    const running = clip.state === 'working';
    if (unplanned(clip)) {
      report('This clip could not be got ready to change. Close other apps, then try again.', { error: m.error.message, stage: m.error.stage, engine: m.error.engine, stack: m.error.stack });
      advance();
      return;
    }
    clip.state = 'error';
    showError(clip, m.error);
    if (clip.pmv) clip.body.append(el('button', { className: 'button', textContent: 'Try again', onclick: () => run([clip]) }));
    if (running) advance();
    refresh();
  }
}

/** Clips added while a batch is going are part of it. */
function join(clip) {
  if (!clip.pmv && !worthIt(clip)) return;
  busy.list.push(clip);
  clip.status.textContent = 'Waiting…';
  if (clip.pmv && !clip.out) clip.body.replaceChildren();
}

/** Covers a whole long video instead of a part of it. */
function takeAll(clip, { info, begun }, now = true) {
  clip.info = info;
  clip.full = true;
  clip.state = 'ready';
  if (begun) begun.settings.logo ??= false; // begun before there was a logo: the rest goes without it too
  if (begun && !sameSettings(begun.settings, settingsOf(clip))) { clip.own = tidy(begun.settings); showOwn(clip); }
  clip.body.replaceChildren();
  const swap = isPhone && isWhole(settingsOf(clip).style) ? ` It will be pixelated, because ${STYLES[settingsOf(clip).style].name} only works on clips up to ${LONGEST} seconds on a phone.` : '';
  clip.status.textContent = `${secs(info.duration)}, all of it. This can take a while.${swap}`;
  refresh();
  if (begun && now) run([clip]);
}

const tookFor = (clip) => {
  const s = Math.max(1, Math.round((Date.now() - clip.began) / 1000));
  return s < 60 ? `${s} ${s === 1 ? 'second' : 'seconds'}` : `${secs(s)} minutes`;
};
// Chrome on a phone only allows so many videos on a page, and each takes memory: load those near the screen.
const nearby = new IntersectionObserver((list) => {
  for (const { target: video, isIntersecting } of list) {
    if (!video.isConnected) nearby.unobserve(video);
    if (isIntersecting && !video.src) video.src = video.dataset.src + (video.dataset.at ? `#t=${video.dataset.at}` : '');
    else if (!isIntersecting && video.src && video.paused) {
      video.dataset.at = video.currentTime || '';
      video.removeAttribute('src');
      video.load();
    }
  }
}, { rootMargin: '100% 0px' });
/** Keeps a finished video, and gives what is needed to watch, save and share it. */
function finished(clip, file, name, shape) {
  if (clip.url) URL.revokeObjectURL(clip.url);
  const out = new File([file], name, { type: 'video/mp4' });
  clip.out = out;
  clip.url = URL.createObjectURL(out);
  const video = el('video', { controls: true, playsInline: true, loop: true, preload: 'metadata' });
  video.dataset.src = clip.url;
  video.style.aspectRatio = `${shape.width} / ${shape.height}`; // the page does not jump as it loads
  nearby.observe(video);
  const save = el('a', { className: 'button', href: clip.url, download: name, textContent: 'Save' });
  const share = el('button', { className: 'button', textContent: 'Share' });
  share.onclick = async () => {
    try {
      await navigator.share({ files: [out] });
    } catch (e) {
      if (e.name !== 'AbortError') report('Sharing did not work. Tap Save, then share it from your gallery.', { error: `${e.name}: ${e.message}` });
    }
  };
  if (!navigator.canShare?.({ files: [out] })) share.hidden = true;
  return [video, el('div', { className: 'actions' }, save, share)];
}
function showPmv(clip, m) {
  clip.info = m.info;
  clip.result = null;
  clip.status.textContent = `Done in ${tookFor(clip)}. ${secs(m.info.duration)} long.`;
  if (m.mix) keepMix(clip, m.mix);
  clip.body.replaceChildren(...[
    ...finished(clip, m.file, clip.file.name, m.info),
    m.mix && el('a', { className: 'button tint', href: linkTo('mix', clip.id), textContent: 'Edit it' }),
    m.mix && el('button', { className: 'quiet', textContent: 'Mix it again', onclick: () => { clip.pmv.plan = null; run([clip]); } }), // it comes out different every time
    postLink(clip)].filter(Boolean));
}
const offerPmv = (clip) => clip.body.replaceChildren(el('button', { className: 'button', textContent: 'Make it', onclick: () => run([clip]) }));

/** Says how many moments are left to look at. */
function showChecks(clip) {
  const n = clip.result?.doubts?.length || 0;
  clip.checks.hidden = !n && !clip.checked.length;
  clip.checks.textContent = n ? `Quick check: ${n} ${n === 1 ? 'moment' : 'moments'}` : 'Add the new covers';
  clip.checks.href = n ? linkTo('check', clip.id) : '#';
}
onPage('check', (id) => {
  const clip = clipCalled(id);
  if (!clip?.result?.doubts?.length || making(clip)) return false;
  closeCheck = openCheck(clip, {
    report,
    done: () => { goHome(); if (clip.checked.length) run([clip]); else say('All checked.'); },
    draw: () => { goHome(); edit(clip); },
  });
}, () => { closeCheck(); for (const c of clips) if (c.checks) showChecks(c); });

function showResult(clip, m) {
  const base = (clip.file.name || 'clip').replace(/\.[^.]+$/, '').replace(/[^\w .-]+/g, '_') || 'clip';
  const film = finished(clip, m.file, `${base}-covered.mp4`, m.info);
  clip.plan = m.plan; // null after a big batch of Glass or Solid: outlines take too much memory to keep them all
  clip.used = clip.full ? structuredClone(settingsOf(clip)) : clip.asked;
  clip.marks.forEach((mark, i) => { if (m.paths[i]) mark.path = m.paths[i]; });
  const { file: _, plan: __, paths: ___, ...rest } = m;
  // Moments that were fine last time are still fine.
  if (rest.doubts) rest.doubts = rest.doubts.filter((d) => !clip.fine.some((f) => sameDoubt(d, f)));
  clip.result = rest;
  clip.timing = timingOf(m, clip.asked?.style || settings.style, VERSION);
  keepTiming(clip.timing);
  clip.checks = el('a', { className: 'button tint' });
  clip.checks.onclick = (e) => { if (!clip.result.doubts.length) { e.preventDefault(); run([clip]); } };
  showChecks(clip);
  const took = tookFor(clip);
  const pct = Math.round((m.covered / m.count) * 100);
  clip.status.textContent = m.plan?.show || clip.full && isReverse(clip.asked) ? `Done in ${took}. Only what you picked shows.` : m.covered
    ? `Done in ${took}. Covers show in ${pct || 'under 1'}% of the clip.`
    : `Done in ${took}, but nothing was found to cover.`;
  clip.body.replaceChildren(...[
    ...film,
    clip.checks,
    el('p', { className: 'check', textContent: 'Watch it all before you share it. Something may have been missed.' }),
    m.soundOdd && !m.soundLost ? el('p', { className: 'check', textContent: `The sound was kept as it was (${clip.info.audio}), but some apps may not play it.` }) : null,
    m.soundLost ? el('p', { className: 'check warn', textContent: `The sound could not be kept (${clip.info.audio}).` }) : null,
    postLink(clip)].filter(Boolean));
  refreshPage('clip');
}

// ---------- the page for one clip ----------
const clipCalled = (id) => clips.find((c) => c.id === id);
onPage('clip', (id) => {
  const clip = clipCalled(id);
  if (!clip) return false;
  const row = (text, onclick, look = 'row') => el('button', { className: look, textContent: text, onclick });
  const poster = posterOf((clip.whole || clip.file).name || '');
  $('clip-name').textContent = `${clip.file.name || 'Shared clip'}${clip.info ? `, ${clip.info.width} × ${clip.info.height}` : ''}`;
  if (making(clip)) { $('clip-rows').replaceChildren(el('p', { className: 'row', textContent: 'It is being made now. You can change it when it is done.' })); return; }
  $('clip-rows').replaceChildren(...[
    clip.info && !clip.pmv ? el('a', { className: 'row', href: linkTo('own', clip.id) }, 'Settings for this clip', el('span', { className: 'now', textContent: clip.own ? 'Its own' : 'Usual' })) : null,
    clip.result && clip.info && !clip.full ? row('Add or remove covers', () => edit(clip)) : null,
    clip.length ? el('a', { className: 'row', href: linkTo('trim', clip.id), textContent: clip.whole ? 'Trim again' : 'Trim' }) : null,
    poster && !isFavourite(poster) ? row(`Add ${poster} to favourites`, () => {
      addFavourites([{ name: poster, link: `https://www.redgifs.com/users/${poster.toLowerCase()}` }]);
      refreshPage('clip');
      say(`${poster} is in your favourites.`);
    }) : null,
    clip.timing ? timings(clip) : null,
    row('Remove this clip', () => { removeClip(clip); goHome(); }, 'row danger')].filter(Boolean));
});
function edit(clip) {
  if (!clip.plan) { // it has to look for her outline again
    if (busy) { say('You can change this one when the others are done.'); return; }
    clip.planning = { status: clip.status.textContent };
    goHome();
    run([clip]);
    return;
  }
  takeChecked(clip);
  worker.postMessage({ type: 'drawing' });
  openEditor(clip, { report, outline, follow, save: (c) => { goHome(); run([c]); } });
}
function removeClip(clip) {
  unqueue(clip);
  dropMix(clip);
  const kept = clips.some((c) => c.pmv?.sources.includes(clip)); // a PMV still needs it
  worker.postMessage({ type: 'forget', id: clip.id, kept, file: clip.length > LONGEST ? clip.whole || clip.file : null });
  if (clip.url) URL.revokeObjectURL(clip.url);
  if (clip.picture) URL.revokeObjectURL(clip.picture);
  clips.splice(clips.indexOf(clip), 1);
  clip.li.remove();
  forgetPost(clip);
  refresh();
}
const about = onClipSettings(clipCalled);
new IntersectionObserver(([e]) => document.body.classList.toggle('look-seen', e.isIntersecting), { rootMargin: '0px 0px -150px' }).observe($('look'));
setUpLooks(about.open, about.leave);
setUpPosts(clipCalled);
setUpPmv({
  clips: () => clips.filter((c) => c.out && !c.pmv),
  make: (job) => {
    const n = clips.filter((c) => c.pmv).length;
    const clip = addCard(new File([], n ? `My PMV ${n + 1}.mp4` : 'My PMV.mp4', { type: 'video/mp4' }), { pmv: job, state: 'ready' });
    offerPmv(clip);
    goHome();
    run([clip]);
    clip.li.scrollIntoView();
  },
});
setUpMix({ clipCalled, making, report, make: (clip) => { run([clip]); clip.li.scrollIntoView(); } });
setUpShots();
/** Gives this clip's settings to others. */
onPage('copy', (id) => {
  const clip = clipCalled(id);
  const others = clips.filter((c) => c !== clip && !c.pmv && (c.info || c.state === 'long'));
  if (!clip) return false;
  const boxes = others.map((c) => [c, el('input', { type: 'checkbox' })]);
  const show = () => {
    const n = boxes.filter(([, b]) => b.checked).length;
    $('copy-go').disabled = !n;
    $('copy-go').textContent = n ? `Use on ${n} ${n === 1 ? 'clip' : 'clips'}` : others.length ? 'Tick some clips' : 'No other clips yet';
  };
  $('copy-list').replaceChildren(...boxes.map(([c, b]) => el('label', { className: 'row' }, el('span', { textContent: c.file.name || 'Shared clip' }), b)));
  $('copy-list').onchange = show;
  $('copy-go').onclick = () => {
    const chosen = boxes.filter(([, b]) => b.checked);
    for (const [c] of chosen) { c.own = clip.own ? structuredClone(clip.own) : null; showOwn(c); }
    settingsChanged();
    say(`${chosen.length} more ${chosen.length === 1 ? 'clip has' : 'clips have'} the same settings now.`);
    goHome();
  };
  show();
});
/** Asks the engine for the shape under a drawing or a tap. */
function outline(message, transfer) {
  const id = `o${nextId++}`;
  return new Promise((done) => {
    asked.set(id, done);
    worker.postMessage({ type: 'outline', id, ...message }, transfer);
  });
}

/** Asks the engine where a shape goes through the clip. */
function follow(clip, mark, onStep) {
  const id = `f${nextId++}`;
  return new Promise((done) => {
    asked.set(id, done);
    steps.set(id, onStep);
    worker.postMessage({ type: 'follow', id, clip: clip.id, file: clip.file, mark });
  }).finally(() => steps.delete(id));
}

// ---------- trimming ----------
const LONGEST = 90;
let closeTrim = () => {};
let closeCheck = () => {};
onPage('trim', (id) => {
  const clip = clipCalled(id);
  if (!clip?.length || making(clip) || clip.trimming) return false;
  openTrim(clip);
}, () => closeTrim());
function openTrim(clip) {
  closeTrim();
  const source = clip.whole || clip.file; // always cut from the whole video
  const total = clip.length;
  const part = clip.part || { start: 0, long: Math.min(LONGEST, total) };
  let { start, long } = part;
  clip.body.querySelector('video')?.pause();
  const url = URL.createObjectURL(source);
  const film = el('video', { src: url, playsInline: true, preload: 'auto' });
  const range = (max, value, name) => {
    const r = el('input', { type: 'range', min: 0, max, step: 0.1, value });
    r.setAttribute('aria-label', name);
    return r;
  };
  const from = range(Math.max(0, total - 1), start, 'Start');
  const size = range(Math.min(LONGEST, total), long, 'Length');
  size.min = 1;
  const says = el('p', { className: 'trim-says' });
  const play = el('button', { className: 'quiet', textContent: 'Play this part' });
  const use = el('button', { className: 'button', textContent: 'Use this part' });
  const show = (move) => {
    start = Math.max(0, Math.min(start, total - 1));
    long = Math.max(1, Math.min(long, LONGEST, total - start));
    from.value = start;
    size.value = long;
    says.textContent = `${secs(start)} to ${secs(start + long)} (${Math.round(long)} ${Math.round(long) === 1 ? 'second' : 'seconds'})`;
    if (move !== undefined) { film.pause(); film.currentTime = move; }
  };
  from.oninput = () => { start = Number(from.value); show(start); };
  size.oninput = () => { long = Number(size.value); show(start + long); };
  const nudge = (text, by) => {
    const b = el('button', { className: 'quiet', textContent: text });
    b.onclick = () => { start += by; show(Math.max(0, start)); };
    return b;
  };
  film.onplay = film.onpause = () => { play.textContent = film.paused ? 'Play this part' : 'Pause'; };
  film.ontimeupdate = () => { if (!film.paused && film.currentTime >= start + long) film.currentTime = start; };
  play.onclick = () => {
    if (!film.paused) { film.pause(); return; }
    if (film.currentTime < start || film.currentTime >= start + long - 0.2) film.currentTime = start;
    film.play().catch(() => {});
  };
  use.onclick = () => {
    film.pause();
    if (making(clip)) { goHome(); say('It is being made now. You can trim it when it is done.'); return; }
    unqueue(clip);
    clip.rejoin = !!busy?.many;
    clip.body.inert = true;
    goHome();
    clip.trimming = { start, long, info: clip.info, full: clip.full };
    clip.status.textContent = 'Trimming…';
    clip.info = null;
    refresh();
    worker.postMessage({ type: 'cut', id: clip.id, file: source, start, end: start + long });
  };
  film.onerror = () => { says.textContent = 'Chrome cannot show this video, but you can still trim it.'; };
  closeTrim = () => {
    film.onerror = null;
    film.removeAttribute('src');
    film.load();
    URL.revokeObjectURL(url);
    closeTrim = () => {};
  };
  $('trim').replaceChildren(film, says,
    el('label', { className: 'trim' }, el('span', { textContent: 'Start' }), from),
    el('div', { className: 'actions' }, nudge('Back 1 second', -1), nudge('On 1 second', 1)),
    el('label', { className: 'trim' }, el('span', { textContent: 'Length' }), size), play, use);
  show(start);
}
function trimmed(clip, m) {
  clip.body.inert = false;
  const part = clip.trimming;
  clip.trimming = null;
  if (m.error) { clip.rejoin = false; clip.state = 'error'; clip.info = part.info; showError(clip, m.error); refresh(); return; } // the clip itself is still fine
  // The old finished clip and covers belong to the old part.
  worker.postMessage({ type: 'forget', id: clip.id, cut: false });
  if (clip.url) URL.revokeObjectURL(clip.url);
  Object.assign(clip, { full: false, url: null, out: null, plan: null, manual: [], checked: [], fine: [], draft: null, result: null, state: 'checking', whole: clip.whole || clip.file, part });
  clip.file = new File([m.file], clip.whole.name.replace(/\.[^.]+$/, '') + '.mp4', { type: 'video/mp4' });
  worker.postMessage({ type: 'probe', id: clip.id, file: clip.file });
}

// ---------- Download page ----------
// This is the real site, shown inside the app. It cannot see your clips.
// RedGIFs is a plain link: its login refuses to work inside another page.
const SITE = 'https://www.ripredgifs.com/';
let site = null;
const TIPS = 'clip-cover-tips'; // messages closed for good
let closed = [];
try { closed = JSON.parse(localStorage.getItem(TIPS)) || []; } catch { /* storage is off */ }
if (!Array.isArray(closed)) closed = [];
function showTips() { for (const t of document.querySelectorAll('[data-tip]')) t.hidden = closed.includes(t.dataset.tip); }
function setTip(tip, show) {
  closed = closed.filter((k) => k !== tip).concat(show ? [] : tip);
  try { localStorage.setItem(TIPS, JSON.stringify(closed)); } catch { /* still works for this visit */ }
  showTips();
}
showTips();
$('web-close').onclick = () => setTip('download', false);
let filled = ''; // the links it was opened with
function closeSites() { site?.remove(); site = null; }
onPage('download', () => {
  const links = waiting();
  $('waiting').hidden = !links.length;
  $('waiting-last').hidden = links.length < 2;
  $('waiting').firstElementChild.textContent = `${links.length > 1 ? `${links.length} links are` : 'Your link is'} in. Scroll down, tap Process links, then save.`;
  showTips();
  if (links.length) $('web-tip').hidden = true;
  if (site && (!links.length || links.join('\n') === filled)) return;
  closeSites();
  filled = links.join('\n');
  site = el('iframe', { title: 'download', referrerPolicy: 'no-referrer' });
  // Pauses its videos when another page is showing.
  site.allow = "autoplay; fullscreen; encrypted-media; clipboard-read; clipboard-write; media-playback-while-not-visible 'none'";
  // Everything the site needs, except taking over the whole app.
  site.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-storage-access-by-user-activation');
  site.src = filled ? `${SITE}?urls=${encodeURIComponent(filled)}` : SITE;
  $('frames').append(site);
});
// In case the site got stuck.
$('web-again').onclick = () => { closeSites(); refreshPage('download'); };

$('waiting-last').onclick = () => { setLinks(waiting().slice(-1)); refreshPage('download'); };

// ---------- pasting a link ----------
const linkButton = () => { $('link-get').textContent = $('link-url').value.trim() ? 'Get video' : 'Paste'; };
$('link-url').oninput = linkButton;
onPage('link', linkButton);
const OWN_BUTTON = { // sites with a download button of their own
  'pmvhaven.com': 'PMVHaven does not let other apps fetch its videos. Log in there, open the video and tap its download button. Then come back and tap Recent downloads.',
  'hypnotube.com': 'HypnoTube does not let other apps fetch its videos. Log in there, open the video, tap the settings icon on the player, then download. Then come back and tap Recent downloads.',
};
$('link').onsubmit = async (e) => {
  e.preventDefault();
  if (!$('link-url').value.trim()) {
    const text = await navigator.clipboard.readText().catch(() => null);
    if (!text) { say(text === null ? 'Chrome would not let me paste. Hold down on the box to paste there.' : 'Nothing is copied yet.'); $('link-url').focus(); return; }
    $('link-url').value = text.trim();
    linkButton();
  }
  getLinks($('link-url').value);
};
/** Takes links from a paste or a share. RedGIFs ones go to the downloader, filled in. */
async function getLinks(text) {
  const links = linksIn(text);
  if (!links.length) { say('There is no link in that.'); return; }
  const clip = links.find(isClip);
  const red = links.filter(isRedgifs);
  if (red.length && !clip) {
    addLinks(red);
    $('link-url').value = '';
    if (here() === 'download') refreshPage('download');
    else go('download');
    return;
  }
  const url = new URL(clip || links[0]);
  const how = Object.entries(OWN_BUTTON).find(([host]) => isOn(url.href, host));
  if (how) { report(how[1], { site: url.hostname }); return; }
  const button = $('link-get');
  button.disabled = true;
  button.textContent = 'Getting it…';
  try {
    if (url.protocol !== 'https:') throw new Error('Not an https link');
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    const type = (res.headers.get('content-type') || '').split(';')[0];
    if (!res.ok && clip) report('That clip link has run out. Go back to RedGIFs and tap the pink button again.', { site: url.hostname, status: String(res.status) });
    else if (!res.ok) report(`That site said no (${res.status}). Save the video first, then tap Recent downloads.`, { site: url.hostname, status: String(res.status) });
    else if (/^(text|image|application\/(json|xml|x-mpegurl|vnd\.apple))/i.test(type)) report('That link opens a web page, not a video file. Save the video first, then tap Recent downloads.', { site: url.hostname, type });
    else {
      let name = url.pathname.split('/').pop();
      try { name = decodeURIComponent(name); } catch { /* keep it as it is */ }
      const file = new File([await res.blob()], name || 'clip.mp4', { type: type.startsWith('video/') ? type : 'video/mp4' });
      if (busy) { sent.push(file); say('Got it. It is added when this is finished.'); } else addFiles([file]);
      $('link-url').value = '';
    }
  } catch (err) {
    if (!navigator.onLine) report('There is no internet just now. Go online, then try that link again.', { site: url.hostname });
    else report('That site does not let other apps fetch its videos. Save the video first, then tap Recent downloads.', { site: url.hostname, error: `${err.name}: ${err.message}` });
  } finally {
    button.disabled = false;
    linkButton();
  }
}

// ---------- home screen and sharing in ----------
let prompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; $('install').hidden = false; });
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').onclick = async () => { await prompt?.prompt(); prompt = null; $('install').hidden = true; };

const NOT_ARRIVED = 'The shared video did not arrive. Tap Choose clips and pick it here instead.';
const notArrived = (e) => report(NOT_ARRIVED, { stage: 'sharing in', error: e.message });
let held = false; // shared videos are waiting for the work to finish
const sent = []; // and so are these, from the RedGIFs button or dropped in
async function takeShared(search) {
  const asked = new URLSearchParams(search);
  const text = asked.get('link');
  const how = asked.get('shared');
  if (text) {
    const links = linksIn(text);
    if (links.some(isClip) || !links.some(isRedgifs)) { go('link'); $('link-url').value = links.find(isClip) || links[0] || ''; }
    await getLinks(text);
  } else if (how === '1' && busy) {
    held = true;
    say('Got it. It is added when this is finished.');
  } else if (how === '1') await takeFiles();
  else if (how) report(NOT_ARRIVED, { stage: 'sharing in', error: how });
}
async function takeFiles(stay = false) {
  const cache = await caches.open('shared-in');
  const files = [];
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    const blob = await res.blob();
    files.push(new File([blob], decodeURIComponent(res.headers.get('x-name') || 'clip.mp4'), { type: blob.type }));
    await cache.delete(req);
  }
  if (files.length) addFiles(files, stay);
  else report(NOT_ARRIVED, { stage: 'sharing in', error: 'empty' });
}

// ---------- start ----------
const missing = [
  ['VideoEncoder', 'video saving'], ['VideoDecoder', 'video reading'], ['OffscreenCanvas', 'drawing'],
].filter(([k]) => !(k in window));
if (missing.length) {
  report('This browser is missing something the page needs. Open it in an up-to-date Chrome.', { missing: missing.map(([, n]) => n).join(', '), secure: String(isSecureContext) });
}
startWorker();
refresh();
showPage();
if (flag.get()) {
  flag.set('');
  report('The page closed while it was working last time, so that clip was not finished. Android may have closed it to save memory. Close other apps, keep this page on screen, and try again. If it was a full-length video, choose it again and it carries on from where it was.', { error: 'page closed while working' });
}
if (pickFlag.get()) {
  pickFlag.set(false);
  report('Your phone closed the app while you were choosing a clip, so it did not arrive. Close other apps, then choose it again.', { error: 'page closed while choosing' });
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch((e) => console.warn('No offline support:', e));
}
{
  const { search } = location;
  if (/[?&](shared|link)=/.test(search)) {
    history.replaceState(history.state, '', './');
    // Until the page has finished opening, Chrome swaps pages instead of adding them, and going back from the next one would leave the app.
    const opened = document.readyState === 'complete' ? Promise.resolve() : new Promise((ok) => { addEventListener('load', () => setTimeout(ok), { once: true }); });
    opened.then(() => takeShared(search)).catch(notArrived);
  } else if ('caches' in window) { // shared before, but the app was closed before it got to them
    caches.open('shared-in').then(async (c) => { if ((await c.keys()).length) { await takeFiles(true); say('The clip you shared before is here now.'); } }).catch(() => {});
  }
}
// Clips from the RedGIFs button on a computer.
addEventListener('message', ({ source, origin, data }) => {
  if (source !== window || origin !== location.origin) return;
  if (data?.type === 'clip-cover-hello') postMessage({ type: 'clip-cover-ready' }, origin);
  if (data?.type !== 'clip-cover-clip' || !(data.file instanceof File)) return;
  if (busy) sent.push(data.file);
  else addFiles([data.file], true);
  say(busy ? 'A clip came in. It is added when this is finished.' : 'A clip came in from RedGIFs.');
  postMessage({ type: 'clip-cover-got' }, origin);
});

// ---------- dropping clips and folders in, on a computer ----------
const isVideo = (f) => f.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|mkv|3gp)$/i.test(f.name);
async function inside(entry) {
  if (entry.isFile) return [await new Promise((ok, no) => { entry.file(ok, no); })];
  const reader = entry.createReader();
  const all = [];
  for (;;) { // it gives 100 at a time
    const some = await new Promise((ok, no) => { reader.readEntries(ok, no); });
    if (!some.length) break;
    all.push(...some);
  }
  return (await Promise.all(all.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map(inside))).flat();
}
let over = 0;
const dragging = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', (e) => { if (dragging(e)) { over++; document.body.classList.add('drop'); } });
addEventListener('dragleave', (e) => { if (dragging(e) && --over <= 0) { over = 0; document.body.classList.remove('drop'); } });
addEventListener('dragover', (e) => { if (dragging(e)) e.preventDefault(); });
addEventListener('drop', async (e) => {
  if (!dragging(e)) return;
  e.preventDefault();
  over = 0;
  document.body.classList.remove('drop');
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  const plain = [...e.dataTransfer.files];
  try {
    const files = (entries.length ? (await Promise.all(entries.map(inside))).flat() : plain).filter(isVideo);
    if (!files.length) say('There are no videos in that.');
    else if (busy) { sent.push(...files); say('Got them. They are added when this is finished.'); } else addFiles(files);
  } catch (err) { report('Those files could not be opened. Click Choose clips and pick them there instead.', { stage: 'dropping in', error: `${err.name}: ${err.message}` }); }
});
$('save-all').onclick = async () => {
  for (const c of clips.filter((q) => q.out)) {
    c.body.querySelector('a[download]')?.click();
    await new Promise((r) => { setTimeout(r, 400); }); // Chrome drops some if they come at once
  }
};
document.body.classList.toggle('pc', !isPhone);
if (!isPhone) $('install').textContent = 'Install as an app';

// Shared while the app was open already. Only the app itself answers, not a page left open in Chrome.
navigator.serviceWorker?.addEventListener('message', async (e) => {
  if (e.data?.type !== 'shared') return;
  const [port] = e.ports;
  if (!matchMedia('(display-mode: standalone)').matches) { port.postMessage(false); return; }
  if (document.hidden) { // it is on its way to the screen
    await Promise.race([new Promise((ok) => { document.addEventListener('visibilitychange', ok, { once: true }); }), new Promise((ok) => { setTimeout(ok, 1000); })]);
  }
  port.postMessage(!document.hidden);
  if (!document.hidden) takeShared(e.data.search).catch(notArrived);
});
$('version').textContent = VERSION;

/** Moves to a newer version by itself, or offers it if clips are open. */
let checked = 0;
async function checkVersion() {
  checked = Date.now();
  let latest;
  try {
    const text = await (await fetch(`js/app.js?check=1`, { cache: 'no-store' })).text();
    latest = /VERSION = '([\d.]+)'/.exec(text)?.[1];
  } catch { return; } // offline
  if (!latest || latest === VERSION) return;
  // The site can hand out old files for a few minutes after a change, so try again, but never in a loop.
  const [was, when] = (sessionStorage.getItem('updated-to') || '').split(' ');
  const tried = was === latest && Date.now() - when < 120000;
  // Never while something is half typed.
  const typing = [...document.querySelectorAll('#fav-names, #fav-mood, #link-url')].some((n) => n.value);
  if (!busy && !picking && !clips.length && !tried && !typing && here() !== 'download') {
    sessionStorage.setItem('updated-to', `${latest} ${Date.now()}`);
    location.reload();
  } else {
    newer = true;
    refresh();
  }
}
$('update').onclick = () => location.reload();
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
addEventListener('hashchange', () => { if (Date.now() - checked > 60000 || here() === 'button') checkVersion(); });
checkVersion();
window.__clips = clips; // used by the automated tests
