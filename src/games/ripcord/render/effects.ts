// Procedural Canvas 2D VFX for Ripcord: executions, death piles, sparks, soul spells,
// the kill chain and its sequenced release, and the boss death. The sacrifice itself
// lives in finishers.ts. Pure drawing: no caches, every particle count is capped.
import type { Soul } from '../sim/types';
import type { State } from '../sim/game';
import type { Layout } from './layout';
import { colors, disc, gold, ink, ivory, line, poly, red, rune } from './art';
import { foe as drawFoe } from './cast';
import { piece, strikeDelay, type Piece } from './finishers';

type G = CanvasRenderingContext2D;
type Fx = State['fx'][number];
export interface Track {
  floor(x: number): number;
  solid(x: number): number;
  jump(x: number): number;
  top: number;
}

const tau = Math.PI * 2;
const pink = '#ff7a9c',
  gore = '#c0133f',
  deep = '#7a0a2c',
  porcelain = '#eef3ff',
  glaze = '#9fb6ff',
  spark = '#ffe9a8',
  steel = '#8d8aa8';
const MAX_FX = 36;
/** Debris pieces drawn per frame, across every burst. */
export const MAX_GIBS = 170;
/** Victims shown on the chain and detonated by a release. */
export const CHAIN_SHOWN = 24;
/** Seconds between detonations in a chain release. */
export const RELEASE_STEP = 0.06;
const HERO = 0.19,
  BOSS = 0.81;
let budget = MAX_GIBS;

/** Stable pseudo-random in [0,1) from a seed (no state, renderer-only). */
const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (p: number) => 1 - (1 - p) * (1 - p);

function lifeOf(f: Fx) {
  switch (f.kind) {
    case 'slash':
      return f.power === 2 ? 0.3 : 0.24;
    case 'boss':
      return 2.55;
    case 'rip':
      return Math.min(2.5, 1.1 + RELEASE_STEP * Math.min(CHAIN_SHOWN, f.power) + 0.5);
    case 'spell':
      return f.power >= 5 ? 1.45 : 0.85;
    case 'kill':
      return f.foe === 'brute' ? 1.9 : 1.6;
    case 'break':
      return 0.8;
    case 'pick':
      return 0.7;
    case 'roll':
      return 0.45;
  }
  if (f.kind === 'knock') return 0.7;
  return 0.6;
}

/** Screen fraction of something spawned at f.x, after the ground has scrolled since. */
const scrolled = (s: State, f: Fx) => f.x - (s.travel - f.travel);

type Victim = { x: number; y: number; delay: number; trophy: number; id: number };
type Release = { f: Fx; victims: Victim[]; done: number; count: number };

/**
 * Kills that land with a rip or a sacrifice burst in order instead of all at once. Returns
 * each delayed kill's delay and, for an active rip, its left-to-right detonation list
 * (threaded trophies plus the foes it kills). The sim can send `order` later.
 */
function schedule(s: State, l: Layout, track: Track) {
  const delays = new Map<number, number>();
  const casts = new Set<number>();
  let release: Release | undefined;
  for (const r of s.fx) {
    const a = s.t - r.at;
    if (a < 0 || a > 2.6) continue;
    if (r.kind === 'shadow') {
      casts.add(r.at);
      const kills = s.fx.filter((k) => k.kind === 'kill' && k.at === r.at).sort((p, q) => p.x - q.x);
      kills.forEach((k, i) => delays.set(k.id, strikeDelay(r.soul as Soul | undefined, k.x, i)));
    } else if (r.kind === 'rip') {
      const n = Math.min(CHAIN_SHOWN, Math.max(1, r.power));
      const W = l.W,
        hx = W * HERO + 34,
        hy = track.floor(HERO) - 96;
      const span = Math.min(W * 0.66, 90 + n * 22);
      const y1 = track.floor(Math.min(0.98, (hx + span) / W)) - 40;
      const victims: Victim[] = [];
      for (let i = 0; i < n; i++) {
        const u = (i + 1) / (n + 1);
        victims.push({ x: hx + span * u, y: hy + (y1 - hy) * u + 9, delay: 0, trophy: i, id: -1 });
      }
      for (const k of s.fx)
        if (k.kind === 'kill' && k.at === r.at) {
          const x = scrolled(s, k);
          victims.push({ x: x * W, y: track.floor(Math.min(0.99, Math.max(0, x))) - 50, delay: 0, trophy: -1, id: k.id });
        }
      victims.sort((p, q) => p.x - q.x);
      const order = (k: { order?: number }, i: number) => (typeof k.order === 'number' ? k.order : i);
      victims.forEach((v, i) => {
        const kf = v.id >= 0 ? (s.fx.find((k) => k.id === v.id) as Fx & { order?: number }) : undefined;
        v.delay = 0.12 + RELEASE_STEP * Math.min(CHAIN_SHOWN, kf ? order(kf, i) : i);
        if (v.id >= 0) delays.set(v.id, v.delay);
      });
      const done = victims.filter((v) => a >= v.delay).length;
      release = { f: r, victims, done, count: victims.length };
    }
  }
  return { delays, casts, release };
}

export function effects(g: G, s: State, l: Layout, motion: number, track: Track): void {
  const { W } = l;
  const m = clamp01(motion);
  budget = MAX_GIBS;
  const plan = schedule(s, l, track);
  // Backmost first: decals and the chain, then bursts, then flashes.
  decals(g, s, l, track, plan.delays);
  chain(g, s, l, m, track);
  const list = s.fx.length > MAX_FX ? s.fx.slice(-MAX_FX) : s.fx;
  const k = Math.min(1.32, (track.top - 99) / 212);
  let flash = 0,
    flashC = ivory;
  for (const f of list) {
    const delay = plan.delays.get(f.id) ?? 0;
    const a = s.t - f.at,
      life = Math.min(2.58, lifeOf(f) + delay);
    if (a < 0 || a >= life) continue;
    // The sacrifice's own blasts are drawn by the finisher.
    if (f.kind === 'spell' && plan.casts.has(f.at)) continue;
    const p = a / life,
      sx = f.kind === 'kill' ? scrolled(s, f) : f.x,
      x = W * sx,
      y = track.floor(Math.max(0, Math.min(0.99, sx)));
    g.save();
    switch (f.kind) {
      case 'slash':
        slash(g, f, p, l, m, track);
        break;
      case 'kill':
        if (a < delay) doomed(g, s, f, sx, x, y, k, m, track, plan.casts.has(f.at));
        else kill(g, f, a - delay, x, y, m, k, l, track, Math.min(lifeOf(f), 2.58 - delay));
        break;
      case 'break':
        shatter(g, f, a, p, x, y - 55, m, 0.8);
        sparks(g, f.id, a, x, y - 55, m, 14, 1);
        break;
      case 'roll':
        roll(g, f, p, W * HERO, track.floor(HERO), m);
        break;
      case 'pick':
        pick(g, f, p, l, m);
        break;
      case 'spell':
        if (f.soul) {
          spell(g, f, a, p, l, m, track);
          if (f.power >= 5 && a < 0.18) {
            flash = Math.max(flash, 0.22 * (1 - a / 0.18));
            flashC = colors[f.soul];
          }
        }
        break;
      case 'rip':
        if (plan.release?.f === f) rip(g, f, a, p, l, m, track, plan.release);
        break;
      case 'boss':
        boss(g, f, a, p, l, m, track);
        break;
    }
    if (f.kind === 'knock') knock(g, a / life, W * HERO, track.floor(HERO), m, k);
    g.restore();
  }
  // One soft tint per frame, never at full strength, none when reduced. The heavy
  // white flash for weight-3 impacts comes from juice.ts.
  if (flash > 0 && m) {
    g.save();
    g.globalAlpha = flash * m;
    g.fillStyle = flashC;
    g.fillRect(0, 0, W, l.H);
    g.restore();
  }
}

