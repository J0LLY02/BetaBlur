// Links shared or pasted into the app, and the ones waiting for the RedGIFs downloader.
const KEY = 'clip-cover-links';
const FRESH = 60 * 60 * 1000; // after an hour a link is forgotten
const MOST = 10; // as many as the downloader takes at once

/** Every web link in a piece of text, once each. */
export function linksIn(text) {
  const found = String(text || '').match(/https?:\/\/[^\s<>"']+/gi) || [];
  const links = [];
  for (const f of found) {
    try { links.push(new URL(f.replace(/[)\].,;!?]+$/, '')).href); } catch { /* not a link after all */ }
  }
  return [...new Set(links)];
}
const on = (link, site) => { const { hostname } = new URL(link); return hostname === site || hostname.endsWith(`.${site}`); };
export const isRedgifs = (link) => on(link, 'redgifs.com');
/** The video itself, not the page it is on: this one can be fetched straight away. */
export const isClip = (link) => isRedgifs(link) && /\.mp4$/i.test(new URL(link).pathname);
export { on as isOn };

/** The waiting links after some more come in: newest last, old ones dropped. */
export function addTo(waiting, links, now) {
  const list = waiting.filter((w) => typeof w?.link === 'string' && now - w.at < FRESH && now >= w.at && !links.includes(w.link));
  return [...list, ...links.map((link) => ({ link, at: now }))].slice(-MOST);
}
const read = () => { try { return addTo(JSON.parse(localStorage.getItem(KEY)) || [], [], Date.now()); } catch { return []; } };
const keep = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* only for this visit, then */ } };
export const waiting = () => read().map((w) => w.link);
export const addLinks = (links) => keep(addTo(read(), links, Date.now()));
export const setLinks = (links) => keep(addTo([], links, Date.now()));
