// Getting a finished clip ready for RedGIFs, and the list of clips to post.
// It prepares; the person uploads and publishes. RedGIFs bans automated tools, so
// nothing here signs in, uploads or reads from the site. The list holds words only, on this device.
import { PARTS, inUse, isReverse } from './covers.js';
import { $, el, goBack, goHome, linkTo, onPage, refreshPage, say } from './pages.js';
import { CLIP_PRESETS, presetOn } from './presets.js';
import { AUDIENCES, GROUPS, MAX_NICHES, MIN_TAGS, dayKey, describe, plan, redditPost, subsFor, suggest, username, watchLink, xPost } from './post.js';

const SITE = 'https://www.redgifs.com';
const KEY = 'clip-cover-posts';
const state = { user: '', verified: false, audience: 's', posts: [] };
try { Object.assign(state, JSON.parse(localStorage.getItem(KEY))); } catch { /* first visit, or storage is off */ }
state.posts = (Array.isArray(state.posts) ? state.posts : []).filter((p) => p && typeof p.id === 'string' && Array.isArray(p.tags) && Array.isArray(p.niches)); // one damaged entry must not stop the app from opening
if (typeof state.user !== 'string') state.user = '';
if (!AUDIENCES[state.audience]) state.audience = 's';
const links = new Map(); // clip -> its button under the video
function save() {
  let kept = true;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { kept = false; }
  for (const [clip, link] of links) point(clip, link);
  $('posts-count').textContent = state.posts.filter((p) => !p.posted).length || '';
  if (!kept) say('Chrome could not save that. Its storage may be off or full.');
  return kept;
}
const postCalled = (id) => state.posts.find((p) => p.id === id);

async function copy(button, text) {
  const was = button.dataset.label ??= button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch { button.textContent = 'Could not copy'; }
  setTimeout(() => { button.textContent = was; }, 1200);
}
const now = (text) => el('span', { className: 'now', textContent: text });
const out = (href, textContent) => el('a', { className: 'row out', href, textContent, target: '_blank', rel: 'noopener noreferrer' });
const date = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
function when(day) {
  const t = new Date();
  if (day <= dayKey(t)) return 'Today';
  if (day === dayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1))) return 'Tomorrow';
  return new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

const soon = (day) => (/^To/.test(day) ? day.toLowerCase() : `on ${day}`);

// ---------- the button under a finished clip ----------
function point(clip, link) {
  const post = postCalled(clip.post);
  link.href = post ? linkTo('ready', post.id) : linkTo('post', clip.id);
  link.textContent = !post ? 'Get ready to post' : post.posted ? 'Posted' : 'On your list to post';
}
export function postLink(clip) {
  const link = el('a', { className: 'button quiet plain' });
  links.set(clip, link);
  point(clip, link);
  return link;
}
export const forgetPost = (clip) => { links.delete(clip); if (draft?.clip === clip) draft = null; };

// ---------- getting a clip ready ----------
let draft = null; // { clip, chosen, audience, picked, hidden }
const BAR_TAGS = { BNWO: ['BBC'], Beta: ['Beta'], Cuck: ['Cuckold'], Chastity: ['Chastity'], SPH: ['SPH'], Denied: ['Beta'], Plapping: ['Sissy'] };
/** What the app already knows about a clip. All of it shows on the page, to change. */
function start(clip) {
  const chosen = new Set();
  let hidden = [];
  if (clip.pmv) chosen.add('Censored');
  else {
    const used = inUse(clip.used);
    const reverse = isReverse(used);
    if (clip.result.covered || clip.full || reverse) {
      chosen.add('Censored');
      const ids = used.style === 'solid' ? PARTS.map((p) => p.id)
        : reverse ? PARTS.map((p) => p.id).filter((id) => !used.show[id.replace(/-c$/, '')])
          : Object.keys(used.parts).filter((id) => used.parts[id]);
      hidden = [...new Set(ids.map((id) => id.replace(/-c$/, '')))];
      if (used.style === 'black' && used.message) {
        const words = [...$('message').options].find((o) => o.value === used.message);
        for (const t of ['Caption', ...(BAR_TAGS[words?.parentElement.label] || [])]) chosen.add(t);
      }
    }
    if (presetOn(used, CLIP_PRESETS[0])) for (const t of ['TikTok', 'Dancing']) chosen.add(t);
    if (presetOn(used, CLIP_PRESETS[2])) for (const t of ['BBC', 'Blowjob']) chosen.add(t);
  }
  return { clip, chosen, hidden, audience: state.audience, picked: null };
}
const ideas = () => suggest({ chosen: [...draft.chosen], covered: draft.hidden, audience: draft.audience, posts: state.posts, pmv: !!draft.clip.pmv });
const few = (list) => (list.length > 2 ? `${list.slice(0, 2).join(', ')} +${list.length - 2}` : list.join(', '));

