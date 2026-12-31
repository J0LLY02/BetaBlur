// Checks getting a clip ready to post and the list of posts, run by browser.mjs with HOOK=tests/posting.mjs.
// Settings: {"style":"black","message":"NOT FOR BETAS","parts":{"face":true}}
import path from 'node:path';
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page, outDir }) => {
  const shot = (n) => page.screenshot({ path: path.join(outDir, `${n}.png`), fullPage: true });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const at = (p) => page.waitForFunction((q) => document.body.dataset.page === q, p);
  const open = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await at(h.split('/')[0]); };
  const row = (t) => page.locator('[data-page]:not(body):not([hidden]) .row', { hasText: t }).first();
  const posts = () => page.evaluate(() => JSON.parse(localStorage['clip-cover-posts']).posts);
  const get = page.locator('#clips').getByText('Get ready to post');

  await shot('post-0-card');
  await get.click(); await at('post');
  ok('knows what the app knows', /Censored, Beta \+1/.test(await page.textContent('#post-rows')), await page.textContent('#post-rows'));
  ok('nothing to repeat the first time', await page.isHidden('#post-again'));
  await row('Doing').click(); await at('tags');
  await row('Blowjob').click(); await row('Dancing').click();
  await shot('post-1-tags');
  await page.click('#back'); await at('post');
  ok('remembers what was picked', /Blowjob, Dancing/.test(await page.textContent('#post-rows')));
  await row('Audience').click(); await at('tags'); await row('Lesbian').click(); await at('post');
  ok('audience', /AudienceLesbian/.test(await page.textContent('#post-rows')));
  await row('Audience').click(); await at('tags'); await row('Straight').click(); await at('post');
  await shot('post-2');
  await page.click('#post-next'); await at('niches');
  const on = () => page.locator('#niches-list input:checked').count();
  ok('five Niches on', await on() === 5, await page.textContent('#niches-list'));
  await page.locator('#niches-list label:has(input:not(:checked))').first().click();
  ok('no sixth', await on() === 5 && /allows 5/.test(await page.textContent('#says')));
  ok('needs permission ticked', await page.isDisabled('#post-add'));
  await page.click('label:has(#post-ok)');
  await shot('post-3-niches');
  await page.click('#post-add'); await at('cover');
  ok('says when', /Post it today/.test(await page.textContent('#says')), await page.textContent('#says'));
  ok('its button changed', await page.getByText('On your list to post').count() === 1);

  await open('find');
  ok('counted', await page.textContent('#posts-count') === '1');
  await row('Clips to post').click(); await at('posts'); await shot('post-4-list');
  await page.locator('#posts-list a').click(); await at('ready');
  await page.locator('#ready-tags').getByText('Blowjob', { exact: true }).click();
  ok('a tag copies', await page.evaluate(() => navigator.clipboard.readText()) === 'Blowjob');
  await page.waitForTimeout(1300);
  await shot('post-5-ready');
  ok('no description unless verified', await page.isHidden('#ready-words-step'));
  await page.click('#ready-posted');
  await page.fill('#ready-views', '1200'); await page.locator('#ready-views').blur();
  ok('views kept', (await posts())[0].views === 1200);
  await shot('post-6-posted');

  await page.click('#ready-spread'); await at('spread');
  ok('no Reddit or X without a link', await page.locator('#spread-subs a[href], #spread-x a[href]').count() === 0);
  await page.fill('#spread-link', 'https://example.com/watch/a');
  ok('other links refused', await page.isVisible('#spread-bad') && await page.locator('#spread-subs a[href]').count() === 0);
  await page.fill('#spread-link', 'https://www.redgifs.com/watch/someclip?x=1');
  await page.fill('#spread-title', 'Not for you & me');
  const hrefs = await page.$$eval('#spread-subs a, #spread-x a', (a) => a.map((x) => x.href));
  ok('Reddit and X are filled in', hrefs.length > 2 && hrefs.every((h) => { const u = new URL(h); return /^(www\.reddit|x)\.com$/.test(u.host) && u.searchParams.get('url') === 'https://www.redgifs.com/watch/someclip' && (u.searchParams.get('title') || u.searchParams.get('text')) === 'Not for you & me'; }), hrefs.join(' '));
  await shot('post-7-spread');

  await open('mine');
  await page.fill('#mine-user', 'me@example.com'); await page.locator('#mine-user').blur();
  ok('email refused and not kept', await page.isVisible('#mine-bad') && !(await page.evaluate(() => localStorage['clip-cover-posts'])).includes('example.com'));
  await page.fill('#mine-user', '@some_name'); await page.locator('#mine-user').blur();
  ok('profile link', await page.getAttribute('#mine-open', 'href') === 'https://www.redgifs.com/users/some_name' && await page.isHidden('#mine-bad'));
  await shot('post-8-mine');

  // A second one, the quick way.
  await page.evaluate(() => { const c = window.__clips[0]; delete c.post; });
  const id = await page.evaluate(() => window.__clips[0].id);
  await open(`post/${id}`); await page.click('#post-again');
  ok('same as last time', /Blowjob, Dancing/.test(await page.textContent('#post-rows')));
  await page.click('#post-next'); await at('niches'); await page.click('label:has(#post-ok)'); await page.click('#post-add'); await at('cover');
  await page.reload(); await page.waitForFunction(() => document.body.dataset.ready === '1');
  await open('posts');
  ok('kept after closing', await page.locator('#posts-list a').count() === 1 && await page.textContent('#posted-count') === '1' && await page.textContent('#mine-now') === 'some_name');
  await page.locator('#posts-list a').click(); await at('ready');
  await page.click('#ready-remove'); await at('posts');
  ok('taken off', (await posts()).length === 1 && await page.isVisible('#posts-none'));
  await page.locator('#says button').click();
  ok('and put back', (await posts()).length === 2 && await page.locator('#posts-list a').count() === 1);
  ok('links to clips long gone do not break', await page.evaluate(async () => { location.hash = 'post/nope'; await new Promise((r) => setTimeout(r, 200)); return document.body.dataset.page; }) === 'cover');
};
