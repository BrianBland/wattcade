// Fishing's HUD (#187): spot markers, the prompt, the fight meter and the catch card. The rod is `fishingRig.ts`.
import { money, saleCents } from '../sim/economy';
import type { FishingView } from '../sim/fishing';
import type { Box, FishLayout } from './layout';
import { FONT_H, HOT, PAPER, PAPER_DIM, pixelBar, pixelLabel, pixelPanel, pixelText, textCells, unitFor } from './pixelHud';

const prompts = (f: FishingView): string => {
  switch (f.phase) {
    case 'spot': return `◀ ▶ pick a spot · Ⓐ cast${f.autoIn >= 0 && f.autoIn < 5 ? ` (${Math.ceil(f.autoIn)})` : ''}`;
    case 'wait': return f.twitch ? 'Twitching the lure…' : 'Reel slow… spin faster to twitch';
    case 'bite': return 'Ⓐ  STRIKE!';
    case 'pull': return 'PULL!';
    case 'escape': return 'It got away.';
    case 'done': return f.caught.length ? `${f.caught.length} in the bucket · ${money(f.caught.reduce((a, c) => a + saleCents(c), 0))}` : 'Nothing biting.';
    default: return '';
  }
};

export function drawFishing(g: CanvasRenderingContext2D, f: FishingView, L: FishLayout): void {
  // spot markers: all of them while picking, the chosen one after
  f.spots.forEach((sp, i) => {
    const b = L.spots[i], on = i === f.spot;
    if (f.phase !== 'spot' && !on) return;
    g.globalAlpha = f.phase === 'spot' ? 1 : 0.45;
    const label = on && f.phase === 'spot' ? `▶ ${sp.name}` : sp.name, u = fit(label, b, 0.34);
    pixelLabel(g, label, pixelPanel(g, b, Math.max(2, u), on ? PAPER : PAPER_DIM), u, PAPER.ink);
    g.globalAlpha = 1;
  });

  drawHud(g, f, L);
}

function drawHud(g: CanvasRenderingContext2D, f: FishingView, L: FishLayout): void {
  // prompt (sized to its words, centred where the layout puts it) + the fight meter
  const text = prompts(f);
  if (text) {
    const b = L.prompt, hot = f.phase === 'bite' || f.phase === 'pull', u = fit(text, b, 0.4), w = Math.min(b.w, (textCells(text) + 10) * u);
    pixelLabel(g, text, pixelPanel(g, { x: b.x + (b.w - w) / 2, y: b.y, w, h: b.h }, Math.max(2, u), hot ? HOT : PAPER), u, hot ? '#fff6ec' : PAPER.ink);
  }
  if (f.phase === 'pull') {
    const m = L.meter, u = Math.max(2, Math.floor(m.h / 4));
    const bar = pixelBar(g, { x: m.x, y: m.y - u, w: m.w, h: m.h + 2 * u }, u, 1 - f.stamina, '#7ad36a');
    const x = Math.round((bar.x + bar.w * f.tension) / u) * u;
    g.fillStyle = PAPER.ink; g.fillRect(x - 2 * u, bar.y - 2 * u, 4 * u, bar.h + 4 * u);
    g.fillStyle = `rgb(255,${Math.round(220 - 180 * f.tension)},60)`; g.fillRect(x - u, bar.y - u, 2 * u, bar.h + 2 * u);
  }

  // catch card
  if (f.phase === 'card' && f.fish) {
    const c = L.card, k = Math.min(1, f.phaseT / 0.25), fish = f.fish;
    g.globalAlpha = k;
    const b = pixelPanel(g, c, Math.max(2, Math.floor(c.h / 60)), PAPER), mid = b.x + b.w / 2, ink = PAPER.ink;
    const line = (t: string, at: number, size: number, color = ink) => {
      const u = Math.max(1, Math.min(Math.floor((b.h * size) / FONT_H), Math.floor((b.w - 24) / Math.max(1, textCells(t)))));
      pixelText(g, t, mid, b.y + b.h * at - (FONT_H * u) / 2, u, color, 'center');
    };
    line(fish.name, 0.24, 0.15);
    line(`${fish.kg} kg · ${Math.round(fish.lenM * 100)} cm`, 0.48, 0.1);
    line(money(saleCents(fish)), 0.7, 0.15, '#b43c2b');
    if (fish.credit < 1) line('late strike: half price', 0.88, 0.07);
    g.globalAlpha = 1;
  }
}

/** The font pixel for a label in a box: about `k` of its height, shrunk to fit its width. */
function fit(text: string, b: Box, k: number): number {
  return Math.max(1, Math.min(unitFor(b.h, k), Math.floor((b.w - 16) / (textCells(text) + 6))));
}
