/**
 * A 5-colour palette from cover art (pure k-means on RGBA pixels), sorted most vivid first.
 * Games seed their look from it (e.g. Cadenza's zone colours).
 */
import { hslHex, rgbHex, rgbToHsl } from '../../core/color';

export function paletteFromPixels(rgba: ArrayLike<number>, k = 5, iterations = 12): string[] {
  const px: Array<[number, number, number]> = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) if (rgba[i + 3] > 128) px.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
  if (!px.length) return [];
  // deterministic init: spread over the pixels sorted by luminance
  const sorted = [...px].sort((a, b) => a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11 - (b[0] * 0.3 + b[1] * 0.59 + b[2] * 0.11));
  let cents = Array.from({ length: Math.min(k, px.length) }, (_, i) => [...sorted[Math.floor(((i + 0.5) * sorted.length) / k)]] as [number, number, number]);
  const counts = new Array(cents.length).fill(0);
  for (let it = 0; it < iterations; it++) {
    const sums = cents.map(() => [0, 0, 0]); counts.fill(0);
    for (const p of px) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < cents.length; c++) { const d = (p[0] - cents[c][0]) ** 2 + (p[1] - cents[c][1]) ** 2 + (p[2] - cents[c][2]) ** 2; if (d < bd) { bd = d; bi = c; } }
      sums[bi][0] += p[0]; sums[bi][1] += p[1]; sums[bi][2] += p[2]; counts[bi]++;
    }
    cents = cents.map((c, i) => (counts[i] ? [sums[i][0] / counts[i], sums[i][1] / counts[i], sums[i][2] / counts[i]] : c) as [number, number, number]);
  }
  const vivid = (c: [number, number, number]) => { const [, s, l] = rgbToHsl(...c); return s * (1 - Math.abs(l - 0.5) * 1.6); };
  return cents.map((c, i) => ({ c, n: counts[i] })).filter((x) => x.n > 0)
    .sort((a, b) => vivid(b.c) * Math.sqrt(b.n) - vivid(a.c) * Math.sqrt(a.n)).map((x) => rgbHex(...x.c));
}

/** Fallback palette from the key (Camelot number → hue) and energy, for songs without art. */
export function paletteFromKey(camelot: string, energy = 0.6): string[] {
  const n = Number(camelot.slice(0, -1)) || 1, minor = camelot.endsWith('A');
  const h = ((n - 1) * 30 + (minor ? 200 : 20)) % 360;
  return [hslHex(h, 0.85, 0.55), hslHex((h + 40) % 360, 0.8, 0.6), hslHex((h + 180) % 360, 0.75, 0.55), hslHex((h + 300) % 360, 0.6 + 0.3 * energy, 0.5), hslHex(h, 0.4, 0.12)];
}
