// The favourites list. It is kept in this browser only and never sent anywhere.
import { $, el, goBack, linkTo, onPage, refreshPage, say } from './pages.js';

const KEY = 'clip-cover-favourites';
const slug = (name) => encodeURIComponent(name.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, ''));
export const FIND = {
  RedGIFs: (n) => `https://www.redgifs.com/gifs/${slug(n)}`,
  PMVHaven: (n) => `https://pmvhaven.com/search?q=${encodeURIComponent(n)}`,
  HypnoTube: (n) => `https://hypnotube.com/search/videos/${slug(n)}/`,
};
const same = (a, b) => slug(a).replaceAll('-', '') === slug(b).replaceAll('-', '');
const safeLink = (v) => { try { const u = new URL(v); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };

/** Reads pasted text: names split by commas or lines, each with a link after it if wanted. */
export function readNames(text) {
  const out = [];
  for (const bit of text.split(/[,\n]+/)) {
    const link = safeLink(bit.match(/https?:\/\/\S+/)?.[0] || '');
    const name = bit.replace(/https?:\/\/\S+/, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (slug(name) && !out.some((o) => same(o.name, name))) out.push({ name, link });
  }
  return out;
}
/** Makes anything read from storage or a backup file safe to show. */
export function tidy(list) {
  const out = [];
  for (const f of Array.isArray(list) ? list : []) {
    const name = String(f?.name ?? '').trim().slice(0, 60);
    if (!slug(name) || out.some((o) => same(o.name, name))) continue;
    out.push({
      name,
      link: safeLink(f.link),
      stars: Math.max(0, Math.min(5, Math.round(Number(f.stars)) || 0)),
      tags: [...new Set((Array.isArray(f.tags) ? f.tags : []).map((t) => String(t).trim().toLowerCase().slice(0, 30)).filter(Boolean))],
    });
  }
  return out;
}
/** RedGIFs downloads are named after whoever posted them: name_threewordsjoined. */
export function posterOf(fileName) {
  return fileName.match(/^([a-z0-9][a-z0-9-]{2,30})_[a-z]{12,}(?=[_.\s(-]|$)/i)?.[1] || null;
}

let list = [];
try { list = tidy(JSON.parse(localStorage.getItem(KEY))); } catch { /* none yet */ }

function save() {
  say(''); // an old Undo would take this change back too
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { say('This could not be saved. Free up some storage, then try again.'); }
}
function draw() { for (const p of ['favourites', 'people', 'person', 'backup']) refreshPage(p); }
/** Puts the list back to how it was. */
const backTo = (before) => () => { list = before; save(); draw(); };

export const isFavourite = (name) => list.some((f) => same(f.name, name));
/** Adds people, and puts `moods` on all of them, also those already there. */
export function addFavourites(found, moods = []) {
  const fresh = found.filter((f) => !isFavourite(f.name));
  list = tidy([...list, ...fresh].map((f) => (found.some((o) => same(o.name, f.name)) ? { ...f, tags: [...(f.tags || []), ...moods] } : f)));
  save();
  navigator.storage?.persist?.().catch(() => {}); // ask Chrome not to clear it to save space
  draw();
  return fresh.length;
}

// ---------- the board of moods ----------
const allMoods = () => [...new Set(list.flatMap((f) => f.tags))].sort();
onPage('favourites', () => {
  const tile = (name, n, mood) => el('a', { className: 'tile', href: linkTo('people', mood) }, el('strong', { textContent: name }), el('span', { textContent: n }));
  $('fav-tags').replaceChildren(...(list.length ? [tile('Everyone', list.length, '')] : []),
    ...allMoods().map((t) => tile(t, list.filter((f) => f.tags.includes(t)).length, t)));
  $('fav-none').hidden = list.length > 0;
});

// ---------- the people in one mood ----------
onPage('people', (mood) => {
  const shown = list.filter((f) => !mood || f.tags.includes(mood))
    .sort((a, b) => b.stars - a.stars || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  if (!shown.length) return false;
  $('fav-list').replaceChildren(...shown.map((f) => el('a', { className: 'row', href: linkTo('person', f.name) },
    el('strong', { textContent: f.name }), f.stars ? el('span', { className: 'now', textContent: '★'.repeat(f.stars), ariaLabel: `${f.stars} stars` }) : null)));
  return mood || 'Everyone';
});

// ---------- one person ----------
onPage('person', (name) => {
  const f = list.find((o) => same(o.name, name));
  if (!f) return false;
  const stars = el('div', { className: 'stars' });
  for (let i = 1; i <= 5; i++) {
    const b = el('button', { textContent: i <= f.stars ? '★' : '☆', ariaLabel: `${i} star${i > 1 ? 's' : ''}` });
    b.onclick = () => { f.stars = f.stars === i ? 0 : i; save(); draw(); };
    stars.append(b);
  }
  const go = (text, href) => el('a', { className: 'row out', textContent: text, href, target: '_blank', rel: 'noopener noreferrer' });
  const tags = el('input', { type: 'text', value: f.tags.join(', '), placeholder: 'locked, pmv', autocapitalize: 'none' });
  tags.onchange = () => { f.tags = tidy([{ ...f, tags: tags.value.split(',') }])[0].tags; tags.value = f.tags.join(', '); save(); };
  const link = el('input', { type: 'url', value: f.link, placeholder: 'https://…' });
  link.onchange = () => { f.link = safeLink(link.value.trim()); link.value = f.link; save(); draw(); };
  const gone = el('button', { className: 'row danger', textContent: 'Remove' });
  gone.onclick = () => {
    const before = structuredClone(list);
    list.splice(list.indexOf(f), 1);
    save();
    goBack();
    say(`${f.name} removed.`, backTo(before));
  };
  $('fav-person').replaceChildren(stars,
    el('div', { className: 'rows' }, f.link ? go('Their page', f.link) : null, ...Object.entries(FIND).map(([site, at]) => go(site, at(f.name)))),
    el('label', { className: 'field' }, 'Moods, with commas between', tags), el('label', { className: 'field' }, 'Link to their page', link),
    el('div', { className: 'rows' }, gone));
  return f.name;
});

// ---------- adding ----------
onPage('new', () => { $('fav-moods').replaceChildren(...allMoods().map((t) => el('option', { value: t }))); });
$('fav-add').onsubmit = (e) => {
  e.preventDefault();
  const found = readNames($('fav-names').value);
  if (!found.length) { say('Type at least one name.'); return; }
  const [{ tags: moods }] = tidy([{ name: 'x', tags: $('fav-mood').value.split(',') }]);
  const before = structuredClone(list);
  const n = addFavourites(found, moods);
  $('fav-names').value = '';
  $('fav-mood').value = '';
  goBack();
  const all = found.length > 1 ? `All ${found.length} are` : `${found[0].name} is`;
  say(`${n} added${n < found.length ? `, ${found.length - n} already there` : ''}.${moods.length ? ` ${all} in ${moods.join(', ')}.` : ''}`, backTo(before));
};

// ---------- backup ----------
onPage('backup', () => { $('fav-backup').disabled = !list.length; });
$('fav-backup').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(list, null, 1)], { type: 'application/json' }));
  el('a', { href: url, download: 'betablur-favourites.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  say('Backup saved to your Downloads.');
};
$('fav-restore').onchange = async (e) => {
  const [file] = e.target.files;
  e.target.value = '';
  if (!file) return;
  try {
    const found = tidy(JSON.parse(await file.text()));
    if (!found.length) throw new Error('empty');
    say(`${addFavourites(found)} brought back.`);
  } catch { say('That file is not a favourites backup.'); }
};
