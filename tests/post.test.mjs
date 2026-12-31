import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS, dayKey, describe, learned, plan, suggest, username } from '../js/post.js';
import { NICHES } from '../js/niches.js';

const now = new Date(2026, 11, 30, 12);
const names = (r) => r.niches.map((n) => n.slug);
const post = (id, niches, more = {}) => ({ id, tags: [], niches: niches.map((slug) => ({ slug })), ...more });

test('a covered clip leads with Censored and goes to censored Niches', () => {
  const r = suggest({ chosen: ['Blonde', 'Blowjob', 'Beta'], covered: ['breasts'] });
  assert.deepEqual(r.tags, ['Censored', 'Beta', 'Blowjob', 'Blonde']);
  assert.ok(names(r).slice(0, 3).includes('censored') && names(r).slice(0, 3).includes('beta-safe-blowjobs'), names(r).join());
});
test('nothing covered means no Censored tag', () => {
  const r = suggest({ chosen: ['Solo', 'Tease', 'Lingerie'] });
  assert.ok(!r.tags.includes('Censored') && !names(r).includes('censored'));
});
test('a Niche about a covered part is left out', () => {
  assert.ok(names(suggest({ chosen: ['Big Tits'] })).includes('bigtits'));
  assert.ok(!names(suggest({ chosen: ['Big Tits'], covered: ['breasts'] })).includes('bigtits'));
});
test('Niches that ask for covered clips, and ones that refuse them', () => {
  const chosen = ['Tease', 'Amateur'];
  assert.ok(names(suggest({ chosen, covered: ['breasts'] })).includes('tease-and-denial'));
  assert.ok(!names(suggest({ chosen, covered: ['breasts'] })).includes('real-tease'));
  assert.ok(names(suggest({ chosen })).includes('real-tease') && !names(suggest({ chosen })).includes('tease-and-denial'));
});
test('audience is respected', () => {
  assert.ok(!names(suggest({ chosen: ['Blowjob'], audience: 'g' })).includes('blowjobs'));
  assert.ok(names(suggest({ chosen: ['Couple'], audience: 'g' })).includes('gay-couples'));
});
test('every Niche can be reached from the choices on screen', () => {
  const tags = new Set(['Censored', 'Gay', 'Trans', 'Lesbian', ...Object.values(GROUPS).flat()]);
  for (const n of NICHES) assert.ok(n.needs.some((a) => a.every((t) => tags.has(t))), n.slug);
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
test('verified: one a day in the same Niche', () => {
  const r = plan([post('a', ['censored', 'solo']), post('b', ['censored']), post('c', ['joi', 'solo'])], true, now);
  assert.deepEqual([r.a.day, r.b.day, r.c.day], ['2026-12-30', '2026-12-31', '2026-12-30']);
  assert.deepEqual(r.c.niches.map((n) => n.slug), ['joi']);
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
