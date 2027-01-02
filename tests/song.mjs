// A made-up song for the PMV tests.
const BPM = 128;
const FIRST = 0.3;
/** It as a WAV file: quiet drums, and from the middle on loud ones with a bass under them. */
export function song(seconds) {
  const rate = 44100;
  const n = seconds * rate;
  const wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  const gap = 60 / BPM;
  for (let i = 0; i < n; i++) {
    const t = i / rate - FIRST;
    const k = Math.floor(t / gap);
    const s = t - k * gap;
    const full = i > n / 2;
    let v = t < 0 ? 0 : Math.sin(2 * Math.PI * 55 * s) * Math.exp(-s / 0.07) * (k % 4 ? 0.5 : 0.8) * (full ? 1 : 0.2);
    if (full && t >= 0) v += 0.12 * Math.sin(2 * Math.PI * 110 * t);
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32000), 44 + i * 2);
  }
  return wav;
}
