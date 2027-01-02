import { ivory, red } from './art';
import { deviceScale } from './sigils';
import type { Layout, Rect } from './layout';
import type { Win } from './reels';
import { DECK_PX, IRON, px } from './reelsArt';

// The HUD's shared drawing kit: crisp text over the pixel plates, and the bands' art-pixel grid (hud.ts, v8Hud.ts).

type G = CanvasRenderingContext2D;
export const mint = '#87ffce',
  dim = '#8d7a93';

let floorU = 0;
/** The smallest font this frame, in design units (layout.minFont). */
export const setFloor = (u: number) => (floorU = u);
/** A font size in design units, never under the floor (rounded up, so the floor never rounds below MIN_TEXT_PX). */
const fontU = (size: number) => (Math.ceil(Math.max(size, floorU) * 10) / 10).toFixed(1);
export function label(
  g: G,
  text: string,
  x: number,
  y: number,
  size: number,
  c = ivory,
  max = 500,
  align: CanvasTextAlign = 'center',
) {
  g.fillStyle = c;
  g.font = '900 ' + fontU(size) + 'px system-ui, sans-serif';
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(text.toUpperCase(), x, y, max);
}
/** Label with a hard ink drop shadow, so crisp text sits on the pixel plates. */
export function inked(g: G, text: string, x: number, y: number, size: number, c = ivory, max = 500, align: CanvasTextAlign = 'center', k = 1) {
  label(g, text, x, y + 2 * k, size, IRON[0], max, align);
  label(g, text, x, y, size, c, max, align);
}
/** Text straight on the world: a heavy ink rim, so it holds over a bright sky as well as a dark street. */
export function outlined(g: G, text: string, x: number, y: number, size: number, c = ivory, max = 500, align: CanvasTextAlign = 'center') {
  g.font = '900 ' + fontU(size) + 'px system-ui, sans-serif';
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(4, size * 0.22);
  g.strokeStyle = IRON[0];
  g.strokeText(text.toUpperCase(), x, y + 1, max);
  label(g, text, x, y, size, c, max, align);
}
/** A sentence: sentence case and a lighter weight, so it reads as words (labels stay in capitals). */
const bodyFont = (size: number) => '700 ' + fontU(size) + 'px system-ui, sans-serif';
export const bodyW = (g: G, text: string, size: number) => {
  g.font = bodyFont(size);
  return g.measureText(text).width;
};
/** `text` on one line when it fits in `w`, else split where the two lines come out most even. */
function wrap(g: G, text: string, size: number, w: number): string[] {
  if (bodyW(g, text, size) <= w) return [text];
  const words = text.split(' ');
  let best = [text],
    least = Infinity;
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')],
      long = Math.max(...two.map((t) => bodyW(g, t, size)));
    if (long < least) [best, least] = [two, long];
  }
  return best;
}
/** A sentence centred on `y`, on one or two lines no wider than `w`. `rim`: straight on the world, with an ink edge. */
export function body(g: G, text: string, x: number, y: number, size: number, c: string, w: number, align: CanvasTextAlign = 'center', rim = false) {
  const lines = wrap(g, text, size, w),
    step = Math.max(size, floorU) * 1.16;
  g.font = bodyFont(size);
  g.textAlign = align;
  g.textBaseline = 'middle';
  lines.forEach((line, i) => {
    const ly = y + (i - (lines.length - 1) / 2) * step;
    if (rim) {
      g.lineJoin = 'round';
      g.lineWidth = Math.max(4, size * 0.24);
      g.strokeStyle = IRON[0];
      g.strokeText(line, x, ly + 1, w);
    }
    g.fillStyle = c;
    g.fillText(line, x, ly, w);
  });
}
export const textW = (g: G, text: string, size: number) => {
  g.font = '900 ' + fontU(size) + 'px system-ui, sans-serif';
  return g.measureText(text.toUpperCase()).width;
};

/** A drop of ichor: what the Forge is paid in. */
export function drop(g: G, x: number, y: number, r: number, c: string = red) {
  g.fillStyle = c;
  g.beginPath();
  g.moveTo(x, y - r * 1.25);
  g.bezierCurveTo(x + r * 0.5, y - r * 0.45, x + r, y, x + r, y + r * 0.35);
  g.arc(x, y + r * 0.35, r, 0, Math.PI);
  g.bezierCurveTo(x - r, y, x - r * 0.5, y - r * 0.45, x, y - r * 1.25);
  g.fill();
}

export type Band = { k: number; ox: number; oy: number };
/** A band whose art-px origin sits at or just above/left of design (x, y), on the stage's pixel grid. */
export function gridBand(l: Pick<Layout, 'scale' | 'x' | 'y'>, x: number, y: number): Band {
  const snap = (o: number, v: number) => (Math.floor((o + v * l.scale) / DECK_PX + 1e-6) * DECK_PX - o) / l.scale;
  return { k: l.scale / DECK_PX, ox: snap(l.x, x), oy: snap(l.y, y) };
}
export const artOf = (b: Band, r: Rect): Win => {
  const x = Math.round((r.x - b.ox) * b.k),
    y = Math.round((r.y - b.oy) * b.k);
  return { x, y, w: Math.round((r.x + r.w - b.ox) * b.k) - x, h: Math.round((r.y + r.h - b.oy) * b.k) - y };
};
/** Fine px per art px for a band's layer: the device px an art px lands on (so the hi-res sigils stay crisp), at least
 *  `min`, at most 6. The plates are whole art px either way. */
export const layerRes = (g: G, b: Band, min: number) => Math.max(min, Math.min(6, Math.round(deviceScale(g) / b.k)));
/** Design units of an art-px point in a band. */
export const unitsOf = (b: Band, x: number, y: number) => ({ x: x / b.k + b.ox, y: y / b.k + b.oy });


/** A 5 × 4 skull mask (the hero's), eyes lit. */
export function skull(p: G, x: number, y: number, eye: string) {
  px(p, x + 1, y, 3, 1, '#e9e2d0');
  px(p, x, y + 1, 5, 2, '#e9e2d0');
  px(p, x + 1, y + 1, 1, 1, eye);
  px(p, x + 3, y + 1, 1, 1, eye);
  px(p, x + 1, y + 3, 1, 1, '#b9b09c');
  px(p, x + 3, y + 3, 1, 1, '#b9b09c');
}