/** A foe the rip or the sacrifice has already killed, trembling until its beat lands. */
function doomed(g: G, s: State, f: Fx, sx: number, x: number, y: number, k: number, m: number, track: Track, cast: boolean) {
  if (sx < -0.05 || sx > 1.08) return;
  const kind = f.foe ?? 'monk';
  const flight = kind === 'wraith' ? 52 + 18 * Math.sin(s.t * 4 + f.id) : 0;
  const shake = m * 2.5 * Math.sin(s.t * 71 + f.id);
  const e = { id: f.id, x: sx, hp: 1, armor: f.power >= 2, hit: -1, bleed: 0, kind };
  g.save();
  drawFoe(g, s, e as State['enemies'][number], x + shake, y - flight, k, track.jump(Math.max(0, Math.min(0.99, sx))), m);
  g.restore();
  if (cast) return;
  // Release victims wear a red chain loop.
  g.beginPath();
  g.ellipse(x + shake, y - flight - 52 * k, 26 * k, 9 * k, -0.2, 0, tau);
  g.lineWidth = 5;
  g.strokeStyle = ink;
  g.stroke();
  g.lineWidth = 2.5;
  g.strokeStyle = red;
  g.stroke();
}

function knock(g: G, p: number, x: number, y: number, m: number, k: number) {
  // Dust and dizzy stars where the hero got hit.
  g.globalAlpha = 1 - p;
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * tau + p * 5 * m;
    star(g, x + Math.cos(ang) * 34 * k, y - 175 * k + Math.sin(ang) * 10 * k, 7, 4, i % 2 ? gold : ivory, i);
  }
  disc(g, x - 30 * k, y - 8, 20 + 60 * p * (m || 0.3), '#6a5a7a', 4 * (1 - p) + 1);
}

/* ---------------- floor decals (blood pools from recent kills) ---------------- */
function decals(g: G, s: State, l: Layout, track: Track, delays: Map<number, number>) {
  let n = 0;
  for (let i = s.fx.length - 1; i >= 0 && n < 10; i--) {
    const f = s.fx[i] as Fx;
    if (f.kind !== 'kill' && f.kind !== 'boss') continue;
    if (f.foe === 'wraith' || f.foe === 'knight') continue;
    const a = s.t - f.at - (delays.get(f.id) ?? 0);
    if (a < 0.25 || a > 2.6) continue;
    n++;
    const grow = easeOut(clamp01((a - 0.25) / 0.5)),
      fade = clamp01((2.6 - a) / 0.8);
    const at = f.x - (s.travel - f.travel);
    if (at < -0.06) continue;
    const x = l.W * at + (hash(f.id) - 0.5) * 30,
      y = track.solid(at) - 2;
    const r = (f.kind === 'boss' ? 90 : f.foe === 'brute' ? 46 : 30) * grow;
    g.save();
    g.globalAlpha = 0.75 * fade;
    g.fillStyle = deep;
    g.beginPath();
    g.ellipse(x, y, r, r * 0.16, 0, 0, tau);
    g.fill();
    g.fillStyle = gore;
    g.beginPath();
    g.ellipse(x - r * 0.15, y - 1, r * 0.62, r * 0.09, 0, 0, tau);
    g.fill();
    for (let k = 0; k < 3; k++) disc(g, x + (hash(f.id + k) - 0.5) * r * 2.6, y, 2 + 3 * hash(f.id * 3 + k) * grow, gore);
    g.restore();
  }
}

/* ---------------- kill chain ---------------- */
function chain(g: G, s: State, l: Layout, m: number, track: Track) {
  if (!s.chain) return;
  const W = l.W,
    x0 = W * HERO + 34,
    y0 = track.floor(HERO) - 96;
  const span = Math.min(W * 0.66, 90 + s.chain * 22);
  const x1 = x0 + span,
    y1 = track.floor(Math.min(0.98, x1 / W)) - 40;
  const taut = s.pending;
  const pulse = taut ? 0.5 + 0.5 * Math.sin(s.t * 18) : 0;
  const sag = taut ? 6 : 34 + Math.min(26, s.chain * 1.5);
  const shake = taut ? 2.5 * m : 0;
  const links = Math.min(42, Math.floor(span / 15));
  const at = (u: number) => {
    const sway = m * Math.sin(s.t * 2.1 + u * 5) * (taut ? 1 : 5) * Math.sin(u * Math.PI);
    return [
      x0 + (x1 - x0) * u + shake * Math.sin(s.t * 61 + u * 31),
      y0 + (y1 - y0) * u + sag * 4 * u * (1 - u) + sway + shake * Math.cos(s.t * 53 + u * 17),
    ];
  };
  // Glow under a taut chain: the cue to ease off and rip.
  if (taut) {
    g.save();
    g.globalAlpha = 0.25 + 0.3 * pulse;
    g.strokeStyle = red;
    g.lineWidth = 14;
    g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i <= 12; i++) {
      const [x, y] = at(i / 12);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
    g.restore();
  }
  // Links: alternating flat/edge ovals, dark outline, warm highlight.
  for (let i = 0; i <= links; i++) {
    const u = i / links,
      [x, y] = at(u),
      [xn, yn] = at(Math.min(1, u + 1 / links));
    const ang = Math.atan2(yn - y, xn - x);
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.lineWidth = 5;
    g.strokeStyle = ink;
    g.beginPath();
    g.ellipse(0, 0, 9, i % 2 ? 2.2 : 5.5, 0, 0, tau);
    g.stroke();
    g.lineWidth = 2.4;
    g.strokeStyle = taut && pulse > 0.5 ? red : i % 2 ? steel : gold;
    g.stroke();
    g.restore();
  }
  // Threaded trophies: one per kill (capped), skulls, porcelain masks and helms.
  const shown = Math.min(CHAIN_SHOWN, s.chain);
  for (let i = 0; i < shown; i++) {
    const u = (i + 1) / (shown + 1),
      [x, y] = at(u);
    const bob = m * Math.sin(s.t * 3 + i * 1.7) * 0.25;
    g.save();
    g.translate(x, y + 9);
    g.rotate(bob + (taut ? 0 : 0.15 * Math.sin(i)));
    trophy(g, i, shown > 14 ? 0.68 : 0.8);
    g.restore();
  }
  // Hook barb at the far end.
  const [hx, hy] = at(1);
  poly(g, steel, hx - 4, hy - 8, hx + 18, hy, hx - 4, hy + 8, hx + 4, hy);
  if (s.chain > CHAIN_SHOWN) {
    g.save();
    g.globalAlpha = 0.85;
    rune(g, 'Blood', hx + 24, hy - 18, 18);
    g.restore();
  }
}

