// Value structure (review #7, "pink haze on pink haze") and colour identity (iter-2 review #9, "every district is
// lilac-purple"): every depth layer gets its own value range so the frame reads like the targets (a bright sky band,
// a mid-value city that sits back in its air, dark near architecture and a near-black stage), and every district
// gets its own key colour. The Grok plates were all painted lilac, so each plate is gradient-mapped onto its look's
// key ramp (`map`) once when it is cached: the painted values and texture stay, the hue becomes the district's.
// Pure math, no DOM.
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
  /** Air colour the layer sits in and how much of its chroma it takes (aerial perspective). */
  air: string;
  airK: number;
  /** Bright saturated accents (lit windows, glass, sky glow) keep this much of their own colour and value. */
  keep: number;
  /** The district's key ramp, dark → light: each pixel takes the ramp's hue at its (curved) value. */
  map?: readonly string[];
  /** How much of the key hue the painted (lilac/pink/neutral) pixels take; off-hue pixels (gold bells, red roofs,
   *  lamp glass) take a third of it so they stay themselves while sitting in the same light. */
  mapK?: number;
  /** How much of the key hue the lilac/pink ACCENTS take (sky glow, plate lanterns): 0 keeps them as painted. */
  mapAcc?: number;
};

/** Far plate (sky, horizon city, the dead god): the brightest band, pushed back. */
const FAR: Grade = { lo: 0.04, hi: 0.84, gamma: 1.3, sat: 1.1, air: '#7a5ab8', airK: 0.15, keep: 0.6, mapK: 0.85, mapAcc: 0.75 };
/** Mid plate (the city behind the actors): darker and greyer so the actor tier reads light-on-dark. */
const MID: Grade = { lo: 0.02, hi: 0.36, gamma: 1.18, sat: 0.8, air: '#3e2c66', airK: 0.28, keep: 0.65, mapK: 0.8, mapAcc: 0.6 };

/** Per-district key colours and value tweaks over the defaults (the plates were painted at very different keys).
 *  The mid plate's air is a darker, greyer step of the far air (depth separation: the far plate sits in a lighter,
 *  bluer veil, the mid city in its own darker one). */
const TWEAK: Record<DistrictKey, { far: Partial<Grade>; mid: Partial<Grade> }> = {
  // cold blue-grey dusk; the horizon glow and the bells are warm gold
  bellyard: {
    far: { map: ['#10151f', '#26324a', '#4c5e7a', '#8a96a6', '#d6b880', '#ffd080'], air: '#6a7a98', airK: 0.18 },
    mid: { map: ['#0b0e15', '#1c2432', '#344052', '#5a6270', '#8a7a62'], air: '#2a3446', hi: 0.34 },
  },
  // steel-blue night, rose glass in the cars
  kennel: {
    far: { map: ['#050a16', '#0f1f38', '#22406a', '#4a74a0', '#9cc0dc'], hi: 0.72, gamma: 1.5, sat: 1.2, air: '#3a5a90', airK: 0.2 },
    mid: { map: ['#04070f', '#0e1a2e', '#1c3150', '#34547a'], hi: 0.3, air: '#1c2c4a' },
  },
  // deep crimson under lantern warmth
  market: {
    far: { map: ['#0e0306', '#2a0a10', '#4c161c', '#743228', '#b4643c', '#ffb060'], hi: 0.62, gamma: 1.45, sat: 0.9, air: '#6a2228', airK: 0.14 },
    mid: { map: ['#100306', '#2a080e', '#4e121a', '#7a2422', '#a04a2a'], sat: 0.85, air: '#3e1016' },
  },
  // black iron and molten orange: the darkest key, the hottest light
  foundry: {
    far: { map: ['#050303', '#170b06', '#3a1a0a', '#86380e', '#e8761c', '#ffc458'], hi: 0.7, gamma: 1.5, sat: 1.15, air: '#6a2e14', airK: 0.1 },
    mid: { map: ['#040202', '#120906', '#26130a', '#482610', '#7a4418'], hi: 0.28, gamma: 1.3, sat: 0.85, air: '#2a140a' },
  },
  // the bone ferry's teal-green underground; the plate's lilac lanterns keep their colour
  ossuary: {
    far: { map: ['#020c0c', '#08221f', '#144038', '#2a6a5a', '#62a890', '#b8e6cc'], lo: 0.04, hi: 0.6, gamma: 1.05, sat: 1.0, air: '#2a6a62', mapAcc: 0 },
    mid: { map: ['#020909', '#071a19', '#11302c', '#204c44', '#3a7262'], lo: 0.03, hi: 0.42, gamma: 1.0, sat: 0.8, air: '#163a36', mapAcc: 0 },
  },
  // the one violet district, lit gold, its glass kept as jewels
  cathedral: {
    far: { map: ['#08030f', '#1a0e2e', '#342050', '#5e4080', '#a888b8', '#ffd890'], hi: 0.62, gamma: 1.4, sat: 1.05, air: '#6a48b8', airK: 0.2, keep: 0.9, mapK: 0.7, mapAcc: 0.3 },
    mid: { map: ['#07030d', '#170a28', '#2c1646', '#4a2c6a', '#6e4c7a'], hi: 0.36, air: '#2e1c54', mapK: 0.6, mapAcc: 0.2 },
  },
  // a magenta-orange sunset over the roofs
  rooftops: {
    far: { map: ['#140616', '#30102e', '#5a1e44', '#94404a', '#d87a4c', '#ffc478'], hi: 0.76, gamma: 1.4, sat: 0.95, air: '#7a2e5a', airK: 0.12 },
    mid: { map: ['#0f0414', '#260a26', '#481436', '#70223e', '#94402e'], air: '#3a1230' },
  },
  // pale dawn gold: the lightest key of the ride
  daybreak: {
    far: { map: ['#2e2634', '#5e4e5c', '#a88a78', '#ecc48a', '#ffe4a8', '#fff6dc'], lo: 0.07, hi: 0.9, gamma: 1.15, sat: 1.05, air: '#d0b48c', airK: 0.16 },
    mid: { map: ['#1c1820', '#383036', '#5c4c4a', '#8a7460', '#b4966a'], lo: 0.05, hi: 0.44, air: '#5e5048' },
  },
};

