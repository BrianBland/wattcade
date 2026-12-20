import type { Soul } from '../sim/types';
import { colors, ink, ivory, rune } from './art';
import { PX } from './run/tune';
import { colorOf, deviceScale, releaseSigils, sigilSprite, soulsOf, type Rune, type SigilCrop } from './sigils';

// Pixel art for the deck (the reel cabinet, plaques, bulbs, medallion, effort strip), cyber-metal since v4. Everything is
// drawn with integer rects into small low-resolution canvases at `DECK_PX` CSS px per art pixel and scaled up
// nearest-neighbour. Since v6 that is the world stage's own `PX` (v5b moved the stage to 2 and left the deck at a
// chunkier 3), and the HUD snaps each band's origin to the stage's grid, so the deck and the world share one pixel. The rune sprites are made once per size from the vector runes: supersampled, cut to a
// hard alpha, snapped to a three-tone ramp per soul, lit from the top left and outlined in ink.

type G = CanvasRenderingContext2D;
export const DECK_PX = PX;

/** v4 cyber-metal ramps: gunmetal plate and bare steel trim (the soul colours and hazard yellow carry the colour). Dark → light. */
export const IRON = ['#07090d', '#0d1117', '#151b24', '#1f2733', '#2c3746', '#3f4d60'] as const;
export const STEEL = ['#1a1f27', '#38414f', '#7b8798', '#c3ccd8', '#eef2f7'] as const;
/** Hazard yellow: warnings, the toll, the paddle prompt (never a soul). */
export const HAZARD = '#ffc21a';
/** Controller face-button colours (shell padModel.FACE_COLOR), by socket Y, Z, A, B. */
export const BUTTON = ['#23aee0', '#f0602e', '#3cc062', '#e23ca4'] as const;

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function mix(a: string, b: string, k: number) {
  const A = hex(a),
    B = hex(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join('');
}

/* ------------------------------------------------------------------ canvases */

/**
 * A low-resolution layer: draw in art px, then blit nearest-neighbour. Null without a DOM. `ss`
 * supersamples it: the canvas holds `ss` fine pixels per art pixel and the context is scaled, so
 * whole-art-px drawing looks the same while a moving sprite can step by 1/ss art px (the reel drums:
 * the slowest crawl still moves every frame).
 */
export class PixelLayer {
  c: HTMLCanvasElement | null = null;
  g: G | null = null;
  w = 0;
  h = 0;
  ss = 1;
  ensure(w: number, h: number, ss = 1): G | null {
    if (typeof document === 'undefined') return null;
    w = Math.max(1, Math.ceil(w));
    h = Math.max(1, Math.ceil(h));
    if (!this.c) {
      this.c = document.createElement('canvas');
      this.g = this.c.getContext('2d');
    }
    if (!this.g) return null;
    if (this.c.width !== w * ss || this.c.height !== h * ss) {
      this.c.width = w * ss;
      this.c.height = h * ss;
    }
    this.w = w;
    this.h = h;
    this.ss = ss;
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.globalAlpha = 1;
    this.g.globalCompositeOperation = 'source-over';
    this.g.imageSmoothingEnabled = false;
    this.g.clearRect(0, 0, w * ss, h * ss);
    this.g.setTransform(ss, 0, 0, ss, 0, 0);
    return this.g;
  }
  /** Draw the layer onto `g` covering (x, y, w, h) in g's units, crisp. */
  blit(g: G, x: number, y: number, w: number, h: number) {
    if (!this.c) return;
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.c, x, y, w, h);
    g.imageSmoothingEnabled = smooth;
  }
  release() {
    if (this.c) {
      this.c.width = 0;
      this.c.height = 0;
    }
    this.c = null;
    this.g = null;
  }
}

/* ------------------------------------------------------------------ raster kit */

export function px(g: G, x: number, y: number, w: number, h: number, c: string) {
  if (w <= 0 || h <= 0) return;
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}
/** A raised plate: dark outline, light top/left edge, dark bottom/right edge, flat face. */
export function plate(g: G, x: number, y: number, w: number, h: number, face: string, light: string, dark: string, line = IRON[0]) {
  px(g, x, y, w, h, line);
  px(g, x + 1, y + 1, w - 2, h - 2, dark);
  px(g, x + 1, y + 1, w - 3, h - 3, light);
  px(g, x + 2, y + 2, w - 4, h - 4, face);
}
/** A sunken well: dark top/left, light bottom/right. */
export function well(g: G, x: number, y: number, w: number, h: number, face: string, light: string, dark: string) {
  px(g, x, y, w, h, light);
  px(g, x, y, w - 1, h - 1, dark);
  px(g, x + 1, y + 1, w - 2, h - 2, face);
}
export function rivet(g: G, x: number, y: number) {
  px(g, x, y, 2, 2, STEEL[1]);
  px(g, x, y, 1, 1, STEEL[3]);
}
/** A 2 × 2 bulb: off (dim amber) or lit in `c` with a hot pixel. */
export function bulb(g: G, x: number, y: number, lit: boolean, c: string = STEEL[3]) {
  if (!lit) {
    px(g, x, y, 2, 2, '#1c2430');
    px(g, x, y, 1, 1, '#34404f');
    return;
  }
  px(g, x - 1, y, 4, 2, mix(c, IRON[1], 0.55));
  px(g, x, y - 1, 2, 4, mix(c, IRON[1], 0.55));
  px(g, x, y, 2, 2, c);
  px(g, x, y, 1, 1, ivory);
}
/** A pixel ring (filled circle outline) of radius r around (cx, cy). */
export function ring(g: G, cx: number, cy: number, r: number, c: string, thick = 1) {
  g.fillStyle = c;
  const r2o = (r + 0.5) ** 2,
    r2i = (r - thick + 0.5) ** 2;
  for (let y = -r - 1; y <= r + 1; y++)
    for (let x = -r - 1; x <= r + 1; x++) {
      const d = x * x + y * y;
      if (d <= r2o && d > r2i) g.fillRect(Math.round(cx + x), Math.round(cy + y), 1, 1);
    }
}
export function dot(g: G, cx: number, cy: number, r: number, c: string) {
  g.fillStyle = c;
  const r2 = (r + 0.5) ** 2;
  for (let y = -r; y <= r; y++)
    for (let x = -r; x <= r; x++) if (x * x + y * y <= r2) g.fillRect(Math.round(cx + x), Math.round(cy + y), 1, 1);
}

