// The "Get ready to post" form and the RedGIFs list. It prepares; the person
// uploads and publishes. RedGIFs bans automated tools, so nothing here signs
// in, uploads or reads from the site. The list holds words only, on this phone.
import { AUDIENCES, GROUPS, MAX_NICHES, MIN_TAGS, dayKey, describe, plan, suggest, username } from './post.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k !== null));
  return n;
};
const link = (href, textContent, className = '') => el('a', { href, textContent, className, target: '_blank', rel: 'noopener noreferrer' });
const SITE = 'https://www.redgifs.com';

const KEY = 'clip-cover-posts';
const state = { user: '', verified: false, audience: 's', posts: [] };
try { Object.assign(state, JSON.parse(localStorage.getItem(KEY))); } catch { /* first visit, or storage is off */ }
if (!Array.isArray(state.posts)) state.posts = [];
function save() {
  let kept = true;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { kept = false; }
  $('posts-lost').hidden = kept;
  draw();
}

async function copy(button, text) {
  const was = button.dataset.label ??= button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch { button.textContent = 'Could not copy'; }
  setTimeout(() => { button.textContent = was; }, 1200);
}

const chip = (text, on, change) => {
  const box = el('input', { type: 'checkbox', checked: on });
  box.onchange = () => change(box.checked, box);
  return el('label', { className: 'chip' }, box, el('span', { textContent: text }));
};

/** The button and form under a finished clip. `used` is the settings it was made with. */
export function postForm({ name, used, covered }) {
  const holder = el('div', { className: 'post-form' });
  const open = el('button', { className: 'quiet', textContent: 'Get ready to post' });
  holder.append(open);
  open.onclick = () => {
    const hidden = covered ? Object.keys(used.parts).filter((p) => used.parts[p]).map((p) => p.replace(/-c$/, '')) : [];
    const betaBar = covered && used.style === 'black' && /beta|pussy free|not for you|denied/i.test(used.message);
    const chosen = new Set(betaBar ? ['Beta'] : []);
    let audience = state.audience;
    let touched = false; // the description was edited by hand
    let picked = null; // Niches picked by hand, or null to follow the suggestions
    let now;

    const who = el('select', { ariaLabel: 'Audience' }, ...Object.entries(AUDIENCES).map(([value, textContent]) => el('option', { value, textContent })));
    who.value = audience;
    who.onchange = () => { audience = who.value; picked = null; update(); };
    const tags = el('p', { className: 'tags-now' });
    const niches = el('div', { className: 'chips' });
    const text = el('input', { type: 'text', maxLength: 200, ariaLabel: 'Description' });
    text.oninput = () => { touched = true; };
    const rights = el('input', { type: 'checkbox' });
    rights.onchange = () => update();
    const add = el('button', { className: 'button', textContent: 'Add to RedGIFs list' });
    const hint = el('p', { className: 'hint' });

    function update() {
      now = suggest({ chosen: [...chosen], covered: hidden, audience, posts: state.posts });
      const shown = now.niches.slice(0, 12);
      const on = new Set(shown.filter((n, i) => (picked ? picked.has(n.slug) : i < MAX_NICHES)).map((n) => n.slug));
      tags.textContent = now.tags.length ? now.tags.join(', ') : 'None yet';
      niches.replaceChildren(...shown.map((n) => chip(n.name, on.has(n.slug), (yes, box) => {
        if (yes && on.size >= MAX_NICHES) { box.checked = false; hint.textContent = `RedGIFs allows ${MAX_NICHES} Niches a clip. Take one off first.`; return; }
        picked = on;
        yes ? on.add(n.slug) : on.delete(n.slug);
      })));
      if (!shown.length) niches.append(el('p', { className: 'hint', textContent: 'Pick what is in the clip to see Niches.' }));
      now.on = on;
      if (!touched) text.value = describe(now.tags);
      const short = MIN_TAGS - now.tags.length;
      add.disabled = short > 0 || !rights.checked;
      hint.textContent = short > 0 ? `RedGIFs needs at least ${MIN_TAGS} tags. Pick ${short} more.`
        : rights.checked ? '' : 'Tick the box above to add this clip.';
    }
    add.onclick = () => {
      state.audience = audience;
      state.posts.push({
        id: `${Date.now()}`, name, audience, tags: now.tags, text: text.value.trim(),
        niches: now.niches.filter((n) => now.on.has(n.slug)).map(({ slug, name: title }) => ({ slug, name: title })),
      });
      save();
      $('posting').open = true;
      holder.replaceChildren(el('p', { className: 'check', textContent: 'Added to your RedGIFs list below. Tap Save above too, so the clip is on your phone.' }), open);
      open.textContent = 'Get ready to post again';
    };
    const area = (title, ...kids) => el('fieldset', {}, el('legend', { textContent: title }), ...kids);
    holder.replaceChildren(
      area('Audience', who),
      ...Object.entries(GROUPS).map(([title, list]) => area(title, el('div', { className: 'chips' },
        ...list.map((t) => chip(t, chosen.has(t), (yes) => { yes ? chosen.add(t) : chosen.delete(t); picked = null; update(); }))))),
      area('Tags, best first', tags),
      area(`Niches, best first (up to ${MAX_NICHES})`, niches),
      state.verified ? area('Description', text) : '',
      el('label', { className: 'tick' }, rights, el('span', { textContent: 'I made this or have permission to post it, and everyone in it is 18 or over and agreed to it being posted' })),
      hint, add,
    );
    update();
  };
  return holder;
}

