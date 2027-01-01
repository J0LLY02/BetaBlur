// Moments worth a second look: where something was half seen but not covered,
// or a cover ended while the same shot went on. Pure logic, so it can be unit tested.
import { leaveOthers } from './tone.js';
import { BELOW, LABELS, PARTS, boxesAt, iou, isReverse, isWhole, labelsOf, markAt, match, settled, shotsOf } from './covers.js';
import { bodyAt } from './body.js';
import { shotAt } from './shots.js';

const LOW = 0.06; // half seen
const MOST = 12; // more than this is a chore
const GAP = 1.5; // looks this close together are one moment
const id = (l) => LABELS.indexOf(l);
const DRESSED = { // bare -> the same part dressed
  [id('FEMALE_GENITALIA_EXPOSED')]: id('FEMALE_GENITALIA_COVERED'),
  [id('FEMALE_BREAST_EXPOSED')]: id('FEMALE_BREAST_COVERED'),
  [id('BUTTOCKS_EXPOSED')]: id('BUTTOCKS_COVERED'),
  [id('ANUS_EXPOSED')]: id('ANUS_COVERED'),
  [id('BELLY_EXPOSED')]: id('BELLY_COVERED'),
  [id('FEET_EXPOSED')]: id('FEET_COVERED'),
  [id('ARMPITS_EXPOSED')]: id('ARMPITS_COVERED'),
};

/** Is most of `d` under one of these boxes? */
const under = (boxes, d) => boxes.some((b) => {
  const w = Math.min(b.x + b.w, d.x + d.w) - Math.max(b.x, d.x);
  const h = Math.min(b.y + b.h, d.y + d.h) - Math.max(b.y, d.y);
  return w > 0 && h > 0 && w * h > 0.5 * d.w * d.h;
});
const point = (d, t) => ({ t, cx: d.x + d.w / 2, cy: d.y + d.h / 2, w: d.w, h: d.h });

/**
 * [{ part, kind: 'seen' | 'lost', from, to, at, score, points }] in time order. `points` can be used as a
 * hand-made cover. `manual`: covers already added by hand.
 */
export function findDoubts(all, plan, settings, manual = []) {
  if (isReverse(settings) || all.length < 2) return [];
  let frames = settled(all, plan.cuts);
  if (settings.men && settings.style !== 'glass') frames = leaveOthers(frames, (t) => shotAt(plan.cuts, t)); // the same as the covers
  const shots = shotsOf(frames);
  const ends = new Map(); // shot -> [first time, last time]
  frames.forEach((f, k) => { const e = ends.get(shots[k]); if (e) e[1] = f.t; else ends.set(shots[k], [f.t, f.t]); });
  const hidden = frames.map((f) => [...boxesAt(plan.tracks, f.t, settings, false, shotAt(plan.cuts, f.t)), ...manual.map((m) => markAt(m, f.t)).filter((m) => m && !m.mask && !m.below)]);
  const left = frames.map((f) => manual.some((m) => m.below && markAt(m, f.t) && (m.scene === undefined || m.scene === shotAt(plan.cuts, f.t))));
  // The outline styles hide more than single parts.
  const inBody = (q) => {
    if (!isWhole(settings.style) || !plan.bodies) return false;
    const b = bodyAt(plan.bodies, q.t, { head: settings.head && settings.style !== 'glass', men: settings.men });
    return !!b && b.a[Math.min(b.h - 1, Math.floor(q.cy * b.h)) * b.w + Math.min(b.w - 1, Math.floor(q.cx * b.w))] > 0.5;
  };
  const found = [];
  for (const part of PARTS) {
    if (!settings.parts[part.id] || settings.men && part.id.startsWith('male')) continue;
    const ids = labelsOf(part);
    let live = [];
    frames.forEach((f, k) => {
      if (left[k] && BELOW.includes(part.id)) return;
      live = live.filter((m) => f.t - m.points.at(-1).t <= GAP && m.shot === shots[k]);
      for (const d of f.dets) {
        if (!ids.includes(d.c) || d.s < LOW || under(hidden[k], d)) continue;
        if (f.dets.some((o) => o.c === DRESSED[d.c] && o.s >= 0.3 && o.s >= d.s * 1.5 && iou(o, d) > 0.35)) continue; // clearly dressed
        if (d.cage) continue;
        if (settings.men && (d.male && d.sure || f.dets.some((o) => o.sure && iou(o, d) > 0.45))) continue; // clearly him
        const m = live.find((l) => l.points.at(-1).t < f.t && match(l.last, d));
        if (m) {
          m.points.push(point(d, f.t));
          m.last = d;
          if (d.s > m.score) { m.score = d.s; m.at = f.t; }
        } else if (!live.some((l) => l.points.at(-1).t === f.t && iou(l.last, d) > 0.3)) {
          const fresh = { part: part.id, kind: 'seen', shot: shots[k], score: d.s, at: f.t, last: d, points: [point(d, f.t)] };
          live.push(fresh);
          found.push(fresh);
        }
      }
    });
  }
  let doubts = found.filter((m) => m.score >= 0.1 || m.points.length > 3);
  // A cover that ended while the shot went on.
  for (const { part, points } of plan.tracks) {
    if (BELOW.includes(part) && left.some(Boolean)) continue;
    const p = points.at(-1);
    let k = frames.length - 1;
    while (k > 0 && frames[k].t > p.t + 1e-6) k--;
    const end = Math.min(ends.get(shots[k])[1], p.t + 4);
    if (points.length < 3 || end - p.t < 1) continue;
    if (p.cx < 0.08 || p.cx > 0.92 || p.cy < 0.06 || p.cy > 0.94) continue; // moved out of the picture
    const box = { x: p.cx - p.w / 2, y: p.cy - p.h / 2, w: p.w, h: p.h };
    let last = k; // until it is covered again, by any cover
    let from = null;
    for (let j = k + 1; j < frames.length && frames[j].t <= end; j++) {
      if (under(hidden[j], box)) { if (from !== null) break; continue; }
      from ??= frames[j].t;
      last = j;
    }
    if (from === null || frames[last].t - from < 0.4) continue;
    if (doubts.some((d) => d.part === part && d.points[0].t < frames[last].t && d.points.at(-1).t > from)) continue;
    const at = { cx: p.cx, cy: p.cy, w: p.w, h: p.h };
    doubts.push({ part, kind: 'lost', shot: shots[k], score: 0.08, at: from, points: [{ ...at, t: from }, { ...at, t: frames[last].t }] });
  }
  doubts = doubts.filter((m) => !inBody(m.points.reduce((a, b) => (Math.abs(b.t - m.at) < Math.abs(a.t - m.at) ? b : a))));
  return doubts.sort((a, b) => b.score - a.score).slice(0, MOST).sort((a, b) => a.points[0].t - b.points[0].t)
    .map(({ part, kind, shot, score, at, points }) => {
      const [first, end] = ends.get(shot);
      return { part, kind, score, at, points, from: Math.max(first, points[0].t - 0.3), to: Math.min(end + 0.1, points.at(-1).t + 0.5) };
    });
}
/** Is this the same moment as one that was looked at before? */
export const sameDoubt = (a, b) => a.part === b.part && a.from < b.to && b.from < a.to;
