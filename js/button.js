// The RedGIFs button: a bookmark on a phone, an add-on on a computer.
import { $, say } from './pages.js';

// One short line, as phones can cut long ones off and join lines together, which breaks them without a word.
export const bookmark = (from) => `javascript:void(import('${new URL('phone-button.js', from)}').then(function(m){m.show()}).catch(function(e){alert('Betablur button: '+e)}))`;

$('copy-button').onclick = async () => {
  try {
    await navigator.clipboard.writeText(bookmark(import.meta.url));
    say('Copied. Now follow the steps below.');
  } catch { say('Chrome could not copy it. Reload the page and try again.'); }
};
