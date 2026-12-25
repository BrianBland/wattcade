import type { Insets } from '../../../contracts';
/**
 * The 3D scene draws full-bleed; `field` is where the camera frames the play area (ship and formations), between the
 * floating top HUD and the bottom row, all above the shell HUD inset.
 */
export function layout(w: number, h: number, insets: Insets) {
  const safe = { x: insets.left, y: insets.top, w: Math.max(0, w - insets.left - insets.right), h: Math.max(0, h - insets.top - insets.bottom) };
  const header = Math.min(safe.h * 0.22, safe.w < 600 ? 96 : 84);
  const footer = Math.min(safe.h * 0.16, 70);
  return { safe, wide: safe.w > safe.h * 1.1, field: { x: safe.x, y: safe.y + header, w: safe.w, h: Math.max(0, safe.h - header - footer) }, header, footer };
}

/** Hangar: where the turning craft hangs before lerping toward `cameraBase`, beside the panel (wide) or below it. */
export const hangarShowcase = (wide: boolean): { anchor: [number, number, number]; lerp: number; scale: number } => wide
  ? { anchor: [38, 16, 8], lerp: 0.36, scale: 2.55 }
  : { anchor: [0, 12, 48], lerp: 0.14, scale: 2.85 };
