// Plans a PMV: which piece of which clip goes where, cut to the beat. Nothing here touches the videos themselves,
// so the same plan is used to show it in the editor and to make the finished video.
const EDGE = 0.3; // seconds left out at both ends of a clip: fades and cuts live there
const SLOT = 0.5; // how finely a clip is divided to keep track of what was used
export const SHORT = 0.36; // never cut faster than this, which also keeps flashes under three a second
const TURNS = ['zoom', 'shake', 'zoom', 'flash']; // what a mix of hits goes through

/** How a PMV is made if nobody says otherwise. `start`: where in the song, null for the best part. `words`: lines of text. */
export const USUAL = { length: 60, speed: 'song', hit: 'zoom', start: null, words: '', how: 'line', keep: false };

/** How many beats each piece lasts in a bar of four. A bar without any goes on with the piece before it. */
function pattern(speed, loud, k, beat) {
  const part = loud < 0.3 ? 0 : loud < 0.7 ? 1 : 2;
  const quick = k % 2 ? [1, 1, 2] : [2, 1, 1];
  const list = {
    slow: [k % 2 ? [] : [4], [4], [2, 2]],
    song: [[4], [2, 2], quick],
    fast: [[2, 2], quick, [1, 1, 1, 1]],
  }[speed][part];
  return list.includes(1) && beat < SHORT ? [2, 2] : list;
}

/** Where to start, so that the loudest stretch of `length` seconds is used, with something quieter before it kicks in. */
export function startOf(bars, length, duration) {
  if (length >= duration - 1 || !bars.length) return 0;
  const mean = (a, b) => { let s = 0; let n = 0; for (const x of bars) if (x.beats[0] >= a && x.beats[0] < b) { s += x.loud; n++; } return n ? s / n : 0; };
  let best = 0;
  let most = -Infinity;
  for (const { beats: [t] } of bars) {
    if (t + length > duration + 0.05) break;
    const s = mean(t, t + length) + 0.15 * (mean(t + length * 0.15, t + length) - mean(t, t + length * 0.15));
    if (s > most + 1e-9) { most = s; best = t; }
  }
  return best;
}

const IN = 0.05; // stay this far from a cut inside a clip
const STEP = 3.2; // about how long a shot may be: longer ones are offered in parts
const LEAST = 0.5; // shorter bits between two cuts are nobody's shot

/** The stretches of a clip between its cuts: [[from, to]]. */
function between({ long, cuts = [] }) {
  const ends = [0, ...cuts.filter((t) => t > 0 && t < long), long];
  return ends.slice(1).map((to, i) => [ends[i], to]);
}
/** A clip as shots to choose from: [{ from, long }]. Cut where the clip cuts itself, and long ones in even parts. */
export function shotsIn(clip) {
  const list = between(clip).filter(([a, b]) => b - a >= LEAST).flatMap(([a, b]) => {
    const n = Math.max(1, Math.round((b - a) / STEP));
    return Array.from({ length: n }, (_, i) => ({ from: a + ((b - a) * i) / n, long: (b - a) / n }));
  });
  return list.length ? list : [{ from: 0, long: clip.long }];
}
/** Where pieces may be taken from: never across a cut, and only from the shots in `good` if some were picked. */
function spansOf(clip) {
  const { long, cuts = [], good } = clip;
  const edge = long > 2 ? EDGE : 0;
  const join = []; // picked shots that follow on from each other are one
  for (const [from, size] of [...(good || [])].sort((a, b) => a[0] - b[0])) {
    const last = join.at(-1);
    if (last && from - last[1] < 0.02) last[1] = Math.max(last[1], from + size); else join.push([from, from + size]);
  }
  return between(clip).flatMap(([a, b]) => {
    const [low, high] = [cuts.includes(a) ? a + IN : a, cuts.includes(b) ? b - IN : b];
    if (good?.length) return join.map(([c, d]) => [Math.max(low, c), Math.min(high, d)]);
    return [[low > a ? low : a + edge, high < b ? high : b - edge]];
  }).filter(([a, b]) => b - a > 0.1);
}
const roomIn = (clip) => Math.max(0, ...spansOf(clip).map(([a, b]) => b - a));
/** Numbers of the clips that go in: all, or only those with picked shots if there are any. */
const allowed = (clips) => {
  const some = clips.some((c) => c.good?.length);
  return clips.flatMap((c, k) => (!some || c.good?.length ? [k] : []));
};
/** How often each half second of these clips is in `pieces`. */
function usedIn(pieces, clips) {
  const used = clips.map(({ long }) => new Uint16Array(Math.max(1, Math.ceil(long / SLOT))));
  for (const p of pieces) use(used[p.clip], p.at, p.long);
  return used;
}
function use(used, at, need) { for (let s = Math.floor(at / SLOT); s < Math.min(used.length, (at + need) / SLOT); s++) used[s]++; }
/** Where in a clip to take `need` seconds from: not seen before if possible, and with something going on. */
function bestPlace(clip, used, need, lively, random) {
  const { long, busy } = clip;
  const fits = spansOf(clip).filter(([a, b]) => b - a >= need - 1e-6);
  let best = 0;
  let most = -Infinity;
  for (const [a, b] of fits.length ? fits : [[0, long]]) {
    for (let at = a; at <= b - need + 1e-6; at += SLOT / 2) {
      let seen = 0;
      let moves = 0;
      let n = 0;
      for (let s = Math.floor(at / SLOT); s < Math.min(used.length, (at + need) / SLOT); s++) { seen += used[s]; moves += busy?.[s] ?? 0.5; n++; }
      const score = -3 * (seen / Math.max(1, n)) + (moves / Math.max(1, n)) * (lively ? 1 : 0.4) + random() * 0.35;
      if (score > most) { most = score; best = at; }
    }
  }
  return Math.max(0, Math.min(best, long - need));
}

