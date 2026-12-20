// RIPCORD v4 soul sigils (Deck). One small pixel atlas (`sigils/sigils.png`, tools/ripcord-art/sigils.py from the rider's
// mj/10 sheet) holds the four souls and the four compounds at MASTER px. `sigilSprite` boxes a cell down to the size a
// socket, a card or a badge needs, cuts it to a hard edge, snaps it back onto the sigil's own palette (one pixel style
// at any size) and rings it in ink. Colour rule: Maw amber, Blood crimson, Volt cyan, Siren violet; a compound wears
// its two parents. Renderer-only (canvas); the pure colour helpers are safe anywhere.
import sigilUrl from './sigils/sigils.png';
import meta from './sigils/sigils.json';
import type { Soul } from '../sim/types';
import { colors, ink, ivory } from './art';

/** The fused souls (sim/types `Compound` once Souls lands it; kept structural here). */
export type Compound = 'Frenzy' | 'Grinder' | 'Banshee' | 'Feedback';
/** What a socket can hold: a soul or a compound. */
export type Rune = Soul | Compound;
export const COMPOUNDS: readonly Compound[] = ['Frenzy', 'Grinder', 'Banshee', 'Feedback'];
export const PARENTS: Record<Compound, readonly [Soul, Soul]> = {
  Frenzy: ['Maw', 'Blood'],
  Grinder: ['Maw', 'Volt'],
  Banshee: ['Blood', 'Siren'],
  Feedback: ['Volt', 'Siren'],
};
/** Opposites cross flesh and machine: Maw↔Siren, Blood↔Volt. */
export const OPPOSITE: Record<Soul, Soul> = { Maw: 'Siren', Siren: 'Maw', Blood: 'Volt', Volt: 'Blood' };

export const isCompound = (r: string): r is Compound => r in PARENTS;
/** The souls a rune is made of (one for a soul, its two parents for a compound). */
export const soulsOf = (r: Rune | string): readonly Soul[] => (isCompound(r) ? PARENTS[r] : [r as Soul]);
/** A rune's lead colour (a compound's first parent). Unknown names fall back to ivory. */
export const colorOf = (r: Rune | string | null | undefined): string => (r ? (colors[soulsOf(r)[0]] ?? ivory) : ivory);
/** Both colours a rune wears (the same twice for a plain soul). */
export function colorsOf(r: Rune | string): [string, string] {
  const s = soulsOf(r);
  return [colors[s[0]] ?? ivory, colors[s[s.length - 1]] ?? ivory];
}
/** A rune's colour for frame `k` of a two-tone chase (a compound alternates its parents). */
export const chaseColor = (r: Rune | string, k: number) => colorsOf(r)[k & 1];

type Meta = { master: number; order: string[]; palettes: Record<string, string[]> };
const M = meta as Meta;
export const SIGIL_MASTER = M.master;
export const SIGILS = M.order as Rune[];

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
const cache = new Map<string, HTMLCanvasElement>();
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/**
 * A `size` × `size` pixel sprite of a rune's sigil, or null without a DOM or before the atlas has loaded (callers fall
 * back to the vector rune). `flash`: an ivory silhouette with its darks tinted (a landing). `dead`: cold iron greys (a
 * burnt-out socket).
 */
export function sigilSprite(rune: Rune, size: number, variant: SigilVariant = 'normal'): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!img) {
    void loadSigils();
    return null;
  }
  const cell = SIGILS.indexOf(rune);
  if (cell < 0) return null;
  size = Math.max(6, Math.round(size));
  const key = rune + ':' + size + ':' + variant;
  const hit = cache.get(key);
  if (hit) return hit;
  const inner = size - 2;
  const work = document.createElement('canvas');
  work.width = work.height = inner;
  const wg = work.getContext('2d', { willReadFrequently: true });
  if (!wg) return null;
  wg.imageSmoothingEnabled = true;
  wg.imageSmoothingQuality = 'high';
  wg.drawImage(img, cell * SIGIL_MASTER, 0, SIGIL_MASTER, SIGIL_MASTER, 0, 0, inner, inner);
  const src = wg.getImageData(0, 0, inner, inner).data;
  const pal = (M.palettes[rune] ?? [colorOf(rune)]).map(hex);
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const og = out.getContext('2d')!;
  const solid = new Uint8Array(size * size);
  const img2 = og.createImageData(size, size);
  const d = img2.data;
  const [ir, ig, ib] = hex(ink),
    [vr, vg, vb] = hex(ivory),
    [cr, cg, cb] = hex(colorOf(rune));
  for (let y = 0; y < inner; y++)
    for (let x = 0; x < inner; x++) {
      const i = (y * inner + x) * 4;
      const a = src[i + 3];
      if (a < 128) continue;
      // Un-premultiply what smoothing blended toward transparent, then snap to the sigil's palette.
      const r = (src[i] * 255) / a,
        gg = (src[i + 1] * 255) / a,
        b = (src[i + 2] * 255) / a;
      let best = pal[0],
        bd = Infinity;
      for (const p of pal) {
        const dd = (r - p[0]) ** 2 + (gg - p[1]) ** 2 + (b - p[2]) ** 2;
        if (dd < bd) {
          bd = dd;
          best = p;
        }
      }
      let c = best;
      const L = best[0] * 0.3 + best[1] * 0.55 + best[2] * 0.15;
      if (variant === 'flash') c = L < 70 ? [cr, cg, cb] : [vr, vg, vb];
      else if (variant === 'dead') {
        const v = Math.round(28 + L * 0.32);
        c = [v, v + 2, v + 8];
      }
      const o = ((y + 1) * size + x + 1) * 4;
      d[o] = c[0];
      d[o + 1] = c[1];
      d[o + 2] = c[2];
      d[o + 3] = 255;
      solid[(y + 1) * size + x + 1] = 1;
    }
  // A closed ink outline round the silhouette, so the sigil reads on any drum or plate.
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : solid[y * size + x]);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (at(x, y) || !(at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1))) continue;
      const o = (y * size + x) * 4;
      d[o] = ir;
      d[o + 1] = ig;
      d[o + 2] = ib;
      d[o + 3] = 255;
    }
  og.putImageData(img2, 0, 0);
  if (cache.size > 96) {
    for (const c of cache.values()) c.width = c.height = 0;
    cache.clear();
  }
  cache.set(key, out);
  return out;
}

/** Draw a rune's sigil centred at (x, y) on a smooth (non-pixel) canvas, e.g. a card or the lobby. */
export function drawSigil(g: CanvasRenderingContext2D, rune: Rune, x: number, y: number, size: number, artPx = 3): boolean {
  const spr = sigilSprite(rune, Math.max(8, Math.round(size / artPx)));
  if (!spr) return false;
  const smooth = g.imageSmoothingEnabled;
  g.imageSmoothingEnabled = false;
  g.drawImage(spr, Math.round(x - size / 2), Math.round(y - size / 2), Math.round(size), Math.round(size));
  g.imageSmoothingEnabled = smooth;
  return true;
}

export function releaseSigils() {
  for (const c of cache.values()) c.width = c.height = 0;
  cache.clear();
}
