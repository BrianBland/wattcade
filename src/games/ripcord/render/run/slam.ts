// Boss blows, staged. The sim's `boss.attack` winds up from `at`, lands at `hit` and leaves the boss open to `end`. The
// director turns it into a `SlamView` (where the danger lies on the deck and what is coming), and this file paints it:
// a red floor that fills from the boss to the hero through the wind-up and reaches him as the blow lands, then the blow
// itself, as big as the boss that threw it: a row of spikes torn out of the deck, a wave of slag, a scythe of light, a
// whip, claws, shells. On the cue the hero answers it (a hop over what runs along the floor, a roll out from under what
// falls or reaches); off it the sim's `hurt` throws him back. Pure geometry + Canvas 2D in fine art px.
import { drawFx } from '../rig/fxAtlas';
import { hash } from './physics';

/** The sim's attack (sim/boss.ts `BossAttack`, structurally). */
export type Attack = { kind: AttackKind; n: number; at: number; hit: number; end: number };
export type AttackKind = 'stomp' | 'barrage' | 'sweep' | 'whip' | 'loose' | 'slag' | 'grab';
export type Dodge = 'hop' | 'roll';

/** The on-cue answer to each attack: hop what runs along the floor, roll out from under what falls or reaches. */
export const DODGE: Record<AttackKind, Dodge> = {
  stomp: 'hop',
  sweep: 'hop',
  slag: 'hop',
  whip: 'hop',
  loose: 'hop',
  barrage: 'roll',
  grab: 'roll',
};
/** Seconds before the blow the answer starts (a hop peaks as it lands; a roll is out from under it). */
export const DODGE_LEAD: Record<Dodge, number> = { hop: 0.26, roll: 0.26 };
/** The blow's camera kick (CSS px at motion 1) and how long it rings (s). */
const KICK: Record<AttackKind, number> = { stomp: 11, slag: 8, sweep: 7, whip: 5, loose: 0, barrage: 8, grab: 7 };
const SLAM_RING = 0.4;
/** What runs along the floor covers this much of it a second (u). */
const WAVE_V = 19;
/** Half the ground a shell or a claw covers (u), shells in a volley, and the seconds between them. */
const BLAST_R = 0.8,
  SHELLS = 3,
  SHELL_GAP = 0.07,
  FLIGHT = 0.5;

export type SlamView = {
  kind: AttackKind;
  /** 0..1 through the wind-up (1 once it has landed), and seconds since it landed (below 0: still to come). */
  k: number;
  s: number;
  /** The danger on the deck (`y`): from its front `x0` to `x1`, the wall behind the hero. */
  x0: number;
  x1: number;
  y: number;
  /** How high over the deck it throws from (u). */
  top: number;
  /** Where shells and claws land (fixed as the wind-up starts: that is where he stood). */
  marks: readonly number[];
  /** Tells one attack's debris from the next one's. */
  n: number;
};

/** This frame's view of an attack, or null between them. `front`: the boss's front edge at rest; `wall`: the way it
 *  can go; `mark`: where the hero stood as it began. */
export function slamView(a: Attack | null | undefined, t: number, r: { front: number; wall: number; floor: number; top: number; mark: number }): SlamView | null {
  if (!a || t < a.at || t > a.end) return null;
  const marks = a.kind === 'barrage' ? [r.mark - 1.1, r.mark + 0.1, r.mark + 1.2] : a.kind === 'grab' ? [r.mark] : [];
  return { kind: a.kind, k: Math.min(1, (t - a.at) / Math.max(0.05, a.hit - a.at)), s: t - a.hit, x0: r.front, x1: r.wall, y: r.floor, top: r.top, marks, n: a.n };
}

/** The deck that is not safe when it lands, as [from, to] spans in world x. */
export function dangerOf(v: Pick<SlamView, 'kind' | 'x0' | 'x1' | 'marks'>): [number, number][] {
  if (v.kind === 'grab') return [[v.marks[0] - BLAST_R, v.x0]];
  if (v.marks.length) return v.marks.map((m) => [m - BLAST_R, m + BLAST_R]);
  return [[v.x1, v.x0]];
}

