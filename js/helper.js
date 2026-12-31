// One member of the crew: looks at the single frames it is sent.
import { VideoSample } from '../lib/mediabunny/mediabunny.min.mjs';
import { createBodyFinder } from './body.js';
import { createDetector } from './detector.js';

let detector = null;
let finder = null;
let queue = Promise.resolve();

const progress = (p) => postMessage({ progress: p });
const getDetector = async () => { detector ??= await createDetector({ slow: true, onProgress: progress }); return detector; };

async function look({ id, warm, px, frame, rotation, flip, body, eyes }) {
  let sample = null;
  try {
    if (warm) {
      if (warm === 'outlines') finder ??= await createBodyFinder(false);
      else await getDetector();
      postMessage({ id, result: true });
      return;
    }
    if (px) {
      finder ??= await createBodyFinder(false);
      const result = await finder.read(px);
      postMessage({ id, result }, [result.person.buffer, result.head.buffer, result.skin.buffer]);
      return;
    }
    sample = new VideoSample(frame, { rotation, flip });
    if (body) {
      finder ??= await createBodyFinder(false);
      const result = await finder.infer(sample);
      postMessage({ id, result }, [result.px.buffer, result.person.buffer, result.head.buffer]);
    } else {
      postMessage({ id, result: await (await getDetector()).detect(sample, eyes) });
    }
  } catch (e) {
    postMessage({ id, error: `${e?.name || 'Error'}: ${e?.message || e}` });
  } finally {
    sample?.close();
    frame?.close();
  }
}
onmessage = ({ data }) => { queue = queue.then(() => look(data)); };