/* ------------------------------------------------------------------ rune sprites */

export type RuneVariant = 'normal' | 'flash' | 'dead';
const sprites = new Map<string, HTMLCanvasElement>();

/** The rune's ramp: shadow, body, light (a compound's lead parent). */
export function ramp(s: Rune): [string, string, string] {
  const c = colorOf(s);
  return [mix(c, ink, 0.48), c, mix(c, ivory, 0.55)];
}

/** Fine (device) px per art px of a pixel layer's context: what `runeSprite`'s `res` wants. */
export const resOf = deviceScale;

/**
 * A sprite of a rune to draw `size` × `size` art px (null without a DOM): its hi-res bold sigil (render/sigils.ts),
 * rendered at `size * res` device px, once the atlas has loaded, else the vector rune snapped to `size` art px (a
 * compound falls back to its lead parent). Draw it at `size` art px with smoothing on (`drawRune`). `flash` washes
 * it ivory (the landing flash); `dead` cold iron (a burnt-out socket).
 */
export function runeSprite(r: Rune, size: number, variant: RuneVariant = 'normal', res = 1, crop: SigilCrop = 'disc'): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const sigil = sigilSprite(r, size * res, variant, 'bold', crop);
  if (sigil) return sigil;
  const soul = soulsOf(r)[0];
  size = Math.max(6, Math.round(size));
  const key = soul + ':' + size + ':' + variant;
  const hit = sprites.get(key);
  if (hit) return hit;
  const inner = size - 2;
  // Supersample the vector rune, then box it down to the sprite's interior.
  const big = document.createElement('canvas');
  big.width = big.height = inner * 6;
  const bg = big.getContext('2d')!;
  rune(bg, soul, inner * 3, inner * 3, inner * 3 * 0.96);
  const small = document.createElement('canvas');
  small.width = small.height = inner;
  const sg = small.getContext('2d')!;
  sg.imageSmoothingEnabled = true;
  sg.imageSmoothingQuality = 'high';
  sg.drawImage(big, 0, 0, inner, inner);
  const src = sg.getImageData(0, 0, inner, inner).data;
  const [shade, body, light] = ramp(soul);
  const palette = [hex(ink), hex(colors[soul]), hex(ivory)];
  // 0 empty, 1 ink detail, 2 body, 3 ivory detail.
  const cell = new Uint8Array(size * size);
  for (let y = 0; y < inner; y++)
    for (let x = 0; x < inner; x++) {
      const i = (y * inner + x) * 4;
      if (src[i + 3] < 110) continue;
      let best = 0,
        bd = Infinity;
      palette.forEach((p, k) => {
        const d = (src[i] - p[0]) ** 2 + (src[i + 1] - p[1]) ** 2 + (src[i + 2] - p[2]) ** 2;
        if (d < bd) {
          bd = d;
          best = k;
        }
      });
      cell[(y + 1) * size + x + 1] = best === 0 ? 1 : best === 1 ? 2 : 3;
    }
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : cell[y * size + x]);
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const og = out.getContext('2d')!;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const v = at(x, y);
      let c: string | null = null;
      if (!v) {
        // Ink outline around the silhouette.
        if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) c = ink;
      } else if (variant === 'flash') c = v === 1 ? mix(ivory, colors[soul], 0.3) : ivory;
      else if (variant === 'dead') c = v === 1 ? ink : v === 3 ? '#6a6f7a' : '#3a3e48';
      else if (v === 1) c = ink;
      else if (v === 3) c = ivory;
      else if (!at(x, y - 1) || !at(x - 1, y)) c = light; // lit from the top left
      else if (!at(x, y + 1) || !at(x + 1, y)) c = shade;
      else c = body;
      if (c) {
        og.fillStyle = c;
        og.fillRect(x, y, 1, 1);
      }
    }
  if (sprites.size > 64) sprites.clear();
  sprites.set(key, out);
  return out;
}

/** Draw a rune `size` art px square at (x, y) in a pixel layer, crisp at the layer's fine pixels (smoothing on for the
 *  scaled hi-res sigil, whatever the layer's setting). `crop: 'screen'` for a socket that draws its own rim. */
export function drawRune(g: G, r: Rune, x: number, y: number, size: number, o: { variant?: RuneVariant; crop?: SigilCrop } = {}) {
  const sprite = runeSprite(r, size, o.variant, resOf(g), o.crop);
  if (!sprite) return;
  const smooth = g.imageSmoothingEnabled;
  g.imageSmoothingEnabled = true;
  g.drawImage(sprite, x, y, size, size);
  g.imageSmoothingEnabled = smooth;
}

export function releaseSprites() {
  for (const c of sprites.values()) c.width = c.height = 0;
  sprites.clear();
  releaseSigils();
}
