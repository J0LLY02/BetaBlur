// On RedGIFs: hands the clip to the add-on in pieces, which passes them to Betablur.
const PIECE = 3 * 1024 * 1024;
const text = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});
clipCoverButton(async (file, say) => {
  let port;
  try { port = chrome.runtime.connect({ name: 'clip' }); } catch { throw Object.assign(new Error('The add-on was updated. Refresh this page.'), { plain: true }); }
  let answer = null;
  port.onMessage.addListener((m) => answer?.(m));
  port.onDisconnect.addListener(() => answer?.({ error: 'Betablur was closed part way' }));
  const tell = (m) => new Promise((ok, no) => {
    answer = (a) => { if (a.error) no(new Error(a.error)); else ok(); };
    port.postMessage(m);
  });
  try {
    say('Opening Betablur…');
    await tell({ start: { name: file.name, type: file.type } });
    for (let at = 0; at < file.size; at += PIECE) {
      say(`Sending… ${Math.round((at / file.size) * 100)}%`);
      await tell({ piece: await text(file.slice(at, at + PIECE)) });
    }
    await tell({ end: true });
  } finally { answer = null; port.disconnect(); }
}, { sent: 'In Betablur' });