/** A threaded trophy at the origin: a skull, a porcelain mask or a little gold helm. */
function trophy(g: G, i: number, k: number) {
  if (i % 3 === 1) {
    g.save();
    g.scale(k, k);
    poly(g, ink, -11, -12, 11, -12, 12, 4, 0, 14, -12, 4);
    poly(g, porcelain, -9, -10, 9, -10, 10, 3, 0, 12, -10, 3);
    disc(g, -4, -3, 2.6, ink);
    disc(g, 4, -3, 2.6, ink);
    line(g, red, 2, -4, 0, -5, 7);
    g.restore();
  } else if (i % 3 === 2) {
    g.save();
    g.scale(k * 0.9, k * 0.9);
    piece(g, 'helm', 11, i);
    g.restore();
  } else skull(g, 0, 4, k);
}

function skull(g: G, x: number, y: number, k: number) {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  disc(g, 0, -6, 11, ivory);
  poly(g, ivory, -7, 0, 7, 0, 5, 9, -5, 9);
  disc(g, -4, -5, 3.2, ink);
  disc(g, 4, -5, 3.2, ink);
  poly(g, ink, 0, -1, -2, 3, 2, 3);
  line(g, ink, 1.4, -3, 8, -3, 5, 0, 8, 0, 5, 3, 8, 3, 5);
  g.restore();
}

/* ---------------- sword slash ---------------- */
function slash(g: G, f: Fx, p: number, l: Layout, m: number, track: Track) {
  const heavy = f.power === 2;
  const cx = l.W * HERO + 18,
    cy = track.floor(HERO) - 88;
  const r = (heavy ? 132 : 112) + 28 * easeOut(p) * m;
  const sweep = easeOut(clamp01(p * 2.2));
  const flip = f.id % 2 ? 1 : -1;
  const a0 = flip > 0 ? -1.25 : 0.95,
    a1 = a0 + flip * (heavy ? 2.4 : 2) * (m ? sweep : 1);
  const tail = a0 + flip * (heavy ? 2.4 : 2) * clamp01((p - 0.35) * 1.6);
  const thick = (heavy ? 30 : 18) * (1 - p * 0.7);
  g.globalAlpha = 1 - p * p;
  // Crescent: outer arc forward, inner arc back with thickness tapered to the tail.
  const crescent = (rr: number, th: number, c: string) => {
    g.fillStyle = c;
    g.beginPath();
    g.arc(cx, cy, rr, tail, a1, flip < 0);
    g.arc(cx, cy, rr - th, a1, tail, flip > 0);
    g.closePath();
    g.fill();
  };
  crescent(r + 4, thick + 8, heavy ? gore : deep);
  crescent(r, thick, heavy ? red : pink);
  crescent(r - 2, thick * 0.45, ivory);
  // Speed lines trailing off the leading edge.
  const lines = heavy ? 5 : 3;
  for (let i = 0; i < lines; i++) {
    const a = a1 - flip * (0.15 + i * 0.22);
    const rr = r - thick * (0.2 + 0.6 * hash(f.id + i));
    const len = 26 + 30 * hash(f.id * 7 + i);
    line(
      g,
      ivory,
      2,
      cx + Math.cos(a) * rr,
      cy + Math.sin(a) * rr,
      cx + Math.cos(a) * (rr + len),
      cy + Math.sin(a) * (rr + len),
    );
  }
  // Heavy: a cartoon impact star at the tip.
  if (heavy && p < 0.5) {
    const tx = cx + Math.cos(a1) * r,
      ty = cy + Math.sin(a1) * r;
    star(g, tx, ty, 26 * (1 - p), 10, ivory, f.id);
  }
}

