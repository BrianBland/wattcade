// The ride card the renderer shows at the end: a gunmetal plate with a hazard band, the final four
// sigils, the build, the tallies and the stakes (runs, deaths, blinds cleared). Canvas 2D, renderer only.
import type { Rune } from '../sim/types';
import { colorOf, drawSigil } from './sigils';
import { HAZARD, STEEL } from './reelsArt';

export type BuildCard = {
  name: string;
  slots: readonly string[];
  hand: string;
  mods: readonly string[];
  kills: number;
  score: number;
  slain: boolean;
  oath: string;
  minutes: number;
  /** v4 stakes: the run the ride ended on, deaths and blinds whose toll was paid (absent: not shown). */
  runs?: number;
  deaths?: number;
  blinds?: number;
};

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const IVORY = '#f2f5fa',
  CRIMSON = '#e8203a';

/** Pure layout: the card's box inside the area above the HUD. */
export function buildCardRect(w: number, h: number, bottomInset: number) {
  const ah = h - bottomInset;
  const cw = Math.min(w * 0.86, 560),
    ch = Math.min(ah * 0.86, 420);
  return { x: (w - cw) / 2, y: Math.max(8, (ah - ch) / 2), w: cw, h: ch };
}

/** The stakes line: "Run 3 · 2 deaths · 1 blind cleared" (empty without stakes). */
export function stakesLine(c: Pick<BuildCard, 'runs' | 'deaths' | 'blinds'>): string {
  if (c.runs == null && c.deaths == null && c.blinds == null) return '';
  const bits: string[] = [];
  if (c.runs != null) bits.push('Run ' + c.runs);
  if (c.deaths != null) bits.push(c.deaths === 0 ? 'never hanged' : c.deaths + (c.deaths === 1 ? ' death' : ' deaths'));
  if (c.blinds != null) bits.push(c.blinds + (c.blinds === 1 ? ' blind' : ' blinds') + ' cleared');
  return bits.join('  ·  ');
}

const font = (weight: number, px: number) => `${weight} ${Math.max(18, Math.round(px))}px ${FONT}`;

function hazardBand(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = '#0b0d12';
  g.fillRect(x, y, w, h);
  g.fillStyle = HAZARD;
  for (let sx = x - h; sx < x + w + h; sx += h * 2) {
    g.beginPath();
    g.moveTo(sx, y + h);
    g.lineTo(sx + h, y);
    g.lineTo(sx + 2 * h, y);
    g.lineTo(sx + h, y + h);
    g.closePath();
    g.fill();
  }
  g.restore();
}

function rivet(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.fillStyle = '#07090d';
  g.beginPath();
  g.arc(x, y + 1, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = STEEL[2];
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = STEEL[4];
  g.fillRect(x - r * 0.4, y - r * 0.5, r * 0.5, r * 0.4);
}

/** `k` 0..1 fades the card in. */
export function drawBuildCard(g: CanvasRenderingContext2D, w: number, h: number, bottomInset: number, c: BuildCard, k: number) {
  const r = buildCardRect(w, h, bottomInset);
  g.save();
  g.globalAlpha = 0.72 * k;
  g.fillStyle = '#05070a';
  g.fillRect(0, 0, w, h);
  g.globalAlpha = k;
  g.translate(0, (1 - k) * 24);
  const u = r.h / 420;
  // A gunmetal plate: steel rim, ink seam, a hazard band across the head, a rivet in each corner.
  const v = g.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
  v.addColorStop(0, '#1f2733');
  v.addColorStop(1, '#0d1117');
  g.fillStyle = v;
  g.fillRect(r.x, r.y, r.w, r.h);
  g.strokeStyle = STEEL[2];
  g.lineWidth = 3;
  g.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3);
  g.strokeStyle = '#07090d';
  g.lineWidth = 2;
  g.strokeRect(r.x + 8, r.y + 8, r.w - 16, r.h - 16);
  hazardBand(g, r.x + 3, r.y + 3, r.w - 6, 12 * u);
  for (const [x, y] of [
    [r.x + 16, r.y + 28 * u],
    [r.x + r.w - 16, r.y + 28 * u],
    [r.x + 16, r.y + r.h - 16],
    [r.x + r.w - 16, r.y + r.h - 16],
  ])
    rivet(g, x, y, 4 * u);
  const cx = r.x + r.w / 2;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = STEEL[3];
  g.font = font(600, 18 * u);
  g.fillText(c.minutes + ' MINUTES' + (c.oath !== 'none' ? '  ·  OATH OF ' + c.oath.toUpperCase() : ''), cx, r.y + 36 * u, r.w - 60);
  g.fillStyle = IVORY;
  g.font = font(800, 34 * u);
  g.fillText(c.name, cx, r.y + 70 * u, r.w - 40);
  // The last four sockets, their sigils in sunken wells rimmed in their colour.
  const size = 62 * u,
    gap = 14 * u,
    x0 = cx - (4 * size + 3 * gap) / 2,
    y0 = r.y + 98 * u;
  c.slots.forEach((rune, i) => {
    const x = x0 + i * (size + gap);
    g.fillStyle = '#07090d';
    g.fillRect(x, y0, size, size);
    g.strokeStyle = colorOf(rune as Rune) ?? IVORY;
    g.lineWidth = 2;
    g.strokeRect(x + 2, y0 + 2, size - 4, size - 4);
    if (!drawSigil(g, rune as Rune, x + size / 2, y0 + size / 2, size - 10, 3)) {
      g.fillStyle = colorOf(rune as Rune) ?? IVORY;
      g.font = font(800, 14 * u);
      g.fillText(rune, x + size / 2, y0 + size / 2, size - 6);
    }
  });
  g.fillStyle = HAZARD;
  g.font = font(700, 20 * u);
  g.fillText(c.hand, cx, r.y + 182 * u);
  // Relics and mutations, two to a line.
  g.fillStyle = STEEL[3];
  g.font = font(500, 18 * u);
  const mods = c.mods.length ? c.mods : ['No mutations'];
  for (let i = 0; i < Math.min(2, Math.ceil(mods.length / 2)); i++) g.fillText(mods.slice(i * 2, i * 2 + 2).join('   ·   '), cx, r.y + (212 + i * 24) * u, r.w - 50);
  // Tallies.
  g.fillStyle = IVORY;
  g.font = font(800, 24 * u);
  g.fillText(c.kills + ' slain', r.x + r.w * 0.3, r.y + 282 * u);
  g.fillText(Math.round(c.score).toLocaleString('en-US') + ' pts', r.x + r.w * 0.7, r.y + 282 * u);
  // The stakes: runs, deaths, blinds cleared.
  const stakes = stakesLine(c);
  if (stakes) {
    g.fillStyle = (c.deaths ?? 0) > 0 ? '#ff6b7d' : STEEL[4];
    g.font = font(700, 19 * u);
    g.fillText(stakes, cx, r.y + 322 * u, r.w - 50);
  }
  // The War Temple's fate.
  const ty = r.y + 368 * u;
  g.fillStyle = c.slain ? HAZARD : CRIMSON;
  g.font = font(800, 20 * u);
  if (c.slain) hazardBand(g, cx - 120 * u, ty - 26 * u, 240 * u, 5 * u);
  g.fillText(c.slain ? 'The War Temple lies in scrap' : 'The War Temple escaped · it returns scarred', cx, ty, r.w - 50);
  g.restore();
}
