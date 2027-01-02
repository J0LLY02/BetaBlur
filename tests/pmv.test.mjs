// Made-up songs, where the right answer is known.
import test from 'node:test';
import assert from 'node:assert/strict';
import { barsOf, beatsOf, createEar } from '../js/beat.js';
import { joinPiece, pieceAt, planCuts, planMix, planWords, shotsIn, splitPiece, swapClip } from '../js/cutlist.js';

const RATE = 22050;
let seed = 1;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** Drums at `bpm` from `first` seconds, a harder one on every fourth, hats in between, over hiss. `loud(t)`: how loud. */
function song(bpm, seconds, { first = 0.2, loud = () => 1, hats = true, hiss = 0.01, drift = 0 } = {}) {
  const a = new Float32Array(seconds * RATE);
  for (let i = 0; i < a.length; i++) a[i] = (random() - 0.5) * hiss;
  const beats = [];
  let t = first;
  for (let k = 0; t < seconds - 0.2; k++) {
    beats.push(t);
    const at = Math.round(t * RATE);
    for (let i = 0; i < RATE * 0.12 && at + i < a.length; i++) a[at + i] += Math.sin((2 * Math.PI * 60 * i) / RATE) * Math.exp(-i / (RATE * 0.04)) * (k % 4 ? 0.5 : 0.9) * loud(t);
    const gap = 60 / (bpm + drift * (t / seconds));
    if (hats) { const h = Math.round((t + gap / 2) * RATE); for (let i = 0; i < RATE * 0.02 && h + i < a.length; i++) a[h + i] += (random() - 0.5) * 0.25 * loud(t); }
    t += gap;
  }
  const ear = createEar();
  for (let i = 0; i < a.length; i += 5000) { const s = a.subarray(i, i + 5000); ear.add(s, s, s.length, RATE); }
  return { beats, bands: ear.bands, step: ear.step, seconds };
}

