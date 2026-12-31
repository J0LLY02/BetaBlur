// Puts a "Send to Betablur" button on RedGIFs. Used two ways: by the add-on on a computer,
// and by a bookmark on a phone (js/phone-button.js), so it must stand alone in this one file.
globalThis.clipCoverButton = (send, words = {}) => {
  const ID = 'clip-cover-button';
  if (document.getElementById(ID)) return;
  const API = 'https://api.redgifs.com/v2/';
  const LABEL = 'Send to Betablur';
  const seen = (n) => { // how much of it is on the screen, in pixels
    const r = n.getBoundingClientRect();
    return Math.max(0, Math.min(innerWidth, r.right) - Math.max(0, r.left)) * Math.max(0, Math.min(innerHeight, r.bottom) - Math.max(0, r.top));
  };
  /** The name of the clip on the screen. */
  const current = () => {
    const items = [...document.querySelectorAll('[data-feed-item-id]')].map((n) => ({ n, area: seen(n), on: /_isActive\b/.test(n.className) })).filter((i) => i.area);
    items.sort((a, b) => b.on - a.on || b.area - a.area);
    const id = items[0]?.n.dataset.feedItemId || /\/(?:watch|ifr)\/([a-z0-9]+)/i.exec(location.pathname)?.[1];
    return id && /^[a-z0-9]+$/i.test(id) ? id.toLowerCase() : null;
  };
  let pass = null;
  const ask = async (path) => {
    for (let again = false; ; again = true) {
      if (!pass || again) pass = (await (await fetch(`${API}auth/temporary`)).json()).token;
      const res = await fetch(API + path, { headers: { Authorization: `Bearer ${pass}` } });
      if (res.ok) return res;
      if (res.status !== 401 || again) throw new Error(`RedGIFs said no (${res.status})`);
    }
  };
  const read = async (url, say) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`The video said no (${res.status})`);
    const total = Number(res.headers.get('content-length'));
    const parts = [];
    let got = 0;
    for (const reader = res.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      say(total ? `Getting it… ${Math.min(99, Math.round((got / total) * 100))}%` : 'Getting it…');
    }
    return new Blob(parts);
  };
  /** The clip as a file, or where the app can fetch it itself if a link will do: whole if possible, otherwise from the pieces the site itself plays. */
  const get = async (id, say, link) => {
    const file = (blob) => new File([blob], `${id}.mp4`, { type: 'video/mp4' });
    const why = [];
    try {
      const { gif } = await (await ask(`gifs/${id}`)).json();
      if (gif?.type === 2) throw Object.assign(new Error('That is a picture, not a video.'), { plain: true });
      const direct = [gif?.urls?.hd, gif?.urls?.sd].find((u) => /^https:\/\/[^/?]+\.redgifs\.com\/[^?]+\.mp4(\?|$)/i.test(u || ''));
      if (link && direct) return direct;
      for (const url of [gif?.urls?.hd, gif?.urls?.sd]) {
        if (!url) continue;
        try { return file(await read(url, say)); } catch (e) { why.push(e.message); }
      }
    } catch (e) {
      if (e.plain) throw e;
      why.push(e.message);
    }
    try {
      const at = `${API}gifs/${id}/hd.m3u8`;
      let list = await (await ask(`gifs/${id}/hd.m3u8`)).text();
      let from = at;
      const lines = () => list.split('\n').map((l) => l.trim());
      if (list.includes('#EXT-X-STREAM-INF')) { // a list of lists: the first is enough
        from = new URL(lines().find((l) => l && !l.startsWith('#')), at).href;
        list = await (await fetch(from)).text();
      }
      if (/#EXT-X-KEY:(?!METHOD=NONE)/.test(list)) throw new Error('It is locked');
      const pieces = [/#EXT-X-MAP:.*URI="([^"]+)"/.exec(list)?.[1], ...lines().filter((l) => l && !l.startsWith('#'))].filter(Boolean);
      const spans = [...list.matchAll(/#EXT-X-BYTERANGE:/g)].length;
      const wanted = spans ? [...new Set(pieces)] : pieces; // one file listed in stretches
      const blobs = [];
      for (const [i, p] of wanted.entries()) {
        blobs.push(await read(new URL(p, from).href, () => {}));
        say(`Getting it… ${Math.round((i / wanted.length) * 100)}%`);
      }
      if (!blobs.length) throw new Error('Nothing to play');
      return file(new Blob(blobs));
    } catch (e) { why.push(e.message); }
    throw new Error(why.join('; '));
  };

  const b = document.createElement('button');
  b.id = ID;
  b.textContent = LABEL;
  b.style.cssText = 'all:unset;box-sizing:border-box;position:fixed;z-index:2147483647;right:16px;bottom:88px;max-width:calc(100vw - 32px);padding:14px 22px;border-radius:28px;background:#f5a9b8;color:#241a2b;font:700 16px/1.3 system-ui,sans-serif;box-shadow:0 4px 18px #0008;cursor:pointer;text-align:center;user-select:none';
  let busy = false;
  let ready = null; // a clip that needs one more tap
  let timer = 0;
  const say = (text) => { b.textContent = text; };
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (!busy) { ready = null; say(LABEL); } }, 5000); };
  b.onclick = async (e) => {
    e.stopPropagation();
    if (busy) return;
    busy = true;
    clearTimeout(timer);
    try {
      let file = ready;
      ready = null;
      if (!file) {
        const id = current();
        if (!id) throw Object.assign(new Error('Open a clip first.'), { plain: true });
        say('Getting it…');
        file = await get(id, say, words.link);
      }
      if (await send(file, say) === 'again') {
        ready = file;
        say(words.again || 'Ready. Tap to send');
        return; // stays until it is tapped
      }
      say(words.sent || 'Sent');
      later();
    } catch (err) {
      const text = String(err?.message || err);
      say(err?.plain ? text : 'That did not work. The details are copied, paste them to Claude.');
      if (!err?.plain) navigator.clipboard?.writeText(`Betablur button: ${text}`).catch(() => say(text.slice(0, 200)));
      later();
    } finally { busy = false; }
  };
  for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup']) b.addEventListener(type, (e) => e.stopPropagation());
  document.documentElement.append(b);
};
