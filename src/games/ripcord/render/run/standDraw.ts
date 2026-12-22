// v8: what a heavy carries (owner: Run). Its shield is a slab of hard light in the Demand's suit: the suit's sigil on
// dark glass inside a bright frame, so the rider reads which suit it asks for from across the street. Every blow on it
// flashes and rings, cracks spread as its armour goes, and it bursts into shards when it breaks. While it is still out
// of view a tag on the right edge says what is coming. Fine art px (1 CSS px each), drawn over the heavy's body.
import type { Soul } from '../../sim/types';
import { mix } from '../reelsArt';
import { colorOf, drawSigil } from '../sigils';
import { dith } from '../rite/pix';
import { SHIELD_AT, type StandView } from './stand';

type G = CanvasRenderingContext2D;
const INK = '#07040c',
  LIT = '#fff6e6';
const fr = (n: number) => n - Math.floor(n);
const hash = (a: number, b = 0) => fr(Math.sin(a * 91.17 + b * 47.3 + 3.1) * 43758.5453);

/** The slab in units: x ahead of the heavy's feet (toward the hero), y up. Taller at its leading edge, like a riot
 *  shield seen a little from the side. */
const SLAB: readonly [number, number][] = [
  [-0.38, 2.2],
  [0.3, 2.44],
  [0.44, 2.0],
  [0.4, 0.36],
  [0.26, 0.06],
  [-0.3, 0.02],
  [-0.44, 0.44],
  [-0.46, 1.78],
];
export const SLAB_H = 2.44;
/** Crack stages: whole, then five steps to nothing. */
export const crackOf = (armour: number) => Math.max(0, Math.min(5, Math.floor((1 - armour) * 6)));