function star(g: G, x: number, y: number, r: number, spikes: number, c: string, seed: number) {
  g.fillStyle = c;
  g.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * tau + seed;
    const rr = i % 2 ? r * 0.38 : r * (0.75 + 0.5 * hash(seed + i));
    i ? g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

/* ---------------- executions and death piles ---------------- */
type Recipe = ReadonlyArray<readonly [Piece, number, number]>;
/** What each foe breaks into (02-enemies death piles): [piece, count, size]. */
const recipes: Record<string, Recipe> = {
  monk: [
    ['mask', 2, 12],
    ['shard', 5, 7],
    ['spring', 2, 8],
    ['confetti', 8, 7],
    ['chunk', 2, 6],
    ['bone', 1, 8],
  ],
  knight: [
    ['helm', 1, 14],
    ['plate', 5, 9],
    ['spring', 3, 8],
    ['gear', 2, 8],
    ['confetti', 4, 7],
  ],
  hound: [
    ['iron', 5, 10],
    ['spring', 3, 8],
    ['tooth', 4, 7],
    ['chunk', 2, 7],
    ['confetti', 4, 7],
  ],
  wraith: [
    ['smoke', 6, 16],
    ['cloth', 2, 12],
    ['coin', 3, 6],
    ['glass', 3, 7],
  ],
  brute: [
    ['gear', 4, 10],
    ['plate', 3, 10],
    ['chunk', 4, 8],
    ['bone', 2, 9],
    ['confetti', 6, 8],
    ['spring', 2, 9],
  ],
};

/**
 * Pieces fly, land and settle into a pile that scrolls with the ground. Reduced motion shows
 * the pile without the flight. Every piece spends one unit of the frame's gib budget.
 */
function burst(g: G, recipe: Recipe, id: number, a: number, x: number, y: number, floor: number, m: number, k: number, l: Layout, track: Track, fade: number) {
  let n = 0;
  for (const [kind, count, size] of recipe)
    for (let c = 0; c < count; c++, n++) {
      if (budget-- <= 0) return;
      const seed = id * 13 + n * 7;
      const sz = size * k * (0.75 + 0.5 * hash(seed + 3));
      g.save();
      g.globalAlpha = fade;
      if (kind === 'smoke') {
        const q = m ? a : 0.5;
        g.translate(x + (hash(seed) - 0.5) * 60 * k + 30 * q * (hash(seed + 1) - 0.5), y - 20 * k - 90 * q * (0.6 + hash(seed + 2)));
        g.globalAlpha = fade * (1 - clamp01(q / 1.2));
        piece(g, kind, sz * (1 + q), n);
        g.restore();
        continue;
      }
      const vx = (hash(seed) - 0.4) * 440 * k,
        vy = -(240 + 320 * hash(seed + 1)) * k;
      const drop = Math.max(10, floor - y);
      const land = (-vy + Math.sqrt(vy * vy + 2 * 980 * drop)) / 980;
      const t = m ? a : land + 1;
      let X: number, Y: number;
      if (t < land) {
        X = x + vx * t;
        Y = y + vy * t + 490 * t * t;
      } else {
        X = x + vx * land + vx * 0.12 * Math.min(0.25, t - land);
        Y = track.solid(Math.max(0, Math.min(0.99, X / l.W))) - sz * 0.45;
      }
      if (Y < 96) {
        g.restore();
        continue;
      }
      g.translate(X, Y);
      g.rotate(seed + (hash(seed + 2) - 0.5) * 22 * Math.min(t, land));
      piece(g, kind, sz, n);
      g.restore();
    }
}

function kill(g: G, f: Fx, a: number, x: number, y: number, m: number, k: number, l: Layout, track: Track, life: number) {
  const foe = f.foe ?? 'monk';
  const cy = y - 50 * k;
  const fade = clamp01((life - a) / 0.4);
  // Pop: white star + ring for the first beat.
  if (a < 0.12) {
    g.globalAlpha = 1;
    star(g, x, cy, (foe === 'brute' ? 62 : 46) * (0.6 + a / 0.3), 9, ivory, f.id);
    star(g, x, cy, (foe === 'brute' ? 34 : 24) * (0.6 + a / 0.3), 7, foe === 'wraith' ? colors.Bell : red, f.id + 1);
  }
  if (a < 0.35) {
    g.globalAlpha = 1 - a / 0.35;
    disc(g, x, cy, 20 + 110 * easeOut(a / 0.35) * (0.4 + 0.6 * m), foe === 'knight' ? porcelain : pink, 4);
  }
  g.globalAlpha = 1;
  if (foe === 'wraith') ecto(g, f, a, Math.min(1, a / 0.9), x, cy, m);
  burst(g, recipes[foe] ?? recipes.monk, f.id, a, x, cy, y, m, k * (foe === 'brute' ? 1.25 : 1), l, track, fade);
  if (foe === 'knight' || foe === 'brute') sparks(g, f.id, a, x, cy, m, foe === 'knight' ? 14 : 8, 1);
  if (foe !== 'wraith' && m && a < 0.5) spray(g, f.id, a, x, cy, k);
  if (foe === 'brute') {
    // The bell-ringer drops its bell and its halo rolls off like a hubcap.
    const [bx, by, spin] = toss(f.id * 3 + 5, a, x, cy, y - 20 * k, m, 0.6);
    g.save();
    g.globalAlpha = fade;
    g.translate(bx, Math.min(by, y - 22 * k));
    g.rotate(spin * 0.3);
    g.scale(0.55 * k, 0.55 * k);
    poly(g, ink, -12, -4, 12, -4, 18, 10, 32, 56, 40, 66, -40, 66, -32, 56, -18, 10);
    poly(g, gold, -8, 0, 8, 0, 14, 14, 26, 60, 34, 70 - 8, -34, 62, -26, 60, -14, 14);
    disc(g, 0, 70, 7, ink);
    g.restore();
    g.save();
    g.globalAlpha = fade;
    hubcap(g, x, cy - 60 * k, a, m, track, l.W, 16 * k, -1);
    g.restore();
  }
}

/** Red droplet streaks aligned with their velocity. */
function spray(g: G, id: number, a: number, x: number, y: number, k: number) {
  g.globalAlpha = 1 - a / 0.5;
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI * (0.1 + 0.8 * hash(id + i * 3.3)),
      sp = (180 + 260 * hash(id + i)) * k;
    const r = sp * a;
    const X = x + Math.cos(ang) * r,
      Y = y + Math.sin(ang) * r + 500 * a * a;
    line(g, red, 3, X, Y, X - Math.cos(ang) * 12, Y - Math.sin(ang) * 12 + 6);
  }
}

/**
 * A halo popped off a body: it arcs out, lands on its rim, rolls away and wobbles flat.
 * `dir` is -1 to roll left.
 */
function hubcap(g: G, x0: number, y0: number, b: number, m: number, track: Track, W: number, r: number, dir: number) {
  const ground = (X: number) => track.solid(Math.max(0, Math.min(0.99, X / W))) - r;
  const vx = 280 * dir,
    vy = -430;
  const fy = ground(x0 + vx * 0.6);
  const land = (-vy + Math.sqrt(vy * vy + 2 * 980 * Math.max(0, fy - y0))) / 980;
  const t = m ? b : land + 0.9;
  let X: number,
    Y: number,
    spin: number,
    flat = 0;
  if (t < land) {
    X = x0 + vx * t;
    Y = y0 + vy * t + 490 * t * t;
    spin = t * 12;
  } else {
    const q = t - land;
    const d = Math.max(0, 260 * q - 120 * q * q);
    X = x0 + vx * land + dir * d;
    Y = ground(X) - Math.abs(Math.sin(q * 13)) * 16 * Math.exp(-q * 6);
    spin = d / r;
    flat = clamp01((q - 0.55) / 0.4);
  }
  if (Y < 96) return;
  g.save();
  g.translate(X, Y + flat * r * 0.75);
  g.scale(1, 1 - flat * 0.72);
  g.rotate(dir * spin);
  disc(g, 0, 0, r + 2.5, ink);
  disc(g, 0, 0, r, gold);
  disc(g, 0, 0, r * 0.62, ink);
  disc(g, 0, 0, r * 0.5, '#ffe7a8');
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * tau;
    line(g, ink, 2.4, Math.cos(ang) * r * 0.2, Math.sin(ang) * r * 0.2, Math.cos(ang) * r * 0.62, Math.sin(ang) * r * 0.62);
    poly(g, ivory, Math.cos(ang - 0.18) * r, Math.sin(ang - 0.18) * r, Math.cos(ang) * (r + 8), Math.sin(ang) * (r + 8), Math.cos(ang + 0.18) * r, Math.sin(ang + 0.18) * r);
  }
  disc(g, 0, 0, r * 0.16, gold);
  g.restore();
}

