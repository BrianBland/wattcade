import type { Insets } from '../../../contracts';
import { sockets } from '../sim/build';

// Screen layout in design units (u). Landscape fits 1060 × 580 u, portrait scales by width (720 u).
// The HUD is two bands and nothing in between: a slim top bar (status or banner, the ask, the
// objective) over an 8 u effort strip, and the deck at the bottom, whose hero is a cabinet of four
// big reels. The world owns every unit between them, so no chip ever sits over the hero or a boss.
// In landscape the two bands cover at most `COVER` of the height when the screen allows it. The same
// rectangles drive drawing and pointer targets.
export type Rect = { x: number; y: number; w: number; h: number };
export const HEADER = 40,
  STRIP = 8,
  /** Smallest text in CSS px. Labels below this in design units are raised at draw time. */
  MIN_TEXT_PX = 18,
  /** Landscape share of the height the HUD bands may cover (the deck shrinks to fit, down to `DECK_MIN`). */
  COVER = 0.24;
/** The shell's corner Menu button (GameModule.chrome): 10 px of margin, 55 × 44 px, a little air (CSS px). */
export const MENU_CSS = 70;
/** Portrait's second top row (status / objective). */
const ROW2 = 30;
const DECK_MIN = 88,
  DECK_MAX = 124,
  PAD = 12;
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
  return (n: number) => {
    const total = n * w + (n - 1) * gap,
      x0 = (W - total) / 2;
    return Array.from({ length: n }, (_, i) => rect(x0 + i * (w + gap), y, w, h));
  };
}

