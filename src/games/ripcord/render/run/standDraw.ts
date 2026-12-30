// What a heavy carries (owner: Run): the riveted riot shield, its stripes in the paint of the suit that breaks it and
// that suit's sigil lit in the porthole, so the rider reads what it asks for from across the street. Every blow on it
// flashes and rings, cracks spread as its armour goes, and it bursts into pieces of itself when it breaks. While it is
// still out of view a tag on the right edge says what is coming. Fine art px (1 CSS px each), over the heavy's body.
import type { Soul } from '../../sim/types';
import { mix } from '../reelsArt';
import { colorOf, drawSigil } from '../sigils';
import { fr, hash } from './physics';
import { PROPS, prop, releaseProps } from './props';
import { SHIELD_AT, type StandView } from './stand';

type G = CanvasRenderingContext2D;
const INK = '#07040c',
  LIT = '#fff6e6';

/** The shield in units, and how much of its width is seen (it stands a little side on). Its feet are at 0,0. */
const SLAB_H = 2.75,
  SLAB_W = (SLAB_H * PROPS.shield.w * 0.82) / PROPS.shield.h;
/** The porthole: its middle from the feet, and its radius (u). */
const PORT = (() => {
  const { w, h, socket } = PROPS.shield;
  return { x: (socket[0] / w - 0.5) * SLAB_W, y: (1 - socket[1] / h) * SLAB_H, r: (socket[2] / h) * SLAB_H };
})();
/** Crack stages: whole, then five steps to nothing. */
export const crackOf = (armour: number) => Math.max(0, Math.min(5, Math.floor((1 - armour) * 6)));

type Plate = { c: HTMLCanvasElement; ax: number; ay: number; shards?: { c: HTMLCanvasElement; x: number; y: number }[] };
const plates = new Map<string, Plate>();
/** The shield baked for a suit, a density and a crack stage. */
function plate(suit: Soul | null, u: number, crack: number): Plate | null {
  if (typeof document === 'undefined') return null;
  const key = suit + '|' + u + '|' + crack;
  const hit = plates.get(key);
  if (hit) return hit;
  const w = Math.round(SLAB_W * u),
    h = Math.round(SLAB_H * u);
  const whole = prop('shield', colorOf(suit), w, h);
  if (!whole) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  g.drawImage(whole, 0, 0);
  // what the blows have opened: bites out of its rim and cracks over its face, the same ones growing at each stage
  g.globalCompositeOperation = 'destination-out';
  for (const [x, y, r] of BITES.slice(0, Math.max(0, crack - 1))) {
    g.beginPath();
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2,
        q = r * (0.7 + 0.55 * hash(k, x * 9)) * u;
      g.lineTo(x * w + Math.cos(a) * q, y * h + Math.sin(a) * q);
    }
    g.fill();
  }
  g.globalCompositeOperation = 'source-atop';
  for (const [col, off] of [
    [INK, 1.5],
    [LIT, 0],
  ] as const) {
    g.strokeStyle = col;
    g.lineWidth = Math.max(1.5, u * 0.03);
    for (let k = 0; k < crack * 2; k++) {
      let x = (0.75 - 0.6 * hash(k, 1)) * w,
        y = (0.25 + 0.6 * hash(k, 2)) * h,
        a = Math.PI * (0.65 + 0.7 * hash(k, 3));
      g.beginPath();
      g.moveTo(x, y + off);
      for (let s = 0; s < 4; s++) {
        const L = (0.12 + 0.16 * hash(k, 10 + s)) * u;
        x += Math.cos(a) * L;
        y += Math.sin(a) * L;
        g.lineTo(x, y + off);
        a += (hash(k, 20 + s) - 0.5) * 1.8;
      }
      g.stroke();
    }
  }
  const out: Plate = { c, ax: Math.round(w / 2), ay: h };
  if (plates.size > 28) releaseStand();
  plates.set(key, out);
  return out;
}
/** Bites out of the rim: where (shares of its width and height) and how big (u). */
const BITES = [
  [0.98, 0.5, 0.2],
  [0.04, 0.72, 0.24],
  [0.62, 0.1, 0.24],
  [0.05, 0.3, 0.2],
  [0.93, 0.9, 0.22],
];
/** The broken shield in pieces: a jittered grid of quads cut from it, baked at the break. */
const COLS = 3,
  ROWS = 6;
