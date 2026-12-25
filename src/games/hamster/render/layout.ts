import type { Rect } from './backdrop';

/** Height of the HAMSTER NEWS ticker strip anchored at the bottom of `scene`. */
export const TICKER_H = 44;

/**
 * Scene / panel boxes for a canvas of W x H CSS px whose bottom `insetB` px sit under the shell HUD.
 * Everything foreground is laid out in the usable height UH = H - insetB; the renderer stretches the last
 * rows down over the HUD band so backgrounds stay full-bleed.
 */
export function layout(W: number, H: number, insetB: number): { scene: Rect; panel: Rect; UH: number } {
  const UH = Math.max(120, H - Math.max(0, insetB));
  const wide = W / H > 1.05;
  const pw = wide ? Math.max(310, Math.min(470, W * 0.38)) : W, ph = wide ? UH : UH * 0.46;
  const scene: Rect = wide ? { x: 0, y: 0, w: W - pw, h: UH } : { x: 0, y: 0, w: W, h: UH - ph };
  const panel: Rect = wide ? { x: W - pw, y: 0, w: pw, h: UH } : { x: 0, y: UH - ph, w: W, h: ph };
  return { scene, panel, UH };
}

/** Bottom-most Y for grounded scene stands/props so they never clip behind the bottom news ticker. */
export const sceneFloorMaxY = (b: Rect, pad = 6) => b.y + b.h - TICKER_H - pad;

/** Pure Garage staging: shelves and Gerald's wheel kept clear of both shelf #2 and the bottom news ticker. */
export function garageStage(b: Rect): { shelfYs: [number, number]; wheelX: number; wheelY: number; wheelR: number } {
  const shelf0 = b.y + b.h * 0.27;
  const shelf1 = b.y + b.h * 0.45;
  const shelfClearY = shelf1 + 16; // 8 px plank + 5 px shadow + 3 px clearance
  const floorY = Math.min(b.y + b.h * 0.91, sceneFloorMaxY(b));
  const maxR = Math.max(24, (floorY - shelfClearY) / 2.24);
  const wheelR = Math.min(Math.min(b.w, b.h) * 0.19, maxR);
  return { shelfYs: [shelf0, shelf1], wheelX: b.x + b.w * 0.24, wheelY: floorY - wheelR * 1.12, wheelR };
}

/** Pure Gerald wheel placement for Shoebox (0), Startup (2), and Megaproject (4), always clear of the news ticker. */
export function geraldStage(b: Rect, era: 0 | 2 | 4): { x: number; y: number; r: number } {
  const [size, floor, left] = GERALD[era], r = Math.min(b.w, b.h) * size;
  return { x: b.x + b.w * left, y: Math.min(b.y + b.h * floor, sceneFloorMaxY(b)) - r * 1.12, r };
}
/** Wheel radius, floor and left position as shares of the scene, by era. */
const GERALD = { 0: [0.21, 0.9, 0.26], 2: [0.17, 0.91, 0.24], 4: [0.14, 0.91, 0.18] } as const;
