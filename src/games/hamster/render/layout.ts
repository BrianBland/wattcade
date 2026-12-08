import type { Box } from './scenes';

/** Height of the HAMSTER NEWS ticker strip anchored at the bottom of `scene`. */
export const TICKER_H = 44;

/**
 * Scene / panel boxes for a canvas of W x H CSS px whose bottom `insetB` px sit under the shell HUD.
 * Everything foreground is laid out in the usable height UH = H - insetB; the renderer stretches the last
 * rows down over the HUD band so backgrounds stay full-bleed.
 */
export function layout(W: number, H: number, insetB: number): { scene: Box; panel: Box; wide: boolean; UH: number } {
  const UH = Math.max(120, H - Math.max(0, insetB));
  const wide = W / H > 1.05;
  const pw = wide ? Math.max(310, Math.min(470, W * 0.38)) : W, ph = wide ? UH : UH * 0.46;
  const scene: Box = wide ? { x: 0, y: 0, w: W - pw, h: UH } : { x: 0, y: 0, w: W, h: UH - ph };
  const panel: Box = wide ? { x: W - pw, y: 0, w: pw, h: UH } : { x: 0, y: UH - ph, w: W, h: ph };
  return { scene, panel, wide, UH };
}

/** Bottom-most Y for grounded scene stands/props so they never clip behind the bottom news ticker. */
export const sceneFloorMaxY = (b: Box, pad = 6) => b.y + b.h - TICKER_H - pad;

/** Pure Garage staging: shelves and Gerald's wheel kept clear of both shelf #2 and the bottom news ticker. */
export function garageStage(b: Box): { shelfYs: [number, number]; wheelX: number; wheelY: number; wheelR: number } {
  const shelf0 = b.y + b.h * 0.27;
  const shelf1 = b.y + b.h * 0.45;
  const shelfClearY = shelf1 + 16; // 8 px plank + 5 px shadow + 3 px clearance
  const floorY = Math.min(b.y + b.h * 0.91, sceneFloorMaxY(b));
  const maxR = Math.max(24, (floorY - shelfClearY) / 2.24);
  const wheelR = Math.min(Math.min(b.w, b.h) * 0.19, maxR);
  return { shelfYs: [shelf0, shelf1], wheelX: b.x + b.w * 0.24, wheelY: floorY - wheelR * 1.12, wheelR };
}

/** Pure Gerald wheel placement for Shoebox (0), Startup (2), and Megaproject (4), always clear of the news ticker. */
export function geraldStage(b: Box, era: 0 | 2 | 4): { x: number; y: number; r: number } {
  const floorMax = sceneFloorMaxY(b);
  if (era === 0) {
    const r = Math.min(b.w, b.h) * 0.21;
    const fy = Math.min(b.y + b.h * 0.9, floorMax);
    return { x: b.x + b.w * 0.26, y: fy - r * 1.12, r };
  }
  if (era === 2) {
    const r = Math.min(b.w, b.h) * 0.17;
    const fy = Math.min(b.y + b.h * 0.91, floorMax);
    return { x: b.x + b.w * 0.24, y: fy - r * 1.12, r };
  }
  const r = Math.min(b.w, b.h) * 0.14;
  const fy = Math.min(b.y + b.h * 0.91, floorMax);
  return { x: b.x + b.w * 0.18, y: fy - r * 1.12, r };
}
