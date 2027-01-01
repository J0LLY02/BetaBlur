// Things going wrong at awkward moments: Stop between two clips, the engine stopping in a batch, a second
// window, closing the editor too soon, no internet, and a shared clip nobody picked up.
// Also changing a clip from a big batch in Solid. ONLY=<part of a name> runs some of them.
// node tests/sturdy.mjs <chrome> <short clip> <clip of a person>
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PHONE } from './phone.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const [chrome, clip, person] = process.argv.slice(2);
const root = process.env.ROOT || path.resolve(import.meta.dirname, '..');
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, pass ? '' : extra); if (!pass) process.exitCode = 1; };
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', json: 'application/json' };
const server = http.createServer((q, r) => {
  const f = path.join(root, new URL(q.url, 'http://x').pathname.slice(1) || 'index.html');
  if (!fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream', 'content-length': fs.statSync(f).size });
  fs.createReadStream(f).pipe(r);
}).listen(0);
const base = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: chrome });
const settings = JSON.stringify({ parts: { face: true } });

/** A fresh phone with the site open. `early` runs before the page does. */
async function phone(early = null, more = {}) {
  const context = await browser.newContext({ ...PHONE, deviceScaleFactor: 1, ...more });
  await context.addInitScript((s) => { localStorage['clip-cover-settings'] ??= s; }, settings);
  if (early) await context.addInitScript(early);
  const page = await context.newPage();
  page.on('pageerror', (e) => ok('no page error', false, e.message));
  await page.goto(base);
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  return page;
}
const add = async (page, n = 1, from = 0, what = clip) => {
  await page.setInputFiles('#files', Array.from({ length: n }, (_, i) => ({ name: `clip${from + i}.mp4`, mimeType: 'video/mp4', buffer: fs.readFileSync(what) })));
  await page.waitForFunction((all) => window.__clips.length === all && window.__clips.every((c) => c.info), n + from);
};
const idle = (page) => page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 90000 });
const states = (page) => page.evaluate(() => window.__clips.map((c) => `${c.state}: ${c.status.textContent}`));
const plays = (page, i = 0) => page.evaluate(async (n) => { try { return (await window.__clips[n].out.slice(0, 50000).arrayBuffer()).byteLength; } catch (e) { return e.name; } }, i);
/** Keeps hold of the engine, and can hide a message from it, or stop it. */
const engine = () => {
  const Real = Worker;
  window.Worker = function (...a) { const w = new Real(...a); window.__engine = w; return w; };
};

