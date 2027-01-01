// Extra checks run by browser.mjs with HOOK=tests/ui.mjs, after a first export.
import path from 'node:path';
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page, outDir, base }) => {
  const shot = (n, o = {}) => page.screenshot({ path: path.join(outDir, `${n}.png`), ...o });
  const idle = () => page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 90000 });
  await shot('done', { fullPage: true });
  await page.evaluate(() => { location.hash = '#timings'; });
  await page.waitForSelector('#timings-list .row');
  ok('its timing is kept', /took/.test(await page.textContent('#timings-list')) && await page.isVisible('#timings-copy button') && await page.isHidden('#timings-none'), await page.textContent('#timings-list'));
  await shot('timings');
  await page.goBack();

  // Draw a box over something, limit it in time, export again.
  await page.locator('li .more').first().click();
  await page.getByText('Add or remove covers').first().click();
  await page.click('[data-tool=box]');
  await page.waitForFunction(() => document.querySelector('#edit-video').readyState >= 2);
  const r = await page.locator('#overlay').boundingBox();
  const at = (x, y) => [r.x + r.width * x, r.y + r.height * y];
  await page.mouse.move(...at(0.1, 0.05));
  await page.mouse.down();
  await page.mouse.move(...at(0.3, 0.1), { steps: 4 });
  await page.mouse.move(...at(0.5, 0.2), { steps: 4 });
  await page.mouse.up();
  ok('asks how long, whole clip unless told', /How long/.test(await page.textContent('#edit-range')) && await page.getAttribute('#edit-all', 'aria-pressed') === 'true');
  const tap = async (after) => {
    await page.click('#edit-part');
    await page.waitForFunction((t) => { const v = document.querySelector('#edit-video'); return !v.paused && v.currentTime > t; }, after);
    await shot('editor-timing');
    await page.click('#edit-stop');
    await page.waitForFunction(() => !document.querySelector('#edit-video').seeking);
  };
  await tap(0.4);
  const one = await page.textContent('#edit-range');
  ok('back at its start afterwards', await page.evaluate(() => document.querySelector('#edit-video').currentTime < 0.05));
  await tap(0.2);
  ok('can be timed again', /from 0.0s to/.test(await page.textContent('#edit-range')) && one !== await page.textContent('#edit-range'), one);
  await shot('editor');
  ok('box range text', /from 0.0s to/.test(await page.textContent('#edit-range')), await page.textContent('#edit-range'));
  const t = Date.now();
  await page.click('#edit-cancel');
  await page.getByText('Add or remove covers').first().click();
  ok('closing keeps covers not used yet', await page.locator('#editor .chip').count() === 1 && await page.isEnabled('#edit-save'));
  await page.click('#edit-save');
  await idle();
  const m = await page.evaluate(() => window.__clips[0].manual[0]);
  ok('box saved', Math.abs(m.x - 0.1) < 0.02 && Math.abs(m.w - 0.4) < 0.02 && m.from === 0 && m.to > 0.2 && m.to < 1.2, JSON.stringify(m));
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator('a[download]').first().click()]);
  await d.saveAs(path.join(outDir, 'boxed.mp4'));
  console.log(`export again took ${((Date.now() - t) / 1000).toFixed(1)}s`);

  // Stop, then a bad file.
  await page.click('#go');
  // Looked at in the same step, as a short clip may be done a moment later.
  const bar = await page.evaluate(() => { scrollTo(0, 500); const p = document.querySelector('#progress'); return { hidden: p.hidden, y: p.getBoundingClientRect().y, scrolled: scrollY }; });
  ok('progress is at the top', !bar.hidden && bar.y === 0 && bar.scrolled > 0, JSON.stringify(bar));
  await shot('working');
  await idle(); // a short clip may be done already, so start afresh
  await page.click('#go');
  await page.click('#go');
  await idle();
  ok('stop', (await page.textContent('.status')) === 'Stopped', await page.textContent('.status'));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('#go');
  await idle();
  await page.click('li .more');
  await page.click('text=Copy timings');
  await page.waitForSelector('text=Copied');
  const times = await page.evaluate(() => navigator.clipboard.readText());
  ok('copy timings', /total: [\d.]+ s \(/.test(times) && !times.includes('undefined'), times);
  await page.goBack();
  await shot('done');
  await page.click('#add');
  await page.waitForFunction(() => document.body.dataset.page === 'add', null, { timeout: 3000 });
  ok('a page for adding more', await page.isVisible('#pick') && !(await page.isVisible('#go')));
  await page.setInputFiles('#files', { name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video') });
  await page.waitForSelector('.alert');
  ok('clear error', /could not be read/.test(await page.textContent('.alert p')));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('.alert >> text=Copy details');
  ok('copy error', /problem report[\s\S]*stage: opening/.test(await page.evaluate(() => navigator.clipboard.readText())));

  // Recent downloads: the Files list, cancelling it, and the backup picker.
  await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    const h = await dir.getFileHandle('downloaded.mp4', { create: true });
    const w = await h.createWritable();
    await w.write('test');
    await w.close();
    window.showOpenFilePicker = async (o) => { window.__opts = o; return [h]; };
  });
  await page.click('#add');
  await page.click('#recent');
  await page.waitForFunction(() => window.__clips.at(-1).file.name === 'downloaded.mp4');
  ok('recent downloads', await page.evaluate(() => window.__opts.startIn === 'downloads' && window.__opts.multiple
    && !Object.keys(window.__opts.types[0].accept).some((t) => t.includes('*'))));
  ok('back with the clips after adding', await page.evaluate(() => new Promise((r) => setTimeout(() => r(document.body.dataset.page), 400))) === 'cover');
  await page.click('#add');
  await page.evaluate(() => { window.showOpenFilePicker = async () => { throw new DOMException('x', 'AbortError'); }; });
  await page.click('#recent');
  await page.waitForTimeout(200);
  ok('cancelling is quiet', await page.locator('#alerts .alert').count() === 0);
  await page.evaluate(() => { window.showOpenFilePicker = undefined; });
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#recent')]);
  ok('backup picker', fc.isMultiple());

  // Settings are remembered. Sharing in from the gallery works.
  await page.goBack();
  await page.click('#tabs a:text-is("Settings")');
  await page.click('a.row[href="#style"]');
  await page.click('text=Block bar');
  ok('only its own choices', await page.isVisible('#words') && !(await page.isVisible('#pixel-row')) && !(await page.isVisible('#head-row')));
  await page.goBack();
  ok('the back button goes up a page', await page.textContent('#style-now') === 'Block bar' && await page.isVisible('#reset'));
  await page.click('a.row[href="#tuning"]');
  // The size that counts: bars have their own.
  const cover = () => page.evaluate(() => document.querySelector(document.querySelector('#bar-cover-row').hidden ? '#cover-out' : '#bar-cover-out').textContent);
  await page.click('[data-dial=barCover][data-by="1"]');
  ok('settings buttons', (await cover()) === '140%' && await page.locator('section[data-page=tuning] input[type=range]').count() === 0, await cover());
  await page.click('[data-dial=barCover][data-by="-1"]');
  for (let i = 0; i < 8; i++) await page.click('[data-dial=barCover][data-by="-1"]');
  ok('covers can go down to half', await cover() === '50%' && await page.isDisabled('[data-dial=barCover][data-by="-1"]'), await cover());
  for (let i = 0; i < 8; i++) await page.click('[data-dial=barCover][data-by="1"]');
  await shot('settings', { fullPage: true });
  await page.reload();
  ok('a reload stays on the page', await page.isVisible('#bar-cover-out') && await page.isHidden('#cover-row'));
  await page.click('#back');
  ok('settings remembered', await page.isChecked('#style input[value=black]') && (await page.textContent('#go')) === 'Block' && await page.isVisible('#reset'));
  // Glass sets itself up, and gives the old settings back afterwards.
  const pick = async (name) => { await page.click('a.row[href="#style"]'); await page.click(`#style label:has-text("${name}")`); await page.goBack(); };
  await page.click('a.row[href="#parts"]');
  await page.click('#parts label:has-text("Belly")');
  await page.goBack();
  const count = await page.textContent('#parts-now');
  await pick('Glass');
  ok('Glass sets the rest itself', (await page.$$eval('#main-rows [data-lock] .now', (n) => n.map((x) => x.textContent))).join() === 'Set by Glass,Set by Glass,Set by Glass');
  await page.click('#main-rows a[href="#parts"]');
  ok('a locked row says why', await page.isVisible('#reset') && /Glass sets this/.test(await page.textContent('#says')));
  await shot('glass-locked', { fullPage: true });
  ok('nothing can be changed', await page.$$eval('#parts input, #parts-clothed input, #men, #reverse, [data-dial=cover], [data-dial=barCover], [data-dial=sensitivity]', (n) => n.length > 20 && n.every((x) => x.disabled)));
  await page.reload();
  ok('still locked after a reload', await page.textContent('#tuning-now') === 'Set by Glass' && await page.textContent('#sensitivity-out') === '60' && !(await page.isChecked('#part-belly')));
  await pick('Block bar');
  ok('the old settings come back', await page.textContent('#parts-now') === count && await page.isChecked('#part-belly') && await page.textContent('#sensitivity-out') === '50' && await page.isEnabled('#men') && await page.textContent('#reverse-now') === 'Off');
  await page.click('#reset');
  const was = await page.textContent('#style-now');
  await page.click('#says button');
  ok('reset can be undone', was === 'Pixelate' && await page.textContent('#style-now') === 'Block bar');
  // Any other style starts at its best too, but can be changed.
  const dial = (name, by) => page.click(`[data-dial=${name}][data-by="${by}"]`);
  const say = () => page.textContent('#says');
  await page.click('a.row[href="#tuning"]');
  await dial('barCover', 1);
  await dial('sensitivity', 1);
  await page.goBack();
  await page.click('a.row[href="#style"]');
  await page.click('#style label:has-text("Blur")');
  const best = async () => [await page.textContent('#pixel-out'), await cover(), await page.textContent('#sensitivity-out')].join();
  ok('a style starts at its best', await best() === '6%,130%,50' && /Blur is on, with its best settings/.test(await say()), `${await best()} ${await say()}`);
  await shot('best');
  await page.click('#says button');
  ok('that can be undone', await page.isChecked('#style input[value=black]') && await best() === '6%,140%,60' && await page.isHidden('#pixel-row'), await best());
  await page.click('#style label:has-text("Blur")');
  await dial('pixel', 1);
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  ok('and then changed, which is remembered', await best() === '7%,130%,50' && await page.isChecked('#style input[value=blur]') && await page.isChecked('#part-belly'), await best());
  await page.goBack();
  // The bar on some parts, pixels on the rest.
  await page.click('#reset');
  await page.click('a.row[href="#style"]');
  await page.click('#style label:has-text("Block bar")');
  ok('the bar goes on everything at first', await page.textContent('#bars-now') === 'Everything' && await page.isHidden('#pixel-row'));
  await page.click('#bars-row a');
  for (const p of ['Female genitals', 'Bum', 'Anus', 'Eyes']) await page.click(`#bar-list label:has-text("${p}")`);
  ok('a part that was not covered is now, and it says so', /Eyes: now covered too/.test(await say()), await say());
  await shot('bars');
  // The live picture, painted by the same code as clips.
  const painted = async () => {
    await page.waitForTimeout(300);
    return page.evaluate(() => {
      const c = document.querySelector('#picture');
      if (!c?.checkVisibility() || document.querySelectorAll('#picture').length !== 1) return null;
      let n = 0;
      for (const v of c.getContext('2d').getImageData(0, 0, c.width, c.height).data) n = (n * 31 + v) | 0;
      return n;
    });
  };
  const before = await painted();
  await page.click('#bar-list label:has-text("Breasts")');
  const after = await painted();
  await page.click('#bar-list label:has-text("Breasts")');
  ok('the picture follows the settings', before !== null && after !== before && await painted() === before);
  ok('in Reverse, parts that are covered anyway add nothing, so the words show once', await page.evaluate(async () => {
    const [{ paintPreview }, { DEFAULTS }] = await Promise.all([import('./js/preview.js'), import('./js/covers.js')]);
    const look = (on) => {
      const c = document.createElement('canvas');
      c.width = 520;
      c.height = 490;
      paintPreview(c, { ...DEFAULTS, style: 'black', message: 'BLOCKED', reverse: true, parts: Object.fromEntries(Object.keys(DEFAULTS.parts).map((id) => [id, on && id !== 'face' && id !== 'eyes'])) });
      return c.toDataURL();
    };
    return look(true) === look(false);
  }));
  await page.goBack();
  ok('it says where the bar goes', await page.textContent('#bars-now') === 'Breasts, Eyes' && await page.isVisible('#pixel-row'), await page.textContent('#bars-now'));
  await shot('bars-style');
  const wasOn = page.url();
  await page.goto(`${base}#tuning`);
  const sizes = async () => [await page.textContent('#bar-cover-out'), await page.textContent('#cover-out')].join();
  const both = await page.isVisible('#bar-cover-row') && await page.isVisible('#cover-row') && await page.textContent('#cover-name') === 'Pixelate cover size';
  const first = await sizes();
  await dial('barCover', -1);
  await dial('barCover', -1);
  await dial('cover', 1);
  ok('bars and pixels have a size each', both && first === '130%,130%' && await sizes() === '110%,140%', `${first} ${await sizes()}`);
  await shot('two-sizes');
  await dial('barCover', 1);
  await dial('barCover', 1);
  await dial('cover', -1);
  await page.goto(wasOn);
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  const kept = await page.evaluate(() => JSON.parse(localStorage['clip-cover-settings']));
  ok('kept, and the rest is still covered', kept.bar.eyes && kept.bar.breasts && !kept.bar.bum && !kept.bar.belly && kept.parts.eyes && kept.parts.bum && await page.textContent('#bars-now') === 'Breasts, Eyes');
  await page.goBack();
  await page.evaluate(() => { const s = JSON.parse(localStorage['clip-cover-settings']); delete s.barCover; s.cover = 90; localStorage.setItem('clip-cover-settings', JSON.stringify(s)); });
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  ok('a size saved before there were two goes for both', await sizes() === '90%,90%', await sizes());
  // Damaged settings must not stop the page from opening.
  await page.evaluate(() => localStorage.setItem('clip-cover-settings', '{"style":"nope","pixel":"x","cover":9999,"parts":null}'));
  await page.goto(`${base}#clip/c99`);
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  ok('damaged settings are mended', (await page.textContent('#go')) === 'Pixelate' && await page.textContent('#cover-out') === '250%');
  ok('a clip that is gone goes home', await page.isVisible('#pick'));
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const f = document.createElement('form');
    Object.assign(f, { method: 'POST', enctype: 'multipart/form-data', action: './share' });
    const i = Object.assign(document.createElement('input'), { type: 'file', name: 'video' });
    const dt = new DataTransfer();
    dt.items.add(new File(['x'.repeat(5000)], 'from gallery é.mp4', { type: 'video/mp4' }));
    i.files = dt.files;
    f.append(i);
    document.body.append(f);
    f.submit();
  });
  await page.waitForSelector('#clips li');
  ok('shared in', (await page.textContent('#clips strong')) === 'from gallery é.mp4' && page.url().replace(/#$/, '') === base, page.url());
  ok('shared copy deleted', await page.evaluate(async () => (await (await caches.open('shared-in')).keys()).length === 0));

  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  ok('can be installed', installabilityErrors.every((e) => e.errorId === 'in-incognito'), JSON.stringify(installabilityErrors));
  await page.reload();
  await shot('start');
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  ok('opens offline', await page.isVisible('#pick'));
};
