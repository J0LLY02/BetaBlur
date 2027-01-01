// Ready-made settings. A style preset sets how covers look, a clip preset what is covered,
// so one of each can be on together. The numbers come from trying them on real clips.
import { DEFAULTS, inUse, isReverse } from './covers.js';

// 50 kept dressed dancers covered all the way through. 60 began to cover parts that were not there.
const SURE = 50;
const look = (style, name, does, more = {}) => ({ name, does, set: { style, cover: 130, sensitivity: SURE, ...more } });
export const STYLE_PRESETS = [
  look('pixelate', 'Pixelate default', 'Blocks big enough to hide everything', { pixel: 6 }),
  look('blur', 'Blur default', 'Strong and smooth, with soft edges', { pixel: 6 }),
  look('black', 'Block bar default', 'A black bar with your words', { pixel: 6, barCover: 130 }),
  { name: 'Glass default', does: 'Skin and face to glass, keeps hair and clothes', set: { style: 'glass' } },
  look('solid', 'Solid default', 'The whole body in one colour, her head left showing', { head: true }),
];

const BARE = ['genitals', 'breasts', 'bum', 'anus'];
const kind = (name, does, ids) => ({
  name,
  does,
  set: { parts: Object.fromEntries(Object.keys(DEFAULTS.parts).map((id) => [id, ids.includes(id)])), men: true, reverse: false, sensitivity: SURE },
});
export const CLIP_PRESETS = [
  kind('TikTok or dancing', 'Boobs, bum and crotch, clothes or not. Face and eyes show', [...BARE, 'genitals-c', 'breasts-c', 'bum-c', 'anus-c']),
  kind('BBC scene', 'Her boobs, bum, vagina and anus. Her eyes and face show, he is left alone', BARE),
  kind('BBC blowjob', 'The same, with her eyes covered too. Her mouth and face show', [...BARE, 'eyes']),
];

/** `settings` with a preset put on. Glass picks its own parts, so a clip preset swaps it for Pixelate. */
export function withPreset(settings, { set }) {
  const from = set.parts && settings.style === 'glass' ? withStyle(settings, 'pixelate') : settings;
  const next = { ...structuredClone(from), ...structuredClone(set) };
  if (next.style === 'solid') next.reverse = false; // Glass does without it too, but hands it back: see inUse
  return next;
}
/** `settings` with a style picked, at its best. What is covered, the words and the colour stay. */
export const withStyle = (settings, style) => withPreset(settings, STYLE_PRESETS.find((p) => p.set.style === style));

/** Whether a preset is what is set now. */
export function presetOn(settings, { set }) {
  const s = { ...inUse(settings), reverse: isReverse(settings) };
  if (set.parts && s.style === 'glass') return false;
  return Object.entries(set).every(([k, v]) => (k === 'parts' ? Object.entries(v).every(([id, on]) => !!s.parts[id] === on) : s[k] === v));
}
