/** Every sound is synthesised: filtered noise for rubble, ringing partials for steel and glass, a room echo. */
import { Ev, EVN } from '../sim/world';
import { Mat } from '../sim/materials';

export class Sound {
  on = true;
  private c: AudioContext | null = null;
  private out!: GainNode; private wet!: GainNode; private rumble!: GainNode;
  private noise!: AudioBuffer;
  private voices = 0;
  private hush = 0;
  private bird = 0;

  /** Must be called from a tap or key press. */
  unlock() {
    if (this.c) { if (this.c.state === 'suspended' && this.on) void this.c.resume(); return; }
    try {
      const c = (this.c = new AudioContext()), comp = c.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 5; comp.release.value = 0.22;
      this.out = c.createGain(); this.out.gain.value = this.on ? 0.9 : 0;
      comp.connect(this.out); this.out.connect(c.destination);
      const n = c.sampleRate * 3;
      this.noise = c.createBuffer(1, n, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      // Open-air slapback off the treeline.
      const ir = c.createBuffer(2, c.sampleRate * 2.2, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const q = ir.getChannelData(ch); let l = 0; for (let i = 0; i < q.length; i++) { const t = i / c.sampleRate; l += (Math.random() * 2 - 1 - l) * (0.5 * Math.exp(-t * 1.6) + 0.05); q[i] = l * Math.exp(-t * 3.1) * (t < 0.03 ? t / 0.03 : 1); } }
      const conv = c.createConvolver(); conv.buffer = ir;
      this.wet = c.createGain(); this.wet.gain.value = 0.5;
      this.wet.connect(conv).connect(comp);
      this.dry = comp;
      // Light wind.
      const w = c.createBufferSource(); w.buffer = this.noise; w.loop = true; w.playbackRate.value = 0.4;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320; const g = c.createGain(); g.gain.value = 0.028;
      const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.09; lg.gain.value = 0.014; lfo.connect(lg).connect(g.gain); lfo.start();
      w.connect(f).connect(g).connect(comp); w.start();
      // Ground rumble, driven by how much is moving and by earthquakes.
      const b = c.createBufferSource(); b.buffer = this.noise; b.loop = true; b.playbackRate.value = 0.22;
      const bf = c.createBiquadFilter(); bf.type = 'lowpass'; bf.frequency.value = 95; bf.Q.value = 0.8;
      this.rumble = c.createGain(); this.rumble.gain.value = 0;
      b.connect(bf).connect(this.rumble).connect(comp); b.start();
    } catch { this.c = null; }
  }
  private dry!: AudioNode;
  set(on: boolean) { this.on = on; if (this.c) { this.out.gain.setTargetAtTime(on ? 0.9 : 0, this.c.currentTime, 0.05); if (on) void this.c.resume(); } }

  /** One burst of filtered noise. */
  private burst(t: number, type: BiquadFilterType, f0: number, f1: number, q: number, vol: number, dur: number, pan: number, wet = 0.3, attack = 0.002) {
    const c = this.c!;
    if (this.voices > 34 || vol < 0.004) return;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(), w = c.createGain();
    s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    p.pan.value = Math.max(-1, Math.min(1, pan)); w.gain.value = wet;
    s.connect(f).connect(g).connect(p); p.connect(this.dry); p.connect(w).connect(this.wet);
    this.voices++; s.onended = () => { this.voices--; };
    s.start(t, Math.random() * 2, dur + 0.05);
  }
  private tone(t: number, f0: number, f1: number, vol: number, dur: number, pan: number, wet = 0.3, type: OscillatorType = 'sine') {
    const c = this.c!;
    if (this.voices > 34 || vol < 0.003) return;
    const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(), w = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(18, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    p.pan.value = Math.max(-1, Math.min(1, pan)); w.gain.value = wet;
    o.connect(g).connect(p); p.connect(this.dry); p.connect(w).connect(this.wet);
    this.voices++; o.onended = () => { this.voices--; };
    o.start(t); o.stop(t + dur + 0.02);
  }

  /** `at` gives loudness by distance and left/right position for a point. */
  play(e: Float32Array, at: (x: number, y: number, z: number) => { gain: number; pan: number; delay: number }) {
    const c = this.c;
    if (!c || !this.on || !e.length) return;
    // Loudest few of each kind; the rest merge into the rumble.
    const list: { t: number; m: number; v: number; i: number }[] = [];
    let crumble = 0;
    for (let i = 0; i < e.length; i += EVN) { const t = e[i]!, J = e[i + 5]!, s = e[i + 6]!; const v = t === Ev.Blast ? 9 : t === Ev.Glass ? 0.7 : t === Ev.Crush ? 0.8 : t === Ev.Break ? 0.16 + Math.min(0.5, J * 2) : Math.min(1.4, Math.sqrt(J * s) / 160); list.push({ t, m: e[i + 4]!, v, i }); if (t === Ev.Break) crumble++; }
    list.sort((a, b) => b.v - a.v);
    for (const { t, m, v, i } of list.slice(0, 7)) {
      const p = at(e[i + 1]!, e[i + 2]!, e[i + 3]!), g = v * p.gain, T = c.currentTime + p.delay + Math.random() * 0.012, r = 0.85 + Math.random() * 0.35;
      if (t === Ev.Blast) {
        this.hush = 14;
        this.burst(T, 'lowpass', 5200, 90, 0.4, 1.5 * p.gain, 1.5, p.pan, 0.9); this.burst(T, 'highpass', 1800, 900, 0.3, 0.55 * p.gain, 0.12, p.pan, 0.6);
        this.tone(T, 92, 24, 1.5 * p.gain, 0.95, p.pan, 0.5); this.burst(T + 0.12, 'bandpass', 700, 240, 0.5, 0.35 * p.gain, 2.2, p.pan, 0.8, 0.1);
        navigator.vibrate?.(45);
      } else if (t === Ev.Glass) {
        this.burst(T, 'highpass', 3800, 6500, 0.5, 0.26 * g, 0.38, p.pan);
        for (let k = 0; k < 6; k++) this.tone(T + Math.random() * 0.3, 2600 + Math.random() * 4600, 2500 + Math.random() * 4000, 0.045 * g, 0.08 + Math.random() * 0.22, p.pan + (Math.random() - 0.5) * 0.4, 0.4);
      } else if (m === Mat.Steel || t === Ev.Clang) {
        const f = (m === Mat.Steel ? 310 : 150) * r;
        for (const [k, a] of [[1, 0.2], [2.41, 0.14], [3.9, 0.1], [5.7, 0.06]] as const) this.tone(T, f * k, f * k * 0.995, a * g, (m === Mat.Steel ? 0.9 : 0.3) / Math.sqrt(k), p.pan, 0.5);
        this.burst(T, 'bandpass', 1900 * r, 500, 0.8, 0.3 * g, 0.12, p.pan); if (g > 0.35) { this.hush = Math.max(this.hush, 6); this.tone(T, 110, 38, 0.6 * g, 0.3, p.pan); this.burst(T, 'lowpass', 1500, 160, 0.4, 0.6 * g, 0.5, p.pan, 0.5); }
      } else if (m === Mat.Timber) {
        this.burst(T, 'bandpass', 1500 * r, 500, 2.2, 0.55 * g, 0.09, p.pan); this.tone(T, 240 * r, 150, 0.22 * g, 0.12, p.pan); if (t === Ev.Break) for (let k = 0; k < 3; k++) this.burst(T + 0.015 + Math.random() * 0.09, 'bandpass', 2600 * r, 1200, 3, 0.35 * g, 0.03, p.pan);
      } else {
        const lo = m === Mat.Brick ? 1.35 : 1;
        this.burst(T, 'lowpass', 1500 * r * lo, 170, 0.5, 0.62 * g, 0.16 + 0.3 * Math.min(1, g), p.pan); this.burst(T, 'bandpass', 2300 * r * lo, 1100, 0.9, 0.2 * g, 0.05, p.pan);
        if (g > 0.3) this.tone(T, 88 * r, 34, 0.55 * g, 0.34, p.pan);
      }
    }
    if (crumble > 6) this.burst(c.currentTime, 'bandpass', 900, 380, 0.4, Math.min(0.3, crumble * 0.012), 0.7, 0, 0.5, 0.05);
  }
  /** Called every frame with 0..1 for how much ground noise there should be. */
  update(dt: number, level: number) {
    if (!this.c) return;
    this.rumble.gain.setTargetAtTime(Math.min(1.6, level * 1.7), this.c.currentTime, 0.18);
    this.hush = Math.max(0, this.hush - dt);
    if ((this.bird -= dt) < 0) {
      this.bird = 3 + Math.random() * 9;
      if (!this.hush && this.on) { const f = 2500 + Math.random() * 1700, p = Math.random() * 1.8 - 0.9, n = 2 + Math.floor(Math.random() * 4); for (let k = 0; k < n; k++) this.tone(this.c.currentTime + k * (0.13 + Math.random() * 0.06), f * (1 + Math.random() * 0.22), f * (0.8 + Math.random() * 0.4), 0.011, 0.09, p, 1.2); }
    }
  }
}
