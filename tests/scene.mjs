// Covers only boobs in one scene. The clip has a face, a cut, and the face again; its face
// is passed off as a bum and then as a breast, as no real one can be used. HOOK=tests/scene.mjs
import path from 'node:path';
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page, outDir }) => {
  await page.locator('li .more').first().click();
  await page.getByText('Add or remove covers').first().click();
  await page.waitForFunction(() => document.querySelector('#edit-video').readyState >= 2);
  ok('only offered when uncovering', !(await page.isVisible('#edit-scene')));
  await page.click('[data-mode=uncover]');
  await page.screenshot({ path: path.join(outDir, 'scene.png') });
  await page.click('#edit-scene');
  const m = await page.textContent('#edit-range');
  ok('stays for the scene', /from 0.0s to 1.[12]s/.test(m), m);
  const covered = (part) => page.evaluate(async (name) => {
    const { paintFrame, makeBrushes } = await import('./js/covers.js');
    const clip = window.__clips[0];
    const plan = { ...clip.plan, tracks: clip.plan.tracks.map((tr) => ({ ...tr, part: name })) };
    const mark = { mode: 'uncover', below: true, scene: 0, from: 0, to: plan.cuts[0].to, x: 0, y: 0, w: 1, h: 1 };
    const c = new OffscreenCanvas(90, 160).getContext('2d');
    return [0.5, 2.5].map((t) => paintFrame(c, 90, 160, plan, [mark], t, clip.used, makeBrushes()));
  }, part);
  ok('a bum is left alone in that scene only', String(await covered('bum')) === 'false,true', String(await covered('bum')));
  ok('boobs are covered in both', String(await covered('breasts')) === 'true,true');
  await page.click('#edit-save');
  await page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 60000 });
  ok('made again without trouble', (await page.evaluate(() => window.__clips[0].state)) === 'done' && !(await page.locator('.alert').count()));
};
