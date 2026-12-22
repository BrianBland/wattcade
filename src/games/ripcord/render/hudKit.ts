import { ivory } from './art';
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
export const fontU = (size: number) => (Math.ceil(Math.max(size, floorU) * 10) / 10).toFixed(1);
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
/** A unit after a number: small, lower case, on the number's foot ("+14 s" never reads as 145). */
export function unitAfter(g: G, text: string, x: number, y: number, size: number, c: string) {
  g.font = '900 ' + fontU(size) + 'px system-ui, sans-serif';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillStyle = IRON[0];
  g.fillText(text, x, y + 2);
  g.fillStyle = c;
  g.fillText(text, x, y);
}
export const textW = (g: G, text: string, size: number) => {
  g.font = '900 ' + fontU(size) + 'px system-ui, sans-serif';
  return g.measureText(text.toUpperCase()).width;
};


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
