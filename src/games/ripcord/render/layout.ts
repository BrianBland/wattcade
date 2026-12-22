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
    relics = rect(W - PAD - 3 * 32, 4, 3 * 32, HEADER - 8);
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
    ask = rect(PAD, 0, W - 2 * PAD, HEADER);
    status = rect(PAD, HEADER, W / 2 - PAD - 6, ROW2);
    relics = rect(W - PAD - 3 * 32, HEADER + 1, 3 * 32, ROW2 - 2);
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
 * v8 (ripcord.v8): the reads inside the same two bands. The Demand's sigil heads the ask and the strain tag ends it;
 * the race (gap number, bar, verb) takes the objective slot with one relic badge fewer; the L plate takes the wild
 * chip's slot (captures are banked wilds there).
 */
export function v8Rects(l: Layout) {
  const { ask, objective: o, relics, toll } = l;
  const h = Math.min(32, ask.h - 7);
  const demand = rect(ask.x + 6, ask.y + 3, h, h);
  const strain = rect(ask.x + ask.w - 73, ask.y + 5, 67, ask.h - 12);
  const badges = rect(relics.x + 32, relics.y, relics.w - 32, relics.h);
  const right = badges.x - 6;
  const gap = rect(o.x, o.y, 62, o.h);
  const bx = gap.x + gap.w + 8;
  return {
    demand,
    strain,
    /** The ask's words, with the strain tag up and without it. */
    askTagged: rect(demand.x + demand.w + 8, ask.y, strain.x - 8 - (demand.x + demand.w + 8), ask.h),
    askBare: rect(demand.x + demand.w + 8, ask.y, ask.x + ask.w - 12 - (demand.x + demand.w + 8), ask.h),
    gap,
    race: rect(bx, toll.y, right - bx, toll.h),
    verb: rect(bx, o.y, right - bx, toll.y - o.y),
    badges,
    pedal: l.store,
    /** What a tap on the strain tag hits: the plaque's whole end, and in landscape the strip under it (44 CSS px). */
    strainHit: rect(strain.x - 6, ask.y, ask.x + ask.w - strain.x + 6, ask.h + (l.portrait ? 0 : STRIP)),
  };
}
export type V8Rects = ReturnType<typeof v8Rects>;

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

/** What a tap at design-unit (x, y) sends: an offer direction, the wild chip (v8: Slack), the Afterimage or a socket letter. */
export function tapAction(l: Layout, x: number, y: number, choosing: number, capture: boolean, v8 = false): string | null {
  const inside = (r: Layout['cast']) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  if (choosing) {
    const n = Math.min(3, choosing);
    const i = l.choicesFor(n).findIndex(inside);
    return i >= 0 ? offerDirections(n)[i] : null;
  }
  // v8: the strain tag and the L plate ease or arm the load.
  if (v8 && (inside(l.store) || inside(v8Rects(l).strainHit))) return 'slack';
  if (!v8 && capture && inside(l.store)) return 'store';
  if (inside(l.cast)) return 'cast';
  const i = l.slots.findIndex(inside);
  return i >= 0 ? sockets[i].face : null;
}