/** Ballistic point with bounce on the floor line; returns [x, y, spin]. */
function toss(seed: number, a: number, x: number, y: number, floor: number, m: number, k: number) {
  const vx = (hash(seed) - 0.35) * 420 * k,
    vy = -(220 + 300 * hash(seed + 1)) * k;
  const grav = 980;
  if (!m) return [x + vx * 0.08, y + vy * 0.05, 0] as const;
  let X = x + vx * a,
    Y = y + vy * a + 0.5 * grav * a * a;
  if (Y > floor - 3) {
    // Squash onto the floor and skid a little.
    Y = floor - 3;
    X = x + vx * Math.min(a, 0.55);
  }
  return [X, Y, a * (hash(seed + 2) - 0.5) * 22] as const;
}

function gibs(g: G, id: number, a: number, x: number, y: number, floor: number, m: number, n: number, k: number) {
  const fade = clamp01(1.2 - a);
  for (let i = 0; i < n; i++) {
    if (budget-- <= 0) break;
    const seed = id * 13 + i * 7;
    const [X, Y, spin] = toss(seed, a, x, y, floor, m, k);
    if (Y < 96) continue;
    const sz = (4 + 7 * hash(seed + 3)) * k;
    g.save();
    g.globalAlpha = fade;
    g.translate(X, Y);
    g.rotate(spin);
    const c = i % 4 === 0 ? ivory : i % 3 ? pink : gore;
    if (i % 5 === 1) {
      // Meaty chunk: blob with a highlight.
      disc(g, 0, 0, sz, gore);
      disc(g, -sz * 0.3, -sz * 0.3, sz * 0.45, pink);
    } else if (c === ivory) {
      // Little bone.
      line(g, ivory, sz * 0.5, -sz, 0, sz, 0);
      disc(g, -sz, -sz * 0.3, sz * 0.35, ivory);
      disc(g, sz, -sz * 0.3, sz * 0.35, ivory);
    } else poly(g, c, -sz, -sz * 0.6, sz * 0.9, -sz, sz, sz * 0.7, -sz * 0.6, sz);
    g.restore();
  }
  // Droplet spray: short streaks aligned with velocity.
  if (m && a < 0.6) {
    g.globalAlpha = 1 - a / 0.6;
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI * (0.1 + 0.8 * hash(id + i * 3.3)),
        sp = (180 + 260 * hash(id + i)) * k;
      const r = sp * a;
      const X = x + Math.cos(ang) * r,
        Y = y + Math.sin(ang) * r + 500 * a * a;
      line(g, red, 3, X, Y, X - Math.cos(ang) * 12, Y - Math.sin(ang) * 12 + 6);
    }
  }
}

function ecto(g: G, f: Fx, a: number, p: number, x: number, y: number, m: number) {
  const c = colors.Bell;
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * tau + f.id,
      r = 18 + 80 * easeOut(p) * m;
    const X = x + Math.cos(ang) * r,
      Y = y + Math.sin(ang) * r * 0.6 - 60 * p * m;
    g.globalAlpha = (1 - p) * 0.8;
    g.beginPath();
    g.moveTo(X, Y);
    g.quadraticCurveTo(X + 14 * Math.sin(a * 9 + i), Y - 20, X - 4, Y - 38 * (1 - p));
    g.lineWidth = 7 * (1 - p);
    g.strokeStyle = i % 2 ? c : ivory;
    g.lineCap = 'round';
    g.stroke();
  }
  // Fading hollow face.
  g.globalAlpha = 1 - p;
  disc(g, x, y - 30 * p * m, 16, c);
  disc(g, x - 5, y - 4 - 30 * p * m, 3, ink);
  disc(g, x + 5, y - 4 - 30 * p * m, 3, ink);
  disc(g, x, y + 6 - 30 * p * m, 4 * (1 + p), ink);
}

function shatter(g: G, f: Fx, a: number, p: number, x: number, y: number, m: number, k: number) {
  for (let i = 0; i < 11; i++) {
    const seed = f.id * 17 + i;
    const [X, Y, spin] = toss(seed, a, x, y, y + 70, m, k);
    if (Y < 96) continue;
    const sz = (6 + 10 * hash(seed + 4)) * k;
    g.save();
    g.globalAlpha = clamp01(1.15 - p);
    g.translate(X, Y);
    g.rotate(spin);
    poly(g, ink, -sz - 1.5, -sz * 0.5 - 1.5, sz * 0.7 + 1.5, -sz - 1.5, sz + 1.5, sz * 0.4, -sz * 0.2, sz + 1.5);
    poly(g, i % 3 ? porcelain : glaze, -sz, -sz * 0.5, sz * 0.7, -sz, sz, sz * 0.4, -sz * 0.2, sz);
    line(g, glaze, 1.4, -sz * 0.4, -sz * 0.2, sz * 0.2, sz * 0.3);
    if (i % 4 === 0) line(g, gold, 2, -sz * 0.8, -sz * 0.3, sz * 0.5, -sz * 0.8);
    g.restore();
  }
}

function sparks(g: G, id: number, a: number, x: number, y: number, m: number, n: number, k: number) {
  if (a > 0.5) return;
  const p = a / 0.5;
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const ang = hash(id * 9 + i) * tau,
      sp = (200 + 420 * hash(id + i * 2)) * k;
    const r = sp * a * (m ? 1 : 0.15);
    const X = x + Math.cos(ang) * r,
      Y = y + Math.sin(ang) * r + 300 * a * a * m;
    const len = 6 + 18 * (1 - p);
    g.globalAlpha = 1 - p;
    line(g, i % 3 ? spark : gold, 2.4 * (1 - p) + 0.6, X, Y, X - Math.cos(ang) * len, Y - Math.sin(ang) * len);
  }
  // A tiny cog flung out of the armour.
  const [cx, cy] = [x + 60 * a * m, y - 120 * a * m + 300 * a * a * m];
  g.globalAlpha = 1 - p;
  g.save();
  g.translate(cx, cy);
  g.rotate(a * 14);
  for (let t = 0; t < 6; t++) {
    g.rotate(tau / 6);
    g.fillStyle = steel;
    g.fillRect(-2, -9, 4, 4);
  }
  disc(g, 0, 0, 6, steel);
  disc(g, 0, 0, 2.5, ink);
  g.restore();
}

/* ---------------- small cues ---------------- */
function roll(g: G, f: Fx, p: number, x: number, y: number, m: number) {
  const cy = y - 180;
  g.globalAlpha = 1 - p;
  for (let i = 0; i < f.power + 2; i++) {
    const ang = (i / (f.power + 2)) * tau + p * 4 * m;
    const r = 22 + 26 * easeOut(p);
    star(g, x + Math.cos(ang) * r, cy + Math.sin(ang) * r * 0.5, 6, 4, i % 2 ? gold : ivory, i);
  }
}