/** `clipCalled(id)` finds a clip. */
export function setUpPosts(clipCalled) {
  onPage('post', (id) => {
    const clip = clipCalled(id);
    if (!clip?.out) return false;
    if (draft?.clip !== clip) draft = start(clip);
    $('post-name').textContent = clip.out.name;
    const last = state.posts.at(-1);
    $('post-again').hidden = !last;
    $('post-again').onclick = () => {
      const before = { chosen: draft.chosen, audience: draft.audience, picked: draft.picked };
      const own = draft.chosen.has('Censored') ? ['Censored'] : [];
      draft.chosen = new Set([...own, ...last.tags.filter((t) => t !== 'Censored')]);
      draft.audience = last.audience;
      draft.picked = null;
      refreshPage('post');
      say('Same as last time. Change anything that is different.', () => { Object.assign(draft, before); refreshPage('post'); });
    };
    const row = (group, text) => el('a', { className: 'row', href: linkTo('tags', group) }, group, now(text));
    $('post-rows').replaceChildren(row('Audience', AUDIENCES[draft.audience]),
      ...Object.entries(GROUPS).map(([group, list]) => row(group, few(list.filter((t) => draft.chosen.has(t))))));
    const short = MIN_TAGS - draft.chosen.size;
    $('post-next').textContent = short > 0 ? `Pick ${short} more` : 'Next';
    $('post-next').toggleAttribute('aria-disabled', short > 0);
  });
  $('post-next').onclick = (e) => { if ($('post-next').hasAttribute('aria-disabled')) e.preventDefault(); };

  onPage('tags', (group) => {
    if (!draft || (group !== 'Audience' && !GROUPS[group])) return false;
    $('tags-list').replaceChildren(...(group === 'Audience'
      ? Object.entries(AUDIENCES).map(([key, name]) => {
        const b = el('button', { className: 'row' }, name, key === draft.audience && now('On'));
        b.onclick = () => { draft.audience = key; draft.picked = null; goBack(); };
        return b;
      })
      : GROUPS[group].map((t) => {
        const box = el('input', { type: 'checkbox', checked: draft.chosen.has(t) });
        box.onchange = () => { box.checked ? draft.chosen.add(t) : draft.chosen.delete(t); draft.picked = null; };
        return el('label', { className: 'row' }, el('span', { textContent: t }), box);
      })));
    return group;
  });

  onPage('niches', () => {
    if (!draft || draft.chosen.size < MIN_TAGS) return false;
    const { tags, niches } = ideas();
    const shown = niches.slice(0, 12);
    const on = draft.picked || new Set(shown.slice(0, MAX_NICHES).map((n) => n.slug));
    $('niches-list').replaceChildren(...shown.map((n) => {
      const box = el('input', { type: 'checkbox', checked: on.has(n.slug) });
      box.onchange = () => {
        if (box.checked && on.size >= MAX_NICHES) { box.checked = false; say(`RedGIFs allows ${MAX_NICHES}. Turn one off first.`); return; }
        box.checked ? on.add(n.slug) : on.delete(n.slug);
        draft.picked = on;
      };
      return el('label', { className: 'row' }, el('span', {}, n.name, el('small', { textContent: `${n.members.toLocaleString('en-GB')} members` })), box);
    }));
    $('niches-none').hidden = shown.length > 0;
    $('niches-hint').hidden = !shown.length;
    $('post-ok').checked = false;
    $('post-add').disabled = true;
    $('post-add').onclick = () => {
      const post = {
        id: `${Date.now()}`, name: draft.clip.out.name, audience: draft.audience, tags, text: describe(tags),
        niches: shown.filter((n) => on.has(n.slug)).map(({ slug, name }) => ({ slug, name })),
      };
      state.posts.push(post);
      state.audience = draft.audience;
      draft.clip.post = post.id;
      draft = null;
      const day = when(plan(state.posts, state.verified)[post.id].day);
      goHome();
      if (save()) say(`On your list. Post it ${soon(day)}. Save the clip too, if you haven't.`);
    };
  });
  $('post-ok').onchange = () => { $('post-add').disabled = !$('post-ok').checked; };
}

