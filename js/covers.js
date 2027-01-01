// Pure logic: reading detector output, following parts between frames, and
// working out where covers go. No browser features, so it can be unit tested.
// All boxes are fractions of the upright picture (0..1), as {x, y, w, h}.

import { GLASS, JUMP, apart, backdropAt, bodyAt, glassAt, openRoom, roomFrom, sideOfCut, tinyOf } from './body.js';
import { createGlass } from './glass.js';
import { calmEyes } from './eyes.js';
import { settleMen } from './men.js';
import { cutsIn, shotAt } from './shots.js';
import { leaveOthers } from './tone.js';

export const LABELS = [
  'FEMALE_GENITALIA_COVERED', 'FACE_FEMALE', 'BUTTOCKS_EXPOSED', 'FEMALE_BREAST_EXPOSED',
  'FEMALE_GENITALIA_EXPOSED', 'MALE_BREAST_EXPOSED', 'ANUS_EXPOSED', 'FEET_EXPOSED',
  'BELLY_COVERED', 'FEET_COVERED', 'ARMPITS_COVERED', 'ARMPITS_EXPOSED', 'FACE_MALE',
  'BELLY_EXPOSED', 'MALE_GENITALIA_EXPOSED', 'ANUS_COVERED', 'FEMALE_BREAST_COVERED',
  'BUTTOCKS_COVERED',
];

/** Eyes come from a second model (eyes.js), so they get their own number. */
export const EYES = LABELS.length;
const labelId = (l) => (l === 'EYES' ? EYES : LABELS.indexOf(l));

export const PARTS = [
  { id: 'genitals', name: 'Female genitals', on: true, labels: ['FEMALE_GENITALIA_EXPOSED'] },
  { id: 'breasts', name: 'Breasts', on: true, labels: ['FEMALE_BREAST_EXPOSED'] },
  { id: 'bum', name: 'Bum', on: true, labels: ['BUTTOCKS_EXPOSED'], fickle: true, also: ['BUTTOCKS_COVERED'] },
  { id: 'anus', name: 'Anus', on: true, labels: ['ANUS_EXPOSED'], fickle: true },
  { id: 'malegenitals', name: 'Male genitals', labels: ['MALE_GENITALIA_EXPOSED'] },
  { id: 'malechest', name: 'Male chest', labels: ['MALE_BREAST_EXPOSED'] },
  { id: 'eyes', name: 'Eyes only', labels: ['EYES'] },
  { id: 'face', name: 'Whole face', labels: ['FACE_FEMALE', 'FACE_MALE'] },
  { id: 'belly', name: 'Belly', labels: ['BELLY_EXPOSED'] },
  { id: 'feet', name: 'Feet', labels: ['FEET_EXPOSED'] },
  { id: 'armpits', name: 'Armpits', labels: ['ARMPITS_EXPOSED'] },
  { id: 'genitals-c', name: 'Genitals', clothed: true, labels: ['FEMALE_GENITALIA_COVERED'] },
  { id: 'breasts-c', name: 'Breasts', clothed: true, labels: ['FEMALE_BREAST_COVERED'] },
  { id: 'bum-c', name: 'Bum', clothed: true, labels: ['BUTTOCKS_COVERED'], fickle: true },
  { id: 'anus-c', name: 'Anus', clothed: true, labels: ['ANUS_COVERED'], fickle: true },
  { id: 'belly-c', name: 'Belly', clothed: true, labels: ['BELLY_COVERED'] },
  { id: 'feet-c', name: 'Feet', clothed: true, labels: ['FEET_COVERED'] },
  { id: 'armpits-c', name: 'Armpits', clothed: true, labels: ['ARMPITS_COVERED'] },
];

export const DEFAULTS = {
  parts: Object.fromEntries(PARTS.map((p) => [p.id, !!p.on])),
  style: 'pixelate', // 'pixelate' | 'blur' | 'black' (a bar with a message) | 'glass' (glass) | 'solid' (whole body)
  message: 'BLOCKED',
  head: true, // whole-body style: leave her head showing
  colour: '#101012', // for 'solid'
  pixel: 6, // block size, % of the picture's short side
  barCover: 130, // the same as `cover`, for the bars of 'black'. The parts it pixelates go by `cover`
  cover: 130, // cover size, % of the detected area. Under 100 the edges of a part can show: only ever the owner's choice
  sensitivity: 50, // 0..100
  men: true, // never cover men
  background: true, // keep working when the page is not on screen
  reverse: false, // cover the whole picture except the parts in `show`
  show: Object.fromEntries(PARTS.filter((p) => !p.clothed).map((p) => [p.id, p.id === 'face'])),
  bar: Object.fromEntries(PARTS.filter((p) => !p.clothed).map((p) => [p.id, true])), // for 'black': which parts get the bar. The rest are pixelated
};

// Glass finds skin by itself. Ticked parts only make sure of the bare ones, so more ticks just turn
// clothes to glass. 60 finds fainter parts than the usual 50. On the clips tried it kept the same clothes, and 70 lost some.
const FOR_GLASS = { cover: 130, sensitivity: 60, men: true, reverse: false, parts: DEFAULTS.parts };
/** The settings as they are used: Glass brings its own, whatever is set. */
export const inUse = (s) => (s.style === 'glass' ? { ...s, ...FOR_GLASS, parts: { ...FOR_GLASS.parts } } : s);

export const FLOOR = 0.05; // weakest score worth remembering
const HOLD = 0.5; // keep covering this long after a part is lost (seconds)
const PRE = 0.25; // start covering this long before it is first seen
const LINK = 1.0; // gaps up to this long are filled in
// Someone lying flat is seen in fits and starts, so gaps in `fickle` parts may be longer within one shot.
const LINK_FICKLE = 3;
/** What is covered now can depend on what is seen up to this much later (seconds). */
export const LOOKAHEAD = LINK_FICKLE + HOLD + 2 * PRE + 1.5; // the last is for men.js

/** Styles that hide the whole body instead of single parts. */
export const isWhole = (style) => style === 'glass' || style === 'solid';
/** Is everything covered but the parts in `show`? */
export const isReverse = (s) => !!s.reverse && !isWhole(s.style);
/** Whether a part gets the bar with 'black', dressed or bare. Anything that is not a part does. */
export const hasBar = (s, part) => !part || s.bar?.[part.replace(/-c$/, '')] !== false;
/** Eyes take a model of their own, so only look for them when asked to. */
export const needsEyes = (s) => !!(isReverse(s) ? s.show.eyes || s.parts.eyes : s.parts.eyes);

/** Slider 0..100 to minimum score. 50 gives about 0.2, NudeNet's own default. */
export const threshold = (sensitivity) => 0.6 * Math.pow(0.07 / 0.6, sensitivity / 100);

export function iou(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
}

/**
 * Turns raw model output ([4 + classes] x anchors) into detections.
 * Every class above the floor counts, not only the best one, so a part the
 * model is torn about (clothed or bare?) is not dropped.
 * sx/sy convert model pixels to fractions of the picture.
 */
