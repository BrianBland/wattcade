import type { State } from '../sim/game';
import { reelPos, reelSpeed, type Reel } from '../sim/reel';
import type { Soul } from '../sim/types';
import { colors, disc, gold, ink, ivory, poly, rune } from './art';

// The socket reels (sim/reel.ts gives the strip and the timing; this only draws them). Each socket
// is a vertical reel window painted into a tiny low-res canvas and scaled up nearest-neighbour, so
// fast runes leave hard pixel streaks instead of a soft blur. The reel decelerates through its last
// runes, overshoots, bounces back, flashes and stamps the soul's colour. A triple or quartet in
// play adds a rising shimmer, a shaking frame and a pulse on the matching sockets; a completed set
// links its sockets with an arc of light. The sacrifice spins all four as a wheel of fate.

type G = CanvasRenderingContext2D;
type Pt = { x: number; y: number };
const tau = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const plum = '#24172f';

/** Seconds a landing keeps flashing, stamping and linking. */
export const STAMP_S = 0.42,
  LINK_S = 1.05,
  BOUNCE_S = 0.3;
/** Art pixels per design unit inside a reel window (≈2.5 screen px per art px on an iPad). */
const PIXEL = 0.62;

export type ReelLook = {
  reel: Reel | null;
  spinning: boolean;
  /** Strip position in runes, bounce included. */
  pos: number;
  /** Runes per second. */
  speed: number;
  /** Spin progress 0..1 (1 once landed). */
  u: number;
  /** Seconds since the reel landed (Infinity without a reel). */
  age: number;
};

/** What socket `i`'s reel shows at sim time `s.t`. Pure. */
export function reelLook(s: Pick<State, 't' | 'reels'>, i: number, motion = 1): ReelLook {
  const reel = s.reels?.[i] ?? null;
  if (!reel) return { reel, spinning: false, pos: 0, speed: 0, u: 1, age: Infinity };
  const t = s.t;
  if (t < reel.stop) {
    const u = clamp01((t - reel.start) / Math.max(1e-6, reel.stop - reel.start));
    return { reel, spinning: true, pos: reelPos(reel, t), speed: reelSpeed(reel, t), u, age: -1 };
  }
  const age = t - reel.stop;
  // Overshoot past the payline (the next rune peeks in from above), then settle back.
  const bounce = age < BOUNCE_S ? 0.34 * Math.exp(-age / 0.075) * Math.sin((age / 0.19) * Math.PI) * motion : 0;
  return { reel, spinning: false, pos: reel.land + bounce, speed: 0, u: 1, age };
}

/** Any spinning reel's tease: the matching soul and how close the stop is (0..1). */
export function teaseOf(s: Pick<State, 't' | 'reels'>): { match: Soul; u: number; stake: number } | null {
  let best: { match: Soul; u: number; stake: number } | null = null;
  for (let i = 0; i < 4; i++) {
    const l = reelLook(s, i);
    const r = l.reel;
    if (!l.spinning || !r || !r.stake || !r.match) continue;
    if (!best || l.u > best.u) best = { match: r.match, u: l.u, stake: r.stake };
  }
  return best;
}

/** The set the newest landing completed: its soul, the sockets holding it and the landing's age. */
export function linkOf(s: Pick<State, 't' | 'reels' | 'slots'>): { soul: Soul; sockets: number[]; age: number } | null {
  let newest: Reel | null = null;
  for (const r of s.reels ?? []) if (r && s.t >= r.stop && (!newest || r.stop > newest.stop)) newest = r;
  if (!newest) return null;
  const age = s.t - newest.stop;
  if (age > LINK_S) return null;
  const soul = s.slots[newest.index];
  if (soul !== newest.strip[newest.land]) return null;
  const sockets = s.slots.flatMap((v, i) => (v === soul && !(s.reels?.[i] && s.t < s.reels[i]!.stop) ? [i] : []));
  return sockets.length >= 2 ? { soul, sockets, age } : null;
}

/* ------------------------------------------------------------------ the window */

let cache: Array<{ c: HTMLCanvasElement; g: G } | null> = [null, null, null, null];
function surface(i: number, w: number, h: number): { c: HTMLCanvasElement; g: G } | null {
  if (typeof document === 'undefined') return null;
  let e = cache[i];
  if (!e) {
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    if (!g) return null;
    e = cache[i] = { c, g };
  }
  if (e.c.width !== w || e.c.height !== h) {
    e.c.width = w;
    e.c.height = h;
  }
  return e;
}
/** Release the four reel canvases (renderer unmount). */
export function disposeReels() {
  cache = [null, null, null, null];
}

