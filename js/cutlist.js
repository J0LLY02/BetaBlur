// Plans a PMV: which piece of which clip goes where, cut to the beat. Nothing here touches the videos themselves.
const EDGE = 0.3; // seconds left out at both ends of a clip: fades and cuts live there
const SLOT = 0.5; // how finely a clip is divided to keep track of what was used
const SHORT = 0.36; // never cut faster than this

/** How many beats each piece lasts in a bar of four. */
function pattern(loud, k, beat) {
  const list = loud < 0.3 ? [4] : loud < 0.7 ? [2, 2] : k % 2 ? [1, 1, 2] : [2, 1, 1];
  return beat < SHORT ? [4] : beat * 1 < SHORT * 1.1 ? [2, 2] : list;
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

/**
 * `clips`: [{ long, busy }], in seconds, `busy` being how much moves in each half second, 0 to 1. `length`: how long it
 * should be. Gives { start, total, pieces: [{ clip, at, from, long, punch }] }: `start` is where in the song it begins,
 * `at` where in the clip and `from` where in the PMV a piece is.
 */
export function planCuts({ bars, duration, clips, length = Infinity, random = Math.random }) {
  const start = startOf(bars, length, duration);
  const total = Math.min(length, duration - start);
  // The moments to cut at, counted from the start of the PMV.
  const cuts = [];
  bars.forEach(({ beats, end, loud }, k) => {
    const beat = (end - beats[0]) / Math.max(1, beats.length);
    let i = 0;
    for (const n of pattern(loud, k, beat)) { if (beats[i] !== undefined) cuts.push({ t: beats[i] - start, punch: loud >= 0.7 }); i += n; }
  });
  let list = cuts.filter((c) => c.t > SHORT && c.t < total - SHORT);
  if (!list.length || list[0].t > 3) { // no beat there, as in a long intro: a cut every two seconds
    const until = list[0]?.t ?? total;
    const fill = [];
    for (let t = 2; t < until - 1; t += 2) fill.push({ t, punch: false });
    list = [...fill, ...list];
  }
  const ends = [...list, { t: total, punch: false }];

  const used = clips.map(({ long }) => new Uint16Array(Math.max(1, Math.ceil(long / SLOT))));
  let bag = [];
  let last = -1;
  const room = (k) => Math.max(0, clips[k].long - (clips[k].long > 2 ? 2 * EDGE : 0));
  /** The next clip: all of them come round before any does again, and never the same twice running. */
  const next = (need) => {
    if (!bag.length) {
      bag = clips.map((_, k) => k);
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    }
    let i = bag.findIndex((k) => k !== last && room(k) >= need);
    if (i < 0) i = bag.findIndex((k) => k !== last);
    if (i < 0) i = 0;
    return (last = bag.splice(i, 1)[0]);
  };
  const place = (k, need, lively) => {
    const { long, busy } = clips[k];
    const edge = long > 2 ? EDGE : 0;
    let best = edge;
    let most = -Infinity;
    for (let at = edge; at <= long - edge - need + 1e-6; at += SLOT / 2) {
      let seen = 0;
      let moves = 0;
      let n = 0;
      for (let s = Math.floor(at / SLOT); s < Math.min(used[k].length, (at + need) / SLOT); s++) { seen += used[k][s]; moves += busy?.[s] ?? 0.5; n++; }
      const score = -3 * (seen / Math.max(1, n)) + (moves / Math.max(1, n)) * (lively ? 1 : 0.4) + random() * 0.35;
      if (score > most) { most = score; best = at; }
    }
    for (let s = Math.floor(best / SLOT); s < Math.min(used[k].length, (best + need) / SLOT); s++) used[k][s]++;
    return best;
  };
  const pieces = [];
  let from = 0;
  let punch = false;
  for (const end of ends) {
    while (end.t - from > 1e-6) {
      const need = end.t - from;
      const k = next(need);
      let long = Math.min(need, Math.max(0.1, room(k)));
      if (need - long < SHORT && need - long > 1e-6) long = clips[k].long >= need ? need : long; // no slivers
      const at = Math.max(0, Math.min(place(k, long, punch), clips[k].long - long));
      pieces.push({ clip: k, at, from, long, punch });
      from += long;
      if (pieces.length > 5000) return { start, total: from, pieces };
    }
    from = end.t;
    punch = end.punch;
  }
  return { start, total, pieces };
}
