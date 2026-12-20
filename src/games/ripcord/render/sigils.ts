// RIPCORD soul sigils, hi-res since v5 (Hi-res Icons). One atlas (`sigils/sigils.webp`, tools/ripcord-art/sigils.py from
// the rider's mj/10 sheet) holds the four souls and the four compounds in two tiers of CELL px cells:
// - `detail`: the MJ socket itself (riveted bezel, painted subject, glow), graded to the soul colour rule;
// - `bold`: the same bezel squeezed thinner around one bold glyph designed for reel size (Maw an open jaw, not a coin).
// `sigilSprite` scales a cell smoothly to the device pixels a socket, a card or a badge needs (no palette snap, no
// box-filtered pixel art), so it is crisp at any DPR. Below `boldBelow` CSS px the bold tier reads at 2–3 m.
// Colour rule: Maw amber, Blood crimson, Volt cyan, Siren violet; a compound wears its two parents. Renderer-only
// (canvas); the pure colour and tier helpers are safe anywhere.
import sigilUrl from './sigils/sigils.webp';
import meta from './sigils/sigils.json';
import type { Compound, Rune, Soul } from '../sim/types';
import { COMPOUND_LIST, OPPOSITE, PARENTS, isCompound } from '../sim/souls';
import { colors, ivory } from './art';

export type { Compound, Rune };
export { OPPOSITE, PARENTS, isCompound };
export const COMPOUNDS: readonly Compound[] = COMPOUND_LIST;

/** The souls a rune is made of (one for a soul, its two parents for a compound). */
export const soulsOf = (r: Rune | string): readonly Soul[] => (isCompound(r as Rune) ? PARENTS[r as Compound] : [r as Soul]);
/** A rune's lead colour (a compound's first parent). Unknown names fall back to ivory. */
export const colorOf = (r: Rune | string | null | undefined): string => (r ? (colors[soulsOf(r)[0]] ?? ivory) : ivory);
/** Both colours a rune wears (the same twice for a plain soul). */
export function colorsOf(r: Rune | string): [string, string] {
  const s = soulsOf(r);
  return [colors[s[0]] ?? ivory, colors[s[s.length - 1]] ?? ivory];
}
/** A rune's colour for frame `k` of a two-tone chase (a compound alternates its parents). */
export const chaseColor = (r: Rune | string, k: number) => colorsOf(r)[k & 1];

type Meta = { cell: number; order: string[]; tiers: string[]; boldBelow: number; disc: number; screen: number; colors: Record<string, string> };
const M = meta as Meta;
export const SIGIL_CELL = M.cell;
export const SIGILS = M.order as Rune[];
export type SigilTier = 'detail' | 'bold';
/** The tier a sigil drawn `cssPx` CSS px across should use: the designed bold glyph below `boldBelow`. */
export const tierFor = (cssPx: number): SigilTier => (cssPx < M.boldBelow ? 'bold' : 'detail');
/** Device px a sprite is rendered at for a draw `devPx` across: steps of 8 (bounded cache churn), never above the cell. */
export const spriteSize = (devPx: number) => Math.max(8, Math.min(M.cell, Math.ceil(devPx / 8) * 8));

let img: HTMLImageElement | null = null;
let loading: Promise<void> | null = null;
/** Load the atlas once (resolves without a DOM or on error; the vector runes stand in). */
export function loadSigils(): Promise<void> {
  if (loading) return loading;
  loading = new Promise<void>((ok) => {
    if (typeof Image === 'undefined') return ok();
    const im = new Image();
    im.onload = () => {
      img = im;
      ok();
    };
    im.onerror = () => ok();
    im.src = sigilUrl;
  });
  return loading;
}
export const sigilsReady = () => !!img;
// The renderer chunk imports this module before its first frame: start the load right away.
if (typeof Image !== 'undefined') void loadSigils();

export type SigilVariant = 'normal' | 'flash' | 'dead';
/** `disc`: the whole socket (bezel and halo). `screen`: just its screen, the glyph filling the sprite (for chips and
 *  sockets too small for a bezel, which draw their own rim). */
export type SigilCrop = 'disc' | 'screen';
const cache = new Map<string, HTMLCanvasElement>();

/**
 * A rune's sigil as a square canvas `spriteSize(devPx)` device px across, or null without a DOM or before the atlas has
 * loaded (callers fall back to the vector rune). Draw it scaled to the size you need with smoothing on. `flash`: washed
 * ivory, the detail just showing (a landing). `dead`: cold iron greys (a burnt-out socket).
 */
