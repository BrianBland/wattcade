import type { Spoil } from '../sim/forge';
import type { RunView } from '../sim/lobby';
import type { Rune } from '../sim/types';
import { clamp01, gold, ivory, red } from './art';
import { panel } from './hud';
import { drop, inked, label, mint, setFloor, textW } from './hudKit';
import type { Rect } from './layout';
import { HAZARD, IRON, STEEL } from './reelsArt';
import { drawSigil } from './sigils';

// The ride's last card: what became of the War Temple, the build that did it, the ichor it bled line by line, the
// bounties, and what the Forge makes next. It deals itself out over a few seconds, the total counting up as it goes.

type G = CanvasRenderingContext2D;
export type EndCard = {
  ending: 'fallen' | 'crippled' | 'whole' | null;
  name: string;
  slots: readonly Rune[];
  minutes: number;
  kills: number;
  gates: string;
  vaults: number;
  deaths: number;
  run: RunView;
};
/** Seconds the card stays up. */
export const CARD_S = 14;
const ROWS: readonly [Spoil, string][] = [['gates', 'Gates'], ['vaults', 'Vaults'], ['bosses', 'Bosses'], ['efforts', 'Overkills'], ['bounties', 'Bounties'], ['ride', 'Ride ridden']];
const FATE = {
  fallen: ['The War Temple fell', gold],
  crippled: ['The War Temple limps', HAZARD],
  whole: ['The War Temple stands', red],
} as const;
const W = 620,
  H = 600;

/** Pure layout: the card's box inside the area above the HUD, and its scale. */
export function buildCardRect(w: number, h: number, bottomInset: number): Rect & { k: number } {
  const ah = h - bottomInset,
    k = Math.min(1.25, (w - 24) / W, (ah - 16) / H);
  return { x: (w - W * k) / 2, y: Math.max(8, (ah - H * k) / 2), w: W * k, h: H * k, k };
}

