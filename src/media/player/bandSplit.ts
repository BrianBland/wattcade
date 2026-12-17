/**
 * Game FX: a 3-way band split of the music (low / mid / high) so a game can drop one band out (Cadenza's mixer ship
 * lets a band fade when its meter runs dry). Linkwitz–Riley 4th-order crossovers (two cascaded Butterworth biquads)
 * at 250 Hz and 3.5 kHz. While every band is full the split is bypassed by a dry path (bit-identical music); as soon
 * as one band dips the dry path crossfades to the split.
 */
export const BAND_SPLIT_HZ = [250, 3500] as const;
/** Gain of a fully dropped band (dB): far enough down to feel gone, but a ghost of it keeps the mix musical. */
export const BAND_FLOOR_DB = -36;
/** Seconds for a band gain to settle (setTargetAtTime constant). */
export const BAND_TAU_S = 0.12;

/** Linear gain for a band level 0..1 (1 = full): dB-linear so the fade sounds even, `BAND_FLOOR_DB` at 0. */
export function bandGain(level: number): number {
  const l = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 1;
  return l >= 1 ? 1 : Math.pow(10, (BAND_FLOOR_DB * (1 - l)) / 20);
}
/** Normalise game input: absent or invalid = all full. */
export function bandLevels(bands: unknown): [number, number, number] {
  if (!Array.isArray(bands) || bands.length !== 3) return [1, 1, 1];
  return bands.map((b) => (typeof b === 'number' && Number.isFinite(b) ? Math.max(0, Math.min(1, b)) : 1)) as [number, number, number];
}
/** True while the split is needed (any band below full). */
export const splitActive = (levels: readonly number[]) => levels.some((l) => l < 0.999);

/** Web Audio's lowpass/highpass Q is in dB: Butterworth (linear Q 1/√2) is −3.01 dB. */
const BUTTERWORTH_Q_DB = 20 * Math.log10(Math.SQRT1_2);

export interface BandSplit { input: GainNode; setLevels(levels: readonly number[], now: number): void }

/** input → (dry | LR4 split with per-band gains) → output. */
export function buildBandSplit(c: BaseAudioContext, output: AudioNode): BandSplit {
  const input = c.createGain(), dry = c.createGain(), wet = c.createGain();
  wet.gain.value = 0;
  input.connect(dry).connect(output);
  wet.connect(output);
  const biquad = (type: BiquadFilterType, f: number) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = BUTTERWORTH_Q_DB; return b; };
  const chain = (nodes: AudioNode[]) => { let n: AudioNode = input; for (const x of nodes) { n.connect(x); n = x; } return n; };
  const [lo, hi] = BAND_SPLIT_HZ;
  const gains = [c.createGain(), c.createGain(), c.createGain()];
  chain([biquad('lowpass', lo), biquad('lowpass', lo), gains[0]]).connect(wet);
  chain([biquad('highpass', lo), biquad('highpass', lo), biquad('lowpass', hi), biquad('lowpass', hi), gains[1]]).connect(wet);
  chain([biquad('highpass', hi), biquad('highpass', hi), gains[2]]).connect(wet);
  let on = false;
  return {
    input,
    setLevels(levels, now) {
      const want = splitActive(levels);
      if (want !== on) { on = want; dry.gain.setTargetAtTime(want ? 0 : 1, now, 0.03); wet.gain.setTargetAtTime(want ? 1 : 0, now, 0.03); }
      levels.forEach((l, b) => gains[b].gain.setTargetAtTime(bandGain(l), now, BAND_TAU_S));
    },
  };
}
