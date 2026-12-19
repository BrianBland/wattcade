// Value structure (review #7, "pink haze on pink haze"): every depth layer gets its own value range so the frame
// reads like the targets: a bright sky band, a mid-value city that sits back in cool air, dark near architecture and a
// near-black stage the actors read against. Plates are regraded once when they are cached; pure math, no DOM.
import type { DistrictKey } from './palette';
import { rgb, type RGB } from './kit';

export type Grade = {
  /** Output luma for input luma 0 and 1 (0..1); the plate's tones are remapped into [lo, hi]. */
  lo: number;
  hi: number;
  /** Curve on the input luma before the remap (>1 pushes midtones down). */
  gamma: number;
  /** Saturation kept (0 grey .. 1 as painted, > 1 richer). */
  sat: number;
  /** Air colour the layer sits in and how much of its chroma it takes (aerial perspective, less pink). */
  air: string;
  airK: number;
  /** Bright saturated accents (lit windows, glass, sky glow) keep this much of their own colour and value. */
  keep: number;
};

/** Far plate (sky, horizon city, the dead god): the brightest band, cooled and pushed back. */
const FAR: Grade = { lo: 0.04, hi: 0.84, gamma: 1.3, sat: 1.1, air: '#7a5ab8', airK: 0.15, keep: 0.6 };
/** Mid plate (the city behind the actors): darker and greyer so the actor tier reads light-on-dark. */
const MID: Grade = { lo: 0.02, hi: 0.36, gamma: 1.18, sat: 0.8, air: '#3e2c66', airK: 0.28, keep: 0.65 };

/** Per-district tweaks over the defaults (the plates were painted at very different keys). */
const TWEAK: Partial<Record<DistrictKey, { far?: Partial<Grade>; mid?: Partial<Grade> }>> = {
  // the train plate is a pale lavender wash: bring it right down so the cars and the god read against the sky
  kennel: { far: { hi: 0.76, gamma: 1.5, sat: 1.3, air: '#6a48c0', airK: 0.18 }, mid: { hi: 0.3, air: '#2e2e66' } },
  // the ferry cave is the indoor key: lift its shadows a touch so the bone walls keep some modelling
  ossuary: { far: { lo: 0.04, hi: 0.6, gamma: 1.05, sat: 0.9, air: '#5a5ab8' }, mid: { lo: 0.03, hi: 0.42, gamma: 1.0, sat: 0.75, air: '#33306e' } },
  cathedral: { far: { hi: 0.66, gamma: 1.35, sat: 1.25, air: '#7a48c8', airK: 0.2, keep: 0.9 }, mid: { hi: 0.36, air: '#3a2468' } },
  market: { far: { sat: 1, air: '#8a5aa8' }, mid: { sat: 0.7, air: '#4a2648' } },
  foundry: { far: { sat: 1, air: '#a0604a', airK: 0.1 }, mid: { sat: 0.75, air: '#4a2622' } },
  daybreak: { far: { lo: 0.06, hi: 0.9, air: '#b0a0c8' }, mid: { lo: 0.04, hi: 0.44, air: '#5a4a78' } },
};

export function gradeOf(d: DistrictKey, layer: 'far' | 'mid'): Grade {
  const base = layer === 'far' ? FAR : MID;
  return { ...base, ...(TWEAK[d]?.[layer] ?? {}) };
}

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** One colour through a grade (0..255 channels), written into `out`. */
export function gradeRGB(r: number, g: number, b: number, G: Grade, air: RGB = rgb(G.air), out: RGB = [0, 0, 0]): RGB {
  const R = r / 255,
    Gc = g / 255,
    B = b / 255;
  const L = luma(R, Gc, B);
  const mx = Math.max(R, Gc, B),
    mn = Math.min(R, Gc, B);
  const S = mx > 0 ? (mx - mn) / mx : 0;
  // accents: bright and saturated (lamps, glass, the sky's glow) keep their own colour
  const acc = Math.max(0, Math.min(1, (S - 0.35) * 2.5)) * Math.max(0, Math.min(1, (mx - 0.55) * 3)) * G.keep;
  const Lt = G.lo + (G.hi - G.lo) * Math.pow(L, G.gamma);
  // desaturate toward the luma, then pull the chroma toward the air colour
  const aL = luma(air[0] / 255, air[1] / 255, air[2] / 255) || 1e-3;
  let cr = L + (R - L) * G.sat,
    cg = L + (Gc - L) * G.sat,
    cb = L + (B - L) * G.sat;
  cr += ((air[0] / 255 / aL) * L - cr) * G.airK;
  cg += ((air[1] / 255 / aL) * L - cg) * G.airK;
  cb += ((air[2] / 255 / aL) * L - cb) * G.airK;
  // rescale to the target luma (hue kept)
  const cl = luma(cr, cg, cb);
  const k = cl > 1e-4 ? Lt / cl : 0;
  cr = cl > 1e-4 ? cr * k : Lt;
  cg = cl > 1e-4 ? cg * k : Lt;
  cb = cl > 1e-4 ? cb * k : Lt;
  // accents blend back toward their painted colour, a little dimmed
  out[0] = Math.round(255 * Math.max(0, Math.min(1, cr + (R * 0.92 - cr) * acc)));
  out[1] = Math.round(255 * Math.max(0, Math.min(1, cg + (Gc * 0.92 - cg) * acc)));
  out[2] = Math.round(255 * Math.max(0, Math.min(1, cb + (B * 0.92 - cb) * acc)));
  return out;
}

/** Regrade RGBA pixels in place (alpha untouched; fully transparent pixels skipped). */
export function gradePixels(d: Uint8ClampedArray, G: Grade) {
  const air = rgb(G.air);
  const o: RGB = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    gradeRGB(d[i], d[i + 1], d[i + 2], G, air, o);
    d[i] = o[0];
    d[i + 1] = o[1];
    d[i + 2] = o[2];
  }
}