/** The hounds of a `loose`: feet on the deck, first over his mark as the blow lands. */
export function houndsOf(v: SlamView, mark: number): { x: number; y: number; s: number }[] {
  if (v.kind !== 'loose') return [];
  const V = 9.5;
  return [0, 1]
    .map((i) => {
      const run = mark + V * (i * 0.2 - v.s),
        up = Math.max(0, v.x1 - run); // (at the wall they are up it and away)
      return { x: Math.max(v.x1, run), y: v.y + 0.28 * Math.abs(Math.sin((run + i) * 1.7)) + 2.2 * up, s: v.s - i * 0.2 };
    })
    .filter((h) => h.x < v.x0 + 1.2 && h.y < v.y + 11);
}

/** The blow's camera kick (CSS px), alternating and dying away over `SLAM_RING`. */
export function slamKick(v: SlamView | null | undefined, motion: number): number {
  if (!v || v.s < 0 || motion <= 0 || v.s > SLAM_RING) return 0;
  return KICK[v.kind] * motion * (1 - v.s / SLAM_RING) ** 2 * (Math.floor(v.s * 30) % 2 ? -1 : 1);
}

type G = CanvasRenderingContext2D;
type ToScreen = (x: number, y: number) => [number, number];
const RED = '#ff2f2a',
  HOT = '#ffe08a',
  AMBER = '#ff9a3a',
  ROCK = '#2c1d28',
  ROCK_LIT = '#5a3a40';

/** Danger's floor and its light: under the bodies. `u`: fine px per unit. */
export function drawWarning(g: G, v: SlamView, u: number, to: ToScreen) {
  if (v.s > 0.12) return;
  const fade = v.s > 0 ? 1 - v.s / 0.12 : 1;
  const h = 0.3 * u;
  g.save();
  for (const [a, b] of dangerOf(v)) {
    const [L, y] = to(a, v.y),
      [R] = to(b, v.y);
    const w = R - L;
    // the ground it will take, dark and edged, from the first frame
    g.globalAlpha = 0.6 * fade * Math.min(1, v.k * 6);
    g.fillStyle = '#3c0410';
    g.fillRect(Math.round(L), Math.round(y), Math.round(w), Math.round(h));
    g.globalAlpha = 0.9 * fade * Math.min(1, v.k * 6);
    g.fillStyle = RED;
    g.fillRect(Math.round(L), Math.round(y), Math.round(w), Math.max(2, Math.round(0.035 * u)));
    // it fills from the boss to him (a shell's from its middle out), and is full as the blow lands
    const mid = v.marks.length > 1;
    const fw = w * v.k,
      fx = mid ? L + (w - fw) / 2 : R - fw;
    g.globalAlpha = 0.85 * fade;
    g.fillRect(Math.round(fx), Math.round(y), Math.round(fw), Math.round(h));
    const lit = g.createLinearGradient(0, y - 1.1 * u, 0, y);
    lit.addColorStop(0, 'rgba(255,47,42,0)');
    lit.addColorStop(1, `rgba(255,47,42,${0.16 + 0.34 * v.k})`);
    g.globalAlpha = fade;
    g.fillStyle = lit;
    g.fillRect(Math.round(fx), Math.round(y - 1.1 * u), Math.round(fw), Math.round(1.1 * u));
    // its leading edge
    g.fillStyle = HOT;
    const e = Math.max(3, Math.round(0.05 * u));
    g.fillRect(Math.round(fx), Math.round(y - 0.2 * u), e, Math.round(h + 0.2 * u));
    if (mid) g.fillRect(Math.round(fx + fw) - e, Math.round(y - 0.2 * u), e, Math.round(h + 0.2 * u));
  }
  g.restore();
}

