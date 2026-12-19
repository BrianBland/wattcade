// The Afterimage: the right-paddle sacrifice as a three-beat finisher.
//   1. Collar unclasp (250 ms): the world dims, the halo's six teeth fly off.
//   2. The move (1.2 s): a skyline-scale ink executioner performs the lead soul's move.
//      Wolf = a gold pack pours out of a stained-glass window through the crowd,
//      Blood = a blood moon opens into a jaw and bites, Storm = a walking thunderhead,
//      Bell = a requiem of ghost strikes. A Quartet is bigger and inverts the palette.
//   3. Aftermath (0.9 s): gib rain, and the four new souls click in one by one.
// Pure Canvas 2D drawing from the snapshot: no state, bounded counts, motion-scaled.
import type { Soul } from '../sim/types';
import type { State } from '../sim/game';
import type { Layout } from './layout';
import { colors, disc, gold, ink, ivory, line, poly, red, rune } from './art';

type G = CanvasRenderingContext2D;
type Fx = State['fx'][number];
export interface FinisherTrack {
  floor(x: number): number;
  solid(x: number): number;
}

export const UNCLASP = 0.25,
  MOVE = 1.2,
  AFTER = 0.9;
export const FINISHER_S = UNCLASP + MOVE + AFTER;
/** The main giant's decisive cut lands here (seconds after the sacrifice). */
export const CUT = 0.62;
const HERO = 0.19,
  GIANT = 0.37;
const tau = Math.PI * 2;
const shadowInk = '#1a0f2c',
  steel = '#8d8aa8',
  porcelain = '#eef3ff',
  glaze = '#9fb6ff',
  gore = '#c0133f';

const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** The top of the world's frame (just under the header strip). */
const topOf = (l: Layout) => (l.world?.top ?? 92) + 4;
const ease = (k: number) => k * k * (3 - 2 * k);
const easeOut = (p: number) => 1 - (1 - p) * (1 - p);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** The newest sacrifice still playing, if any. */
export function activeFinisher(s: Pick<State, 't' | 'fx'>): Fx | undefined {
  for (let i = s.fx.length - 1; i >= 0; i--) {
    const f = s.fx[i];
    if (f.kind !== 'shadow') continue;
    const a = s.t - f.at;
    if (a >= 0 && a < FINISHER_S) return f;
  }
  return undefined;
}

/** True for a Quartet sacrifice (strength 5 in today's hand table). */
export const quartet = (f: Pick<Fx, 'power'>) => f.power >= 5;

/** Bell ghost strike i lands here and at this screen fraction. */
const bellCut = (i: number) => 0.5 + i * 0.22;
const bellX = (i: number) => 0.44 + i * 0.14;

/**
 * Seconds after the sacrifice when its move reaches a victim at screen fraction x.
 * Effects draws the victim trembling until then and bursts it on this beat.
 */
export function strikeDelay(soul: Soul | undefined, x: number, rank: number): number {
  switch (soul) {
    case 'Wolf':
      return 0.66 + 0.62 * Math.max(0.3, Math.min(1, x - 0.1));
    case 'Storm':
      return 0.45 + 0.95 * clamp01((x - 0.3) / 0.75) + 0.05;
    case 'Bell': {
      const i = Math.max(0, Math.min(3, Math.round((x - bellX(0)) / 0.14)));
      return bellCut(i) + 0.03;
    }
    default:
      return 0.95 + Math.min(8, rank) * 0.025;
  }
}

/** Halo teeth still on the hero's halo (0..6) during a sacrifice; 6 otherwise. */
export function haloTeeth(s: Pick<State, 't' | 'fx'>): number {
  const f = activeFinisher(s);
  if (!f) return 6;
  const a = s.t - f.at;
  if (a < UNCLASP) return 6 - Math.min(6, Math.floor(a / 0.035) + 1);
  const back = UNCLASP + MOVE + 0.12;
  return a < back ? 0 : Math.min(6, Math.floor((a - back) / 0.09) + 1);
}

/* ---------------- shared debris pieces (also used by effects) ---------------- */
export type Piece =
  | 'gear'
  | 'spring'
  | 'tooth'
  | 'shard'
  | 'confetti'
  | 'plate'
  | 'iron'
  | 'mask'
  | 'helm'
  | 'bone'
  | 'chunk'
  | 'cloth'
  | 'smoke'
  | 'coin'
  | 'glass';

