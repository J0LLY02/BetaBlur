// Keeps the page working when it is not on screen. Chrome on Android freezes a
// hidden page after about five minutes unless it is playing sound, so play a
// hum far too quiet to hear. It cannot be pure silence: Chrome checks.
// The notification that comes with it shows how far along we are.
let audio = null;
let last = '';

function hum() {
  const rate = 8000;
  const n = rate * 10; // whole cycles, so the loop has no click
  const view = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.round(100 * Math.sin((2 * Math.PI * 40 * i) / rate)), true);
  return URL.createObjectURL(new Blob([view], { type: 'audio/wav' }));
}

export const background = {
  /** Call from a tap: Chrome only allows sound after one. */
  start(onStop) {
    if (!audio) {
      audio = new Audio(hum());
      audio.loop = true;
    }
    last = '';
    audio.play().catch(() => {}); // still works on screen without it
    try {
      navigator.mediaSession.setActionHandler('stop', onStop);
    } catch { /* not offered here */ }
  },
  say(message) {
    if (!audio || audio.paused || message === last || !navigator.mediaSession) return;
    last = message;
    navigator.mediaSession.metadata = new MediaMetadata({ title: message, artist: 'Betablur' });
  },
  stop() {
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    if (navigator.mediaSession) navigator.mediaSession.metadata = null;
  },
  /** Another app may have taken over the sound. Take it back once on screen. */
  resume() { if (audio?.paused) audio.play().catch(() => {}); },
  get playing() { return !!audio && !audio.paused; },
};
