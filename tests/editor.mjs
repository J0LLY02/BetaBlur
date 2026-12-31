// The drawing tools, run by browser.mjs with HOOK=tests/editor.mjs on one clip.
// SHOW='{"at":0.2,"loop":[[x,y]...],"tap":[x,y]}' says where to draw.
import path from 'node:path';
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page, outDir, base }) => {
  const { at, loop, tap } = JSON.parse(process.env.SHOW);
  const idle = () => page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 100000 });
  const open = async () => {
    await page.locator('li .more').first().click();
  await page.getByText('Add or remove covers').first().click();
    await page.waitForFunction(() => document.querySelector('#edit-video').readyState >= 2);
    await page.evaluate((t) => { document.querySelector('#edit-video').currentTime = t; }, at);
    await page.waitForFunction((t) => { const v = document.querySelector('#edit-video'); return !v.seeking && Math.abs(v.currentTime - t) < 0.01; }, at);
  };
  const ready = () => page.waitForFunction(() => !/Finding|Following/.test(document.querySelector('#edit-hint').textContent), null, { timeout: 60000 });
  const draw = async (pts) => {
    const r = await page.locator('#overlay').boundingBox();
    const p = pts.map(([x, y]) => [r.x + r.width * x, r.y + r.height * y]);
    await page.mouse.move(...p[0]);
    await page.mouse.down();
    for (const q of p.slice(1)) await page.mouse.move(...q);
    await page.mouse.up();
    await page.waitForTimeout(50);
    const t = Date.now();
    await ready();
    return Date.now() - t;
  };
  const save = async (name) => {
    const t = Date.now();
    await page.click('#edit-save');
    await idle();
    const [d] = await Promise.all([page.waitForEvent('download'), page.locator('a[download]').first().click()]);
    await d.saveAs(path.join(outDir, `${name}.mp4`));
    return `${((Date.now() - t) / 1000).toFixed(1)}s`;
  };
  await open();
  const ms = await draw(loop);
  await page.screenshot({ path: path.join(outDir, 'edit-cover.png') });
  ok('draw makes a shape', await page.isVisible('#edit-part') && await page.locator('#editor .chip').count() === 1, `${ms}ms ${await page.textContent('#edit-hint')}`);
  ok('it is followed before the clip is made', await page.evaluate(() => !document.querySelector('#edit-part').disabled));
  const took = await save('drawn');
  const m = await page.evaluate(() => { const c = window.__clips[0]; return { n: c.manual[0].path?.length, from: c.manual[0].path?.[0].t, to: c.manual[0].path?.at(-1).t, end: c.info.duration }; });
  ok('the shape was followed', m.n > 3 && m.to > m.end - 0.2 && m.from < 0.1, `${JSON.stringify(m)} export ${took}`);
  await open();
  await page.locator('#editor .chip').first().click();
  await page.click('#edit-remove');
  await page.click('[data-mode=uncover]');
  await page.click('[data-tool=tap]');
  const tapMs = await draw([tap]);
  await page.screenshot({ path: path.join(outDir, 'edit-uncover.png') });
  ok('tap makes a shape', await page.locator('#editor .chip').count() === 1, `${tapMs}ms ${await page.textContent('#edit-hint')}`);
  await save('uncovered');

  // Pasting links. The site is made up; the answers are what real ones give.
  await page.context().route('https://video.test/**', (r) => {
    const u = r.request().url();
    if (u.includes('blocked')) return r.abort(); // looks the same to the page as a site that refuses
    const h = { 'access-control-allow-origin': '*' };
    if (u.includes('page')) return r.fulfill({ body: '<html>', contentType: 'text/html', headers: h });
    return r.fulfill({ path: process.env.CLIP, contentType: 'video/mp4', headers: h });
  });
  await page.click('#tabs a:text-is("Find")');
  await page.click('a.row[href="#link"]');
  const paste = async (u) => {
    if (!(await page.isVisible('#link-url'))) await page.goto(`${base}#link`);
    await page.fill('#link-url', u);
    await page.click('#link-get');
    await page.waitForFunction(() => !document.querySelector('#link-get').disabled);
    return page.evaluate(() => ({ clips: window.__clips.length, alert: [...document.querySelectorAll('#alerts .alert p')].map((p) => p.textContent).join('|') }));
  };
  ok('link that is blocked', /does not let other apps/.test((await paste('https://video.test/blocked.mp4')).alert));
  ok('link to a page', /opens a web page/.test((await paste('https://video.test/page')).alert));
  await page.context().route(/redgifs\.com/, (r) => r.fulfill({ contentType: 'text/html', body: `<h1>${new URL(r.request().url()).host}</h1>` }));
  await paste('https://www.redgifs.com/watch/x');
  await page.waitForFunction(() => document.body.dataset.page === 'download');
  ok('redgifs link', (await page.getAttribute('#frames iframe', 'src')).endsWith(`?urls=${encodeURIComponent('https://www.redgifs.com/watch/x')}`));
  await page.click('#back');
  await page.waitForFunction(() => document.body.dataset.page === 'find');
  ok('pmvhaven link', /tap its download button/.test((await paste('https://pmvhaven.com/video/x')).alert));
  ok('hypnotube link', /settings icon/.test((await paste('https://hypnotube.com/video/x.html')).alert));
  ok('link to a video', (await paste('https://video.test/my%20clip.mp4')).clips === 2);
  await page.waitForFunction(() => document.body?.dataset.page === 'cover');
  await page.waitForTimeout(600); // it used to step back too far here, and leave the app
  ok('the clips are still there', await page.evaluate(() => window.__clips?.length === 2));

  // The two sites, with stand-ins so the test does not visit them.
  for (const [tab, host] of [['download', 'www.ripredgifs.com']]) {
    await page.click('#tabs a:text-is("Find")');
    await page.click(`a.row[href="#${tab}"]`);
    ok(`${tab} page`, await page.frameLocator(`iframe[title=${tab}]`).locator('h1').textContent() === host && !(await page.locator('main').isVisible()));
    await page.click('#back');
  }
  await page.click('#tabs a:text-is("Cover")');
  await page.waitForFunction(() => document.body.dataset.page === 'cover');
  ok('back to Cover', await page.locator('main').isVisible() && !(await page.locator('#frames').isVisible()));
  await page.screenshot({ path: path.join(outDir, 'cover.png'), fullPage: true });
};
