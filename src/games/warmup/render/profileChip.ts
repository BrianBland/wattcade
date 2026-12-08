/**
 * Elevation-chip header layout. The panel is narrow; a long "next biome" string
 * collides with the distance string when both share the alphabetic baseline at y+9.
 * Pure: the renderer supplies measure() and draws the plan.
 */

export const CHIP_W = 230;
export const CHIP_PAD = 8;
/** Minimum gap between the two strings when they share a line. */
export const CHIP_GAP = 8;
/** Middle-baseline Y of the first header line (11px font -> text spans [3.5, 14.5]). */
export const CHIP_LINE1 = 9;
/** 11px system-ui line box; second baseline sits one box below the first. */
export const CHIP_LINE = 14;
export const CHIP_FONT_PX = 11;
/** One-line panel: 22px header then the bars. */
export const CHIP_H = 56;
export const CHIP_HEADER = 22;
export const CHIP_MARGIN_R = 14;
export const CHIP_MARGIN_B = 12;
export const CHIP_RADIUS = 10;
export const CHIP_DOT_R = 3.5;
export const CHIP_DOT_OFFSET_Y = 3;
export const CHIP_PLOT_PAD_X = 6;
export const CHIP_PLOT_BOTTOM_PAD = 6;

export interface ChipInsets { top: number; right: number; bottom: number; left: number }

export interface ChipPlot {
  /** Panel top-left and size in CSS px. */
  x0: number; y0: number; w: number; h: number;
  /** Bottom edge of header text (relative to y0, CSS px). */
  headerBottom: number;
  /** Elevation plot region relative to panel origin (CSS px). */
  plotLeft: number; plotW: number; plotTop: number; plotBottom: number;
  /** Clamped elevation-to-local-Y mapping (relative to y0, always in [plotTop, plotBottom]). */
  yForElev(e: number, lo: number, span: number): number;
  /** Rider dot centre Y relative to y0 (top edge `dotY - CHIP_DOT_R` is strictly below `headerBottom`). */
  dotY(e: number, lo: number, span: number): number;
  /** Local X (relative to x0) of the upcoming biome gateway/portal, or null if outside look-ahead. */
  biomeMarkerX(toNextM: number, backM: number, aheadM: number): number | null;
}

/** Pure panel placement & elevation-graph bounds, guaranteed clear of header text and HUD insets. */
export function profileChipPlot(
  plan: ChipPlan,
  viewW: number,
  viewH: number,
  insets: ChipInsets = { top: 0, right: 0, bottom: 0, left: 0 },
  width = CHIP_W,
): ChipPlot {
  const x0 = Math.max(insets.left + 8, viewW - insets.right - width - CHIP_MARGIN_R);
  const usableH = Math.max(plan.height + CHIP_MARGIN_B, viewH - insets.bottom);
  const y0 = Math.max(insets.top + 8, usableH - plan.height - CHIP_MARGIN_B);
  const lastLineY = plan.lines === 2 ? CHIP_LINE1 + CHIP_LINE : CHIP_LINE1;
  const headerBottom = lastLineY + CHIP_FONT_PX / 2;
  const dotHeadroom = CHIP_DOT_OFFSET_Y + CHIP_DOT_R;
  const plotTop = Math.ceil(headerBottom + 2 + dotHeadroom);
  const plotBottom = Math.max(plotTop + 4, plan.height - CHIP_PLOT_BOTTOM_PAD);
  const plotLeft = CHIP_PLOT_PAD_X;
  const plotW = Math.max(1, width - CHIP_PLOT_PAD_X * 2);
  const plotH = plotBottom - plotTop;
  const yForElev = (e: number, lo: number, span: number) => {
    const frac = Math.max(0, Math.min(1, (e - lo) / Math.max(1e-6, span)));
    return plotBottom - frac * plotH;
  };
  const dotY = (e: number, lo: number, span: number) => yForElev(e, lo, span) - CHIP_DOT_OFFSET_Y;
  const biomeMarkerX = (toNextM: number, backM: number, aheadM: number) => {
    if (!(toNextM > 0) || toNextM > aheadM || backM + aheadM <= 0) return null;
    return plotLeft + ((backM + toNextM) / (backM + aheadM)) * plotW;
  };
  return { x0, y0, w: width, h: plan.height, headerBottom, plotLeft, plotW, plotTop, plotBottom, yForElev, dotY, biomeMarkerX };
}

export interface ChipLine {
  text: string;
  /** Left edge in CSS px from the panel's left. */
  x: number;
  /** Alphabetic baseline in CSS px from the panel's top. */
  y: number;
  align: 'left' | 'right';
  /** CSS px; set when the string is wider than the panel minus pads. */
  maxWidth?: number;
}

export interface ChipPlan {
  lines: 1 | 2;
  /** Panel height in CSS px. One line keeps 56; two lines grow the header only. */
  height: number;
  left: ChipLine;
  right: ChipLine;
}

export function profileChipPlan(
  left: string,
  right: string,
  width = CHIP_W,
  pad = CHIP_PAD,
  measure: (text: string) => number,
  gap = CHIP_GAP,
): ChipPlan {
  const inner = Math.max(0, width - pad * 2);
  const lw = measure(left), rw = measure(right);
  const clip = (text: string, w: number, x: number, y: number, align: 'left' | 'right'): ChipLine =>
    w > inner ? { text: ellipsis(text, inner, measure), x, y, align, maxWidth: inner } : { text, x, y, align };

  if (lw + gap + rw <= inner) {
    return {
      lines: 1,
      height: CHIP_H,
      left: { text: left, x: pad, y: CHIP_LINE1, align: 'left' },
      right: { text: right, x: width - pad, y: CHIP_LINE1, align: 'right' },
    };
  }
  const y2 = CHIP_LINE1 + CHIP_LINE;
  const height = CHIP_H + (y2 - CHIP_LINE1);
  const rightAlign: 'left' | 'right' = rw <= inner ? 'right' : 'left';
  return {
    lines: 2,
    height,
    left: clip(left, lw, pad, CHIP_LINE1, 'left'),
    right: clip(right, rw, rightAlign === 'right' ? width - pad : pad, y2, rightAlign),
  };
}

/** Shorten until measure(text + ellipsis) fits maxW. Empty if even the ellipsis does not. */
function ellipsis(text: string, maxW: number, measure: (text: string) => number): string {
  const mark = '…';
  if (measure(text) <= maxW) return text;
  if (measure(mark) > maxW) return '';
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measure(text.slice(0, mid).trimEnd() + mark) <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return (lo > 0 ? text.slice(0, lo).trimEnd() : '') + mark;
}
