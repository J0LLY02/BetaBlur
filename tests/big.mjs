// The bigger model on a (software) graphics chip: node tests/big.mjs <chrome> <clip>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const [chrome, clip] = process.argv.slice(2);
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm', json: 'application/json' };
const server = http.createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname;
  const f = p === '/clip.mp4' ? clip : path.join(root, p);
  if (p === '/') { r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html>'); return; }
  if (!fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream', 'content-length': fs.statSync(f).size });
  fs.createReadStream(f).pipe(r);
}).listen(0);
const browser = await chromium.launch({ executablePath: chrome, args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan'] });
const page = await browser.newPage();
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text().slice(0, 300)));
await page.goto(`http://localhost:${server.address().port}/`);
const seen = await page.evaluate(async () => {
  const { createDetector } = await import('/js/detector.js');
  const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('/lib/mediabunny/mediabunny.min.mjs');
  const input = new Input({ source: new BlobSource(await (await fetch('/clip.mp4')).blob()), formats: ALL_FORMATS });
  const sink = new VideoSampleSink(await input.getPrimaryVideoTrack());
  const out = {};
  for (const [name, bigLimit] of [['small', 0], ['both', Infinity]]) {
    const det = await createDetector({ bigLimit });
    const sample = await sink.getSample(0.5);
    out[name] = { kind: det.kind, note: det.gpuNote, dets: (await det.detect(sample)).dets.filter((d) => d.s > 0.2).map((d) => [d.c, +d.s.toFixed(2)]) };
    out[name].after = det.gpuNote;
    sample.close();
  }
  return out;
});
console.log(JSON.stringify(seen, null, 1));
const best = (l) => Object.fromEntries(l.map(([c, s]) => [c, s]).reverse());
const [a, b] = [best(seen.small.dets), best(seen.both.dets)];
const pass = seen.both.kind === 'webgpu' && /bigger model \d+ ms$/.test(seen.both.after) && !/bigger/.test(seen.small.note) && Object.keys(a).every((c) => (b[c] || 0) >= a[c] - 0.02);
console.log(pass ? 'PASS' : 'FAIL', 'the bigger model helps and nothing the small one saw is lost');
process.exitCode = pass ? 0 : 1;
await browser.close();
server.close();
