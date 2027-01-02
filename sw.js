// Lets the site work offline, and receives videos shared from the gallery.
const FILES = 'site-1.1.0'; // change this when anything in BIG changes
const SHARED = 'shared-in';
const BIG = /\/(lib|models|icons)\//;

/** What the app needs to open with no internet, kept from the first visit. The big files are kept once they are used. */
const SMALL = [
  './', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/background.js', 'js/badge.js', 'js/beat.js', 'js/body.js', 'js/button.js',
  'js/cage.js', 'js/check.js', 'js/covers.js', 'js/crew.js', 'js/cutlist.js', 'js/cuts.js', 'js/detector.js', 'js/device.js', 'js/doubts.js',
  'js/editor.js', 'js/eyes.js', 'js/favourites.js', 'js/ghostlooks.js', 'js/glass.js', 'js/helper.js', 'js/hits.js', 'js/join.js',
  'js/left.js', 'js/links.js', 'js/lite.js', 'js/long.js', 'js/looks.js', 'js/marks.js', 'js/men.js', 'js/mix.js', 'js/motion.js',
  'js/niches.js', 'js/outline.js', 'js/pages.js', 'js/pmv.js', 'js/post.js', 'js/posting.js', 'js/presets.js', 'js/preview.js', 'js/reel.js',
  'js/scan.js', 'js/settings.js', 'js/shotpage.js', 'js/shots.js', 'js/steady.js', 'js/strays.js', 'js/timings.js', 'js/tone.js', 'js/whole.js', 'js/worker.js',
  'icons/mosaic-logo.png', 'icons/badge.png', 'icons/logo-192.png', 'lib/quicksand/quicksand-latin-wght-normal.woff2',
  'lib/mediabunny/mediabunny.min.mjs',
];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(FILES).then((cache) => Promise.all(SMALL.map((f) => cache.add(new Request(f, { cache: 'no-cache' })).catch(() => {})))));
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== FILES && k !== SHARED) await caches.delete(k);
  await clients.claim();
})()));

/**
 * Tells the app something was shared, if it is open on this phone's screen, so
 * the clips in it are not lost to opening it again. False if nobody answers.
 */
async function hand(message) {
  if (!/Android/.test(navigator.userAgent)) return false;
  const open = await clients.matchAll({ type: 'window' });
  const asked = open.map((client) => new Promise((answer, no) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e) => (e.data ? answer(true) : no());
    client.postMessage(message, [port2]);
    setTimeout(no, 1500);
  }));
  return Promise.any(asked).catch(() => false);
}

async function receive(request) {
  // Told nothing new to open, the phone just shows the app as it is.
  const reply = async (search) => ((await hand({ type: 'shared', search })) ? new Response(null, { status: 204 }) : Response.redirect(`./${search}`, 303));
  try {
    const form = await request.formData();
    const words = ['url', 'text', 'title'].map((k) => form.get(k)).filter((v) => typeof v === 'string' && v).join('\n').slice(0, 4000);
    if (words && !form.getAll('video').some((f) => typeof f !== 'string' && f.size)) return reply(`?link=${encodeURIComponent(words)}`);
    const cache = await caches.open(SHARED);
    for (const old of await cache.keys()) await cache.delete(old);
    let n = 0;
    for (const file of form.getAll('video')) {
      if (typeof file === 'string') continue;
      await cache.put(`shared/${n++}`, new Response(file, {
        headers: { 'content-type': file.type || 'video/mp4', 'x-name': encodeURIComponent(file.name || 'clip.mp4') },
      }));
    }
    return reply(n ? '?shared=1' : '?shared=empty');
  } catch (e) {
    return Response.redirect(`./?shared=${encodeURIComponent(String(e?.message || e).slice(0, 80))}`, 303);
  }
}

async function serve(request) {
  const cache = await caches.open(FILES);
  const big = BIG.test(new URL(request.url).pathname);
  if (big) { // large files never change within a version: use the saved copy
    const hit = await cache.match(request);
    if (hit) return hit;
  }
  try {
    // Always ask the site if a small file has changed. Without this, Chrome
    // reuses its own copy for 10 minutes and the page stays on the old version.
    let res = await (big ? fetch(request) : fetch(request.url, { cache: 'no-cache', signal: request.signal }));
    if (!big && res.status === 200) { // and stop Chrome reusing the copy it holds in memory
      const headers = new Headers(res.headers);
      headers.set('cache-control', 'no-cache');
      res = new Response(res.body, { status: 200, headers });
    }
    if (res.status === 200) {
      const save = cache.put(request, res.clone()).catch(() => {});
      if (!big) await save;
    }
    return res;
  } catch (e) {
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (url.searchParams.has('check')) return; // the page looking for a newer version
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')) e.respondWith(receive(e.request));
  else if (e.request.method === 'GET') e.respondWith(serve(e.request));
});
