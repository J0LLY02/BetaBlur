// One member of the crew: looks at the single frames it is sent.
import { ALL_FORMATS, BlobSource, Input, VideoSample } from '../lib/mediabunny/mediabunny.min.mjs';
import { createBodyFinder } from './body.js';
import { createDetector } from './detector.js';
import { followThrough, outlineOf } from './marks.js';

let detector = null;
let finder = null;
let queue = Promise.resolve();

const progress = (p) => postMessage({ progress: p });
const getDetector = async () => { detector ??= await createDetector({ slow: true, onProgress: progress }); return detector; };

/** Where the shape `mark` goes through a clip. */
async function follow({ follow: mark, file, fps }) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    const info = { width: await track.getDisplayWidth(), height: await track.getDisplayHeight(), duration: await track.computeDuration() };
    await followThrough({ input, track, audio: await input.getPrimaryAudioTrack(), info }, fps, [mark], progress);
    return mark.path;
  } finally { input.dispose(); }
}

async function look({ id, warm, draw, read, frame, rotation, flip, body, eyes }) {
  let sample = null;
  try {
    if (warm) {
      if (warm === 'outlines') finder ??= await createBodyFinder(false);
      else await getDetector();
      postMessage({ id, result: true });
      return;
    }
    if (draw) {
      postMessage({ id, result: draw.soon || await (draw.follow ? follow(draw) : outlineOf(draw)) });
      return;
    }
    if (read) {
      finder ??= await createBodyFinder(false);
      const result = await finder.read(read);
      postMessage({ id, result }, [result.person.buffer, result.head.buffer, result.skin.buffer]);
      return;
    }
    sample = new VideoSample(frame, { rotation, flip });
    if (body) {
      finder ??= await createBodyFinder(false);
      const result = await finder.infer(sample);
      postMessage({ id, result }, [result.px.buffer, result.person.buffer, result.head.buffer, result.skin.buffer]);
    } else {
      postMessage({ id, result: await (await getDetector()).detect(sample, eyes) });
    }
  } catch (e) {
    postMessage({ id, error: `${e?.name || 'Error'}: ${e?.message || e}` });
  } finally {
    sample?.close();
    frame?.close();
    draw?.picture?.close();
  }
}
onmessage = ({ data }) => { queue = queue.then(() => look(data)); };
