import type { Insets } from '../../../contracts';
import { sockets } from '../sim/build';
import type { CamView } from './run/camera';
import { LEAN, PX } from './run/tune';

// Screen layout in design units (u). Landscape fits 1060 × 580 u, portrait scales by width (720 u). The same rectangles
// drive drawing and pointer targets.
export type Rect = { x: number; y: number; w: number; h: number };
/** Smallest text in CSS px. Labels below this in design units are raised at draw time. */
export const MIN_TEXT_PX = 18;
/** The shell's corner Menu button (GameModule.chrome): 10 px of margin, 55 × 44 px, a little air (CSS px). */
export const MENU_CSS = 70;
const PAD = 12;
/** Reels left to right, as socket indices: the diamond read across (Z, Y, B, A), so left is left and right is right. */
export const REEL_ORDER = [1, 0, 3, 2] as const;

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

/** Four reel windows side by side inside a cabinet: `windows[k]` shows socket `REEL_ORDER[k]`. */
function cabinet(x: number, y: number, winW: number, winH: number, gap: number, side: number, top: number, bottom: number) {
  const windows = REEL_ORDER.map((_, k) => rect(x + side + k * (winW + gap), y + top, winW, winH));
  const box = rect(x, y, 2 * side + 4 * winW + 3 * gap, top + winH + bottom);
  // Per socket (Y, Z, A, B): its window; the hit area adds half the gap on each side.
  const slots: Rect[] = [],
    reels: Rect[] = [];
  REEL_ORDER.forEach((socket, k) => {
    const w = windows[k];
    reels[socket] = w;
    slots[socket] = rect(w.x - gap / 2, box.y, w.w + gap, box.h - 2);
  });
  return { box, windows, reels, slots };
}

/** The card tray's title row over its cards (design units). */
export const TRAY_HEAD = 30;
/**
 * The card tray (v6): compact cards docked at the top of the play band, over the skyline, so the world under them stays
 * lit and the hero keeps fighting below. Left / up / right for three options, left / right for two, centred.
 */
function cards(W: number, top: number, portrait: boolean) {
  const gap = portrait ? 10 : 14;
  const w = Math.floor(Math.min(portrait ? 232 : 300, (W - 2 * PAD - 2 * gap) / 3)),
    h = portrait ? 128 : 92;
  const y = Math.round(top + 6 + TRAY_HEAD);
  const choicesFor = (n: number) => {
    const total = n * w + (n - 1) * gap,
      x0 = (W - total) / 2;
    return Array.from({ length: n }, (_, i) => rect(x0 + i * (w + gap), y, w, h));
  };
  const choices = choicesFor(3);
  const x0 = choices[0].x,
    trayW = choices[2].x + w - x0,
    headY = y - TRAY_HEAD,
    titleW = Math.round(trayW * 0.56);
  return {
    choices,
    choicesFor,
    /** The tray's title (left of its head row) and its key hint (right). */
    offerTitle: rect(x0, headY, titleW, TRAY_HEAD - 4),
    offerHint: rect(x0 + titleW + 8, headY, trayW - titleW - 8, TRAY_HEAD - 4),
    /** Everything the open tray covers: its head row and cards (the world shows round it). */
    tray: rect(x0 - 6, headY - 4, trayW + 12, TRAY_HEAD + h + 10),
  };
}

/**
 * No bands: the world runs to all four edges and the HUD is a handful of small parts over it: the effort strip along the
 * very top, the ask in a pill under it, the ride's clock (and the health bar, while it says something) on the left, the
 * race on the right beside the shell's Menu button, and the four reels at the foot with the bank, the L plate and the
 * Rite medallion against their sides. `foot` is where the hero's ground must stop, so the reels only ever cover what is
 * under the road.
 */
