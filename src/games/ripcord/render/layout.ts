import type { Insets } from '../../../contracts';
import { sockets } from '../sim/build';

// Screen layout in design units (u). Landscape fits 1060 × 580 u, portrait scales by width (720 u)
// and gives the world every unit between the timeline strip and a two-row deck. Chrome (header,
// effort strip and deck) stays at or under 28 % of the landscape height. The same rectangles drive
// drawing and pointer targets.
export type Rect = { x: number; y: number; w: number; h: number };
export const HEADER = 56,
  STRIP = 24,
  /** Smallest text in CSS px. Labels below this in design units are raised at draw time. */
  MIN_TEXT_PX = 18;
const LAND_DECK = 100,
  PORT_ROW1 = 60,
  PAD = 16;
// Socket diamond: four rhombi of half-diagonals a × b around a centre (Y top, Z left, A right, B bottom).
// Landscape lets its top tip rise 26 u above the deck, like the concept's plate. Portrait has room to grow.
export const DIAMOND = { land: { a: 58, b: 30 }, port: { a: 66, b: 36 } };
const PORT_ROW2 = 4 * DIAMOND.port.b + 8;

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

/** Non-overlapping hit rectangles inside the four rhombi of a diamond centred on (cx, cy). */
function diamond(cx: number, cy: number, a: number, b: number) {
  return {
    size: { a, b },
    centre: { x: cx, y: cy },
    // Visual centres of each socket's rhombus.
    centres: [
      { x: cx, y: cy - b },
      { x: cx - a, y: cy },
      { x: cx + a, y: cy },
      { x: cx, y: cy + b },
    ],
    slots: [
      rect(cx - a / 2, cy - 1.9 * b, a, 1.6 * b),
      rect(cx - 1.9 * a, cy - 0.7 * b, 1.4 * a, 1.4 * b),
      rect(cx + a / 2, cy - 0.7 * b, 1.4 * a, 1.4 * b),
      rect(cx - a / 2, cy + 0.3 * b, a, 1.6 * b),
    ],
  };
}

/** Offer cards: left / up / right for three options, left / right for two, centred. */
function cards(W: number, top: number, bottom: number, portrait: boolean) {
  const w = portrait ? 220 : 300,
    h = portrait ? 290 : 250,
    gap = portrait ? 14 : 24;
  const y = Math.round(top + Math.max(56, (bottom - top - h) / 2 + 12));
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
  const top = HEADER + STRIP;
  const deckH = portrait ? PORT_ROW1 + PORT_ROW2 : LAND_DECK;
  const deckTop = H - deckH;
  // The world keeps its original framing rules: it was tuned for a 166 u deck under the floor.
  const worldH = deckTop + 166;
  const ground = worldH - 205 - (worldH - 580) * 0.24;
  let slots: Rect[],
    centres: { x: number; y: number }[],
    centre: { x: number; y: number },
    size: { a: number; b: number };
  let store: Rect, reroll: Rect, hand: Rect, relics: Rect, cast: Rect, castLabel: Rect;
  if (!portrait) {
    const y = deckTop + 8;
    reroll = rect(PAD, y, 100, 84);
    store = rect(PAD + 108, y, 80, 84);
    const { a, b } = DIAMOND.land;
    ({ slots, centres, centre, size } = diamond(324, H - 3 - 1.9 * b, a, b));
    hand = rect(446, y, 162, 84);
    cast = rect(W - PAD - 92, deckTop + 4, 92, 92);
    castLabel = rect(cast.x - 128, y, 120, 84);
    relics = rect(614, deckTop + 22, Math.min(210, castLabel.x - 8 - 614), 56);
  } else {
    const r1 = deckTop + 2,
      r2 = deckTop + PORT_ROW1;
    hand = rect(PAD, r1, 260, 56);
    relics = rect(290, r1, W - PAD - 290, 56);
    const { a, b } = DIAMOND.port,
      mid = r2 + PORT_ROW2 / 2;
    reroll = rect(PAD, mid - 44, 100, 88);
    store = rect(PAD + 108, mid - 44, 80, 88);
    ({ slots, centres, centre, size } = diamond(350, mid, a, b));
    cast = rect(W - PAD - 92, mid - 46, 92, 92);
    castLabel = rect(cast.x - 128, mid - 46, 120, 92);
  }
  const header = rect(0, 0, W, HEADER),
    timeline = rect(0, HEADER, W, STRIP),
    deck = rect(0, deckTop, W, deckH);
  const ask = portrait ? rect(W / 2 - 140, 4, 280, 48) : rect(W / 2 - 180, 4, 360, 48);
  const banner = portrait ? rect(PAD, top + 8, W - 2 * PAD, 50) : rect(W / 2 - 230, top + 8, 460, 50);
  const objective = rect(W - PAD - 250, portrait ? banner.y + banner.h + 8 : top + 8, 250, 60);
  // One coach chip at a time, top left, clear of the hero, the banner and the objective.
  const coach = portrait ? rect(PAD, banner.y + banner.h + 8, 300, 36) : rect(PAD, top + 8, banner.x - 2 * PAD + 8, 36);
  const choicesFor = cards(W, top, deckTop, portrait);
  const choices = choicesFor(3);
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
    timeline,
    deck,
    reroll,
    store,
    slots,
    socketCentres: centres,
    diamond: centre,
    dia: size,
    hand,
    relics,
    cast,
    castLabel,
    banner,
    objective,
    coach,
    choices,
    choicesFor,
    offerTitle: rect(W / 2 - 300, choices[0].y - 52, 600, 40),
    offerHint: rect(W / 2 - 300, choices[0].y + choices[0].h + 12, 600, 32),
    /** Share of the screen height above the shell HUD that the game's own chrome covers. */
    chrome: (HEADER + STRIP + deckH) / H,
  };
}
export type Layout = ReturnType<typeof layout>;

/** Offer directions by card position: left / up / right for three options, left / right for two. */
export const offerDirections = (n: number) =>
  n >= 3 ? (['left', 'up', 'right'] as const) : (['left', 'right'] as const);

/** What a tap at design-unit (x, y) sends: an offer direction, the wild chip, the Afterimage or a socket letter. */
export function tapAction(l: Layout, x: number, y: number, choosing: number, capture: boolean): string | null {
  const inside = (r: Layout['cast']) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  if (choosing) {
    const n = Math.min(3, choosing);
    const i = l.choicesFor(n).findIndex(inside);
    return i >= 0 ? offerDirections(n)[i] : null;
  }
  if (capture && inside(l.store)) return 'store';
  if (inside(l.cast)) return 'cast';
  const i = l.slots.findIndex(inside);
  return i >= 0 ? sockets[i].face : null;
}
