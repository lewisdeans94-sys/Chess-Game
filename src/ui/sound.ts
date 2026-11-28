/**
 * Plays the chiptune recipes from `theme/sounds` with WebAudio. The audio context is created on
 * the first user gesture (browsers refuse to start audio before one). Silent when muted, when
 * WebAudio is missing, or if anything goes wrong: sound is never allowed to break the game.
 */
import { SOUNDS, type SoundId, type Tone } from '../theme';

let enabled = true;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
const lastPlayed = new Map<SoundId, number>();
let voices = 0;
const MAX_VOICES = 8;

export function setSoundEnabled(on: boolean): void {
  enabled = on;
  if (master) master.gain.value = on ? 0.6 : 0;
}

function context(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = enabled ? 0.6 : 0;
    master.connect(ctx.destination);
    // One second of white noise from a small deterministic generator, reused for every noise tone.
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 0x2545f491;
    for (let i = 0; i < data.length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      data[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
    }
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Call from a user gesture (tap/click) so later sounds can play. */
export function unlockAudio(): void {
  const c = context();
  if (c && c.state === 'suspended') void c.resume().catch(() => {});
}

function playTone(c: AudioContext, out: AudioNode, t: Tone, start: number) {
  const gain = c.createGain();
  const t0 = start + t.at;
  const t1 = t0 + t.dur;
  // Quick attack, exponential-ish decay: plucky and click-free.
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(t.vol, t0 + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, t1);
  gain.connect(out);
  let src: AudioScheduledSourceNode;
  if (t.wave === 'noise') {
    const n = c.createBufferSource();
    n.buffer = noise;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = t.freq;
    filter.Q.value = 0.8;
    n.connect(filter);
    filter.connect(gain);
    src = n;
  } else {
    const osc = c.createOscillator();
    osc.type = t.wave;
    osc.frequency.setValueAtTime(t.freq, t0);
    if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, t1);
    osc.connect(gain);
    src = osc;
  }
  voices++;
  src.onended = () => {
    voices--;
    gain.disconnect();
  };
  src.start(t0);
  src.stop(t1 + 0.02);
}

export function playSound(id: SoundId | null): void {
  if (!id || !enabled) return;
  const c = context();
  if (!c || !master || c.state !== 'running') return;
  const now = c.currentTime;
  // Skip a repeat of the same sound within 40 ms, and keep the number of overlapping voices low.
  if (now - (lastPlayed.get(id) ?? -1) < 0.04 || voices >= MAX_VOICES) return;
  lastPlayed.set(id, now);
  try {
    for (const tone of SOUNDS[id]) playTone(c, master, tone, now + 0.005);
  } catch {
    // Ignore audio failures.
  }
}
