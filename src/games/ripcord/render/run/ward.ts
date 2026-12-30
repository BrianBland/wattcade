// The plate a boss wears in its room (owner: Run): a ring of armour round its soul's sigil, lit on its chest, so the
// rider reads which soul breaks it and how much of it is left off the boss itself, and the boss behind it is never
// covered. Its segments go out as he is driven to the door; at the last one it bursts. Fine art px.
import type { Soul } from '../../sim/types';
import { mix } from '../reelsArt';
import { colorOf, drawSigil } from '../sigils';
import { hash } from './physics';

type G = CanvasRenderingContext2D;
const INK = '#07040c',
  LIT = '#fff6e6';
const SEGS = 12;
/** How long it bursts (s). */
export const BURST = 1;

export type WardView = {
  suit: Soul | null;
  /** 0..1 of it left; seconds since it went up, since it burst (Infinity: it hasn't) and since he last cut it. */
  left: number;
  upS: number;
  burstS: number;
  hitS: number;
};

/** Its lit segments: a full ring when it goes up, none when it breaks. */
export const segsOf = (left: number) => Math.max(left > 0 ? 1 : 0, Math.min(SEGS, Math.ceil(left * SEGS - 1e-6)));

/** At its centre (x, y), `r` px in radius. `mirrored`: the layer is flipped, so the sigil is turned back. */
export function drawWard(g: G, w: WardView, x: number, y: number, r: number, t: number, motion: number, mirrored: boolean) {
  const hue = colorOf(w.suit),
    lite = mix(hue, '#ffffff', 0.45);
  if (w.burstS < BURST) return burst(g, w.burstS, x, y, r, hue, lite, motion);
  const up = Math.min(1, w.upS / 0.3),
    R = r * (1 + 0.6 * (1 - up) * (motion > 0 ? 1 : 0));
  const hit = w.hitS < 0.16 ? 1 - w.hitS / 0.16 : 0;
  g.save();
  g.globalAlpha = up;
  // dark glass, so the sigil reads over any body
  g.fillStyle = INK + 'b0';
  g.beginPath();
  g.arc(x, y, R * 0.86, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.globalCompositeOperation = 'lighter';
  const glow = g.createRadialGradient(x, y, R * 0.3, x, y, R * 1.7);
  glow.addColorStop(0, hue + '58');
  glow.addColorStop(0.55, hue + '30');
  glow.addColorStop(1, hue + '00');
  g.globalAlpha = up * (0.8 + 0.2 * Math.sin(t * 3) * motion + 0.5 * hit);
  g.fillStyle = glow;
  g.fillRect(x - R * 1.7, y - R * 1.7, R * 3.4, R * 3.4);
  g.restore();
  // the ring, a segment for every twelfth of it: spent ones are a dull stub
  const lit = segsOf(w.left);
  const wide = R * 0.17;
  for (let i = 0; i < SEGS; i++) {
    const a = -Math.PI / 2 + ((i + 0.08) / SEGS) * Math.PI * 2,
      b = -Math.PI / 2 + ((i + 0.92) / SEGS) * Math.PI * 2;
    const on = i < lit;
    g.strokeStyle = INK;
    g.lineWidth = wide + Math.max(3, R * 0.06);
    g.beginPath();
    g.arc(x, y, R, a - 0.03, b + 0.03);
    g.stroke();
    g.strokeStyle = on ? (hit > 0 && motion > 0 ? mix(hue, '#ffffff', 0.35 + 0.4 * hit) : hue) : mix(hue, INK, 0.78);
    g.lineWidth = on ? wide : wide * 0.5;
    g.beginPath();
    g.arc(x, y, R, a, b);
    g.stroke();
    if (!on) continue;
    g.strokeStyle = lite;
    g.lineWidth = Math.max(1, wide * 0.22);
    g.beginPath();
    g.arc(x, y, R + wide * 0.34, a, b);
    g.stroke();
  }
  if (w.suit) {
    g.save();
    g.translate(x, y);
    if (mirrored) g.scale(-1, 1);
    drawSigil(g, w.suit, 0, 0, R * 1.42 * (1 + 0.06 * hit * motion), { tier: 'bold', crop: 'screen' });
    g.restore();
  }
  g.restore();
}

/** It breaks: its segments fly off and a ring of its light runs out over the room. */
function burst(g: G, a: number, x: number, y: number, r: number, hue: string, lite: string, motion: number) {
  const k = a / BURST;
  g.save();
  if (motion <= 0) {
    g.globalAlpha = Math.max(0, 1 - a / 0.4);
    g.strokeStyle = hue;
    g.lineWidth = r * 0.17;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.stroke();
    g.restore();
    return;
  }
  for (let i = 0; i < 30; i++) {
    const th = (i / 30) * Math.PI * 2,
      v = (3.4 + 5 * hash(i, 3)) * r;
    const X = x + Math.cos(th) * (r + v * a * (1 - 0.35 * a)),
      Y = y + Math.sin(th) * (r + v * a * (1 - 0.35 * a)) + 5 * r * a * a;
    const L = r * (0.16 + 0.26 * hash(i, 5)) * (1 - 0.6 * k),
      s = th + (hash(i, 6) - 0.5) * 16 * a;
    g.globalAlpha = Math.min(1, 2.5 * (1 - k));
    g.fillStyle = i % 4 === 0 ? LIT : i % 2 ? hue : lite;
    g.beginPath();
    for (let j = 0; j < 3; j++) g[j ? 'lineTo' : 'moveTo'](X + Math.cos(s + j * 2.1) * L, Y + Math.sin(s + j * 2.1) * L * (j ? 1 : 0.6));
    g.fill();
  }
  if (a < 0.4) {
    const q = a / 0.4;
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.8 * (1 - q);
    g.strokeStyle = lite;
    g.lineWidth = Math.max(2, r * 0.22 * (1 - q));
    g.beginPath();
    g.arc(x, y, r * (1 + 2.8 * (1 - (1 - q) ** 2)), 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
}
