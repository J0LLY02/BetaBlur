// What the bookmark runs on RedGIFs. It is fetched each time, so the bookmark never needs changing.
import '../extension/redgifs.js';

/**
 * The phone's Share menu, or a download without one. It sends a link to the clip, which
 * the app fetches itself: Chrome on Android loses files shared to apps like this one.
 */
async function send(clip) {
  const what = typeof clip === 'string' ? { url: clip } : { files: [clip] };
  if (navigator.canShare?.(what)) {
    try { await navigator.share(what); } catch (e) {
      if (e.name === 'NotAllowedError') return 'again'; // Chrome wants a fresh tap
      if (e.name !== 'AbortError') throw e;
    }
    return undefined;
  }
  if (typeof clip === 'string') { open(clip, '_blank', 'noopener'); return undefined; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(clip);
  a.download = clip.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return undefined;
}
export const show = () => {
  if (!/(^|\.)redgifs\.com$/.test(location.hostname)) alert('Open RedGIFs first, then tap this again.');
  else globalThis.clipCoverButton(send, { sent: 'Done', link: Boolean(navigator.share) });
};
