// The PMV maker's pages: which clips, which music, and whether to cut them to its beat.
import { $, el, onPage, refreshPage } from './pages.js';
import { USUAL } from './cutlist.js';
import { countPicks, showShotsOf } from './shotpage.js';

let picks = []; // finished clips, and files added here, in order
let met = new Set(); // clips that were put in once: everything starts ticked, and stays out when taken out
let added = [];
let song = null;

/** `clips()` gives the finished clips, `make(job)` starts: { sources, music, keep, cut, plan }, as in join.js, `sources` being clips or files. */
export function setUpPmv({ clips, make }) {
  const all = () => [...clips(), ...added];
  const nameOf = (p) => (p instanceof File ? p : p.file).name || 'Shared clip';
  const tidyUp = () => {
    const now = all();
    for (const p of now) if (!met.has(p)) { met.add(p); picks.push(p); }
    picks = picks.filter((p) => now.includes(p));
  };
  onPage('pmv', () => {
    tidyUp();
    const list = all();
    $('pmv-hint').textContent = list.length > 1 ? 'They are all in. Tap one to leave it out.' : 'Put in as many clips as you like, pick a song, and it mixes them for you.';
    $('pmv-list').replaceChildren(...list.map((p) => {
      const n = picks.indexOf(p) + 1;
      const b = el('button', { className: 'row' }, el('span', { textContent: nameOf(p) }), el('span', { className: 'place', textContent: n || '' }));
      b.setAttribute('aria-pressed', n > 0);
      b.onclick = () => { picks = n ? picks.filter((q) => q !== p) : [...picks, p]; refreshPage('pmv'); };
      return b;
    }));
    $('pmv-shots').hidden = !picks.length;
    $('pmv-picked').textContent = countPicks(picks) || 'All';
    const next = $('pmv-next');
    next.textContent = picks.length ? 'Next: music' : list.length ? 'Pick some clips' : 'Add some videos first';
    next.toggleAttribute('aria-disabled', !picks.length);
  });
  $('pmv-shots').onclick = () => showShotsOf(() => picks);
  $('pmv-next').onclick = (e) => { if (!picks.length) e.preventDefault(); };
  $('pmv-files').onchange = (e) => {
    added.push(...[...e.target.files].filter((f) => f.size));
    e.target.value = '';
    refreshPage('pmv');
  };
  const cutting = () => !!song && $('pmv-cut').checked;
  onPage('music', () => {
    tidyUp();
    if (!picks.length) return false;
    $('pmv-song').textContent = song?.name || '';
    $('pmv-cut-row').hidden = $('pmv-keep-row').hidden = !song;
    $('pmv-length-row').hidden = !cutting();
    $('pmv-says').textContent = !song ? 'Pick a song to get a real PMV. Without one, your clips just play one after another.'
      : cutting() ? 'It mixes short pieces of all your clips, cut to the beat. Every mix comes out different.'
        : 'Your clips play one after another, in the order of their numbers. The music starts again if it is too short, and fades out at the end.';
    $('pmv-go').textContent = song ? 'Make my PMV' : 'Make it without music';
  });
  $('pmv-cut').onchange = () => refreshPage('music');
  $('pmv-music').onchange = (e) => { song = e.target.files[0] || song; e.target.value = ''; refreshPage('music'); };
  $('pmv-go').onclick = () => {
    const chosen = picks;
    const music = song;
    const keep = !song || $('pmv-keep').checked;
    const cut = cutting() ? { ...USUAL, length: Number($('pmv-length').value), keep } : null;
    picks = [];
    met = new Set();
    make({ sources: chosen, music, keep, cut, plan: null });
  };
}