const DRUM = ['#0d0818', '#160e24', '#1e1430', '#24182f', '#271a34'];

/**
 * Paint the reel strip centred on (0, 0) in window units: w × h, cell = rune spacing. Runes move
 * down (new ones arrive from the top). Fast runes trail stepped copies upward.
 */
function paintStrip(o: G, w: number, h: number, look: ReelLook, held: Soul, cell: number, size: number, tint: string | null, px: number) {
  // Drum: stepped bands, darkest at the rims, so the window reads as a turning cylinder.
  const bands = DRUM.length * 2 - 1;
  for (let b = 0; b < bands; b++) {
    const k = Math.min(b, bands - 1 - b);
    o.fillStyle = DRUM[k];
    o.fillRect(-w / 2, -h / 2 + (b * h) / bands, w, h / bands + 0.6);
  }
  const r = look.reel;
  const strip = r?.strip ?? [held];
  const pos = r ? look.pos : 0;
  const base = Math.floor(pos);
  // Pixels the strip moves in one 30 fps frame: the streak's length.
  const travel = (look.speed * cell) / 30;
  // The streak spans what the rune covers in one frame (up to a cell), in steps of ~1.5 art px.
  const len = look.spinning ? Math.min(travel, cell * 1.15) : 0;
  const copies = Math.min(12, Math.floor(len / (1.5 / px)));
  const stepY = copies ? len / copies : 0;
  for (let k = base - 2; k <= base + 2; k++) {
    if (k < 0 || k >= strip.length) continue;
    const soul = r ? strip[k] : held;
    const y = (pos - k) * cell;
    if (Math.abs(y) > h / 2 + cell / 2) continue;
    // Cylinder: runes squash toward the rims.
    const squash = Math.max(0.25, Math.cos(Math.min(1.3, (Math.abs(y) / (h * 0.62)) * (Math.PI / 2))));
    const c = tint ?? colors[soul];
    o.save();
    o.translate(0, y);
    o.scale(1, squash);
    for (let n = copies; n >= 1; n--) {
      // Trailing copies above the rune (it moves down), stepped in hard alpha bands.
      o.globalAlpha = n > copies * 0.6 ? 0.18 : n > copies * 0.3 ? 0.32 : 0.5;
      rune(o, soul, 0, -n * stepY, size, c);
    }
    o.globalAlpha = look.spinning && look.speed > 26 ? 0.7 : 1;
    rune(o, soul, 0, 0, size, c);
    o.restore();
  }
  o.globalAlpha = 1;
  // Rim shadow: two hard bands top and bottom.
  o.fillStyle = 'rgba(8,4,16,0.55)';
  o.fillRect(-w / 2, -h / 2, w, h * 0.12);
  o.fillRect(-w / 2, h / 2 - h * 0.12, w, h * 0.12);
  o.fillStyle = 'rgba(8,4,16,0.3)';
  o.fillRect(-w / 2, -h / 2 + h * 0.12, w, h * 0.08);
  o.fillRect(-w / 2, h / 2 - h * 0.2, w, h * 0.08);
  // A hard glint band across the payline while it spins fast.
  if (look.spinning && look.speed > 12) {
    o.fillStyle = 'rgba(255,241,206,0.10)';
    o.fillRect(-w / 2, -cell * 0.1, w, cell * 0.2);
  }
}

export type SocketGeometry = { x: number; y: number; a: number; b: number; R: number };

/**
 * One socket's reel window, frame flash, stamp, tease shimmer and match pulse. Returns the frame
 * offset (shake) so the caller can draw its letter and pips in step.
 */
