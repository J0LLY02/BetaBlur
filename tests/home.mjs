// The first page with the styles on it, and the logo in finished clips. Run by browser.mjs with HOOK=tests/home.mjs.
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page }) => {
  const idle = () => page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 90000 });
  const at = (name) => page.waitForFunction((n) => document.body.dataset.page === n, name);
  const saved = () => page.evaluate(() => JSON.parse(localStorage['clip-cover-settings'] || '{}'));
  /** How much of the place at logoX, logoY is as white as the letters, in the finished clip. */
  const white = (logoX, logoY) => page.evaluate(async ({ logoX, logoY }) => {
    const { badgeBox } = await import('./js/badge.js');
    const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('./lib/mediabunny/mediabunny.min.mjs');
    const input = new Input({ source: new BlobSource(window.__clips[0].out), formats: ALL_FORMATS });
    const { canvas } = await new CanvasSink(await input.getPrimaryVideoTrack()).getCanvas(0.5); // a video element may not have painted yet
    const c = canvas.getContext('2d');
    const b = badgeBox(canvas.width, canvas.height, { logoX, logoY });
    const { data } = c.getImageData(b.x, b.y, b.w, b.h);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.min(data[i], data[i + 1], data[i + 2]) > 200) n++;
    return n / (data.length / 4);
  }, { logoX, logoY });

  ok('a finished clip has the logo, top right', await white(1, 0) > 0.08 && await white(0, 0) < 0.03, `${await white(1, 0)} ${await white(0, 0)}`);
  ok('the styles and their settings are on the first page', await page.evaluate(() => document.body.dataset.page) === 'cover' && await page.isVisible('#style') && await page.isVisible('#words') && await page.isVisible('#picture'));
  await page.click('#look label:has-text("Pixelate")');
  ok('a style picked there counts', (await saved()).style === 'pixelate' && /Pixelate/.test(await page.textContent('#go')) && await page.isVisible('#pixel-row') && await page.isHidden('#words'));
  await page.click('#look label:has-text("Block bar")');
  await page.click('#look a[href="#bars"]'); await at('bars');
  await page.click('#back'); await at('cover');
  ok('back from there comes back here', await page.isVisible('#picture'));

  await page.click('#other'); await at('rest');
  ok('Other settings has the rest', await page.isVisible('#rest-rows [data-same=parts]') && await page.isVisible('#rest-rows [data-same=tuning]') && await page.isHidden('[data-same=style]'));
  await page.click('#rest-rows [data-same=logo]'); await at('logo');
  await page.waitForFunction(() => document.querySelector('#logo-drag').getBoundingClientRect().width > 60);
  const drag = await page.locator('#logo-drag').boundingBox();
  const view = await page.locator('#logo-view').boundingBox();
  await page.mouse.move(drag.x + drag.width / 2, drag.y + drag.height / 2);
  await page.mouse.down();
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2, { steps: 4 });
  await page.mouse.move(view.x + 20, view.y + view.height - 10, { steps: 4 });
  await page.mouse.up();
  const moved = await saved();
  ok('the logo can be dragged, and sticks to a corner', moved.logoX === 0 && moved.logoY === 1, `${moved.logoX} ${moved.logoY}`);
  await page.focus('#logo-drag');
  await page.keyboard.press('ArrowRight');
  ok('and moved with the keys', Math.abs((await saved()).logoX - 0.1) < 1e-9, String((await saved()).logoX));
  await page.keyboard.press('ArrowLeft');
  const tall = async () => (await page.locator('#logo-drag canvas').boundingBox()).height;
  const alone = await tall();
  await page.fill('#name-redgifs', 'https://www.redgifs.com/users/some_one');
  await page.fill('#name-xname', '@SomeBody');
  await page.locator('#name-xname').blur();
  await page.waitForTimeout(200);
  const names = await saved();
  ok('names can be added, with the address or @ or not', names.redgifs === 'some_one' && names.xname === 'SomeBody' && await page.inputValue('#name-redgifs') === 'some_one' && await page.inputValue('#name-xname') === 'SomeBody');
  ok('and show under the logo', await tall() > alone * 2, `${alone} ${await tall()}`);
  ok('still in its corner', names.logoX === 0 && names.logoY === 1);
  await page.click('#back'); await at('rest');
  await page.click('#back'); await at('cover');
  ok('the clip can be made again with it', /again/.test(await page.textContent('#go')) && await page.isEnabled('#go'));
  await page.click('#go'); await idle();
  ok('it is where it was put, names and all', await white(0, 1) > 0.05 && await white(0, 0.955) > 0.05 && await white(1, 0) < 0.03, `${await white(0, 1)} ${await white(0, 0.955)} ${await white(1, 0)}`);

  // Saved looks are about the covers: they leave the logo alone.
  await page.evaluate(() => { location.hash = 'looks'; }); await at('looks');
  await page.fill('#look-name', 'Mine'); await page.click('#look-add button');
  await page.evaluate(() => { location.hash = 'logo'; }); await at('logo');
  await page.click('label:has(#logo)');
  ok('the names can go without the logo', (await saved()).logo === false && await page.isVisible('#logo-drag'));
  await page.fill('#name-redgifs', '');
  await page.fill('#name-xname', '');
  ok('it can all be turned off', (await saved()).redgifs === '' && await page.isHidden('#logo-drag'));
  await page.evaluate(() => { location.hash = 'looks'; }); await at('looks');
  await page.click('#looks-list button');
  ok('a saved look does not bring it back', (await saved()).logo === false);
  await page.evaluate(() => { location.hash = ''; }); await at('cover');
  await page.click('#go'); await idle();
  ok('then clips have none', await white(0, 1) < 0.03 && await white(1, 0) < 0.03);

  // One clip, its styles and the link fit above the big button.
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  await page.setInputFiles('#files', { name: 'a.mp4', mimeType: 'video/mp4', buffer: (await import('node:fs')).readFileSync(process.env.CLIP) });
  await page.waitForFunction(() => window.__clips[0]?.info);
  for (const style of ['pixelate', 'blur', 'black', 'glass', 'solid']) {
    await page.click(`#look label:has([value=${style}])`);
    if (style === 'black') await page.evaluate(() => { const b = document.querySelector('#bar-face'); if (b.checked) b.click(); });
    await page.waitForTimeout(100);
    const gap = await page.evaluate(() => document.querySelector('footer').getBoundingClientRect().top - document.querySelector('#other').getBoundingClientRect().bottom);
    ok(`${style}: it all fits on the screen`, gap >= 0, String(Math.round(gap)));
  }
};