const jobs = {
  async 'stop between two clips'() {
    const page = await phone(engine);
    await add(page, 3);
    // Stop is tapped after the engine has finished the first clip, before the page has heard.
    await page.evaluate(() => {
      const hear = window.__engine.onmessage;
      window.__engine.onmessage = (e) => { if (e.data.type === 'done') { window.__engine.onmessage = hear; document.querySelector('#go').click(); } hear(e); };
    });
    await page.click('#go');
    await idle(page);
    const s = await states(page);
    ok('Stop between two clips stops the rest', s[0].startsWith('done') && s[1] === 'ready: Stopped' && s[2] === 'ready: Stopped', s.join(' | '));
  },
  async 'the engine stops in a batch'() {
    const page = await phone(engine);
    await add(page, 3);
    await page.click('#go');
    await page.waitForFunction(() => window.__clips[1].state === 'working', null, { timeout: 60000 });
    await page.evaluate(() => window.__engine.onerror({ message: 'test crash', preventDefault() {} }));
    await idle(page);
    const s = await states(page);
    ok('the others are still made', s[0].startsWith('done') && s[1].startsWith('error') && s[2].startsWith('done'), s.join(' | '));
    ok('a clip finished before that still plays', await plays(page) > 1000, String(await plays(page)));
  },
  async 'a second window'() {
    const page = await phone();
    await add(page);
    await page.click('#go');
    await idle(page);
    const second = await page.context().newPage();
    await second.goto(base);
    await second.waitForFunction(() => document.body.dataset.ready === '1');
    await second.waitForTimeout(500);
    ok('a second window leaves finished clips alone', await plays(page) > 1000, String(await plays(page)));
    await page.close();
    await second.reload();
    await second.waitForFunction(() => document.body.dataset.ready === '1');
    const left = () => second.evaluate(async () => { const all = []; for await (const [n, d] of (await navigator.storage.getDirectory()).entries()) if (/^finished/.test(n)) for await (const f of d.keys()) all.push(`${n}/${f}`); return all; }).catch((e) => { if (/NotFoundError/.test(e.message)) return ['one went while it was being listed']; throw e; });
    for (let i = 0; i < 20 && (await left()).length; i++) await second.waitForTimeout(100);
    ok('and clears up once the first is closed', (await left()).length === 0, String(await left()));
  },
  async 'closing the editor'() {
    const page = await phone();
    await add(page);
    await page.click('#go');
    await idle(page);
    const open = async () => {
      await page.evaluate(() => { location.hash = `clip/${window.__clips[0].id}`; });
      await page.click('text=Add or remove covers');
      await page.waitForFunction(() => document.querySelector('#edit-video').readyState >= 2);
    };
    await open();
    await page.evaluate(() => { document.querySelector('#edit-play').click(); document.querySelector('#edit-cancel').click(); });
    await page.waitForTimeout(300);
    ok('closing straight after Play is quiet', await page.locator('.alert').count() === 0, (await page.locator('.alert pre').allTextContents()).join());
    await page.evaluate(() => { document.querySelector('#alerts').replaceChildren(); });
    await open();
    const r = await page.locator('#overlay').boundingBox();
    await page.mouse.move(r.x + 50, r.y + 50);
    await page.mouse.down();
    await page.mouse.move(r.x + 90, r.y + 90);
    await page.keyboard.press('Escape');
    await page.mouse.move(r.x + 120, r.y + 120);
    await page.mouse.up();
    await page.waitForTimeout(300);
    ok('so is closing while drawing', await page.locator('.alert').count() === 0, (await page.locator('.alert pre').allTextContents()).join());
    await page.evaluate(() => { document.querySelector('#alerts').replaceChildren(); });
    await open();
    await page.click('[data-tool=draw]');
    await page.mouse.move(r.x + 50, r.y + 50);
    await page.mouse.down();
    await page.mouse.move(r.x + 90, r.y + 90, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelectorAll('#edit-marks .chip').length === 1 || /Nothing found/.test(document.querySelector('#edit-hint').textContent), null, { timeout: 20000 }).catch(() => {});
    ok('and drawing works the next time', await page.locator('#edit-marks .chip').count() === 1 || /Nothing found/.test(await page.textContent('#edit-hint')), await page.textContent('#edit-hint'));
  },
  async 'no internet'() {
    const page = await phone();
    await page.evaluate(() => navigator.serviceWorker.ready);
    // The detector has never been fetched, and now it cannot be.
    await page.context().route(/\/(models|lib\/(litert|ort))\//, (r) => r.abort());
    await page.context().setOffline(true);
    await add(page);
    await page.click('#go');
    await idle(page);
    const said = await page.textContent('.clip-body .alert p').catch(() => '');
    ok('says it needs the internet once', /internet/.test(said), said);
    await page.evaluate(() => { location.hash = 'link'; });
    await page.fill('#link-url', 'https://video.test/clip.mp4');
    await page.click('#link-get');
    await page.waitForSelector('#alerts .alert');
    const link = await page.textContent('#alerts .alert p');
    ok('a link says so too', /internet/.test(link), link);
    await page.context().unroute(/\/(models|lib\/(litert|ort))\//);
    await page.context().setOffline(false);
    await page.evaluate(() => { location.hash = ''; });
    await page.click('#go');
    await idle(page);
    ok('and it works once it is back', (await states(page))[0].startsWith('done'), (await states(page)).join());
  },
  async 'opened once, then offline'() {
    const page = await phone();
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.waitForFunction(async () => (await (await caches.open((await caches.keys())[0])).keys()).some((r) => /js\/worker\.js$/.test(r.url)), null, { timeout: 8000 }).catch(() => {});
    await page.context().setOffline(true);
    const up = await page.goto(base).then(() => page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 5000 })).then(() => true, () => false);
    ok('opens with no internet after one visit', up);
  },
  async 'changing a clip from a big batch'() {
    const page = await phone(() => { localStorage['clip-cover-settings'] = JSON.stringify({ style: 'solid', head: false }); });
    await add(page, 4, 0, person);
    await page.click('#go');
    await idle(page);
    const done = await states(page);
    ok('four Solid clips are made, and their outlines let go of', done.every((s) => s.startsWith('done')) && await page.evaluate(() => window.__clips.every((c) => !c.plan)), done.join(' | '));
    await page.evaluate(() => { location.hash = `clip/${window.__clips[2].id}`; });
    await page.click('text=Add or remove covers');
    await page.waitForFunction(() => document.querySelector('#editor').open && document.querySelector('#edit-video').readyState >= 2, null, { timeout: 60000 });
    await page.waitForTimeout(200);
    const filled = await page.evaluate(() => { const c = document.querySelector('#preview'); const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height); let n = 0; for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 16) < 6 && Math.abs(data[i + 2] - 18) < 6) n++; return n / (data.length / 4); });
    ok('it can still be changed, and shows its covers', filled > 0.1 && (await states(page))[2] === done[2], `${filled} ${(await states(page))[2]}`);
    await page.click('#edit-cancel');
    ok('its finished video is still there', await page.evaluate(() => !!window.__clips[2].li.querySelector('video')));
    await page.evaluate(() => { location.hash = `clip/${window.__clips[1].id}`; });
    await page.click('text=Add or remove covers');
    await page.evaluate(() => document.querySelector('#go').click());
    await idle(page);
    ok('stopping that leaves it as it was', (await states(page))[1] === done[1], (await states(page))[1]);
  },
  async 'many clips'() {
    const page = await phone();
    await page.evaluate(() => localStorage.setItem('clip-cover-autosave', 'no'));
    await add(page, 10);
    await page.click('#go');
    await idle(page);
    const loaded = () => page.evaluate(() => [...document.querySelectorAll('#clips video')].map((v) => (v.src ? 1 : 0)));
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForFunction(() => !document.querySelectorAll('#clips video')[9].src, null, { timeout: 5000 }).catch(() => {});
    const top = await loaded();
    ok('only videos near the screen are loaded', top.length === 10 && top[0] === 1 && top[9] === 0, String(top));
    const tall = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.evaluate(() => scrollTo(0, 1e6));
    await page.waitForFunction(() => document.querySelectorAll('#clips video')[9].readyState > 0, null, { timeout: 5000 }).catch(() => {});
    const end = await loaded();
    ok('the rest load as they come up, and nothing jumps', end[9] === 1 && end[0] === 0 && Math.abs(tall - await page.evaluate(() => document.documentElement.scrollHeight)) < 4, `${end} ${tall}`);
  },
  async 'damaged lists'() {
    const page = await phone(() => {
      localStorage['clip-cover-posts'] = '{"user":5,"posts":[null,{"id":"1"},{"id":"2","name":"kept.mp4","audience":"s","tags":["Beta"],"niches":[],"text":"x"}]}';
      localStorage['clip-cover-favourites'] = '[null,{"name":"Anna","stars":"x","tags":7},3]';
      localStorage['clip-cover-looks'] = '[null,{"name":"Mine","settings":{"style":"blur","colour":"url(x)"}}]';
      localStorage['clip-cover-timings'] = '[1,{"text":"a"}]';
      localStorage['clip-cover-links'] = '{"a":1}';
      localStorage['clip-cover-tips'] = '5';
    });
    const see = async (hash, what) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(150); return page.textContent(what); };
    ok('the app opens, and keeps what is good', /kept/.test(await see('posts', '#posts-list')) && /Anna/.test(await see('people', '#fav-list')) && /Mine/.test(await see('looks', '#looks-list')) && /Nothing yet/.test(await see('timings', '#timings-none')));
    ok('nothing is reported', await page.locator('.alert').count() === 0);
  },
  async 'a shared clip nobody picked up'() {
    const page = await phone();
    await page.evaluate(async (bytes) => {
      await (await caches.open('shared-in')).put('shared/0', new Response(new Uint8Array(bytes), { headers: { 'content-type': 'video/mp4', 'x-name': 'left.mp4' } }));
    }, [...fs.readFileSync(clip)]);
    await page.reload();
    await page.waitForFunction(() => window.__clips.length === 1, null, { timeout: 5000 }).catch(() => {});
    ok('it is there the next time', await page.evaluate(() => window.__clips[0]?.file.name) === 'left.mp4');
    ok('and not kept behind the scenes', await page.evaluate(async () => (await (await caches.open('shared-in')).keys()).length) === 0);
  },
};
await Promise.all(Object.entries(jobs).filter(([name]) => name.includes(process.env.ONLY || '')).map(([name, job]) => job().catch((e) => ok(name, false, e.message.split('\n')[0]))));
await browser.close();
server.close();