/**
 * `clips`: [{ long, busy, cuts, good }], in seconds: `busy` is how much moves in each half second, 0 to 1, `cuts` where the
 * clip itself cuts to something else, `good` the shots that were picked, as [from, long]. `length`: how long it
 * should be. `begin`: where in the song to start, null for the best part. `hit`: what happens on a hard beat.
 * Gives { start, total, pieces: [{ clip, at, from, long, hit }] }: `start` is where in the song it begins,
 * `at` where in the clip and `from` where in the PMV a piece is.
 */
export function planCuts({ bars, duration, clips, length = Infinity, speed = 'song', hit = 'zoom', begin = null, random = Math.random }) {
  const start = begin === null ? startOf(bars, length, duration) : Math.max(0, Math.min(begin, duration - Math.min(length, duration, 5)));
  const total = Math.min(length, duration - start);
  // The moments to cut at, counted from the start of the PMV.
  const cuts = [];
  let turn = 0;
  bars.forEach(({ beats, end, loud }, k) => {
    const beat = (end - beats[0]) / Math.max(1, beats.length);
    let i = 0;
    for (const n of pattern(speed, loud, k, beat)) {
      const t = (beats[i] ?? NaN) - start;
      if (t > SHORT && t < total - SHORT) cuts.push({ t, hit: loud < 0.7 || !hit ? '' : hit === 'mix' ? TURNS[turn++ % TURNS.length] : hit });
      i += n;
    }
  });
  const begins = Math.min(total, (bars.find((b) => b.beats[0] >= start - 0.01)?.beats[0] ?? Infinity) - start);
  const fill = []; // no beat there, as in a long intro: a cut every two seconds
  if (begins > 3) for (let t = 2; t < begins - 1; t += 2) fill.push({ t, hit: '' });
  const ends = [...fill, ...cuts, { t: total, hit: '' }];

  const used = usedIn([], clips);
  const can = allowed(clips);
  const times = clips.map(() => 0);
  const rooms = clips.map(roomIn);
  let bag = [];
  let last = -1;
  /** The next clip: all of them come round before any does again, and never the same twice running if there is another. */
  const next = (need) => {
    if (!bag.length) {
      bag = [...can];
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    }
    const others = can.filter((k) => k !== last).sort((a, b) => times[a] - times[b]);
    const k = bag.find((c) => c !== last && rooms[c] >= need)
      ?? others.find((c) => rooms[c] >= need) // one that was in already, rather than going over a cut
      ?? can.find((c) => rooms[c] >= need)
      ?? others.find((c) => clips[c].long >= need)
      ?? bag.find((c) => c !== last) ?? bag[0];
    if (bag.includes(k)) bag.splice(bag.indexOf(k), 1);
    times[k]++;
    return (last = k);
  };
  const pieces = [];
  let from = 0;
  let now = '';
  for (const end of ends) {
    while (end.t - from > 1e-6) {
      const need = end.t - from;
      const k = next(need);
      const long = Math.min(need, Math.max(0.1, clips[k].long));
      const at = bestPlace(clips[k], used[k], long, !!now, random);
      use(used[k], at, long);
      pieces.push({ clip: k, at, from, long, hit: now });
      now = '';
      from += long;
      if (pieces.length > 5000) return { start, total: from, pieces };
    }
    from = end.t;
    now = end.hit;
  }
  return { start, total, pieces };
}

