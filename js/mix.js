// The PMV editor: shows a PMV as it will be, piece by piece. The piece on the line is the one that is changed.
import { $, el, goBack, goHome, onPage, say } from './pages.js';
import { joinPiece, pieceAt, planMix, planWords, splitPiece, swapClip } from './cutlist.js';
import { stillOf } from './hits.js';
import { createReel, createStills } from './reel.js';
import { countPicks, fileOf, picksOf, showShotsOf } from './shotpage.js';

const PACE = 96; // how long a second is on the strip, in pixels
const INSIDE = 0.03; // seconds: a tapped piece is shown from just inside it
const KEPT = 40; // steps back

const HITS = [['', 'None'], ['zoom', 'Zoom'], ['flash', 'Flash'], ['shake', 'Shake']];
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** A row of bars over a slider, at most 60 of them: each as high as the highest it stands for. */
const barsFor = (values) => {
  const n = Math.min(60, values.length);
  return Array.from({ length: n }, (_, i) => {
    const bar = el('i');
    bar.style.height = `${15 + 85 * Math.max(...values.slice(Math.floor((i * values.length) / n), Math.floor(((i + 1) * values.length) / n)))}%`;
    return bar;
  });
};
const linesOf = (words) => words.split('\n').filter((l) => l.trim());
const keyOf = (p) => `${p.clip}@${p.at.toFixed(2)}`;

let app = null;
let on = null; // { clip, mix, files }: the PMV that is open
let now = 0; // the piece on the line
let tasting = null; // the piece that is played on its own: it stays the one to change
let reel = null;
let stills = null;
let put = -1; // where the strip was last moved to, not by a finger
let played = false;
let draft = null; // on the page for picking a moment: { i, at, pieces }
let asked = null; // on the page for mixing again
let typed = null; // on the page for words

/** Keeps what the engine says about a PMV it made, so that it can be changed. A mix it thought up anew can be undone too. */
export function keepMix(clip, { plan, stills: list, ...about }) {
  const before = clip.mix;
  clip.mix = { undo: [], pictures: new Map(), ...before, ...about, plan };
  if (before && !clip.pmv.plan) clip.mix.undo.push(before.plan);
  plan.pieces.forEach((p, i) => { if (list[i]) clip.mix.pictures.set(keyOf(p), list[i]); });
}

const beatsIn = () => on.mix.bars.flatMap((b) => b.beats).map((t) => t - on.mix.plan.start);
/** Goes on with another plan. `look`: the piece to play afterwards. */
function change(plan, look = null) {
  const { mix } = on;
  mix.undo.push(mix.plan);
  if (mix.undo.length > KEPT) mix.undo.shift();
  show(plan);
  if (look !== null) taste(look);
}
function show(plan) {
  on.mix.plan = plan;
  reel.show(plan);
  drawStrip();
  now = pieceAt(plan.pieces, reel.time);
  drawPiece();
}
const withPieces = (pieces) => ({ ...on.mix.plan, pieces });
/** Plays a piece, with a bit before it so the beat can be felt. */
function taste(i) {
  const p = on.mix.plan.pieces[i];
  tasting = i;
  now = i;
  drawPiece();
  reel.play(Math.max(0, p.from - 1), Math.min(on.mix.plan.total, p.from + p.long + 0.4), { back: p.from + INSIDE });
}

/** Plays the piece of which the moment is being picked, again and again. */
function loop() {
  const p = on.mix.plan.pieces[draft.i];
  reel.play(p.from, p.from + p.long, { loop: true });
}

// ---------- pictures ----------
function paintStill(canvas, bitmap) {
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
}
/** Puts the picture of a piece on a canvas, now or when it is made. */
function picture(canvas, p) {
  const { mix, files } = on;
  const key = keyOf(p);
  const there = mix.pictures.get(key);
  if (there) { paintStill(canvas, there); return; }
  stills.get(files[p.clip], mix.clips[p.clip].first + p.at, () => on?.mix === mix && canvas.isConnected && !mix.pictures.has(key)).then((made) => {
    if (made) mix.pictures.set(key, made);
    const it = mix.pictures.get(key);
    if (it && canvas.isConnected) paintStill(canvas, it);
  });
}

