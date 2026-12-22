// v8 boss room, painted (owner: Run): a bulkhead at each end that drops shut out of its housing, the lit one he is
// driving the boss to (the plate's suit on its housing, its light down the inner edge), the strip of floor lights
// between the boss and that door (what is left of the race), and the dust and sparks when the giant lands or is beaten
// into the steel. World space: the renderer draws this unmirrored, under the actors. Fine art px (1 CSS px each).
import { mix } from '../reelsArt';
import { colorOf, drawSigil } from '../sigils';
import { drawFx } from '../rig/fxAtlas';
import type { ArenaStage } from './arena';

type G = CanvasRenderingContext2D;
const INK = '#07060b',
  STEEL = '#1b1d28',
  EDGE = '#3a3e50',
  SEAM = '#0e0f17',
  HAZARD = '#c8962a',
  LIT = '#fff6e6';
const fr = (n: number) => n - Math.floor(n);
const hash = (a: number, b = 0) => fr(Math.sin(a * 91.17 + b * 47.3 + 3.1) * 43758.5453);

/** Units: the slab, and the housing it hangs from. */
export const DOOR = { w: 1.15, h: 5.4, house: 1.5, houseW: 1.7 } as const;
/** A struck door rattles this long (s); dust and sparks fly this long. */
const RATTLE_S = 0.45,
  BURST_S = 0.7;

export type RoomPaint = {
  /** Fine px per unit, and world → fine px. */
  u: number;
  toScreen(x: number, y: number): [number, number];
  w: number;
};

/** The floor lights still to cover: from the boss's near edge to the door, as [from, to] in world x (pure). */
export function runway(s: Pick<ArenaStage, 'x0' | 'x1' | 'front' | 'to' | 'phase'>): [number, number] | null {
  if (s.phase === 'done' || s.phase === 'expose') return null;
  const end = s.to > 0 ? s.x1 - 0.2 : s.x0 + 0.2;
  const a = Math.min(s.front, end),
    b = Math.max(s.front, end);
  return b - a > 0.4 ? [a, b] : null;
}

type Slab = { c: HTMLCanvasElement; w: number; h: number };
const slabs = new Map<string, Slab>();
/** The slab, or the housing, baked at a density: ribbed steel, rivets, a hazard foot. */
function steel(part: 'slab' | 'house', u: number): Slab | null {
  if (typeof document === 'undefined') return null;
  const key = part + u;
  const hit = slabs.get(key);
  if (hit) return hit;
  const w = Math.round((part === 'slab' ? DOOR.w : DOOR.houseW) * u),
    h = Math.round((part === 'slab' ? DOOR.h : DOOR.house) * u);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  const px = Math.max(1, Math.round(u / 32));
  const box = (col: string, x: number, y: number, W: number, H: number) => {
    g.fillStyle = col;
    g.fillRect(Math.round(x), Math.round(y), Math.round(W), Math.round(H));
  };
  box(INK, 0, 0, w, h);
  // the body, lit from above, in dithered steps
  for (let y = px * 2; y < h - px * 2; y += px)
    for (let x = px * 2; x < w - px * 2; x += px) {
      const k = 0.55 * (1 - y / h) + 0.35 * Math.sin((Math.PI * x) / w);
      const on = k > ((x / px + 2 * (y / px)) % 4) / 5;
      box(on ? STEEL : mix(STEEL, INK, 0.4), x, y, px, px);
    }
  const rib = Math.round((part === 'slab' ? 0.62 : 0.5) * u);
  for (let y = rib; y < h - rib * 0.6; y += rib) {
    box(SEAM, px * 2, y, w - px * 4, px * 2);
    box(EDGE, px * 2, y + px * 2, w - px * 4, px);
    for (const x of [px * 5, w - px * 7]) {
      box(EDGE, x, y - px * 5, px * 2, px * 2);
      box(SEAM, x, y - px * 3, px * 2, px);
    }
  }
  if (part === 'slab') {
    // recessed panels, and scratches where things have been thrown at it
    for (let i = 0; i < 26; i++) {
      const x = px * 3 + hash(i, 1) * (w - px * 10),
        y = px * 3 + hash(i, 2) * (h - px * 8),
        L = 2 + Math.floor(hash(i, 3) * 6);
      for (let k = 0; k < L; k++) box(hash(i, 4) < 0.5 ? EDGE : SEAM, x + k * px, y + k * px * (hash(i, 5) - 0.3), px, px);
    }
    const foot = Math.round(0.42 * u);
    for (let y = h - foot; y < h - px * 2; y += px)
      for (let x = px * 2; x < w - px * 2; x += px) box(Math.floor((x + y) / (px * 6)) % 2 ? HAZARD : INK, x, y, px, px);
    box(SEAM, px * 2, h - foot - px, w - px * 4, px);
  }
  for (const [x, W] of [
    [px, px],
    [w - px * 2, px],
  ])
    box(EDGE, x, px, W, h - px * 2);
  const out = { c, w, h };
  if (slabs.size > 7) releaseArena();
  slabs.set(key, out);
  return out;
}
export function releaseArena() {
  for (const s of slabs.values()) s.c.width = s.c.height = 0;
  slabs.clear();
}