test('beats are found at every usual speed, on the drum', () => {
  for (const bpm of [84, 100, 120, 128, 140, 150, 174]) {
    const s = song(bpm, 40);
    const { beats } = beatsOf(s.bands, s.step);
    const inside = beats.filter((t) => t > 2 && t < 38);
    const off = inside.map((t) => Math.min(...s.beats.map((b) => Math.abs(b - t))));
    assert.ok(off.filter((d) => d < 0.03).length > inside.length * 0.95, `${bpm}: ${Math.max(...off)}`);
    const gap = (inside.at(-1) - inside[0]) / (inside.length - 1);
    assert.ok(Math.abs(gap - 60 / bpm) < 0.01, `${bpm}: ${60 / gap}`);
  }
});
test('loud hats between the drums do not pull it off the beat', () => {
  for (const bpm of [110, 124, 132, 140, 145]) {
    const s = song(bpm, 40, { first: 0.4, hiss: 0.02 });
    const s2 = { ...s, bands: [s.bands[0], s.bands[1].map((v) => v * 2), s.bands[2].map((v) => v * 6)] };
    const { beats } = beatsOf(s2.bands, s2.step);
    const inside = beats.filter((t) => t > 2 && t < 38);
    assert.ok(inside.filter((t) => Math.min(...s.beats.map((b) => Math.abs(b - t))) < 0.035).length > inside.length * 0.95, String(bpm));
  }
});
test('a song that speeds up is followed', () => {
  const s = song(118, 60, { drift: 8 });
  const { beats } = beatsOf(s.bands, s.step);
  const off = beats.filter((t) => t > 2 && t < 57).map((t) => Math.min(...s.beats.map((b) => Math.abs(b - t))));
  assert.ok(off.filter((d) => d < 0.04).length > off.length * 0.95);
});
test('bars start on the harder drum, and know where it is loud', () => {
  const s = song(125, 64, { loud: (t) => (t > 32 ? 1 : 0.15) });
  const bars = barsOf(s.bands, s.step);
  const firsts = s.beats.filter((_, k) => k % 4 === 0);
  const right = bars.filter((b) => firsts.some((t) => Math.abs(t - b.beats[0]) < 0.04));
  assert.ok(right.length > bars.length * 0.9, `${right.length} of ${bars.length}`);
  const mean = (l) => l.reduce((a, b) => a + b.loud, 0) / l.length;
  assert.ok(mean(bars.filter((b) => b.beats[0] > 34)) > 0.7 && mean(bars.filter((b) => b.beats[0] < 28)) < 0.35);
});
const clips = (...longs) => longs.map((long) => ({ long }));
const whole = (plan, list) => {
  let at = 0;
  for (const p of plan.pieces) {
    assert.ok(Math.abs(p.from - at) < 1e-6, 'no gaps');
    assert.ok(p.at >= -1e-9 && p.at + p.long <= list[p.clip].long + 1e-6, 'inside its clip');
    at = p.from + p.long;
  }
  assert.ok(Math.abs(at - plan.total) < 1e-6, 'up to the end');
};
test('cuts land on the beat, faster where it is loud', () => {
  const s = song(125, 64, { loud: (t) => (t > 32 ? 1 : 0.15) });
  const list = clips(14, 9, 29, 12, 20, 7);
  const plan = planCuts({ bars: barsOf(s.bands, s.step), duration: 64, clips: list, random });
  whole(plan, list);
  assert.equal(plan.start, 0);
  const on = plan.pieces.slice(1).filter((p) => s.beats.some((t) => Math.abs(t - p.from) < 0.04));
  assert.ok(on.length > (plan.pieces.length - 1) * 0.95);
  const many = (a, b) => plan.pieces.filter((p) => p.from >= a && p.from < b).length;
  assert.ok(many(34, 62) > many(4, 30) * 1.5, `${many(4, 30)} then ${many(34, 62)}`);
  assert.ok(plan.pieces.every((p) => p.long > 0.35 && p.long < 2.5));
});
test('a short one takes the part that kicks in', () => {
  const s = song(125, 100, { loud: (t) => (t > 50 && t < 85 ? 1 : 0.15) });
  const list = clips(14, 9, 29);
  const plan = planCuts({ bars: barsOf(s.bands, s.step), duration: 100, clips: list, length: 30, random });
  whole(plan, list);
  assert.ok(plan.start > 44 && plan.start < 58, String(plan.start));
  assert.ok(Math.abs(plan.total - 30) < 1e-6);
});
test('every clip is in before any comes back, never twice running, and other parts of it each time', () => {
  const s = song(128, 60);
  const list = clips(...Array(20).fill(15));
  const { pieces } = planCuts({ bars: barsOf(s.bands, s.step), duration: 60, clips: list, random });
  assert.equal(new Set(pieces.slice(0, 20).map((p) => p.clip)).size, 20);
  pieces.slice(1).forEach((p, i) => assert.notEqual(p.clip, pieces[i].clip));
  for (const a of pieces) for (const b of pieces) if (a !== b && a.clip === b.clip) assert.ok(Math.abs(a.at - b.at) > 0.4);
});
test('one clip, tiny clips and songs with no beat still give something', () => {
  const s = song(120, 20);
  for (const list of [clips(8), clips(1.2, 1.4), clips(0.5), clips(0.7, 40)]) whole(planCuts({ bars: barsOf(s.bands, s.step), duration: 20, clips: list, random }), list);
  const list = clips(10, 12);
  const plan = planCuts({ bars: [], duration: 20, clips: list, random });
  whole(plan, list);
  assert.ok(plan.pieces.length > 6);
  const quiet = createEar();
  quiet.add(new Float32Array(RATE * 10), new Float32Array(RATE * 10), RATE * 10, RATE);
  whole(planCuts({ bars: barsOf(quiet.bands, quiet.step), duration: 10, clips: list, random }), list);
});
test('moving parts are taken before still ones', () => {
  const s = song(128, 12);
  const busy = Array.from({ length: 40 }, (_, i) => (i >= 20 ? 1 : 0));
  const { pieces } = planCuts({ bars: barsOf(s.bands, s.step), duration: 12, clips: [{ long: 20, busy }, { long: 20, busy }], random });
  assert.ok(pieces.filter((p) => p.at >= 9.5).length > pieces.length * 0.7);
});