export function readOutput(data, anchors, sx, sy, floor = FLOOR) {
  const out = [];
  for (let c = 0; c < LABELS.length; c++) {
    const row = (4 + c) * anchors;
    const found = [];
    for (let i = 0; i < anchors; i++) {
      const s = data[row + i];
      if (!(s >= floor)) continue;
      const w = data[2 * anchors + i];
      const h = data[3 * anchors + i];
      const x0 = Math.max(0, (data[i] - w / 2) * sx);
      const y0 = Math.max(0, (data[anchors + i] - h / 2) * sy);
      const x1 = Math.min(1, (data[i] + w / 2) * sx);
      const y1 = Math.min(1, (data[anchors + i] + h / 2) * sy);
      if (x1 > x0 && y1 > y0) found.push({ c, s, x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
    found.sort((a, b) => b.s - a.s);
    const kept = [];
    for (const d of found) {
      if (kept.length >= 30) break;
      if (kept.every((k) => iou(k, d) < 0.45)) kept.push(d);
    }
    out.push(...kept);
  }
  return out;
}

/** Adds what a second look at the same picture found. Where both saw the same thing, the surer one counts. */
export function addSecond(dets, others) {
  for (const d of others) {
    const same = dets.find((o) => o.c === d.c && iou(o, d) > 0.45);
    if (!same) dets.push(d);
    else if (same.s < d.s) Object.assign(same, d);
  }
  return dets;
}

const FLAT = ['BUTTOCKS_EXPOSED', 'BUTTOCKS_COVERED', 'ANUS_EXPOSED', 'ANUS_COVERED'].map(labelId);

/** The best score for a bum. In between means the model is unsure, and it is worth turning the picture. */
export function bumScore(data, anchors) {
  let best = 0;
  for (const c of FLAT) for (let i = (4 + c) * anchors, end = i + anchors; i < end; i++) if (data[i] > best) best = data[i];
  return best;
}

/** Turns the top left w x h of an N x N picture a quarter clockwise (way 1) or the other way (-1). */
export function turnPicture(px, N, w, h, way) {
  const from = new Uint32Array(px.buffer, px.byteOffset, N * N);
  const to = new Uint32Array(N * N).fill(0xff000000);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = way > 0 ? h - 1 - y : y;
      const v = way > 0 ? x : w - 1 - x;
      to[v * N + u] = from[y * N + x];
    }
  }
  return new Uint8ClampedArray(to.buffer);
}

/** Adds what was seen in a turned picture. Only bums: people lying down are what turning helps with. */
export function addTurned(dets, turned, way) {
  for (const d of turned) {
    if (!FLAT.includes(d.c)) continue;
    const back = { c: d.c, s: d.s, x: way > 0 ? d.y : 1 - d.y - d.h, y: way > 0 ? 1 - d.x - d.w : d.x, w: d.h, h: d.w };
    const same = dets.find((o) => o.c === d.c && iou(o, back) > 0.45);
    if (!same) dets.push(back);
    else if (same.s < back.s) Object.assign(same, back);
  }
  return dets;
}

const RIVALS = [ // the same place seen as a woman's or a man's
  [['FEMALE_GENITALIA_EXPOSED', 'FEMALE_GENITALIA_COVERED'], 'MALE_GENITALIA_EXPOSED'],
  [['FEMALE_BREAST_EXPOSED', 'FEMALE_BREAST_COVERED'], 'MALE_BREAST_EXPOSED'],
  [['FACE_FEMALE'], 'FACE_MALE'],
].map(([f, m]) => [f.map(labelId), labelId(m)]);

/**
 * Notes which detections are of a man: `male` is true when that is the better
 * match, `sure` when it is not a close call. A woman side-on can narrowly pass
 * for a man, so nobody's whole body is left out on `male` alone.
 */
export function markMen(dets) {
  for (const [female, male] of RIVALS) {
    const hers = dets.filter((d) => female.includes(d.c));
    const his = dets.filter((d) => d.c === male);
    for (const d of his) {
      const rival = Math.max(0, ...hers.filter((f) => iou(f, d) > 0.45).map((f) => f.s));
      d.male = d.s > rival;
      d.sure = d.s >= 0.4 && d.s >= rival * 1.5;
    }
    for (const d of hers) d.male = his.some((m) => m.s > d.s && iou(m, d) > 0.45);
  }
  return dets;
}

const DRESSED = [
  ['FEMALE_BREAST_EXPOSED', 'FEMALE_BREAST_COVERED'],
  ['FEMALE_GENITALIA_EXPOSED', 'FEMALE_GENITALIA_COVERED'],
  ['BUTTOCKS_EXPOSED', 'BUTTOCKS_COVERED'],
  ['ANUS_EXPOSED', 'ANUS_COVERED'],
].map((pair) => pair.map(labelId));

const AROUND = 1; // seconds either side to go by
/**
 * For Glass, which hides all bare skin anyway: drops "bare" where she is really
 * dressed, so a bikini top is left alone. Either the same picture says so more
 * clearly, or nearly every picture around it does. A real flash, a fifth of a
 * second or more, stays. If it is at all close, so does the rest. `shotOf`: which shot a time is in.
 */
export function leaveClothes(frames, shotOf = () => 0) {
  const shots = frames.map((f) => shotOf(f.t));
  const verdicts = frames.map(({ dets }) => DRESSED.map(([bare, clothed]) => {
    const best = (c) => Math.max(0, ...dets.filter((d) => d.c === c).map((d) => d.s));
    const b = best(bare);
    const c = best(clothed);
    return c >= 0.4 && c >= b * 1.3 ? 'dressed' : b >= 0.4 && b > c ? 'bare' : '';
  }));
  const around = (i, which) => {
    let n = 0;
    let dressed = 0;
    let bare = 0;
    for (const step of [-1, 1]) {
      for (let j = step < 0 ? i : i + 1; frames[j] && shots[j] === shots[i] && Math.abs(frames[j].t - frames[i].t) <= AROUND; j += step) {
        n++;
        if (verdicts[j][which] === 'dressed') dressed++;
        if (verdicts[j][which] === 'bare') bare++;
      }
    }
    return { n, dressed: dressed / n, bare: bare / n };
  };
  return frames.map((f, i) => {
    const dets = f.dets.filter((d) => {
      const which = DRESSED.findIndex(([bare]) => bare === d.c);
      if (which < 0) return true;
      const clothed = DRESSED[which][1];
      if (d.s < 0.4 && f.dets.some((o) => o.c === clothed && o.s >= 0.4 && o.s >= d.s * 1.8 && iou(o, d) > 0.35)) return false;
      const near = around(i, which);
      return near.n < 8 || near.dressed < 0.55 || near.bare > (d.s < 0.6 ? 0.15 : 0.07);
    });
    return dets.length === f.dets.length ? f : { ...f, dets };
  });
}

const CLEAR = 0.5; // surely bare
const WINDOW = 3; // seconds either side that settle a tie. LOOKAHEAD must leave room for it
const UNDRESSING = 0.5; // that long before and after something surely bare, nothing is taken for clothes

/** How much of `d` is inside `o`, 0..1. */
function inside(d, o) {
  const w = Math.min(d.x + d.w, o.x + o.w) - Math.max(d.x, o.x);
  const h = Math.min(d.y + d.h, o.y + o.h) - Math.max(d.y, o.y);
  return w > 0 && h > 0 ? (w * h) / (d.w * d.h) : 0;
}

/**
 * For the styles that cover single parts, where a mistake would show: drops a faint "bare" on someone dressed,
 * like cleavage above a top. The same place must look clearly dressed in the same picture, or it must be a single
 * odd look, unlike the ones before and after. A tie, just as bare as dressed, goes by how the same place looks when it
 * is clear, a few seconds either side; `careful` covers every tie. Never near something surely bare, and never for bums: those are often
 * taken for dressed.
 */
export function leaveCleavage(frames, shotOf = () => 0, careful = false) {
  const shots = frames.map((f) => shotOf(f.t));
  const pairs = DRESSED.slice(0, 2);
  const best = frames.map(({ dets }) => pairs.map((pair) => pair.map((c) => Math.max(0, ...dets.filter((d) => d.c === c).map((d) => d.s)))));
  /** Looks in the same shot, up to `far` seconds away. */
  const near = (i, far) => {
    const out = [];
    for (const step of [-1, 1]) for (let j = i + step; frames[j] && shots[j] === shots[i] && Math.abs(frames[j].t - frames[i].t) <= far; j += step) out.push(j);
    return out;
  };
  /** How bare and how dressed the place of `d` looks in that look. */
  const place = (j, which, d, fits = (o) => inside(d, o) > 0.6) => pairs[which].map((c) => Math.max(0, ...frames[j].dets.filter((o) => o.c === c && fits(o)).map((o) => o.s)));
  const dressed = ([bare, clothed]) => clothed >= 0.4 && clothed >= bare * 1.5;
  const isDressed = (j, which, d) => dressed(place(j, which, d));
  /** As bare as it is dressed, on someone who is clearly dressed around then and hardly ever clearly bare. */
  const settledTie = (i, which, d) => {
    const [bare, clothed] = place(i, which, d);
    if (careful || clothed < Math.max(0.2, bare * 0.4)) return false;
    let yes = 0;
    let no = 0;
    for (const j of near(i, WINDOW)) {
      const [b, c] = place(j, which, d, (o) => match(d, o) > 0.3);
      if (dressed([b, c])) yes++;
      else if (b >= 0.4 && c < b * 0.4) no++;
    }
    return yes >= 6 && no * 10 <= yes;
  };
  /** The two looks before and the two after, if it is all one shot. */
  const beside = (i) => {
    const out = [i - 2, i - 1, i + 1, i + 2].filter((j) => frames[j] && shots[j] === shots[i] && Math.abs(frames[j].t - frames[i].t) <= 0.5);
    return out.length === 4 ? out : null;
  };
  /** A single look unlike the ones beside it: there it is clearly dressed, or she is in view with no trace of it. */
  const odd = (i, which, d) => {
    const others = beside(i);
    if (!others) return false;
    return others.every((j) => isDressed(j, which, d))
      || d.s < 0.4 && others.every((j) => !best[j][which][0] && frames[j].dets.some((o) => o.s >= 0.4));
  };
  const sure = frames.map((f, i) => pairs.map(([bare], which) => f.dets.some((d) => d.c === bare && d.s >= CLEAR && !odd(i, which, d) && !settledTie(i, which, d))));
  // One look alone keeps only itself covered. Two close together speak for what is around them.
  const surely = sure.map((s, i) => s.map((yes, which) => yes && near(i, 0.3).some((j) => sure[j][which])));
  return frames.map((f, i) => {
    const dets = f.dets.filter((d) => {
      const which = pairs.findIndex(([bare]) => bare === d.c);
      if (which < 0) return true;
      if (sure[i][which] && d.s >= CLEAR || [i, ...near(i, UNDRESSING)].some((j) => surely[j][which])) return true;
      return !(d.s < CLEAR && isDressed(i, which, d)) && !odd(i, which, d) && !settledTie(i, which, d);
    });
    return dets.length === f.dets.length ? f : { ...f, dets };
  });
}

const HIS_TOP = ['FACE_MALE', 'MALE_BREAST_EXPOSED'].map(labelId);
/**
 * With him behind her and both facing the camera, a bum is right under his chest, and its box can reach up over him.
 * Takes off the part of the box that is over a face or chest that is surely his, seen in this look or the one
 * on either side. Never more than half the box, so a bum in front of him stays covered.
 */
export function leaveHim(frames, shotOf = () => 0) {
  const his = frames.map((f) => f.dets.filter((d) => HIS_TOP.includes(d.c) && d.male && d.sure));
  const shots = frames.map((f) => shotOf(f.t));
  return frames.map((f, i) => {
    if (!f.dets.some((d) => FLAT.includes(d.c))) return f;
    const near = [i - 1, i, i + 1].filter((j) => frames[j] && shots[j] === shots[i] && Math.abs(frames[j].t - f.t) <= PRE).flatMap((j) => his[j]);
    if (!near.length) return f;
    return { ...f, dets: f.dets.map((d) => {
      if (!FLAT.includes(d.c)) return d;
      let top = d.y;
      for (const m of near) {
        const across = Math.min(d.x + d.w, m.x + m.w) - Math.max(d.x, m.x);
        if (across > 0.4 * Math.min(d.w, m.w) && m.y + m.h / 2 < d.y + d.h / 2) top = Math.max(top, m.y + m.h);
      }
      top = Math.min(top, d.y + d.h / 2);
      return top > d.y ? { ...d, y: top, h: d.y + d.h - top } : d;
    }) };
  });
}
const MEN_ONLY = ['malegenitals', 'malechest'];

/** How well a detection fits as the same part as `last`. 0 = no. */
export function match(last, d) {
  const o = iou(last, d);
  if (o > 0.1) return 1 + o;
  const dx = last.x + last.w / 2 - d.x - d.w / 2;
  const dy = last.y + last.h / 2 - d.y - d.h / 2;
  const reach = 0.75 * Math.max(last.w, last.h, d.w, d.h);
  const dist = Math.hypot(dx, dy);
  return dist < reach ? 1 - dist / reach : 0;
}

/** Is a bar about as big and as tilted as the last one? */
function alike(last, d) {
  const turn = Math.abs(last.tilt - d.tilt) % Math.PI;
  return Math.min(turn, Math.PI - turn) < 0.5 && Math.max(last.long / d.long, d.long / last.long) < 1.5;
}

/** Which shot each frame belongs to. */
export function shotsOf(frames) {
  let n = 0;
  return frames.map((f, k) => {
    if (k && f.tiny && frames[k - 1].tiny && apart(f.tiny, frames[k - 1].tiny) > JUMP) n++;
    return n;
  });
}
export const labelsOf = (part) => part.labels.map(labelId);

/**
 * Follows parts through the clip. `frames` is [{t, dets}] in time order.
 * A clear detection starts a track; weaker ones (half the score) keep it going,
 * forwards and backwards in time. A bare part taken for a clothed one for a
 * while (`also`) stays covered if it is seen bare again.
 * `strict` is for parts to leave showing: only clear looks count, and never across a cut.
 * `sure`: the cuts from cutsIn, which nothing is followed across.
 */
export function buildTracks(frames, settings, strict = false, sure = cutsIn(frames)) {
  const start = strict ? 0.3 : threshold(settings.sensitivity);
  const tracks = [];
  const cuts = shotsOf(frames);
  const shots = frames.map((f) => shotAt(sure, f.t));
  for (const part of PARTS) {
    if (!settings.parts[part.id] || settings.men && !strict && MEN_ONLY.includes(part.id)) continue;
    const ids = new Set(labelsOf(part));
    // A part left showing may be dressed or bare.
    if (strict) for (const p of PARTS) if (p.id === `${part.id}-c`) for (const c of labelsOf(p)) ids.add(c);
    const also = new Set(strict || settings.style === 'glass' ? [] : part.also?.map(labelId)); // Glass leaves clothes alone
    const keep = strict ? 0.2 : Math.max(FLOOR, start * (part.fickle ? 0.35 : 0.5));
    const cands = frames.map((f) => f.dets.filter((d) => (ids.has(d.c) || also.has(d.c)) && d.s >= keep && !(strict && d.faint)));
    const used = new Set();
    let live = [];
    for (let k = 0; k < frames.length; k++) {
      const t = frames[k].t;
      live = live.filter((tr) => {
        const gap = t - tr.seen;
        if (tr.sure !== shots[k]) return false;
        if (strict) return gap <= 0.6 && tr.shot === cuts[k];
        return gap <= LINK || part.fickle && gap <= LINK_FICKLE && tr.shot === cuts[k];
      });
      const pairs = [];
      for (const tr of live) {
        for (const d of cands[k]) {
          const last = tr.points.at(-1);
          const m = d.faint && !alike(last, d) ? 0 : match(last, d);
          if (m > 0) pairs.push({ tr, d, m: also.has(d.c) ? m - 2 : m }); // the real thing first
        }
      }
      pairs.sort((a, b) => b.m - a.m);
      const taken = new Set();
      for (const { tr, d } of pairs) {
        if (taken.has(tr) || used.has(d)) continue;
        taken.add(tr);
        used.add(d);
        tr.points.push({ ...d, t });
        if (!also.has(d.c)) { tr.seen = t; tr.shot = cuts[k]; }
      }
      for (const d of cands[k]) {
        if (used.has(d) || d.s < start || d.faint || also.has(d.c)) continue;
        used.add(d);
        const tr = { part: part.id, points: [{ ...d, t }], seen: t, shot: cuts[k], sure: shots[k] };
        for (let j = k - 1; j >= 0 && !strict && shots[j] === shots[k] && tr.points[0].t - frames[j].t <= HOLD; j--) {
          let best = null;
          let bestM = 0;
          for (const b of cands[j]) {
            const m = used.has(b) || also.has(b.c) || b.faint && !alike(tr.points[0], b) ? 0 : match(tr.points[0], b);
            if (m > bestM) { best = b; bestM = m; }
          }
          if (best) {
            used.add(best);
            tr.points.unshift({ ...best, t: frames[j].t });
          }
        }
        live.push(tr);
        tracks.push(tr);
      }
    }
    // Clothed looks only fill gaps: she may have got dressed.
    if (also.size) for (const tr of tracks) if (tr.part === part.id) while (also.has(tr.points.at(-1).c)) tr.points.pop();
  }
  if (settings.men) { // go by the whole track, so one wrong frame does not matter
    for (let i = tracks.length - 1; i >= 0; i--) {
      if (MEN_ONLY.includes(tracks[i].part)) continue; // asked for by name
      let his = 0;
      let all = 0;
      for (const q of tracks[i].points) { all += q.s; if (q.male) his += q.s; }
      if (his > all * 0.6) tracks.splice(i, 1);
    }
  }
  // Something seen soon after a cut was there from the cut.
  if (!strict) for (const tr of tracks) if (tr.sure > 0) tr.soon = tr.points[0].t - sure[tr.sure - 1].to <= HOLD;
  // Even out size jitter by using the biggest size among neighbours.
  for (const tr of tracks) {
    const p = tr.points;
    const near = (i, key) => Math.max(...[i - 1, i, i + 1]
      .filter((j) => p[j] && Math.abs(p[j].t - p[i].t) <= PRE).map((j) => p[j][key]));
    tr.points = p.map((q, i) => ({
      t: q.t, cx: q.x + q.w / 2, cy: q.y + q.h / 2, w: near(i, 'w'), h: near(i, 'h'),
      ...(q.mask && { mask: q.mask }),
      ...(q.long && { long: near(i, 'long'), tall: near(i, 'tall'), thin: near(i, 'thin') || near(i, 'tall'), tilt: q.tilt }),
    }));
  }
  return tracks;
}

/**
 * Boxes to cover at time t, already enlarged. `strict`: only between real sightings, for parts left showing.
 * `shot`: which shot it is, from shotAt, as covers do not outlast theirs. Null: not known.
 */
export function boxesAt(tracks, t, settings, strict = false, shot = null) {
  const out = [];
  const bars = settings.style === 'black' && !isReverse(settings);
  for (const { part, points: p, sure, soon } of tracks) {
    const grow = (bars && hasBar(settings, part) ? settings.barCover ?? settings.cover : settings.cover) / 100;
    if (shot !== null && sure !== undefined && sure !== shot) continue;
    const last = p.length - 1;
    if (t < p[0].t - (strict ? 1e-3 : soon ? HOLD + PRE : PRE) || t > p[last].t + (strict ? 1e-3 : HOLD)) continue;
    let lo = 0;
    let hi = last;
    while (lo < hi) { // last point at or before t
      const mid = (lo + hi + 1) >> 1;
      if (p[mid].t <= t) lo = mid; else hi = mid - 1;
    }
    const a = p[lo];
    const b = t <= a.t ? a : p[Math.min(lo + 1, last)];
    const k = b.t > a.t ? Math.min(1, (t - a.t) / (b.t - a.t)) : 0;
    const cx = a.cx + (b.cx - a.cx) * k;
    const cy = a.cy + (b.cy - a.cy) * k;
    // The longer since it was really seen, the less sure we are: grow a little.
    const unseen = Math.min(Math.abs(t - a.t), Math.abs(t - b.t));
    const g = grow + (strict ? 0 : Math.min(0.5, unseen * 0.6) * Math.min(1, grow));
    const w = Math.max(a.w, b.w) * g + 0.25 * Math.abs(b.cx - a.cx);
    const h = Math.max(a.h, b.h) * g + 0.25 * Math.abs(b.cy - a.cy);
    const box = { part, x: cx - w / 2, y: cy - h / 2, w, h, guess: b.t - a.t > HOLD + PRE }; // `guess`: long unseen, so it may be elsewhere
    if (grow < 1) box.tight = { spill: Math.max(0, (grow - 0.7) / 0.3) }; // asked for smaller than the part: less and less round it, and nothing from 70% down
    if (a.long) { // a tilted bar
      let turn = (b.tilt - a.tilt) % Math.PI; // a bar looks the same upside down
      if (turn > Math.PI / 2) turn -= Math.PI;
      if (turn < -Math.PI / 2) turn += Math.PI;
      const size = (key) => a[key] + (b[key] - a[key]) * k; // each is already the biggest near it, so it can change smoothly
      const moved = 0.25 * Math.abs(b.cy - a.cy) + size('long') * 0.15 * Math.abs(turn);
      Object.assign(box, {
        long: size('long') * g + 0.25 * Math.abs(b.cx - a.cx),
        tall: size('tall') * g + moved,
        thin: size('thin') * g + moved * 0.6,
        tilt: a.tilt + turn * k,
      });
    }
    out.push(box);
  }
  return out;
}

const FACES = ['FACE_FEMALE', 'FACE_MALE'].map(labelId);
const isFace = (d) => FACES.includes(d.c);
/** What was seen, once it is known what is his, and with eyes kept in place while they are hard to see. */
export function settled(all, cuts = cutsIn(all)) {
  const shots = all.map((f) => shotAt(cuts, f.t));
  return calmEyes(settleMen(all, shots), shots, isFace);
}

/**
 * Everything needed to cover a clip: what to cover, and, when men are to be
 * left alone, where he is (`men`) and the parts of her that win if unsure.
 * In reverse, `show` is what to leave showing, and the parts to cover win over it.
 */
export function makePlan(all, settings) {
  const cuts = cutsIn(all);
  const frames = settled(all, cuts);
  if (isReverse(settings)) {
    const { show, parts } = settings;
    const still = Object.fromEntries(PARTS.map((p) => [p.id, parts[p.id] && !show[p.id.replace(/-c$/, '')]]));
    return { cuts, tracks: buildTracks(frames, { ...settings, parts: still }, false, cuts), show: buildTracks(frames, { ...settings, parts: show }, true, cuts), men: [], hers: [] };
  }
  const only = (test, list = frames) => list.map((f) => ({ ...f, dets: f.dets.filter(test) }));
  let seen = only((d) => !d.cage); // a chastity cage is never covered
  if (settings.men && settings.style !== 'glass') seen = leaveOthers(leaveHim(seen, (t) => shotAt(cuts, t)), (t) => shotAt(cuts, t));
  const plan = { cuts, tracks: buildTracks((settings.style === 'glass' ? leaveClothes : leaveCleavage)(seen, (t) => shotAt(cuts, t), settings.sensitivity > 70), settings, false, cuts), men: [], hers: [] };
  if (settings.style === 'glass') plan.front = buildTracks(only((d) => d.c === FRONT && d.s >= 0.4, seen), { ...settings, men: false, parts: { 'genitals-c': true } }, true, cuts);
  // Only where it is him, not her misread as him.
  const his = only((d) => d.cage || settings.men && d.male);
  if (his.some((f) => f.dets.length)) {
    plan.men = buildTracks(his, { ...settings, men: false, parts: { malegenitals: true } }, false, cuts);
    plan.hers = buildTracks(only((d) => !d.male, seen), { ...settings, men: false, parts: { genitals: true, anus: true } }, false, cuts);
  }
  return plan;
}

const FRONT = labelId('FEMALE_GENITALIA_COVERED');

/** Places to leave clear at time t: { mask, dx, dy } or { box, holes }. `shot`: as for boxesAt. */
export function menAt({ men, hers }, t, shot = null) {
  const out = [];
  for (const { points: p, sure } of men) {
    if (shot !== null && sure !== shot) continue;
    let near = null; // closest look at him, and closest one with an outline
    let shape = null;
    for (const q of p) {
      const d = Math.abs(q.t - t);
      if (d < Math.abs((near?.t ?? Infinity) - t)) near = q;
      if (q.mask && d < Math.abs((shape?.t ?? Infinity) - t)) shape = q;
    }
    if (Math.abs(near.t - t) > 0.25) continue;
    const next = p[p.indexOf(near) + (t >= near.t ? 1 : -1)] || near;
    const k = next.t !== near.t ? Math.min(1, (t - near.t) / (next.t - near.t)) : 0;
    const cx = near.cx + (next.cx - near.cx) * k;
    const cy = near.cy + (next.cy - near.cy) * k;
    if (shape && Math.abs(shape.t - t) <= 0.2) out.push({ mask: shape.mask, dx: cx - shape.cx, dy: cy - shape.cy });
    else {
      out.push({
        box: { x: cx - near.w / 2, y: cy - near.h / 2, w: near.w, h: near.h },
        holes: boxesAt(hers, t, { cover: 100 }, false, shot),
      });
    }
  }
  return out;
}

/** What will be covered at time t, as text, to tell whether two plans agree. */
export function planKey(plan, t, settings) {
  const shot = shotAt(plan.cuts, t);
  const boxes = boxesAt(plan.tracks, t, settings, false, shot);
  if (plan.show) return JSON.stringify([boxes, boxesAt(plan.show, t, settings, true, shot)]);
  if (!boxes.length) return '';
  const men = menAt(plan, t, shot).map((m) => (m.mask ? [m.dx, m.dy, m.mask.x, m.mask.y, m.mask.w, m.mask.h] : m));
  return JSON.stringify([boxes, men]);
}

/** A hand-made mark at time t: null, or { ...mark, m } with m = [a, b, x, y], in picture widths. */
export function markAt(mark, t) {
  if (t < mark.from - 0.02 || t > mark.to + 0.02) return null;
  if (mark.points) { // goes where the detector half saw something
    const p = mark.points;
    const [b] = boxesAt([mark], Math.max(p[0].t, Math.min(t, p.at(-1).t)), { cover: 130 });
    return { ...mark, x: b.x, y: b.y, w: b.w, h: b.h };
  }
  if (!mark.mask) return mark;
  const p = mark.path;
  if (!p) return Math.abs(t - mark.at) < 0.3 ? { ...mark, m: [1, 0, 0, 0] } : null;
  // Out of sight: hold a cover a little longer, but stop uncovering at once.
  const extra = mark.mode === 'cover' ? HOLD : 0.05;
  if (t < p[0].t - extra || t > p.at(-1).t + extra) return null;
  let i = 0;
  while (i < p.length - 2 && p[i + 1].t <= t) i++;
  const a = p[i];
  const b = p[Math.min(i + 1, p.length - 1)];
  const k = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
  return { ...mark, m: a.m.map((v, j) => v + (b.m[j] - v) * k) };
}

/** Joins upright boxes that clearly overlap, so each block gets one message. */
export function joinBoxes(boxes) {
  const out = boxes.map((b) => ({ ...b }));
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i];
      const b = out[j];
      const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (w <= 0 || h <= 0 || w * h < 0.1 * Math.min(a.w * a.h, b.w * b.h)) continue;
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      out[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y, lean: Math.min(a.lean || 0, b.lean || 0) };
      out.splice(j, 1);
      i = -1; // start again: the bigger box may now reach others
      break;
    }
  }
  return out;
}

