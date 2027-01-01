// Extra workers that share the looking, for phones where it runs on the main
// chip. One worker can only use one core, so three finish nearly three times sooner.
export function crewSize({ hardwareConcurrency: cores = 1, deviceMemory: gb = 4 } = navigator) {
  if (cores < 4 || gb < 4) return 0;
  if (cores >= 12 && gb >= 8) return 6;
  if (cores >= 8 && gb >= 8) return 4;
  return cores >= 6 && gb >= 6 ? 3 : 2;
}

/** `job`: what they get ready for, 'parts' or 'outlines', or null to wait until they are asked. */
export function createCrew(size, onProgress = () => {}, job = 'parts') {
  const jobs = new Map(); // id -> { resolve, reject }
  let next = 0;
  let broken = null;
  const fail = (why) => {
    broken = new Error(`A helper stopped: ${why}`);
    for (const j of jobs.values()) j.reject(broken);
    jobs.clear();
  };
  const members = Array.from({ length: size }, () => {
    const w = new Worker(new URL('./helper.js', import.meta.url), { type: 'module' });
    const m = { w, load: 0 };
    w.onmessage = ({ data }) => {
      if ('progress' in data) { onProgress(data.progress); return; }
      m.load--;
      const job = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.error) job?.reject(new Error(data.error));
      else job?.resolve(data.result);
    };
    w.onerror = (e) => { e.preventDefault?.(); fail(e.message); };
    return m;
  });
  const ask = (m, message, transfer = []) => {
    const id = next++;
    m.load++;
    return new Promise((resolve, reject) => {
      jobs.set(id, { resolve, reject });
      m.w.postMessage({ id, ...message }, transfer);
    });
  };
  if (job) for (const m of members) ask(m, { warm: job }).catch(() => {}); // reported by the first look
  return {
    size,
    /** `sample` stays yours to close. */
    look(sample, what) {
      if (broken) return Promise.reject(broken);
      const m = members.reduce((a, b) => (b.load < a.load ? b : a));
      const frame = sample.toVideoFrame();
      return ask(m, { frame, rotation: sample.rotation, flip: sample.flip, ...what }, [frame]);
    },
    /** The outline of a 256 x 256 picture, { px, parts }, for Glass. */
    read(picture) {
      if (broken) return Promise.reject(broken);
      return ask(members.reduce((a, b) => (b.load < a.load ? b : a)), { read: picture });
    },
    /** A shape drawn by hand, or where it goes: see helper.js. */
    draw(message) { return broken ? Promise.reject(broken) : ask(members[0], { draw: message }); },
    end() { for (const m of members) m.w.terminate(); fail('finished'); },
  };
}

/**
 * The helpers and the graphics chip together: whoever is free takes the next frame.
 * Picking just one of them by a speed test goes wrong when the phone is busy during the test.
 */
export function shareLooks(team, detector) {
  let busy = false;
  let failed = false;
  const both = {
    size: team.size + (detector.shares ? 1 : 0),
    byChip: 0, // how many the graphics chip did
    /** Set while the clip is being saved: that needs this worker and the graphics chip, and each look here would hold it up. */
    saving: false,
    /** `sample` stays yours to close. */
    async look(sample, eyes) {
      if (busy || failed || both.saving || !detector.shares) return team.look(sample, { eyes });
      busy = true;
      const own = sample.clone();
      try {
        const seen = await detector.detect(own, eyes);
        both.byChip++;
        return seen;
      } catch {
        failed = true;
        return await team.look(own, { eyes });
      } finally {
        busy = false;
        own.close();
      }
    },
  };
  return both;
}