/** The play band behind the actors (band.ts): how far the backdrop there mixes toward the district's dark (value
 *  and chroma drop together). The violet cathedral, whose plates glow brightest behind the hero, is pulled down
 *  hardest; daybreak, the lightest key, keeps more of its dawn. */
export const BAND: Record<DistrictKey, { a: number }> = {
  bellyard: { a: 0.5 },
  kennel: { a: 0.46 },
  market: { a: 0.48 },
  foundry: { a: 0.42 },
  ossuary: { a: 0.48 },
  cathedral: { a: 0.6 },
  rooftops: { a: 0.48 },
  daybreak: { a: 0.4 },
};

export function gradeOf(d: DistrictKey, layer: 'far' | 'mid'): Grade {
  const base = layer === 'far' ? FAR : MID;
  return { ...base, ...(TWEAK[d]?.[layer] ?? {}) };
}

/** The brightest channel a graded wash may reach (accents are exempt). */
const GAMUT = 0.8;

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** A key ramp sampled into 64 linear RGB (0..1) steps with each step's luma. */
type Lut = { c: Float32Array; l: Float32Array };
const luts = new Map<string, Lut>();
function lutOf(map: readonly string[]): Lut {
  const key = map.join();
  let L = luts.get(key);
  if (!L) {
    const n = 64,
      c = new Float32Array(n * 3),
      l = new Float32Array(n);
    const stops = map.map(rgb);
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * (stops.length - 1);
      const a = Math.min(stops.length - 2, Math.floor(t)),
        k = t - a;
      for (let j = 0; j < 3; j++) c[i * 3 + j] = (stops[a][j] + (stops[a + 1][j] - stops[a][j]) * k) / 255;
      l[i] = luma(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]);
    }
    L = { c, l };
    luts.set(key, L);
  }
  return L;
}

/** How "painted lilac" a colour is: 1 for the plates' violet-to-pink hues (and for near-greys), 0 for real off-hue
 *  colour (gold, orange, red roofs, teal), so the key map recolours the wash and spares the accents of other hues. */