// A bar is a thin strip, as tall as the part really needs: [share of its box, how many times wider than tall it is at least].
// What counts of breasts and a belly is in the middle. Genitals need all of it. Anything else keeps its box.
const STRIP = { breasts: [0.6, 2.5], belly: [0.5, 2.5], malechest: [0.5, 2.5], genitals: [1, 2], malegenitals: [1, 2], anus: [1, 2], feet: [0.8, 2], armpits: [0.8, 2] };
/** The boxes to draw bars in, joined up where they overlap. */
export function stripsFor(boxes, W, H) {
  const thin = boxes.map((b) => {
    const [tall, lean] = STRIP[b.part?.replace(/-c$/, '')] || [1, 0];
    return { x: b.x, y: b.y + (b.h * (1 - tall)) / 2, w: b.w, h: b.h * tall, lean };
  });
  return joinBoxes(thin).map(({ x, y, w, h, lean }) => {
    const wide = Math.max(w, (h * H * lean) / W);
    let from = x + w / 2 - wide / 2;
    if (from < 0) from = Math.min(0, x); // longer on the other side instead, so the words stay in the picture
    else if (from + wide > 1) from = Math.max(1, x + w) - wide;
    return { x: from, y, w: wide, h };
  });
}

/** A black bar with a message that always reads the right way up. */
function paintBar(ctx, cx, cy, long, tall, tilt, message, wordsOnly = false) {
  ctx.save();
  ctx.translate(cx, cy);
  let a = tilt % Math.PI;
  if (a > Math.PI / 2) a -= Math.PI;
  if (a <= -Math.PI / 2) a += Math.PI;
  ctx.rotate(a);
  ctx.fillStyle = '#000';
  if (!wordsOnly) ctx.fillRect(-long / 2, -tall / 2, long, tall);
  const words = message.trim();
  if (words) {
    if (tall > long * 1.4) { // tall and thin: write up the side
      ctx.rotate(-Math.PI / 2);
      [long, tall] = [tall, long];
    }
    const parts = words.split(/\s+/);
    const half = Math.ceil(parts.length / 2);
    const lines = parts.length > 1 && tall > long * 0.45
      ? [parts.slice(0, half).join(' '), parts.slice(half).join(' ')] : [words];
    ctx.font = '900 100px sans-serif';
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const size = Math.min((tall * 0.68) / lines.length, ((long * 0.88) / widest) * 100);
    ctx.font = `900 ${size}px sans-serif`;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (words.includes('\u2660')) ctx.filter = 'brightness(0) invert(1)'; // the spade is black: white shows on the bar
    lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * size * 1.05 + size * 0.05));
  }
  ctx.restore();
}

