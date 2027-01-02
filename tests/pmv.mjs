// A PMV cut to the beat, from start to finish. Run by browser.mjs with HOOK=tests/pmv.mjs and MANY= a folder with the test clips.
import fs from 'node:fs';
import path from 'node:path';
import { song } from './song.mjs';
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page, outDir }) => {
  const idle = () => page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 200000 });
  const files = ['person.mp4', 'trim.mp4', 'face.mp4', 'cuts.mp4', 'three.mp4', 'side.mp4'].map((f) => path.join(process.env.MANY, f));
  await page.click('#to-pmv');
  await page.setInputFiles('#pmv-files', files);
  ok('everything is in without tapping it', await page.locator('#pmv-list [aria-pressed=true]').count() === 7);
  await page.screenshot({ path: path.join(outDir, 'pmv-list.png') });
  await page.click('#pmv-next');
  ok('without a song there is nothing to cut to', await page.isHidden('#pmv-cut-row') && await page.isHidden('#pmv-length-row'));
  await page.setInputFiles('#pmv-music', { name: 'song.wav', mimeType: 'audio/wav', buffer: song(44) });
  ok('with one, it cuts to the beat', await page.isChecked('#pmv-cut') && await page.inputValue('#pmv-length') === '60');
  await page.screenshot({ path: path.join(outDir, 'pmv-music.png') });
  await page.selectOption('#pmv-length', '30');
  const began = Date.now();
  await page.click('#pmv-go');
  await idle();
  const made = await page.evaluate(() => { const c = window.__clips.at(-1); return { state: c.state, info: c.info, alert: c.body.querySelector('.alert pre')?.textContent }; });
  ok('a PMV comes out, as long as asked', made.state === 'done' && Math.abs(made.info.duration - 30) < 0.1 && made.info.audio === 'aac', `${JSON.stringify(made)} in ${((Date.now() - began) / 1000).toFixed(0)} s`);
  if (made.state !== 'done') return;
  // Where the picture changes altogether, against where the drums are in the same file.
  const seen = await page.evaluate(async () => {
    const { ALL_FORMATS, AudioSampleSink, BlobSource, Input, VideoSampleSink } = await import('./lib/mediabunny/mediabunny.min.mjs');
    const input = new Input({ source: new BlobSource(window.__clips.at(-1).out), formats: ALL_FORMATS });
    const c = new OffscreenCanvas(18, 32).getContext('2d', { willReadFrequently: true });
    const cuts = []; let last = null; let end = 0; let gap = 0; let before = null;
    for await (const s of new VideoSampleSink(await input.getPrimaryVideoTrack()).samples()) {
      s.draw(c, 0, 0, 18, 32);
      const px = c.getImageData(0, 0, 18, 32).data;
      if (last) { let d = 0; for (let i = 0; i < px.length; i++) d += Math.abs(px[i] - last[i]); if (d / px.length > 14) cuts.push(s.timestamp); gap = Math.max(gap, s.timestamp - before); }
      last = px; before = s.timestamp; end = s.timestamp + s.duration; s.close();
    }
    const drums = []; let level = 0; let quiet = 1;
    for await (const s of new AudioSampleSink(await input.getPrimaryAudioTrack()).samples()) {
      const d = new Float32Array(s.numberOfFrames); s.copyTo(d, { planeIndex: 0, format: 'f32-planar' });
      for (let i = 0; i < d.length; i += 64) { let p = 0; for (let j = i; j < i + 64 && j < d.length; j++) p = Math.max(p, Math.abs(d[j])); level = Math.max(p, level * 0.985); if (p > quiet * 1.8 && p > 0.05) { const t = s.timestamp + i / s.sampleRate; if (!drums.length || t - drums.at(-1) > 0.25) drums.push(t); } quiet = quiet * 0.9 + p * 0.1; }
      s.close();
    }
    return { cuts, drums, end, gap };
  });
  const off = seen.cuts.map((t) => Math.min(...seen.drums.map((d) => Math.abs(d - t))));
  const on = off.filter((d) => d < 0.06).length;
  ok('the cuts are on the drums', seen.cuts.length > 20 && on > seen.cuts.length * 0.85, `${on} of ${seen.cuts.length} cuts, ${seen.drums.length} drums`);
  ok('no holes in the picture, and it lasts to the end', seen.gap < 0.2 && Math.abs(seen.end - 30) < 0.1, `${seen.gap.toFixed(3)} ${seen.end.toFixed(2)}`);
  await page.locator('#clips > li').last().locator('text=Mix it again').click();
  await idle();
  ok('it can be mixed again', await page.evaluate(() => window.__clips.at(-1).state) === 'done');
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator('a[download]').last().click()]);
  await d.saveAs(path.join(outDir, 'mixed.mp4'));
  ok('the file is not empty', fs.statSync(path.join(outDir, 'mixed.mp4')).size > 200000);
};
