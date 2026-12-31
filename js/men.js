// Works out what is his from how a place looks over a second or two, not one frame.
import { LABELS, iou } from './covers.js';

const NEAR = 1.5; // seconds either way that count
const CAGE = 0.6;
const id = (l) => LABELS.indexOf(l);

/** Follows places where genitals are seen, whatever they are taken for. */
function places(frames, shots, kinds) {
  const all = [];
  let live = [];
  frames.forEach((f, k) => {
    live = live.filter((p) => f.t - p.at <= 1 && p.shot === shots[k]);
    const here = [];
    for (const d of f.dets) {
      if (!kinds.has(d.c)) continue;
      let best = null;
      let most = 0.2;
      for (const p of live) { const o = iou(p.last, d); if (o > most) { best = p; most = o; } }
      for (const p of here) if (iou(p.fresh, d) > 0.45) best ??= p;
      if (!best) {
        best = { shot: shots[k], last: d, fresh: d, at: f.t, seen: [] };
        all.push(best);
        here.push(best);
      }
      best.seen.push({ k, t: f.t, d });
      if (best.at !== f.t || !best.next || d.s > best.next.s) best.next = d;
      best.at = f.t;
    }
    for (const p of here) if (!live.includes(p)) live.push(p);
    for (const p of live) if (p.next) { p.last = p.next; p.next = null; }
  });
  return all;
}

/**
 * Gives the frames back with what is his marked. A chastity cage becomes
 * `cage: true` and counts as his whatever it was taken for. A place mostly
 * seen as his is his in the odd frames it is taken for hers, unless hers is
 * seen beside it. If it is at all close, it stays hers and is covered.
 * `shots`: which shot each frame is in.
 */
export function settleMen(frames, shots) {
  const HIS = id('MALE_GENITALIA_EXPOSED');
  const HERS = id('FEMALE_GENITALIA_EXPOSED');
  const ANUS = id('ANUS_EXPOSED');
  const BUM = id('BUTTOCKS_EXPOSED');
  const change = new Map(); // detection -> what it really is
  const cages = frames.map(() => []);
  for (const { seen } of places(frames, shots, new Set([HIS, HERS, id('FEMALE_GENITALIA_COVERED'), ANUS]))) {
    let from = 0;
    let to = 0;
    for (const { k, t, d } of seen) {
      while (seen[from].t < t - NEAR) from++;
      while (to < seen.length && seen[to].t <= t + NEAR) to++;
      let looks = 0;
      let sum = 0;
      let his = 0;
      let hers = 0;
      let top = 0;
      let beside = false;
      for (let i = from; i < to; i++) {
        const o = seen[i].d;
        if (o.cage !== undefined) { looks++; sum += o.cage; }
        if (o.c === HIS) { his += o.s; top = Math.max(top, o.s); }
        if (o.c !== HERS) continue;
        hers += o.s;
        beside ||= frames[seen[i].k].dets.some((q) => q.c === HIS && q.s >= 0.1 && iou(q, o) > 0 && iou(q, o) <= 0.45);
      }
      if (looks > 1 && sum / looks >= CAGE || looks === 1 && sum >= 0.85) {
        change.set(d, { ...d, c: HIS, s: Math.max(d.s, 0.4), male: true, sure: true, cage: true });
        cages[k].push(d);
      } else if (d.c === HERS && !d.male && !beside && top >= 0.35 && his > hers * 1.5) change.set(d, { ...d, male: true });
    }
  }
  // Whoever is locked up, the bum right behind the cage is theirs.
  frames.forEach((f, k) => {
    for (const d of f.dets) {
      if (d.c !== BUM && d.c !== ANUS || change.has(d)) continue;
      for (let j = k; j >= 0 && f.t - frames[j].t <= 0.5 && shots[j] === shots[k]; j--) {
        const on = cages[j].some((c) => {
          const x = (c.x + c.w / 2 - d.x) / d.w;
          const y = (c.y + c.h / 2 - d.y) / d.h;
          return d.c === BUM ? x > 0.2 && x < 0.8 && y > 0.4 && y < 1.3 : x > -1 && x < 2 && y > 0 && y < 5;
        });
        if (on) { change.set(d, { ...d, male: true }); break; }
      }
    }
  });
  return change.size ? frames.map((f) => ({ ...f, dets: f.dets.map((d) => change.get(d) || d) })) : frames;
}
