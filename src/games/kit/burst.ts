/** One synth voice: an oscillator or noise, an optional filter, and a level that rises to `vol` and dies away over `dur` seconds. */
export interface Burst {
  /** Start, in context time. */ at: number;
  dur: number; vol: number; atk?: number;
  /** Pitch (an oscillator) or cutoff (noise), gliding to `to` by `glide` seconds (default: over the whole burst). */
  freq: number; to?: number; glide?: number;
  /** Noise only. */ filter?: BiquadFilterType; q?: number;
}

/** Plays it into `out`. The caller claims the voice first (claimAudioVoice). */
export function burst(c: BaseAudioContext, out: AudioNode, wave: OscillatorType | AudioBuffer, b: Burst): void {
  const level = c.createGain(), end = b.at + b.dur;
  let src: AudioScheduledSourceNode, freq: AudioParam;
  if (typeof wave === 'string') { const o = c.createOscillator(); o.type = wave; o.connect(level); src = o; freq = o.frequency; }
  else {
    const n = c.createBufferSource(), f = c.createBiquadFilter(); n.buffer = wave; n.loop = true;
    f.type = b.filter ?? 'bandpass'; f.Q.value = b.q ?? 1; n.connect(f); f.connect(level); src = n; freq = f.frequency;
  }
  freq.setValueAtTime(b.freq, b.at); if (b.to) freq.exponentialRampToValueAtTime(b.to, b.at + (b.glide ?? b.dur));
  level.gain.setValueAtTime(b.atk ? 0.0001 : b.vol, b.at); if (b.atk) level.gain.exponentialRampToValueAtTime(b.vol, b.at + b.atk);
  level.gain.exponentialRampToValueAtTime(0.0001, end);
  level.connect(out); src.start(b.at); src.stop(end + 0.02);
}
