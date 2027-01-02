// Finds where a clip cuts from one shot to another, without looking at every picture of it.
import { EncodedPacketSink, VideoSampleSink } from '../lib/mediabunny/mediabunny.min.mjs';
import { apart, isCut, tinyOf } from './body.js';
import { cutsIn } from './shots.js';

const N = 64; // pictures are looked at this small
const SAME = 7; // pictures less different than this (of 255) have no cut between them
const LONGEST = 600; // seconds: in longer ones it would take too long
const APART = 0.1; // seconds between two looks where something changed

/** The cuts of a clip, in seconds from its first picture. `check()` throws if it has to stop. */
export async function findCuts(track, first, long, check = () => {}) {
  if (long > LONGEST) return [];
  const ctx = new OffscreenCanvas(N, N).getContext('2d', { alpha: false, willReadFrequently: true });
  const look = (sample) => {
    try {
      sample.draw(ctx, 0, 0, N, N);
      return { t: sample.timestamp - first, tiny: tinyOf(ctx.getImageData(0, 0, N, N).data, N) };
    } finally { sample.close(); }
  };
  // Some pictures are stored whole, every few seconds. Those are quick to get, and where two of them are alike nothing was cut.
  const packets = new EncodedPacketSink(track);
  const keys = [];
  for (let p = await packets.getFirstPacket({ metadataOnly: true }); p; p = await packets.getNextKeyPacket(p, { metadataOnly: true })) keys.push(p.timestamp);
  const sink = new VideoSampleSink(track);
  const whole = [];
  for await (const s of sink.samplesAtTimestamps(keys)) { check(); whole.push(s ? look(s) : null); }
  const frames = [];
  for (let i = 0; i < keys.length; i++) {
    const [a, b] = [whole[i], whole[i + 1]];
    if (a) frames.push(a);
    if (a && b && apart(a.tiny, b.tiny) < SAME && !isCut(a.tiny, b.tiny)) continue;
    let next = keys[i] + APART;
    for await (const s of sink.samples(keys[i], keys[i + 1] ?? Infinity)) {
      check();
      if (s.timestamp < next - 0.005) { s.close(); continue; }
      next = s.timestamp + APART;
      frames.push(look(s));
    }
  }
  // Somewhere between two looks: now picture by picture.
  const cuts = [];
  for (const { from, to, a, b } of cutsIn(frames)) {
    let at = to;
    for await (const s of sink.samples(first + from, first + to)) {
      check();
      const now = look(s);
      if (now.t > from + 1e-3 && apart(now.tiny, b) < apart(now.tiny, a)) { at = now.t; break; }
    }
    cuts.push(at);
  }
  return cuts;
}
