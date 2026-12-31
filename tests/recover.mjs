// The video engine is made to stop part way through each kind of job.
// CLIP=<short clip> node tests/browser.mjs ... with HOOK=tests/recover.mjs
export default async ({ page, base }) => {
  const ok = (name, pass, note = '') => { console.log(pass ? 'PASS' : 'FAIL', name, note); if (!pass) process.exitCode = 1; };
  await page.addInitScript(() => {
    const Real = Worker;
    window.Worker = function (...a) { const w = new Real(...a); window.__engine = w; return w; };
  });
  await page.goto('about:blank');
  await page.goto(base);
  const crash = () => page.evaluate(() => window.__engine.onerror({ message: 'test crash', preventDefault() {} }));
  const make = async () => {
    await page.click('#go');
    await page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 90000 });
  };
  await page.setInputFiles('#files', process.env.CLIP);
  await crash(); // while it is being checked
  await page.waitForFunction(() => !document.querySelector('#go').disabled);
  ok('a clip being checked is checked again', true);
  await page.click('#go');
  await crash();
  ok('says what happened', /could not be finished/.test(await page.textContent('.alert')) && await page.textContent('#go') === 'Pixelate', `${await page.textContent('#go')} | ${await page.locator('.alert').allTextContents()}`);
  await make();
  ok('works again', await page.locator('a[download]').count() === 1, await page.textContent('.status'));
  await page.click('li .more');
  await page.click('text=Add or remove covers');
  await page.waitForFunction(() => document.querySelector('#edit-video').readyState >= 2);
  await page.click('[data-tool=tap]');
  await page.click('#overlay');
  await crash();
  await page.waitForFunction(() => !/Finding/.test(document.querySelector('#edit-hint').textContent), null, { timeout: 5000 });
  ok('the editor is not left waiting', /test crash/.test(await page.textContent('#edit-hint')), await page.textContent('#edit-hint'));
  await page.click('#edit-cancel');
  await page.click('text=Trim');
  await page.click('text=Use this part');
  await crash();
  await page.waitForTimeout(600);
  ok('trimming is not left waiting', await page.locator('.alert').count() === 1 && !(await page.evaluate(() => document.querySelector('.clip-body').inert)), `${await page.textContent('.status')} | ${await page.locator('.alert').allTextContents()}`);

  // An engine that can never start must be reported once, not over and over.
  await page.addInitScript(() => {
    window.Worker = function () { window.__tries = (window.__tries || 0) + 1; const w = { postMessage() {}, terminate() {} }; setTimeout(() => w.onerror({ message: 'no engine', preventDefault() {} })); return w; };
  });
  await page.goto('about:blank');
  await page.goto(base);
  await page.waitForTimeout(500);
  ok('a dead engine is reported once', await page.locator('.alert').count() === 1 && await page.evaluate(() => window.__tries) === 2, `${await page.evaluate(() => window.__tries)} tries`);
};