// ---------- the strip ----------
function drawStrip() {
  const { plan, bars } = on.mix;
  $('mix-track').style.width = `calc(100cqw + ${plan.total * PACE}px)`;
  const lay = (node, from, long) => { node.style.left = `calc(50cqw + ${from * PACE}px)`; node.style.width = `${long * PACE - 2}px`; return node; };
  const pieces = plan.pieces.map((p, i) => {
    const canvas = el('canvas');
    const b = lay(el('button', { className: 'piece', onclick: () => { reel.seek(p.from + INSIDE); follow(reel.time); } }, canvas, p.hit ? el('i') : null), p.from, p.long);
    b.setAttribute('aria-label', `Piece ${i + 1}, at ${clock(p.from)}`);
    return b;
  });
  const words = plan.words.map((w) => lay(el('span', { className: 'said', textContent: w.text }), w.from, w.long));
  const loud = bars.filter((b) => b.end > plan.start && b.beats[0] < plan.start + plan.total).map((b) => {
    const from = Math.max(0, b.beats[0] - plan.start);
    const bar = lay(el('span', { className: 'loud' }), from, Math.min(plan.total, b.end - plan.start) - from);
    bar.style.height = `${6 + 18 * b.loud}px`;
    return bar;
  });
  $('mix-track').replaceChildren(...words, ...pieces, ...loud);
  $('mix-track').classList.toggle('says', words.length > 0);
  plan.pieces.forEach((p, i) => picture(pieces[i].firstChild, p));
  follow(reel.time);
}
function follow(t) {
  const strip = $('mix-strip');
  strip.scrollLeft = t * PACE;
  put = strip.scrollLeft;
}
$('mix-strip').addEventListener('scroll', () => {
  const { scrollLeft } = $('mix-strip');
  if (on && !reel.playing && Math.abs(scrollLeft - put) > 1) { put = -1; reel.seek(scrollLeft / PACE); }
}, { passive: true });
for (const e of ['pointerdown', 'wheel']) $('mix-strip').addEventListener(e, () => { if (reel?.playing) reel.stop(); }, { passive: true });
// A mouse can drag it too.
let grip = null;
$('mix-strip').addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') grip = { x: e.clientX, from: $('mix-strip').scrollLeft, far: false }; });
addEventListener('pointermove', (e) => {
  if (!grip) return;
  grip.far ||= Math.abs(e.clientX - grip.x) > 5;
  if (grip.far) $('mix-strip').scrollLeft = grip.from + grip.x - e.clientX;
});
addEventListener('pointerup', () => { const { far } = grip || {}; grip = null; if (far) addEventListener('click', (e) => e.stopPropagation(), { capture: true, once: true }); });

// ---------- the piece on the line ----------
function drawPiece() {
  const { mix } = on;
  const { pieces } = mix.plan;
  const p = pieces[now];
  $('mix-piece').textContent = `Piece ${now + 1} of ${pieces.length}`;
  $('mix-track').querySelector('[aria-current]')?.removeAttribute('aria-current');
  $('mix-track').querySelectorAll('.piece')[now]?.setAttribute('aria-current', 'true');
  $('mix-moment').textContent = clock(p.at);
  for (const b of $('mix-hits').children) b.setAttribute('aria-pressed', b.value === p.hit);
  $('mix-join').disabled = now === pieces.length - 1;
  $('mix-undo').disabled = !mix.undo.length;
  $('mix-words').textContent = linesOf(mix.plan.asked.words).length || 'None';
}
$('mix-hits').append(...HITS.map(([value, textContent]) => el('button', { value, textContent, onclick: () => {
  const i = now;
  change(withPieces(on.mix.plan.pieces.map((p, j) => (j === i ? { ...p, hit: value } : p))), i);
} })));
$('mix-split').onclick = () => {
  const { plan, clips } = on.mix;
  const i = now;
  const pieces = splitPiece(plan.pieces, i, clips, beatsIn());
  if (pieces) change(withPieces(pieces), i); else say('This piece is too short to cut in two.');
};
$('mix-join').onclick = () => {
  const { plan, clips } = on.mix;
  const i = now;
  const pieces = joinPiece(plan.pieces, i, clips);
  if (pieces) change(withPieces(pieces), i); else say('Both clips are too short for that. Swap one for a longer clip first.');
};
$('mix-undo').onclick = () => {
  const plan = on.mix.undo.pop();
  if (!plan) return;
  reel.stop();
  show(plan);
};
$('mix-play').onclick = () => {
  if (!reel.playing) { if (draft) loop(); else reel.play(); return; }
  reel.stop();
  if (tasting !== null && !draft) reel.seek(on.mix.plan.pieces[tasting].from + INSIDE);
};
$('mix-make').onclick = () => {
  const { clip, mix: { plan } } = on;
  Object.assign(clip.pmv, { plan, cut: plan.asked, keep: plan.asked.keep });
  goHome();
  app.make(clip);
};

