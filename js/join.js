// Joins finished clips into one video, with music over them.
import {
  AudioSample, AudioSampleSink, AudioSampleSource, CanvasSource, Input, BlobSource, ALL_FORMATS,
  EncodedPacketSink, Mp4OutputFormat, Output, Quality, VideoSampleSink, canEncodeVideo,
} from '../lib/mediabunny/mediabunny.min.mjs';

import { getLetters } from './badge.js';
import { barsOf, createEar } from './beat.js';
import { planMix } from './cutlist.js';
import { findCuts } from './cuts.js';
import { device } from './device.js';
import { paintPiece, paintWords, stillOf } from './hits.js';

const FADE = 1.5; // the music fades out over this long (seconds)
const SLOT = 0.5; // how finely it is noted how much moves in a clip, as in cutlist.js

/** How much moves in each half second of a clip, 0 to 1 among its own. Goes by how much each picture takes to store, so nothing needs to be looked at. */
async function busyOf(track, first, long) {
  const sums = new Float32Array(Math.max(1, Math.ceil(long / SLOT)));
  for await (const p of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) {
    const k = Math.floor((p.timestamp - first) / SLOT);
    if (p.type !== 'key' && k >= 0 && k < sums.length) sums[k] += p.byteLength;
  }
  const order = [...sums].sort((a, b) => a - b);
  return Array.from(sums, (v) => order.indexOf(v) / Math.max(1, order.length - 1));
}

/** The bars of a song, and how long it is. */
async function listenTo(track, began, check, report) {
  const duration = await track.computeDuration() - began;
  const ear = createEar();
  for await (const now of new AudioSampleSink(track).samples()) {
    try {
      check();
      const n = now.numberOfFrames;
      const sides = [0, Math.min(1, now.numberOfChannels - 1)].map((planeIndex) => { const d = new Float32Array(n); now.copyTo(d, { planeIndex, format: 'f32-planar' }); return d; });
      ear.add(...sides, n, now.sampleRate);
      report('listen', Math.min(1, (now.timestamp - began) / duration));
    } finally { now.close(); }
  }
  return { bars: barsOf(ear.bands, ear.step), duration };
}

/** Reads sound at one speed whatever speed it was made at, a stretch at a time. */
export class Tape {
  /** `open()` gives AudioSamples from the start. `zero`: the time that counts as the start; null for the first sound. */
  constructor(open, rate, { zero = null, loop = false } = {}) {
    Object.assign(this, { open, rate, zero, loop, at: 0, block: null, carry: [0, 0], flow: null, end: 0, shift: 0 });
  }

  async next() {
    this.flow ??= this.open();
    const { value } = await this.flow.next();
    if (!value) {
      this.flow = null;
      if (!this.loop || this.end - this.shift < 0.1) return false;
      this.shift = this.end;
      this.zero = null; // from its first sound again
      return this.next();
    }
    try {
      const n = value.numberOfFrames;
      const sides = [0, Math.min(1, value.numberOfChannels - 1)].map((planeIndex) => {
        const data = new Float32Array(n);
        value.copyTo(data, { planeIndex, format: 'f32-planar' });
        return data;
      });
      this.zero ??= value.timestamp;
      const from = value.timestamp - this.zero + this.shift;
      this.block = { sides, n, rate: value.sampleRate, from };
      this.end = from + n / value.sampleRate;
    } finally { value.close(); }
    return true;
  }

  /** Adds the next n of sound to `out` ([left, right]) from `offset`, as loud as gain(i) says. */
  async add(out, offset, n, gain) {
    const stop = this.at + n;
    while (this.at < stop) {
      if (!this.block && !(await this.next())) { this.at = stop; return; }
      const { sides, n: size, rate, from } = this.block;
      const place = (i) => { const p = (i / this.rate - from) * rate; return rate === this.rate ? Math.round(p) : p; };
      if (place(this.at) < -1) this.at = Math.min(stop, Math.max(this.at + 1, Math.ceil((from - 1 / rate) * this.rate))); // silence before it
      for (; this.at < stop; this.at++) {
        const p = place(this.at);
        if (p >= size - 1 + 1e-9) break;
        const j = Math.floor(p);
        const k = p - j;
        const i = offset + n - (stop - this.at);
        const loud = gain(i);
        for (let c = 0; c < 2; c++) {
          const a = j < 0 ? this.carry[c] : sides[c][j];
          out[c][i] += (a + (sides[c][Math.min(size - 1, Math.max(0, j + 1))] - a) * k) * loud;
        }
      }
      if (this.at < stop) { this.carry = sides.map((s) => s[size - 1]); this.block = null; }
    }
  }