const loudSong = song(125, 64, { loud: (t) => (t > 32 ? 1 : 0.15) });
const loudBars = barsOf(loudSong.bands, loudSong.step);
test('slow cuts less, fast cuts more, and never faster than three a second', () => {
  const list = clips(14, 9, 29, 12, 20, 7);
  const many = (speed, bars = loudBars, duration = 64) => { const plan = planCuts({ bars, duration, clips: list, speed, random }); whole(plan, list); assert.ok(plan.pieces.every((p) => p.long > 0.35)); return plan.pieces.length; };
  const [slow, usual, fast] = ['slow', 'song', 'fast'].map((s) => many(s));
  assert.ok(slow < usual * 0.7 && fast > usual * 1.25, `${slow} ${usual} ${fast}`);
  const quick = song(176, 40);
  for (const s of ['slow', 'song', 'fast']) many(s, barsOf(quick.bands, quick.step), 40);
});
test('hits only come where it is loud, and can be picked', () => {
  const list = clips(14, 9, 29);
  const hits = (hit) => planCuts({ bars: loudBars, duration: 64, clips: list, hit, random }).pieces.filter((p) => p.hit);
  for (const hit of ['zoom', 'flash', 'shake']) assert.ok(hits(hit).length > 10 && hits(hit).every((p) => p.hit === hit && p.from > 30));
  assert.equal(hits('').length, 0);
  assert.deepEqual([...new Set(hits('mix').map((p) => p.hit))].sort(), ['flash', 'shake', 'zoom']);
});
test('it starts where it is told to', () => {
  const list = clips(14, 9, 29);
  const plan = planCuts({ bars: loudBars, duration: 64, clips: list, length: 30, begin: 12, random });
  whole(plan, list);
  assert.equal(plan.start, 12);
  const late = planCuts({ bars: loudBars, duration: 64, clips: list, length: 30, begin: 50, random });
  whole(late, list);
  assert.ok(Math.abs(late.total - 14) < 1e-6);
});
test('words come on the beat, in order, and not two at once', () => {
  const at = { bars: loudBars, start: 10, total: 40 };
  const lines = 'one two three\n\n  four   five\nsix';
  for (const how of ['line', 'word']) {
    const list = planWords({ words: lines, how, ...at });
    assert.deepEqual(list.map((w) => w.text), how === 'line' ? ['one two three', 'four five', 'six'] : ['one', 'two', 'three', 'four', 'five', 'six']);
    list.forEach((w, i) => {
      assert.ok(loudSong.beats.some((t) => Math.abs(t - 10 - w.from) < 0.04), 'on a beat');
      assert.ok(w.long > 0.3 && w.from + w.long <= (list[i + 1]?.from ?? 40) + 1e-6);
    });
    assert.ok(list[0].from > 3 && list.at(-1).from > 25, 'spread out');
  }
  assert.equal(planWords({ words: '', how: 'line', ...at }).length, 0);
  const many = planWords({ words: Array(90).fill('a').join('\n'), how: 'line', ...at });
  assert.ok(many.length > 10 && many.length < 90 && many.every((w) => w.from < 40));
  assert.ok(planWords({ words: 'no beat\nat all', how: 'word', bars: [], start: 0, total: 20 }).length === 4);
});
test('a piece can be swapped, cut in two and joined, and the rest stays where it was', () => {
  const list = clips(14, 9, 29, 1, 20);
  const plan = planMix({ bars: loudBars, duration: 64, clips: list, asked: { length: 0, words: 'a' }, random });
  const beats = loudBars.flatMap((b) => b.beats);
  const good = (pieces) => { assert.ok(pieces); whole({ ...plan, pieces }, list); return pieces; };
  const i = 5;
  const p = plan.pieces[i];
  const k = [0, 1, 2, 4].find((c) => c !== p.clip);
  const swapped = good(swapClip(plan.pieces, i, k, list, random));
  assert.equal(swapped[i].clip, k);
  assert.ok(swapped.every((q, j) => j === i || q === plan.pieces[j]));
  assert.equal(swapClip(plan.pieces, plan.pieces.findIndex((q) => q.long > 1.2), 3, list), null);
  const long = plan.pieces.findIndex((q) => q.long > 1.5);
  const two = good(splitPiece(plan.pieces, long, list, beats, random));
  assert.equal(two.length, plan.pieces.length + 1);
  assert.notEqual(two[long].clip, two[long + 1].clip);
  assert.ok(beats.some((t) => Math.abs(t - two[long + 1].from) < 0.01));
  const back = good(joinPiece(two, long, list));
  assert.ok(Math.abs(back[long].long - plan.pieces[long].long) < 1e-6);
  const short = plan.pieces.findIndex((q) => q.long < 0.6);
  assert.equal(splitPiece(plan.pieces, short, list, beats), null);
  assert.equal(joinPiece(plan.pieces, plan.pieces.length - 1, list), null);
  const both = [{ clip: 3, at: 0, from: 0, long: 0.9, hit: '' }, { clip: 0, at: 0.2, from: 0.9, long: 1, hit: '' }];
  assert.equal(joinPiece(both, 0, list)[0].clip, 0);
  assert.equal(joinPiece([both[0], { ...both[1], clip: 3, at: 0 }], 0, list), null);
  plan.pieces.forEach((q, j) => assert.equal(pieceAt(plan.pieces, q.from + 0.01), j));
});

