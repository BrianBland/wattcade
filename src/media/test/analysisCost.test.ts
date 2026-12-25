import { expect, it, vi } from 'vitest';
import { makeRng } from '../../core/rng';
import { computeFrames, MEL_BANDS } from '../analysis/features';
import { FFT } from '../analysis/fft';
import { movingMedian } from '../analysis/rhythm';
import { previewSpectrogram } from '../analysis/structure';
import { percentile } from '../analysis/util';
import { makeScore } from '../synth/score';
import { renderScore } from '../synth/render';

/** An imported song waits for its analysis. These hold the quick ways to the plain ones, to the last digit. */
const SR = 22050, music = () => computeFrames(renderScore(makeScore('edm', 1), SR).subarray(0, 12 * SR), SR);

it('moving median: the plain one, reading each value twice instead of once per window', () => {
  const rng = makeRng(1), plain = (x: Float32Array, half: number) => Float32Array.from(x, (_, i) => { const w = Array.from(x.subarray(Math.max(0, i - half), i + half + 1)).sort((a, b) => a - b); return w[w.length >> 1]; });
  for (let n = 0; n < 300; n++) {
    const x = Float32Array.from({ length: Math.floor(rng() * 70) }, () => (rng() < 0.4 ? Math.floor(rng() * 4) : rng() * 9)), half = Math.floor(rng() * 25);
    expect(movingMedian(x, half)).toEqual(plain(x, half));
  }
  let reads = 0; const x = Float32Array.from({ length: 4000 }, rng);
  movingMedian(new Proxy(x, { get: (t, k) => { if (k !== 'length') reads++; return Reflect.get(t, k, t); } }), 22);
  expect(reads).toBeGreaterThan(3999); expect(reads).toBeLessThanOrEqual(2 * x.length);
});

it('magnitudes: rounded as Math.hypot is, also where a plain square root rounds the other way', () => {
  const rng = makeRng(2), fft = new FFT(4), out = new Float32Array(3); let tipped = 0;
  const check = (a: number, b: number) => {
    const re = Float64Array.of(a, b, 0, 0), im = new Float64Array(4); fft.transform(re, im);
    fft.magnitudes([a, b, 0, 0], out); expect(Array.from(out)).toEqual([0, 1, 2].map((i) => Math.fround(Math.hypot(re[i], im[i]))));
    if (Math.fround(Math.sqrt(re[1] * re[1] + im[1] * im[1])) !== Math.fround(Math.hypot(re[1], im[1]))) tipped++;
  };
  for (let n = 0; n < 20_000; n++) {
    const half = (1 + (Math.floor(rng() * 2 ** 23) + 0.5) / 2 ** 23) * 2 ** Math.floor(rng() * 40 - 30), b = half * rng(); // halfway between two 32-bit numbers
    check(Math.sqrt(half * half - b * b), b);
  }
  expect(tipped).toBeGreaterThan(10);
  for (const [a, b] of [[0, 0], [-0, 0], [3, 4], [1e-30, 1e-30], [1e-46, 0], [1e-200, 1e-200], [1e30, 1e30], [3.4028235677973366e38, 0], [Infinity, 1], [NaN, 1]]) check(a, b);
});

it('magnitudes: asks Math.hypot for next to none of a song', () => {
  const spy = vi.spyOn(Math, 'hypot'), f = music(), asked = spy.mock.calls.length; spy.mockRestore();
  expect(f.count).toBeGreaterThan(400); expect(asked).toBeLessThan((f.count * 1025) / 1000);
});

it('preview strip: between the same two levels as sorting for each', () => {
  const f = music(), hz = 4, bands = 24, lo = percentile(f.mel, 0.05), hi = percentile(f.mel, 0.995), strip = previewSpectrogram(f, 12, hz, bands), bytes = atob(strip.data);
  const frame = (t: number) => Math.max(0, Math.min(f.count - 1, Math.round((t * f.sr - f.n / 2) / f.hop))); let mid = 0;
  for (let c = 0; c < 12 * hz; c++) for (let k = 0; k < bands; k++) {
    const a = frame(c / hz), b = Math.max(a + 1, frame((c + 1) / hz)), m0 = Math.floor((k * MEL_BANDS) / bands), m1 = Math.max(m0 + 1, Math.floor(((k + 1) * MEL_BANDS) / bands)); let s = 0, n = 0;
    for (let i = a; i < b && i < f.count; i++) for (let m = m0; m < m1; m++) { s += f.mel[i * MEL_BANDS + m]; n++; }
    const v = Math.round(255 * Math.min(1, Math.max(0, (s / n - lo) / (hi - lo)))); expect(bytes.charCodeAt(c * bands + k)).toBe(v); if (v > 0 && v < 255) mid++;
  }
  expect(mid).toBeGreaterThan(500);
});