/** A cartoon blast: a ragged ball of fire that opens, cools and tears away, sparks and dust round it. */
function blast(g: G, x: number, y: number, age: number, r: number, u: number, seed: number, m: number) {
  const L = 0.5;
  if (age < 0 || age > L) return;
  const k = age / L;
  const R = r * (0.45 + 0.75 * (1 - (1 - k) ** 3));
  const ball = (cx: number, cy: number, q: number, c: string) => {
    g.fillStyle = c;
    g.beginPath();
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2,
        d = q * (i % 2 ? 0.72 : 1) * (0.85 + 0.3 * hash(seed + i, 3));
      g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * d, cy + Math.sin(a) * d);
    }
    g.fill();
  };
  drawFx(g, 'dust2', x, y + 0.1 * u, u, { scale: 0.9 + 1.3 * k, pivot: 'b', alpha: 1 - k });
  g.save();
  g.globalAlpha = Math.min(1, 2.2 * (1 - k));
  const cy = y - R * 0.55 - 0.35 * u * k;
  ball(x, cy, R, k < 0.35 ? '#e8421c' : '#6a2418');
  if (k < 0.7) ball(x + 0.06 * u, cy + 0.1 * R, R * (0.78 - 0.6 * k), AMBER);
  if (k < 0.4) ball(x, cy + 0.16 * R, R * (0.56 - 0.9 * k), '#ffedb8');
  g.restore();
  if (m > 0) {
    drawFx(g, 'sparks2', x, y - 0.4 * u, u, { scale: 0.8 + 1.4 * k, angle: seed, alpha: 1 - k });
    chips(g, x, y, age, 7, 5.5, u, seed);
  }
}
/** Stones thrown up from the deck. */
function chips(g: G, x: number, y: number, age: number, n: number, v: number, u: number, seed: number) {
  for (let i = 0; i < n; i++) {
    const vx = (hash(seed + i, 11) - 0.5) * 2 * v * 0.7,
      vy = v * (0.6 + 0.8 * hash(seed + i, 12));
    const Y = vy * age - 15 * age * age;
    if (Y < 0) continue;
    const q = (0.05 + 0.08 * hash(seed + i, 13)) * u;
    g.fillStyle = i % 3 ? ROCK : AMBER;
    g.fillRect(Math.round(x + vx * age * u - q / 2), Math.round(y - Y * u - q / 2), Math.round(q), Math.round(q * 0.8));
  }
}
/** Spikes torn out of the deck, leaning the way they run (`d`), up in two frames and down before he lands. */
function spike(g: G, x: number, y: number, age: number, u: number, seed: number, d: -1 | 1) {
  const L = 0.27;
  if (age < 0 || age > L) return;
  const up = age < 0.05 ? age / 0.05 : age < 0.13 ? 1 : 1 - (age - 0.13) / (L - 0.13);
  for (let i = 2; i >= 0; i--) {
    const h = (0.75 + 0.85 * hash(seed, i)) * up * u,
      w = (0.2 + 0.1 * hash(seed, i + 5)) * u,
      bx = x + (i - 1) * 0.24 * u,
      tip = bx + d * 0.38 * h;
    const tri = (c: string, l: number, r: number) => {
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(bx + l * w, y + 2);
      g.lineTo(tip, y - h);
      g.lineTo(bx + r * w, y + 2);
      g.fill();
    };
    tri('#0a0610', -1.25, 1.25);
    tri(ROCK, -1, 1);
    tri(ROCK_LIT, d > 0 ? 0.1 : -1, d > 0 ? 1 : -0.1);
    g.strokeStyle = AMBER;
    g.lineWidth = Math.max(2, 0.035 * u);
    g.beginPath();
    g.moveTo(bx + d * w, y);
    g.lineTo(tip, y - h);
    g.stroke();
  }
}
/** The deck still glows where it was split. */
function scar(g: G, L: number, R: number, y: number, age: number, u: number, seed: number) {
  const a = Math.max(0, 1 - age / 1.3);
  if (a <= 0 || R - L < 4) return;
  g.save();
  g.lineJoin = 'miter';
  for (const [c, w, k] of [
    ['#1a0610', 0.13, 1],
    [RED, 0.07, a],
    [HOT, 0.03, a * a],
  ] as const) {
    g.globalAlpha = Math.min(1, a * 2) * k;
    g.strokeStyle = c;
    g.lineWidth = Math.max(1, w * u);
    g.beginPath();
    for (let x = L, i = 0; ; x += 0.34 * u, i++) {
      const X = Math.min(x, R);
      g[i ? 'lineTo' : 'moveTo'](X, y + (0.13 + 0.12 * (hash(seed + i, 7) - 0.5) * 2 * (i % 2 ? 1 : -1)) * u);
      if (X >= R) break;
    }
    g.stroke();
  }
  g.restore();
}

