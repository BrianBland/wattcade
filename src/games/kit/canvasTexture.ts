import * as THREE from 'three';

/** A texture painted on a canvas; null without one (Node) or when iPad Safari is out of canvas memory. `srgb` for colours, not for masks. */
export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, srgb = false): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); if (!g) return null;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft round dot: colour stops from the centre (0) to the rim (1). */
export const softDot = (stops: Array<[number, string]>, size = 64, srgb = false) => canvasTexture(size, size, (g) => {
  const r = size / 2, gr = g.createRadialGradient(r, r, 0, r, r, r);
  for (const [at, color] of stops) gr.addColorStop(at, color);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
}, srgb);
