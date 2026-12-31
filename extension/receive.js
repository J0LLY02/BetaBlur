// On Betablur: puts the pieces back together and gives the clip to the page.
if (!globalThis.clipCoverReceives) {
  globalThis.clipCoverReceives = true;
  const heard = (type, every, ask) => new Promise((ok, no) => {
    let tick = 0;
    const stop = setTimeout(() => { clearInterval(tick); removeEventListener('message', hear); no(new Error('Betablur did not answer. Refresh it, then try again.')); }, 30000);
    const hear = (e) => {
      if (e.source !== window || e.data?.type !== type) return;
      clearInterval(tick); clearTimeout(stop); removeEventListener('message', hear);
      ok();
    };
    addEventListener('message', hear);
    ask();
    if (every) tick = setInterval(ask, every);
  });
  const post = (m) => window.postMessage(m, location.origin);
  chrome.runtime.onConnect.addListener((port) => {
    let about = null;
    const pieces = [];
    port.onMessage.addListener(async (m) => {
      try {
        if (m.start) {
          about = m.start;
          await heard('clip-cover-ready', 300, () => post({ type: 'clip-cover-hello' })); // it may still be opening
        } else if (m.piece) {
          pieces.push(Uint8Array.from(atob(m.piece), (c) => c.charCodeAt(0)));
        } else if (m.end) {
          const file = new File(pieces.splice(0), about.name, { type: about.type });
          await heard('clip-cover-got', 0, () => post({ type: 'clip-cover-clip', file }));
        }
        port.postMessage({ ok: true });
      } catch (e) { port.postMessage({ error: e.message }); }
    });
  });
}
