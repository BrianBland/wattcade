/** Pure HUD panel layout and build-menu row window, sized to the viewport above the shell HUD inset. */
export const ROW_PX = 58;      // two-line .lh-opt incl. padding/border
export const CHROME_PX = 160;  // tabs, title, hints, bonus line, panel padding, margins
export const EDGE_PX = 12;
export const GAP_PX = 10;
/** Below this viewport width (e.g. portrait iPad 820 px), the storm banner stacks below the top-left/top-right panels. */
export const STORM_INLINE_MIN_W = 1020;

export interface HudLayoutInput {
  viewW: number;
  viewH: number;
  tlW?: number;
  tlH?: number;
  trW?: number;
  trH?: number;
  stormActive?: boolean;
  stormH?: number;
  buildOpen?: boolean;
  coachH?: number;
}

export interface HudLayout {
  stormStacked: boolean;
  stormTop: number;
  stormMaxW: number;
  buildTopMin: number;
  buildMaxH: number;
  buildW: number;
  coachMaxW: number;
  toastCenterX: number;
  toastBottom: number;
  toastMaxW: number;
}

export function hudLayout(i: HudLayoutInput): HudLayout {
  const viewW = Math.max(320, i.viewW);
  const viewH = Math.max(240, i.viewH);
  const narrow = viewW <= 760;
  const tlW = i.tlW ?? (narrow ? 210 : 256);
  const tlH = i.tlH ?? 144;
  const trW = i.trW ?? (narrow ? 190 : 238);
  const trH = i.trH ?? 120;
  const buildW = narrow ? 290 : 330;

  const stormStacked = viewW < STORM_INLINE_MIN_W;
  const stormTop = stormStacked ? EDGE_PX + Math.max(tlH, trH) + GAP_PX : EDGE_PX;
  const stormMaxW = stormStacked
    ? Math.max(220, viewW - EDGE_PX * 2)
    : Math.max(260, viewW - tlW - trW - EDGE_PX * 2 - GAP_PX * 2);

  const stormH = i.stormActive ? (i.stormH ?? 76) : 0;
  const stormBottom = stormH > 0 ? stormTop + stormH : 0;
  const buildTopMin = Math.max(
    EDGE_PX + trH + GAP_PX,
    stormStacked && stormH > 0 ? stormBottom + GAP_PX : EDGE_PX,
  );
  const buildMaxH = Math.max(180, viewH - buildTopMin - EDGE_PX);
  const coachMaxW = i.buildOpen
    ? Math.max(180, viewW - buildW - EDGE_PX * 2 - GAP_PX)
    : Math.round(viewW * (narrow ? 0.6 : 0.52));
  const coachH = i.coachH ?? 64;
  const toastSpan = i.buildOpen ? Math.max(180, viewW - buildW - EDGE_PX * 2 - GAP_PX) : viewW - EDGE_PX * 2;
  const toastCenterX = i.buildOpen ? EDGE_PX + toastSpan / 2 : viewW / 2;
  const toastBottom = EDGE_PX + coachH + GAP_PX;

  return { stormStacked, stormTop, stormMaxW, buildTopMin, buildMaxH, buildW, coachMaxW, toastCenterX, toastBottom, toastMaxW: toastSpan };
}

export function rowWindow(total: number, sel: number, availH: number): { start: number; count: number } {
  const fit = availH > 0 ? Math.floor((availH - CHROME_PX) / ROW_PX) : 7;
  const count = Math.max(3, Math.min(total, fit));
  const start = Math.max(0, Math.min(total - count, sel - Math.floor(count / 2)));
  return { start, count };
}
