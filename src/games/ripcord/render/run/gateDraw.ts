// A district's gate, painted (owner: Run): a tower of scrap and signs over the road with a ring on its brow and a
// shutter across the way through. The ring holds the suit of the street behind it: dark while the race is on, lit with
// the tower's signs once he has made it, and then he goes through the shutter. Missed, it stays dark and the shutter
// rolls up after a beat. Between two stages of a district only its foot stands across the road, its shutter down. Two
// passes, fine art px: the tower behind the bodies, the shutter in front of them.
import { colorOf, drawSigil } from '../sigils';
import { mix } from '../reelsArt';
import { drawFx } from '../rig/fxAtlas';
import { makeCanvas, release } from '../paint/kit';
import { liftOf, type CrashView } from './crash';
import { hash } from './physics';
import { PROPS, prop, shardsOf } from './props';
import { DOOR } from './arenaDraw';

type G = CanvasRenderingContext2D;
type Layer = { /** Fine px per unit. */ u: number; toScreen(x: number, y: number): [number, number]; w: number };
const INK = '#07060b',
  DEAD = '#5a2024';
/** The tower's height (u): its way through is then as wide as the crash and well over his head. */
const TALL = 7.7;
/** Seconds the shutter's pieces fly. */
const FLY = 1.3;

/** Where it all is, in units from its feet: the tower, its ring, its way through and the shutter in it (pure). */
export const GATE = (() => {
  const { w, h, socket = [0, 0, 0], open = [0, 0, 0] } = PROPS.gate;
  const k = TALL / h;
  const mid = (open[0] + open[2]) / 2;
  const wide = (open[2] - open[0]) * k;
  return {
    w: w * k,
    h: TALL,
    left: -mid * k,
    ring: { x: (socket[0] - mid) * k, y: (h - socket[1]) * k, r: socket[2] * k },
    way: { w: wide, h: (h - open[1]) * k },
    shutter: { w: wide, h: (wide * PROPS.shutter.h) / PROPS.shutter.w },
  };
})();

/** How much of the tower stands between two stages (u). */
const FOOT = GATE.way.h + 0.5;

const hueOf = (v: CrashView) => {
  if (v.kind === 'shutter') return '#a87a2a'; // hazard paint
  const hue = colorOf(v.suit);
  return v.blind === 'cleared' ? hue : v.blind === 'failed' ? DEAD : mix(hue, INK, 0.55);
};

/** Behind the bodies: the tower, its footings where the ground falls away, and its ring. */
export function drawGateTower(g: G, v: CrashView, show: number, l: Layer, motion: number) {
  if (v.door) return;
  const { u } = l;
  const [x, y] = l.toScreen(v.x, v.y0);
  const X = Math.round(x + GATE.left * u),
    W = Math.round(GATE.w * u),
    H = Math.round(GATE.h * u);
  if (X > l.w || X + W < 0) return;
  const c = prop('gate', hueOf(v), W, H);
  if (!c) return;
  const Y = Math.round(y) - H;
  g.save();
  if (v.kind === 'shutter') {
    // its foot, under a beam
    const top = Math.round(y - FOOT * u),
      b = Math.max(3, Math.round(0.2 * u));
    g.drawImage(c, 0, top - Y, W, H + Y - top, X, top, W, H + Y - top);
    g.fillStyle = INK;
    g.fillRect(X - Math.round(0.1 * u), top - b, W + Math.round(0.2 * u), b + 1);
    g.fillStyle = '#4a4148';
    g.fillRect(X - Math.round(0.1 * u), top - b, W + Math.round(0.2 * u), Math.max(1, Math.round(u / 40)));
    g.fillStyle = '#8a6424';
    for (let i = 0.2; i < GATE.w - 0.2; i += 0.42) g.fillRect(Math.round(X + i * u), Math.round(top - b * 0.55), Math.round(0.2 * u), Math.max(1, Math.round(b * 0.25)));
  }
  for (const side of [0, 1] as const) {
    const deep = Math.min(9, v.legs?.[side] ?? 0) * u;
    if (deep < 2) continue;
    const a = side ? x + (GATE.way.w / 2) * u : X + 0.35 * u,
      b = side ? X + W - 0.35 * u : x - (GATE.way.w / 2) * u;
    const f = g.createLinearGradient(0, y, 0, y + deep);
    f.addColorStop(0, '#1b1820');
    f.addColorStop(1, INK);
    g.fillStyle = f;
    g.fillRect(Math.round(a), Math.round(y) - 1, Math.round(b - a), Math.round(deep) + 2);
  }
  if (v.kind === 'shutter') return g.restore();
  g.drawImage(c, X, Y);
  const rx = x + GATE.ring.x * u,
    ry = y - GATE.ring.y * u,
    r = GATE.ring.r * u;
  const on = v.blind === 'cleared';
  if (v.suit && v.blind !== 'failed') {
    const hue = colorOf(v.suit);
    g.save();
    g.globalAlpha = on ? 1 : 0.4 + 0.12 * Math.sin(show * 3) * motion;
    drawSigil(g, v.suit, rx, ry, r * 1.9, { tier: 'bold', crop: 'screen' });
    g.restore();
    if (on) {
      g.globalCompositeOperation = 'lighter';
      const halo = g.createRadialGradient(rx, ry, r * 0.5, rx, ry, r * 3.2);
      halo.addColorStop(0, hue + '66');
      halo.addColorStop(1, hue + '00');
      g.fillStyle = halo;
      g.fillRect(rx - r * 3.2, ry - r * 3.2, r * 6.4, r * 6.4);
      // its light down the way through, onto the road
      const fall = g.createLinearGradient(0, y - GATE.way.h * u, 0, y);
      fall.addColorStop(0, hue + '00');
      fall.addColorStop(1, hue + '40');
      g.fillStyle = fall;
      g.fillRect(x - (GATE.way.w / 2) * u, y - GATE.way.h * u, GATE.way.w * u, GATE.way.h * u);
    }
  }
  g.restore();
}

