// Pure HUD-safe layout math for Spin-Fu. No DOM, no Three.js.
import type { Insets } from '../../../contracts';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpinFuLayout {
  /** Safe play area inside all insets (never overlaps shell HUD). */
  safe: Box;
  /** Top TV show header strip (Episode/Wave, Score, TV Ratings %, Applause sign). */
  header: Box;
  /** Centered slanted WarioWare splash banner & wave rank stamp. */
  banner: Box;
  /** Bottom-of-safe-area wave timer & weapon weight bar. */
  waveBar: Box;
  /** Combo / Fever badge tucked in upper-right safe zone. */
  combo: Box;
  /** Live on-cue meter (rpm half-dial + power thermometer + state sticker + wave share), lower-left above the wave bar. */
  cue: Box;
  /** Dial radius inside `cue` (the art scales from a 112 px reference dial). */
  cueR: number;
}

/** On-cue dial size from its radius: dial body (R + 14) above the hub, sticker + wave share (96) below, at R = 112;
 *  the power thermometer and its watts readout sit to the right of the dial (`CUE_POWER_X`..+`CUE_POWER_W`). */
export function cueBoxSize(r: number): { w: number; h: number } {
  const s = r / 112;
  return { w: Math.ceil(330 * s), h: Math.ceil(222 * s) };
}
/** Power thermometer: left edge and width inside the cue box, in 112-px reference units. */
export const CUE_POWER_X = 270;
export const CUE_POWER_W = 44;

export function computeLayout(W: number, H: number, insets: Insets): SpinFuLayout {
  const top = Math.max(0, insets.top);
  const bottom = Math.max(0, insets.bottom);
  const left = Math.max(0, insets.left);
  const right = Math.max(0, insets.right);
  const w = Math.max(180, W - left - right);
  const h = Math.max(140, H - top - bottom);
  const pad = Math.round(Math.min(18, w * 0.02));

  const headerH = Math.min(64, Math.max(42, Math.round(h * 0.1)));
  const waveBarH = Math.min(34, Math.max(22, Math.round(h * 0.055)));
  const bannerW = Math.min(640, Math.round(w * 0.84));
  const bannerH = Math.min(220, Math.max(116, Math.round(h * 0.34)));

  const comboW = Math.min(190, Math.round(w * 0.25));
  const comboH = Math.min(68, Math.round(h * 0.12));

  const waveBarY = top + h - pad - waveBarH;
  const headerBottom = top + pad + headerH;
  // Dial radius: fits the width beside nothing else (lower-left) and the height between header and wave bar.
  let cueR = Math.round(Math.max(44, Math.min(104, Math.min(w, h) * 0.12)));
  while (cueR > 30 && cueBoxSize(cueR).h > waveBarY - 12 - (headerBottom + 10)) cueR -= 2;
  while (cueR > 30 && cueBoxSize(cueR).w > w * 0.45) cueR -= 2;
  const cueSize = cueBoxSize(cueR);

  return {
    safe: { x: left, y: top, w, h },
    header: {
      x: left + pad,
      y: top + pad,
      w: Math.max(120, w - pad * 2),
      h: headerH,
    },
    banner: {
      x: left + Math.round((w - bannerW) / 2),
      y: top + Math.round((h - bannerH) * 0.44),
      w: bannerW,
      h: bannerH,
    },
    waveBar: {
      x: left + Math.round(w * 0.14),
      y: waveBarY,
      w: Math.max(120, Math.round(w * 0.72)),
      h: waveBarH,
    },
    combo: {
      x: left + w - pad - comboW,
      y: top + pad + headerH + 10,
      w: comboW,
      h: comboH,
    },
    cue: {
      x: left + pad,
      y: Math.max(headerBottom + 10, waveBarY - 12 - cueSize.h),
      w: cueSize.w,
      h: cueSize.h,
    },
    cueR,
  };
}