/** One debris piece at the origin, roughly `sz` across. */
export function piece(g: G, kind: Piece, sz: number, seed: number) {
  switch (kind) {
    case 'confetti':
      g.fillStyle = seed % 3 ? red : gore;
      g.fillRect(-sz * 0.5, -sz * 0.35, sz, sz * 0.7);
      return;
    case 'gear': {
      g.fillStyle = seed % 2 ? gold : steel;
      for (let t = 0; t < 6; t++) {
        g.rotate(tau / 6);
        g.fillRect(-sz * 0.18, -sz, sz * 0.36, sz * 0.4);
      }
      disc(g, 0, 0, sz * 0.72, seed % 2 ? gold : steel);
      disc(g, 0, 0, sz * 0.28, ink);
      return;
    }
    case 'spring':
      g.lineJoin = 'round';
      line(g, ink, sz * 0.42, -sz, 0, -sz * 0.6, -sz * 0.5, -sz * 0.2, sz * 0.5, sz * 0.2, -sz * 0.5, sz * 0.6, sz * 0.5, sz, 0);
      line(g, '#d8d2e6', sz * 0.2, -sz, 0, -sz * 0.6, -sz * 0.5, -sz * 0.2, sz * 0.5, sz * 0.2, -sz * 0.5, sz * 0.6, sz * 0.5, sz, 0);
      return;
    case 'tooth':
      poly(g, ink, -sz * 0.55, -sz * 0.75, sz * 0.55, -sz * 0.75, sz * 0.1, sz * 1.05);
      poly(g, ivory, -sz * 0.38, -sz * 0.6, sz * 0.38, -sz * 0.6, sz * 0.06, sz * 0.8);
      return;
    case 'shard':
    case 'glass': {
      const c = kind === 'glass' ? [colors.Wolf, colors.Storm, colors.Bell, colors.Blood][seed % 4] : porcelain;
      poly(g, ink, -sz - 1.5, -sz * 0.5 - 1.5, sz * 0.7 + 1.5, -sz - 1.5, sz + 1.5, sz * 0.4, -sz * 0.2, sz + 1.5);
      poly(g, c, -sz, -sz * 0.5, sz * 0.7, -sz, sz, sz * 0.4, -sz * 0.2, sz);
      line(g, kind === 'glass' ? ivory : glaze, 1.4, -sz * 0.4, -sz * 0.2, sz * 0.2, sz * 0.3);
      return;
    }
    case 'plate':
      poly(g, ink, -sz - 2, -sz * 0.4 - 2, sz + 2, -sz * 0.7 - 2, sz * 0.8 + 2, sz * 0.5 + 2, -sz * 0.8 - 2, sz * 0.6 + 2);
      poly(g, gold, -sz, -sz * 0.4, sz, -sz * 0.7, sz * 0.8, sz * 0.5, -sz * 0.8, sz * 0.6);
      line(g, '#fff3c4', 2, -sz * 0.6, -sz * 0.2, sz * 0.5, -sz * 0.45);
      return;
    case 'iron':
      poly(g, ink, -sz - 2, sz * 0.6 + 2, 0, -sz - 2, sz + 2, sz * 0.6 + 2);
      poly(g, '#56506a', -sz, sz * 0.6, 0, -sz, sz, sz * 0.6);
      line(g, steel, 2, -sz * 0.4, sz * 0.2, 0, -sz * 0.5);
      return;
    case 'mask': {
      // Half a porcelain mask with one eye hole and a crack.
      const side = seed % 2 ? 1 : -1;
      g.scale(side, 1);
      g.beginPath();
      g.moveTo(0, -sz * 1.2);
      g.quadraticCurveTo(sz * 1.1, -sz * 1.1, sz * 0.9, 0);
      g.quadraticCurveTo(sz * 0.7, sz * 1.1, 0, sz * 1.2);
      g.lineTo(sz * 0.2, sz * 0.3);
      g.lineTo(-sz * 0.1, -sz * 0.4);
      g.closePath();
      g.fillStyle = porcelain;
      g.fill();
      g.lineWidth = 2.5;
      g.strokeStyle = ink;
      g.stroke();
      disc(g, sz * 0.45, -sz * 0.3, sz * 0.22, ink);
      line(g, gore, 2, sz * 0.45, -sz * 0.05, sz * 0.5, sz * 0.5);
      return;
    }
    case 'helm':
      poly(g, ink, -sz - 2, sz * 0.5 + 2, -sz - 2, -sz * 0.3, -sz * 0.3, -sz - 2, sz * 0.3, -sz - 2, sz + 2, -sz * 0.3, sz + 2, sz * 0.5 + 2);
      poly(g, gold, -sz, sz * 0.5, -sz, -sz * 0.3, -sz * 0.3, -sz, sz * 0.3, -sz, sz, -sz * 0.3, sz, sz * 0.5);
      g.fillStyle = ink;
      g.fillRect(-sz * 0.7, -sz * 0.15, sz * 1.4, sz * 0.18);
      line(g, red, 2, 0, -sz * 0.9, 0, sz * 0.4);
      return;
    case 'bone':
      line(g, ivory, sz * 0.5, -sz, 0, sz, 0);
      disc(g, -sz, -sz * 0.3, sz * 0.35, ivory);
      disc(g, sz, -sz * 0.3, sz * 0.35, ivory);
      return;
    case 'chunk':
      disc(g, 0, 0, sz, gore);
      disc(g, -sz * 0.3, -sz * 0.3, sz * 0.45, '#ff7a9c');
      return;
    case 'cloth':
      poly(g, '#3a2350', -sz, -sz * 0.5, sz * 0.9, -sz * 0.8, sz, sz * 0.2, sz * 0.4, sz * 0.9, -sz * 0.2, sz * 0.4, -sz * 0.8, sz);
      line(g, gold, 1.6, -sz * 0.8, -sz * 0.3, sz * 0.7, -sz * 0.6);
      return;
    case 'smoke':
      g.globalAlpha *= 0.55;
      disc(g, 0, 0, sz, colors.Bell);
      disc(g, sz * 0.5, -sz * 0.35, sz * 0.7, '#efe3ff');
      return;
    case 'coin':
      g.fillStyle = gold;
      g.beginPath();
      g.ellipse(0, 0, sz * Math.abs(Math.cos(seed)) + 1, sz, 0, 0, tau);
      g.fill();
      return;
  }
}

/* ---------------- the giant ink executioner ---------------- */
type Look = { body: string; rim: string; eye: string; edge: string };