function pick(g: G, f: Fx, p: number, l: Layout, m: number) {
  const x = l.W / 2,
    y = l.H / 2 - 20;
  g.globalAlpha = 1 - p;
  disc(g, x, y, 30 + 200 * easeOut(p), gold, 5 * (1 - p) + 1);
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * tau + f.id;
    const r = 40 + 220 * easeOut(p) * (m ? 1 : 0.4);
    star(g, x + Math.cos(ang) * r, y + Math.sin(ang) * r * 0.6, 8 * (1 - p) + 2, 4, i % 2 ? ivory : gold, i);
  }
}

/* ---------------- soul spells ---------------- */
function spell(g: G, f: Fx, a: number, p: number, l: Layout, m: number, track: Track) {
  const soul = f.soul as Soul,
    huge = f.power >= 5,
    c = colors[soul];
  const W = l.W;
  if (!m) {
    // Reduced motion: a still rune and a soft ring, no travel.
    g.globalAlpha = (1 - p) * 0.8;
    rune(g, soul, W * 0.55, track.floor(0.55) - 130, huge ? 60 : 40);
    disc(g, W * 0.55, track.floor(0.55) - 130, huge ? 80 : 54, c, 3);
    return;
  }
  if (huge) {
    // Sacrifice: tinted vignette + a giant rune sigil behind the action.
    g.save();
    g.globalAlpha = 0.28 * Math.sin(Math.PI * p);
    const gr = g.createRadialGradient(W * 0.55, l.H * 0.45, 40, W * 0.55, l.H * 0.45, W * 0.75);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, c);
    g.fillStyle = gr;
    g.fillRect(0, 0, W, l.H);
    g.globalAlpha = 0.35 * Math.sin(Math.PI * p);
    g.translate(W * 0.6, l.H * 0.4);
    g.rotate(p * 0.6);
    rune(g, soul, 0, 0, 120 + 40 * p);
    disc(g, 0, 0, 170 + 30 * p, c, 4);
    g.restore();
  }
  if (soul === 'Wolf') wolves(g, f, a, p, l, track, huge);
  else if (soul === 'Storm') storm(g, f, a, p, l, track, huge);
  else if (soul === 'Blood') blood(g, f, a, p, l, track, huge);
  else bell(g, f, a, p, l, track, huge);
}

function wolf(g: G, c: string, k: number, gait: number) {
  g.scale(k, k);
  const leg = Math.sin(gait) * 10;
  // Body
  poly(g, c, -70, -14, -30, -30, 18, -32, 40, -46, 58, -42, 74, -30, 62, -22, 46, -18, 30, -8, -30, -4, -58, 2, -90, -6);
  // Ears + jaw
  poly(g, c, 40, -46, 46, -64, 52, -44);
  poly(g, ink, 60, -30, 76, -28, 62, -24);
  disc(g, 52, -38, 3, ink);
  // Legs (gallop)
  line(g, c, 7, 26, -14, 34 + leg, 6);
  line(g, c, 7, 14, -14, 4 - leg, 6);
  line(g, c, 7, -36, -8, -24 + leg, 8);
  line(g, c, 7, -50, -6, -64 - leg, 6);
}

function wolves(g: G, f: Fx, a: number, p: number, l: Layout, track: Track, huge: boolean) {
  const c = colors.Wolf,
    W = l.W;
  const n = huge ? 7 : Math.min(4, f.power + 1);
  for (let i = 0; i < n; i++) {
    const u = 0.2 + 1.05 * easeOut(clamp01(p * 1.15 - i * 0.06)) - (i % 2) * 0.04;
    const fx = Math.min(0.98, u);
    const X = u * W,
      Y = track.floor(fx) - 8 - (i % 3) * 22 - Math.abs(Math.sin(a * 14 + i)) * 18;
    const k = (huge ? 1.35 : 0.95) * (1 - (i % 3) * 0.12);
    // Ghost trail.
    for (let t = 3; t >= 1; t--) {
      g.save();
      g.globalAlpha = (0.16 / t) * (1 - p);
      g.translate(X - t * 34, Y);
      wolf(g, c, k, a * 18 + i - t);
      g.restore();
    }
    g.save();
    g.globalAlpha = 0.9 * (1 - p * p);
    g.translate(X, Y);
    wolf(g, i % 2 ? ivory : c, k, a * 18 + i);
    g.restore();
  }
  // Dust and claw marks.
  g.globalAlpha = 1 - p;
  for (let i = 0; i < (huge ? 5 : 3); i++) {
    const X = W * (0.35 + 0.12 * i + 0.4 * p),
      Y = track.floor(Math.min(0.98, X / W)) - 70 - 20 * (i % 2);
    line(g, ivory, 4, X, Y, X + 30, Y + 34);
    line(g, ivory, 4, X + 12, Y - 4, X + 42, Y + 30);
  }
}

function bolt(g: G, seed: number, x: number, top: number, bot: number, w: number, c: string) {
  const steps = 7;
  const pts: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    pts.push(x + (i && i < steps ? (hash(seed + i) - 0.5) * 70 : 0), top + (bot - top) * u);
  }
  g.lineJoin = 'round';
  line(g, c, w * 2.4, ...pts);
  line(g, ivory, w, ...pts);
  // One fork.
  const fi = 2 + Math.floor(hash(seed) * 3) * 2;
  line(g, c, w * 0.7, pts[fi], pts[fi + 1], pts[fi] + 50 * (hash(seed + 9) - 0.5) * 2, pts[fi + 1] + 60);
}

function storm(g: G, f: Fx, a: number, p: number, l: Layout, track: Track, huge: boolean) {
  const c = colors.Storm,
    W = l.W;
  const n = huge ? 7 : Math.min(4, f.power + 1);
  const flicker = Math.floor(a * 30); // re-jag at 30 Hz
  for (let i = 0; i < n; i++) {
    const delay = i * 0.06;
    if (a < delay) continue;
    const u = 0.34 + 0.62 * hash(f.id * 3 + i);
    const X = u * W,
      bot = track.floor(u) - 4;
    g.globalAlpha = (1 - p) * (flicker % 3 === 0 ? 0.5 : 1);
    bolt(g, f.id * 31 + i * 11 + flicker, X, 100, bot, huge ? 5 : 3, c);
    // Ground strike ring.
    g.globalAlpha = 1 - p;
    g.beginPath();
    g.ellipse(X, bot, 18 + 60 * p, 6 + 12 * p, 0, 0, tau);
    g.lineWidth = 3;
    g.strokeStyle = c;
    g.stroke();
    star(g, X, bot - 6, 18 * (1 - p), 6, ivory, i);
  }
  if (huge) {
    // Arc web threading between strike points.
    g.globalAlpha = 0.6 * (1 - p);
    const pts: number[] = [];
    for (let i = 0; i < n; i++) {
      const u = 0.34 + 0.62 * hash(f.id * 3 + i);
      pts.push(u * W, track.floor(u) - 60 - 40 * hash(flicker + i));
    }
    line(g, c, 2, ...pts);
  }
}

