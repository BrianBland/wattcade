// Pure layout for the Full Send renderer. Everything foreground sits in the height above the shell HUD.

export interface Box { x: number; y: number; w: number; h: number }
export interface FullSendLayout {
  /** Usable height above the HUD (CSS px). */
  UH: number;
  /** Rider's screen x and the road line's y (CSS px). */
  riderX: number; roadY: number;
  /** Set-piece banner (title + instruction), the sprint meter, the speed readout and the medal stamp. */
  banner: Box; meter: Box; speed: Box; stamp: Box; status: Box;
  /** The setup screen (tour, options, start) and the first-ride tip card. */
  menu: Box; tip: Box;
}

export function layout(W: number, H: number, insetBottom: number, insetTop = 0): FullSendLayout {
  const UH = Math.max(160, H - Math.max(0, insetBottom));
  const top = Math.max(0, insetTop) + 12;
  const bw = Math.min(W - 32, 560);
  const banner: Box = { x: (W - bw) / 2, y: top, w: bw, h: Math.min(84, UH * 0.16) };
  const meter: Box = { x: (W - bw) / 2, y: banner.y + banner.h + 6, w: bw, h: Math.min(34, UH * 0.07) };
  const speed: Box = { x: 16, y: top, w: Math.min(220, W * 0.3), h: 74 }; // speed, trainer grade, lift meter
  const status: Box = { x: W - 16 - Math.min(240, W * 0.32), y: top, w: Math.min(240, W * 0.32), h: 56 };
  const sh = Math.min(120, UH * 0.22);
  const stamp: Box = { x: W / 2 - 160, y: UH * 0.36 - sh / 2, w: 320, h: sh };
  const mw = Math.min(W - 32, 460), mh = Math.min(UH - top - 12, 330);
  const menu: Box = { x: (W - mw) / 2, y: Math.max(top, (UH - mh) / 2), w: mw, h: mh };
  const tw = Math.min(W - 32, 540), th = 52;
  const tip: Box = { x: (W - tw) / 2, y: UH - th - 10, w: tw, h: th };
  return { UH, riderX: Math.round(W * 0.28), roadY: Math.round(UH * 0.68), banner, meter, speed, stamp, status, menu, tip };
}

/** The end-of-tour card: centred above the HUD, below the banner, sized for `rows` set pieces (rows shrink to fit). */
export function cardBox(L: FullSendLayout, W: number, rows: number): Box & { rowH: number; headH: number } {
  const w = Math.min(W - 32, 560), y = L.meter.y + 4;
  const avail = Math.max(40, L.UH - y - 12), headH = Math.min(64, avail * 0.3);
  const rowH = Math.max(4, Math.min(30, (avail - headH - 14) / Math.max(1, rows)));
  const h = Math.min(avail, headH + rowH * rows + 14);
  return { x: (W - w) / 2, y, w, h, rowH, headH };
}

/** The rider sprite's height above its ground point (buffer px): ~24 px rider plus the rocket and helmet. */
export const RIDER_SPRITE_H = 30;

/**
 * Centre y (CSS px) for a call-out over the rider (PERFECT / CLEAN / BAD), from where the camera actually put the
 * sprite: `camY`/`camS` = the buffer's device-px offset and scale (zoom included), `riderBufY` = its ground point in
 * buffer px. It sits `gap` CSS px above the sprite's zoomed top, rises by `rise`, and stays inside [top, UH] so it is
 * never under the HUD.
 */
export function callAnchorY(o: { camY: number; camS: number; dpr: number; riderBufY: number; UH: number; top: number; size: number; gap?: number; rise?: number }): number {
  const spriteTop = (o.camY + (o.riderBufY - RIDER_SPRITE_H) * o.camS) / Math.max(0.1, o.dpr);
  const half = o.size * 0.6;
  const y = spriteTop - (o.gap ?? 8) - half - (o.rise ?? 0);
  const lo = o.top + half, hi = o.UH - half - 4;
  return Number.isFinite(y) ? Math.max(lo, Math.min(hi, y)) : lo;
}

/** Centre y (CSS px) for a tag under the rider (JET! / SPIN IT UP): `gap` CSS px below the zoomed ground point, kept inside [top, UH]. */
export function callBelowY(o: { camY: number; camS: number; dpr: number; riderBufY: number; UH: number; top: number; size: number; gap?: number }): number {
  const ground = (o.camY + o.riderBufY * o.camS) / Math.max(0.1, o.dpr);
  const half = o.size * 0.6;
  const y = ground + (o.gap ?? 10) + half;
  const lo = o.top + half, hi = o.UH - half - 4;
  return Number.isFinite(y) ? Math.max(lo, Math.min(hi, y)) : hi;
}