/** Sword angle (radians, y down) for the main giant at sacrifice time a. */
function giantSword(a: number, soul: Soul | undefined): number {
  const rest = 2.4,
    raise = 3.98,
    done = 7.03;
  if (a < 0.2) return rest;
  if (soul === 'Storm') return mix(rest, 4.95, ease(clamp01((a - 0.2) / 0.3)));
  if (soul === 'Bell' && a >= 0.38) {
    // Four strikes in rhythm, each a quick raise and cut.
    const i = Math.min(3, Math.max(0, Math.floor((a - 0.38) / 0.22)));
    const q = (a - 0.38 - i * 0.22) / 0.22;
    return q < 0.55 ? mix(done, raise + tau, ease(q / 0.55)) - tau : mix(raise, done, clamp01((q - 0.55) / 0.25) ** 2);
  }
  if (a < 0.5) return mix(rest, raise, ease((a - 0.2) / 0.3));
  if (a < CUT) return mix(raise, done, ((a - 0.5) / (CUT - 0.5)) ** 2);
  return done + 0.06 * Math.min(1, a - CUT);
}

/**
 * The silhouette, authored 100 units tall around its foot point: pointed cone hood with two
 * eye holes, toothed halo, tattered coat, red chain from the spine and an oversized sword.
 */
function giant(g: G, x: number, y: number, h: number, ang: number, look: Look, sway: number, smear: number) {
  g.save();
  g.translate(x, y);
  const k = h / 100;
  g.scale(k, k);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const rim = 1.3;
  // Halo far behind: iron ring with six teeth.
  g.save();
  g.translate(-3, -84);
  g.rotate(sway * 0.3);
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const t0 = (i / 6) * tau;
    g.moveTo(Math.cos(t0 - 0.16) * 17, Math.sin(t0 - 0.16) * 17);
    g.lineTo(Math.cos(t0) * 29, Math.sin(t0) * 29);
    g.lineTo(Math.cos(t0 + 0.16) * 17, Math.sin(t0 + 0.16) * 17);
  }
  g.fillStyle = look.body;
  g.fill();
  g.strokeStyle = look.rim;
  g.lineWidth = rim;
  g.stroke();
  g.beginPath();
  g.arc(0, 0, 18, 0, tau);
  g.lineWidth = 5;
  g.strokeStyle = look.body;
  g.stroke();
  g.beginPath();
  g.arc(0, 0, 20.6, 0, tau);
  g.lineWidth = rim * 0.8;
  g.strokeStyle = look.rim;
  g.stroke();
  g.restore();
  // Chain from the spine, trailing behind.
  for (let i = 0; i < 9; i++) {
    const u = i / 8;
    const cx = -14 - u * 44,
      cy = -50 + u * 40 + Math.sin(u * 5 + sway * 3) * 5 * u;
    g.beginPath();
    g.ellipse(cx, cy, 3.4, i % 2 ? 1 : 2.2, 0.7 + u * 0.4, 0, tau);
    g.lineWidth = 1.6;
    g.strokeStyle = i % 2 ? '#7a0a2c' : red;
    g.stroke();
  }
  // Tattered coat.
  g.beginPath();
  g.moveTo(-15, -60);
  g.lineTo(16, -60);
  g.quadraticCurveTo(28, -34, 36 + sway * 2, -3);
  const hem = [26, 2, 18, -4, 10, 3, 1, -3, -9, 4, -19, -2, -29, 3, -40 - sway * 3, -3];
  for (let i = 0; i < hem.length; i += 2) g.lineTo(hem[i], hem[i + 1]);
  g.quadraticCurveTo(-32, -34, -15, -60);
  g.closePath();
  g.fillStyle = look.body;
  g.fill();
  g.strokeStyle = look.rim;
  g.lineWidth = rim;
  g.stroke();
  // Coat folds catch a little of the soul light.
  g.save();
  g.globalAlpha *= 0.3;
  line(g, look.rim, 1.2, 4, -52, 14, -6);
  line(g, look.rim, 1.2, -6, -50, -14, -4);
  line(g, look.rim, 1.2, 10, -40, 26, -8);
  g.restore();
  // Pointed cone hood with two eye holes.
  g.beginPath();
  g.moveTo(-17, -56);
  g.quadraticCurveTo(-14, -84, -6, -106);
  g.quadraticCurveTo(10, -84, 19, -56);
  g.quadraticCurveTo(2, -51, -17, -56);
  g.fillStyle = look.body;
  g.fill();
  g.stroke();
  disc(g, 4, -70, 3.4, look.eye);
  disc(g, 13, -69, 3, look.eye);
  // Sword arm and the oversized blade.
  const sx = 11,
    sy = -55;
  const hx = sx + Math.cos(ang) * 16,
    hy = sy + Math.sin(ang) * 16;
  line(g, look.body, 9, sx, sy, hx, hy);
  if (smear > 0) {
    g.save();
    g.globalAlpha *= smear;
    g.beginPath();
    g.arc(hx, hy, 92, ang - 1.5, ang, false);
    g.arc(hx, hy, 40, ang, ang - 1.5, true);
    g.closePath();
    g.fillStyle = look.edge;
    g.fill();
    g.restore();
  }
  g.save();
  g.translate(hx, hy);
  g.rotate(ang);
  poly(g, look.body, 4, -4, 84, -3.2, 96, 0, 84, 3.2, 4, 4);
  g.strokeStyle = look.rim;
  g.lineWidth = rim;
  g.stroke();
  line(g, look.edge, 1.4, 8, -2.6, 86, -2.2);
  poly(g, look.body, 2, -11, 6, -11, 6, 11, 2, 11);
  g.stroke();
  disc(g, -7, 0, 3, look.body);
  g.restore();
  g.restore();
}