/** Size of a block, in pixels. Blur hides the same amount. */
const blockOf = (W, H, settings) => Math.max(4, (Math.min(W, H) * settings.pixel) / 100);

const SOFT = 160; // short side of the small picture blurring is done on
/**
 * Blurs the picture smoothly, inside the shapes draw(mask, w, h, edge) puts on a small mask;
 * edge(share) sets how far a shape fades. Edges only fade outwards: the shapes themselves are
 * fully covered. No shapes: everywhere.
 */
function paintBlur(ctx, source, W, H, settings, { small, soft }, draw = null) {
  const k = Math.min(1, SOFT / Math.min(W, H));
  const w = Math.max(1, Math.round(W * k));
  const h = Math.max(1, Math.round(H * k));
  const block = blockOf(W, H, settings) * k;
  const can = 'filter' in soft;
  const wide = block * 0.65;
  const pad = can ? Math.ceil(wide * 3) : 0; // so that the picture's own edges do not go dark
  const size = (c, x, y) => { c.canvas.width = x; c.canvas.height = y; c.imageSmoothingEnabled = true; };
  if (can) {
    size(small, w + 2 * pad, h + 2 * pad);
    small.imageSmoothingQuality = 'medium';
    small.drawImage(source, 0, 0, W, H, 0, 0, w + 2 * pad, h + 2 * pad);
    small.drawImage(source, 0, 0, W, H, pad, pad, w, h);
  } else { // a browser that cannot blur: rougher, but it hides as much
    size(small, Math.max(1, Math.round(w / block)), Math.max(1, Math.round(h / block)));
    small.imageSmoothingQuality = 'medium';
    small.drawImage(source, 0, 0, W, H, 0, 0, small.canvas.width, small.canvas.height);
  }
  size(soft, w, h);
  if (draw) {
    draw(soft, w, h, (share) => { if (can) soft.filter = `blur(${share}px)`; });
    soft.filter = 'none';
    // Each time over makes it more solid, until the shape's own edge is too.
    for (let n = 0; n < 4; n++) soft.drawImage(soft.canvas, 0, 0);
    soft.globalCompositeOperation = 'source-in';
  }
  if (can) {
    soft.filter = `blur(${wide}px)`;
    soft.drawImage(small.canvas, -pad, -pad);
    soft.filter = 'none';
  } else soft.drawImage(small.canvas, 0, 0, w, h);
  soft.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low'; // already smooth, so this is enough
  ctx.drawImage(soft.canvas, 0, 0, w, h, 0, 0, W, H);
}

