// Tile textures: the Grok tile atlas gradient-mapped onto each district's ramps (stone, moss, trim, wood) with an
// ordered dither, so one shipped atlas serves every district. Procedural brick when the atlas has not loaded.
import { MANIFEST, art, type TileName } from './art';
import type { Look } from './palette';
import { CanvasCache, bayer, ctx2d, makeCanvas, ramp, release, rgb, rng, type Canvas, type G } from './kit';

export type Family = 'stone' | 'moss' | 'trim' | 'wood';
const FAMILY: Record<TileName, Family> = {
  plate: 'stone',
  diamond: 'trim',
  hazard: 'stone',
  pipes: 'trim',
  concrete: 'stone',
  corrugated: 'stone',
  bone: 'stone',
  vertebrae: 'trim',
  veins: 'moss',
  membrane: 'moss',
  neontile: 'stone',
  mesh: 'trim',
};
/** Tiles whose bright saturated pixels keep a light of their own (neon grout, glowing veins, hazard paint):
 *  those pixels take the district's hot ramp instead of its stone. */
const GLOW: Partial<Record<TileName, true>> = { neontile: true, veins: true, hazard: true };

const cache = new CanvasCache(96);
const HAZARD: Array<[number, number, number]> = [
  [74, 52, 14],
  [138, 98, 22],
  [196, 148, 34],
];

// The atlas read back once on a CPU-backed scratch canvas: per-tile getImageData on a GPU canvas stalls (badly on
// iPad), so every recolour slices this array instead.
let atlasPx: { src: HTMLImageElement; data: Uint8ClampedArray; w: number } | null = null;
function atlasPixels(src: HTMLImageElement) {
  if (atlasPx && atlasPx.src === src) return atlasPx;
  const c = makeCanvas(src.naturalWidth || src.width, src.naturalHeight || src.height);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(src, 0, 0);
  atlasPx = { src, data: g.getImageData(0, 0, c.width, c.height).data, w: c.width };
  release(c);
  return atlasPx;
}

function ramps(look: Look, dim = 0): Record<Family, Array<[number, number, number]>> {
  const ab = rgb(look.abyss);
  const ext = (r: readonly string[], n: number) => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * (r.length - 1);
      const a = Math.floor(t),
        b = Math.min(r.length - 1, a + 1);
      out.push(ramp(r[a], r[b], 11)[Math.round((t - a) * 10)]);
    }
    return out.map((c) => {
      const v = rgb(c);
      return [v[0] + (ab[0] - v[0]) * dim, v[1] + (ab[1] - v[1]) * dim, v[2] + (ab[2] - v[2]) * dim].map(Math.round) as [number, number, number];
    });
  };
  return {
    stone: ext(look.stone, 8),
    moss: ext(look.moss, 6),
    trim: ext(look.trim, 7),
    wood: ext([look.wood[0], look.wood[1], look.wood[2], look.trim[1]], 7),
  };
}

function hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, mx ? d / mx : 0, mx / 255];
}

/** The tile recoloured for a district (TILE x TILE art px). `lift` shifts it lighter (+) or darker (-) by ramp steps;
 *  `dim` (0..1) pulls the whole ramp toward the abyss instead, which darkens a face without clamping its texture flat. */
export function tile(look: Look, name: TileName, lift = 0, dim = 0): Canvas {
  const key = look.key + name + lift + '|' + dim;
  const hit = cache.get(key);
  if (hit) return hit;
  const S = MANIFEST.tiles.size;
  const c = makeCanvas(S, S),
    g = ctx2d(c);
  const atlas = art('tiles');
  if (!atlas) {
    procBrick(g, look, S);
    return c; // not cached: the real tile replaces it once the atlas decodes
  }
  const [sx, sy] = MANIFEST.tiles.rects[name];
  const A = atlasPixels(atlas);
  const id = g.createImageData(S, S);
  const d = id.data;
  for (let y = 0; y < S; y++) d.set(A.data.subarray(((sy + y) * A.w + sx) * 4, ((sy + y) * A.w + sx + S) * 4), y * S * 4);
  const R = ramps(look, dim);
  const fam = FAMILY[name];
  const hot = look.hot ? look.hot.map(rgb) : look.glass.slice(0, 1).map(rgb);
  // normalise luminance over the tile so every district uses its whole ramp
  let lo = 1,
    hi = 0;
  const lum = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) {
    const l = (0.3 * d[i * 4] + 0.55 * d[i * 4 + 1] + 0.15 * d[i * 4 + 2]) / 255;
    lum[i] = l;
    if (l < lo) lo = l;
    if (l > hi) hi = l;
  }
  const span = Math.max(0.05, hi - lo);
  for (let i = 0; i < S * S; i++) {
    const r = d[i * 4],
      gg = d[i * 4 + 1],
      b = d[i * 4 + 2];
    const [h, s] = hsv(r, gg, b);
    let f: Family = fam;
    // only real moss keeps its own ramp; warm specks in the stone stay stone
    if (fam === 'stone' && s > 0.3 && h >= 60 && h < 170) f = 'moss';
    const x0 = i % S,
      y0 = (i / S) | 0;
    if (GLOW[name] && s > 0.45 && Math.max(r, gg, b) > 120 && hot) {
      // a lit pixel: the district's neon (hazard paint stays a dull warning yellow-orange under the grime)
      const hv = name === 'hazard' ? HAZARD : hot;
      const k = Math.max(0, Math.min(hv.length - 1, Math.round(((lum[i] - lo) / span) * (hv.length - 1) + (bayer(x0, y0) - 0.5) * 0.5 - (dim > 0 ? 1 : 0))));
      [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]] = hv[k];
      d[i * 4 + 3] = 255;
      continue;
    }
    const ramp = R[f];
    const x = i % S,
      y = (i / S) | 0;
    const t = (lum[i] - lo) / span;
    const v = t * (ramp.length - 1) + (bayer(x, y) - 0.5) * 0.55 + lift;
    const k = Math.max(0, Math.min(ramp.length - 1, Math.round(v)));
    const [cr, cg, cb] = ramp[k];
    d[i * 4] = cr;
    d[i * 4 + 1] = cg;
    d[i * 4 + 2] = cb;
    d[i * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  return cache.set(key, c);
}

function procBrick(g: G, look: Look, S: number) {
  const r = rng(7);
  g.fillStyle = look.stone[1];
  g.fillRect(0, 0, S, S);
  const bh = 6,
    bw = 12;
  for (let y = 0, row = 0; y < S; y += bh, row++)
    for (let x = row % 2 ? -bw / 2 : 0; x < S; x += bw) {
      g.fillStyle = look.stone[2 + Math.floor(r() * 2)];
      g.fillRect(x + 1, y + 1, bw - 1, bh - 1);
      g.fillStyle = look.stone[4];
      g.fillRect(x + 1, y + 1, bw - 2, 1);
    }
}

const patterns = new WeakMap<Canvas, CanvasPattern>();
/** A repeating pattern for a tile canvas, aligned so tile (0,0) sits at art px (ax, ay) of the target. */
export function tilePattern(g: G, t: Canvas, ax = 0, ay = 0): CanvasPattern | string {
  let p = patterns.get(t);
  if (!p) {
    const np = g.createPattern(t, 'repeat');
    if (!np) return '#000';
    p = np;
    patterns.set(t, p);
  }
  if (typeof DOMMatrix !== 'undefined' && p.setTransform) p.setTransform(new DOMMatrix([1, 0, 0, 1, ax, ay]));
  return p;
}

export function clearTiles() {
  cache.clear();
  atlasPx = null;
}