function lilac(r: number, g: number, b: number): number {
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    d = mx - mn;
  const S = mx > 0 ? d / mx : 0;
  const grey = 1 - Math.min(1, S / 0.16);
  if (d <= 0) return 1;
  let h: number;
  if (mx === r) h = (((g - b) / d) % 6) * 60;
  else if (mx === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  if (h < 0) h += 360;
  // 250..340 full, fading out over 30 degrees each side (wrapping through red)
  const dist = h >= 250 && h <= 340 ? 0 : h > 340 ? h - 340 : h < 250 && h > 160 ? 250 - h : h + 20;
  const band = Math.max(0, 1 - dist / 30);
  return Math.max(grey, band);
}

/** One colour through a grade (0..255 channels), written into `out`. */
export function gradeRGB(r: number, g: number, b: number, G: Grade, air: RGB = rgb(G.air), out: RGB = [0, 0, 0]): RGB {
  const R = r / 255,
    Gc = g / 255,
    B = b / 255;
  const L = luma(R, Gc, B);
  const mx = Math.max(R, Gc, B),
    mn = Math.min(R, Gc, B);
  const S = mx > 0 ? (mx - mn) / mx : 0;
  const pL = Math.pow(L, G.gamma);
  // accents: bright and saturated (lamps, glass, the sky's glow) keep their own colour
  let acc = Math.max(0, Math.min(1, (S - 0.35) * 2.5)) * Math.max(0, Math.min(1, (mx - 0.55) * 3)) * G.keep;
  const Lt = G.lo + (G.hi - G.lo) * pL;
  // desaturate toward the luma, then pull the chroma toward the air colour
  const aL = luma(air[0] / 255, air[1] / 255, air[2] / 255) || 1e-3;
  let cr = L + (R - L) * G.sat,
    cg = L + (Gc - L) * G.sat,
    cb = L + (B - L) * G.sat;
  cr += ((air[0] / 255 / aL) * L - cr) * G.airK;
  cg += ((air[1] / 255 / aL) * L - cg) * G.airK;
  cb += ((air[2] / 255 / aL) * L - cb) * G.airK;
  // the district key: the ramp's hue at this value, at the pixel's own luma
  let ar = R * 0.92,
    ag = Gc * 0.92,
    ab = B * 0.92;
  if (G.map && G.mapK) {
    const lut = lutOf(G.map);
    const i = Math.max(0, Math.min(63, Math.round(pL * 63)));
    const mr = lut.c[i * 3],
      mg = lut.c[i * 3 + 1],
      mb = lut.c[i * 3 + 2],
      ml = lut.l[i] || 1e-3;
    const lil = lilac(R, Gc, B);
    const w = G.mapK * (0.33 + 0.67 * lil);
    const cl0 = luma(cr, cg, cb);
    cr += ((mr * cl0) / ml - cr) * w;
    cg += ((mg * cl0) / ml - cg) * w;
    cb += ((mb * cl0) / ml - cb) * w;
    // lilac accents (sky glow, painted lanterns) take the key too, at their own brightness
    const wa = (G.mapAcc ?? 0) * lil;
    if (wa > 0 && acc > 0) {
      const al = L * 0.92;
      ar += ((mr * al) / ml - ar) * wa;
      ag += ((mg * al) / ml - ag) * wa;
      ab += ((mb * al) / ml - ab) * wa;
      // a remapped accent keeps less of its painted value (it is now part of the sky, not a lamp)
      acc *= 1 - 0.4 * wa;
    }
  }
  // rescale to the target luma (hue kept)
  const cl = luma(cr, cg, cb);
  const k = cl > 1e-4 ? Lt / cl : 0;
  cr = cl > 1e-4 ? cr * k : Lt;
  cg = cl > 1e-4 ? cg * k : Lt;
  cb = cl > 1e-4 ? cb * k : Lt;
  // keep it in gamut by giving up chroma, not hue: a luma-matched red or magenta key would otherwise clip to neon
  const top = Math.max(cr, cg, cb);
  if (top > GAMUT && top > Lt) {
    const f = Math.max(0, (GAMUT - Lt) / (top - Lt));
    cr = Lt + (cr - Lt) * f;
    cg = Lt + (cg - Lt) * f;
    cb = Lt + (cb - Lt) * f;
  }
  // accents blend back toward their (painted or keyed) colour, a little dimmed
  out[0] = Math.round(255 * Math.max(0, Math.min(1, cr + (ar - cr) * acc)));
  out[1] = Math.round(255 * Math.max(0, Math.min(1, cg + (ag - cg) * acc)));
  out[2] = Math.round(255 * Math.max(0, Math.min(1, cb + (ab - cb) * acc)));
  return out;
}

/** Regrade RGBA pixels in place (alpha untouched; fully transparent pixels skipped). */
export function gradePixels(d: Uint8ClampedArray, G: Grade) {
  const air = rgb(G.air);
  const o: RGB = [0, 0, 0];
  // the plates are palette-quantised (64-96 colours, a few more from lossy WebP), so grade each colour once
  const memo = new Map<number, number>();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    let v = memo.get(c);
    if (v === undefined) {
      gradeRGB(d[i], d[i + 1], d[i + 2], G, air, o);
      v = (o[0] << 16) | (o[1] << 8) | o[2];
      memo.set(c, v);
    }
    d[i] = (v >> 16) & 255;
    d[i + 1] = (v >> 8) & 255;
    d[i + 2] = v & 255;
  }
}
