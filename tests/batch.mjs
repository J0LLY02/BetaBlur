// Several clips at once, one of them long and one added on the way. Run like browser.mjs's
// hooks: HOOK=tests/batch.mjs SECOND=<clip> LONG=<over 91 s> LATE=<clip>
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page }) => {
  const { SECOND, LONG, LATE } = process.env;
  const states = () => page.evaluate(() => window.__clips.map((c) => c.state));
  const saved = [];
  page.on('download', (x) => saved.push(x.suggestedFilename()));
  await page.setInputFiles('#files', [SECOND, LONG]);
  await page.waitForFunction(() => window.__clips.length === 3 && window.__clips.every((c) => ['done', 'ready', 'long'].includes(c.state)));
  ok('one button for all', (await page.textContent('#go')) === 'Cover all 2', await page.textContent('#go'));
  ok('each will be saved, unless Settings says not to', await page.isChecked('#auto') && await page.evaluate(() => !!document.querySelector('[data-page=settings] #auto')));
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
  await page.evaluate(() => { window.__said = []; new MutationObserver(() => window.__said.push(document.querySelector('#left').textContent)).observe(document.querySelector('#left'), { childList: true }); });
  await page.click('#go');
  await page.setInputFiles('#files', [LATE]);
  if (process.env.SHOT) { await page.waitForTimeout(4000); await page.screenshot({ path: process.env.SHOT.replace('.png', '1.png') }); }
  await page.waitForFunction(() => !document.querySelector('#batch').hidden, null, { timeout: 95000 });
  ok('all covered, long and late ones too', (await states()).every((s) => s === 'done') && (await states()).length === 4, String(await states()));
  await page.waitForTimeout(500);
  ok('each saved by itself', saved.length === 3, saved.join(', '));
  const said = await page.evaluate(() => window.__said);
  ok('said how long was left', said.some((t) => /^About \d+ (seconds|minutes?) left$/.test(t)) && !said.some((t) => /NaN|Infinity|undefined/.test(t)), said.join(' > '));
  ok('says how it went', /^3 of 3 clips covered and saved/.test(await page.textContent('#batch')), await page.textContent('#batch'));
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '2.png') });
};