const ROUND = 0.3; // how round corners are, as a share of the short side
const OUT = 1 - Math.SQRT1_2; // a shape grown by this much of its rounding still holds its square corners
/** A box or tilted bar as a filled shape with round corners, big enough to hold all of it. */
function roundShape(c, W, H, b) {
  const w = b.long ? b.long * W : b.w * W;
  const h = b.long ? b.tall * W : b.h * H;
  const r = Math.min(w, h) * ROUND;
  const g = b.tight ? 0 : r * OUT;
  c.save();
  c.translate((b.x + b.w / 2) * W, (b.y + b.h / 2) * H);
  if (b.long) c.rotate(b.tilt);
  c.beginPath();
  c.roundRect(-w / 2 - g, -h / 2 - g, w + 2 * g, h + 2 * g, r);
  c.fill();
  c.restore();
}

/** Which blocks of a cols x rows mosaic to paint: all that a box touches, and enough round it to look round. */
export function blocksFor(boxes, cols, rows, W, H) {
  const on = new Uint8Array(cols * rows);
  const cw = W / cols;
  const ch = H / rows;
  for (const b of boxes) {
    const cx = (b.x + b.w / 2) * W;
    const cy = (b.y + b.h / 2) * H;
    const w = b.long ? b.long * W : b.w * W;
    const h = b.long ? b.tall * W : b.h * H;
    const [c, s] = b.long ? [Math.cos(b.tilt), Math.sin(b.tilt)] : [1, 0];
    if (b.tight) { // without spill, only blocks with their middle in it, and always at least one
      const block = [cw * Math.abs(c) + ch * Math.abs(s), cw * Math.abs(s) + ch * Math.abs(c)];
      const half = [w, h].map((v, k) => Math.max(v + block[k] * b.tight.spill, block[k]) / 2 + 1e-6);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const x = (i + 0.5) * cw - cx;
          const y = (j + 0.5) * ch - cy;
          if (Math.abs(x * c + y * s) <= half[0] && Math.abs(y * c - x * s) <= half[1]) on[j * cols + i] = 1;
        }
      }
      continue;
    }
    const r = Math.min(w, h) * (b.long ? 0.05 : ROUND); // a bar over eyes stays a bar
    const inner = [w / 2 + r * OUT - r, h / 2 + r * OUT - r];
    // How far a block reaches from its middle, seen the way the box is turned.
    const reach = [(Math.abs(c) * cw + Math.abs(s) * ch) / 2, (Math.abs(s) * cw + Math.abs(c) * ch) / 2];
    const X = (Math.abs(c) * w + Math.abs(s) * h) / 2 + r;
    const Y = (Math.abs(s) * w + Math.abs(c) * h) / 2 + r;
    for (let j = Math.max(0, Math.floor((cy - Y) / ch)); j < Math.min(rows, Math.ceil((cy + Y) / ch)); j++) {
      for (let i = Math.max(0, Math.floor((cx - X) / cw)); i < Math.min(cols, Math.ceil((cx + X) / cw)); i++) {
        const x = (i + 0.5) * cw - cx;
        const y = (j + 0.5) * ch - cy;
        const u = Math.max(0, Math.abs(x * c + y * s) - inner[0] - reach[0]);
        const v = Math.max(0, Math.abs(y * c - x * s) - inner[1] - reach[1]);
        if (u * u + v * v < r * r) on[j * cols + i] = 1;
      }
    }
  }
  return on;
}

