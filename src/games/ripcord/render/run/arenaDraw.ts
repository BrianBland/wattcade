// Boss room, painted (owner: Run): a tower-door at each end whose leaf drops shut from under its ring, the lit one he
// is driving the boss to (the plate's suit in its ring, its light down the inner edge), the strip of floor lights
// between the boss and that door (what is left of the race), and the dust and sparks when the giant lands or is beaten
// into the steel. World space: the renderer draws this unmirrored, under the actors. Fine art px (1 CSS px each).
import { mix } from '../reelsArt';
import { colorOf, drawSigil } from '../sigils';
import { drawFx } from '../rig/fxAtlas';
import { fr, hash } from './physics';
import type { ArenaStage } from './arena';
import { PROPS, prop } from './props';

type G = CanvasRenderingContext2D;
const INK = '#07060b',
  EDGE = '#3a3e50',
  LIT = '#fff6e6',
  /** A door that is nobody's: its paint gone dull. */
  DEAD = '#4a2028';

/** Units: the whole door, the share of it that is its head (the ring; the leaf comes down from behind it), and how far
 *  its inner face stands in from its painted edge. */
export const DOOR = { w: (6.9 * PROPS.door.w) / PROPS.door.h, h: 6.9, head: 0.32, face: 0.14 } as const;
/** A struck door rattles this long (s); dust and sparks fly this long. */
const RATTLE_S = 0.45,
  BURST_S = 0.7;

type RoomPaint = {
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

/** One end of the room. `side`: -1 the left door, +1 the right. */
function door(g: G, s: ArenaStage, side: 1 | -1, p: RoomPaint, show: number, motion: number) {
  const { u } = p;
  const k = s.doors[side > 0 ? 1 : 0];
  // (the leaf's inner face stands on the room's edge)
  const [ex, fy] = p.toScreen(side > 0 ? s.x1 : s.x0, s.y);
  const w = Math.round(DOOR.w * u),
    h = Math.round(DOOR.h * u);
  const x0 = Math.round(side > 0 ? ex - DOOR.face * w : ex - (1 - DOOR.face) * w);
  if (x0 + w * 2 < 0 || x0 - w > p.w) return;
  const lit = s.phase !== 'done' && side === s.to;
  // (the way out: the suit of the street behind it, lit once he has made the race)
  const out = side > 0 ? s.exit : undefined;
  const suit = lit ? s.suit : (out?.suit ?? null);
  const on = lit || !!out?.on;
  const hue = colorOf(suit);
  const c = prop('door', on ? hue : suit ? mix(hue, INK, 0.55) : DEAD, w, h);
  if (!c) return;
  const hit = side === s.crashAt && s.crash < RATTLE_S ? 1 - s.crash / RATTLE_S : 0;
  const jolt = Math.round(hit * motion * 0.09 * u * (Math.floor(s.crash * 40) % 2 ? -1 : 1));
  const top = Math.round(fy) - h,
    head = Math.round(DOOR.head * h);
  g.save();
  // guide rails down to the deck: the door's frame stands when it is open too
  for (const q of [0.16, 0.82]) {
    g.fillStyle = INK;
    g.fillRect(Math.round(x0 + q * w), top + head, Math.round(0.1 * u), h - head);
    g.fillStyle = EDGE;
    g.fillRect(Math.round(x0 + q * w + 0.03 * u), top + head, Math.max(1, Math.round(0.03 * u)), h - head);
  }
  // the leaf comes down from behind the head by as much as it is shut
  const drop = Math.round((h - head) * k);
  if (drop > 0) g.drawImage(c, 0, h - drop, w, drop, x0 + jolt, top + head, w, drop);
  const inner = Math.round(ex) + jolt;
  if (lit && drop > 0) {
    // the plate's light down its inner edge, and its glow on the steel
    const e = Math.max(2, Math.round(0.07 * u));
    const breathe = 0.8 + 0.2 * Math.sin(show * 3) * motion;
    g.globalCompositeOperation = 'lighter';
    const spill = g.createLinearGradient(inner, 0, inner - side * 2.6 * u, 0);
    spill.addColorStop(0, hue + '3c');
    spill.addColorStop(1, hue + '00');
    g.fillStyle = spill;
    g.globalAlpha = breathe * (0.7 + 0.3 * hit);
    g.fillRect(Math.min(inner, inner - side * 2.6 * u), top + head, 2.6 * u, drop);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = mix(hue, '#ffffff', 0.35 + 0.5 * hit);
    g.fillRect(side > 0 ? inner : inner - e, top + head, e, drop);
  }
  g.drawImage(c, 0, 0, w, head, x0, top, w, head);
  // in its ring: the suit of the plate he is driving it to; the other one is dark
  const [sx = 0, sy = 0, sr = 0] = PROPS.door.socket ?? [];
  const f = h / PROPS.door.h,
    cx = x0 + sx * f,
    cy = top + sy * f,
    r = sr * f;
  if (suit) {
    if (on) {
      g.globalCompositeOperation = 'lighter';
      const halo = g.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 2.8);
      halo.addColorStop(0, hue + '70');
      halo.addColorStop(1, hue + '00');
      g.fillStyle = halo;
      g.fillRect(cx - r * 2.8, cy - r * 2.8, r * 5.6, r * 5.6);
      g.globalCompositeOperation = 'source-over';
    } else g.globalAlpha = 0.45;
    drawSigil(g, suit, cx, cy, r * 2.1, { tier: 'bold', crop: 'screen' });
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