/** The blow itself: over the boss and under the hero. */
export function drawBlow(g: G, v: SlamView, u: number, to: ToScreen, m: number) {
  const [x0, y] = to(v.x0, v.y),
    [x1] = to(v.x1, v.y);
  const seed = v.n * 17;
  g.save();
  if (v.kind === 'barrage') {
    v.marks.forEach((mk, i) => {
      if (i >= SHELLS) return;
      // (the nearest lands last: they walk toward the boss)
      const land = v.s - i * SHELL_GAP;
      const [mx] = to(mk, v.y);
      if (land < 0 && land > -FLIGHT) shell(g, to(v.x0 + 1.1 + 0.3 * i, v.y + v.top), [mx, y], 1 + land / FLIGHT, u);
      if (land >= 0) {
        scar(g, mx - 0.6 * u, mx + 0.6 * u, y, land, u, seed + i);
        blast(g, mx, y, land, 1.05 * u, u, seed + i * 5, m);
      }
    });
  } else if (v.kind === 'grab') {
    if (v.s > -0.05 && v.s < 0.3) claws(g, to(v.marks[0], v.y)[0], y, (v.s + 0.05) / 0.35, u);
    if (v.s >= 0) scar(g, to(v.marks[0] - 0.8, 0)[0], x0, y, v.s, u, seed);
    if (v.s >= 0 && v.s < 0.5) chips(g, to(v.marks[0], 0)[0], y, v.s, 8, 5, u, seed);
  } else if (v.kind === 'whip') {
    lash(g, v, u, to);
    if (v.s >= 0) scar(g, x1 + 0.3 * u, x0, y, v.s, u, seed);
    if (v.s >= 0 && v.s < 0.4) drawFx(g, 'sparks2', x1 + 0.5 * u, y - 0.2 * u, u, { scale: 0.9 + v.s * 2, angle: seed, alpha: 1 - v.s / 0.4 });
  } else if (v.kind !== 'loose' && v.s >= 0) {
    const head = Math.max(x1, x0 - v.s * WAVE_V * u);
    if (v.kind !== 'sweep') scar(g, head, x0, y, v.s, u, seed);
    const step = v.kind === 'slag' ? 0.95 : 0.62;
    for (let i = 0; ; i++) {
      const x = x0 - (i + 0.5) * step * u;
      if (x < x1 - 0.2 * u) break;
      const age = v.s - ((i + 0.5) * step) / WAVE_V;
      if (age < 0) break;
      if (v.kind === 'slag') blast(g, x, y, age * 1.15, (0.62 + 0.24 * hash(i, seed)) * u, u, seed + i * 5, m);
      else if (v.kind === 'stomp') {
        if (age < 0.5 && i % 2 === 0) drawFx(g, 'dust2', x, y, u, { scale: 0.9 + age * 2.2, pivot: 'b', alpha: 1 - age / 0.5, flip: i % 4 === 0 });
        spike(g, x, y, age, u, seed + i, -1);
        if (age < 0.6) chips(g, x, y, age, 3, 5, u, seed + i * 7);
      } else if (age < 0.4 && i % 2 === 0) drawFx(g, 'sparks2', x, y - 0.1 * u, u, { scale: 0.5 + age * 1.6, angle: i, alpha: 1 - age / 0.4 });
    }
    if (v.kind === 'sweep') scythe(g, x0 - v.s * WAVE_V * u, y, v.s, x1, u);
    // the giant's own weight coming down
    if (v.kind === 'stomp' && v.s < 0.6) for (const d of [-1, 1]) drawFx(g, 'dust2', x0 + (1.6 + d * (1.4 + 3 * v.s)) * u, y, u, { scale: 1.5 + v.s * 2, pivot: 'b', flip: d < 0, alpha: 1 - v.s / 0.6 });
  }
  g.restore();
}

