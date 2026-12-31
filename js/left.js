// Works out how long the clips being made still need: from how fast this one is going,
// and how long clips like it took before (timings.js).
const USUAL = { find: 0.12, body: 0.55, export: 0.33 }; // how the time is shared when nothing is known yet
const STEP = { find: 'finding', body: 'outlines', export: 'saving' };
const ORDER = ['find', 'body', 'follow', 'export'];

/** What clips with this cover style took before: { rate: seconds of work for a second of clip, shares }. */
function habits(past, style) {
  const list = past.filter((e) => e.style === style && e.length > 0 && e.took > 0).slice(0, 5);
  const rates = list.map((e) => e.took / e.length).sort((a, b) => a - b);
  const shares = {};
  let sum = 0;
  for (const [stage, name] of Object.entries(STEP)) { shares[stage] = list.reduce((s, e) => s + (e.steps?.[name] || 0), 0); sum += shares[stage]; }
  const whole = style === 'glass' || style === 'solid';
  if (!(sum > 0) || (whole && !(shares.body > 0))) Object.assign(shares, USUAL, whole ? {} : { body: 0 });
  sum = Object.values(shares).reduce((s, v) => s + v);
  for (const k of Object.keys(shares)) shares[k] /= sum;
  return { rate: rates.length ? rates[rates.length >> 1] : null, shares };
}
/** How much of a clip's work is behind it, 0..1. */
function doneBy(stage, p, shares) {
  if (stage === 'make' || stage === 'pmv') return p;
  if (stage === 'long') return p * 0.97;
  if (stage === 'join') return 0.97 + p * 0.03;
  let sum = 0;
  for (const s of ORDER) { if (s === stage) return Math.min(1, sum + (shares[s] || 0) * p); sum += shares[s] || 0; }
  return 0;
}

/**
 * Gives a function to call at every bit of progress: (clips, index, stage, p) -> seconds left, or null if it
 * cannot tell yet. clips: [{ length, style }]. `past`: gives the timings kept, newest first.
 */
export function createLeft(past, clock = Date.now) {
  let at = -1;
  let from = null; // where this clip was when it was first heard of: some work may have been done before
  let ends = null;
  let told = 0;
  let count = 0;
  let known = {};
  return (clips, index, stage, p) => {
    const now = clock() / 1000;
    if (index !== at) { at = index; from = null; known = {}; }
    const about = (style) => (known[style] ??= habits(past(), style));
    const clip = clips[index];
    const { rate, shares } = about(clip.style);
    const done = doneBy(stage, p, shares);
    if (stage !== 'model') from ??= { done, now };
    const did = from ? done - from.done : 0;
    const gone = from ? now - from.now : 0;
    const usual = rate && clip.length ? rate * clip.length : null;
    const pace = did > (usual ? 0.03 : 0.08) && gone > 3 ? gone / did : null;
    let all = pace ?? usual;
    if (pace && usual) { const k = Math.min(1, did * 2); all = usual * (1 - k) + pace * k; } // trust this clip more as it goes
    if (all === null) return null;
    let left = (1 - done) * all;
    for (const c of clips.slice(index + 1)) {
      const r = about(c.style).rate;
      left += r && c.length ? r * c.length : clip.length && c.length ? (all / clip.length) * c.length : all;
    }
    // Ease towards a new answer, so the number does not jump about. More clips to do is a real jump.
    const k = ends === null || clips.length !== count ? 1 : 1 - Math.exp(-(now - told) / 3);
    ends = ends === null ? now + left : ends + (now + left - ends) * k;
    told = now;
    count = clips.length;
    return Math.max(0, ends - now);
  };
}

const some = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
export function inWords(s) {
  if (s === null) return 'Working out how long this takes';
  if (s < 8) return 'Nearly done';
  if (s <= 50) return `About ${Math.ceil(s / 10) * 10} seconds left`;
  const m = Math.max(1, Math.round(s / 60));
  if (m < 60) return `About ${some(m, 'minute')} left`;
  return `About ${some(Math.floor(m / 60), 'hour')}${m % 60 ? ` ${some(m % 60, 'minute')}` : ''} left`;
}