export function layout(width: number, height: number, insets: Insets) {
  const w = Math.max(1, width - insets.left - insets.right),
    h = Math.max(1, height - insets.top - insets.bottom);
  const portrait = h > w;
  const scale = portrait ? w / 720 : Math.min(w / 1060, h / 580);
  const W = w / scale,
    H = h / scale;
  // Portrait stacks a second top row (status / objective) under the ask.
  const top = portrait ? HEADER + ROW2 + STRIP : HEADER + STRIP;
  // The shell's Menu button stands over the top-right corner.
  const right = W - Math.max(PAD, MENU_CSS / scale);
  let deckH: number;
  let store: Rect, reroll: Rect, hand: Rect, relics: Rect, cast: Rect, castLabel: Rect, cab: ReturnType<typeof cabinet>;
  let ask: Rect, status: Rect, objective: Rect, timeline: Rect, health: Rect, toll: Rect;
  if (!portrait) {
    deckH = Math.floor(Math.max(DECK_MIN, Math.min(DECK_MAX, COVER * H - top)));
    const y = H - deckH;
    // Windows fill the deck's height (the button letters sit in their corners).
    const winH = deckH - 14;
    reroll = rect(PAD, y + 8, 84, deckH - 16);
    store = rect(PAD + 90, y + 8, 64, deckH - 16);
    cab = cabinet(PAD + 162, y, 88, winH, 10, 12, 8, 6);
    const m = Math.min(92, deckH - 8);
    cast = rect(W - PAD - m, y + (deckH - m) / 2, m, m);
    castLabel = rect(W - PAD - 92 - 134, y + 8, 128, deckH - 16);
    const hx = cab.box.x + cab.box.w + 10;
    hand = rect(hx, y + 8, castLabel.x - 8 - hx, deckH - 16);
    ask = rect(W / 2 - 185, 0, 370, HEADER);
    status = rect(PAD, 0, ask.x - 2 * PAD, HEADER);
    relics = rect(right - 3 * 32, 4, 3 * 32, HEADER - 8);
    objective = rect(ask.x + ask.w + PAD, 0, relics.x - 6 - (ask.x + ask.w + PAD), HEADER);
    timeline = rect(0, HEADER, W, STRIP);
    health = rect(status.x, 24, status.w - 8, 13);
    toll = rect(objective.x, 24, objective.w, 13);
  } else {
    // Portrait diet (≤ 26 % of the play height at 820 × 1180 over the shell bar): drums as tall as
    // landscape's (≈ 105 CSS px), one slim row under them for the bank, the wild chip, the hand and
    // the Afterimage.
    const winH = 92,
      row2 = 58;
    deckH = 8 + winH + 4 + row2 + 6;
    const y = H - deckH;
    const winW = (W - 2 * PAD - 2 * 14 - 3 * 12) / 4;
    cab = cabinet(PAD, y, winW, winH, 12, 14, 8, 6);
    const r2 = y + 8 + winH + 4 + 2;
    const rh = row2 - 6;
    reroll = rect(PAD, r2, 112, rh);
    store = rect(PAD + 118, r2, 64, rh);
    cast = rect(W - PAD - rh, r2, rh, rh);
    castLabel = rect(cast.x - 128, r2, 122, rh);
    hand = rect(PAD + 190, r2, castLabel.x - 8 - (PAD + 190), rh);
    ask = rect(PAD, 0, right - PAD, HEADER);
    status = rect(PAD, HEADER, W / 2 - PAD - 6, ROW2);
    relics = rect(right - 3 * 32, HEADER + 1, 3 * 32, ROW2 - 2);
    objective = rect(W / 2 + 6, HEADER, relics.x - 6 - (W / 2 + 6), ROW2);
    timeline = rect(0, HEADER + ROW2, W, STRIP);
    health = rect(status.x, HEADER + 17, status.w - 6, 12);
    toll = rect(objective.x, HEADER + 17, objective.w, 12);
  }
  const deckTop = H - deckH;
  // The world keeps its original framing rules: it was tuned for a 166 u deck under the floor.
  const worldH = deckTop + 166;
  const ground = worldH - 205 - (worldH - 580) * 0.24;
  const header = rect(0, 0, W, top - STRIP),
    deck = rect(0, deckTop, W, deckH);
  const choicesFor = cards(W, top, portrait);
  const choices = choicesFor(3);
  const trayW = choices[2].x + choices[2].w - choices[0].x,
    headY = choices[0].y - TRAY_HEAD;
  return {
    W,
    H,
    scale,
    portrait,
    x: insets.left,
    y: insets.top,
    /** Smallest font in design units so text never drops under MIN_TEXT_PX CSS px. */
    minFont: MIN_TEXT_PX / scale + 0.01,
    ground,
    /** The world's own frame: it draws from `top` to `bottom` and frames its floor with a virtual height. */
    world: { top, bottom: deckTop, H: worldH },
    header,
    ask,
    /** The top bar's left slot: a banner when one is up, else a coach chip, else the stage and its clock. */
    status,
    objective,
    /** v4 stakes: the health bar along the foot of the status slot, the blind's toll meter along the objective's. */
    health,
    toll,
    timeline,
    deck,
    reroll,
    store,
    /** The reel cabinet: its box and the four windows left to right (`REEL_ORDER`). */
    cabinet: cab.box,
    windows: cab.windows,
    /** Per socket (Y, Z, A, B): its reel window, and the hit rectangle around it. */
    reels: cab.reels,
    slots: cab.slots,
    hand,
    relics,
    cast,
    castLabel,
    choices,
    choicesFor,
    /** The tray's title (left of its head row) and its key hint (right). */
    offerTitle: rect(choices[0].x, headY, Math.round(trayW * 0.56), TRAY_HEAD - 4),
    offerHint: rect(choices[0].x + Math.round(trayW * 0.56) + 8, headY, trayW - Math.round(trayW * 0.56) - 8, TRAY_HEAD - 4),
    /** Everything the open tray covers: its head row and cards (the world shows round it). */
    tray: rect(choices[0].x - 6, headY - 4, trayW + 12, TRAY_HEAD + choices[0].h + 10),
    /** Share of the screen above the shell HUD that the game's own chrome covers (both bands). */
    chrome: (top + deckH) / H,
  };
}
export type Layout = ReturnType<typeof layout>;