/* ---------------- the family moves ---------------- */
function glassWindow(g: G, wx: number, wy: number, ww: number, wh: number, a: number, m: number, id: number) {
  const show = ease(clamp01((a - 0.28) / 0.2)) * (1 - clamp01((a - 1.3) / 0.25));
  if (show <= 0) return;
  const broken = a >= CUT;
  g.save();
  g.globalAlpha *= show;
  // Gothic lancet arch frame.
  const arch = (inset: number) => {
    g.beginPath();
    g.moveTo(wx - ww / 2 + inset, wy + wh / 2 - inset);
    g.lineTo(wx - ww / 2 + inset, wy - wh / 6);
    g.quadraticCurveTo(wx - ww / 2 + inset, wy - wh / 2 + inset, wx, wy - wh / 2 + inset);
    g.quadraticCurveTo(wx + ww / 2 - inset, wy - wh / 2 + inset, wx + ww / 2 - inset, wy - wh / 6);
    g.lineTo(wx + ww / 2 - inset, wy + wh / 2 - inset);
    g.closePath();
  };
  arch(-10);
  g.fillStyle = '#2a1834';
  g.fill();
  arch(0);
  g.fillStyle = broken ? '#3b2148' : '#ffcf6b';
  g.fill();
  if (!broken) {
    // Leaded panes and the hunting scene's wolf rune.
    g.save();
    arch(0);
    g.clip();
    disc(g, wx, wy - wh * 0.05, ww * 0.34, '#fff1ce');
    g.globalAlpha *= 0.85;
    rune(g, 'Wolf', wx, wy - wh * 0.05, ww * 0.22, '#c98a2c');
    g.lineWidth = 4;
    g.strokeStyle = '#4a2c1e';
    g.beginPath();
    for (let i = -2; i <= 2; i++) {
      g.moveTo(wx + (i * ww) / 5, wy - wh / 2);
      g.lineTo(wx + (i * ww) / 5 + (hash(id + i) - 0.5) * 20, wy + wh / 2);
    }
    for (let j = 1; j < 6; j++) {
      g.moveTo(wx - ww / 2, wy - wh / 2 + (j * wh) / 6);
      g.lineTo(wx + ww / 2, wy - wh / 2 + (j * wh) / 6 + (hash(id * 3 + j) - 0.5) * 24);
    }
    g.stroke();
    g.restore();
    // Glow building before the break.
    g.globalAlpha = show * 0.25 * clamp01((a - 0.35) / 0.25);
    disc(g, wx, wy, ww * 0.9, '#ffd576');
  }
  g.globalAlpha = show;
  arch(0);
  g.lineWidth = 9;
  g.strokeStyle = '#1c1024';
  g.stroke();
  g.lineWidth = 3;
  g.strokeStyle = gold;
  g.stroke();
  g.restore();
  // Glass bursting outward at the break.
  if (broken && a < CUT + 0.6) {
    const b = a - CUT;
    for (let i = 0; i < 22; i++) {
      const ang = hash(id + i * 3) * tau,
        sp = (220 + 420 * hash(id + i)) * (m || 0.15);
      const X = wx + Math.cos(ang) * sp * b,
        Y = wy + Math.sin(ang) * sp * b + 500 * b * b * m;
      g.save();
      g.globalAlpha *= 1 - b / 0.6;
      g.translate(X, Y);
      g.rotate(b * 9 * (hash(i) - 0.5) * m);
      piece(g, i % 3 ? 'glass' : 'shard', 9 + 8 * hash(i * 7), i);
      g.restore();
    }
  }
}

function wolfShape(g: G, c: string, gait: number) {
  // A lunging wolf, authored ~120 long facing +x, jaws open.
  const leg = Math.sin(gait) * 12;
  poly(g, c, -64, -6, -40, -26, 0, -32, 30, -40, 52, -52, 62, -44, 84, -40, 92, -30, 70, -26, 88, -16, 64, -14, 40, -6, 0, 0, -36, 4, -70, 10, -90, -4);
  poly(g, c, 46, -50, 50, -72, 60, -48);
  poly(g, ink, 70, -26, 88, -22, 66, -19);
  disc(g, 60, -42, 3.4, ink);
  line(g, c, 9, 30, -10, 42 + leg, 12);
  line(g, c, 9, 14, -10, 0 - leg, 12);
  line(g, c, 9, -34, -2, -22 + leg, 14);
  line(g, c, 9, -52, 0, -70 - leg, 12);
}

function pack(g: G, a: number, l: Layout, track: FinisherTrack, m: number, wx: number, wy: number, h: number) {
  const W = l.W;
  const n = 13;
  const fx = W * 0.4,
    fy = track.floor(0.4);
  // The pack reads as one gold mass: a torrent along its path, head to tail.
  const head = m ? clamp01((a - CUT - 0.02) / 0.62) : 0.9,
    tail = m ? clamp01((a - CUT - 0.02 - n * 0.035) / 0.62) : 0.2;
  if (head > 0 && tail < 1) {
    const at = (u: number): [number, number] =>
      u < 0.3
        ? [mix(wx, fx, u / 0.3), mix(wy, fy - 40, ease(u / 0.3))]
        : [mix(fx, W * 1.15, (u - 0.3) / 0.7), track.floor(Math.min(0.99, mix(fx, W * 1.15, (u - 0.3) / 0.7) / W)) - 40];
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const [w, c, al] of [
      [h * 0.22, colors.Wolf, 0.6],
      [h * 0.1, '#fff1ce', 0.7],
    ] as const) {
      g.globalAlpha = al * (1 - clamp01((a - 1.25) / 0.2));
      g.beginPath();
      for (let i = 0; i <= 12; i++) {
        const [X, Y] = at(mix(tail, head, i / 12));
        i ? g.lineTo(X, Y) : g.moveTo(X, Y);
      }
      g.lineWidth = w;
      g.strokeStyle = c;
      g.stroke();
    }
    g.restore();
  }
  for (let j = n - 1; j >= 0; j--) {
    const start = CUT + 0.02 + j * 0.035;
    let u = clamp01((a - start) / 0.62);
    if (!m) u = 0.5 + 0.03 * j;
    if (u <= 0 || u >= 1) continue;
    // Pour down from the window, then sweep right along the floor through the crowd.
    let X: number, Y: number, dir: number;
    const lane = (j % 3) * 0.07 * h + hash(j) * 20;
    if (u < 0.3) {
      const q = u / 0.3;
      X = mix(wx, fx, q);
      Y = mix(wy, fy - lane, ease(q));
      dir = Math.atan2(fy - wy, fx - wx) * (1 - q);
    } else {
      const q = (u - 0.3) / 0.7;
      X = mix(fx, W * 1.15, q);
      Y = track.floor(Math.min(0.99, X / W)) - lane - Math.abs(Math.sin(a * 16 + j)) * 16 * m;
      dir = 0;
    }
    const k = (h / 400) * (1.1 - (j % 3) * 0.12);
    g.save();
    g.globalAlpha *= 0.95 * (1 - clamp01((u - 0.85) / 0.15));
    g.translate(X, Y);
    g.rotate(dir * 0.8);
    g.scale(k, k);
    wolfShape(g, j % 4 === 1 ? ivory : j % 4 === 3 ? '#e8a640' : colors.Wolf, a * 20 + j);
    g.restore();
    // Shards streaming with the pack.
    if (j % 2 === 0) {
      g.save();
      g.globalAlpha *= 0.8;
      g.translate(X - 60 * k, Y - 40 * k);
      g.rotate(a * 7 + j);
      piece(g, 'glass', 7, j);
      g.restore();
    }
  }
}