/** One end of the room. `side`: -1 the left door, +1 the right. */
function door(g: G, s: ArenaStage, side: 1 | -1, p: RoomPaint, show: number, motion: number) {
  const { u } = p;
  const k = s.doors[side > 0 ? 1 : 0];
  // (the slab's inner face stands on the room's edge)
  const [ex, fy] = p.toScreen(side > 0 ? s.x1 : s.x0, s.y);
  const slab = steel('slab', Math.round(u)),
    house = steel('house', Math.round(u));
  if (!slab || !house) return;
  const cx = ex + side * (slab.w / 2);
  if (cx + house.w < 0 || cx - house.w > p.w) return;
  const hue = colorOf(s.suit);
  const lit = s.phase !== 'done' && side === s.to;
  const hit = side === s.crashAt && s.crash < RATTLE_S ? 1 - s.crash / RATTLE_S : 0;
  const jolt = Math.round(hit * motion * 0.09 * u * (Math.floor(s.crash * 40) % 2 ? -1 : 1));
  const top = Math.round(fy - DOOR.h * u);
  const x = Math.round(cx - slab.w / 2) + jolt;
  g.save();
  g.imageSmoothingEnabled = false;
  // guide rails down to the deck: the door's frame stands when it is open too
  for (const rx of [cx - slab.w / 2 - 0.1 * u, cx + slab.w / 2 + 0.02 * u]) {
    g.fillStyle = INK;
    g.fillRect(Math.round(rx), top, Math.round(0.1 * u), Math.round(fy - top));
    g.fillStyle = EDGE;
    g.fillRect(Math.round(rx + 0.03 * u), top, Math.max(1, Math.round(0.03 * u)), Math.round(fy - top));
  }
  // the slab hangs out of its housing by as much as it is shut
  const drop = Math.round(slab.h * k);
  if (drop > 0) g.drawImage(slab.c, 0, slab.h - drop, slab.w, drop, x, top, slab.w, drop);
  const inner = side > 0 ? x : x + slab.w;
  if (lit && drop > 0) {
    // the plate's light down its inner edge, and its glow on the steel
    const w = Math.max(2, Math.round(0.07 * u));
    const breathe = 0.8 + 0.2 * Math.sin(show * 3) * motion;
    g.globalCompositeOperation = 'lighter';
    const glow = g.createLinearGradient(inner, 0, inner + side * 1.1 * u, 0);
    glow.addColorStop(0, hue + '88');
    glow.addColorStop(1, hue + '00');
    g.globalAlpha = breathe * (0.7 + 0.3 * hit);
    g.fillStyle = glow;
    g.fillRect(Math.min(inner, inner + side * 1.1 * u), top, 1.1 * u, drop);
    const spill = g.createLinearGradient(inner, 0, inner - side * 2.6 * u, 0);
    spill.addColorStop(0, hue + '3c');
    spill.addColorStop(1, hue + '00');
    g.fillStyle = spill;
    g.fillRect(Math.min(inner, inner - side * 2.6 * u), top + 0.4 * u, 2.6 * u, drop - 0.4 * u);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = mix(hue, '#ffffff', 0.35 + 0.5 * hit);
    g.fillRect(side > 0 ? inner : inner - w, top, w, drop);
  }
  const hx = Math.round(cx - house.w / 2),
    hy = top - house.h + Math.round(0.2 * u);
  g.drawImage(house.c, hx, hy);
  // its lamp: the suit over the door he is driving it to; the other one shows how the last plate went
  const r = 0.46 * u,
    ly = hy + house.h * 0.5;
  g.fillStyle = INK;
  g.beginPath();
  g.arc(cx, ly, r + Math.max(2, 0.07 * u), 0, Math.PI * 2);
  g.fill();
  if (lit && s.suit) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    const halo = g.createRadialGradient(cx, ly, r * 0.6, cx, ly, r * 2.6);
    halo.addColorStop(0, hue + '70');
    halo.addColorStop(1, hue + '00');
    g.fillStyle = halo;
    g.fillRect(cx - r * 2.6, ly - r * 2.6, r * 5.2, r * 5.2);
    g.restore();
    drawSigil(g, s.suit, cx, ly, r * 2, { tier: 'bold', crop: 'screen' });
  } else {
    g.fillStyle = '#2a1016';
    g.beginPath();
    g.arc(cx, ly, r * 0.8, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#5a1a24';
    g.fillRect(Math.round(cx - r * 0.4), Math.round(ly - 1), Math.round(r * 0.8), 3);
  }
  g.restore();
}

