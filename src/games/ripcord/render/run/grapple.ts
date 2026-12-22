// v8: his ripcord thrown at a hook over a roof or in the head of a shaft (owner: Run; the choreographer's 'zip'). A
// braided cord in his blade's colour with a grapnel on it: slack and coiling while it flies, dead straight once it holds
// him, whipping back when he lets go. Drawn under him on the fine layer.
import type { Soul } from '../../sim/types';
import { SOUL_RGB } from '../rig/heroBlade';
import type { HeroPose } from './types';

/** Where the cord leaves him (u from his feet): his free hand over his head as he hangs, his hip as he runs. */
const HAND = { zip: [0.12, 1.5], run: [0.24, 0.92] } as const;
/** The coils of a cord in flight: how many over its length, and how wide (u) at the start of the throw. */
const COILS = 3.5,
  WIDE = 0.34;

/** Points along the cord (stage px): from his hand (0) to its head (1). Straight when `k` is 1. */
export function cordLine(ax: number, ay: number, bx: number, by: number, k: number, u: number, t: number, n: number): Array<[number, number]> {
  const dx = bx - ax,
    dy = by - ay,
    len = Math.max(1, Math.hypot(dx, dy));
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const q = i / n;
    const w = Math.sin(q * Math.PI * 2 * COILS - t * 40) * Math.sin(q * Math.PI) * WIDE * u * (1 - k);
    out.push([ax + dx * q - (dy / len) * w, ay + dy * q + (dx / len) * w]);
  }
  return out;
}

export function drawGrapple(g: CanvasRenderingContext2D, h: HeroPose, glow: readonly Soul[], show: number, u: number, toScreen: (x: number, y: number) => [number, number]) {
  const c = h.cord;
  if (!c || c.k <= 0.02) return;
  const [hx, hy] = c.k >= 1 ? HAND.zip : HAND.run;
  const [ax, ay] = toScreen(h.x + hx, h.y + hy);
  const [tx, ty] = toScreen(c.x, c.y);
  const bx = ax + (tx - ax) * c.k,
    by = ay + (ty - ay) * c.k;
  const [r, gr, b] = SOUL_RGB[glow[0] ?? 'Blood'];
  const s = Math.max(1, Math.round(u / 40));
  const pts = cordLine(ax, ay, bx, by, c.k, u, show, c.k >= 1 ? 1 : 28);
  const stroke = (w: number, col: string) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  g.save();
  g.lineCap = 'butt';
  g.lineJoin = 'round';
  stroke(5 * s, `rgba(${r},${gr},${b},0.22)`);
  stroke(3 * s, 'rgba(10,6,14,0.85)');
  stroke(1.5 * s, `rgb(${r},${gr},${b})`);
  // the grapnel: two hooks curling back round a bright eye
  const a = Math.atan2(by - ay, bx - ax);
  g.translate(Math.round(bx), Math.round(by));
  g.rotate(a);
  const l = 0.2 * u;
  for (const [w, col] of [[4 * s, 'rgba(10,6,14,0.9)'], [2 * s, '#e8edf4']] as const) {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(-l, 0);
    g.lineTo(l * 0.55, 0);
    for (const d of [-1, 1]) {
      g.moveTo(l * 0.5, 0);
      g.quadraticCurveTo(l * 0.5, d * l * 0.85, -l * 0.35, d * l * 0.85);
    }
    g.stroke();
  }
  g.fillStyle = `rgb(${Math.round((r + 510) / 3)},${Math.round((gr + 510) / 3)},${Math.round((b + 510) / 3)})`;
  g.fillRect(-2 * s, -2 * s, 4 * s, 4 * s);
  g.restore();
}