function moonJaw(g: G, a: number, l: Layout, track: FinisherTrack, m: number, h: number, front: boolean) {
  const W = l.W,
    top = topOf(l),
    x0 = W * 0.32,
    x1 = W * 1.0,
    mid = (x0 + x1) / 2;
  const fy = track.floor(0.66);
  // The moon rises behind the crowd, swells and opens into a mouth, then bites shut.
  const rx = (x1 - x0) / 2 + 40,
    ry = (fy - top) / 2 + 40,
    cy = (top + fy) / 2 + 10;
  const rise = ease(clamp01((a - 0.25) / 0.35));
  const swell = ease(clamp01((a - 0.55) / 0.12));
  const R = Math.min(rx, ry) * 0.62;
  const fade = 1 - clamp01((a - 1.2) / 0.25);
  if (a > 1.45) return;
  // Open (0.62–0.85), snap shut at 0.95.
  const open = a < 0.62 ? 0 : a < 0.85 ? ease((a - 0.62) / 0.23) : a < 0.95 ? 1 - ((a - 0.85) / 0.1) ** 2 : 0;
  const gap = m ? open : a > 0.6 ? 0.4 : 0;
  const mx = rx * 0.84,
    my = ry * 0.72 * gap;
  const mcy = cy + 8;
  if (!front) {
    const ox = mix(R, rx, swell),
      oy = mix(R, ry, swell);
    const oy0 = mix(fy + R, cy, m ? rise : 1);
    g.save();
    g.globalAlpha *= rise * fade;
    g.fillStyle = 'rgba(255,48,84,0.22)';
    g.beginPath();
    g.ellipse(mid, oy0, ox + 26, oy + 26, 0, 0, tau);
    g.fill();
    g.fillStyle = '#b3122f';
    g.beginPath();
    g.ellipse(mid, oy0, ox, oy, 0, 0, tau);
    g.fill();
    // Craters, then the mouth opening once it has swollen.
    disc(g, mid - ox * 0.45, oy0 - oy * 0.45, Math.min(ox, oy) * 0.16, '#d42a46');
    disc(g, mid + ox * 0.5, oy0 - oy * 0.3, Math.min(ox, oy) * 0.1, '#8f0b26');
    if (gap > 0.01) {
      g.fillStyle = '#2a0612';
      g.beginPath();
      g.ellipse(mid, mcy, mx, my, 0, 0, tau);
      g.fill();
    } else if (a > 0.6) line(g, '#5a0618', 6, mid - mx, mcy, mid + mx, mcy);
    g.restore();
    return;
  }
  if (a < 0.6) return;
  // Fangs ring the mouth's lips, upper pointing down, lower pointing up.
  g.save();
  g.globalAlpha *= fade;
  const teeth = 9;
  const len = Math.min(92, ry * 0.42);
  for (let i = 0; i < teeth; i++) {
    const u = (i + 0.5) / teeth;
    const ang = Math.PI + u * Math.PI;
    const X = mid + Math.cos(ang) * mx * 0.96;
    const up = mcy + Math.sin(ang) * Math.max(my, 6);
    const lo = mcy - Math.sin(ang) * Math.max(my, 6);
    const curve = Math.sin(Math.PI * u);
    const w = 16 + 10 * curve,
      L = len * (0.55 + 0.45 * curve);
    poly(g, ink, X - w - 3, up - 4, X + w + 3, up - 4, X, up + L + 6);
    poly(g, ivory, X - w, up - 2, X + w, up - 2, X, up + L);
    const X2 = X + (mx / teeth) * 0.9;
    poly(g, ink, X2 - w - 3, lo + 4, X2 + w + 3, lo + 4, X2, lo - L * 0.85 - 6);
    poly(g, ivory, X2 - w, lo + 2, X2 + w, lo + 2, X2, lo - L * 0.85);
  }
  // The bite: a red burst along the seam.
  if (a >= 0.95 && a < 1.3) {
    const b = (a - 0.95) / 0.35;
    for (let i = 0; i < 26; i++) {
      const X = mix(x0, x1, hash(i * 5));
      const sp = (160 + 300 * hash(i)) * b * (m || 0.2);
      const ang = -Math.PI * (0.15 + 0.7 * hash(i * 3));
      g.save();
      g.globalAlpha *= 1 - b;
      g.translate(X + Math.cos(ang) * sp, mcy + Math.sin(ang) * sp + 400 * b * b * m);
      g.rotate(i + a * 6 * m);
      piece(g, 'confetti', 11, i);
      g.restore();
    }
  }
  g.restore();
}

