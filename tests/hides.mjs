// Paints every simple style over a picture of pure noise and looks for any of it left inside a cover.
// node tests/hides.mjs <chrome>
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url).pathname;
const server = http.createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname;
  if (p === '/') return r.writeHead(200, { 'content-type': 'text/html' }).end('<p>');
  if (!fs.existsSync(root + p)) return r.writeHead(404).end();
  return r.writeHead(200, { 'content-type': 'text/javascript' }).end(fs.readFileSync(root + p));
}).listen(0);
const browser = await chromium.launch({ executablePath: process.argv[2] });
const page = await browser.newPage();
await page.goto(`http://localhost:${server.address().port}/`);
const found = await page.evaluate(async () => {
  const { DEFAULTS, makeBrushes, paintFrame } = await import('/js/covers.js');
  const out = [];
  const mask = (w, h) => ({ x: 0.3, y: 0.3, w, h, cx: 0.3 + w / 2, cy: 0.3 + h / 2, mw: 64, mh: 64, a: new Uint8Array(4096).fill(255) });
  for (const [W, H] of [[1080, 1920], [1920, 1080], [362, 640], [720, 720], [2160, 3840]]) {
    const noise = new ImageData(W, H);
    for (let i = 0; i < W * H; i++) { const v = Math.random() < 0.5 ? 0 : 255; noise.data.set([v, v, v, 255], i * 4); }
    for (const careful of W > 2000 ? [false] : [false, true]) {
      const brushes = makeBrushes({ willReadFrequently: careful });
      for (const style of ['pixelate', 'blur', 'black']) {
        for (const pixel of [3, 6, 15]) for (const part of style === 'black' ? ['breasts', 'bum'] : ['breasts']) {
          const strip = style === 'black' && part === 'breasts' ? 0.2 : 0; // a bar is a thin strip: it leaves this much at the top and bottom
          const point = (t, b) => ({ t, cx: b.x + b.w / 2, cy: b.y + b.h / 2, ...b });
          const boxes = [{ x: 0.1, y: 0.1, w: 0.3, h: 0.2 }, { x: 0.6, y: 0.55, w: 0.05, h: 0.04 }, { x: 0.9, y: 0.9, w: 0.2, h: 0.2 }];
          const bar = { x: 0.55, y: 0.2, w: 0.2, h: 0.1, long: 0.2, tall: 0.05, tilt: 0.4 };
          const plan = { tracks: [...boxes, bar].map((b) => ({ part, points: [point(0, b), point(1, b)] })), men: [], hers: [], cuts: [] };
          const settings = { ...structuredClone(DEFAULTS), style, pixel, cover: 100, message: '' };
          const drawn = { mode: 'cover', from: 0, to: 1, at: 0.5, mask: mask(0.2, 0.2) };
          for (const marks of [[], [drawn]]) {
            const c = new OffscreenCanvas(W, H).getContext('2d', { alpha: false, willReadFrequently: true });
            c.putImageData(noise, 0, 0);
            // A black bar under drawn pixels makes dark blocks beside light ones, which are not detail: leave the bars out.
            paintFrame(c, W, H, marks.length && style === 'black' ? { ...plan, tracks: [] } : plan, marks, 0.5, settings, brushes);
            const { data } = c.getImageData(0, 0, W, H);
            const at = (x, y) => data[(y * W + x) * 4];
            // Neighbours that differ a lot, of all neighbours. In the noise it is half of them.
            const sharp = (inside) => {
              let n = 0;
              let all = 0;
              for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) { if (!inside(x, y)) continue; all++; if (Math.abs(at(x, y) - at(x + 1, y)) > 60) n++; }
              return n / all;
            };
            const areas = marks.length ? [(x, y) => x > 0.3 * W + 1 && x < 0.5 * W - 2 && y > 0.3 * H + 1 && y < 0.5 * H - 2]
              : [...boxes.map((b) => (x, y) => x >= Math.ceil(b.x * W) && x < Math.floor((b.x + b.w) * W) - 1 && y >= Math.ceil((b.y + b.h * strip) * H) && y < Math.floor((b.y + b.h * (1 - strip)) * H)),
                (x, y) => { const [dx, dy] = [x + 0.5 - 0.65 * W, y + 0.5 - 0.25 * H]; return Math.abs(dx * Math.cos(0.4) + dy * Math.sin(0.4)) < 0.1 * W - 2 && Math.abs(dy * Math.cos(0.4) - dx * Math.sin(0.4)) < 0.025 * W - 2; }];
            areas.forEach((a, i) => { const s = sharp(a); if (!(s < 0.002)) out.push(`${W}x${H} ${style} ${part} ${pixel}%${careful ? ' careful' : ''} ${marks.length ? 'drawn' : i}: ${(s * 100).toFixed(1)}%`); });
          }
        }
      }
    }
  }
  // With a bar and words on her, what is added by hand is pixelated: no black, no words.
  const [W, H] = [720, 1280];
  const c = new OffscreenCanvas(W, H).getContext('2d', { alpha: false, willReadFrequently: true });
  const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.06 };
  const track = { part: 'breasts', points: [0, 1].map((t) => ({ t, cx: box.x + box.w / 2, cy: box.y + box.h / 2, ...box })) };
  const plan = { tracks: [track], men: [], hers: [], cuts: [] };
  const settings = { ...structuredClone(DEFAULTS), style: 'black', message: 'BLOCKED' };
  const spot = { part: 'bum', points: [0, 1].map((t) => ({ t, cx: 0.5, cy: 0.7, w: 0.3, h: 0.1 })) };
  for (const [name, mark, [x, y]] of [['drawn', { mode: 'cover', from: 0, to: 1, at: 0.5, mask: mask(0.3, 0.2) }, [0.45, 0.4]], ['from Quick check', { mode: 'cover', from: 0, to: 1, points: spot.points }, [0.5, 0.7]]]) {
    for (let j = 0; j < H; j += 4) for (let i = 0; i < W; i += 4) { c.fillStyle = (i + j) % 8 ? '#ff8040' : '#c04010'; c.fillRect(i, j, 4, 4); }
    paintFrame(c, W, H, plan, [mark], 0.5, settings, makeBrushes());
    const { data } = c.getImageData((x - 0.08) * W, (y - 0.03) * H, 0.16 * W, 0.06 * H);
    for (let i = 0; i < data.length; i += 4) if (data[i] < 120 || data[i + 2] > 120) { out.push(`${name} is not plain pixels: ${data.slice(i, i + 3)}`); break; }
    const bar = c.getImageData(0.12 * W, 0.11 * H, 1, 1).data;
    if (bar[0] + bar[1] + bar[2] > 30) out.push('the bar on her is gone');
  }
  return out;
});
console.log(found.length ? `FAIL something shows through\n${found.join('\n')}` : 'PASS nothing shows through any cover');
await browser.close();
server.close();
process.exitCode = found.length ? 1 : 0;
