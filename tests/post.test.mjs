import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS, dayKey, describe, learned, plan, redditPost, subsFor, suggest, username, watchLink, xPost } from '../js/post.js';
import { NICHES, SUBS } from '../js/niches.js';

const now = new Date(2026, 11, 30, 12);
const names = (r) => r.niches.map((n) => n.slug);
const post = (id, niches, more = {}) => ({ id, tags: [], niches: niches.map((slug) => ({ slug })), ...more });

test('a covered clip leads with Censored and goes to censored Niches', () => {
  const r = suggest({ chosen: ['Blonde', 'Blowjob', 'Beta', 'Censored'], covered: ['breasts'] });
  assert.deepEqual(r.tags, ['Censored', 'Beta', 'Blowjob', 'Blonde']);
  assert.ok(names(r).slice(0, 3).includes('censored') && names(r).slice(0, 3).includes('beta-safe-blowjobs'), names(r).join());
});
test('no Censored Niches without the tag', () => {
  const r = suggest({ chosen: ['Solo', 'Tease', 'Lingerie'] });
  assert.ok(!r.tags.includes('Censored') && !names(r).includes('censored'));
});
test('a Niche about a covered part is left out', () => {
  assert.ok(names(suggest({ chosen: ['Big Tits'] })).includes('bigtits'));
  assert.ok(!names(suggest({ chosen: ['Big Tits'], covered: ['breasts'] })).includes('bigtits'));
});
test('Niches that ask for covered clips, and ones that refuse them', () => {
  const chosen = ['Tease', 'Amateur'];
  const hid = suggest({ chosen: [...chosen, 'Censored'], covered: ['breasts'] });
  assert.ok(names(hid).includes('tease-and-denial') && !names(hid).includes('real-tease'));
  assert.ok(names(suggest({ chosen })).includes('real-tease') && !names(suggest({ chosen })).includes('tease-and-denial'));
});
test('audience is respected', () => {
  assert.ok(!names(suggest({ chosen: ['Blowjob'], audience: 'g' })).includes('blowjobs'));
  assert.ok(names(suggest({ chosen: ['Couple'], audience: 'g' })).includes('gay-couples'));
});
test('every Niche can be reached from the choices on screen', () => {
  const tags = new Set(['PMV', 'Gay', 'Trans', 'Lesbian', ...Object.values(GROUPS).flat()]);
  for (const n of NICHES) assert.ok(n.needs.some((a) => a.every((t) => tags.has(t))), n.slug);
  for (const n of SUBS) assert.ok(n.needs.some((a) => a.every((t) => tags.has(t))), n.name);
  assert.equal(new Set(NICHES.map((n) => n.slug)).size, NICHES.length);
});
test('views move tags up, but not on too little evidence', () => {
  const t0 = now.getTime() - 5 * 864e5;
  const p = (tags, views) => ({ tags, views, posted: t0, viewsAt: now.getTime() });
  const posts = [p(['Redhead'], 90000), p(['Redhead'], 80000), p(['Blonde'], 50), p(['Blonde'], 40)];
  assert.deepEqual(learned(posts.slice(0, 2)), {});
  assert.deepEqual(suggest({ chosen: ['Blonde', 'Redhead'] }).tags, ['Blonde', 'Redhead']);
  assert.deepEqual(suggest({ chosen: ['Blonde', 'Redhead'], posts }).tags, ['Redhead', 'Blonde']);
});
test('verified: quiet Niches less often than busy ones', () => {
  const four = (slug) => { const r = plan([1, 2, 3, 4].map((i) => post(i, [slug])), true, now); return [1, 2, 3, 4].filter((i) => r[i].day === '2026-12-30').length; };
  assert.deepEqual([four('cuckcaptions'), four('censored'), four('blowjobs')], [1, 2, 4]);
});
test('not verified: 3 in a Niche and 12 in all, counting what is posted', () => {
  const five = ['v', 'w', 'x', 'y', 'z'];
  const r = plan([post('done', five, { posted: now.getTime() }), post('a', five), post('b', five), post('c', five)], false, now);
  assert.deepEqual([r.a.day, r.b.day, r.c.day], ['2026-12-30', '2026-12-30', '2026-12-31']);
  assert.equal(r.b.niches.length, 2);
  const same = plan([1, 2, 3, 4].map((i) => post(i, ['censored'])), false, now);
  assert.equal(same[4].day, '2026-12-31');
});
test('uploads a day, and clips with no Niche', () => {
  const r = plan(Array.from({ length: 21 }, (_, i) => post(`p${i}`, [])), false, now);
  assert.equal(r.p19.day, '2026-12-30');
  assert.equal(r.p20.day, '2026-12-31');
  assert.equal(dayKey(now), '2026-12-30');
});
test('usernames', () => {
  assert.equal(username(' @some_name '), 'some_name');
  assert.equal(username('https://www.redgifs.com/users/some_name?x=1'), 'some_name');
  assert.equal(username('me@example.com'), '');
  assert.equal(username('javascript:x'), '');
});
test('description', () => assert.equal(describe(['Censored', 'Beta', 'SPH', 'Blonde']), 'Censored: beta, SPH, blonde'));
test('BBC and sissy clips get their own Niches', () => {
  assert.ok(names(suggest({ chosen: ['Censored', 'BBC', 'Blowjob'], covered: ['breasts'] })).slice(0, 5).includes('bbc-blowjob'));
  assert.ok(names(suggest({ chosen: ['BBC', 'Sissy'], audience: 't' })).includes('bbc-sissy'));
  assert.ok(!names(suggest({ chosen: ['Dancing'] })).includes('pmv-clips') && names(suggest({ chosen: ['Dancing'], pmv: true })).includes('pmv-clips'));
  assert.ok(!suggest({ chosen: ['Dancing'], pmv: true }).tags.includes('PMV'));
});
test('only a clip on RedGIFs goes to Reddit and X', () => {
  assert.equal(watchLink('look https://www.redgifs.com/watch/SomeClip?utm=1#x'), 'https://www.redgifs.com/watch/someclip');
  assert.equal(watchLink('https://v3.redgifs.com/watch/someclip'), 'https://www.redgifs.com/watch/someclip');
  for (const bad of ['', 'someclip', 'https://www.redgifs.com/users/me', 'https://redgifs.com.example.com/watch/a', 'javascript:alert(1)', 'https://example.com/watch/a']) assert.equal(watchLink(bad), '', bad);
});
test('posts are filled in', () => {
  const link = 'https://www.redgifs.com/watch/a';
  const r = new URL(redditPost('CensoredFetish', link, 'A & B?'));
  assert.deepEqual([r.host, r.pathname, r.searchParams.get('url'), r.searchParams.get('title')], ['www.reddit.com', '/r/CensoredFetish/submit', link, 'A & B?']);
  const x = new URL(xPost(link, 'A & B?'));
  assert.deepEqual([x.host, x.pathname, x.searchParams.get('url'), x.searchParams.get('text')], ['x.com', '/intent/tweet', link, 'A & B?']);
});
test('groups on Reddit, closest first', () => {
  assert.equal(subsFor(['Censored', 'Beta'])[0], 'BetaSafeHeaven');
  assert.deepEqual(subsFor(['Blonde']), []);
  assert.ok(subsFor([...GROUPS.Theme]).length === 5);
});