function cloud(g: G, cx: number, cy: number, r: number, a: number, m: number) {
  const puffs: Array<[number, number, number]> = [
    [-1.3, 0.25, 0.7],
    [-0.6, -0.25, 0.95],
    [0.3, -0.45, 1.05],
    [1.15, -0.05, 0.85],
    [1.7, 0.35, 0.6],
    [0.2, 0.35, 0.9],
    [-0.9, 0.45, 0.6],
  ];
  const wob = (i: number) => (m ? Math.sin(a * 6 + i * 1.7) * 0.05 : 0);
  for (const [i, [px, py, pr]] of puffs.entries()) disc(g, cx + px * r, cy + py * r, pr * r * (1 + wob(i)) + 6, colors.Storm);
  for (const [i, [px, py, pr]] of puffs.entries()) disc(g, cx + px * r, cy + py * r, pr * r * (1 + wob(i)), '#34406e');
  // Lit undersides and a crackle inside the cloud.
  for (const [i, [px, py, pr]] of puffs.entries()) disc(g, cx + px * r - pr * r * 0.2, cy + py * r - pr * r * 0.25, pr * r * 0.55, i % 2 ? '#4a5a92' : '#425086');
  if (m ? Math.floor(a * 20) % 3 !== 2 : true) line(g, ivory, 3, cx - r * 0.8, cy + r * 0.1, cx - r * 0.3, cy - r * 0.2, cx + r * 0.1, cy + r * 0.15, cx + r * 0.6, cy - r * 0.1);
  // Two lit eyes in the thunderhead.
  disc(g, cx + 0.45 * r, cy - 0.05 * r, r * 0.11, colors.Storm);
  disc(g, cx + 0.85 * r, cy, r * 0.09, colors.Storm);
}

function bolt(g: G, seed: number, x0: number, y0: number, x1: number, y1: number, w: number) {
  const pts: number[] = [];
  const steps = 7;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    pts.push(mix(x0, x1, u) + (i && i < steps ? (hash(seed + i) - 0.5) * 60 : 0), mix(y0, y1, u));
  }
  g.lineJoin = 'round';
  line(g, colors.Storm, w * 2.6, ...pts);
  line(g, ivory, w, ...pts);
}

function thunderhead(g: G, a: number, l: Layout, track: FinisherTrack, m: number, h: number, front: boolean) {
  const W = l.W;
  const born = clamp01((a - 0.4) / 0.15);
  if (born <= 0 || a > 1.5) return;
  const walk = m ? clamp01((a - 0.45) / 0.95) : 0.45;
  const cx = W * (0.3 + 0.75 * walk),
    fy = track.floor(Math.min(0.99, cx / W));
  const r = Math.min(h * 0.17, 120) * (0.4 + 0.6 * born);
  const cy = Math.max(110 + r, fy - h * 0.62);
  const fade = 1 - clamp01((a - 1.35) / 0.15);
  g.save();
  g.globalAlpha *= fade;
  if (!front) cloud(g, cx, cy, r, a, m);
  else {
    // Lightning legs: a new stride every 0.1 s, alternating feet.
    const step = Math.floor(a * 10);
    for (let k = 0; k < 2; k++) {
      const st = step - k;
      const age = a * 10 - st;
      if (age > 1.6 || a < 0.5) continue;
      const foot = cx + (st % 2 ? 0.35 : -0.25) * r * 2;
      const fu = Math.max(0.02, Math.min(0.99, foot / W));
      g.globalAlpha = fade * (1 - age / 1.6) * (m && Math.floor(a * 30) % 3 === 0 ? 0.6 : 1);
      bolt(g, st * 13, cx + (st % 2 ? 0.4 : -0.3) * r, cy + r * 0.5, foot, track.floor(fu), 6);
      g.beginPath();
      g.ellipse(foot, track.floor(fu), 20 + 50 * age * (m || 0.3), 6 + 10 * age, 0, 0, tau);
      g.lineWidth = 3;
      g.strokeStyle = colors.Storm;
      g.stroke();
    }
  }
  g.restore();
}

function requiem(g: G, a: number, l: Layout, track: FinisherTrack, m: number, h: number, look: Look, front: boolean) {
  const W = l.W;
  for (let i = 0; i < 4; i++) {
    const t0 = bellCut(i) - 0.16;
    const q = a - t0;
    if (q < 0 || q > 0.7) continue;
    const x = W * bellX(i),
      fy = track.floor(Math.min(0.99, bellX(i)));
    const fade = clamp01(q / 0.06) * (1 - clamp01((q - 0.3) / 0.4));
    if (!front) {
      // A ghost executioner cuts down on the beat.
      const cut = clamp01((q - 0.08) / 0.1);
      const ang = mix(3.98, 7.03, m ? cut * cut : 1);
      g.save();
      g.globalAlpha *= 0.62 * fade;
      giant(g, x - 0.12 * h, fy, h * 0.62, ang, { ...look, body: '#3b2a5e', rim: colors.Bell, eye: ivory }, i, cut < 1 ? cut : 0);
      g.restore();
    } else if (q >= 0.16) {
      // The toll: a bell overhead and rings rolling out along the floor.
      const r = q - 0.16;
      g.save();
      g.globalAlpha *= 1 - clamp01(r / 0.5);
      for (let j = 0; j < 2; j++) {
        const z = clamp01(r * 2 - j * 0.25);
        if (z <= 0) continue;
        g.beginPath();
        g.ellipse(x, fy - 4, 30 + z * 170 * (m || 0.4), 8 + z * 30, 0, 0, tau);
        g.lineWidth = 7 * (1 - z) + 1;
        g.strokeStyle = j ? ivory : colors.Bell;
        g.stroke();
      }
      g.translate(x, fy - h * 0.55);
      g.rotate(m * Math.sin(r * 14) * 0.35);
      poly(g, colors.Bell, -8, 0, 8, 0, 14, 14, 26, 60, 34, 70, -34, 70, -26, 60, -14, 14);
      poly(g, ivory, -10, 10, -4, 10, -14, 60, -22, 62);
      disc(g, 0, 74, 7, ink);
      g.restore();
    }
  }
}

