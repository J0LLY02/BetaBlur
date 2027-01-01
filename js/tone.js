// Whose skin is it? Goes by her own face: bare skin that is clearly another colour than the face of every woman
// in view is not hers, whichever of the two is lighter. Nothing here knows or guesses what anyone is.
import { LABELS, iou } from './covers.js';

const FAR = 30; // steps of lightness, of 100, between all of a place and her face
const WARM = 10; // less colour than this is black, grey or white: cloth, perhaps see-through
const VIVID = 32; // more is often cloth, as red lace. A very golden or very dark skin falls outside too: then it just stays covered
const FACES_NEAR = 1; // seconds either side to look for her face
const NEAR = 0.5; // seconds either side that must agree
const BANDS = 8;
// Not genitals: they are small and in the shade, so their colour says little.
const SKINS = ['BUTTOCKS_EXPOSED', 'FEMALE_BREAST_EXPOSED', 'BELLY_EXPOSED', 'FEET_EXPOSED', 'ARMPITS_EXPOSED'];
const isFace = (d) => LABELS[d.c] === 'FACE_FEMALE';
const isSkin = (d) => SKINS.includes(LABELS[d.c]);

const straight = Float32Array.from({ length: 256 }, (_, v) => (v / 255 > 0.04045 ? ((v / 255 + 0.055) / 1.055) ** 2.4 : v / 255 / 12.92));
const root = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);

/** [darkest, middle, lightest, how colourful] of the spots from x0, y0 to x1, y1: without the odd ones at both ends. */
function colour(px, size, x0, y0, x1, y1) {
  const light = [];
  const warm = [];
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 400)));
  for (let y = Math.floor(y0); y < y1; y += step) {
    for (let x = Math.floor(x0); x < x1; x += step) {
      const i = (y * size + x) * 4;
      const [r, g, b] = [straight[px[i]], straight[px[i + 1]], straight[px[i + 2]]];
      const X = root((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
      const Y = root(0.2126 * r + 0.7152 * g + 0.0722 * b);
      const Z = root((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
      const [red, yellow] = [500 * (X - Y), 200 * (Y - Z)];
      light.push(116 * Y - 16);
      warm.push(red > 2 && yellow > 2 ? Math.hypot(red, yellow) : 0);
    }
  }
  if (!light.length) return null;
  light.sort((a, b) => a - b);
  warm.sort((a, b) => a - b);
  const at = (list, k) => Math.round(list[Math.floor(k * (list.length - 1))]);
  return [at(light, 0.15), at(light, 0.5), at(light, 0.85), at(warm, 0.5)];
}

/** Notes the colours of faces and bare skin on what was found. `px`: size x size dots, the picture is the top left w x h. */
export function addTones(dets, px, size, w, h) {
  for (const d of dets) {
    if (!isFace(d) && !isSkin(d)) continue;
    const part = (x0, y0, x1, y1) => colour(px, size, Math.max(0, (d.x + d.w * x0) * w), Math.max(0, (d.y + d.h * y0) * h), Math.min(w, (d.x + d.w * x1) * w), Math.min(h, (d.y + d.h * y1) * h));
    d.tone = part(0.25, 0.25, 0.75, 0.75);
    if (LABELS[d.c] === 'BUTTOCKS_EXPOSED') d.bands = Array.from({ length: BANDS }, (_, k) => part(0.1, k / BANDS, 0.9, (k + 1) / BANDS));
  }
  return dets;
}

const other = (tone, faces) => !!tone && tone[3] >= WARM && tone[3] <= VIVID && faces.every((f) => f[1] - tone[2] >= FAR || tone[0] - f[1] >= FAR);

/**
 * Leaves out bare skin that is not hers, and takes it off the top and bottom of a cover on her bum. Only with her face
 * in view, only when the looks around agree, and never more than half of a cover. If unsure it stays covered.
 */
export function leaveOthers(frames, shotOf = () => 0) {
  const shots = frames.map((f) => shotOf(f.t));
  const near = (i, far) => {
    const out = [i];
    for (const step of [-1, 1]) for (let j = i + step; frames[j] && shots[j] === shots[i] && Math.abs(frames[j].t - frames[i].t) <= far; j += step) out.push(j);
    return out;
  };
  const own = frames.map((f) => f.dets.filter((d) => isFace(d) && d.tone && !d.male && d.s >= 0.5).map((d) => d.tone));
  if (!own.some((l) => l.length)) return frames;
  const faces = frames.map((f, i) => (f.dets.some(isSkin) ? near(i, FACES_NEAR).flatMap((j) => own[j]) : []));
  const skin = frames.map((f, i) => f.dets.filter(isSkin).map((d) => ({ d, not: !!faces[i].length && other(d.tone, faces[i]) })));
  return frames.map((f, i) => {
    if (!faces[i].length || !skin[i].length) return f;
    const dets = [];
    for (const d of f.dets) {
      if (!isSkin(d)) { dets.push(d); continue; }
      if (skin[i].find((s) => s.d === d).not) {
        let looks = 0;
        let agree = 0;
        for (const j of near(i, NEAR)) {
          const same = skin[j].filter((s) => iou(s.d, d) > 0.3);
          if (!same.length) continue;
          looks++;
          if (same.every((s) => s.not)) agree++;
        }
        if (looks >= 2 && agree >= looks * 0.8) continue;
      } else if (d.bands) {
        let top = 0;
        let end = BANDS;
        while (top < BANDS / 2 && other(d.bands[top], faces[i])) top++;
        while (BANDS - end + top < BANDS / 2 && other(d.bands[end - 1], faces[i])) end--;
        if (end - top < BANDS) { dets.push({ ...d, y: d.y + (d.h * top) / BANDS, h: (d.h * (end - top)) / BANDS }); continue; }
      }
      dets.push(d);
    }
    return { ...f, dets };
  });
}
