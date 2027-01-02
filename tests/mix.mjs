// The PMV editor, from start to finish. Run by browser.mjs with HOOK=tests/mix.mjs and MANY= a folder with the test clips.
import path from 'node:path';
import { song } from './song.mjs';
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
export default async ({ page, outDir }) => {
  const idle = () => page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 200000 });
  await page.click('#to-pmv');
  await page.setInputFiles('#pmv-files', ['person.mp4', 'trim.mp4', 'face.mp4', 'cuts.mp4', 'three.mp4', 'side.mp4'].map((f) => path.join(process.env.MANY, f)));
  await page.click('#pmv-next');
  await page.setInputFiles('#pmv-music', { name: 'song.wav', mimeType: 'audio/wav', buffer: song(44) });
  await page.selectOption('#pmv-length', '30');
  await page.click('#pmv-go');
  await idle();
  const shot = (name) => page.screenshot({ path: path.join(outDir, `${name}.png`) });
  const plan = () => page.evaluate(() => { const { plan, undo, pictures } = window.__clips.at(-1).mix; return { ...plan, undo: undo.length, pictures: pictures.size }; });
  const clock = () => page.evaluate(() => document.querySelector('#mix-time').textContent);
  const open = (name) => page.waitForFunction((n) => document.body.dataset.page === n, name);
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const whole = (p) => p.pieces.every((x, i) => near(x.from, i ? p.pieces[i - 1].from + p.pieces[i - 1].long : 0)) && near(p.pieces.at(-1).from + p.pieces.at(-1).long, p.total);
  const first = await plan();
  await page.locator('#clips > li').last().locator('text=Edit it').click();
  await open('mix');
  await page.waitForTimeout(900);
  await shot('mix');
  ok('every piece is on the strip with its picture', await page.locator('#mix-track .piece').count() === first.pieces.length && await page.evaluate(() => [...document.querySelectorAll('.piece canvas')].every((c) => c.width !== 300)));
  const light = () => page.evaluate(() => { const c = document.querySelector('#mix-view'); const t = new OffscreenCanvas(16, 16).getContext('2d'); t.imageSmoothingQuality = 'high'; t.drawImage(c, 0, 0, 16, 16); return [...t.getImageData(0, 0, 16, 16).data]; });
  const apart = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
  ok('the picture shows', Math.max(...(await light()).filter((_, i) => i % 4 < 3)) > 30);

  // Playing: it keeps up with the song, and shows the right clips.
  await page.click('#mix-play');
  const heard = await page.evaluate(async () => {
    const list = []; const began = performance.now();
    while (performance.now() - began < 5000) { await new Promise((r) => requestAnimationFrame(r)); list.push([performance.now() - began, document.querySelector('#mix-strip').scrollLeft / 96]); }
    return list;
  });
  const moved = heard.filter(([, t]) => t > 0.05);
  const pace = (moved.at(-1)[1] - moved[0][1]) / ((moved.at(-1)[0] - moved[0][0]) / 1000);
  ok('it plays at the right speed', Math.abs(pace - 1) < 0.06 && moved[0][0] < 1500, `${pace.toFixed(3)}, began after ${Math.round(moved[0][0])} ms`);
  await shot('mix-playing');
  await page.click('#mix-play');
  await page.waitForTimeout(100);
  ok('Stop stops it', await page.textContent('#mix-play') === 'Play' && await clock() === (await page.waitForTimeout(400), await clock()));

  // The picture at a few places is the one that the finished video has there.
  const compare = async () => {
    const p = await plan();
    const offs = [];
    for (const i of p.pieces.flatMap((x, k) => (x.hit || p.words.some((w) => w.from < x.from + 0.3 && w.from + w.long > x.from) ? [] : [k])).filter((_, k) => k % 3 === 1).slice(0, 5)) {
      await page.evaluate((n) => document.querySelectorAll('.piece')[n].click(), i);
      await page.waitForTimeout(500);
      const now = await light();
      const made = await page.evaluate(async (t) => {
        const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('./lib/mediabunny/mediabunny.min.mjs');
        const input = new Input({ source: new BlobSource(window.__clips.at(-1).out), formats: ALL_FORMATS });
        const s = await new VideoSampleSink(await input.getPrimaryVideoTrack()).getSample(t);
        const c = new OffscreenCanvas(16, 16).getContext('2d'); c.imageSmoothingQuality = 'high'; s.draw(c, 0, 0, 16, 16); s.close(); input.dispose();
        return [...c.getImageData(0, 0, 16, 16).data];
      }, p.pieces[i].from + 0.03);
      offs.push(apart(now, made));
    }
    return offs;
  };
  const same = await compare();
  ok('the editor shows what the video has', same.every((d) => d < 12), same.map((d) => d.toFixed(1)).join(' '));

  // Changing one piece
  await page.evaluate(() => document.querySelectorAll('.piece')[6].click());
  await page.waitForFunction(() => /Piece 7 /.test(document.querySelector('#mix-piece').textContent));
  await page.click('text=Swap the clip');
  await open('swap');
  await page.waitForTimeout(600);
  await shot('swap');
  const which = await page.evaluate((now) => { const { clips } = window.__clips.at(-1).mix; return clips.map((c, k) => k).filter((k) => k !== now).sort((a, b) => clips[b].long - clips[a].long)[0]; }, first.pieces[6].clip);
  await page.locator('#swap-list button').nth(which).click();
  await open('mix');
  let p = await plan();
  ok('a piece takes another clip, as long as before', p.pieces[6].clip === which && near(p.pieces[6].long, first.pieces[6].long) && whole(p));
  await page.waitForFunction(() => document.querySelector('#mix-play').textContent === 'Stop', null, { timeout: 4000 });
  await page.waitForFunction(() => document.querySelector('#mix-play').textContent === 'Play', null, { timeout: 9000 });
  ok('it plays that piece, and goes back to it', /Piece 7 /.test(await page.textContent('#mix-piece')));
  await page.click('text=Pick the moment');
  await open('moment');
  await page.waitForTimeout(1200);
  ok('it shows where most is moving', await page.evaluate(() => { const b = [...document.querySelectorAll('#moment-busy i')]; return b.length > 2 && b.length <= 60 && b.every((i) => i.clientWidth > 1); }));
  const was = await page.textContent('#moment-time');
  await page.click('[data-nudge="0.05"]'); await page.click('[data-nudge="0.05"]');
  await page.locator('#moment-at').evaluate((n) => { n.value = Number(n.max) / 2; n.dispatchEvent(new Event('input')); n.dispatchEvent(new Event('change')); });
  await page.waitForTimeout(700);
  await shot('moment');
  const at = await page.evaluate(() => Number(document.querySelector('#moment-at').value));
  await page.click('#moment-use');
  await open('mix');
  p = await plan();
  ok('another moment of the clip', Math.abs(p.pieces[6].at - at) < 0.06 && whole(p), `${was} to ${p.pieces[6].at}`);
  await page.click('#mix-hits button[value=flash]');
  ok('another effect', (await plan()).pieces[6].hit === 'flash' && await page.getAttribute('#mix-hits button[value=flash]', 'aria-pressed') === 'true');
  await page.click('#mix-join');
  const joined = await plan();
  ok('joined to the next', joined.pieces.length === p.pieces.length - 1 && whole(joined), await page.textContent('#says'));
  await page.click('#mix-split');
  ok('and cut in two again', (await plan()).pieces.length === p.pieces.length && whole(await plan()));
  const steps = (await plan()).undo;
  await page.click('#mix-undo'); await page.click('#mix-undo');
  const back = await plan();
  ok('Undo goes back a step at a time', back.undo === steps - 2 && JSON.stringify(back.pieces.map((x) => x.at)) === JSON.stringify(p.pieces.map((x) => x.at)));

  // All of it
  await page.click('text=Words on the beat');
  await open('words');
  await page.fill('#words-lines', 'BLOCKED\nNOT FOR YOU\nKEEP WATCHING');
  ok('it says how many lines come up', /All 3 come up/.test(await page.textContent('#words-says')), await page.textContent('#words-says'));
  await page.click('#words-some');
  ok('it can think of some', (await page.inputValue('#words-lines')).split('\n').length === 8);
  await page.fill('#words-lines', 'BLOCKED\nNOT FOR YOU\nKEEP WATCHING');
  await shot('words');
  await page.click('#words-done');
  await open('mix');
  await page.waitForTimeout(2600);
  await shot('mix-words');
  p = await plan();
  ok('the words are on the strip', p.words.length === 3 && await page.locator('.said').count() === 3, JSON.stringify(p.words));
  await page.click('text=Mix it all again');
  await open('remix');
  await page.selectOption('#remix-speed', 'fast'); await page.selectOption('#remix-hit', 'mix'); await page.selectOption('#remix-part', 'own');
  await page.locator('#remix-start').evaluate((n) => { n.value = 10; n.dispatchEvent(new Event('input')); });
  await page.locator('#remix-start').evaluate((n) => n.dispatchEvent(new Event('change')));
  await page.waitForTimeout(300);
  await shot('remix');
  await page.click('#remix-go');
  await open('mix');
  const fast = await plan();
  ok('a faster mix, from where it was asked, with the same words', fast.pieces.length > p.pieces.length && near(fast.start, 10) && fast.words.length === 3 && new Set(fast.pieces.map((x) => x.hit)).size === 4, `${p.pieces.length} then ${fast.pieces.length}`);
  await page.waitForTimeout(3000);
  await page.click('#mix-play');
  await page.locator('#mix-strip').evaluate((n) => { n.scrollLeft = 96 * 12; });
  await page.waitForTimeout(500);
  ok('sliding the strip moves through it', /^0:12 /.test(await clock()), await clock());
  await shot('mix-slid');
  await page.click('#mix-make');
  await idle();
  const made = await page.evaluate(() => { const c = window.__clips.at(-1); return { state: c.state, info: c.info }; });
  ok('the changed PMV is made', made.state === 'done' && Math.abs(made.info.duration - fast.total) < 0.1, JSON.stringify(made));
  // A flash is white at first and then gone; a piece without one is as bright all through.
  const bright = await page.evaluate(async (list) => {
    const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('./lib/mediabunny/mediabunny.min.mjs');
    const input = new Input({ source: new BlobSource(window.__clips.at(-1).out), formats: ALL_FORMATS });
    const sink = new VideoSampleSink(await input.getPrimaryVideoTrack());
    const c = new OffscreenCanvas(8, 8).getContext('2d', { willReadFrequently: true });
    const at = async (t) => { const s = await sink.getSample(t); s.draw(c, 0, 0, 8, 8); s.close(); return c.getImageData(0, 0, 8, 8).data.reduce((a, v) => a + v, 0) / 256; };
    const out = [];
    for (const t of list) out.push(await at(t + 0.02) - await at(t + 0.3));
    input.dispose();
    return out;
  }, ['flash', ''].map((h) => fast.pieces.find((x) => x.hit === h && x.long > 0.4 && !fast.words.some((w) => w.from < x.from + 0.4 && w.from + w.long > x.from)).from));
  ok('a flash is in the video', bright[0] > 40 && Math.abs(bright[1]) < 25, bright.map((b) => b.toFixed(0)).join(' '));
  await page.locator('#clips > li').last().locator('text=Edit it').click();
  await open('mix');
  await page.waitForTimeout(600);
  ok('and is just like the one in the editor', JSON.stringify((await plan()).pieces) === JSON.stringify(fast.pieces));
  const like = await compare();
  ok('in pictures too', like.every((d) => d < 14), like.map((d) => d.toFixed(1)).join(' '));
  await page.click('#back');
  await open('cover');
  await page.evaluate(() => { location.hash = `#clip/${window.__clips[0].id}`; });
  await page.click('text=Remove this clip');
  await open('cover');
  await page.waitForTimeout(400);
  const there = await page.evaluate(async () => { const c = window.__clips.at(-1); const f = c.pmv.sources.map((p) => (p instanceof File ? p : p.out)); return [window.__clips.length, f.length, (await f[0].slice(0, 99).arrayBuffer().catch(() => null))?.byteLength]; });
  ok('a PMV keeps the clips it is made of', there.join() === '1,7,99', there.join());
};