/** A crescent swipe from (x0, y0) to (x1, y1), widest in the middle, bowed upward. */
function swipe(g: G, x0: number, y0: number, x1: number, y1: number, w: number, c: string) {
  const dx = x1 - x0,
    dy = y1 - y0,
    len = Math.hypot(dx, dy) || 1;
  const nx = dy / len,
    ny = -dx / len;
  g.beginPath();
  g.moveTo(x0, y0);
  const n = 10;
  for (let i = 1; i <= n; i++) {
    const u = i / n,
      bow = Math.sin(Math.PI * u);
    g.lineTo(x0 + dx * u + nx * (bow * len * 0.08 + bow * w), y0 + dy * u + ny * (bow * len * 0.08 + bow * w));
  }
  for (let i = n - 1; i >= 1; i--) {
    const u = i / n,
      bow = Math.sin(Math.PI * u);
    g.lineTo(x0 + dx * u + nx * bow * len * 0.08, y0 + dy * u + ny * bow * len * 0.08);
  }
  g.closePath();
  g.fillStyle = c;
  g.fill();
}

/* ---------------- beats 1 and 3 ---------------- */
function unclasp(g: G, a: number, s: State, l: Layout, track: FinisherTrack, m: number, k: number) {
  if (a > 0.75) return;
  const hx = l.W * HERO - 6 * k,
    hy = track.floor(HERO) - 150 * k,
    R = 52 * k;
  // The clasp springs open: an ivory ring.
  if (a < 0.3) {
    g.save();
    g.globalAlpha *= 1 - a / 0.3;
    disc(g, hx, hy, R + 70 * easeOut(a / 0.3) * (m || 0.3), ivory, 6 * (1 - a / 0.3) + 1);
    g.restore();
  }
  for (let i = 0; i < 6; i++) {
    const b = a - i * 0.035;
    if (b < 0) continue;
    const ang = (i / 6) * tau + s.rev * tau * 0.25;
    const sp = 420 + 200 * hash(i);
    const X = hx + Math.cos(ang) * (R + sp * b * (m || 0.1)),
      Y = hy + Math.sin(ang) * (R + sp * b * (m || 0.1)) + 900 * b * b * m;
    g.save();
    g.globalAlpha *= 1 - clamp01((b - 0.35) / 0.25);
    g.translate(X, Y);
    g.rotate(ang + Math.PI / 2 + b * 14 * m);
    piece(g, 'tooth', 11 * k + 3, i);
    g.restore();
  }
}

function rain(g: G, a: number, f: Fx, l: Layout, track: FinisherTrack, m: number) {
  const b = a - (UNCLASP + MOVE - 0.1);
  if (b < 0) return;
  const W = l.W;
  const kinds: Piece[] = ['gear', 'tooth', 'confetti', 'confetti', 'shard', 'spring', 'confetti', 'gear'];
  const n = 40;
  for (let i = 0; i < n; i++) {
    const seed = f.id * 31 + i;
    const delay = hash(seed) * 0.35;
    const q = b - delay;
    if (q < 0) continue;
    const X = W * (0.04 + 0.94 * hash(seed + 1)) + (m ? Math.sin(q * 5 + i) * 14 : 0);
    const floor = track.floor(Math.min(0.99, X / W)) - 4;
    const fall = topOf(l) + (m ? (300 + 380 * hash(seed + 2)) * q + 400 * q * q : (floor - topOf(l)) * (0.3 + 0.7 * hash(seed + 2)));
    const Y = Math.min(floor, fall);
    const fade = 1 - clamp01((b - 0.55) / 0.35);
    if (fade <= 0) continue;
    g.save();
    g.globalAlpha *= fade;
    g.translate(X, Y);
    g.rotate(Y < floor ? q * 8 * (hash(seed + 3) - 0.5) * m + i : i);
    piece(g, kinds[i % kinds.length], 6 + 6 * hash(seed + 4), i);
    g.restore();
  }
}

function souls(g: G, a: number, s: State, l: Layout, track: FinisherTrack, m: number, k: number) {
  const t0 = UNCLASP + MOVE + 0.12;
  const b = a - t0;
  if (b < 0) return;
  const fade = 1 - clamp01((a - FINISHER_S + 0.2) / 0.2);
  const x = l.W * HERO + 120 * k,
    y = Math.max(170, track.floor(HERO) - 215 * k);
  const at = [
    [0, -34],
    [-40, 0],
    [40, 0],
    [0, 34],
  ];
  for (let i = 0; i < 4 && i < s.slots.length; i++) {
    const q = b - i * 0.15;
    if (q < 0) continue;
    const pop = q < 0.12 ? 1.45 - 0.45 * (q / 0.12) : 1;
    const sz = 15 * (m ? pop : 1);
    const soul = s.slots[i] as Soul;
    g.save();
    g.globalAlpha *= fade;
    disc(g, x + at[i][0], y + at[i][1], 21, ink);
    disc(g, x + at[i][0], y + at[i][1], 21, colors[soul], 3);
    rune(g, soul, x + at[i][0], y + at[i][1], sz);
    if (q < 0.2) {
      g.globalAlpha *= 1 - q / 0.2;
      disc(g, x + at[i][0], y + at[i][1], 22 + 30 * (q / 0.2), ivory, 3);
    }
    g.restore();
  }
}

