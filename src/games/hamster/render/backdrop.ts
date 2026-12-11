// Static scene layers (mountains, nebulae, granulation…) are painted once per size into an offscreen
// canvas and blitted each frame, so the late eras can carry far more detail than a per-frame budget allows.
import { TAU, hash } from './draw';
type G = CanvasRenderingContext2D;
export interface Rect { x: number; y: number; w: number; h: number }

type Surface = HTMLCanvasElement | OffscreenCanvas;
const cache = new Map<string, Surface>();
const MAX = 16;

function surface(w: number, h: number): Surface | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  return null;
}

/**
 * Draw `paint` (in scene coordinates, onto a transparent layer) through a cache keyed by `key` and the box size.
 * Falls back to painting directly when no canvas is available (Node tests).
 */
export function layer(g: G, b: Rect, key: string, paint: (c: G) => void) {
  const s = Math.min(2, globalThis.devicePixelRatio ?? 1);
  const k = `${key}|${Math.round(b.w)}x${Math.round(b.h)}@${s}`;
  let c = cache.get(k);
  if (!c) {
    const pw = Math.max(1, Math.ceil(b.w * s)), ph = Math.max(1, Math.ceil(b.h * s)), made = surface(pw, ph);
    const cx = made?.getContext('2d') as G | null | undefined;
    if (!made || !cx) { paint(g); return; }
    cx.scale(s, s); cx.translate(-b.x, -b.y); paint(cx);
    if (cache.size >= MAX) cache.delete(cache.keys().next().value as string);
    cache.set(k, made); c = made;
  } else { cache.delete(k); cache.set(k, c); }
  g.drawImage(c as CanvasImageSource, b.x, b.y, b.w, b.h);
}
/** Release every cached layer (renderer unmount). */
export function clearLayers() { cache.clear(); sprites.clear(); }

/** A ridge line: fills from a noisy silhouette down to `bottom`. */
export function ridge(g: G, x: number, w: number, base: number, amp: number, bottom: number, seed: number, fill: string | CanvasGradient, steps = 48, sharp = 0.5) {
  g.fillStyle = fill; g.beginPath(); g.moveTo(x, bottom);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, n = Math.sin(t * 7.1 + seed) * 0.35 + Math.sin(t * 13.3 + seed * 2.1) * 0.2 + (hash(i + seed * 17) - 0.5) * sharp;
    g.lineTo(x + t * w, base - amp * (0.55 + n));
  }
  g.lineTo(x + w, bottom); g.closePath(); g.fill();
}

/** Soft gaseous cloud of overlapping radial blobs (nebulae, haze, steam bodies). */
export function haze(g: G, cx: number, cy: number, rx: number, ry: number, rgb: string, a: number, n: number, seed: number) {
  for (let i = 0; i < n; i++) {
    const px = cx + (hash(i * 3 + seed) - 0.5) * rx * 2, py = cy + (hash(i * 5 + seed) - 0.5) * ry * 2, r = Math.min(rx, ry) * (0.35 + hash(i * 7 + seed) * 0.65);
    const gr = g.createRadialGradient(px, py, 0, px, py, r);
    gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.beginPath(); g.arc(px, py, r, 0, TAU); g.fill();
  }
}

/** Dense, static starfield with a few coloured giants and diffraction spikes. */
export function starfield(g: G, b: Rect, n: number, seed: number) {
  for (let i = 0; i < n; i++) {
    const x = b.x + hash(i * 3.1 + seed) * b.w, y = b.y + hash(i * 7.3 + seed) * b.h, m = hash(i * 1.7 + seed + 4);
    const tint = hash(i + seed * 9), col = tint < 0.15 ? '255,200,170' : tint > 0.85 ? '180,210,255' : '255,255,255';
    g.fillStyle = `rgba(${col},${0.2 + m * 0.6})`;
    const sz = m > 0.97 ? 2 : m > 0.8 ? 1.3 : 0.8;
    g.fillRect(x, y, sz, sz);
    if (m > 0.985) { g.fillStyle = `rgba(${col},0.35)`; g.fillRect(x - 4, y + sz / 2 - 0.4, 8 + sz, 0.8); g.fillRect(x + sz / 2 - 0.4, y - 4, 0.8, 8 + sz); }
  }
}

/** A puffy cartoon cloud lit from one side (steam plumes, weather). */
export function puff(g: G, x: number, y: number, r: number, light: string, shade: string, a = 1) {
  g.save(); g.globalAlpha *= a;
  g.fillStyle = shade; g.beginPath(); g.arc(x, y + r * 0.12, r, 0, TAU); g.fill();
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gr.addColorStop(0, light); gr.addColorStop(1, shade);
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 0.96, 0, TAU); g.fill();
  g.restore();
}

const sprites = new Map<string, Surface>();
/**
 * Paint a w×h sprite once (local coords 0..w, 0..h) and draw it at (x, y) under the current transform,
 * so cached art can still be rotated or squashed per frame. Paints directly when no canvas exists.
 */
export function blit(g: G, key: string, x: number, y: number, w: number, h: number, paint: (c: G) => void) {
  const s = Math.min(2, globalThis.devicePixelRatio ?? 1), k = `${key}|${Math.round(w)}x${Math.round(h)}@${s}`;
  let c = sprites.get(k);
  if (!c) {
    const made = surface(Math.max(1, Math.ceil(w * s)), Math.max(1, Math.ceil(h * s))), cx = made?.getContext('2d') as G | null | undefined;
    if (!made || !cx) { g.save(); g.translate(x, y); paint(g); g.restore(); return; }
    cx.scale(s, s); paint(cx);
    if (sprites.size >= MAX) sprites.delete(sprites.keys().next().value as string);
    sprites.set(k, made); c = made;
  }
  g.drawImage(c as CanvasImageSource, x, y, w, h);
}
