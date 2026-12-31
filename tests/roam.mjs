// Pictures of the clips, and using the app while a batch is going. Run like browser.mjs's hooks:
// HOOK=tests/roam.mjs SECOND=<clip> THIRD=<clip that takes a while> DARK=<clip that starts black>
import path from 'node:path';
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page, outDir }) => {
  const { SECOND, THIRD } = process.env;
  const shot = (n) => page.screenshot({ path: path.join(outDir, `${n}.png`) });
  const open = (hash) => page.evaluate((h) => { location.hash = h; }, hash);
  const card = (n) => page.locator('#clips > li').nth(n);
  const state = (n) => page.evaluate((i) => window.__clips[i].state, n);
  const busy = () => page.evaluate(() => document.querySelector('#go').textContent === 'Stop');
  ok('a finished clip shows itself, not a picture', await card(0).locator('.pic').isHidden());

  await page.setInputFiles('#files', [SECOND, THIRD, THIRD]);
  await page.waitForFunction(() => window.__clips.length === 4 && window.__clips.every((c) => ['done', 'ready'].includes(c.state)));
  await page.waitForFunction(() => [...document.querySelectorAll('.pic img')].filter((i) => i.naturalWidth).length === 4, null, { timeout: 20000 }).catch(() => {});
  const flat = await page.evaluate(() => [...document.querySelectorAll('.pic img')].map((i) => {
    if (!i.naturalWidth) return true;
    const x = new OffscreenCanvas(16, 16).getContext('2d');
    x.drawImage(i, 0, 0, 16, 16);
    const a = [...x.getImageData(0, 0, 16, 16).data].filter((_, n) => n % 4 !== 3);
    return Math.max(...a) - Math.min(...a) < 30;
  }));
  ok('each clip has a picture from it', flat.length === 4 && !flat.some(Boolean), String(flat));
  ok('the pictures show before going', await card(1).locator('.pic').isVisible() && await card(3).locator('.pic').isVisible());
  await card(1).scrollIntoViewIfNeeded();
  await shot('pictures');

  await page.click('#go');
  await page.waitForFunction(() => window.__clips[1].state === 'done', null, { timeout: 60000 });
  ok('the rest is still going', await busy() && await state(2) === 'working');
  const seen = await page.evaluate(async () => {
    const v = window.__clips[1].li.querySelector('video');
    v.muted = true;
    await v.play();
    await new Promise((r) => { setTimeout(r, 700); });
    return { t: v.currentTime, paused: v.paused, taps: getComputedStyle(v.closest('.clip-body')).pointerEvents, dim: getComputedStyle(v.closest('.clip-body')).opacity };
  });
  ok('a finished clip can be watched meanwhile', seen.t > 0 && !seen.paused && seen.taps !== 'none' && seen.dim === '1', JSON.stringify(seen));
  await card(1).scrollIntoViewIfNeeded();
  await shot('watching');

  // Its options work, those of the one being made wait.
  await card(1).locator('.more').click();
  ok('its options can be used', await page.evaluate(() => !document.querySelector('#clip-rows').inert) && await page.getByText('Add or remove covers').isVisible());
  await shot('options');
  await page.evaluate(() => { location.replace(`#clip/${window.__clips[2].id}`); });
  await page.waitForFunction(() => /being made/.test(document.querySelector('#clip-rows').textContent));
  ok('the one being made says so', await page.getByText('Remove this clip').count() === 0);

  // Drawing on a finished clip is answered now, not when the next clip is done.
  await page.evaluate(() => { location.replace(`#clip/${window.__clips[1].id}`); });
  await page.getByText('Add or remove covers').click();
  await page.waitForFunction(() => document.querySelector('#edit-video').readyState >= 2);
  await page.click('[data-tool=draw]');
  const r = await page.locator('#overlay').boundingBox();
  const at = (a) => [r.x + r.width * (0.5 + 0.2 * Math.cos(a)), r.y + r.height * (0.5 + 0.12 * Math.sin(a))];
  await page.mouse.move(...at(0));
  await page.mouse.down();
  for (let a = 0; a <= 6.4; a += 0.4) await page.mouse.move(...at(a));
  const began = Date.now();
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelectorAll('#edit-marks .chip').length === 1 && !document.querySelector('#edit-save').disabled, null, { timeout: 40000 }).catch(() => {});
  ok('a drawing is followed while others are made', await page.isEnabled('#edit-save') && await busy() && await state(2) === 'working', `${Date.now() - began} ms`);
  await page.click('#edit-save');
  ok('it waits its turn', /Waiting/.test(await card(1).locator('.status').textContent()) && await state(2) === 'working', await card(1).locator('.status').textContent());
  ok('and can still be watched', await card(1).locator('video').waitFor({ timeout: 3000 }).then(() => true, () => false));

  // One that is waiting can be taken off, and one can be trimmed.
  await open('pmv');
  ok('other pages open too', await page.evaluate(() => document.body.dataset.page) === 'pmv');
  await page.evaluate(() => { location.replace(`#trim/${window.__clips[3].id}`); });
  await page.waitForSelector('#trim .button');
  const early = await state(3) === 'ready' && await busy();
  await page.locator('#trim input[type=range]').nth(1).fill('1');
  await page.getByText('Use this part').click();
  await page.waitForFunction(() => window.__clips[3].part && /Waiting/.test(window.__clips[3].status.textContent), null, { timeout: 15000 }).catch(() => {});
  ok('a waiting clip can be trimmed, and keeps its turn', early && await state(3) === 'ready' && await state(2) === 'working', `${await state(3)}, ${await state(2)}: ${await card(3).locator('.status').textContent()}`);

  await open('settings');
  await page.waitForFunction(() => !document.querySelector('#batch').hidden, null, { timeout: 90000 });
  ok('the page they were on stays open', await page.evaluate(() => document.body.dataset.page) === 'settings');
  ok('each is counted once', /^3 of 3 clips covered/.test(await page.textContent('#batch')), await page.textContent('#batch'));
  const last = await page.evaluate(() => window.__clips.map((c) => ({ state: c.state, marks: c.manual.length, long: c.result?.info?.duration })));
  ok('made again with the new cover', last.every((c) => c.state === 'done') && last[1].marks === 1 && last[3].long < 1.3, JSON.stringify(last));

  // Taking off one that waits leaves the others going.
  await open('');
  await page.click('#go');
  await page.waitForFunction(() => window.__clips[0].state === 'working');
  await page.evaluate(() => { location.hash = `clip/${window.__clips[3].id}`; });
  await page.getByText('Remove this clip').click();
  await page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 90000 });
  ok('one that waits can be removed', (await page.evaluate(() => window.__clips.map((c) => c.state).join())) === 'done,done,done' && await page.locator('.alert').count() === 0);
};