let broken: { key: string; bits: ReturnType<typeof shardsOf> } | null = null;
/** What flies when he goes through steel `w` × `h` u standing at x,y: its own pieces, and dust at its foot. */
function burst(g: G, v: CrashView, name: 'shutter' | 'door', hue: string, w: number, h: number, l: Layer, k: number, motion: number) {
  // (a door's ring stays up: only the leaf under it goes)
  const head = name === 'door' ? DOOR.head : 0;
  const { u } = l;
  if (motion <= 0 || k > FLY) return;
  const key = `${name}|${v.at}|${Math.round(u)}`;
  if (broken?.key !== key) {
    const from = prop(name, hue, Math.round(w * u), Math.round(h * u));
    if (!from) return;
    releaseGate();
    const leaf = makeCanvas(from.width, Math.round(from.height * (1 - head)));
    leaf.getContext('2d')!.drawImage(from, 0, leaf.height - from.height);
    broken = { key, bits: shardsOf(leaf, 4, 6) };
    release(leaf);
  }
  g.imageSmoothingEnabled = true;
  broken.bits.forEach((q, i) => {
    const X = v.x - w / 2 + q.x / u + (3 + 10 * hash(i, v.seed + 1)) * k,
      Y0 = v.y0 + h * (1 - head) - q.y / u;
    // (the ones at his height go first and flattest)
    const Y = Math.max(v.y0 + 0.08, Y0 + (1 + 6 * hash(i, v.seed + 2) - 0.8 * Math.abs(Y0 - v.hitY)) * k - 13 * k * k);
    const [x, y] = l.toScreen(X, Y);
    g.save();
    g.globalAlpha = k > FLY - 0.35 ? (FLY - k) / 0.35 : 1;
    g.translate(x, y);
    g.rotate((hash(i, 7) - 0.5) * 15 * Math.min(k, 0.8));
    g.drawImage(q.c, -q.c.width / 2, -q.c.height / 2);
    g.restore();
  });
  if (k < 0.5) {
    const [x, y] = l.toScreen(v.x + 0.3 + 2 * k, v.y0);
    drawFx(g, 'dust2', x, y, u, { scale: 1.3 + k, pivot: 'b', alpha: 1 - k / 0.5 });
  }
}

/** In front of them: the shutter down across the way, rolling up, or going to pieces round him. */
export function drawGateShutter(g: G, v: CrashView, show: number, l: Layer, motion: number) {
  const { u } = l;
  const hue = hueOf(v);
  const k = v.at < 0 ? -1 : show - v.at;
  // (a boss room's far door: the leaf under its ring)
  if (v.door) return k >= 0 ? burst(g, v, 'door', hue, DOOR.w, DOOR.h, l, k, motion) : undefined;
  if (k >= 0) return burst(g, v, 'shutter', hue, GATE.shutter.w, GATE.shutter.h, l, k, motion);
  const up = liftOf(v, show);
  if (up >= 1) return;
  const [x, y] = l.toScreen(v.x, v.y0);
  const W = Math.round(GATE.shutter.w * u),
    H = Math.round(GATE.shutter.h * u),
    way = Math.round(GATE.way.h * u);
  const c = prop('shutter', hue, W, H);
  if (!c || x - W > l.w || x + W < 0) return;
  g.save();
  g.beginPath();
  g.rect(x - W / 2 - 1, y - way, W + 2, way);
  g.clip();
  g.drawImage(c, Math.round(x - W / 2), Math.round(y) - H - Math.round(up * H));
  // (in the shade of the lintel)
  const s = g.createLinearGradient(0, y - way, 0, y - way + 0.6 * u);
  s.addColorStop(0, 'rgba(5,4,8,0.8)');
  s.addColorStop(1, 'rgba(5,4,8,0)');
  g.fillStyle = s;
  g.fillRect(x - W / 2, y - way, W, 0.6 * u);
  g.restore();
}

export function releaseGate() {
  for (const q of broken?.bits ?? []) q.c.width = q.c.height = 0;
  broken = null;
}