function blood(g: G, f: Fx, a: number, p: number, l: Layout, track: Track, huge: boolean) {
  const W = l.W;
  const n = huge ? 11 : 4 + Math.min(4, f.power);
  const rise = Math.sin(Math.PI * clamp01(p * 1.3));
  for (let i = 0; i < n; i++) {
    const u = 0.3 + (0.66 * (i + 0.5)) / n;
    const delay = i * 0.03;
    const r = clamp01((a - delay) * 6) * rise;
    if (r <= 0) continue;
    const X = u * W,
      Y = track.floor(u);
    const h = (huge ? 230 : 110) * (0.7 + 0.5 * hash(f.id + i)) * r;
    const w = huge ? 20 : 13;
    const lean = (hash(f.id + i * 3) - 0.5) * 30;
    g.globalAlpha = 1;
    poly(g, deep, X - w - 3, Y, X + w + 3, Y, X + lean, Y - h - 6);
    poly(g, red, X - w, Y, X + w, Y, X + lean, Y - h);
    poly(g, pink, X - w * 0.2, Y, X + w * 0.35, Y, X + lean, Y - h);
    // Spray at the tips as they peak.
    if (r > 0.85) disc(g, X + lean, Y - h - 10, 4, red);
  }
  // Pool along the floor.
  g.globalAlpha = 0.8 * rise;
  g.fillStyle = gore;
  g.beginPath();
  const y0 = track.floor(0.62);
  g.ellipse(W * 0.62, y0, W * 0.34 * rise, 7, 0, 0, tau);
  g.fill();
}

function bell(g: G, f: Fx, a: number, p: number, l: Layout, track: Track, huge: boolean) {
  const c = colors.Bell,
    W = l.W;
  const bx = W * (huge ? 0.55 : 0.5),
    by = 150 + (huge ? 10 : 0);
  // Swinging ghost bell overhead.
  const swing = Math.sin(a * 9) * 0.4 * (1 - p);
  g.save();
  g.globalAlpha = 1 - p * p;
  g.translate(bx, by - 30);
  g.rotate(swing);
  const k = huge ? 1.5 : 1;
  g.scale(k, k);
  poly(g, c, -8, 0, 8, 0, 14, 14, 26, 60, 34, 70, -34, 70, -26, 60, -14, 14);
  poly(g, ivory, -10, 10, -4, 10, -14, 60, -22, 62);
  disc(g, 0, 74, 7, ink);
  g.restore();
  // Toll rings travelling down and outward.
  const n = huge ? 6 : Math.min(4, f.power + 1);
  for (let j = 0; j < n; j++) {
    const q = clamp01(p * 1.2 - j * 0.12);
    if (q <= 0 || q >= 1) continue;
    g.globalAlpha = (1 - q) * 0.9;
    g.beginPath();
    g.ellipse(bx, by + 50, 40 + q * W * 0.55, 18 + q * 140, 0, 0, tau);
    g.lineWidth = (huge ? 8 : 5) * (1 - q) + 1;
    g.strokeStyle = j % 2 ? ivory : c;
    g.stroke();
  }
  // Stunned notes over the foes' heads.
  g.globalAlpha = 1 - p;
  for (let i = 0; i < 4; i++) {
    const u = 0.45 + i * 0.13;
    const X = u * W + Math.sin(a * 6 + i) * 10,
      Y = track.floor(Math.min(0.98, u)) - 120 - 20 * Math.sin(a * 4 + i);
    disc(g, X, Y, 5, c);
    line(g, c, 2, X + 4, Y, X + 4, Y - 16);
  }
}

/* ---------------- the rip: a sequenced chain release ---------------- */
const debris: Piece[] = ['gear', 'tooth', 'confetti', 'confetti', 'gear', 'confetti', 'tooth', 'spring'];
function rip(g: G, f: Fx, a: number, p: number, l: Layout, m: number, track: Track, plan: Release) {
  const W = l.W;
  const hx = W * HERO + 34,
    hy = track.floor(HERO) - 96;
  const vs = plan.victims;
  const last = vs.length ? vs[vs.length - 1].delay : 0.12;
  // The chain snaps taut through every victim, holds while they burst, then whips home.
  const yank = m ? clamp01((a - last - 0.12) / 0.25) : clamp01((a - last - 0.12) / 0.01);
  if (yank < 1 && vs.length) {
    const pts: number[] = [hx, hy];
    for (const v of vs) pts.push(v.x, v.y - 9);
    const far = (1 - yank) * (pts.length / 2 - 1);
    const snap = m ? Math.sin(a * 40) * 6 * (1 - clamp01(a / 0.2)) : 0;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.globalAlpha = 0.25 + 0.25 * (1 - yank);
    trace(g, pts, far, red, 14, snap);
    g.globalAlpha = 1;
    trace(g, pts, far, ink, 7, snap);
    trace(g, pts, far, red, 3.5, snap);
  }
  // Victims burst left to right into gears, teeth and red confetti.
  for (let i = 0; i < vs.length; i++) {
    const v = vs[i];
    const b = a - v.delay;
    if (v.trophy >= 0) {
      if (b < 0) {
        g.save();
        g.translate(v.x + (m ? Math.sin(a * 60 + i) * 1.5 : 0), v.y);
        trophy(g, v.trophy, vs.length > 14 ? 0.68 : 0.8);
        g.restore();
        continue;
      }
      if (b < 0.1) star(g, v.x, v.y, 26 * (1 - b / 0.1) + 6, 8, i % 2 ? ivory : gold, f.id + i);
    } else if (b < 0) continue;
    // Foes killed by the rip burst via kill(); trophies get a confetti puff here.
    if (v.trophy < 0) continue;
    for (let j = 0; j < 7; j++) {
      if (budget-- <= 0) break;
      const seed = f.id * 41 + i * 9 + j;
      const [X, Y, spin] = toss(seed, b, v.x, v.y, track.floor(Math.max(0, Math.min(0.99, v.x / W))), m, 0.7);
      if (Y < 96) continue;
      g.save();
      g.globalAlpha = clamp01(1.3 - b);
      g.translate(X, Y);
      g.rotate(spin + j);
      piece(g, debris[(i + j) % debris.length], 6 + 4 * hash(seed), j);
      g.restore();
    }
  }
  // Heroic rip arc behind the hero's hand.
  g.globalAlpha = clamp01(1 - a / 0.5);
  const sweep = Math.min(1, a * 6);
  g.lineCap = 'round';
  g.beginPath();
  g.arc(hx - 10, hy + 10, 70 + 40 * sweep, -2.6, -2.6 + 2.8 * sweep);
  g.lineWidth = 16 * (1 - a / 0.5);
  g.strokeStyle = red;
  g.stroke();
  // The count-up: one tick per burst, capped at the chain cap.
  if (plan.done > 0) {
    const shown = Math.min(CHAIN_SHOWN, plan.done);
    const since = a - vs[Math.min(vs.length, plan.done) - 1].delay;
    const punch = m ? 1 + 0.35 * clamp01(1 - since / 0.08) : 1;
    const fade = 1 - clamp01((a - last - 0.55) / 0.35);
    const cx = Math.max(W * 0.3, Math.min(W * 0.7, (hx + (vs[vs.length - 1]?.x ?? hx)) / 2));
    const cy = Math.max(150, hy - 120);
    g.save();
    g.globalAlpha = fade;
    g.translate(cx, cy);
    g.scale(punch, punch);
    g.font = '900 72px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const text = 'RIP ×' + shown;
    g.lineJoin = 'round';
    g.lineWidth = 14;
    g.strokeStyle = ink;
    g.strokeText(text, 0, 4);
    g.strokeText(text, 0, 0);
    g.fillStyle = shown >= CHAIN_SHOWN ? gold : red;
    g.fillText(text, 0, 0);
    g.restore();
  }
  void p;
}

