import type { BuildView, Soul } from '../sim/types';
import { gold, ivory } from './art';
import { dim, inked, label, mint, outlined } from './hudKit';
import type { HudState } from './hud';
import { drawBadge } from './icons';
import { badgeRects, type Layout, type Rect } from './layout';
import { IRON, STEEL } from './reelsArt';
import { colorOf, drawSigil } from './sigils';
import { HEAT } from './v8Hud';
import { soulWord } from './v8View';

// What he holds: a badge per upgrade in the build strip, the newest one named as it is taken, and the sheet that lists
// them all with what they do (opened from the strip or from Pause).

type G = CanvasRenderingContext2D;
type Held = BuildView['cards'][number];
const SOULS: readonly Soul[] = ['Maw', 'Blood', 'Volt', 'Siren'];
/** Seconds a new upgrade is named. */
const NEW_S = 6;

/** The upgrade taken last (renderer state): a card that wasn't held a moment ago, or a level more on one that was. */
const gained = { names: null as string | null, t: -1, at: -9, card: null as Held | null };
export function gainedOf(s: Pick<HudState, 't' | 'build'>): { card: Held; age: number } | null {
  const names = s.build.cards.map((c) => c.name).join('|');
  // (the first look and a jump in time only take stock)
  if (gained.names === null || s.t < gained.t || s.t - gained.t > 4) gained.card = null;
  else if (names !== gained.names) {
    const had = new Set(gained.names.split('|'));
    gained.card = s.build.cards.find((c) => !had.has(c.name)) ?? null;
    gained.at = s.t;
  }
  gained.names = names;
  gained.t = s.t;
  return gained.card && s.t - gained.at < NEW_S ? { card: gained.card, age: s.t - gained.at } : null;
}

const badge = (g: G, c: Held, r: Rect) => drawBadge(g, c.icon, r.x + r.w / 2, r.y + r.h / 2, r.w / 2, { ...(c.family ? { family: c.family } : {}), name: c.name, rarity: c.rarity });

/** The strip: every upgrade he holds, oldest first, an aspect's level in pips on its foot. */
export function buildStrip(g: G, s: HudState, l: Layout, motion: number) {
  const cards = s.build.cards;
  if (!cards.length) return;
  const fresh = gainedOf(s);
  const { at, more } = badgeRects(l, cards.length);
  at.forEach((r, i) => {
    if (more && i === at.length - 1) {
      outlined(g, '+' + more, r.x + r.w / 2, r.y + r.h / 2, 20, ivory, r.w);
      return;
    }
    const c = cards[i];
    if (fresh?.card.id === c.id) {
      const k = motion ? 0.5 + 0.5 * Math.sin(fresh.age * 6) : 1;
      g.globalAlpha = 0.35 + 0.65 * k;
      g.strokeStyle = gold;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(r.x + r.w / 2, r.y + r.h / 2, r.w / 2 + 2, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    }
    badge(g, c, r);
    if (c.kind === 'aspect')
      for (let n = 0; n <= c.rarity && n < 3; n++) {
        g.fillStyle = IRON[0];
        g.fillRect(r.x + r.w / 2 - (c.rarity + 1) * 4 + n * 8 - 1, r.y + r.h - 6, 8, 8);
        g.fillStyle = gold;
        g.fillRect(r.x + r.w / 2 - (c.rarity + 1) * 4 + n * 8 + 0.5, r.y + r.h - 4.5, 5, 5);
      }
  });
}

/** Pure: the sheet's panel, a cell per soul, a row per card. */
export function sheetRects(l: Layout, n: number) {
  const top = l.status.y,
    w = l.portrait ? l.W - 24 : Math.min(860, l.W - 24),
    x = (l.W - w) / 2,
    cols = l.portrait ? 1 : 2,
    room = l.foot.y - 14 - top - 118;
  const lines = Math.max(1, Math.ceil(n / cols)),
    rowH = Math.min(54, room / lines);
  const panel: Rect = { x, y: top, w, h: 118 + Math.max(1, lines) * rowH };
  const cw = (w - 32) / 4,
    rw = (w - 32) / cols;
  return {
    panel,
    title: { x: x + 16, y: top + 8, w: w - 32, h: 30 },
    souls: SOULS.map((_, i): Rect => ({ x: x + 16 + i * cw, y: top + 44, w: cw, h: 56 })),
    rows: Array.from({ length: n }, (_, i): Rect => ({ x: x + 16 + (i % cols) * rw, y: top + 112 + Math.floor(i / cols) * rowH, w: rw - 8, h: rowH })),
  };
}
/** The sheet: what each soul does for him in this zone, then every upgrade and its one line. */
export function buildSheet(g: G, s: HudState, l: Layout) {
  const cards = s.build.cards,
    r = sheetRects(l, cards.length),
    v = s.v8;
  g.fillStyle = 'rgba(7,9,13,.9)';
  g.fillRect(r.panel.x, r.panel.y, r.panel.w, r.panel.h);
  g.fillStyle = v.demand ? colorOf(v.demand) : STEEL[2];
  g.fillRect(r.panel.x, r.panel.y, r.panel.w, 3);
  inked(g, 'Your build', r.title.x, r.title.y + 16, 24, gold, r.title.w * 0.6, 'left');
  inked(g, 'Tap to close', r.title.x + r.title.w, r.title.y + 16, 18, STEEL[3], r.title.w * 0.4, 'right');
  SOULS.forEach((soul, i) => {
    const c = r.souls[i],
      held = cards.find((k) => k.kind === 'aspect' && k.family === soul),
      word = soulWord(v, soul, held ? 1 : 0);
    drawSigil(g, soul, c.x + 24, c.y + 28, 42, { tier: 'bold' });
    inked(g, soul, c.x + 52, c.y + 16, 20, colorOf(soul), c.w - 56, 'left');
    if (word) inked(g, word, c.x + 52, c.y + 40, 18, word === 'Boost' ? mint : word === 'Heavy' ? HEAT : dim, c.w - 56, 'left');
  });
  if (!cards.length) label(g, 'No upgrades yet: pick a card when one is dealt', r.panel.x + r.panel.w / 2, r.panel.y + r.panel.h - 28, 18, STEEL[3], r.panel.w - 32);
  cards.forEach((c, i) => {
    const q = r.rows[i],
      d = Math.min(44, q.h - 4);
    badge(g, c, { x: q.x, y: q.y + (q.h - d) / 2, w: d, h: d });
    inked(g, c.name, q.x + 54, q.y + q.h / 2 - 11, 20, ivory, q.w - 58, 'left');
    label(g, c.short, q.x + 54, q.y + q.h / 2 + 12, 18, STEEL[3], q.w - 58, 'left');
  });
}
/** An upgrade's name in its soul's colour (gold when it has none). */
export const cardColor = (c: Held) => (c.family ? colorOf(c.family) : gold);
