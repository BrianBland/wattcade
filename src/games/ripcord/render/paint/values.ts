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
  /** Red belongs to the hero, blood and danger: saturated reds in a plate (painted neon, lanterns) turn to this hue
   *  (degrees) by `redK`, keeping their value and saturation. Unset (the Heart) keeps them red. */
  redTo?: number;
  redK?: number;
};

/** Far plate (sky, horizon city, the dead god): the brightest band, pushed back. */
const FAR: Grade = { lo: 0.05, hi: 0.8, gamma: 1.08, sat: 1.05, air: '#7a5ab8', airK: 0.15, keep: 0.7, mapK: 0.62, mapAcc: 0.35 };
/** Mid plate (the city behind the actors): darker and greyer so the actor tier reads light-on-dark. */
const MID: Grade = { lo: 0.02, hi: 0.46, gamma: 1.05, sat: 0.9, air: '#3e2c66', airK: 0.22, keep: 0.85, mapK: 0.55, mapAcc: 0.2 };

/** Per-district key colours and value tweaks over the defaults (the plates were painted at very different keys).
 *  The mid plate's air is a darker, greyer step of the far air (depth separation: the far plate sits in a lighter,
 *  bluer veil, the mid city in its own darker one). */
const TWEAK: Record<DistrictKey, { far: Partial<Grade>; mid: Partial<Grade> }> = {
  // Antenna Roofs: teal rain; sodium windows and amber signs keep their warmth
  bellyard: {
    far: { map: ['#040b0e', '#0e2228', '#1e4448', '#3e6e6c', '#7aa49a', '#c4dcc8'], air: '#3c7874', airK: 0.2, redTo: 36, redK: 0.9 },
    mid: { map: ['#040a0c', '#0c1c20', '#173236', '#2a4c4c', '#4a6c64'], air: '#14302f', redTo: 36, redK: 0.9 },
  },
  // Maglev Kennels: steel-blue night, cyan signal lamps
  kennel: {
    far: { map: ['#050a16', '#0f1f38', '#22406a', '#4a74a0', '#9cc0dc'], sat: 1.2, air: '#3a5a90', airK: 0.2, redTo: 195, redK: 0.9 },
    mid: { map: ['#04070f', '#0e1a2e', '#1c3150', '#34547a'], air: '#1c2c4a', redTo: 195, redK: 0.9 },
  },
  // Night Market: wine-red haze over the stacked walkways (painted reds stay warm, toward vermilion)
  market: {
    far: { map: ['#0c0405', '#260c0e', '#4c181a', '#802e28', '#c46a4a', '#ffc49a'], sat: 0.95, air: '#5c2422', airK: 0.16, redTo: 14, redK: 0.6 },
    mid: { map: ['#0c0405', '#220a0c', '#3e1416', '#602422', '#8a463c'], sat: 0.9, air: '#301012', redTo: 14, redK: 0.6 },
  },
  // Bone Foundry: black iron and sodium orange, the darkest key and the hottest light
  foundry: {
    far: { map: ['#050303', '#170c06', '#3a1c0a', '#86400e', '#e8801c', '#ffc458'], sat: 1.15, air: '#6a3414', airK: 0.1, redTo: 30, redK: 0.9 },
    mid: { map: ['#040202', '#120906', '#26140a', '#482a10', '#7a4a18'], sat: 0.85, air: '#2a160a', redTo: 30, redK: 0.9 },
  },
  // Scrapyard: violet floodlight on near-black junk
  ossuary: {
    far: { map: ['#05040c', '#120d26', '#281c50', '#4a3688', '#8068c4', '#cabcf0'], sat: 0.95, air: '#4c3c8c', airK: 0.18, redTo: 275, redK: 0.85 },
    mid: { map: ['#05040a', '#110c20', '#20183c', '#362a60', '#544488'], sat: 0.95, air: '#1c1538', redTo: 275, redK: 0.85 },
  },
  // The Heart: violet shadows rising to crimson flesh-light in the god's chest (MJ 17); the one district that may
  // carry red, so its altar glow keeps its own colour
  cathedral: {
    far: { map: ['#07020c', '#1c0828', '#3a0e40', '#62184e', '#a2385e', '#eea0b0'], mapK: 0.5, lo: 0.03, hi: 0.82, gamma: 1.35, sat: 1.05, air: '#5a2068', airK: 0.16, keep: 0.9 },
    mid: { map: ['#08020a', '#1e0718', '#380c28', '#561638', '#7e2c4c'], air: '#2a0c30', keep: 0.95 },
  },
  // Daybreak: a pale smog dawn, the lightest key of the ride
  daybreak: {
    far: { map: ['#2a2434', '#58485a', '#a07a7a', '#e0b08a', '#ffd8a8', '#fff4e0'], lo: 0.07, hi: 0.9, gamma: 1.15, sat: 1.0, air: '#b4b0a0', airK: 0.16, redTo: 36, redK: 0.9 },
    mid: { map: ['#181a20', '#2c3036', '#484c4e', '#6e6e66', '#948e7a'], lo: 0.05, hi: 0.44, air: '#4a4c4c', redTo: 36, redK: 0.9 },
  },
};

