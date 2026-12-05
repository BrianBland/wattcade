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
  /** Normalized vertical camera look-offset [0..0.3] so the 3D turntable centers in the visible area above the HUD. */
  cameraOffsetY: number;
}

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

  // Shift 3D framing slightly upward when bottom HUD eats vertical space
  const cameraOffsetY = H > 0 ? Math.min(0.28, (bottom - top) / (2 * H)) : 0;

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
      y: top + h - pad - waveBarH,
      w: Math.max(120, Math.round(w * 0.72)),
      h: waveBarH,
    },
    combo: {
      x: left + w - pad - comboW,
      y: top + pad + headerH + 10,
      w: comboW,
      h: comboH,
    },
    cameraOffsetY,
  };
}
