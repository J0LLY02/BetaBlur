// Plays a PMV from its plan, without making it first: the clips by turns on one canvas, the song over them.
import { getLetters } from './badge.js';
import { pieceAt } from './cutlist.js';
import { paintPiece, paintWords } from './hits.js';

const FILMS = 4; // videos kept ready: the one that shows and the ones after it
const TALL = 640; // how big the picture is painted
const AHEAD = 1.5; // seconds of the song that are ready to play
const FADE = 1.5; // as in join.js
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
let box = null;
/** The part that reads videos and songs. Only needed once a PMV is edited. */
const reading = () => (box ??= import('../lib/mediabunny/mediabunny.min.mjs'));

/** `onTime(t, playing)` is told where it is, `onError(e)` if a file cannot be played. */
export function createReel(canvas, { onTime, onError }) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const small = new OffscreenCanvas(24, 24).getContext('2d', { alpha: false });
  small.imageSmoothingQuality = 'high';
  const films = Array.from({ length: FILMS }, () => {
    const video = Object.assign(document.createElement('video'), { playsInline: true, muted: true, preload: 'auto', disableRemotePlayback: true });
    const film = { video, piece: null, clip: -1, aimed: -1 };
    for (const e of ['seeked', 'loadeddata']) video.addEventListener(e, () => { stale = true; });
    video.addEventListener('error', () => { if (video.src && film.piece) onError(video.error); });
    return film;
  });
  let job = null; // { files, music, mix }
  let urls = [];
  let inputs = [];
  let plan = null;
  let t = 0;
  let stale = true; // has to be painted again
  let raf = 0;
  let play = null; // { zero, to, loop }, while it plays
  let turn = 0; // counts up whenever the song starts or stops
  let speaker = null;
  let song = null;
  const nodes = new Set();

  /** The film that holds this piece, standing where it begins. `keep`: pieces that must not lose theirs. */
  function hold(piece, keep) {
    let film = films.find((f) => f.piece === piece);
    if (film) return film;
    film = films.find((f) => !keep.includes(f.piece) && f.clip === piece.clip) ?? films.find((f) => !keep.includes(f.piece)) ?? films[0];
    film.piece = piece;
    film.video.pause();
    if (film.clip !== piece.clip) { film.clip = piece.clip; film.video.src = urls[piece.clip]; }
    aim(film, piece.at);
    return film;
  }
  function aim(film, at) {
    film.aimed = at;
    film.video.currentTime = job.mix.clips[film.clip].first + at + 0.001; // just inside the frame
  }
  function paint(film, piece, into) {
    const { video } = film;
    if (video.readyState < 2 || video.seeking) return false;
    paintPiece(ctx, small, (c, x, y, w, h) => c.drawImage(video, x, y, w, h), { width: video.videoWidth, height: video.videoHeight }, play ? piece.hit : '', into);
    paintWords(ctx, plan.words, t);
    return true;
  }
  function frame() {
    raf = requestAnimationFrame(frame);
    if (!plan) return;
    if (play) {
      t = Math.max(play.from, (speaker?.currentTime ?? 0) - (speaker?.outputLatency || 0) - play.zero);
      if (t >= play.to) {
        const { from, to, loop, back } = play;
        if (loop) start(from, to, { loop, back }); else { stop(); t = back ?? Math.min(to, plan.total - 0.05); stale = true; }
      }
    }
    const i = pieceAt(plan.pieces, t);
    const piece = plan.pieces[i];
    const into = Math.max(0, t - piece.from);
    const soon = plan.pieces.slice(i, i + (play && !play.loop ? FILMS : 1));
    const film = hold(piece, soon);
    for (const p of soon) hold(p, soon);
    const moving = play && play.zero !== Infinity;
    for (const f of films) if (f !== film && !f.video.paused) f.video.pause();
    const where = piece.at + into;
    if (moving) {
      const { video } = film;
      video.muted = !plan.asked.keep;
      video.volume = 0.8;
      const late = job.mix.clips[piece.clip].first + where - video.currentTime;
      if (video.paused && video.readyState >= 2 && !video.seeking) {
        if (Math.abs(late) > 0.12) aim(film, where); else video.play().catch(() => {});
      } else if (!video.seeking && Math.abs(late) > 0.3 && piece.from + piece.long - t > 0.4) aim(film, where);
      paint(film, piece, into);
    } else {
      if (!film.video.paused) film.video.pause();
      if (film.aimed !== where && !film.video.seeking) aim(film, where);
      if (stale && paint(film, piece, into) && film.aimed === where) stale = false;
    }
    onTime(t, !!play, i);
  }
  function hush() {
    turn++;
    for (const n of nodes) { n.onended = null; n.stop(); }
    nodes.clear();
  }
  async function start(from, to, { loop = false, back = null } = {}) {
    hush();
    const mine = turn;
    play = { from, to, loop, back, zero: Infinity };
    t = from;
    for (const f of films) f.piece = null; // all back to where their piece begins
    const now = hold(plan.pieces[pieceAt(plan.pieces, from)], []);
    aim(now, now.piece.at + Math.max(0, from - now.piece.from));
    try {
      speaker ??= new AudioContext();
      if (speaker.state !== 'running') await speaker.resume();
      const { ALL_FORMATS, AudioBufferSink, BlobSource, Input } = await reading();
      if (mine !== turn) return;
      if (!song) {
        const input = new Input({ source: new BlobSource(job.music), formats: ALL_FORMATS });
        inputs.push(input);
        song = new AudioBufferSink(await input.getPrimaryAudioTrack());
      }
      for (let i = 0; i < 40 && now.video.readyState < 2; i++) await sleep(25); // begin together
      const began = job.mix.began + plan.start;
      for await (const { buffer, timestamp } of song.buffers(began + from, began + to)) {
        if (mine !== turn) return;
        if (play.zero === Infinity) play.zero = speaker.currentTime + 0.1 - from;
        const node = new AudioBufferSourceNode(speaker, { buffer });
        const loud = new GainNode(speaker, { gain: (plan.asked.keep ? 0.65 : 1) * Math.min(1, Math.max(0, (plan.total - timestamp + began) / FADE)) });
        node.connect(loud).connect(speaker.destination);
        const when = play.zero + timestamp - began;
        const gone = speaker.currentTime - when;
        if (gone < buffer.duration) { nodes.add(node); node.onended = () => nodes.delete(node); node.start(Math.max(0, when), Math.max(0, gone)); }
        while (mine === turn && when - speaker.currentTime > AHEAD) await sleep(80);
      }
      if (mine === turn && play.zero === Infinity) play.zero = speaker.currentTime - from; // no sound there
    } catch (e) { if (mine === turn) { stop(); onError(e); } }
  }
  function stop() { hush(); play = null; stale = true; }

  return {
    get playing() { return !!play; },
    get time() { return t; },
    /** `files`: the clips in order, `music`: the song, `mix`: what the engine said about them. */
    open(next) {
      this.close();
      job = next;
      urls = job.files.map((f) => URL.createObjectURL(f));
      const { width, height } = job.mix;
      const k = Math.min(1, TALL / Math.max(width, height));
      canvas.width = Math.round(width * k);
      canvas.height = Math.round(height * k);
      getLetters().then(() => { stale = true; });
    },
    /** Shows this plan from now on. */
    show(next) { plan = next; t = Math.min(t, plan.total - 0.05); stale = true; },
    resume() { raf ||= requestAnimationFrame(frame); stale = true; },
    /** While another page is open. Lets go of the videos. */
    rest() {
      cancelAnimationFrame(raf);
      raf = 0;
      stop();
      for (const f of films) { f.piece = null; f.clip = -1; f.aimed = -1; f.video.removeAttribute('src'); f.video.load(); }
      speaker?.suspend().catch(() => {});
    },
    close() {
      this.rest();
      for (const u of urls) URL.revokeObjectURL(u);
      for (const i of inputs) i.dispose();
      urls = [];
      inputs = [];
      song = null;
      plan = null;
      job = null;
      t = 0;
    },
    seek(to) { if (play) stop(); t = Math.max(0, Math.min(to, plan.total - 0.05)); stale = true; },
    /** From here to the end, or from `from` to `to`; then it goes to `back`. `loop`: again and again. */
    play(from = t, to = plan.total, how) { start(from >= plan.total - 0.1 ? 0 : from, to, how); },
    stop,
  };
}

/** Small pictures of clips, made one at a time: still(file, clip number, seconds) gives an ImageBitmap. */
export function createStills(stillOf) {
  const open = new Map();
  let last = Promise.resolve();
  const make = async (file, at) => {
    const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await reading();
    if (!open.has(file)) {
      const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
      open.set(file, { input, sink: input.getPrimaryVideoTrack().then((track) => new VideoSampleSink(track)) });
    }
    const sample = await (await open.get(file).sink).getSample(at);
    if (!sample) return null;
    try { return stillOf((c, x, y, w, h) => sample.draw(c, x, y, w, h), { width: sample.displayWidth, height: sample.displayHeight }); } finally { sample.close(); }
  };
  return {
    /** `wanted()` is asked when it is its turn: false if nobody needs it any more. */
    get(file, at, wanted) { return (last = last.then(() => (wanted() ? make(file, at) : null)).catch(() => null)); },
    /** When all that was asked for is made. */
    done: () => last,
    close() { for (const { input } of open.values()) input.dispose(); open.clear(); },
  };
}