export function drawReel(
  g: G,
  s: State,
  i: number,
  geo: SocketGeometry,
  can: boolean,
  motion: number,
): { dx: number; dy: number; look: ReelLook } {
  const look = reelLook(s, i, motion);
  const r = look.reel;
  const held = s.slots[i] as Soul;
  const tease = teaseOf(s);
  const jackpot = (s as { jackpot?: { at: number; fire: number } | null }).jackpot;
  const myTease = look.spinning && !!r?.stake;
  const jack = look.spinning && r?.kind === 'jackpot';
  // Shake: anticipation builds toward the stop; the jackpot rattles every reel; a clunk on landing.
  let dx = 0,
    dy = 0;
  if (motion) {
    const amp = myTease ? 0.6 + 2.2 * look.u * look.u : jack ? 1.4 : look.age >= 0 && look.age < 0.08 ? 1.6 * (1 - look.age / 0.08) : 0;
    dx = Math.sin(s.t * 61 + i * 2) * amp * motion;
    dy = Math.cos(s.t * 53 + i) * amp * 0.6 * motion + (look.age >= 0 && look.age < 0.08 ? 1.5 * (1 - look.age / 0.08) * motion : 0);
  }
  const { a, b, R } = geo;
  const x = geo.x + dx,
    y = geo.y + dy;
  const c = colors[(look.spinning ? r!.strip[Math.min(r!.land, Math.round(look.pos))] : held) as Soul];
  const stamp = look.age >= 0 && look.age < STAMP_S;
  // Frame: ivory on the landing flash, the soul's colour as it stamps, gold while it teases.
  const flash = stamp && look.age < 0.07;
  const frame = flash
    ? ivory
    : myTease || jack
      ? (Math.floor(s.t * 12) % 2 ? gold : '#ffe2a6')
      : look.spinning
        ? '#7a6283'
        : can
          ? colors[held]
          : '#503747';
  rhombus(g, x, y, a - 1, b - 1, frame);
  rhombus(g, x, y, a - 4.5, b - 3.5, stamp ? mixHex(colors[held], plum, clamp01(look.age / STAMP_S) * 0.4 + 0.6) : plum);
  // A matching socket pulses while a reel teases its set, faster as the stop nears.
  if (tease && !look.spinning && held === tease.match && motion) {
    const beat = 0.5 + 0.5 * Math.sin(s.t * (8 + 18 * tease.u));
    g.save();
    g.globalAlpha = (0.35 + 0.5 * tease.u) * beat * motion;
    rhombus(g, x, y, a + 3 + 3 * beat, b + 2 + 2 * beat, colors[held]);
    g.restore();
    rhombus(g, x, y, a - 1, b - 1, colors[held]);
    rhombus(g, x, y, a - 4.5, b - 3.5, plum);
  }
  // The window: vertical, as wide as the old soul disc and as tall as the rhombus allows.
  const w = 2 * R + 6,
    h = 2 * b - 7,
    cell = h * 0.58,
    size = R * 0.72;
  let pop = 1;
  if (stamp && motion) pop = 1 + 0.28 * Math.exp(-look.age / 0.06) * motion;
  const tint = !can && !look.spinning && !stamp ? '#a08aa6' : null;
  g.save();
  // Clip to the inner rhombus ∩ the window band.
  g.beginPath();
  g.moveTo(x, y - (b - 4));
  g.lineTo(x + (a - 5.5), y);
  g.lineTo(x, y + (b - 4));
  g.lineTo(x - (a - 5.5), y);
  g.closePath();
  g.clip();
  g.beginPath();
  g.rect(x - w / 2, y - h / 2, w, h);
  g.clip();
  const sf = surface(i, Math.ceil(w * PIXEL), Math.ceil(h * PIXEL));
  if (sf) {
    const o = sf.g;
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.clearRect(0, 0, sf.c.width, sf.c.height);
    o.setTransform(PIXEL * pop, 0, 0, PIXEL * pop, sf.c.width / 2, sf.c.height / 2);
    paintStrip(o, w / pop, h / pop, look, held, cell, size, tint, PIXEL * pop);
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;
    g.drawImage(sf.c, x - w / 2, y - h / 2, w, h);
    g.imageSmoothingEnabled = smooth;
  } else {
    g.translate(x, y);
    g.scale(pop, pop);
    paintStrip(g, w / pop, h / pop, look, held, cell, size, tint, 1);
  }
  g.restore();
  // Landing flash inside the window.
  if (flash) {
    g.save();
    g.globalAlpha = (1 - look.age / 0.07) * (0.25 + 0.3 * motion);
    rhombus(g, x, y, a - 5.5, b - 4, ivory);
    g.restore();
  }
  // Stamp: a ring of the soul's colour pressed out from the window.
  if (stamp) {
    const q = look.age / STAMP_S;
    g.save();
    g.globalAlpha = (1 - q) * (0.4 + 0.6 * motion);
    disc(g, x, y, R + 2 + (motion ? 16 * Math.sqrt(q) : 4), colors[held], 4 * (1 - q) + 1);
    g.restore();
  }
  // Payline notches (gold while a reel teases).
  const notch = myTease || jack ? gold : look.spinning ? ivory : '#6b5272';
  poly(g, notch, x - w / 2 - 1, y - 4, x - w / 2 + 5, y, x - w / 2 - 1, y + 4);
  poly(g, notch, x + w / 2 + 1, y - 4, x + w / 2 - 5, y, x + w / 2 + 1, y + 4);
  // Anticipation shimmer: gold sparks climbing the window's rims, faster and denser to the stop.
  if ((myTease || jack) && motion) {
    const n = myTease ? 3 + Math.round(5 * look.u) : 4;
    const speed = myTease ? 1.2 + 3.5 * look.u : 2.4;
    for (let k = 0; k < n; k++) {
      const q = (s.t * speed + k / n + i * 0.13) % 1;
      const side = k % 2 ? 1 : -1;
      const sx = x + side * (w / 2 + 3),
        sy = y + h / 2 - q * h;
      g.save();
      g.globalAlpha = Math.sin(q * Math.PI) * (myTease ? 0.5 + 0.5 * look.u : 0.7) * motion;
      sparkle(g, sx, sy, 2.2 + 2 * look.u, k % 3 ? gold : ivory);
      g.restore();
    }
  }
  void jackpot;
  return { dx, dy, look };
}