/**
 * Draw the active sacrifice, if any. `back` goes after the world and before the actors (the dim
 * and the giant), `front` after the effects (pack, jaw teeth, bolts, teeth, gib rain, souls).
 */
export function drawFinisher(
  g: G,
  s: State,
  l: Layout,
  motion: number,
  track: FinisherTrack,
  layer: 'back' | 'front' = 'front',
): void {
  const f = activeFinisher(s);
  if (!f) return;
  const m = Math.max(0, Math.min(1, motion));
  const a = s.t - f.at;
  const soul = f.soul as Soul | undefined;
  const quad = quartet(f);
  const W = l.W;
  const top = topOf(l);
  const gy = track.floor(GIANT);
  const h = ((gy - top) / 1.08) * (quad ? 1.3 : 1);
  const k = Math.min(1.32, Math.max(0.6, (track.floor(HERO) - 95) / 212));
  const c = soul ? colors[soul] : ivory;
  const look: Look = quad
    ? { body: ivory, rim: c, eye: ink, edge: c }
    : { body: shadowInk, rim: c, eye: c, edge: ivory };
  if (layer === 'back') {
    // World dims to 40% (deeper for a Quartet, whose giant turns ivory on ink).
    const dimIn = clamp01(a / UNCLASP),
      dimOut = 1 - clamp01((a - UNCLASP - MOVE) / 0.45);
    g.save();
    g.globalAlpha = (quad ? 0.84 : 0.66) * dimIn * dimOut;
    g.fillStyle = ink;
    g.fillRect(0, 0, W, l.H);
    g.restore();
    if (soul === 'Wolf') {
      const ww = Math.min(W * 0.24, (gy - top) * 0.44);
      glassWindow(g, W * 0.6, top + ww * 0.95, ww, ww * 1.6, a, m, f.id);
    }
    if (soul === 'Blood') moonJaw(g, a, l, track, m, h, false);
    if (soul === 'Storm') thunderhead(g, a, l, track, m, h, false);
    // The giant rises from behind the skyline, cuts, then dissolves.
    const appear = ease(clamp01((a - 0.04) / 0.3)),
      leave = 1 - clamp01((a - 1.3) / 0.45);
    if (appear * leave > 0) {
      const lift = (1 - appear) * h * 0.35 * m;
      const ang = giantSword(m ? a : Math.max(a, CUT + 0.05), soul);
      const smear = m && a > 0.5 && a < CUT + 0.12 ? 0.7 * (1 - clamp01((a - CUT) / 0.12)) : 0;
      g.save();
      g.globalAlpha = (quad ? 0.97 : 0.9) * appear * leave;
      giant(g, W * GIANT, gy + lift + 6, h, ang, look, m * Math.sin(s.t * 2), smear);
      g.restore();
      // Ink motes peeling off as it dissolves.
      if (a > 1.2) {
        for (let i = 0; i < 18; i++) {
          const q = clamp01((a - 1.2) / 0.6);
          const X = W * GIANT + (hash(f.id + i) - 0.4) * h * 0.6,
            Y = gy - h * hash(i * 3) - 120 * q * m;
          g.globalAlpha = (1 - q) * 0.8;
          disc(g, X, Y, 4 + 6 * hash(i), i % 3 ? look.body : c);
        }
        g.globalAlpha = 1;
      }
    }
    if (soul === 'Bell') requiem(g, a, l, track, m, h, look, false);
    return;
  }
  // Front layer.
  if (soul === 'Wolf') {
    const ww = Math.min(W * 0.24, (gy - top) * 0.44);
    pack(g, a, l, track, m, W * 0.6, top + ww * 0.95, h);
  }
  if (soul === 'Blood') moonJaw(g, a, l, track, m, h, true);
  if (soul === 'Storm') thunderhead(g, a, l, track, m, h, true);
  if (soul === 'Bell') requiem(g, a, l, track, m, h, look, true);
  // The decisive cut: one streak across the stage.
  if (soul !== 'Bell' && soul !== 'Storm' && a >= CUT - 0.02 && a < CUT + 0.22) {
    const q = (a - CUT + 0.02) / 0.24;
    g.save();
    g.globalAlpha = 1 - q;
    g.lineCap = 'round';
    const x0 = W * 0.22,
      y0 = top + 30,
      x1 = W * 0.98,
      y1 = track.floor(0.9) - 20;
    const reach = m ? easeOut(Math.min(1, q * 3)) : 1;
    swipe(g, x0, y0, mix(x0, x1, reach), mix(y0, y1, reach), 46 * (1 - q * 0.7), c);
    swipe(g, x0, y0, mix(x0, x1, reach), mix(y0, y1, reach), 16 * (1 - q * 0.7), ivory);
    g.restore();
  }
  // Quartet: a brief palette inversion on the cut, motion only.
  if (quad && m > 0 && a >= CUT && a < CUT + 0.1) {
    g.save();
    g.globalCompositeOperation = 'difference';
    g.globalAlpha = m;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, l.H);
    g.restore();
  }
  unclasp(g, a, s, l, track, m, k);
  rain(g, a, f, l, track, m);
  souls(g, a, s, l, track, m, k);
}