export function sigilSprite(
  rune: Rune,
  devPx: number,
  variant: SigilVariant = 'normal',
  tier: SigilTier = 'bold',
  crop: SigilCrop = 'disc',
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!img) {
    void loadSigils();
    return null;
  }
  const col = SIGILS.indexOf(rune);
  if (col < 0) return null;
  const n = spriteSize(devPx);
  const key = rune + ':' + n + ':' + variant + ':' + tier + ':' + crop;
  const hit = cache.get(key);
  if (hit) return hit;
  const out = document.createElement('canvas');
  out.width = out.height = n;
  const g = out.getContext('2d', variant === 'dead' ? { willReadFrequently: true } : undefined);
  if (!g) return null;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  const C = M.cell,
    row = Math.max(0, M.tiers.indexOf(tier));
  // Halve in steps while far above the target (one big smooth downscale aliases fine detail on some canvases).
  const inset = crop === 'screen' ? Math.floor((C * (1 - M.disc * M.screen * 1.02)) / 2) : 0;
  let src: CanvasImageSource = img,
    sx = col * C + inset,
    sy = row * C + inset,
    sw = C - 2 * inset;
  while (sw >= n * 2.5) {
    const half = document.createElement('canvas');
    half.width = half.height = Math.ceil(sw / 2);
    const hg = half.getContext('2d')!;
    hg.imageSmoothingEnabled = true;
    hg.imageSmoothingQuality = 'high';
    hg.drawImage(src, sx, sy, sw, sw, 0, 0, half.width, half.width);
    if (src !== img) (src as HTMLCanvasElement).width = 0;
    src = half;
    sx = sy = 0;
    sw = half.width;
  }
  g.drawImage(src, sx, sy, sw, sw, 0, 0, n, n);
  if (src !== img) (src as HTMLCanvasElement).width = 0;
  if (crop === 'screen') {
    // A round screen: clip the square crop to its disc.
    g.globalCompositeOperation = 'destination-in';
    g.beginPath();
    g.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = 'source-over';
  }
  if (variant === 'flash') {
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = 0.72;
    g.fillStyle = ivory;
    g.fillRect(0, 0, n, n);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  } else if (variant === 'dead') {
    // Once per cached sprite (never per frame): luminance onto cold iron.
    const im = g.getImageData(0, 0, n, n);
    const d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      const L = d[i] * 0.3 + d[i + 1] * 0.55 + d[i + 2] * 0.15;
      const v = 20 + L * 0.34;
      d[i] = v;
      d[i + 1] = v + 3;
      d[i + 2] = v + 10;
    }
    g.putImageData(im, 0, 0);
  }
  if (cache.size > 96) releaseSigils();
  cache.set(key, out);
  return out;
}

/** Device px per unit of `g` (its current transform's scale; 1 for a context without `getTransform`, e.g. a recorder). */
export const deviceScale = (g: CanvasRenderingContext2D) => {
  const m = typeof g.getTransform === 'function' ? g.getTransform() : null;
  return (m && Math.hypot(m.a, m.b)) || 1;
};
/** Device px per CSS px of the canvas `g` draws into (1 for a detached canvas without layout). */
function cssRatio(g: CanvasRenderingContext2D) {
  const c = g.canvas as HTMLCanvasElement;
  return c && c.clientWidth > 0 ? c.width / c.clientWidth : typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
}

/**
 * Draw a rune's sigil centred at (x, y), `size` units across in `g`'s current transform, crisp at the device pixels it
 * lands on. The tier follows the CSS size unless given. Returns false before the atlas has loaded.
 */
export function drawSigil(
  g: CanvasRenderingContext2D,
  rune: Rune,
  x: number,
  y: number,
  size: number,
  o: { tier?: SigilTier; variant?: SigilVariant; crop?: SigilCrop; css?: number } = {},
): boolean {
  const dev = size * deviceScale(g);
  const spr = sigilSprite(rune, dev, o.variant, o.tier ?? tierFor(o.css ?? dev / cssRatio(g)), o.crop);
  if (!spr) return false;
  const smooth = g.imageSmoothingEnabled;
  g.imageSmoothingEnabled = true;
  g.drawImage(spr, x - size / 2, y - size / 2, size, size);
  g.imageSmoothingEnabled = smooth;
  return true;
}

export function releaseSigils() {
  for (const c of cache.values()) c.width = c.height = 0;
  cache.clear();
}