  async close() { await this.flow?.return?.(); }
}

/** The shape most of the footage has, as big as the biggest of those clips. */
export function frameFor(infos) {
  const time = { tall: 0, wide: 0 };
  const kind = (i) => (i.height >= i.width ? 'tall' : 'wide');
  for (const i of infos) time[kind(i)] += i.duration;
  const most = time.tall >= time.wide ? 'tall' : 'wide';
  const { width, height } = infos.filter((i) => kind(i) === most).reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
  const k = Math.min(1, 1920 / Math.max(width, height));
  return { W: Math.round((width * k) / 2) * 2, H: Math.round((height * k) / 2) * 2 };
}

/**
 * `items` are finished clips in order, `music` a sound or video file or null.
 * `keep`: also keep the clips' own sound. `cut`: null to play them one after another, or how to cut pieces of them to the
 * beat of the music (see USUAL in cutlist.js). `plan`: one that was made before, perhaps changed in the editor.
 * `known`: what is known about each clip already ({ long, busy, cuts, good }, as in cutlist.js) or null, `tune` about the
 * song ({ bars, duration }). `using` is what the engine lends, as for long.js. Gives `mix` too if there is a plan: what the editor needs.
 */
export async function makePmv({ items, music, keep, cut, plan, known = [], tune = null }, using, report) {
  const { check, careful } = using;
  const clips = [];
  let song = null;
  let output = null;
  let tape = null;
  let own = null;
  const out = await using.target();
  try {
    let total = 0;
    let bitrate = 0;
    let fps = 0;
    for (const file of items) {
      const clip = await using.open(file);
      clips.push(clip);
      clip.first = Math.max(0, await clip.track.getFirstTimestamp());
      clip.long = clip.info.duration - clip.first;
      clip.stats = await clip.track.computePacketStats(300);
      fps = Math.max(fps, clip.stats.averagePacketRate || 30);
    }
    const { W, H } = frameFor(clips.map((c) => c.info));
    for (const { info, stats } of clips) bitrate = Math.max(bitrate, using.bitrateFor({ bitrate: stats.averageBitrate, info: { ...info, width: W, height: H }, fps }) / (info.codec === 'avc' ? 1.5 : 2));
    bitrate = Math.round(bitrate);
    using.rate(Math.round(fps));
    if (music) {
      song = new Input({ source: new BlobSource(music), formats: ALL_FORMATS });
      const track = await song.getPrimaryAudioTrack().catch(() => null);
      if (!track || !(await track.canDecode())) throw using.fail('That music file could not be played. Try an MP3 or M4A instead.');
      song.track = track;
    }
    /** What plays when: [{ clip, first, from, long, hit }]. `first` is where in the clip, `from` where in the PMV. */
    let pieces = [];
    let songFrom = null;
    let mix = null;
    if (song && cut) {
      const began = await song.track.getFirstTimestamp();
      if (!plan) {
        tune ??= await listenTo(song.track, began, check, report);
        const films = [];
        for (const [k, { track, first, long, info }] of clips.entries()) {
          report('shots', k / clips.length);
          const had = known[k] && Math.abs((known[k].long ?? long) - long) < 0.05 ? known[k] : {};
          const busy = had.busy ?? await busyOf(track, first, long).catch(() => null);
          const cuts = had.cuts ?? await findCuts(track, first, long, check).catch((e) => { check(); console.warn(e); return []; });
          films.push({ long, busy, cuts, good: known[k]?.good, first, width: info.width, height: info.height });
        }
        const about = { ...tune, clips: films };
        plan = planMix({ ...about, asked: cut });
        mix = { ...about, began, width: W, height: H };
      }
      // A clip may have been made again since, and be shorter now.
      pieces = plan.pieces.map(({ clip, at, from, long, hit }) => ({ clip: clips[clip], first: clips[clip].first + Math.max(0, Math.min(at, clips[clip].long - long)), from, long, hit }));
      total = plan.total;
      songFrom = began + plan.start;
      mix = { ...mix, plan, stills: [] };
      if (plan.words.length) await getLetters();
    } else {
      for (const clip of clips) { pieces.push({ clip, first: clip.first, from: total, long: clip.long }); total += clip.long; }
    }
    const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
    if (quota - usage < (total * bitrate) / 8) throw using.fail('There is not enough free space for this video. Free up some space, or make it shorter.');
    const quality = new Quality({ bitrate });
    const hardwareAcceleration = careful ? 'prefer-software' : 'no-preference';
    if (!(await canEncodeVideo('avc', { width: W, height: H, quality, hardwareAcceleration }))) throw using.fail(`Chrome on this ${device} cannot save video at this size (${W} x ${H}). Use smaller clips.`);
    const canvas = new OffscreenCanvas(W, H);
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: careful });
    const small = new OffscreenCanvas(24, 24).getContext('2d', { alpha: false, willReadFrequently: careful });
    small.imageSmoothingQuality = 'high';
    const picture = new CanvasSource(canvas, { codec: 'avc', quality, keyFrameInterval: 2, hardwareAcceleration });
    output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: out.target });
    output.addVideoTrack(picture);

    const hears = keep && clips.some((c) => c.audio);
    let sound = null;
    let rate = 48000;
    if (song || hears) {
      if (!(await using.aacReady())) throw using.fail(`Chrome on this ${device} cannot save sound here. Update Chrome, then try again.`);
      if (song && (await song.track.getSampleRate()) === 44100) rate = 44100;
      sound = new AudioSampleSource({ codec: 'aac', quality: new Quality({ bitrate: 192000 }) });
      output.addAudioTrack(sound);
    }
    if (song) tape = songFrom === null ? new Tape(() => new AudioSampleSink(song.track).samples(), rate, { loop: true }) : new Tape(() => new AudioSampleSink(song.track).samples(songFrom), rate, { zero: songFrom });
    const fade = Math.min(FADE, total / 4);
    const all = Math.round(total * rate);
    const loud = song && hears ? [0.65, 0.8] : [1, 1]; // music, clips
    let heard = 0; // how much sound is done
    let nowIn = -1; // whose own sound is playing
    const soundTo = async (t) => {
      while (sound && heard < Math.min(all, t * rate)) {
        check();
        const n = Math.min(all - heard, rate >> 1);
        const mix = [new Float32Array(n), new Float32Array(n)];
        await tape?.add(mix, 0, n, (i) => loud[0] * Math.min(1, (all - heard - i) / (fade * rate)));
        for (let done = 0; hears && done < n;) { // clip by clip
          let k = pieces.length - 1;
          while (k > 0 && Math.round(pieces[k].from * rate) > heard + done) k--;
          if (k !== nowIn) {
            await own?.close();
            const { first, clip: { audio } } = pieces[k];
            own = audio && await audio.canDecode() ? new Tape(() => new AudioSampleSink(audio).samples(first), rate, { zero: first }) : null;
            nowIn = k;
          }
          const m = Math.min(n - done, (pieces[k + 1] ? Math.round(pieces[k + 1].from * rate) : all) - heard - done);
          await own?.add(mix, done, m, () => loud[1]);
          done += m;
        }
        const data = new Float32Array(n * 2);
        mix.forEach((side, c) => side.forEach((v, i) => { data[c * n + i] = Math.max(-1, Math.min(1, v)); }));
        const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: rate, timestamp: heard / rate });
        await sound.add(sample);
        sample.close();
        heard += n;
      }
    };

    output.setMetadataTags({});
    await output.start();
    let count = 0;
    for (const { clip: { track, info }, first, from, long, hit } of pieces) {
      let begun = false;
      for await (const frame of new VideoSampleSink(track).samples(first, first + long)) {
        let t;
        let lasts;
        try {
          check();
          t = Math.max(0, frame.timestamp - first);
          if (t >= long - 1e-6) continue;
          lasts = Math.min(frame.duration || 1 / fps, long - t);
          paintPiece(ctx, small, (c, x, y, w, h) => frame.draw(c, x, y, w, h), info, hit, t);
          if (mix && !begun) mix.stills.push(stillOf((c, x, y, w, h) => frame.draw(c, x, y, w, h), info));
          if (mix) paintWords(ctx, plan.words, from + t);
          begun = true;
        } finally { frame.close(); }
        if ([ctx, small].some((c) => c.isContextLost?.())) throw using.lost('The graphics chip was taken away while painting');
        await soundTo(from + t + 0.5);
        await picture.add(from + t, lasts);
        count++;
        report('pmv', Math.min(1, (from + t) / total));
      }
      if (mix && !begun) mix.stills.push(null);
    }
    await soundTo(Infinity);
    await output.finalize();
    const file = await out.result();
    await out.done();
    return { file, count, mix, info: { codec: 'avc', width: W, height: H, rotation: 0, duration: total, audio: sound ? 'aac' : null } };
  } catch (e) {
    await output?.cancel().catch(() => {});
    await out.discard();
    throw e;
  } finally {
    await tape?.close();
    await own?.close();
    song?.dispose();
    for (const c of clips) c.input.dispose();
  }
}