/** Arcs of light between the sockets of the set the newest landing completed. */
export function drawLinks(g: G, s: State, centres: readonly Pt[], centre: Pt, motion: number) {
  const link = linkOf(s);
  if (!link) return;
  const { soul, sockets, age } = link;
  const c = colors[soul];
  const draw = clamp01(age / 0.16);
  const fade = 1 - clamp01((age - (LINK_S - 0.35)) / 0.35);
  // Walk the diamond in order Y, A, B, Z so a triple bends around the plate and a quartet rings it.
  const ring = [0, 2, 3, 1].filter((i) => sockets.includes(i));
  const pairs: Array<[number, number]> = [];
  for (let k = 0; k + 1 < ring.length; k++) pairs.push([ring[k], ring[k + 1]]);
  if (ring.length === 4) pairs.push([ring[3], ring[0]]);
  g.save();
  g.lineCap = 'round';
  for (const [p, q] of pairs) {
    const A = centres[p],
      B = centres[q];
    const mx = (A.x + B.x) / 2,
      my = (A.y + B.y) / 2;
    // Bow away from the plate's centre.
    const ox = mx - centre.x,
      oy = my - centre.y;
    const len = Math.hypot(ox, oy);
    // Opposite sockets (Z–A, Y–B) bow over the plate instead of crossing its middle.
    const [nx, ny] = len > 1 ? [ox / len, oy / len] : Math.abs(A.y - B.y) < 1 ? [0, -1] : [1, 0];
    const bow = len > 1 ? 16 : Math.abs(A.y - B.y) < 1 ? (Math.abs(A.x - B.x) * 0.22) : Math.abs(A.y - B.y) * 0.55;
    const cx = mx + nx * bow,
      cy = my + ny * bow * (len > 1 ? 0.75 : 1);
    for (const [width, colour, alpha] of [
      [9, c, 0.35],
      [4, c, 0.9],
      [1.6, ivory, 1],
    ] as const) {
      g.globalAlpha = alpha * fade * (motion ? 1 : 0.85);
      g.strokeStyle = colour;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(A.x, A.y);
      // Draw on: trace the curve up to `draw`.
      const steps = 12;
      for (let n = 1; n <= Math.ceil(steps * draw); n++) {
        const k = Math.min(draw, n / steps);
        const ix = (1 - k) * (1 - k) * A.x + 2 * (1 - k) * k * cx + k * k * B.x,
          iy = (1 - k) * (1 - k) * A.y + 2 * (1 - k) * k * cy + k * k * B.y;
        g.lineTo(ix, iy);
      }
      g.stroke();
    }
    // A spark rides each arc as it draws.
    if (draw < 1 && motion) {
      const k = draw;
      const ix = (1 - k) * (1 - k) * A.x + 2 * (1 - k) * k * cx + k * k * B.x,
        iy = (1 - k) * (1 - k) * A.y + 2 * (1 - k) * k * cy + k * k * B.y;
      g.globalAlpha = fade;
      sparkle(g, ix, iy, 6, ivory);
    }
  }
  g.restore();
}