/** Paints the mosaic over these boxes. Blocks never move, so it stays still between frames. */
function paintBlocks(ctx, W, H, boxes, block, small) {
  const cols = Math.max(1, Math.round(W / block));
  const rows = Math.max(1, Math.round(H / block));
  small.canvas.width = cols;
  small.canvas.height = rows;
  small.imageSmoothingEnabled = true;
  small.imageSmoothingQuality = 'medium';
  small.drawImage(ctx.canvas, 0, 0, W, H, 0, 0, cols, rows);
  const on = blocksFor(boxes, cols, rows, W, H);
  const X = (i) => Math.round((i * W) / cols); // whole pixels: crisp blocks, and no gaps
  const Y = (j) => Math.round((j * H) / rows);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (on[j * cols + i]) ctx.drawImage(small.canvas, i, j, 1, 1, X(i), Y(j), X(i + 1) - X(i), Y(j + 1) - Y(j));
    }
  }
  ctx.restore();
}

/** Paints covers for one frame. `ctx` already holds the full picture. */
export function paintCovers(ctx, W, H, all, settings, brushes) {
  if (!all.length) return;
  if (settings.style === 'black') {
    const rest = all.filter((b) => !hasBar(settings, b.part));
    if (rest.length) { // first, so the bars and their words are on top
      paintCovers(ctx, W, H, rest, { ...settings, style: 'pixelate' }, brushes);
      all = all.filter((b) => hasBar(settings, b.part));
    }
  }
  const tilted = all.filter((b) => b.long);
  const boxes = all.filter((b) => !b.long);
  if (settings.style === 'black') {
    for (const b of stripsFor(boxes, W, H)) {
      paintBar(ctx, (b.x + b.w / 2) * W, (b.y + b.h / 2) * H, b.w * W, b.h * H, 0, settings.message);
    }
    for (const b of tilted) {
      paintBar(ctx, (b.x + b.w / 2) * W, (b.y + b.h / 2) * H, b.long * W, (b.thin || b.tall) * W, b.tilt, settings.message);
    }
    return;
  }
  if (settings.style === 'blur') {
    paintBlur(ctx, ctx.canvas, W, H, settings, brushes, (mask, w, h, edge) => {
      mask.fillStyle = '#000';
      for (const b of all) {
        edge(Math.max(0.5, Math.min(3, Math.min(b.long ? b.tall * w : b.w * w, b.long ? b.long * w : b.h * h) * 0.12)));
        roundShape(mask, w, h, b);
      }
    });
    return;
  }
  const block = blockOf(W, H, settings);
  // Full-size blocks would swallow a face, so eyes get halves or quarters, at least two rows of them.
  for (const b of tilted) paintBlocks(ctx, W, H, [b], b.tall * W >= block * 2 ? block : b.tall * W >= block ? block / 2 : Math.max(4, block / 4), brushes.small);
  if (boxes.length) paintBlocks(ctx, W, H, boxes, block, brushes.small);
}