const insidePoly = (pts: readonly (readonly [number, number])[], x: number, y: number) => {
  let odd = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[i],
      [bx, by] = pts[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
};
/** Distance (u) from a point inside to the slab's rim. */
function rim(x: number, y: number) {
  let d = Infinity;
  for (let i = 0, j = SLAB.length - 1; i < SLAB.length; j = i++) {
    const [ax, ay] = SLAB[i],
      [bx, by] = SLAB[j];
    const k = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    d = Math.min(d, Math.hypot(x - ax - k * (bx - ax), y - ay - k * (by - ay)));
  }
  return d;
}

type Plate = { c: HTMLCanvasElement; ax: number; ay: number };
const plates = new Map<string, Plate>();
/** The slab baked for a suit, a density and a crack stage (facing left: its leading edge on the left). */
function plate(suit: Soul | null, u: number, crack: number): Plate | null {
  if (typeof document === 'undefined') return null;
  const key = suit + '|' + u + '|' + crack;
  const hit = plates.get(key);
  if (hit) return hit;
  const pad = 2,
    w = Math.ceil(0.94 * u) + pad * 2,
    h = Math.ceil(SLAB_H * u) + pad * 2;
  const ax = Math.round(0.46 * u) + pad,
    ay = h - pad;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  const hue = colorOf(suit);
  const deep = mix(hue, INK, 0.74),
    glass = mix(hue, INK, 0.58),
    scan = mix(hue, INK, 0.42),
    frame = mix(hue, '#ffffff', 0.35);
  // Bites out of the rim and the crack lines, the same ones growing at each stage.
  const bites = [
    [0.42, 1.3, 0.2],
    [-0.44, 0.7, 0.24],
    [0.1, 2.36, 0.26],
    [-0.4, 1.7, 0.2],
    [0.36, 0.3, 0.22],
  ].slice(0, Math.max(0, crack - 1));
  const lines: [number, number, number, number][] = [];
  for (let k = 0; k < crack * 2; k++) {
    let x = 0.34 - 0.2 * hash(k, 1),
      y = 0.5 + 1.5 * hash(k, 2),
      a = Math.PI * (0.65 + 0.7 * hash(k, 3));
    for (let s = 0; s < 4; s++) {
      const L = 0.12 + 0.14 * hash(k, 10 + s);
      const nx = x + Math.cos(a) * L,
        ny = y + Math.sin(a) * L;
      lines.push([x, y, nx, ny]);
      x = nx;
      y = ny;
      a += (hash(k, 20 + s) - 0.5) * 1.8;
    }
  }
  const two = Math.max(1.6, u * 0.028);
  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++) {
      const x = -(px + 0.5 - ax) / u, // (forward is left)
        y = (ay - py - 0.5) / u;
      if (!insidePoly(SLAB, x, y)) continue;
      const d = rim(x, y) * u;
      let gone = false;
      for (const [bx, by, r] of bites) if (Math.hypot(x - bx, y - by) < r * (0.75 + 0.5 * hash(Math.floor(Math.atan2(y - by, x - bx) * 3), bx * 9))) gone = true;
      if (gone) continue;
      let col: string;
      if (d < two) col = frame;
      else if (d < two * 2) col = INK;
      else if (d < two * 2.8) col = mix(hue, INK, 0.25);
      else {
        // dark glass: scanlines, lighter toward the leading edge
        const k = 0.25 + 0.5 * ((x + 0.46) / 0.92);
        col = py % 4 === 0 ? scan : dith(px, py, k) ? glass : deep;
      }
      g.globalAlpha = d < two * 2.8 ? 1 : 0.86;
      g.fillStyle = col;
      g.fillRect(px, py, 1, 1);
    }
  g.globalAlpha = 1;
  for (const [x0, y0, x1, y1] of lines) {
    const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * u));
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n,
        y = y0 + ((y1 - y0) * i) / n;
      if (!insidePoly(SLAB, x, y)) continue;
      const px = Math.round(ax - x * u),
        py = Math.round(ay - y * u);
      g.fillStyle = INK;
      g.fillRect(px, py + 1, 2, 1);
      g.fillStyle = LIT;
      g.fillRect(px, py, 2, 1);
    }
  }
  const out = { c, ax, ay };
  if (plates.size > 28) releaseStand();
  plates.set(key, out);
  return out;
}
export function releaseStand() {
  for (const p of plates.values()) p.c.width = p.c.height = 0;
  plates.clear();
}

/** The shield's lean (u) as the heavy shoves with it, and its lift before the slam that plants it. */
export function shieldPose(s: Pick<StandView, 'phase' | 'inS' | 'phaseS'>, shoveS: number): { dx: number; dy: number } {
  if (s.phase === 'wait') return { dx: 0, dy: s.inS > 0.06 ? 0.34 * Math.min(1, s.inS / 0.42) : 0 };
  // out on the blow (two frames), back over a quarter second
  const k = shoveS < 0.34 ? -0.06 * Math.min(1, shoveS / 0.2) : shoveS < 0.44 ? 0.24 : Math.max(0, 0.24 * (1 - (shoveS - 0.44) / 0.26));
  return { dx: k, dy: 0 };
}

export type StandStage = {
  /** Fine px per unit, and world → fine px. */
  u: number;
  toScreen(x: number, y: number): [number, number];
  /** The play band in fine px: the layer's width, and its bottom (the deck's top). */
  w: number;
  bottom: number;
  /** The layer is mirrored (a boss room running left): the sigil is turned back so it reads. */
  mirrored?: boolean;
};

