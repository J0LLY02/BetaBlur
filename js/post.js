// Pure logic for getting a clip ready for RedGIFs: which tags, which Niches,
// and which day. Nothing here talks to RedGIFs. No browser features, so it can
// be unit tested.
import { NICHES } from './niches.js';

export const AUDIENCES = { s: 'Straight', g: 'Gay', l: 'Lesbian', t: 'Trans', b: 'Bisexual' };
/** Every name here is a tag RedGIFs already has. Theme first: it leads the list. */
export const GROUPS = {
  Theme: ['Beta', 'Tease', 'Femdom', 'Humiliation', 'SPH', 'Cuckold', 'Chastity', 'Gooning', 'JOI', 'Edging', 'Ruined Orgasm', 'Caption'],
  Who: ['Solo', 'Couple', 'Threesome', 'Amateur', 'Homemade'],
  Doing: ['Blowjob', 'Cowgirl', 'Doggystyle', 'Missionary', 'Anal', 'Masturbating', 'Fingering', 'Toys', 'Handjob', 'Facesitting', 'Kissing', 'Striptease', 'Lapdance', 'Dancing', 'Cumshot', 'Creampie'],
  Look: ['Blonde', 'Brunette', 'Redhead', 'Tattoo', 'Goth', 'Petite', 'Curvy', 'MILF', 'Big Tits', 'Small Tits', 'Big Ass', 'Feet'],
  Wearing: ['Lingerie', 'Stockings', 'Yoga Pants', 'Bikini', 'Cosplay', 'See Through Clothing', 'Non-nude'],
  Where: ['Shower', 'Outdoor', 'Public', 'POV'],
};
const THEMES = new Set(['Censored', ...GROUPS.Theme]);
export const MIN_TAGS = 3; // RedGIFs will not go on without three
export const MAX_NICHES = 5;
const MAX_TAGS = 10; // ours: more than this stops describing the clip

/** How each tag has done against your average, from views you typed in. 1 is average. */
export function learned(posts, now = Date.now()) {
  const seen = posts.filter((p) => p.posted && p.views > 0)
    .map((p) => ({ tags: p.tags, rate: Math.log1p(p.views / Math.max(1, ((p.viewsAt || now) - p.posted) / 864e5)) }));
  if (seen.length < 3) return {}; // too few to mean anything
  const mean = seen.reduce((a, p) => a + p.rate, 0) / seen.length;
  const sums = {};
  for (const p of seen) for (const t of p.tags) { (sums[t] ??= [0, 0])[0] += p.rate; sums[t][1]++; }
  // Pulled towards average until a tag has been used a few times.
  return Object.fromEntries(Object.entries(sums).map(([t, [s, n]]) => [t, (s + 3 * mean) / (n + 3) / mean]));
}

/**
 * chosen: tags the person tapped. covered: part ids hidden in the clip, empty
 * if nothing was. audience: a key of AUDIENCES.
 */
export function suggest({ chosen, covered = [], audience = 's', posts = [] }) {
  const boost = learned(posts);
  const order = ['Censored', ...Object.values(GROUPS).flat()];
  const all = [...(covered.length ? ['Censored'] : []), ...chosen.filter((t) => t !== 'Censored')];
  const rank = (t) => (t === 'Censored' ? 0 : THEMES.has(t) ? 1 : 2);
  const tags = [...new Set(all)]
    .sort((a, b) => rank(a) - rank(b) || (boost[b] ?? 1) - (boost[a] ?? 1) || order.indexOf(a) - order.indexOf(b))
    .slice(0, MAX_TAGS);
  const has = new Set([...tags, AUDIENCES[audience]]);
  const niches = NICHES.filter((n) => n.who.includes(audience) && !covered.includes(n.hidden) && !(n.hidden === 'any' && covered.length)).map((n) => {
    const fits = n.needs.filter((all) => all.every((t) => has.has(t)));
    if (!fits.length) return null;
    const need = fits.sort((a, b) => b.length - a.length)[0];
    const themed = need.filter((t) => THEMES.has(t)).length;
    const mine = need.reduce((a, t) => a + (boost[t] ?? 1), 0) / need.length;
    // A close match matters most, then your own results, then size, then room.
    const score = need.length * 2 + themed * 1.5 + (need.includes('Censored') ? 1.5 : 0) + (mine - 1) * 4
      + Math.log10(n.members) * 0.6 - Math.log10(1 + n.daily) * 0.3;
    return { slug: n.slug, name: n.name, members: n.members, score };
  }).filter(Boolean).sort((a, b) => b.score - a.score);
  return { tags, niches };
}

export function describe(tags) {
  const rest = tags.filter((t) => t !== 'Censored').slice(0, 4).map((t) => (/^[A-Z]{2,}/.test(t) ? t : t.toLowerCase()));
  const text = [tags.includes('Censored') ? 'censored' : '', rest.join(', ')].filter(Boolean).join(': ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

/**
 * Gives each waiting clip a day and the Niches that have room that day.
 * A clip waits until its best Niche is free. Posted clips use up their day.
 */
export function plan(posts, verified, now = new Date()) {
  const limit = verified ? { uploads: 100, each: 1, all: Infinity } : { uploads: 20, each: 3, all: 12 };
  const used = {};
  const day = (k) => (used[k] ??= { uploads: 0, all: 0, each: {} });
  const add = (k, slugs) => {
    const d = day(k);
    d.uploads++;
    d.all += slugs.length;
    for (const s of slugs) d.each[s] = (d.each[s] || 0) + 1;
  };
  for (const p of posts) if (p.posted) add(dayKey(p.posted), p.niches.map((n) => n.slug));
  const out = {};
  for (const p of posts) {
    if (p.posted) continue;
    for (let i = 0; ; i++) {
      const k = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i));
      const d = day(k);
      const free = p.niches.filter((n) => (d.each[n.slug] || 0) < limit.each);
      if (d.uploads >= limit.uploads || (p.niches.length && (free[0] !== p.niches[0] || d.all >= limit.all))) continue;
      const niches = free.slice(0, limit.all - d.all);
      add(k, niches.map((n) => n.slug));
      out[p.id] = { day: k, niches };
      break;
    }
  }
  return out;
}

/** Takes "name", "@name" or a profile link. An email address is not a username. */
export function username(text) {
  const t = text.trim().replace(/^(https?:\/\/)?(www\.)?redgifs\.com\/users\//i, '').replace(/[/?#].*$/, '').replace(/^@/, '');
  return /^[\w.-]{1,60}$/.test(t) ? t : '';
}