const pictures = new WeakMap(); // mask -> canvas
function maskPicture(mask) {
  let c = pictures.get(mask);
  if (!c) {
    c = new OffscreenCanvas(mask.mw, mask.mh);
    const x = c.getContext('2d');
    const px = x.createImageData(mask.mw, mask.mh);
    for (let i = 0; i < mask.a.length; i++) px.data[i * 4 + 3] = mask.a[i];
    x.putImageData(px, 0, 0);
    pictures.set(mask, c);
  }
  return c;
}
/** Draws the shape of a mark, solid, on an empty layer. */
export function drawShape(layer, W, H, mark, tall = 1) {
  if (mark.mask) {
    const [a, b, x, y] = mark.m || [1, 0, 0, 0];
    // `tall`: the picture's real height over its width, when W x H is squashed.
    layer.setTransform(a, b / tall, -b * tall, a, x * W, (y * W) / tall);
    const { mask: k } = mark;
    layer.drawImage(maskPicture(k), k.x * W, k.y * H, k.w * W, k.h * H);
    layer.setTransform(1, 0, 0, 1, 0, 0);
  } else {
    layer.fillStyle = '#000';
    layer.fillRect(mark.x * W, mark.y * H, mark.w * W, mark.h * H);
  }
}

/** What a `below` mark leaves alone, for a trans woman or a man the rules take for someone else. */
export const BELOW = ['genitals', 'bum', 'anus', 'genitals-c', 'bum-c', 'anus-c'];
const HEAD_PARTS = ['eyes', 'face'];
const rooms = new WeakMap(); // room -> canvas

/** What the glass shows: the room behind her, or a soft guess at it. */
function roomPicture(ctx, W, H, plan, t, small, side) {
  if (plan.room) {
    let c = rooms.get(plan.room);
    if (!c) {
      const { w, h, rgb } = plan.room;
      c = new OffscreenCanvas(w, h);
      c.getContext('2d').putImageData(rgbPicture(rgb, w, h), 0, 0);
      rooms.set(plan.room, c);
    }
    return c;
  }
  const back = backdropAt(plan.bodies, t, side);
  if (back) {
    small.canvas.width = back.w;
    small.canvas.height = back.h;
    small.putImageData(rgbPicture(back.rgb, back.w, back.h), 0, 0);
    return small.canvas;
  }
  let near = plan.bodies[0];
  for (const b of plan.bodies) if (Math.abs(b.t - t) < Math.abs(near.t - t)) near = b;
  const k = 96 / Math.max(W, H);
  const w = Math.max(8, Math.round(W * k));
  const h = Math.max(8, Math.round(H * k));
  small.canvas.width = w;
  small.canvas.height = h;
  small.imageSmoothingQuality = 'medium';
  small.drawImage(ctx.canvas, 0, 0, W, H, 0, 0, w, h);
  const px = small.getImageData(0, 0, w, h).data;
  small.putImageData(rgbPicture(roomFrom(px, w, h, openRoom(near, w, h, 7)), w, h), 0, 0);
  return small.canvas;
}
function rgbPicture(rgb, w, h) {
  const out = new ImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    for (let k = 0; k < 3; k++) out.data[i * 4 + k] = rgb[i * 3 + k];
    out.data[i * 4 + 3] = 255;
  }
  return out;
}

// Clothes over these stay, going by their colour (see glass.js). The rest is hidden whatever it looks like.
const DRESSY = { breasts: 180, bum: 150, face: 180, eyes: 180 };
const overlap = (a, b) => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h, hide: DRESSY.breasts } : null;
};
/** Turns her skin to glass. Hand-made marks are worked in, newest last. */
function paintGlass(ctx, W, H, plan, live, t, settings, brushes, shot) {
  const { small, before, layer } = brushes;
  if (brushes.glass === undefined) brushes.glass = createGlass();
  if (!brushes.glass) throw Object.assign(new Error('No WebGL2'), { noGlass: true });
  const boxes = boxesAt(plan.tracks, t, settings, false, shot);
  const side = sideOfCut(plan.bodies, t, () => {
    small.canvas.width = 64;
    small.canvas.height = 64;
    small.imageSmoothingQuality = 'medium';
    small.drawImage(before.canvas, 0, 0, W, H, 0, 0, 64, 64);
    return tinyOf(small.getImageData(0, 0, 64, 64).data, 64);
  });
  for (const b of boxes) b.hide = b.part === 'bum' && b.guess ? DRESSY.breasts : DRESSY[b.part];
  // Bottoms clearly seen from the front stay clothes, even if a bum is thought to be there too.
  const fronts = boxes.some((b) => b.part === 'bum') ? boxesAt(plan.front || [], t, settings, true, shot) : [];
  for (const b of fronts) boxes.push(...boxes.filter((o) => o.part === 'bum').map((o) => overlap(o, b)).filter(Boolean));
  const where = glassAt(plan.bodies, t, { head: false, men: settings.men, boxes, side });
  const room = roomPicture(before, W, H, plan, t, small, side); // drawn on `small`, so after the look at it above
  for (const m of live) {
    layer.canvas.width = GLASS; // also clears it
    layer.canvas.height = GLASS;
    drawShape(layer, GLASS, GLASS, m, H / W);
    const px = layer.getImageData(0, 0, GLASS, GLASS).data;
    for (let i = 0; i < GLASS * GLASS; i++) {
      if (px[i * 4 + 3] < 100) continue;
      const j = ((GLASS - 1 - Math.floor(i / GLASS)) * GLASS + (i % GLASS)) * 4;
      where[j + 1] = m.mode === 'uncover' ? 0 : 255;
      if (m.mode === 'uncover') { where[j] = 0; where[j + 2] = 255; }
    }
  }
  let any = false;
  for (let i = 0; i < where.length && !any; i += 4) any = where[i] > 130 || where[i + 1] > 0;
  if (any) ctx.drawImage(brushes.glass.draw(before.canvas, W, H, room, !!plan.room, where, GLASS), 0, 0);
  return any;
}

/** The picture with her body filled in, its outline fitted to her real edges. Null if this device cannot. */
function solidEdges(picture, W, H, body, colour, brushes) {
  if (brushes.glass === undefined) { try { brushes.glass = createGlass(); } catch { brushes.glass = null; } }
  if (!brushes.glass) return null;
  const { w, h, a } = body;
  const where = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) where[((h - 1 - y) * w + x) * 4] = a[y * w + x] * 255; // bottom row first
  return brushes.glass.fill(picture, W, H, where, w, h, [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255));
}

/** A part left showing, with soft corners. */
function drawWindow(layer, W, H, b) {
  const w = b.long ? b.long * W : b.w * W;
  const h = b.long ? b.tall * W : b.h * H;
  layer.save();
  layer.translate((b.x + b.w / 2) * W, (b.y + b.h / 2) * H);
  if (b.long) layer.rotate(b.tilt);
  layer.fillStyle = '#000';
  layer.beginPath();
  layer.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.25);
  layer.fill();
  layer.restore();
}

/** The spare canvases painting needs. */
export function makeBrushes(options = {}) {
  const make = (o) => new OffscreenCanvas(1, 1).getContext('2d', { ...options, ...o });
  return { small: make({ alpha: false }), before: make({ alpha: false }), layer: make({}), shape: make({}), soft: make({}) };
}

/** The frame on `ctx`, made as small as the detector's own copies, to tell which side of a cut it is. */
function tinyFrame(ctx, W, H, small) {
  const N = 160;
  const w = (W / Math.max(W, H)) * N;
  const h = (H / Math.max(W, H)) * N;
  small.canvas.width = N;
  small.canvas.height = N;
  small.fillStyle = '#000';
  small.fillRect(0, 0, N, N);
  small.imageSmoothingQuality = 'medium';
  small.drawImage(ctx.canvas, 0, 0, W, H, 0, 0, w, h);
  return tinyOf(small.getImageData(0, 0, N, N).data, N).map((v) => (v * N * N) / (w * h));
}

