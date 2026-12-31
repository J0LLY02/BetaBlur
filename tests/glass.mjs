// Glass in the editor, run by browser.mjs with HOOK=tests/glass.mjs, on a clip of
// a clothed person, with the Glass style and "Breasts (covered by clothes)" on, which Glass leaves out.
import path from 'node:path';
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page, outDir }) => {
  const { asked, result } = await page.evaluate(() => { const c = window.__clips[0]; return { asked: c.asked, result: { covered: c.result.covered } }; });
  ok('something was covered', result.covered > 0, JSON.stringify(result));
  ok('it was made with the settings Glass brings', asked.sensitivity === 60 && asked.cover === 130 && asked.men && !asked.parts['breasts-c'] && asked.parts.breasts, JSON.stringify(asked.parts));
  await page.locator('li .more').first().click();
  await page.getByText('Add or remove covers').first().click();
  await page.waitForFunction(() => document.querySelector('#edit-video').readyState >= 2);
  const spot = (x, y) => page.evaluate(([u, v]) => {
    const c = document.querySelector('#preview');
    return [...c.getContext('2d').getImageData(c.width * u, c.height * v, 1, 1).data].slice(0, 3);
  }, [x, y]);
  await page.waitForTimeout(500);
  const before = await spot(0.15, 0.03);
  await page.screenshot({ path: path.join(outDir, 'glass.png') });
  await page.click('[data-tool=box]');
  const r = await page.locator('#overlay').boundingBox();
  await page.mouse.move(r.x + r.width * 0.02, r.y + 4);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.3, r.y + r.height * 0.1, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await spot(0.15, 0.03);
  await page.screenshot({ path: path.join(outDir, 'glass-box.png') });
  ok('a drawn box turns to glass', before.some((v, i) => Math.abs(v - after[i]) > 3), `${before} then ${after}`);
  ok('no errors', await page.locator('.alert').count() === 0);
};
