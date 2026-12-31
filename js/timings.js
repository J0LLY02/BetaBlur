// How long the last clips took, so slow ones can be looked into. Kept only on this device,
// and nothing about what a clip shows or is called.
const KEY = 'clip-cover-timings';
export const KEEP = 20;

export function readTimings(store = localStorage) {
  try {
    const list = JSON.parse(store.getItem(KEY));
    return Array.isArray(list) ? list.filter((e) => typeof e?.text === 'string' && Number.isFinite(e.at)) : [];
  } catch { return []; }
}
export function keepTiming(entry, store = localStorage) {
  try { store.setItem(KEY, JSON.stringify([entry, ...readTimings(store)].slice(0, KEEP))); } catch { /* storage is off or full */ }
}
export function clearTimings(store = localStorage) { try { store.removeItem(KEY); } catch { /* nothing kept */ } }

const sec = (ms) => (ms / 1000).toFixed(1);
/** `m`: what the worker said when the clip was done. */
export function timingOf(m, style, version, at = Date.now()) {
  const { all, ...rest } = m.clock;
  return {
    at,
    length: m.info.duration,
    took: all / 1000,
    steps: rest,
    short: `${m.info.duration.toFixed(0)} s clip took ${sec(all)} s`,
    style,
    text: [
      `Betablur V${version} timings`,
      `clip: ${m.info.width} x ${m.info.height}, ${m.info.duration.toFixed(1)} s, ${m.count} frames, ${m.info.codec}`,
      `style: ${style}`,
      `total: ${sec(all)} s (${Object.entries(rest).map(([k, v]) => `${k} ${sec(v)}`).join(', ')})`,
      `looked at by: ${m.engine === 'webgpu' ? 'graphics chip' : `main chip, ${m.team || 1} at once`} (graphics chip: ${m.chip})`,
      ...(m.outlines ? [`outlines by: ${m.outlines}`] : []),
      ...(m.away > 500 ? [`app off screen for ${sec(m.away)} s of it`] : []),
    ].join('\n'),
  };
}
/** All of them to paste in one go. `facts`: lines about the device. */
export const allTimings = (list, facts) => [...list.map((e) => `${new Date(e.at).toISOString().slice(0, 16).replace('T', ' ')} UTC\n${e.text}`), facts.join('\n')].join('\n\n');
