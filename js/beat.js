// Finds the beat of a song, and how loud each part of it is. Pure sums, so it can be tested without a browser.
const HOP = 0.01; // seconds: how finely it listens
const SLOWEST = 75; // beats a minute
const FASTEST = 180;
const USUAL = 125; // where it leans if half or double the speed would fit as well

/** Takes in the song a stretch at a time: add(left, right, n, rate). */
export function createEar() {
  const bands = [[], [], []]; // how strong the low, middle and high sounds are, every HOP
  let rate = 0;
  let lows = 0;
  let mids = 0;
  let sums = [0, 0, 0];
  let n = 0;
  let size = 0;
  return {
    bands,
    add(left, right, count, speed) {
      if (!rate) { rate = speed; size = Math.round(rate * HOP); }
      const a = 1 - Math.exp((-2 * Math.PI * 150) / rate);
      const b = 1 - Math.exp((-2 * Math.PI * 2500) / rate);
      for (let i = 0; i < count; i++) {
        const v = (left[i] + right[i]) / 2;
        lows += (v - lows) * a;
        mids += (v - mids) * b;
        sums[0] += lows * lows;
        sums[1] += (mids - lows) ** 2;
        sums[2] += (v - mids) ** 2;
        if (++n === size) { sums.forEach((s, k) => bands[k].push(s / size)); sums = [0, 0, 0]; n = 0; }
      }
    },
    /** One step in `bands`, in seconds. */
    get step() { return rate ? size / rate : HOP; },
  };
}

/** How much something starts at each step: a drum, a note. */
function starts(bands) {
  const n = bands[0].length;
  const out = new Float32Array(n);
  bands.forEach((band, k) => {
    let top = 0;
    for (const v of band) top = Math.max(top, v);
    const log = Float32Array.from(band, (v) => Math.log10(v / (top || 1) + 1e-4));
    for (let i = 2; i < n; i++) out[i] += Math.max(0, log[i] - log[i - 2]) * [3, 1, 0.6][k]; // the low drum says most: hats often fall between the beats
  });
  let sum = 0;
  let squares = 0;
  for (const v of out) { sum += v; squares += v * v; }
  const mean = sum / (n || 1);
  const spread = Math.sqrt(Math.max(1e-9, squares / (n || 1) - mean * mean));
  return out.map((v) => (v - mean) / spread);
}

/** Steps from one beat to the next. */
function tempo(on, step) {
  const at = (x) => { const j = Math.floor(x); return on[j] + ((on[j + 1] ?? 0) - on[j]) * (x - j); };
  let best = 60 / USUAL / step;
  let most = -Infinity;
  const alike = (lag) => {
    let sum = 0;
    const end = on.length - lag - 1;
    for (let i = 0; i < end; i++) sum += on[i] * at(i + lag);
    return end > 0 ? sum / end : 0;
  };
  const score = (lag) => {
    const lean = Math.exp(-0.5 * (Math.log2(60 / (lag * step) / USUAL) / 0.7) ** 2);
    return (alike(lag) + 0.5 * alike(lag * 2) + 0.25 * alike(lag * 4)) * lean;
  };
  const look = (from, to, by) => { for (let lag = from; lag <= to; lag += by) { const s = score(lag); if (s > most) { most = s; best = lag; } } };
  look(60 / FASTEST / step, 60 / SLOWEST / step, 1);
  const near = best;
  look(near - 1, near + 1, 0.1);
  return best;
}

/** The times of the beats, in seconds: each on something that starts, and about as far apart as the rest. */
export function beatsOf(bands, step) {
  const n = bands[0].length;
  if (n * step < 2) return { beats: [], gap: 0 };
  const on = starts(bands);
  const gap = tempo(on, step);
  const score = new Float32Array(n);
  const before = new Int32Array(n).fill(-1);
  const near = Math.round(gap / 2);
  const far = Math.round(gap * 2);
  const cost = Float32Array.from({ length: far + 1 }, (_, d) => (d ? 60 * Math.log(d / gap) ** 2 : 0));
  for (let i = 0; i < n; i++) {
    let most = 0;
    for (let d = near; d <= far && d <= i; d++) {
      const s = score[i - d] - cost[d];
      if (s > most) { most = s; before[i] = i - d; }
    }
    score[i] = on[i] + most;
  }
  let last = n - 1;
  for (let i = Math.max(0, n - far); i < n; i++) if (score[i] > score[last]) last = i;
  const beats = [];
  for (let i = last; i >= 0; i = before[i]) beats.push(i * step);
  // If the low sounds start halfway between them instead, it followed the hats.
  const low = starts([bands[0], new Float32Array(n), new Float32Array(n)]);
  const hit = (t) => { const i = Math.round(t); return Math.max(0, low[i - 1] ?? 0, low[i] ?? 0, low[i + 1] ?? 0, low[i + 2] ?? 0); };
  const times = beats.reverse().map((t) => t / step);
  const sum = (by) => times.reduce((s, t) => s + hit(t + by), 0);
  const late = sum(gap / 2) > sum(0) * 1.5 + 1 ? gap / 2 : 0;
  return { beats: times.map((t) => (t + late) * step).filter((t) => t < n * step), gap: gap * step };
}

/**
 * The song in bars of four beats: [{ beats: [times], end, loud }], `loud` from 0 (the quietest bar) to 1.
 * The first beat of a bar is where the low sounds are strongest.
 */
export function barsOf(bands, step) {
  const { beats, gap } = beatsOf(bands, step);
  if (beats.length < 8) return [];
  const at = (band, t, r = 3) => { let s = 0; const i = Math.round(t / step); for (let j = Math.max(0, i - 1); j <= Math.min(band.length - 1, i + r); j++) s += band[j]; return s; };
  const first = [0, 1, 2, 3].map((k) => { let s = 0; let n = 0; for (let i = k; i < beats.length; i += 4) { s += Math.sqrt(at(bands[0], beats[i], 6)); n++; } return s / n; });
  const phase = first.indexOf(Math.max(...first));
  const bars = [];
  for (let i = phase; i < beats.length; i += 4) {
    const own = beats.slice(i, i + 4);
    const end = beats[i + 4] ?? own.at(-1) + gap;
    let sum = 0;
    let n = 0;
    for (let j = Math.round(own[0] / step); j < Math.min(bands[0].length, end / step); j++) { sum += bands[0][j] + bands[1][j] + bands[2][j]; n++; }
    bars.push({ beats: own, end, power: n ? sum / n : 0 });
  }
  const order = bars.map((b) => b.power).sort((a, b) => a - b);
  const top = order.at(-1) || 1;
  // By loudness, and by its place among the other bars. A song that is as loud all through has no quiet part.
  return bars.map(({ beats: own, end, power }) => ({ beats: own, end, loud: power > top * 0.5 && order[0] > top * 0.5 ? 0.6 : order.lastIndexOf(power) / Math.max(1, order.length - 1) }));
}
