// Hammerfall sound: everything synthesized, no audio files.
// A low rumble while a stone slides, a granite clack on contact,
// brush swishes while sweeping, and a small chime when an end is scored.

let ctx = null;
let master = null;
let rumbleGain = null;
let muted = false;

export function ensureAudio() {
  if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
  // Looping filtered noise = stone rumble / brush bed, gain driven per frame.
  const len = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.04 * white) / 1.04; // brown-ish
    data[i] = last * 3.2;
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer; src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass"; filter.frequency.value = 420;
  rumbleGain = ctx.createGain(); rumbleGain.gain.value = 0;
  src.connect(filter).connect(rumbleGain).connect(master);
  src.start();
}

export function setMuted(value) {
  muted = value;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}
export function isMuted() { return muted; }

// level 0..1 from the fastest stone; sweeping adds a brighter brush layer.
export function setRumble(level, sweeping) {
  if (!ctx || !rumbleGain) return;
  const target = Math.min(0.5, level * 0.42 + (sweeping ? 0.16 : 0));
  rumbleGain.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
}

export function clack(strength) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(1900 + Math.min(900, strength * 260), t);
  osc.frequency.exponentialRampToValueAtTime(720, t + 0.07);
  gain.gain.setValueAtTime(Math.min(0.5, 0.12 + strength * 0.14), t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
  osc.connect(gain).connect(master);
  osc.start(t); osc.stop(t + 0.12);
}

export function releaseWhoosh() {
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(240, t);
  osc.frequency.exponentialRampToValueAtTime(520, t + 0.18);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.08, t + 0.05);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
  osc.connect(gain).connect(master);
  osc.start(t); osc.stop(t + 0.26);
}

export function scoreChime(good) {
  if (!ctx) return;
  const notes = good ? [523.25, 659.25, 783.99] : [392, 329.63, 261.63];
  notes.forEach((freq, i) => {
    const t = ctx.currentTime + i * 0.13;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine"; osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.16, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    osc.connect(gain).connect(master);
    osc.start(t); osc.stop(t + 0.6);
  });
}