/** The shield (or its shards) and the tag. `shoveS`: seconds into the body's shove (big when it isn't shoving). */
export function drawStand(g: G, s: StandView, st: StandStage, t: number, motion: number, shoveS: number) {
  const { u } = st;
  const hue = colorOf(s.suit);
  const [fx, fy] = st.toScreen(s.x - SHIELD_AT, s.y);
  if (s.phase === 'broken') return shatter(g, s, u, fx, fy, hue, motion);
  if (fx - 0.5 * u > st.w - 0.35 * u && s.phase === 'wait') return tag(g, s, st, t, motion, hue);
  const pose = shieldPose(s, shoveS);
  // a struck slab jolts back into the heavy
  const jolt = s.hitS < 0.12 ? 0.07 * (1 - s.hitS / 0.12) * motion : 0;
  const x = Math.round(fx - (pose.dx - jolt) * u),
    y = Math.round(fy - pose.dy * u);
  const p = plate(s.suit, Math.round(u), crackOf(s.armour));
  if (!p) return;
  // its light: a pool on the ground and a column over it while it is still coming
  g.save();
  g.imageSmoothingEnabled = false;
  g.globalCompositeOperation = 'lighter';
  const pulse = s.phase === 'wait' ? 0.75 + 0.25 * Math.sin(t * 5) * motion : 0.6;
  const glow = g.createRadialGradient(x, y - 1.2 * u, 0.2 * u, x, y - 1.2 * u, 1.9 * u);
  glow.addColorStop(0, hue + '66');
  glow.addColorStop(1, hue + '00');
  g.globalAlpha = pulse;
  g.fillStyle = glow;
  g.fillRect(x - 1.9 * u, y - 3.1 * u, 3.8 * u, 3.8 * u);
  if (s.phase === 'wait') {
    const H = 4.6 * u;
    const col = g.createLinearGradient(0, y, 0, y - H);
    col.addColorStop(0, hue + '70');
    col.addColorStop(1, hue + '00');
    g.fillStyle = col;
    for (const k of [1, 0.5]) g.fillRect(Math.round(x - 0.42 * u * k), Math.round(y - H), Math.round(0.84 * u * k), Math.round(H));
  }
  g.restore();
  g.save();
  g.imageSmoothingEnabled = false;
  g.drawImage(p.c, x - p.ax, y - p.ay);
  // the sigil, set into the glass and sheared with it
  const size = 0.74 * u;
  if (s.suit) {
    g.save();
    g.translate(x + 0.02 * u, y - 1.3 * u);
    g.transform(1, 0.12, 0, 1, 0, 0);
    if (st.mirrored) g.scale(-1, 1);
    drawSigil(g, s.suit, 0, 0, size, { tier: 'bold', crop: 'screen' });
    g.restore();
  }
  // the blow: the slab lights up for two frames, then a ring runs out over it
  if (s.hitS < 0.3) {
    g.globalCompositeOperation = 'lighter';
    if (s.hitS < 0.07) {
      g.globalAlpha = 0.55 * motion;
      g.drawImage(p.c, x - p.ax, y - p.ay);
    }
    const k = s.hitS / 0.3;
    const hx = x - 0.34 * u,
      hy = y - (0.9 + 0.7 * hash(s.blows, 5)) * u;
    g.globalAlpha = (1 - k) * 0.9;
    g.strokeStyle = mix(hue, '#ffffff', 0.6);
    g.lineWidth = Math.max(1, Math.round(3 * (1 - k)));
    g.beginPath();
    g.ellipse(hx, hy, (0.12 + 0.5 * k) * u, (0.2 + 0.85 * k) * u, 0, 0, Math.PI * 2);
    g.stroke();
    if (motion > 0)
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * (0.7 + 0.6 * hash(s.blows, i + 9)),
          r = (0.2 + 0.9 * k * (0.5 + hash(s.blows, i + 30))) * u;
        g.fillStyle = i % 2 ? LIT : hue;
        g.fillRect(Math.round(hx + Math.cos(a) * r), Math.round(hy - Math.sin(a) * r * 0.8 + 0.7 * k * k * u), 3, 2);
      }
  }
  g.restore();
}

