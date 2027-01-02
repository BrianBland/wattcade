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
    h = portrait ? 160 : 118;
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

/** A held card's badge in the build strip. */
export const BADGE = 38;
/**
 * No bands: the world runs to all four edges and the HUD is a handful of parts over it. Along the top: what the legs do
 * (`ask`: power, the effort's clock, cadence, sized to read from the saddle), the zone's soul on the left with the
 * health bar under it while it says something, the ride's clock and the gate on the right beside the shell's Menu
 * button. At the foot: the four reels with the bank, the L plate and the Rite medallion against their sides, and the
 * upgrades he holds. `foot` is where the hero's ground must stop, so the reels only ever cover what is under the road.
 */
export function layout(width: number, height: number, insets: Insets) {
  const w = Math.max(1, width - insets.left - insets.right),
    h = Math.max(1, height - insets.top - insets.bottom);
  const portrait = h > w;
  const scale = portrait ? w / 720 : Math.min(w / 1060, h / 580);
  const W = w / scale,
    H = h / scale;
  const menu = MENU_CSS / scale;
  const strip = rect(0, 0, W, 8);
  const row = 14,
    askH = 64,
    mid = 104;
  const ask = portrait ? rect(PAD, row, W - 2 * PAD - menu, askH) : rect(W / 2 - 252, row, 504, askH);
  const side = (ask.w - mid) / 2;
  const row2 = portrait ? row + askH + 8 : row;
  const zone = rect(PAD, row2, portrait ? 226 : Math.min(240, ask.x - PAD - 12), 52);
  const health = rect(PAD, row2 + 58, 180, 12);
  const rideW = 140,
    rideX = W - PAD - rideW - (portrait ? 0 : menu - PAD);
  const clock = rect(rideX, row2, rideW, 24);
  const purse = rect(rideX, row2, 66, 24);
  const gate = rect(rideX, row2 + 26, rideW, 26);
  const gateBar = rect(rideX, row2 + 56, rideW, 6);
  // A boss's bar (his name over his plates) and the line of words under it.
  const boss = portrait ? rect(zone.x + zone.w + 14, row2, rideX - 28 - zone.x - zone.w, 40) : rect(W / 2 - 190, row + askH + 6, 380, 40);
  const statusY = portrait ? row2 + 74 : row + askH + 6;
  const line = (y: number) => rect(W / 2 - (portrait ? 340 : 260), y, portrait ? 680 : 520, 30);
  const status = line(statusY),
    bossStatus = portrait ? status : line(boss.y + boss.h + 4);

  // The reels: four near-square windows in a thin frame, centred at the foot (over the build strip in portrait).
  const winW = portrait ? 84 : 76,
    winH = portrait ? 80 : 74,
    gapW = 6,
    edge = 5;
  const cabW = 2 * edge + 4 * winW + 3 * gapW,
    cabH = winH + 2 * edge;
  const under = portrait ? BADGE + 10 : 0;
  const cabY = H - cabH - 12 - under;
  const cab = cabinet(W / 2 - cabW / 2, cabY, winW, winH, gapW, edge, edge, edge);
  // (a reel is tapped anywhere from a little above it to the screen's edge, or to the strip under it)
  const slots = cab.slots.map((r) => rect(r.x, cabY - 10, r.w, H - cabY + 10 - (under ? under + 6 : 0)));
  const bank = rect(cab.box.x - 20, cabY + 2, 14, cabH - 4);
  const pedal = rect(bank.x - 8 - 66, cabY + Math.round((cabH - 58) / 2), 66, 58);
  const build = portrait ? rect(PAD, H - 10 - BADGE, W - 2 * PAD, BADGE) : rect(PAD, cabY, pedal.x - 12 - PAD, cabH);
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
    /** The ask's three cells: power, the effort's clock, cadence. */
    watts: rect(ask.x, ask.y, side, ask.h),
    effort: rect(ask.x + side, ask.y, mid, ask.h),
    rpm: rect(ask.x + side + mid, ask.y, side, ask.h),
    zone,
    health,
    status,
    boss,
    /** Where the line of words goes while a boss's bar is up. */
    bossStatus,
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
    build,
    ...cards(W, statusY - 4, portrait),
    clock,
    /** The tithes he holds, on the clock's line. */
    purse,
    gate,
    gateBar,
    /** Everything along the foot of the screen; the road stays above its top edge. */
    foot,
    /** The play band starts here: the sky runs on behind the top parts. */
    playTop: 50,
  };
}
export type Layout = ReturnType<typeof layout>;

/** The play band for the run camera on a w × h screen: the world runs to the edge under the reels, and the road stays
 *  above them; a boss's head stays under the top parts. */
export const playBand = (l: Layout, w: number, h: number, insets: Insets): CamView => ({
  w,
  h,
  top: l.y + l.playTop * l.scale,
  bottom: h - insets.bottom,
  px: PX,
  foot: l.y + (l.foot.y - 4) * l.scale,
  ...LEAN,
});

/** Every rectangle the HUD paints on a plain stretch of road (design units), at its fullest. */
export const hudRects = (l: Layout): Record<string, Rect> => ({
  strip: l.timeline,
  ask: l.ask,
  zone: l.zone,
  health: l.health,
  clock: l.clock,
  gate: l.gate,
  gateBar: l.gateBar,
  cabinet: l.cabinet,
  bank: l.reroll,
  pedal: l.store,
  medallion: l.cast,
  build: l.build,
});

/** The badges of `n` held cards in the build strip, and how many of them fit (the last place counts the rest). */
export function badgeRects(l: Pick<Layout, 'build' | 'portrait'>, n: number): { at: Rect[]; more: number } {
  const step = BADGE + 7,
    cols = Math.max(1, Math.floor((l.build.w + 7) / step)),
    rows = l.portrait ? 1 : 2,
    room = cols * rows,
    shown = n > room ? room - 1 : n;
  const used = Math.min(n, room);
  const x0 = l.portrait ? l.build.x + (l.build.w - (Math.min(used, cols) * step - 7)) / 2 : l.build.x;
  // (one row sits at the foot; the second grows over it)
  const base = l.build.y + l.build.h - BADGE;
  const at = Array.from({ length: used }, (_, i) => rect(x0 + (i % cols) * step, base - (l.portrait ? 0 : (Math.ceil(used / cols) - 1 - Math.floor(i / cols)) * (BADGE + 6)), BADGE, BADGE));
  return { at, more: n - shown };
}

/** Offer directions by card position: left / up / right for three options, left / right for two. */
export const offerDirections = (n: number) =>
  n >= 3 ? (['left', 'up', 'right'] as const) : (['left', 'right'] as const);

/** What a tap at design-unit (x, y) sends: an offer direction, the L plate, the Rite, the build sheet or a socket letter. */
export function tapAction(l: Layout, x: number, y: number, choosing: number, sheet = false): string | null {
  const inside = (r: Layout['cast']) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  if (choosing) {
    const n = Math.min(3, choosing);
    const i = l.choicesFor(n).findIndex(inside);
    return i >= 0 ? offerDirections(n)[i] : null;
  }
  if (sheet && y < l.foot.y - 10) return 'build'; // (a tap over the open sheet puts it away)
  if (inside(l.store)) return 'slack'; // the L plate eases or arms the load
  if (inside(l.cast)) return 'cast';
  if (inside(l.build)) return 'build';
  const i = l.slots.findIndex(inside);
  return i >= 0 ? sockets[i].face : null;
}
