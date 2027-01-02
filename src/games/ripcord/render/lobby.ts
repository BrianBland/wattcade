import type { Insets } from '../../../contracts';
import type { LobbyView, Row } from '../sim/lobby';
import { ivory, gold, red } from './art';
import { panel } from './hud';
import { body, drop, inked, label, outlined, setFloor, textW } from './hudKit';
import { drawBadge } from './icons';
import type { Rect } from './layout';
import { HAZARD, IRON, STEEL } from './reelsArt';
import { drawSigil } from './sigils';

// The lobby stands on the ride's first roof: the renderer draws the real opening shot and this lays the choices over
// it. One panel of rows (up and down move between them, left and right choose), the title, and a meter that fills as he
// spins. A new rider sees the ride lengths and nothing else to learn.

type G = CanvasRenderingContext2D;
export type LobbyLayout = {
  panel: Rect;
  /** Everything a row offers, in order. */
  rows: Partial<Record<Row, Rect[]>>;
  heads: Partial<Record<Row, Rect>>;
  bounties: Rect;
  meter: Rect;
  title: { x: number; y: number; size: number };
  /** Design units to CSS px. */
  k: number;
  /** Where the hero's feet may stand: the shot is framed above this (portrait) or beside the panel. */
  foot: number;
};

const GAP = 14,
  HEAD = 26,
  RULE = 26,
  PAD = 16;
const TALL: Record<Row, number> = { ride: 78, patron: HEAD + 60 + RULE, depth: HEAD + 50 + RULE, forge: HEAD + 106 + RULE };
const BOUNTIES = HEAD + 3 * 27,
  METER = 48;

/** Pure layout in CSS px: everything stands above the HUD (h - insets.bottom). Beside the hero on a wide screen, under
 *  him on a tall one. `counts`: how many choices each open row has. */
export function lobbyLayout(w: number, h: number, insets: Insets, counts: Partial<Record<Row, number>>): LobbyLayout {
  const tall = h > w;
  const left = insets.left + 14,
    right = w - insets.right - 14,
    top = insets.top + 14,
    bottom = h - insets.bottom - 14;
  const on = (['ride', 'patron', 'depth', 'forge'] as const).filter((r) => counts[r]);
  const need = on.reduce((n, r) => n + TALL[r] + GAP, 0) + BOUNTIES + GAP + METER + 2 * PAD;
  const wide = tall ? Math.min(640, right - left) : Math.min(540, (right - left) * 0.5);
  const room = bottom - top - (tall ? Math.min(330, (bottom - top) * 0.34) : 0);
  const k = Math.min(1, room / need, wide / 440);
  const pw = wide,
    ph = need * k;
  const box = { x: tall ? left + (right - left - pw) / 2 : right - pw, y: bottom - ph, w: pw, h: ph };
  const x = box.x + PAD * k,
    iw = box.w - 2 * PAD * k;
  let y = box.y + PAD * k;
  const rows: LobbyLayout['rows'] = {},
    heads: LobbyLayout['heads'] = {};
  const across = (n: number, ry: number, rh: number, gap = 10 * k) => Array.from({ length: n }, (_, i) => ({ x: x + (i * (iw + gap)) / n, y: ry, w: (iw + gap) / n - gap, h: rh }));
  for (const r of on) {
    const head = r === 'ride' ? 0 : HEAD * k,
      tail = r === 'ride' ? 0 : RULE * k;
    if (head) heads[r] = { x, y, w: iw, h: head };
    rows[r] = across(counts[r]!, y + head, TALL[r] * k - head - tail, r === 'depth' ? 4 * k : undefined);
    y += (TALL[r] + GAP) * k;
  }
  const bounties = { x, y, w: iw, h: BOUNTIES * k };
  y += (BOUNTIES + GAP) * k;
  const meter = { x, y, w: iw, h: METER * k };
  const size = Math.min(tall ? 96 : 84, (tall ? right - left : box.x - left) / 5.2);
  return { panel: box, rows, heads, bounties, meter, title: { x: left + 6, y: top + size * 0.55, size }, k, foot: tall ? box.y - 10 : bottom };
}

/** What the layout needs of the view. */
export const lobbyCounts = (s: LobbyView): Partial<Record<Row, number>> => ({
  ride: s.lengths.length,
  ...(s.rows.includes('patron') ? { patron: s.patrons.length } : {}),
  ...(s.rows.includes('depth') ? { depth: s.depths + 1 } : {}),
  ...(s.rows.includes('forge') ? { forge: s.stall.length } : {}),
});