/** `age`: seconds since the ride ended. */
export function drawBuildCard(g: G, w: number, h: number, bottomInset: number, c: EndCard, age: number, motion: number) {
  const r = buildCardRect(w, h, bottomInset),
    { k } = r;
  const t = motion ? age : 99,
    /** How far a part that starts at `at` has come in. */
    come = (at: number, len = 0.3) => clamp01((t - at) / len);
  g.save();
  g.globalAlpha = 0.66 * come(0, 0.5);
  g.fillStyle = IRON[0];
  g.fillRect(0, 0, w, h);
  g.globalAlpha = come(0.1);
  g.translate(r.x, r.y + (1 - come(0.1)) * 26);
  g.scale(k, k);
  setFloor(18 * Math.min(1, 1 / k));
  panel(g, { x: -3, y: -3, w: W + 6, h: H + 6 }, STEEL[1], 20);
  panel(g, { x: 0, y: 0, w: W, h: H }, IRON[1], 18);

  // His fate, and who he was.
  const [fate, tint] = FATE[c.ending ?? 'whole'];
  const pop = 1 + (1 - come(0.2, 0.25)) * 0.25;
  g.save();
  g.translate(W / 2, 46);
  g.scale(pop, pop);
  inked(g, c.ending ? fate : 'The ride is over', 0, 0, 40, tint, W - 48);
  g.restore();
  const what = [c.name, c.minutes + ' min', c.run.depth ? 'Depth ' + c.run.depth : '', c.deaths ? 'hanged ×' + c.deaths : ''].filter(Boolean).join(' · ');
  label(g, what, W / 2, 86, 20, STEEL[3], W - 48);

  // The hand he finished on, and the ride in four numbers.
  c.slots.forEach((rune, i) => {
    const x = 24 + i * 58;
    panel(g, { x, y: 108, w: 52, h: 52 }, IRON[0], 7);
    drawSigil(g, rune, x + 26, 134, 46);
  });
  const facts: [string, string][] = [['Power', String(c.run.peak)], ['Gates', c.gates], ['Vaults', String(c.vaults)], ['Kills', String(c.kills)]];
  facts.forEach(([what, n], i) => {
    const x = 300 + i * 82;
    inked(g, n, x, 124, 28, i ? ivory : gold, 76);
    const best = !i && c.run.record;
    label(g, best ? 'Best yet' : what, x, 150, 18, best ? mint : STEEL[2], 78);
  });

  // What the ride bled, counting up.
  const spoils = ROWS.map(([id, text]) => ({ text, n: c.run.spoils[id] ?? 0 })).filter((x) => x.n > 0);
  const top = 196,
    left = 24,
    colW = 268;
  label(g, 'Ichor', left, top, 20, STEEL[3], 120, 'left');
  let sum = 0;
  spoils.forEach((x, i) => {
    const at = 0.7 + i * 0.28,
      a = come(at, 0.2),
      y = top + 34 + i * 29;
    sum += x.n * a;
    if (!a) return;
    const was = g.globalAlpha;
    g.globalAlpha = was * a;
    label(g, x.text, left, y, 20, ivory, 180, 'left');
    label(g, String(Math.round(x.n)), left + colW, y, 20, gold, 70, 'right');
    drop(g, left + colW - textW(g, String(Math.round(x.n)), 20) - 12, y, 6.5);
    g.globalAlpha = was;
  });
  const total = '+' + Math.round(sum);
  inked(g, total, left + colW, top, 30, ivory, 120, 'right');
  drop(g, left + colW - textW(g, total, 30) - 15, top, 9);

  // The bounties: paid, or how close.
  const bx = 328,
    bw = W - bx - 24,
    from = 0.9 + spoils.length * 0.28;
  label(g, 'Bounties', bx, top, 20, STEEL[3], bw, 'left');
  c.run.bounties.forEach((b, i) => {
    const y = top + 34 + i * 52,
      done = b.at >= b.need,
      a = come(from + i * 0.25, 0.2);
    if (!a) return;
    const was = g.globalAlpha;
    g.globalAlpha = was * a;
    label(g, b.text, bx, y, 19, done ? mint : ivory, bw, 'left');
    g.fillStyle = IRON[3];
    g.fillRect(bx, y + 15, bw - 74, 7);
    g.fillStyle = done ? mint : gold;
    g.fillRect(bx, y + 15, (bw - 74) * Math.min(1, b.at / b.need) * a, 7);
    label(g, done ? 'Paid' : Math.floor(b.at) + '/' + b.need, bx + bw, y + 18, 18, done ? mint : STEEL[3], 70, 'right');
    g.globalAlpha = was;
  });

  // What is next: a Depth opened, and the next piece at the Forge.
  const ny = 424,
    na = come(from + 0.9);
  g.globalAlpha *= na;
  if (na) {
    panel(g, { x: 18, y: ny, w: W - 36, h: 78 }, IRON[3], 12);
    panel(g, { x: 20, y: ny + 2, w: W - 40, h: 74 }, IRON[0], 11);
    const n = c.run.next;
    if (n) {
      const have = Math.min(1, c.run.ichor / n.price);
      label(g, n.afford ? 'Ready at the Forge' : 'Next at the Forge', 36, ny + 22, 18, n.afford ? mint : STEEL[3], 300, 'left');
      inked(g, n.name, 36, ny + 49, 24, ivory, 330, 'left');
      const text = Math.min(c.run.ichor, 9999) + '/' + n.price;
      label(g, text, W - 36, ny + 24, 22, n.afford ? gold : ivory, 150, 'right');
      drop(g, W - 36 - textW(g, text, 22) - 13, ny + 24, 7);
      g.fillStyle = IRON[3];
      g.fillRect(W - 236, ny + 46, 200, 10);
      g.fillStyle = n.afford ? gold : red;
      g.fillRect(W - 236, ny + 46, 200 * have * come(from + 1.1, 0.8), 10);
    } else inked(g, 'The Forge is cold: everything is made', W / 2, ny + 40, 22, gold, W - 80);
  }
  const ly = 552;
  if (c.run.opened) inked(g, 'Depth ' + (c.run.depth + 1) + ' opens', W / 2, ly, 32, red, W - 60);
  else {
    const last = c.ending === 'fallen' ? 'Go deeper: it pays more' : c.ending === 'crippled' ? 'It limps home. Finish it.' : 'It remembers you';
    label(g, last, W / 2, ly, 24, STEEL[3], W - 60);
  }
  g.restore();
}