function when(day) {
  const today = new Date();
  if (day <= dayKey(today)) return 'Post today';
  if (day === dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1))) return 'Post tomorrow';
  return `Post on ${new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`;
}

function card(p, slot) {
  const remove = el('button', { className: 'quiet', textContent: 'Remove' });
  remove.onclick = () => { state.posts.splice(state.posts.indexOf(p), 1); save(); };
  const top = (status) => el('div', { className: 'clip-top' }, el('div', {}, el('strong', { textContent: p.name }), el('p', { className: 'status', textContent: status })), remove);
  if (p.posted) {
    const views = el('input', { type: 'number', min: 0, inputMode: 'numeric', value: p.views ?? '' });
    views.onchange = () => { p.views = Math.max(0, Math.floor(Number(views.value) || 0)); p.viewsAt = Date.now(); save(); };
    const undo = el('button', { className: 'quiet', textContent: 'Not posted' });
    undo.onclick = () => { delete p.posted; delete p.views; delete p.viewsAt; save(); };
    return el('li', {}, top(`Posted ${new Date(p.posted).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`),
      el('div', { className: 'clip-body' }, el('label', { className: 'views' }, el('span', { textContent: 'Views so far' }), views), undo));
  }
  const today = slot.day <= dayKey(new Date());
  const tag = (t) => { const b = el('button', { className: 'copy', textContent: t }); b.onclick = () => copy(b, t); return b; };
  const words = el('button', { className: 'quiet', textContent: 'Copy description' });
  words.onclick = () => copy(words, p.text);
  const done = el('button', { className: 'button', textContent: 'Posted' });
  done.onclick = () => { p.posted = Date.now(); p.niches = slot.niches; save(); };
  return el('li', {}, top(when(slot.day)), el('div', { className: 'clip-body' },
    el('p', { className: 'check', textContent: `Audience: ${AUDIENCES[p.audience]}. Tap a tag to copy it.` }),
    el('div', { className: 'chips' }, ...p.tags.map(tag)),
    slot.niches.length ? el('p', { className: 'niches' }, 'Niches: ', ...slot.niches.flatMap((n, i) => [i ? ', ' : '', link(`${SITE}/niches/${n.slug}`, n.name)])) : null,
    state.verified && p.text ? words : null,
    today ? el('div', { className: 'actions' }, link(`${SITE}/`, 'Open RedGIFs', 'button'), done) : null));
}

function draw() {
  const slots = plan(state.posts, state.verified);
  const waiting = state.posts.filter((p) => !p.posted).sort((a, b) => slots[a.id].day.localeCompare(slots[b.id].day));
  const posted = state.posts.filter((p) => p.posted).sort((a, b) => b.posted - a.posted);
  $('posts').replaceChildren(...waiting.map((p) => card(p, slots[p.id])));
  $('posted').replaceChildren(...posted.map((p) => card(p)));
  $('posted-box').hidden = !posted.length;
  $('posts-help').hidden = !waiting.length;
  $('posting-title').textContent = waiting.length ? `RedGIFs (${waiting.length} to post)` : 'RedGIFs';
  $('rg-verified').checked = state.verified;
  $('rg-profile').hidden = !state.user;
  $('rg-profile').href = state.user ? `${SITE}/users/${encodeURIComponent(state.user)}` : SITE;
}

$('rg-user').value = state.user;
$('rg-user').onchange = () => {
  const typed = $('rg-user').value.trim();
  state.user = username(typed);
  $('rg-user').value = state.user;
  $('rg-user-hint').hidden = !typed || !!state.user;
  save();
};
$('rg-verified').onchange = () => { state.verified = $('rg-verified').checked; save(); };
document.addEventListener('visibilitychange', () => { // the day may have changed
  if (!document.hidden && !$('posting').contains(document.activeElement)) draw();
});
draw();