// ---------- the list ----------
onPage('posts', () => {
  const slots = plan(state.posts, state.verified);
  const waiting = state.posts.filter((p) => !p.posted).sort((a, b) => slots[a.id].day.localeCompare(slots[b.id].day));
  $('posts-list').replaceChildren(...waiting.map((p) => el('a', { className: 'row', href: linkTo('ready', p.id) }, el('span', { textContent: p.name }), now(when(slots[p.id].day)))));
  $('posts-none').hidden = waiting.length > 0;
  $('posts-hint').hidden = !waiting.length;
  $('posted-count').textContent = state.posts.length - waiting.length || '';
  $('mine-now').textContent = state.user;
});
onPage('posted', () => {
  const list = state.posts.filter((p) => p.posted).sort((a, b) => b.posted - a.posted);
  $('posted-none').hidden = list.length > 0;
  $('posted-hint').hidden = !list.length;
  $('posted-list').replaceChildren(...list.map((p) => el('a', { className: 'row', href: linkTo('ready', p.id) },
    el('span', {}, p.name, el('small', { textContent: date(p.posted) })), now(p.views ? `${p.views.toLocaleString('en-GB')} views` : ''))));
});

onPage('ready', (id) => {
  const p = postCalled(id);
  if (!p) return false;
  $('ready-name').textContent = p.name;
  $('ready-todo').hidden = !!p.posted;
  $('ready-done').hidden = !p.posted;
  $('ready-remove').onclick = () => {
    const at = state.posts.indexOf(p);
    state.posts.splice(at, 1);
    save();
    goBack();
    say('Taken off your list.', () => { state.posts.splice(at, 0, p); save(); refreshPage('posts'); refreshPage('posted'); });
  };
  if (p.posted) {
    $('ready-views').value = p.views ?? '';
    $('ready-views').onchange = () => { p.views = Math.max(0, Math.floor(Number($('ready-views').value) || 0)); p.viewsAt = Date.now(); save(); };
    $('ready-spread').href = linkTo('spread', p.id);
    $('ready-undo').onclick = () => { delete p.posted; delete p.views; delete p.viewsAt; save(); refreshPage('ready'); };
    return `Posted ${date(p.posted)}`;
  }
  const slot = plan(state.posts, state.verified)[p.id];
  const day = when(slot.day);
  $('ready-wait').hidden = day === 'Today';
  $('ready-who').textContent = AUDIENCES[p.audience];
  $('ready-tags').replaceChildren(...p.tags.map((t) => { const b = el('button', { className: 'chip', textContent: t }); b.onclick = () => copy(b, t); return b; }));
  $('ready-niches').replaceChildren(...slot.niches.map((n) => out(`${SITE}/niches/${n.slug}`, n.name)));
  $('ready-niches-step').hidden = !slot.niches.length;
  $('ready-words-step').hidden = !state.verified;
  $('ready-words').onclick = () => copy($('ready-words'), p.text);
  $('ready-posted').onclick = () => {
    p.posted = Date.now();
    p.niches = slot.niches;
    save();
    refreshPage('ready');
    scrollTo(0, 0);
  };
  return `Post ${soon(day)}`;
});

// ---------- Reddit and X ----------
onPage('spread', (id) => {
  const p = postCalled(id);
  if (!p?.posted) return false;
  $('spread-link').value = p.link || '';
  $('spread-title').value = p.title ?? p.text;
  const draw = () => {
    const title = p.title ?? p.text;
    const row = (name, href) => {
      const a = out(href, name);
      if (!p.link) { a.removeAttribute('href'); a.setAttribute('aria-disabled', ''); }
      return a;
    };
    $('spread-subs').replaceChildren(...subsFor(p.tags).map((s) => row(`r/${s}`, redditPost(s, p.link, title))), row('Another group', redditPost('', p.link, title)));
    $('spread-x').replaceChildren(row('New post on X', xPost(p.link, title)));
  };
  $('spread-link').oninput = () => {
    const typed = $('spread-link').value.trim();
    p.link = watchLink(typed);
    $('spread-bad').hidden = !typed || !!p.link;
    save();
    draw();
  };
  $('spread-title').oninput = () => { p.title = $('spread-title').value.trim(); save(); draw(); };
  $('spread-bad').hidden = true;
  draw();
});

// ---------- their profile ----------
onPage('mine', () => {
  $('mine-user').value = state.user;
  $('mine-verified').checked = state.verified;
  $('mine-bad').hidden = true;
  $('mine-open').hidden = !state.user;
  $('mine-open').href = state.user ? `${SITE}/users/${encodeURIComponent(state.user.toLowerCase())}` : SITE;
});
$('mine-user').onchange = () => {
  const typed = $('mine-user').value.trim();
  state.user = username(typed);
  save();
  refreshPage('mine');
  $('mine-bad').hidden = !typed || !!state.user;
};
$('mine-verified').onchange = () => { state.verified = $('mine-verified').checked; save(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshPage('posts'); }); // the day may have changed
save();