/** The room behind the actors: both doors and the floor lights. */
export function drawRoom(g: G, s: ArenaStage, p: RoomPaint, show: number, motion: number) {
  door(g, s, -1, p, show, motion);
  door(g, s, 1, p, show, motion);
  const run = runway(s);
  if (!run) return;
  const { u } = p;
  const hue = colorOf(s.suit),
    hot = mix(hue, '#ffffff', 0.4);
  const [ax, ay] = p.toScreen(run[0], s.y),
    [bx] = p.toScreen(run[1], s.y);
  const step = 0.62 * u,
    a = 0.13 * u,
    h = 0.11 * u;
  const y = Math.round(ay + 0.16 * u);
  g.save();
  g.fillStyle = INK;
  g.globalAlpha = 0.7;
  g.fillRect(Math.round(ax), Math.round(y - h - 3), Math.round(bx - ax), Math.round(2 * h + 6));
  // chevrons set in the deck, a light running along them toward the door
  const end = s.to > 0 ? bx : ax;
  const n = Math.floor((bx - ax) / step);
  for (let i = 0; i < n; i++) {
    const x = end - s.to * (i + 0.6) * step;
    const wave = motion > 0 ? fr(show * 1.1 + i * 0.14) : 0.3;
    const on = wave < 0.22;
    g.globalAlpha = on ? 1 : 0.5;
    g.fillStyle = on ? hot : hue;
    const t = Math.max(2, Math.round(0.06 * u));
    for (let q = -h; q <= h; q += 1) g.fillRect(Math.round(x + s.to * (a - (Math.abs(q) / h) * a * 2)), Math.round(y + q), t, 1);
  }
  g.restore();
}

/** Over the actors' feet: dust and sparks where the giant comes down or is beaten into a door. */
export function drawRoomBursts(g: G, s: ArenaStage, p: RoomPaint, bossX: number | null, motion: number) {
  const { u } = p;
  if (s.land < BURST_S && bossX !== null) {
    const k = s.land / BURST_S;
    const [x, y] = p.toScreen(bossX, s.y);
    for (const d of [-1, 1])
      for (let i = 0; i < 2; i++)
        drawFx(g, i ? 'dust1' : 'dust2', x + d * (0.7 + i * 0.6 + 2.2 * k * (motion ? 1 : 0.3)) * u, y, u, { scale: (1.1 - i * 0.3) * (0.7 + 0.5 * k), pivot: 'b', flip: d < 0, alpha: 1 - k });
  }
  if (s.crash < BURST_S) {
    const k = s.crash / BURST_S;
    const [x, y] = p.toScreen(s.crashAt > 0 ? s.x1 : s.x0, s.y);
    const d = -s.crashAt;
    drawFx(g, 'dust2', x + d * (0.4 + 1.2 * k) * u, y, u, { scale: 1.2 + 0.4 * k, pivot: 'b', flip: d < 0, alpha: 1 - k });
    if (motion > 0) {
      const hue = colorOf(s.suit);
      for (let i = 0; i < 22; i++) {
        const vx = d * (1.5 + 7 * hash(i, 3)),
          vy = 2 + 7 * hash(i, 4),
          q = s.crash;
        const Y = 0.6 + 3.4 * hash(i, 5) + vy * q - 13 * q * q;
        if (Y < 0) continue;
        g.globalAlpha = 1 - k;
        g.fillStyle = i % 3 ? hue : LIT;
        g.fillRect(Math.round(x + vx * q * u), Math.round(y - Y * u), 3, i % 4 ? 2 : 4);
      }
      g.globalAlpha = 1;
    }
  }
}
