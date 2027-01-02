// The page where clips are split into shots, and the good ones are picked for a PMV.
import { $, el, goBack, onPage } from './pages.js';
import { shotsIn } from './cutlist.js';
import { stillOf } from './hits.js';
import { createStills } from './reel.js';

const known = new WeakMap(); // clip or file -> { file, first, long, cuts, shots: [{ from, long, on }] }
let sources = () => []; // whose shots are shown
let open = 0; // counts up when the page opens or closes, so that what is still going on knows to stop
let seen = null; // { source, url, from, to }: what is playing
const view = $('shot-view');

/** The video of something that goes into a PMV: a finished clip, or a file that was added. */
export const fileOf = (source) => (source instanceof File ? source : source.out);
/** What was found and picked in a clip, as cutlist.js takes it. Null if it was never opened here. */
export function picksOf(source) {
  const k = known.get(source);
  return k ? { long: k.long, cuts: k.cuts, good: k.shots.filter((s) => s.on).map((s) => [s.from, s.long]) } : null;
}
export const countPicks = (list) => list.reduce((n, p) => n + (picksOf(p)?.good.length || 0), 0);
/** Whose shots the page shows when it opens. */
export function showShotsOf(list) { sources = list; }

/** Splits a clip into shots, unless that was done already. */
async function split(source) {
  const file = fileOf(source);
  const had = known.get(source);
  if (had?.file === file) return had;
  const { ALL_FORMATS, BlobSource, Input } = await import('../lib/mediabunny/mediabunny.min.mjs');
  const { findCuts } = await import('./cuts.js');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    const first = Math.max(0, await track.getFirstTimestamp());
    const long = await track.computeDuration() - first;
    const mine = open;
    // Covered again since: the same shots, so the picks still hold.
    const cuts = had && Math.abs(had.long - long) < 0.05 ? had.cuts : await findCuts(track, first, long, () => { if (mine !== open) throw new Error('left'); });
    const shots = cuts === had?.cuts ? had.shots : shotsIn({ long, cuts });
    const now = { file, first, long, cuts, shots };
    known.set(source, now);
    return now;
  } finally { input.dispose(); }
}

function watch(source, shot) {
  const { file, first } = known.get(source);
  if (seen?.source !== source) {
    if (seen) URL.revokeObjectURL(seen.url);
    seen = { source, url: URL.createObjectURL(file) };
    view.src = seen.url;
  }
  seen.from = first + shot.from + 0.01;
  seen.to = first + shot.from + shot.long;
  view.currentTime = seen.from;
  view.play().catch(() => {});
}
/** Plays the shot again and again. */
function round() {
  if (!seen) return;
  if (!view.seeking && (view.currentTime >= seen.to - 0.03 || view.ended)) { view.currentTime = seen.from; view.play().catch(() => {}); }
  requestAnimationFrame(round);
}

export function setUpShots() {
  const count = () => {
    const n = countPicks(sources());
    $('shots-done').textContent = n ? `Use ${n === 1 ? 'this shot' : `these ${n} shots`}` : 'Use them all';
    $('shots-clear').disabled = !n;
  };
  const mark = (b, shot) => {
    b.setAttribute('aria-pressed', !!shot.on);
    b.lastChild.textContent = shot.on ? 'Picked' : `${shot.long.toFixed(1)} s`;
  };
  let boxes = []; // [button, shot]
  onPage('shots', () => {
    const list = sources();
    if (!list.length) return false;
    const mine = ++open;
    const here = () => mine === open;
    boxes = [];
    const places = list.map((source) => {
      const films = el('div', { className: 'films' });
      const name = (source instanceof File ? source : source.file).name || 'Shared clip';
      const says = el('p', { className: 'hint', textContent: `${name}: looking for shots…` });
      return { source, films, says, name, box: el('div', {}, says, films) };
    });
    $('shots-list').replaceChildren(...places.map((p) => p.box));
    count();
    const stills = createStills(stillOf);
    (async () => {
      for (const { source, films, says, name } of places) {
        let found;
        try { found = await split(source); } catch { if (!here()) break; says.textContent = `${name} could not be read, so nothing of it can be picked.`; continue; }
        if (!here()) break;
        says.textContent = name;
        for (const [i, shot] of found.shots.entries()) {
          const canvas = el('canvas');
          const b = el('button', { className: 'film' }, canvas, el('span'));
          b.setAttribute('aria-label', `Shot ${i + 1} of ${name}`);
          mark(b, shot);
          b.onclick = () => {
            shot.on = !shot.on;
            mark(b, shot);
            count();
            const first = !seen;
            watch(source, shot);
            if (first) round();
          };
          boxes.push([b, shot]);
          films.append(b);
          stills.get(found.file, found.first + shot.from + Math.min(0.5, shot.long / 2), here).then((made) => {
            if (!made) return;
            canvas.width = made.width;
            canvas.height = made.height;
            canvas.getContext('2d').drawImage(made, 0, 0);
            made.close();
          });
        }
      }
      await stills.done();
      stills.close();
    })();
  }, () => {
    open++;
    view.pause();
    view.removeAttribute('src');
    view.load();
    if (seen) URL.revokeObjectURL(seen.url);
    seen = null;
  });
  $('shots-clear').onclick = () => { for (const p of sources()) for (const s of known.get(p)?.shots || []) s.on = false; for (const [b, s] of boxes) mark(b, s); count(); };
  $('shots-done').onclick = goBack;
}