/** Stroke a polyline through `pts` up to fractional segment `upto`, with a travelling wobble. */
function trace(g: G, pts: number[], upto: number, c: string, w: number, wobble: number) {
  const n = pts.length / 2 - 1;
  if (upto <= 0 || n < 1) return;
  g.strokeStyle = c;
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 1; i <= n; i++) {
    const q = Math.min(1, upto - (i - 1));
    if (q <= 0) break;
    const x = pts[i * 2 - 2] + (pts[i * 2] - pts[i * 2 - 2]) * q,
      y = pts[i * 2 - 1] + (pts[i * 2 + 1] - pts[i * 2 - 1]) * q + wobble * Math.sin(i * 1.9);
    g.lineTo(x, y);
  }
  g.stroke();
}

/* ---------------- boss death ---------------- */
function boss(g: G, f: Fx, a: number, p: number, l: Layout, m: number, track: Track) {
  const W = l.W,
    x = W * BOSS,
    floor = track.floor(BOSS),
    cy = floor - 120;
  if (a < 1.2) {
    // Crack-light: holy beams pierce out of the bishop, growing in number.
    const beams = 3 + Math.floor(a * 10);
    const shake = m ? (hash(Math.floor(a * 40)) - 0.5) * 6 * (a / 1.2) : 0;
    for (let i = 0; i < Math.min(14, beams); i++) {
      const ang = hash(f.id + i * 5) * tau;
      const len = (120 + 260 * hash(i)) * clamp01(a * 2 - i * 0.05);
      g.save();
      g.globalAlpha = 0.75;
      g.translate(x + shake, cy);
      g.rotate(ang);
      poly(g, i % 2 ? gold : ivory, 0, -3, len, -10 - len * 0.05, len, 10 + len * 0.05, 0, 3);
      g.restore();
    }
    // Spidering cracks over the body.
    g.globalAlpha = 1;
    g.lineJoin = 'round';
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * tau + f.id;
      const r = 70 * clamp01(a * 1.5);
      line(
        g,
        ivory,
        3,
        x,
        cy,
        x + Math.cos(ang) * r * 0.5 + 8,
        cy + Math.sin(ang) * r * 0.5,
        x + Math.cos(ang + 0.3) * r,
        cy + Math.sin(ang + 0.3) * r,
      );
    }
    disc(g, x, cy, 14 + 30 * a, ivory);
    return;
  }
  const b = a - 1.2,
    q = clamp01(b / 1.35);
  // Detonation: twin rings, porcelain hail, gore, gold relics.
  g.globalAlpha = 1 - q;
  disc(g, x, cy, 40 + W * 0.6 * easeOut(q) * (m ? 1 : 0.3), gold, 10 * (1 - q) + 1);
  disc(g, x, cy, 20 + W * 0.4 * easeOut(q) * (m ? 1 : 0.3), ivory, 6 * (1 - q) + 1);
  if (b < 0.16) star(g, x, cy, 150 * (0.5 + b / 0.2), 14, ivory, f.id);
  g.globalAlpha = 1;
  shatter(g, f, b * 0.9, q, x, cy, m, 2.2);
  shatter(g, { ...f, id: f.id + 77 }, b * 0.9, q, x, cy - 30, m, 1.6);
  gibs(g, f.id * 5, b, x, cy, floor, m, 24, 1.8);
  sparks(g, f.id, b, x, cy, m, 24, 1.8);
  // The mitre spins skyward and drops.
  const mx = x + 140 * b * m,
    my = cy - 80 + (m ? -520 * b + 700 * b * b : -40);
  if (my < floor - 10 && my > 96) {
    g.save();
    g.globalAlpha = clamp01(1.4 - q);
    g.translate(mx, my);
    g.rotate(b * 9 * m);
    poly(g, ivory, -22, 18, 22, 18, 14, -18, 0, -34, -14, -18);
    poly(g, gold, -3, 18, 3, 18, 3, -28, -3, -28);
    line(g, gold, 3, -14, -2, 14, -2);
    g.restore();
  }
  // The halo pops off and rolls away like a hubcap.
  hubcap(g, x, cy - 150, b, m, track, W, 34, -1);
  // Gold relic coins tumbling out.
  for (let i = 0; i < 10; i++) {
    const [X, Y, spin] = toss(f.id * 19 + i, b, x, cy, floor, m, 1.3);
    if (Y < 96) continue;
    g.globalAlpha = clamp01(1.3 - q);
    g.fillStyle = gold;
    g.beginPath();
    g.ellipse(X, Y, 7 * Math.abs(Math.cos(spin)) + 1, 7, 0, 0, tau);
    g.fill();
  }
  // Soul released: a pale wisp climbing out of the wreck.
  g.globalAlpha = Math.sin(Math.PI * q) * 0.85;
  const wy = cy - 220 * q * (m ? 1 : 0.3);
  disc(g, x, wy, 22, colors.Bell);
  disc(g, x, wy, 12, ivory);
  line(g, colors.Bell, 6, x, wy + 18, x + 10 * Math.sin(b * 6), wy + 60, x, wy + 100);
}
