// Reverse, saved looks, the quick check and the PMV maker. Run by browser.mjs with HOOK=tests/more.mjs,
// SECOND= another short clip, MUSIC= a sound file, and settings that leave something half seen.
import path from 'node:path';
import fs from 'node:fs';
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page, outDir }) => {
  let n = 0;
  const shot = async (name) => { await page.waitForTimeout(250); await page.screenshot({ path: path.join(outDir, `${String(++n).padStart(2, '0')}-${name}.png`) }); };
  const idle = () => page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 90000 });
  const home = () => page.evaluate(() => { location.hash = ''; });
  await shot('done');

  // The quick check
  const before = await page.evaluate(() => window.__clips[0].result.doubts);
  ok('something to check', before.length > 0, JSON.stringify(before.map(({ points, ...d }) => d)));
  await page.click('.clip-body >> text=Quick check');
  await page.waitForFunction(() => document.querySelector('#check-video').currentTime > 0.1);
  await shot('check');
  await page.click('#check-yes');
  if (before.length > 1) { // with only one, that was the last answer
    await page.goBack();
    ok('it can be left part way', /Quick check|Add the new covers/.test(await page.textContent('.tint')), await page.textContent('.tint'));
    await page.click('.tint');
    for (let k = 1; k < before.length; k++) await page.click('#check-yes');
  }
  await idle();
  const after = await page.evaluate(() => ({ doubts: window.__clips[0].result.doubts.length, marks: window.__clips[0].manual.length, covered: window.__clips[0].result.covered, state: window.__clips[0].state }));
  ok('made again with the new covers', after.state === 'done' && after.marks === before.length && after.doubts === 0, JSON.stringify(after));

  // Reverse
  await page.click('#tabs a:text-is("Settings")');
  await shot('settings');
  await page.click('#main-rows a[data-same=style]');
  await page.click('#style label:has-text("Solid")');
  ok('the colour picker has no switch knob of its own', await page.evaluate(() => document.elementFromPoint(12, 12)?.id !== 'colour'));
  await page.goBack();
  await page.click('#main-rows a[data-same=reverse]');
  await page.click('label:has(#reverse)');
  ok('reverse swaps a style that cannot do it', /Pixelate now/.test(await page.textContent('#says')) && await page.isVisible('#show-face') && await page.isChecked('#show-face'));
  await shot('reverse');
  await page.goBack();
  ok('it says so', await page.textContent('#reverse-now') === 'On' && await page.textContent('#style-now') === 'Pixelate');

  // Saved looks
  await page.click('#main-rows a[data-same=looks]');
  await shot('presets');
  await page.click('section[data-page=looks] a[data-same=kinds]');
  const kept = () => page.evaluate(() => JSON.parse(localStorage['clip-cover-settings']));
  const first = await kept();
  await page.click('#kinds-list >> text=BBC blowjob');
  await shot('kinds');
  const set = await kept();
  ok('a clip preset sets what is covered', set.parts.eyes && set.parts.breasts && set.parts.anus && !set.parts.face && !set.reverse && set.style === first.style && /On/.test(await page.textContent('#kinds-list button:has-text("BBC blowjob")')));
  await page.click('#says button');
  ok('and undo puts it all back', JSON.stringify(await kept()) === JSON.stringify(first));
  await page.click('#kinds-list >> text=TikTok');
  await page.goBack();
  await page.click('section[data-page=looks] a[data-same=best]');
  await page.click('#best-list >> text=Blur default');
  await shot('best');
  const both = await kept();
  ok('a style preset keeps what is covered', both.style === 'blur' && both.pixel === 6 && both.parts['breasts-c'] && both.parts.breasts && !both.parts.eyes);
  await page.click('#best-list >> text=Glass default');
  await page.goBack();
  await page.click('section[data-page=looks] a[data-same=kinds]');
  await page.click('#kinds-list >> text=BBC scene');
  ok('a clip preset swaps Glass for Pixelate, and says so', (await kept()).style === 'pixelate' && /Pixelate now/.test(await page.textContent('#says')));
  await page.goBack();
  ok('the page shows which are on', await page.textContent('#kinds-now') === 'BBC scene');
  await page.evaluate((s) => localStorage.setItem('clip-cover-settings', s), JSON.stringify(first));
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  await page.setInputFiles('#files', [process.env.CLIP, process.env.SECOND]);
  await page.waitForFunction(() => window.__clips.length === 2 && window.__clips.every((c) => c.info));
  await page.click('#tabs a:text-is("Settings")');
  await page.click('#main-rows a[data-same=looks]');
  await page.fill('#look-name', 'Just her face');
  await page.click('#look-add button');
  await shot('looks');
  await page.goBack();
  await page.click('#main-rows a[data-same=style]');
  await page.click('#style label:has-text("Solid")');
  await page.goBack();
  ok('a whole-body style turns reverse off', await page.textContent('#reverse-now') === 'Off');
  await home();
  await page.click('li .more');
  await page.click('text=Settings for this clip');
  await page.click('section[data-page=own] a[data-same=looks]');
  await page.click('#looks-list >> text=Just her face');
  ok('a look goes on one clip only', await page.evaluate(() => window.__clips[0].own?.reverse === true && !JSON.parse(localStorage['clip-cover-settings']).reverse) && /On/.test(await page.textContent('#looks-list')));
  await page.click('#says button');
  ok('and can be undone', await page.evaluate(() => !window.__clips[0].own));
  await page.click('#looks-list >> text=Just her face');
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  await page.setInputFiles('#files', [process.env.CLIP, process.env.SECOND]);
  await page.waitForFunction(() => window.__clips.length === 2 && window.__clips.every((c) => c.info));
  await page.click('#tabs a:text-is("Settings")');
  await page.click('#main-rows a[data-same=looks]');
  await page.click('#looks-list >> text=Just her face');
  ok('looks are still there next time', /On/.test(await page.textContent('#looks-list')));
  await page.click('#looks-remove');
  await page.click('#unlook-list button');
  await page.waitForFunction(() => document.body.dataset.page === 'looks');
  ok('a look can be deleted', await page.evaluate(() => JSON.parse(localStorage['clip-cover-looks']).length === 0) && await page.isVisible('#looks-none'));
  await home();
  await page.click('#go');
  await idle();
  ok('reverse covers every frame', await page.evaluate(() => window.__clips.every((c) => c.result.covered === c.result.count && c.result.count > 0)), await page.textContent('.status'));
  await shot('reversed');
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator('a[download]').last().click()]);
  await d.saveAs(path.join(outDir, 'reversed.mp4'));

  // The PMV maker
  const make = async (music, keep) => {
    await page.click('#to-pmv');
    await page.click('#pmv-list button >> nth=0'); // they are all in: take one out and put it back, and it comes last
    await page.click('#pmv-list button >> nth=0');
    await shot('pmv');
    await page.click('#pmv-next');
    if (music) await page.setInputFiles('#pmv-music', music);
    if (keep) await page.click('label:has(#pmv-keep)');
    if (music) await page.click('label:has(#pmv-cut)'); // one after another here: tests/pmv.mjs cuts to the beat
    await shot('music');
    await page.click('#pmv-go');
    await idle();
    const p = await page.evaluate(() => { const c = window.__clips.at(-1); return { state: c.state, status: c.status.textContent, info: c.info, alert: c.body.querySelector('.alert pre')?.textContent, long: window.__clips.filter((q) => !q.pmv).reduce((a, q) => a + q.info.duration, 0) }; });
    return p;
  };
  const silent = await make(null);
  ok('a PMV without music', silent.state === 'done' && Math.abs(silent.info.duration - silent.long) < 0.1, JSON.stringify(silent));
  const loud = await make(process.env.MUSIC, true);
  ok('a PMV with music', loud.state === 'done' && loud.info.audio === 'aac', JSON.stringify(loud));
  await shot('pmv-done');
  const [p] = await Promise.all([page.waitForEvent('download'), page.locator('a[download]').last().click()]);
  await p.saveAs(path.join(outDir, 'pmv.mp4'));
  const bad = await (async () => { await page.click('#to-pmv'); await page.click('#pmv-next'); await page.setInputFiles('#pmv-music', { name: 'x.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('nope') }); await page.click('#pmv-go'); await idle(); return page.locator('#clips > li').last().textContent(); })();
  ok('a bad music file is explained', /could not be played/.test(bad) && /Try again/.test(bad));
  ok('PMVs are not covered as clips', await page.evaluate(() => { document.querySelector('#go').click(); return !document.querySelector('#progress').hidden; }));
  await idle();
  ok('and are left as they were', await page.evaluate(() => window.__clips.filter((c) => c.pmv && c.state === 'done').length === 2));
};