/** The hand name's punch after a landing completes a set: a scale ≥ 1 and a flash 0..1. */
export function handPunch(s: Pick<State, 't' | 'reels' | 'slots'>, motion: number): { scale: number; flash: number } {
  const link = linkOf(s);
  if (!link || link.age > 0.6) return { scale: 1, flash: 0 };
  const q = link.age;
  return {
    scale: 1 + (motion ? 0.55 * Math.exp(-q / 0.09) * Math.cos(q * 18) ** 2 : 0),
    flash: 1 - clamp01(q / 0.35),
  };
}

/** The caption that punches in over the plate when a set completes ("Triple"), or null. */
export function setCaption(s: State, motion: number): { text: string; scale: number; alpha: number; lift: number; soul: Soul } | null {
  const link = linkOf(s);
  if (!link) return null;
  const n = link.sockets.length;
  const text = n === 4 ? 'Quartet!' : n === 3 ? 'Triple!' : s.hand.name === 'Two pair' && s.hand.count === 2 ? 'Two pair!' : 'Pair';
  const q = link.age;
  return {
    text,
    scale: 1 + (motion ? 0.8 * Math.exp(-q / 0.07) : 0),
    alpha: 1 - clamp01((q - (LINK_S - 0.3)) / 0.3),
    lift: motion ? 10 * q : 0,
    soul: link.soul,
  };
}

/**
 * Wheel of fate: while the sacrifice spins up, six halo teeth orbit the plate, faster and faster,
 * then fling outward as the finisher fires. Returns the medallion's tooth spin (radians).
 */
export function drawJackpot(g: G, s: State, centre: Pt, rx: number, ry: number, motion: number): number {
  const jp = (s as { jackpot?: { at: number; fire: number; lead: Soul } | null }).jackpot;
  const shadow = s.fx.find((f) => f.kind === 'shadow' && s.t - f.at >= 0 && s.t - f.at < 0.35);
  if (!jp && !shadow) return 0;
  const lead = (jp?.lead ?? shadow?.soul ?? 'Wolf') as Soul;
  const span = jp ? Math.max(1e-6, jp.fire - jp.at) : 1;
  const u = jp ? clamp01((s.t - jp.at) / span) : 1;
  const fling = shadow ? clamp01((s.t - shadow.at) / 0.35) : 0;
  const spin = jp ? (u * u * 5.5 + u * 1.2) * tau * 0.25 : 0;
  g.save();
  // A gold rim pulse on the plate.
  g.globalAlpha = (jp ? 0.25 + 0.5 * u : 0.75 * (1 - fling)) * (motion ? 1 : 0.6);
  g.strokeStyle = gold;
  g.lineWidth = 3 + 4 * u;
  g.beginPath();
  g.ellipse(centre.x, centre.y, rx, ry, 0, 0, tau);
  g.stroke();
  for (let k = 0; k < 6; k++) {
    const ang = (k / 6) * tau + (motion ? spin * 4 : 0) - Math.PI / 2;
    const out = 1 + fling * 1.6 * motion;
    const X = centre.x + Math.cos(ang) * rx * out,
      Y = centre.y + Math.sin(ang) * ry * out;
    g.globalAlpha = (1 - fling) * (0.55 + 0.45 * u);
    g.save();
    g.translate(X, Y);
    g.rotate(ang + Math.PI / 2);
    poly(g, ink, -7, 7, 0, -12, 7, 7);
    poly(g, k % 2 ? ivory : colors[lead], -5, 5, 0, -9, 5, 5);
    g.restore();
  }
  g.restore();
  return spin;
}

/* ------------------------------------------------------------------ kit */

function rhombus(g: G, x: number, y: number, a: number, b: number, c: string) {
  poly(g, c, x, y - b, x + a, y, x, y + b, x - a, y);
}
function sparkle(g: G, x: number, y: number, r: number, c: string) {
  poly(g, c, x, y - r * 1.6, x + r * 0.45, y, x, y + r * 1.6, x - r * 0.45, y);
  poly(g, c, x - r * 1.1, y, x, y - r * 0.35, x + r * 1.1, y, x, y + r * 0.35);
}
function mixHex(a: string, b: string, k: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const A = p(a),
    B = p(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join('');
}