/**
 * v8 (ripcord.v8): no bands. The world runs to all four edges and the HUD is a handful of small parts over it: the
 * effort strip along the very top, the ask in a pill under it, the ride's clock (and the health bar, while it says
 * something) on the left, the race on the right beside the shell's Menu button, and the four reels at the foot with
 * the bank, the L plate and the Rite medallion against their sides. `foot` is where the hero's ground must stop, so
 * the reels only ever cover what is under the road. The parts keep `layout`'s names, so the reels, the card tray, the
 * titles and the taps read either one.
 */
export function leanLayout(width: number, height: number, insets: Insets) {
  const base = layout(width, height, insets);
  const { W, H, scale, portrait } = base;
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
  const choicesFor = cards(W, statusY - 4, portrait);
  const choices = choicesFor(3);
  const trayW = choices[2].x + choices[2].w - choices[0].x,
    headY = choices[0].y - TRAY_HEAD,
    titleW = Math.round(trayW * 0.56);
  return {
    ...base,
    world: { top: 0, bottom: H, H: base.world.H },
    header: ask,
    ask,
    status,
    objective: rect(raceX, raceY, raceW, 32),
    health,
    toll: race,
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
    choices,
    choicesFor,
    offerTitle: rect(choices[0].x, headY, titleW, TRAY_HEAD - 4),
    offerHint: rect(choices[0].x + titleW + 8, headY, trayW - titleW - 8, TRAY_HEAD - 4),
    tray: rect(choices[0].x - 6, headY - 4, trayW + 12, TRAY_HEAD + choices[0].h + 10),
    clock,
    gap,
    race,
    /** Everything along the foot of the screen; the road stays above its top edge. */
    foot,
    /** The top parts end here (a boss's head stays under it). */
    clearTop: statusY,
    lean: true as const,
  };
}
export type LeanLayout = ReturnType<typeof leanLayout>;

/** Every rectangle the lean HUD paints on a plain stretch of road (design units), at its fullest. */
export const leanRects = (l: LeanLayout): Record<string, Rect> => ({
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

/** Every rectangle the HUD paints during play (design units): the two bands. Nothing floats in the world. */
export const hudRects = (l: Layout): Rect[] => [rect(0, 0, l.W, l.world.top), l.deck];

/** Measured share of the area above the shell HUD that `hudRects` cover (overlaps counted once). */
export function hudCoverage(l: Layout): number {
  // The bands are full-width rows: sum their heights inside [0, H], merged.
  const rows = hudRects(l)
    .map((r) => [Math.max(0, r.y), Math.min(l.H, r.y + r.h)] as const)
    .sort((a, b) => a[0] - b[0]);
  let covered = 0,
    end = -Infinity;
  for (const [a, b] of rows) {
    const from = Math.max(a, end);
    if (b > from) covered += b - from;
    end = Math.max(end, b);
  }
  return covered / l.H;
}

/** Offer directions by card position: left / up / right for three options, left / right for two. */
export const offerDirections = (n: number) =>
  n >= 3 ? (['left', 'up', 'right'] as const) : (['left', 'right'] as const);

/** What a tap at design-unit (x, y) sends: an offer direction, the wild chip (v8: the L plate), the Afterimage or a socket letter. */
export function tapAction(l: Layout, x: number, y: number, choosing: number, capture: boolean, v8 = false): string | null {
  const inside = (r: Layout['cast']) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  if (choosing) {
    const n = Math.min(3, choosing);
    const i = l.choicesFor(n).findIndex(inside);
    return i >= 0 ? offerDirections(n)[i] : null;
  }
  // v8: the L plate eases or arms the load.
  if (inside(l.store) && (v8 || capture)) return v8 ? 'slack' : 'store';
  if (inside(l.cast)) return 'cast';
  const i = l.slots.findIndex(inside);
  return i >= 0 ? sockets[i].face : null;
}