/** Which scene the picture on `ctx` is in: { scene, from, to }. The times reach a little past it; `scene` is exact. */
export function sceneAt(ctx, W, H, plan, t, small) {
  const cuts = plan.cuts || [];
  const scene = shotAt(cuts, t, () => tinyFrame(ctx, W, H, small));
  return { scene, from: cuts[scene - 1]?.from ?? 0, to: cuts[scene]?.to ?? Infinity };
}

/**
 * Paints one frame: automatic covers, then him left clear, then hand-made
 * marks in the order they were made, so the newest one wins.
 * Returns true if anything is covered.
 */
export function paintFrame(ctx, W, H, plan, marks, t, settings, brushes) {
  const { small, before, layer, shape: outline } = brushes;
  const whole = isWhole(settings.style) && !!plan.bodies;
  const shot = shotAt(plan.cuts, t, () => tinyFrame(ctx, W, H, small));
  // `scene`: a mark for one scene only.
  const now = marks.map((m) => (m.scene === undefined || m.scene === shot ? markAt(m, t) : null)).filter(Boolean);
  const live = now.filter((m) => !m.below);
  const tracks = live.length < now.length ? plan.tracks.filter((tr) => !BELOW.includes(tr.part)) : plan.tracks;
  let boxes = whole ? [] : boxesAt(tracks, t, settings, false, shot);
  const men = boxes.length ? menAt(plan, t, shot) : [];
  const reset = (c) => {
    if (c.canvas.width !== W || c.canvas.height !== H) { c.canvas.width = W; c.canvas.height = H; }
    c.globalCompositeOperation = 'source-over';
  };
  if (whole || plan.show || men.length || live.some((m) => m.mode === 'uncover')) {
    reset(before);
    before.drawImage(ctx.canvas, 0, 0, W, H, 0, 0, W, H);
  }
  /** Shows `source` on the picture, but only where shape() draws. */
  const through = (shape, source) => {
    reset(layer);
    layer.clearRect(0, 0, W, H);
    shape();
    layer.globalCompositeOperation = 'source-in';
    source();
    ctx.drawImage(layer.canvas, 0, 0);
  };
  const original = () => layer.drawImage(before.canvas, 0, 0);

  const fill = () => { layer.fillStyle = settings.colour; layer.fillRect(0, 0, W, H); };
  let hidden = false;
  if (whole && settings.style === 'glass') return paintGlass(ctx, W, H, plan, live, t, settings, brushes, shot);
  if (whole) {
    const body = bodyAt(plan.bodies, t, { head: settings.head, men: settings.men });
    // Ticked parts the outline missed are still hidden.
    const seen = (b) => {
      if (!body) return false;
      const x = Math.floor((b.x + b.w / 2) * body.w);
      const y = Math.floor((b.y + b.h / 2) * body.h);
      return body.a[y * body.w + x] > 0.5;
    };
    const loose = plan.tracks.filter((tr) => !HEAD_PARTS.includes(tr.part));
    const missed = boxesAt(loose, t, settings, false, shot).filter((b) => !seen(b));
    if (body || missed.length) {
      hidden = true;
      const crisp = body && solidEdges(before.canvas, W, H, body, settings.colour, brushes);
      if (crisp) ctx.drawImage(crisp, 0, 0);
      if (!crisp || missed.length) through(() => {
        if (body && !crisp) {
          outline.canvas.width = body.w;
          outline.canvas.height = body.h;
          const px = outline.createImageData(body.w, body.h);
          for (let i = 0; i < body.a.length; i++) px.data[i * 4 + 3] = body.a[i] * 255;
          outline.putImageData(px, 0, 0);
          layer.imageSmoothingEnabled = true;
          layer.imageSmoothingQuality = 'high';
          layer.drawImage(outline.canvas, 0, 0, W, H);
        }
        layer.fillStyle = '#000';
        for (const b of missed) roundShape(layer, W, H, b);
      }, fill);
    }
    if (settings.head) { // a face or eyes ticked as well: cover them on the head that is left
      const face = boxesAt(plan.tracks.filter((tr) => HEAD_PARTS.includes(tr.part)), t, settings, false, shot);
      ctx.fillStyle = settings.colour;
      for (const b of face) roundShape(ctx, W, H, b);
      if (face.length) hidden = true;
    }
  }
  if (plan.show) {
    paintCovers(ctx, W, H, [{ x: 0, y: 0, w: 1, h: 1 }], { ...settings, message: '' }, brushes);
    // Words go low down, out of the way of a face.
    if (settings.style === 'black') paintBar(ctx, W / 2, H * 0.86, W * 0.8, H * 0.12, 0, settings.message, true);
    const open = boxesAt(plan.show, t, settings, true, shot);
    if (open.length) through(() => { for (const b of open) drawWindow(layer, W, H, b); }, original);
    boxes = boxes.filter((b) => open.some((o) => overlap(o, b))); // the rest is covered as it is
    hidden = true;
  }
  paintCovers(ctx, W, H, boxes, plan.show ? { ...settings, message: '' } : settings, brushes); // in reverse the words are there already
  for (const m of men) {
    through(() => {
      if (m.mask) drawShape(layer, W, H, { mask: m.mask, m: [1, 0, m.dx, (m.dy * H) / W] });
      else {
        drawShape(layer, W, H, m.box);
        for (const h of m.holes) layer.clearRect(h.x * W, h.y * H, h.w * W, h.h * H);
      }
    }, original);
  }
  for (const m of live) {
    if (m.mode === 'uncover') through(() => drawShape(layer, W, H, m), original);
    else if (whole) through(() => drawShape(layer, W, H, m), fill);
    else if (!m.mask) paintCovers(ctx, W, H, [m], settings, brushes);
    else if (settings.style === 'blur') paintBlur(ctx, ctx.canvas, W, H, blurFor(m, W, H, settings), brushes, (mask, w, h, edge) => { edge(1.5); drawShape(mask, w, h, m, H / W / (h / w)); });
    else through(() => drawShape(layer, W, H, m), () => coverAll(layer, ctx, W, H, m, settings, small));
  }
  return hidden || boxes.length > 0 || live.some((m) => m.mode !== 'uncover');
}

/** Settings for a hand-drawn shape: small ones get finer blocks, so there is more than one in it. */
const blurFor = (mark, W, H, settings) => ({ ...settings, pixel: Math.min(settings.pixel, (Math.min(mark.mask.w * W, mark.mask.h * H) / 2.5 / Math.min(W, H)) * 100) });

/** Fills the whole layer with black and the message, or with blocks taken from the picture. */
function coverAll(layer, ctx, W, H, mark, settings, small) {
  if (settings.style === 'black') {
    layer.fillStyle = '#000';
    layer.fillRect(0, 0, W, H);
    const { mask: k, m } = mark;
    const words = settings.message.trim();
    if (!words) return;
    layer.globalCompositeOperation = 'source-atop'; // words stay inside the shape
    const [a, b, tx, ty] = m;
    const [px, py] = [k.cx * W, k.cy * H];
    paintBar(layer, a * px - b * py + tx * W, b * px + a * py + ty * W, k.w * W * 0.8, k.h * H * 0.6, 0, words, true);
    return;
  }
  const block = blockOf(W, H, blurFor(mark, W, H, settings));
  const cols = Math.max(1, Math.round(W / block));
  const rows = Math.max(1, Math.round(H / block));
  small.canvas.width = cols;
  small.canvas.height = rows;
  small.imageSmoothingEnabled = true;
  small.imageSmoothingQuality = 'medium';
  small.drawImage(ctx.canvas, 0, 0, W, H, 0, 0, cols, rows);
  layer.imageSmoothingEnabled = false;
  layer.drawImage(small.canvas, 0, 0, cols, rows, 0, 0, W, H);
  layer.imageSmoothingEnabled = true;
}
