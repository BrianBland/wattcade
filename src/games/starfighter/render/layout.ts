import type { Insets } from '../../../contracts';
export interface Box { x: number; y: number; w: number; h: number }
/**
 * The 3D scene draws full-bleed; `field` is where the camera frames the play area (ship and formations), between the
 * floating top HUD and the bottom row, all above the shell HUD inset.
 */
export function layout(w: number, h: number, insets: Insets) {
  const safe = { x: insets.left, y: insets.top, w: Math.max(0, w - insets.left - insets.right), h: Math.max(0, h - insets.top - insets.bottom) };
  const header = Math.min(safe.h * 0.22, safe.w < 600 ? 96 : 84);
  const footer = Math.min(safe.h * 0.16, 70);
  return { safe, field: { x: safe.x, y: safe.y + header, w: safe.w, h: Math.max(0, safe.h - header - footer) }, header, footer };
}

export interface HangarLayout {
  wide: boolean;
  /** Safe region inside shell insets where the hangar panel sits (cards + Launch CTA). */
  panel: Box;
  /** Disjoint free region where the turning 3D showcase craft is framed. */
  showcase: Box;
  /** World-space anchor before lerping toward `cameraBase`, lerp factor, and craft scale. */
  showcaseAnchor: [number, number, number];
  showcaseLerp: number;
  showcaseScale: number;
}

/**
 * Pure hangar layout: separates the craft-selection panel from the 3D craft showcase so the Launch button never clips
 * behind the bottom HUD inset and the turning craft is never hidden behind the cards in landscape or portrait.
 */
export function hangarLayout(w: number, h: number, insets: Insets): HangarLayout {
  const { safe } = layout(w, h, insets);
  const pad = 12;
  const innerW = Math.max(0, safe.w - pad * 2);
  const innerH = Math.max(0, safe.h - pad * 2);
  const wide = safe.w > safe.h * 1.1;
  if (wide) {
    const gap = Math.min(20, innerW * 0.02);
    const panelW = Math.min(540, Math.max(0, innerW * 0.52));
    const panel: Box = { x: safe.x + pad, y: safe.y + pad, w: panelW, h: innerH };
    const showX = panel.x + panel.w + gap;
    const showcase: Box = { x: showX, y: safe.y + pad, w: Math.max(0, safe.x + safe.w - pad - showX), h: innerH };
    return { wide, panel, showcase, showcaseAnchor: [38, 16, 8], showcaseLerp: 0.36, showcaseScale: 2.55 };
  }
  const gap = Math.min(16, innerH * 0.02);
  const panelW = Math.min(640, innerW);
  const panelH = Math.min(560, Math.max(0, innerH * 0.58));
  const panel: Box = { x: safe.x + (safe.w - panelW) / 2, y: safe.y + pad, w: panelW, h: panelH };
  const showY = panel.y + panel.h + gap;
  const showcase: Box = { x: safe.x + pad, y: showY, w: innerW, h: Math.max(0, safe.y + safe.h - pad - showY) };
  return { wide, panel, showcase, showcaseAnchor: [0, 12, 48], showcaseLerp: 0.14, showcaseScale: 2.85 };
}
