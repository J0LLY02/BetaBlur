// Finds Betablur, or opens it behind the page you are on, and passes a clip along to it.
const [APP] = chrome.runtime.getManifest().host_permissions;
const HOME = APP.replace(/\*$/, '');

const settled = (id) => new Promise((ok, no) => {
  const end = () => { clearTimeout(stop); chrome.tabs.onUpdated.removeListener(hear); };
  const hear = (tab, change) => { if (tab === id && change.status === 'complete') { end(); ok(); } };
  const stop = setTimeout(() => { end(); no(new Error('Betablur took too long to open')); }, 45000);
  chrome.tabs.onUpdated.addListener(hear);
  chrome.tabs.get(id).then((t) => { if (t.status === 'complete' && !t.discarded) { end(); ok(); } }, no);
});
let opening = null; // so two clips sent together share one page
async function app() {
  const tabs = await chrome.tabs.query({ url: APP });
  let tab = tabs.find((t) => !t.discarded) || tabs[0];
  if (!tab) tab = await chrome.tabs.create({ url: HOME, active: false });
  else if (tab.discarded) await chrome.tabs.reload(tab.id); // Chrome had put it to sleep
  await settled(tab.id);
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['receive.js'] }); // it may have been open before the add-on was
  return tab.id;
}

chrome.runtime.onConnect.addListener((from) => {
  let to = null;
  let gone = false;
  const tell = (m) => { if (!gone) from.postMessage(m); };
  from.onDisconnect.addListener(() => { gone = true; to?.disconnect(); });
  from.onMessage.addListener(async (m) => {
    try {
      if (m.start) {
        opening ??= app().finally(() => { opening = null; });
        to = chrome.tabs.connect(await opening, { name: 'clip' });
        to.onMessage.addListener(tell);
        to.onDisconnect.addListener(() => tell({ error: chrome.runtime.lastError?.message || 'Betablur was closed part way' }));
      }
      to.postMessage(m);
    } catch (e) { tell({ error: e.message }); }
  });
});