// ---------- pages ----------
/** The picture is the same one on both pages that show it. */
const place = (spot) => spot.prepend($('mix-box'));
document.addEventListener('visibilitychange', () => { if (document.hidden) reel?.stop(); });

/** `app.clipCalled(id)`, `app.making(clip)` and `app.make(clip)` come from app.js. */
export function setUpMix(using) {
  app = using;
  onPage('mix', (id) => {
    const clip = id ? app.clipCalled(id) : on?.clip;
    if (!clip?.mix || app.making(clip)) return false;
    place($('mix-top'));
    reel ??= createReel($('mix-view'), {
      onTime(t, playing, i) {
        $('mix-play').textContent = playing ? 'Stop' : 'Play';
        if (draft) return;
        if (!playing) tasting = null;
        if (playing || played) follow(t);
        played = playing;
        $('mix-time').textContent = `${clock(t)} of ${clock(on.mix.plan.total)}`;
        if ((tasting ?? i) !== now) { now = tasting ?? i; drawPiece(); }
      },
      onError(e) { reel.stop(); app.report('This could not be played here. You can still make the PMV.', { stage: 'PMV editor', error: e?.message }); },
    });
    stills ??= createStills(stillOf);
    const files = clip.pmv.sources.map(fileOf);
    if (on?.clip !== clip || on.mix !== clip.mix || files.some((f, i) => f !== on.files[i])) { // one may have been covered again meanwhile
      on = { clip, mix: clip.mix, files };
      now = 0;
      reel.open({ files: on.files, music: clip.pmv.music, mix: on.mix });
      $('mix-box').style.setProperty('--ratio', on.mix.width / on.mix.height);
    }
    reel.show(on.mix.plan);
    reel.resume();
    requestAnimationFrame(() => { if (on) { drawStrip(); drawPiece(); } }); // once the page is there to measure
    const { look } = on;
    on.look = null;
    if (look === 'all') reel.play(0);
    else if (Number.isInteger(look)) taste(look);
  }, () => reel.rest());

  onPage('swap', () => {
    if (!on) return false;
    const { clips, plan } = on.mix;
    const p = plan.pieces[now];
    const boxes = clips.map((c, k) => {
      const times = plan.pieces.filter((q) => q.clip === k).length;
      const canvas = el('canvas');
      const b = el('button', { className: 'film', disabled: c.long < p.long - 0.01 }, canvas, el('span', { textContent: c.long < p.long - 0.01 ? 'Too short' : times ? `In it ${times}×` : 'Not in it' }));
      b.setAttribute('aria-pressed', k === p.clip);
      b.onclick = () => {
        const pieces = swapClip(plan.pieces, now, k, clips);
        on.mix.undo.push(plan);
        on.mix.plan = { ...plan, pieces };
        on.look = now;
        goBack();
      };
      return [canvas, plan.pieces.find((q) => q.clip === k) || { clip: k, at: c.long / 3 }, b];
    });
    $('swap-list').replaceChildren(...boxes.map(([, , b]) => b));
    requestAnimationFrame(() => { for (const [canvas, q] of boxes) picture(canvas, q); });
  });

  onPage('moment', () => {
    if (!on) return false;
    const { clips, plan } = on.mix;
    const p = plan.pieces[now];
    const { long, busy } = clips[p.clip];
    place(document.querySelector('section[data-page=moment]'));
    draft = { i: now, at: p.at, most: Math.max(0, long - p.long) };
    $('moment-at').max = draft.most;
    $('moment-busy').replaceChildren(...barsFor(busy || []));
    reel.resume();
    aim(p.at);
    loop();
  }, () => { draft = null; reel.rest(); });
  /** Tries the piece from another moment of its clip. */
  const aim = (at) => {
    draft.at = Math.max(0, Math.min(draft.most, at));
    const { plan } = on.mix;
    const p = plan.pieces[draft.i];
    reel.show({ ...plan, pieces: plan.pieces.map((q, j) => (j === draft.i ? { ...q, at: draft.at } : q)) });
    reel.seek(p.from + INSIDE);
    $('moment-at').value = draft.at;
    $('moment-time').textContent = draft.at.toFixed(2);
  };
  $('moment-at').oninput = () => aim(Number($('moment-at').value));
  $('moment-at').onchange = loop;
  for (const b of document.querySelectorAll('[data-nudge]')) b.onclick = () => { aim(draft.at + Number(b.dataset.nudge)); loop(); };
  $('moment-use').onclick = () => {
    const { plan } = on.mix;
    const { i, at } = draft;
    if (at !== plan.pieces[i].at) {
      on.mix.undo.push(plan);
      on.mix.plan = withPieces(plan.pieces.map((q, j) => (j === i ? { ...q, at } : q)));
    }
    on.look = i;
    goBack();
  };

  onPage('words', () => {
    if (!on) return false;
    const { words, how } = on.mix.plan.asked;
    $('words-lines').value = words;
    $('words-how').value = how;
    countWords();
  }, () => { // whatever is typed counts, also when going back another way
    const { plan } = on.mix;
    if (!typed || typed.words === plan.asked.words && typed.how === plan.asked.how) return;
    on.mix.undo.push(plan);
    on.mix.plan = { ...plan, asked: { ...plan.asked, ...typed }, words: wordsNow() };
    typed = null;
    const first = on.mix.plan.words[0];
    if (first) on.look = pieceAt(plan.pieces, first.from);
  });
  const wordsNow = () => planWords({ ...typed, bars: on.mix.bars, start: on.mix.plan.start, total: on.mix.plan.total });
  const countWords = () => {
    typed = { words: $('words-lines').value, how: $('words-how').value };
    const lines = linesOf(typed.words);
    const whole = wordsNow();
    const fit = typed.how === 'line' ? whole.length : lines.filter((l) => whole.some((w) => w.text === l.trim().split(/\s+/).at(-1))).length;
    $('words-says').textContent = !lines.length ? 'One line for each. Short ones work best: nobody reads a long one in two seconds.'
      : fit < lines.length ? `Only the first ${fit} fit in this PMV. Use fewer lines.`
        : `${lines.length === 1 ? 'It comes' : `All ${lines.length} come`} up on the beat, spread out over the PMV.`;
  };
  $('words-lines').oninput = $('words-how').onchange = countWords;
  $('words-some').onclick = () => {
    const all = [...$('message').querySelectorAll('optgroup option')].map((o) => o.value).filter((v) => v && !$('words-lines').value.includes(v));
    const some = [];
    while (some.length < 5 && all.length) some.push(all.splice(Math.floor(Math.random() * all.length), 1)[0]);
    $('words-lines').value = [$('words-lines').value.trim(), ...some].filter(Boolean).join('\n');
    countWords();
  };
  $('words-done').onclick = goBack;

  onPage('remix', () => {
    if (!on) return false;
    asked = { ...on.mix.plan.asked };
    const { bars, duration } = on.mix;
    for (const k of ['speed', 'hit', 'length']) $(`remix-${k}`).value = asked[k];
    $('remix-keep').checked = asked.keep;
    $('remix-picked').textContent = countPicks(on.clip.pmv.sources) || 'All';
    $('remix-part').value = asked.start === null ? 'best' : 'own';
    $('remix-start').max = Math.max(0, duration - 5);
    $('remix-start').value = asked.start ?? on.mix.plan.start;
    $('remix-loud').replaceChildren(...barsFor(bars.map((b) => b.loud)));
    drawPart();
  }, () => reel.rest());
  const drawPart = () => {
    const own = $('remix-part').value === 'own';
    $('remix-own').hidden = !own;
    $('remix-from').textContent = own ? `Starts at ${clock(Number($('remix-start').value))}. Taller bars are louder.` : '';
  };
  /** Lets hear what the song is like from there. */
  const listen = () => {
    reel.show({ ...on.mix.plan, start: Number($('remix-start').value) });
    reel.play(0, 8);
  };
  $('remix-start').oninput = drawPart;
  $('remix-start').onchange = listen;
  $('remix-part').onchange = () => { drawPart(); if ($('remix-part').value === 'own') listen(); else reel.stop(); };
  $('remix-shots').onclick = () => showShotsOf(() => on.clip.pmv.sources);
  $('remix-go').onclick = () => {
    const { mix, clip } = on;
    mix.clips = mix.clips.map((c, k) => ({ ...c, ...picksOf(clip.pmv.sources[k]) }));
    Object.assign(asked, {
      speed: $('remix-speed').value, hit: $('remix-hit').value, length: Number($('remix-length').value), keep: $('remix-keep').checked,
      start: $('remix-part').value === 'own' ? Number($('remix-start').value) : null,
    });
    mix.undo.push(mix.plan);
    mix.plan = planMix({ bars: mix.bars, duration: mix.duration, clips: mix.clips, asked });
    on.look = 'all';
    goBack();
  };
}
/** Forgets a PMV that is taken off the page. */
export function dropMix(clip) {
  if (on?.clip !== clip) return;
  reel.close();
  stills.close();
  stills = null;
  on = null;
}
