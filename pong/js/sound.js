// The three tones the 1972 machine made, at their measured pitches and lengths, with the harsh top rolled off.
// Everything is synthesised as it is needed.
const TONES = {
  hit: [[459, 0.096]],
  wall: [[226, 0.016]],
  point: [[490, 0.257]],
  win: [[459, 0.12], [490, 0.12], [612, 0.26]],
  lose: [[306, 0.12], [226, 0.12], [153, 0.3]],
};

export function createSound(on = true) {
  let audio = null;
  let out = null;

  /** Browsers only allow sound after a click or key press, so call this from one. */
  function wake() {
    if (!on) return;
    try {
      if (!audio) {
        audio = new AudioContext({ latencyHint: 'interactive' });
        out = audio.createBiquadFilter();
        out.type = 'lowpass';
        out.frequency.value = 3400;
        out.connect(audio.destination);
      }
      if (audio.state !== 'running') audio.resume().catch(() => {});
    } catch { audio = null; } // no sound here: the game is fine without it
  }

  return {
    wake,
    play(name, after = 0) {
      if (!on || audio?.state !== 'running') return;
      let t = audio.currentTime + after;
      for (const [pitch, seconds] of TONES[name]) {
        const tone = audio.createOscillator();
        const level = audio.createGain();
        tone.type = 'square';
        tone.frequency.value = pitch;
        // Two milliseconds up and down, or each tone would start and end with a click.
        level.gain.setValueAtTime(0, t);
        level.gain.linearRampToValueAtTime(0.075, t + 0.002);
        level.gain.setValueAtTime(0.075, t + seconds - 0.002);
        level.gain.linearRampToValueAtTime(0, t + seconds);
        tone.connect(level).connect(out);
        tone.start(t);
        tone.stop(t + seconds);
        t += seconds + 0.03;
      }
    },
    get on() { return on; },
    set on(value) { on = value; wake(); },
  };
}