/** One choice: a steel plate, lit and rimmed when it is the one picked, its rim bright while its row has the cursor. */
function tile(g: G, r: Rect, k: number, on: boolean, hot: boolean) {
  const c = on ? (hot ? HAZARD : '#a8842a') : IRON[4];
  panel(g, { x: r.x - 2 * k, y: r.y - 2 * k, w: r.w + 4 * k, h: r.h + 4 * k }, c, 10 * k);
  panel(g, r, on ? '#232b36' : IRON[1], 9 * k);
}

/** The panel and the title over the opening shot. */
export function drawLobby(g: G, s: LobbyView, w: number, h: number, insets: Insets, motion: number): LobbyLayout {
  const l = lobbyLayout(w, h, insets, lobbyCounts(s)),
    { k } = l;
  setFloor(Math.min(18, 18 * Math.max(0.75, k)));
  const hot = (r: Row) => s.row === r && s.rows.length > 1;
  const since = s.t - s.rang,
    kick = motion && since >= 0 && since < 0.25 ? 1 - since / 0.25 : 0;

  // The title: the name, and what he has done with it.
  const ti = l.title;
  outlined(g, 'Ripcord', ti.x, ti.y, ti.size, ivory, w, 'left');
  const tw = textW(g, 'Ripcord', ti.size);
  g.fillStyle = red;
  g.fillRect(ti.x + 2, ti.y + ti.size * 0.47, tw - 4, Math.max(4, ti.size * 0.07));
  const deeds = s.firstRide
    ? ['Run on your legs', 'Roll the soul the street asks for']
    : [s.rides + (s.rides === 1 ? ' ride' : ' rides') + (s.best.power ? ' · best power ' + s.best.power : ''), s.bossesSlain ? 'War Temple felled ×' + s.bossesSlain : s.scars.length ? 'The War Temple got away' : 'The War Temple waits'];
  deeds.forEach((d, i) => outlined(g, d, ti.x + 3, ti.y + ti.size * 0.47 + 28 + i * 26, 19, i ? STEEL[3] : gold, tw + 60, 'left'));

  const p = l.panel;
  g.globalAlpha = 0.86;
  panel(g, p, IRON[0], 16 * k);
  g.globalAlpha = 1;

  // The ride: its length.
  s.lengths.forEach((min, i) => {
    const r = l.rows.ride![i],
      on = i === s.choice,
      dy = on && s.row === 'ride' ? kick * 5 * k : 0,
      t = { ...r, y: r.y + dy };
    tile(g, t, k, on, hot('ride') || s.rows.length === 1);
    const cx = t.x + t.w / 2;
    inked(g, String(min), cx, t.y + t.h * 0.4, 38 * k, on ? HAZARD : STEEL[3], t.w);
    label(g, 'min', cx, t.y + t.h * 0.78, 18 * k, on ? ivory : STEEL[2], t.w);
  });

  const head = (r: Row, text: string) => {
    const a = l.heads[r]!;
    label(g, text, a.x + 2, a.y + a.h * 0.42, 18 * k, hot(r) ? HAZARD : STEEL[3], a.w, 'left');
  };
  const rule = (r: Row, text: string) => {
    const a = l.rows[r]![0],
      box = l.heads[r]!;
    body(g, text, box.x + 2, a.y + a.h + 15 * k, 19 * k, ivory, box.w, 'left');
  };
  if (l.rows.patron) {
    head('patron', 'Patron · ' + s.patrons[s.patron].name);
    s.patrons.forEach(({ soul }, i) => {
      const r = l.rows.patron![i],
        on = i === s.patron,
        d = Math.min(r.h - 8 * k, r.w - 8 * k);
      tile(g, r, k, on, hot('patron'));
      if (soul) drawSigil(g, soul, r.x + r.w / 2, r.y + r.h / 2, d);
      else label(g, 'None', r.x + r.w / 2, r.y + r.h / 2, 18 * k, on ? ivory : STEEL[2], r.w - 8 * k);
    });
    rule('patron', s.patrons[s.patron].rule);
  }
  if (l.rows.depth) {
    head('depth', 'Depth ' + s.depth + (s.depth ? ' · ' + s.depth * 20 + '% more ichor' : ''));
    l.rows.depth.forEach((r, i) => {
      tile(g, r, k, i === s.depth, hot('depth'));
      // Every rule up to the one picked is on.
      if (i && i < s.depth) panel(g, { x: r.x, y: r.y, w: r.w, h: r.h }, '#3a1620', 9 * k);
      label(g, String(i), r.x + r.w / 2, r.y + r.h / 2 + 1, 24 * k, i === s.depth ? HAZARD : i < s.depth ? red : STEEL[2], r.w);
    });
    rule('depth', s.rules[s.rules.length - 1]);
  }
  if (l.rows.forge) {
    head('forge', 'The Forge');
    const a = l.heads.forge!,
      n = String(s.ichor),
      nx = a.x + a.w - 4;
    label(g, n, nx, a.y + a.h * 0.42, 22 * k, ivory, 120, 'right');
    drop(g, nx - textW(g, n, 22 * k) - 13 * k, a.y + a.h * 0.42, 7 * k);
    s.stall.forEach((item, i) => {
      const r = l.rows.forge![i],
        on = hot('forge') && i === s.piece;
      tile(g, r, k, on, true);
      const u = r.h / 106;
      g.globalAlpha = item.afford ? 1 : 0.55;
      drawBadge(g, item.icon as Parameters<typeof drawBadge>[1], r.x + 28 * u, r.y + 28 * u, 20 * u, { family: item.family, rarity: item.rarity, name: item.name });
      g.globalAlpha = 1;
      const price = String(item.price);
      label(g, price, r.x + r.w - 10 * u, r.y + 28 * u, 22 * u, item.afford ? gold : STEEL[3], 70, 'right');
      drop(g, r.x + r.w - 10 * u - textW(g, price, 22 * u) - 12 * u, r.y + 28 * u, 7 * u, item.afford ? red : STEEL[2]);
      label(g, item.name, r.x + r.w / 2, r.y + 66 * u, 18 * u, item.afford ? ivory : STEEL[3], r.w - 14 * u);
      // How close he is to it.
      g.fillStyle = IRON[3];
      g.fillRect(r.x + 10 * u, r.y + r.h - 16 * u, r.w - 20 * u, 6 * u);
      g.fillStyle = item.afford ? gold : red;
      g.fillRect(r.x + 10 * u, r.y + r.h - 16 * u, (r.w - 20 * u) * Math.min(1, s.ichor / item.price), 6 * u);
    });
  }

  if (l.rows.forge && s.stall[s.piece]) rule('forge', s.stall[s.piece].short);

  // This ride's bounties.
  const b = l.bounties;
  label(g, 'Bounties', b.x + 2, b.y + 11 * k, 18 * k, STEEL[3], b.w, 'left');
  s.bounties.forEach((x, i) => {
    const y = b.y + (HEAD + 13 + i * 27) * k;
    g.fillStyle = IRON[3];
    g.fillRect(b.x + 3 * k, y - 7 * k, 14 * k, 14 * k);
    g.fillStyle = IRON[0];
    g.fillRect(b.x + 6 * k, y - 4 * k, 8 * k, 8 * k);
    label(g, x.text, b.x + 28 * k, y, 19 * k, ivory, b.w - 90 * k, 'left');
    label(g, '8', b.x + b.w - 4, y, 19 * k, gold, 40, 'right');
    drop(g, b.x + b.w - 4 - 22 * k, y, 6 * k);
  });

  // Spin to start.
  const m = l.meter;
  panel(g, { x: m.x - 2, y: m.y - 2, w: m.w + 4, h: m.h + 4 }, HAZARD, 10 * k);
  panel(g, m, IRON[0], 9 * k);
  if (s.start > 0) {
    g.save();
    g.beginPath();
    g.rect(m.x, m.y, m.w * s.start, m.h);
    g.clip();
    panel(g, m, HAZARD, 9 * k);
    g.restore();
  }
  const say = s.start > 0 ? 'Keep spinning' : s.row === 'forge' ? 'Spin to start' : 'Spin, or press A';
  if (s.start > 0) label(g, say, m.x + m.w / 2, m.y + m.h / 2 + 1, 24 * k, s.start > 0.5 ? IRON[0] : ivory, m.w);
  else inked(g, say, m.x + m.w / 2, m.y + m.h / 2 + 1, 24 * k, HAZARD, m.w);
  return l;
}

/** What a tap on the lobby means. */
export function lobbyTap(l: LobbyLayout, x: number, y: number): { row: Row; to: number } | { start: true } | null {
  for (const [row, list] of Object.entries(l.rows) as [Row, Rect[]][]) {
    const to = list.findIndex((r) => inside(r, x, y));
    if (to >= 0) return { row, to };
  }
  return inside(l.meter, x, y) ? { start: true } : null;
}
export const inside = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