/** Lines of text on the beat, spread out evenly: [{ text, from, long }]. `how`: 'line' for a whole line at a time, 'word' for a word on every beat. */
export function planWords({ words, how, bars, start, total }) {
  const lines = words.split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean);
  let marks = bars.flatMap((b) => b.beats.map((t, i) => ({ t: t - start, first: !i })));
  if (marks.length < 8) marks = Array.from({ length: Math.floor(total * 2) }, (_, i) => ({ t: i / 2, first: i % 4 === 0 }));
  marks = marks.filter(({ t }) => t >= -0.01 && t < total - 0.3);
  const starts = marks.flatMap((m, i) => (m.first ? [i] : [])); // beats that begin a bar
  const at = (i) => marks[i]?.t ?? total;
  const out = [];
  let free = 0; // the first bar with nothing on it
  lines.forEach((text, n) => {
    const list = how === 'word' ? text.split(' ') : [text];
    const bar = Math.max(free, Math.floor(((n + 0.5) * starts.length) / lines.length));
    if (bar >= starts.length) return;
    const first = starts[bar];
    const size = how === 'word' ? Math.ceil((list.length + 1) / 4) : 1; // bars it needs: the last word stays a little
    const until = starts[bar + size] === undefined ? total : at(starts[bar + size]);
    list.forEach((word, i) => {
      const from = at(first + i);
      const long = (i < list.length - 1 ? Math.min(at(first + i + 1), until) : until) - from;
      if (long > 0.1) out.push({ text: word, from, long });
    });
    free = bar + size;
  });
  return out;
}

/** Everything about a PMV: what planCuts and planWords give, and how it was asked for. */
export function planMix({ bars, duration, clips, asked, random }) {
  const a = { ...USUAL, ...asked };
  const cuts = planCuts({ bars, duration, clips, length: a.length || Infinity, speed: a.speed, hit: a.hit, begin: a.start, random });
  return { ...cuts, asked: a, words: planWords({ ...a, bars, ...cuts }) };
}

// ---------- changing one ----------
/** Number of the piece that shows at `t`. */
export function pieceAt(pieces, t) {
  let a = 0;
  let b = pieces.length - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (pieces[m].from <= t + 1e-6) a = m; else b = m - 1; }
  return a;
}
/** Another clip in piece `i`, or null if that clip is too short for it. */
export function swapClip(pieces, i, clip, clips, random = Math.random) {
  const { long, hit } = pieces[i];
  if (clips[clip].long < long - 0.01) return null;
  const at = bestPlace(clips[clip], usedIn(pieces.filter((_, j) => j !== i), clips)[clip], long, !!hit, random);
  return pieces.map((p, j) => (j === i ? { ...p, clip, at } : p));
}
/** Cuts piece `i` in two on the beat nearest its middle, with another clip in the second half. Null if it is too short. */
export function splitPiece(pieces, i, clips, beats, random = Math.random) {
  const p = pieces[i];
  const middle = p.from + p.long / 2;
  const fits = (t) => t - p.from >= SHORT - 1e-6 && p.from + p.long - t >= SHORT - 1e-6;
  const cut = [...beats].sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle)).find(fits) ?? (fits(middle) ? middle : null);
  if (cut === null) return null;
  const long = p.from + p.long - cut;
  const two = [...pieces.slice(0, i), { ...p, long: cut - p.from }, { ...p, at: p.at + cut - p.from, from: cut, long, hit: '' }, ...pieces.slice(i + 1)];
  const near = [p.clip, pieces[i + 1]?.clip];
  const used = usedIn(pieces, clips).map((u) => u.reduce((a, b) => a + b, 0) / u.length);
  const others = allowed(clips).filter((k) => !near.includes(k) && roomIn(clips[k]) >= long).sort((a, b) => used[a] - used[b]);
  return others.length ? swapClip(two, i + 1, others[0], clips, random) : two;
}
/** Piece `i` goes on through the one after it, or the one after it begins sooner if the clip in `i` is too short. Null if both are, or it is the last. */
export function joinPiece(pieces, i, clips) {
  const p = pieces[i];
  const next = pieces[i + 1];
  if (!next) return null;
  const long = p.long + next.long;
  const one = [[p.clip, p.at], [next.clip, next.at - p.long]].find(([k]) => clips[k].long >= long - 0.01);
  if (!one) return null;
  const [clip, at] = one;
  return [...pieces.slice(0, i), { ...p, clip, long, at: Math.max(0, Math.min(at, clips[clip].long - long)) }, ...pieces.slice(i + 2)];
}
