// The PMV maker's pages: which clips, in what order, and which music.
import { $, el, onPage, refreshPage } from './pages.js';

let picks = []; // finished clips, and files added here, in order
let added = [];
let song = null;

/** `clips()` gives the finished clips, `make(ask)` starts; ask() then says what to join. */
export function setUpPmv({ clips, busy, make }) {
  const all = () => [...clips(), ...added];
  const nameOf = (p) => (p instanceof File ? p : p.file).name || 'Shared clip';
  const tidyUp = () => { picks = picks.filter((p) => all().includes(p)); };
  onPage('pmv', () => {
    if (busy()) return false;
    tidyUp();
    $('pmv-list').replaceChildren(...all().map((p) => {
      const n = picks.indexOf(p) + 1;
      const b = el('button', { className: 'row' }, el('span', { textContent: nameOf(p) }), el('span', { className: 'place', textContent: n || '' }));
      b.setAttribute('aria-pressed', n > 0);
      b.onclick = () => { picks = n ? picks.filter((q) => q !== p) : [...picks, p]; refreshPage('pmv'); };
      return b;
    }));
    const next = $('pmv-next');
    next.textContent = picks.length ? 'Next: music' : all().length ? 'Pick some clips' : 'Add some videos first';
    next.toggleAttribute('aria-disabled', !picks.length);
  });
  $('pmv-next').onclick = (e) => { if (!picks.length) e.preventDefault(); };
  $('pmv-files').onchange = (e) => {
    const files = [...e.target.files].filter((f) => f.size);
    added.push(...files);
    picks.push(...files);
    e.target.value = '';
    refreshPage('pmv');
  };
  onPage('music', () => {
    tidyUp();
    if (!picks.length || busy()) return false;
    $('pmv-song').textContent = song?.name || '';
    $('pmv-keep-row').hidden = !song;
    $('pmv-go').textContent = song ? 'Make my PMV' : 'Make it without music';
  });
  $('pmv-music').onchange = (e) => { song = e.target.files[0] || song; e.target.value = ''; refreshPage('music'); };
  $('pmv-go').onclick = () => {
    const chosen = picks;
    const music = song;
    const keep = !song || $('pmv-keep').checked;
    picks = [];
    make(() => ({ items: chosen.map((p) => (p instanceof File ? p : p.out)).filter(Boolean), music, keep }));
  };
}