/** It breaks: the slab goes out in shards of its own light, thrown on past the heavy. */
function shatter(g: G, s: StandView, u: number, x: number, y: number, hue: string, motion: number) {
  const a = s.phaseS;
  if (a > 1.1) return;
  g.save();
  if (motion <= 0) {
    // reduced motion: it fades where it stood
    const p = plate(s.suit, Math.round(u), 5);
    g.globalAlpha = Math.max(0, 1 - a / 0.35);
    if (p) g.drawImage(p.c, Math.round(x) - p.ax, Math.round(y) - p.ay);
    g.restore();
    return;
  }
  const N = 26;
  const lite = mix(hue, '#ffffff', 0.55),
    dark = mix(hue, INK, 0.45);
  for (let i = 0; i < N; i++) {
    const px = -0.42 + 0.84 * hash(i, 1),
      py = 0.15 + 2.1 * ((i + hash(i, 2)) / N);
    const vx = (1.6 + 5.4 * hash(i, 3)) * (i % 5 ? 1 : -0.7),
      vy = 1 + 6 * hash(i, 4);
    const X = x + (px + vx * a) * u,
      Y = y - Math.max(0.03, py + vy * a - 11 * a * a) * u;
    const r = (0.09 + 0.17 * hash(i, 5)) * u * (a > 0.7 ? 1 - (a - 0.7) / 0.4 : 1);
    const th = hash(i, 6) * 6.3 + (hash(i, 7) - 0.5) * 18 * a;
    g.fillStyle = i % 3 === 0 ? lite : i % 3 === 1 ? hue : dark;
    g.beginPath();
    for (let k = 0; k < 3; k++) {
      const q = th + k * 2.1 + hash(i, 8 + k);
      const L = r * (0.6 + 0.8 * hash(i, 12 + k));
      g[k ? 'lineTo' : 'moveTo'](Math.round(X + Math.cos(q) * L), Math.round(Y + Math.sin(q) * L));
    }
    g.fill();
  }
  // a ring of its light, once
  if (a < 0.28) {
    const k = a / 0.28;
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.8 * (1 - k);
    g.strokeStyle = lite;
    g.lineWidth = Math.max(1, 5 * (1 - k));
    g.beginPath();
    g.ellipse(x, y - 1.2 * u, (0.4 + 1.5 * k) * u, (0.9 + 1.3 * k) * u, 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
}

/** Still out of view: its suit on the right edge at its height, chevrons closing as it nears. */
function tag(g: G, s: StandView, st: StandStage, t: number, motion: number, hue: string) {
  const { u } = st;
  const r = 0.42 * u;
  const x = st.w - r - 0.18 * u;
  const y = Math.max(1.6 * u, Math.min(st.bottom - r - 0.3 * u, st.toScreen(s.x, s.y + 1.3)[1]));
  g.save();
  const glow = g.createRadialGradient(x, y, r * 0.5, x, y, r * 2.2);
  glow.addColorStop(0, hue + '80');
  glow.addColorStop(1, hue + '00');
  g.fillStyle = glow;
  g.fillRect(x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4);
  g.fillStyle = INK;
  g.beginPath();
  g.arc(x, y, r + 3, 0, Math.PI * 2);
  g.fill();
  if (s.suit) drawSigil(g, s.suit, x, y, r * 2, { tier: 'bold', crop: 'screen' });
  g.strokeStyle = mix(hue, '#ffffff', 0.3);
  g.lineWidth = 3;
  g.beginPath();
  g.arc(x, y, r + 1.5, 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < 3; i++) {
    const k = motion > 0 ? fr(t * 1.8 + i / 3) : i / 3;
    const cx = x - r - (0.55 - 0.42 * k) * u;
    g.globalAlpha = motion > 0 ? Math.sin(Math.PI * k) : 0.4 + 0.3 * i;
    g.beginPath();
    g.moveTo(Math.round(cx - 0.07 * u), Math.round(y - 0.13 * u));
    g.lineTo(Math.round(cx + 0.06 * u), Math.round(y));
    g.lineTo(Math.round(cx - 0.07 * u), Math.round(y + 0.13 * u));
    g.stroke();
  }
  g.restore();
}