const over = (p, clip) => (clip.cuts || []).some((t) => p.at < t - 1e-6 && p.at + p.long > t + 1e-6);
test('a clip is offered in shots: cut where it cuts itself, and long ones in parts', () => {
  const shots = shotsIn({ long: 14, cuts: [4, 4.3, 7] });
  assert.ok(shots.every((s) => s.long >= 0.5 && s.long < 5));
  for (const t of [0, 4.3, 7]) assert.ok(shots.some((s) => Math.abs(s.from - t) < 1e-9), String(t));
  assert.ok(Math.abs(shots.reduce((a, s) => a + s.long, 0) - 13.7) < 1e-6, 'all but the bit that is too short');
  assert.equal(shotsIn({ long: 0.4 }).length, 1);
});
test('no piece goes over a cut in its clip if another clip can do it', () => {
  const list = [{ long: 20, cuts: [3, 6, 7, 12] }, { long: 9, cuts: [1, 2, 3, 4, 5, 6, 7, 8] }, { long: 15 }, { long: 11, cuts: [5.5] }];
  for (const speed of ['slow', 'song', 'fast']) {
    const plan = planCuts({ bars: loudBars, duration: 64, clips: list, speed, random });
    whole(plan, list);
    assert.equal(plan.pieces.filter((p) => over(p, list[p.clip])).length, 0, speed);
    assert.ok(new Set(plan.pieces.map((p) => p.clip)).size >= 3);
  }
});
test('with picked shots, only those go in', () => {
  const list = [{ long: 20, good: [[3, 3], [6, 3], [15, 2.5]] }, { long: 15 }, { long: 9, good: [[2, 3]] }, { long: 12, cuts: [6], good: [[3, 3], [6, 3]] }];
  const plan = planCuts({ bars: loudBars, duration: 64, clips: list, random });
  whole(plan, list);
  for (const p of plan.pieces) {
    assert.notEqual(p.clip, 1);
    const inside = { 0: [[3, 9], [15, 17.5]], 2: [[2, 5]], 3: [[3, 6], [6, 9]] }[p.clip];
    assert.ok(inside.some(([a, b]) => p.at >= a - 1e-6 && p.at + p.long <= b + 1e-6), JSON.stringify(p));
  }
  // One short shot and a slow mix: still something, without holes.
  const one = [{ long: 10, good: [[4, 1]] }];
  whole(planCuts({ bars: loudBars, duration: 64, clips: one, speed: 'slow', random }), one);
});
