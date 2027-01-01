// Moves between pages. Each page is a link like #style, so the phone's back button works.
export const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return n;
};
export const linkTo = (name, about = '') => `#${name === 'cover' ? '' : name}${about ? `/${encodeURIComponent(about)}` : ''}`;

const pages = Object.fromEntries([...document.querySelectorAll('[data-page]')].map((p) => [p.dataset.page, p]));
const opening = {}; // page -> what to do as it opens
const leaving = {};
const spots = {}; // how far down each page was
const trail = []; // names of the pages behind this one, by place in the history
let now = { name: '', about: '' };
let said = Infinity; // when the message at the bottom came
let opened = 0; // pages opened, not counting going back

/**
 * `open(about)` runs each time the page is shown. It may return a title, or
 * false if there is nothing to show, which goes to the page above instead.
 */
export function onPage(name, open, leave) { opening[name] = open; if (leave) leaving[name] = leave; }
export const here = () => now.name;

function read() {
  const [name, ...rest] = location.hash.slice(1).split('/');
  let about = '';
  try { about = decodeURIComponent(rest.join('/')); } catch { /* a broken link */ }
  return { name: name || 'cover', about };
}
export function showPage() {
  const to = read();
  const page = pages[to.name];
  if (now.name) {
    spots[now.name] = scrollY;
    if (now.name !== to.name || now.about !== to.about) leaving[now.name]?.();
  }
  const title = page ? opening[to.name]?.(to.about) : false;
  if (title === false) { now = { name: '', about: '' }; location.replace(linkTo(to.about && page?.dataset.clip !== undefined ? 'cover' : page?.dataset.up || 'cover')); return; }
  const back = history.state?.n !== undefined;
  if (!back) opened++;
  if (!back) history.replaceState({ n: now.name ? trail.length : 0 }, '');
  trail.length = history.state.n;
  trail.push(to.name);
  now = to;
  document.body.dataset.page = to.name;
  for (const [name, p] of Object.entries(pages)) p.hidden = name !== to.name;
  $('title').textContent = title || page.dataset.title;
  $('back').hidden = !page.dataset.up;
  for (const n of document.querySelectorAll('[data-on]')) n.hidden = n.dataset.on !== to.name;
  let tab = to.about && page.dataset.clip !== undefined ? 'cover' : to.name; // the tab it is under: on a computer they always show
  while (pages[tab].dataset.up) tab = pages[tab].dataset.up;
  for (const a of document.querySelectorAll('#tabs a')) a.toggleAttribute('aria-current', a.hash === linkTo(tab) || (tab === 'cover' && !a.hash));
  if (Date.now() - said > 1500) say(''); // it was about the page before
  scrollTo(0, back ? spots[to.name] || 0 : 0);
}
/** Runs the opening step again, after something on the page changed. */
export function refreshPage(name) {
  if (now.name !== name) return;
  const title = opening[name]?.(now.about);
  if (title) $('title').textContent = title;
}
export const go = (name, about) => { location.hash = linkTo(name, about); };
/** Shows another page in this one's place in the history. Forget this one, or going back later would leave the app. */
const swap = (hash) => { trail.pop(); location.replace(hash); };
/** Back to the page before, or the one above if the app was opened here. */
export function goBack() {
  const { up, clip } = pages[now.name].dataset;
  // A site shown inside the app has its own steps in the history, so do not count on it.
  if (trail.length > 1 && now.name !== 'download') history.back();
  else if (up) swap(now.about && clip !== undefined ? linkTo('clip', now.about) : linkTo(up));
}
/** Back to the page with the clips, without leaving the ones in between behind. */
export function goHome() {
  if (now.name === 'cover') return;
  const at = trail.lastIndexOf('cover');
  if (at >= 0) history.go(at - (trail.length - 1));
  // The downloader's site adds steps of its own, so this may stop short. Finish the job, unless another page was opened meanwhile.
  const before = opened;
  setTimeout(() => { if (opened === before && now.name !== 'cover') swap('#'); }, at >= 0 ? 300 : 0);
}
$('back').onclick = goBack;
addEventListener('hashchange', showPage);

// ---------- short messages at the bottom ----------
let timer = 0;
/** `undo`: what to do if they change their mind. `stay`: until something else is said. */
export function say(text, undo, stay = false) {
  clearTimeout(timer);
  $('says').replaceChildren();
  said = text && !stay ? Date.now() : Infinity;
  if (!text) return;
  $('says').append(el('span', { textContent: text }));
  if (undo) {
    const b = el('button', { textContent: 'Undo' });
    b.onclick = () => { say(''); undo(); };
    $('says').append(b);
  }
  if (!stay) timer = setTimeout(() => say(''), undo ? 12000 : 6000);
}