/** The play band behind the actors (band.ts): how far the backdrop there mixes toward the district's dark (value
 *  and chroma drop together). The Heart, whose back wall glows behind the hero, is pulled down hardest; daybreak,
 *  the lightest key, keeps more of its dawn. A light hand everywhere (it was 0.4–0.6): the concept art stands a dark
 *  figure with a lit rim against lit, coloured air, and half a coat of black took exactly that air away. */
export const BAND: Record<DistrictKey, { a: number }> = {
  bellyard: { a: 0.28 },
  kennel: { a: 0.28 },
  market: { a: 0.3 },
  foundry: { a: 0.28 },
  ossuary: { a: 0.28 },
  cathedral: { a: 0.32 },
  daybreak: { a: 0.27 },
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

/** Turn a saturated red (hue 335..25 degrees) toward hue `to` by k (0..1) at the same value and saturation; other
 *  colours pass through. Channels 0..1, written into `o`. Pure. */
export function shiftRed(r: number, g: number, b: number, to: number, k: number, o: [number, number, number]) {
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    d = mx - mn;
  o[0] = r;
  o[1] = g;
  o[2] = b;
  if (d <= 0 || mx <= 0) return o;
  const S = d / mx;
  let h: number;
  if (mx === r) h = (((g - b) / d) % 6) * 60;
  else if (mx === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  if (h < 0) h += 360;
  const off = h >= 180 ? h - 360 : h; // -180..180, red at 0
  if (off < -25 || off > 25) return o;
  const w = k * Math.min(1, (25 - Math.abs(off)) / 10) * Math.min(1, (S - 0.2) / 0.25);
  if (w <= 0) return o;
  let dh = to - h;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const H = (((h + dh * w) % 360) + 360) % 360;
  // HSV back to RGB at the same value and saturation
  const c = mx * S,
    x = c * (1 - Math.abs(((H / 60) % 2) - 1)),
    m = mx - c;
  const [a, bb, cc] = H < 60 ? [c, x, 0] : H < 120 ? [x, c, 0] : H < 180 ? [0, c, x] : H < 240 ? [0, x, c] : H < 300 ? [x, 0, c] : [c, 0, x];
  o[0] = a + m;
  o[1] = bb + m;
  o[2] = cc + m;
  return o;
}

const red3: [number, number, number] = [0, 0, 0];
/** One colour through a grade (0..255 channels), written into `out`. */
export function gradeRGB(r: number, g: number, b: number, G: Grade, air: RGB = rgb(G.air), out: RGB = [0, 0, 0]): RGB {
  let R = r / 255,
    Gc = g / 255,
    B = b / 255;
  if (G.redTo !== undefined && G.redK) {
    shiftRed(R, Gc, B, G.redTo, G.redK, red3);
    R = red3[0];
    Gc = red3[1];
    B = red3[2];
  }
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