export function layout(width: number, height: number, insets: Insets) {
  const w = Math.max(1, width - insets.left - insets.right),
    h = Math.max(1, height - insets.top - insets.bottom);
  const portrait = h > w;
  const scale = portrait ? w / 720 : Math.min(w / 1060, h / 580);
  const W = w / scale,
    H = h / scale;
  const menu = MENU_CSS / scale;
  const strip = rect(0, 0, W, 6);
  const row = 11,
    askH = 38;
  // The pill grows out of its left end; `ask` is the room it may take.
  const ask = portrait ? rect(PAD, row, W - 2 * PAD - menu, askH) : rect(W / 2 - 236, row, 472, askH);
  const row2 = portrait ? row + askH + 8 : row;
  const clock = rect(PAD, row2, 84, 24);
  const health = portrait ? rect(PAD + 92, row2 + 6, 180, 12) : rect(PAD, row2 + 28, 180, 12);
  const raceW = 176,
    raceX = W - PAD - raceW - (portrait ? 0 : menu - PAD);
  // (portrait: under the Menu button, which is taller than the pill's row)
  const raceY = portrait ? Math.max(row2, 58 / scale + 2) : row;
  const gap = rect(raceX, raceY, 70, 32);
  const race = rect(raceX + 76, raceY + 11, raceW - 76, 10);
  const statusY = (portrait ? Math.max(row2 + 24, raceY + 32) : row + askH) + 6;
  const status = rect(W / 2 - (portrait ? 340 : 260), statusY, portrait ? 680 : 520, 30);

  // The reels: four near-square windows in a thin frame, centred at the foot.
  const winW = portrait ? 84 : 76,
    winH = portrait ? 80 : 74,
    gapW = 6,
    edge = 5;
  const cabW = 2 * edge + 4 * winW + 3 * gapW,
    cabH = winH + 2 * edge;
  const cabY = H - cabH - 12;
  const cab = cabinet(W / 2 - cabW / 2, cabY, winW, winH, gapW, edge, edge, edge);
  // (a reel is tapped anywhere from a little above it to the screen's edge)
  const slots = cab.slots.map((r) => rect(r.x, cabY - 10, r.w, H - cabY + 10));
  const bank = rect(cab.box.x - 20, cabY + 2, 14, cabH - 4);
  const pedal = rect(bank.x - 8 - 66, cabY + Math.round((cabH - 58) / 2), 66, 58);
  const m = portrait ? 68 : 64;
  const cast = rect(cab.box.x + cab.box.w + 10, cabY + Math.round((cabH - m) / 2), m, m);
  const castLabel = portrait ? rect(W - PAD - 220, cabY - 34, 220, 28) : rect(cast.x + m + 10, cast.y, Math.min(190, W - PAD - (cast.x + m + 10)), m);
  const hand = rect(W / 2 - 150, cabY - (portrait ? 74 : 40), 300, 32);
  const foot = rect(pedal.x, cabY, cast.x + m - pedal.x, cabH);
  return {
    W,
    H,
    scale,
    portrait,
    x: insets.left,
    y: insets.top,
    /** Smallest font in design units so text never drops under MIN_TEXT_PX CSS px. */
    minFont: MIN_TEXT_PX / scale + 0.01,
    ask,
    status,
    health,
    timeline: strip,
    /** What the reels' light washes over: the cabinet alone. */
    deck: cab.box,
    reroll: bank,
    store: pedal,
    cabinet: cab.box,
    windows: cab.windows,
    reels: cab.reels,
    slots,
    hand,
    cast,
    castLabel,
    ...cards(W, statusY - 4, portrait),
    clock,
    gap,
    race,
    /** Everything along the foot of the screen; the road stays above its top edge. */
    foot,
    /** The top parts end here (a boss's head stays under it). */
    clearTop: statusY,
  };
}
export type Layout = ReturnType<typeof layout>;

/** The play band for the run camera on a w × h screen: the world runs to the edge under the reels, and the road stays
 *  above them; a boss's head stays under the top parts. */
export const playBand = (l: Layout, w: number, h: number, insets: Insets): CamView => ({
  w,
  h,
  top: l.y + (l.ask.y + l.ask.h) * l.scale,
  bottom: h - insets.bottom,
  px: PX,
  clearTop: l.y + l.clearTop * l.scale,
  foot: l.y + (l.foot.y - 4) * l.scale,
  ...LEAN,
});

/** Every rectangle the HUD paints on a plain stretch of road (design units), at its fullest. */
export const hudRects = (l: Layout): Record<string, Rect> => ({
  strip: l.timeline,
  ask: l.ask,
  clock: l.clock,
  health: l.health,
  gap: l.gap,
  race: l.race,
  cabinet: l.cabinet,
  bank: l.reroll,
  pedal: l.store,
  medallion: l.cast,
});

/** Offer directions by card position: left / up / right for three options, left / right for two. */
export const offerDirections = (n: number) =>
  n >= 3 ? (['left', 'up', 'right'] as const) : (['left', 'right'] as const);

/** What a tap at design-unit (x, y) sends: an offer direction, the L plate, the Rite or a socket letter. */
export function tapAction(l: Layout, x: number, y: number, choosing: number): string | null {
  const inside = (r: Layout['cast']) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  if (choosing) {
    const n = Math.min(3, choosing);
    const i = l.choicesFor(n).findIndex(inside);
    return i >= 0 ? offerDirections(n)[i] : null;
  }
  if (inside(l.store)) return 'slack'; // the L plate eases or arms the load
  if (inside(l.cast)) return 'cast';
  const i = l.slots.findIndex(inside);
  return i >= 0 ? sockets[i].face : null;
}