function shardsOf(p: Plate) {
  if (p.shards) return p.shards;
  const { width: w, height: h } = p.c;
  const at = (i: number, j: number): [number, number] => [
    ((i + (i && i < COLS ? (hash(i, j + 3) - 0.5) * 0.7 : 0)) / COLS) * w,
    ((j + (j && j < ROWS ? (hash(i + 7, j) - 0.5) * 0.7 : 0)) / ROWS) * h,
  ];
  p.shards = [];
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const xs = q.map((v) => v[0]),
        ys = q.map((v) => v[1]);
      const x0 = Math.floor(Math.min(...xs)),
        y0 = Math.floor(Math.min(...ys));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.ceil(Math.max(...xs)) - x0);
      c.height = Math.max(1, Math.ceil(Math.max(...ys)) - y0);
      const g = c.getContext('2d')!;
      g.beginPath();
      for (const [x, y] of q) g.lineTo(x - x0, y - y0);
      g.clip();
      g.drawImage(p.c, -x0, -y0);
      p.shards.push({ c, x: x0 + c.width / 2 - p.ax, y: p.ay - y0 - c.height / 2 });
    }
  return p.shards;
}
export function releaseStand() {
  for (const p of plates.values()) for (const c of [p.c, ...(p.shards ?? []).map((q) => q.c)]) c.width = c.height = 0;
  plates.clear();
  releaseProps();
}

/** The shield's lean (u) as the heavy shoves with it, and its lift before the slam that plants it. */
export function shieldPose(s: Pick<StandView, 'phase' | 'inS' | 'phaseS'>, shoveS: number): { dx: number; dy: number } {
  if (s.phase === 'wait') return { dx: 0, dy: s.inS > 0.06 ? 0.34 * Math.min(1, s.inS / 0.42) : 0 };
  // out on the blow (two frames), back over a quarter second
  const k = shoveS < 0.34 ? -0.06 * Math.min(1, shoveS / 0.2) : shoveS < 0.44 ? 0.24 : Math.max(0, 0.24 * (1 - (shoveS - 0.44) / 0.26));
  return { dx: k, dy: 0 };
}

type StandStage = {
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
  // the sigil, lit in the porthole (big enough to read across the street, so it fills the ring round it too)
  if (s.suit) {
    g.save();
    g.translate(x + PORT.x * u, y - PORT.y * u);
    if (st.mirrored) g.scale(-1, 1);
    drawSigil(g, s.suit, 0, 0, PORT.r * 2.7 * u, { tier: 'bold', crop: 'screen' });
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

/** It breaks: its own pieces, thrown on past the heavy. */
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
  const lite = mix(hue, '#ffffff', 0.55);
  const p = plate(s.suit, Math.round(u), 3);
  g.imageSmoothingEnabled = true;
  (p ? shardsOf(p) : []).forEach((q, i) => {
    const vx = (1.6 + 5.4 * hash(i, 3)) * (i % 5 ? 1 : -0.7),
      vy = 1 + 6 * hash(i, 4);
    const X = x + q.x + vx * a * u,
      Y = y - Math.max(0.1 * u, q.y + (vy * a - 11 * a * a) * u);
    g.save();
    g.globalAlpha = a > 0.8 ? Math.max(0, 1 - (a - 0.8) / 0.3) : 1;
    g.translate(X, Y);
    g.rotate((hash(i, 7) - 0.5) * 16 * a);
    g.drawImage(q.c, -q.c.width / 2, -q.c.height / 2);
    g.restore();
  });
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