/** A shell in the air: a hot ball on a long tail, from the boss's top down onto its mark. */
function shell(g: G, a: [number, number], b: [number, number], k: number, u: number) {
  const at = (q: number): [number, number] => [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q * q - Math.sin(Math.PI * q) * 1.1 * u];
  for (let j = 9; j >= 0; j--) {
    const q = k - j * 0.035;
    if (q < 0) continue;
    const [x, y] = at(q);
    const r = (0.2 - 0.016 * j) * u;
    g.globalAlpha = 1 - j * 0.095;
    g.fillStyle = j > 5 ? '#8a2a18' : j > 1 ? '#ff6a24' : j ? AMBER : '#fff2c8';
    g.beginPath();
    g.arc(x, y, Math.max(1, r), 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}
/** A scythe of light running along the deck. */
function scythe(g: G, x: number, y: number, s: number, end: number, u: number) {
  const out = x < end ? Math.max(0, 1 - (end - x) / (1.6 * u)) : 1;
  if (out <= 0 || s < 0) return;
  g.globalAlpha = out;
  for (const [c, k] of [
    ['#7a1420', 1.18],
    [RED, 1],
    ['#ffe9c8', 0.66],
  ] as const) {
    const h = 1.15 * k * u;
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(x + 0.75 * u, y - h);
    g.quadraticCurveTo(x - 0.75 * k * u, y - h * 0.62, x - 0.3 * u, y);
    g.quadraticCurveTo(x - 0.12 * u, y - h * 0.5, x + 0.75 * u, y - h);
    g.fill();
  }
  g.globalAlpha = 0.6 * out;
  g.fillStyle = RED;
  for (let i = 0; i < 5; i++) g.fillRect(x + (0.4 + 0.5 * i) * u, y - (0.12 + 0.2 * i) * u, (1.4 - 0.2 * i) * u, Math.max(2, 0.04 * u));
}
/** Three claws raked across where he stood. */
function claws(g: G, x: number, y: number, k: number, u: number) {
  const open = Math.min(1, k * 3),
    fade = 1 - Math.max(0, k - 0.45) / 0.55;
  g.globalAlpha = fade;
  for (let i = 0; i < 3; i++) {
    const oy = y - (0.35 + 0.62 * i) * u,
      a = x + 1.5 * u,
      b = a - 3.1 * u * open;
    for (const [c, w] of [
      ['#7a1420', 0.24],
      [RED, 0.15],
      ['#fff2dc', 0.07],
    ] as const) {
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(a, oy - 0.7 * u);
      g.quadraticCurveTo((a + b) / 2, oy - 0.5 * u - w * u, b, oy + 0.25 * u);
      g.quadraticCurveTo((a + b) / 2, oy - 0.5 * u + w * u, a, oy - 0.7 * u);
      g.fill();
    }
  }
}
/** The Kennelmaster's whip: coiled behind it, then laid along the deck to the wall. */
function lash(g: G, v: SlamView, u: number, to: ToScreen) {
  if (v.s > 0.26) return;
  const hand = to(v.x0 + 1 - 0.7 * Math.max(0, Math.min(1, (v.s + 0.08) / 0.12)), v.y + v.top * 0.86),
    coil = to(v.x0 + 3.6, v.y + v.top * (1.02 + 0.03 * Math.sin(v.s * 40))),
    lay = to(v.x1 + 0.5, v.y + 0.06);
  // (the tip comes over the top in the last 0.08 s)
  const q = Math.max(0, Math.min(1, (v.s + 0.08) / 0.1));
  const over = to((v.x0 + v.x1) / 2, v.y + v.top * 1.25);
  const tip: [number, number] = [(1 - q) ** 2 * coil[0] + 2 * q * (1 - q) * over[0] + q * q * lay[0], (1 - q) ** 2 * coil[1] + 2 * q * (1 - q) * over[1] + q * q * lay[1]];
  const mid: [number, number] = q < 1 ? [(hand[0] + tip[0]) / 2 + 0.6 * u * (1 - q), Math.min(hand[1], tip[1]) - (1 - q) * 0.9 * u] : [(hand[0] * 0.35 + tip[0] * 0.65), tip[1] - 0.1 * u];
  g.globalAlpha = v.s > 0.12 ? 1 - (v.s - 0.12) / 0.14 : Math.min(1, v.k * 3);
  g.lineCap = 'round';
  for (const [c, w] of [
    ['#1a0610', 0.17],
    ['#c81e4a', 0.1],
    ['#ffd9b0', q > 0 ? 0.045 : 0.02],
  ] as const) {
    g.strokeStyle = c;
    g.lineWidth = Math.max(1, w * u);
    g.beginPath();
    g.moveTo(...hand);
    g.quadraticCurveTo(...mid, ...tip);
    g.stroke();
  }
}
