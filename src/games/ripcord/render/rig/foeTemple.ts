// RIPCORD v4 Bestiary: the War Temple (boss id `archbishop`), a walking skull-faced cult tower on two legs (mj/14,
// five damage states cut by Astra, keyed by bestiary.py into temple-1..5). It strides on its leg clock, and it
// attacks: the STOMP (0.6 s telegraph: it rears, lifts its front leg high, trembles; then slams it down with a squash,
// a shudder, dust, a crack racing along the ground and a stepped shockwave rolling at the hero), the CANNON BARRAGE
// (0.6 s telegraph: three ports on its face glow; then five shells, each with a muzzle flash, a recoil jolt and smoke,
// arcing out to burst on the ground ahead), and once its knees crack it KNEELS on its cracked legs (sparking, venting)
// and fires from there; with its heart exposed the heart races and throws a PULSE. The plates crack as its armor goes,
// hits shake it and knock gibs off, and it dies split down its length with its heart bursting. Drawn at the origin
// (its feet), `u` art px per unit, the cutout facing +x. Pure timing helpers are exported for tests.
import type { BossPose } from './foeBoss';
import { drawFx } from './fxAtlas';
import { artBit, artHalf, artSprite, type Sprite } from './foeSprites';
import type { ArtMode } from './foeArt';

type G = CanvasRenderingContext2D;
export type TempleAttack = 'stomp' | 'barrage' | 'pulse';
/** Damage state 1..5: 1–3 standing (plates cracking with its armor), 4 kneeling once half its knees crack, 5 its heart
 *  bared from the organ loft on (`phase` second) or when its armor is all but gone. The sim's `heart` is 1 − armor, so
 *  it alone would skip the cracked and kneeling states. */
export function templeState(p: Pick<BossPose, 'armor' | 'slump' | 'heart'> & { phase?: BossPose['phase'] }): 1 | 2 | 3 | 4 | 5 {
  const heart = p.heart ?? 0;
  if ((p.phase === 'second' && heart >= 0.6) || heart >= 0.9) return 5;
  if (p.slump >= 0.5) return 4;
  return p.armor < 0.35 ? 3 : p.armor < 0.7 ? 2 : 1;
}

/** Telegraph and action seconds per attack (the 0.6 s wind-up is the punish-free read; the rest is the blow). */
export const TEMPLE_ATTACK: Record<TempleAttack, { wind: number; act: number }> = {
  stomp: { wind: 0.6, act: 0.55 },
  barrage: { wind: 0.6, act: 1.0 },
  pulse: { wind: 0.6, act: 0.5 },
};
/** The render-side loop per state until the sim sends attack events (idle seconds, then the attack). */
const LOOPS: Record<'stand' | 'kneel' | 'heart', ReadonlyArray<readonly [number, TempleAttack]>> = {
  stand: [
    [2.0, 'stomp'],
    [1.5, 'barrage'],
  ],
  kneel: [[1.8, 'barrage']],
  heart: [[1.2, 'pulse']],
};
/** Where the War Temple is in its attack loop at `t` (show clock): the attack and seconds since its telegraph began,
 *  or null while idle. */
export function templeCycle(state: number, t: number): { kind: TempleAttack; s: number } | null {
  const loop = LOOPS[state >= 5 ? 'heart' : state === 4 ? 'kneel' : 'stand'];
  const T = loop.reduce((n, [idle, k]) => n + idle + TEMPLE_ATTACK[k].wind + TEMPLE_ATTACK[k].act, 0);
  let c = ((t % T) + T) % T;
  for (const [idle, k] of loop) {
    if (c < idle) return null;
    c -= idle;
    const d = TEMPLE_ATTACK[k].wind + TEMPLE_ATTACK[k].act;
    if (c < d) return { kind: k, s: c };
    c -= d;
  }
  return null;
}

let motion = 1;
export const setTempleMotion = (m: number) => void (motion = m);

const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const step = (k: number, n: number) => Math.min(1, Math.floor(k * n + 1e-6) / n); // drawn in n steps
const smooth = (k: number) => k * k * (3 - 2 * k);

function hitMode(p: BossPose): ArtMode {
  if (motion <= 0 || p.hitS < 0) return 'plain';
  return (p.flashS ?? p.hitS) < 0.03 ? 'tint' : p.hitS < 0.2 ? 'edge' : 'plain';
}
function crack(g: G, x: number, y: number, len: number, seed: number) {
  g.fillStyle = '#14081a';
  let cx = Math.round(x),
    cy = Math.round(y);
  for (let i = 0; i < len; i++) {
    g.fillRect(cx, cy, 1, 1);
    cy += 1;
    cx += hash(seed + i) < 0.33 ? -1 : hash(seed + i) > 0.66 ? 1 : 0;
    if (i % 4 === 3) g.fillRect(cx + (hash(seed * 3 + i) < 0.5 ? -1 : 1), cy, 1, 1);
  }
}
function star(g: G, x: number, y: number, L: number, c: string, core = '#ffffff') {
  x = Math.round(x);
  y = Math.round(y);
  g.fillStyle = c;
  g.fillRect(x - L, y, L * 2 + 1, 1);
  g.fillRect(x, y - L, 1, L * 2 + 1);
  g.fillStyle = core;
  g.fillRect(x, y, 1, 1);
}
/** Gibs knocked off by a hit or the death (analytic ballistic in sprite px). */
function gibs(g: G, u: number, ox: number, oy: number, s: number, seed: number, names: readonly string[], n: number, spread = 2.6) {
  if (s < 0 || s > 1.2) return;
  for (let i = 0; i < n; i++) {
    const vx = (hash(seed + i) * 2 - 0.3) * spread * u,
      vy = -(1.5 + hash(seed + i * 7) * 2.5) * u,
      gr = 14 * u;
    const x = ox + vx * s,
      y = Math.min(-2, oy + vy * s + 0.5 * gr * s * s);
    const sp = artBit(names[i % names.length], u, s * (8 + i * 3));
    if (sp) g.drawImage(sp.c, Math.round(x - sp.ax), Math.round(y - sp.ay));
  }
}
const GIBS = ['plate0', 'plate2', 'gear1', 'cable1', 'servo0', 'plate5', 'spring1', 'gear4'];
/** Muzzle ports on its face (fractions of the sprite, facing +x), the heart per state. */
const PORTS: ReadonlyArray<readonly [number, number]> = [
  [0.9, 0.3],
  [0.94, 0.37],
  [0.9, 0.44],
];
/** Spire tips that vent steam per damage state (fractions of each state's sprite, facing +x). */
const VENTS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  1: [[0.28, 0.03], [0.48, 0.05], [0.4, 0.02]],
  2: [[0.32, 0.06], [0.5, 0.05], [0.42, 0.04]],
  3: [[0.45, 0.22], [0.7, 0.2], [0.3, 0.05]],
  4: [[0.55, 0.16], [0.35, 0.24], [0.25, 0.02]],
  5: [[0.22, 0.1], [0.36, 0.08], [0.52, 0.2]],
};
const HEART: Record<number, readonly [number, number]> = { 4: [0.5, 0.42], 5: [0.55, 0.57] };

/** Seconds into an attack on the art's own clock (`wind` s of telegraph): the sim's wind-up is stretched to it so the
 *  slam lands on the sim's `hit`, and the blow plays in real seconds after it. */
export function onClock(a: { s: number; wind: number }, wind: number): number {
  return a.s < a.wind ? (a.s / a.wind) * wind : wind + (a.s - a.wind);
}

/** Which attack plays: the sim's (`BossPose.attack`: stomp, barrage, sweep; the sweep is the heart's pulse once it
 *  kneels, else a stomp) on the art's clock, else the render-side loop. */
export function templeAttackOf(p: BossPose, state: number): { kind: TempleAttack; s: number } | null {
  if (p.attack) {
    const q = p.attack.kind;
    const k: TempleAttack = q === 'barrage' ? 'barrage' : q === 'sweep' && state >= 4 ? 'pulse' : q === 'pulse' ? 'pulse' : 'stomp';
    const A = TEMPLE_ATTACK[k];
    const s = onClock(p.attack, A.wind);
    return s >= 0 && s < A.wind + A.act ? { kind: k, s } : null;
  }
  return p.slump > 0.95 ? null : templeCycle(state, p.t);
}

export function drawTemple(g: G, p: BossPose, u: number): void {
  const d = p.dying;
  if (d > 2.6) return;
  const state = templeState(p);
  const mode = hitMode(p);
  const spr = artSprite(`temple-${state}`, u, mode) ?? artSprite('temple-1', u, mode);
  if (!spr) return;
  g.scale(p.facing, 1); // the cutout faces +x
  if (d >= 0) return death(g, spr, state, p, u, d);
  const W = spr.w,
    H = spr.h;
  const ox = -spr.ax,
    oy = -spr.ay;
  const big = Math.max(0.35, motion);
  const atk = templeAttackOf(p, state);
  const standing = state <= 3;
  // ---- the body's pose from the attack (sprite px; rise = up)
  let rise = 0,
    tilt = 0,
    sq = 0,
    shake = 0,
    lift = 0,
    reach = 0,
    jolt = 0,
    tremble = 0;
  if (atk) {
    const A = TEMPLE_ATTACK[atk.kind];
    const s = atk.s;
    if (s < A.wind) {
      const k = smooth(step(s / A.wind, 4)); // the telegraph in four drawn steps
      tremble = s > A.wind * 0.66 ? 1 : 0;
      if (atk.kind === 'stomp') {
        rise = H * 0.06 * k * big;
        tilt = 0.07 * k * big; // rears back (the top shifts away from the hero)
        lift = 0.34 * k;
        reach = 0.06 * k;
      } else if (atk.kind === 'barrage') {
        tilt = 0.035 * k * big;
        sq = -0.02 * k;
      } else {
        sq = -0.05 * k;
        rise = H * 0.02 * k;
      }
    } else {
      const a = s - A.wind;
      if (atk.kind === 'stomp') {
        // two frames of the leg coming down, then the squash rings out
        const drop = a < 0.066 ? 1 - a / 0.066 : 0;
        lift = 0.34 * drop;
        reach = 0.06;
        rise = H * 0.06 * drop * big;
        sq = a < 0.066 ? 0 : 0.13 * Math.max(0, 1 - (a - 0.066) / 0.25) * big;
        shake = a < 0.35 ? Math.round(Math.sin(a * 70) * 3 * (1 - a / 0.35)) : 0;
        reach *= Math.max(0, 1 - Math.max(0, a - 0.2) / 0.3);
      } else if (atk.kind === 'barrage') {
        const i = Math.floor(a / 0.18);
        const f = a - i * 0.18;
        jolt = i < 5 && f < 0.05 ? -2 : i < 5 && f < 0.1 ? -1 : 0;
        tilt = 0.02 * big;
      } else {
        sq = a < 0.1 ? 0.08 : 0.08 * Math.max(0, 1 - (a - 0.1) / 0.3);
        shake = a < 0.25 ? Math.round(Math.sin(a * 80) * 2 * (1 - a / 0.25)) : 0;
      }
    }
  }
  // ---- a blow staggers it
  const hitShake = p.hitS >= 0 && p.hitS < 0.2 ? Math.round(Math.sin(p.hitS * 90) * 2 * (1 - p.hitS / 0.2)) : 0;
  const buckle = p.hitS >= 0 && p.hitS < 0.4 ? (1 - p.hitS / 0.4) * 0.08 : 0;
  const sx0 = motion ? shake + hitShake + (tremble && Math.floor(p.t * 30) % 2 ? 1 : 0) + jolt : 0;
  g.translate(sx0, 0);
  // ---- legs (standing states): a stride on its leg clock, the front leg lifted for the stomp
  const legH = standing ? Math.round(H * 0.36) : 0;
  const split = H - legH;
  const phase = (p.gait ?? p.t * 0.6) * Math.PI * 2;
  const stride = atk ? 0 : Math.max(0.5, motion);
  const bob = standing ? Math.round(Math.abs(Math.sin(phase)) * 2 * stride) : 0;
  const squash = Math.round((sq + buckle) * legH * 0.6);
  const by = -rise - bob + squash; // the body's offset (y down)
  if (standing) {
    const ax = spr.ax;
    // back leg (columns behind the feet anchor), front leg (ahead of it); each lifts on its half of the stride
    const legs: Array<[number, number, number]> = [
      [0, ax, Math.max(0, -Math.sin(phase)) * legH * 0.12 * stride],
      [ax, W - ax, Math.max(lift * legH, Math.max(0, Math.sin(phase)) * legH * 0.12 * stride)],
    ];
    for (const [i, [x0, w, up]] of legs.entries()) {
      if (w <= 0) continue;
      const dxs = i === 1 ? Math.round(reach * W) : 0;
      const top = by; // the hip follows the body
      const hgt = legH - Math.round(up) - top; // feet at -up, hip at split + by
      g.save();
      // a lifted leg swings forward from the hip (a shear about the hip line)
      const shear = i === 1 ? lift * 0.5 : 0;
      g.transform(1, 0, shear, 1, -shear * (split + by + oy), 0);
      g.drawImage(spr.c, x0, split, w, legH, ox + x0 + dxs, -Math.round(up) - Math.max(1, hgt), w, Math.max(1, hgt));
      g.restore();
    }
  }
  // ---- the body (tips back with the telegraph: a shear about its base)
  g.save();
  const baseY = oy + split + by;
  if (tilt) g.transform(1, 0, tilt, 1, -tilt * baseY, 0);
  if (standing) g.drawImage(spr.c, 0, 0, W, split, ox, oy + by, W, split);
  else g.drawImage(spr.c, 0, 0, W, H, ox, oy + by * 0.4, W, H - Math.round(squash * 0.4));
  // plates crack as the armor goes
  const nCr = Math.round((1 - p.armor) * 8);
  for (let i = 0; i < nCr; i++) crack(g, ox + W * (0.2 + hash(i * 3.1) * 0.6), oy + by + H * (0.12 + hash(i * 5.7) * 0.36), Math.round(H * 0.08), i * 11);
  // vents: burst pipes steam from its spire tips (dithered puffs that rise, grow and thin out; never blocks in the air)
  const np = Math.min(3, Math.round(((p.pipes ?? 0) / Math.max(1, p.pipesMax ?? 4)) * 3) + (state >= 3 ? 1 : 0));
  const vents = VENTS[state];
  for (let i = 0; i < np && i < vents.length; i++) {
    const x = ox + W * vents[i][0],
      y = oy + by + H * vents[i][1];
    for (let s = 0; s < 3; s++) {
      const age = (p.t * 0.7 + s / 3 + i * 0.29) % 1;
      drawFx(g, 'dust1', x + Math.sin(age * 5 + i) * u * 0.08, y - age * u * 0.9, u, { scale: 0.18 + age * 0.35, alpha: 0.95 - age });
    }
  }
  // the barrage ports: glow through the telegraph, flash on each shot
  if (atk?.kind === 'barrage') ports(g, atk.s, ox, oy + by, W, H, u);
  // the heart (kneeling, exposed): a lub-dub, racing through a pulse telegraph
  const hp = HEART[state];
  if (hp) heart(g, ox + W * hp[0], oy + by * 0.4 + H * hp[1], u, p, atk, state);
  g.restore();
  // ---- kneeling: cracked legs spark under it
  if (!standing && motion)
    for (let j = 0; j < 3; j++) {
      if ((p.t * 5 + j * 0.37) % 1 > 0.3) continue;
      star(g, ox + W * (0.2 + j * 0.3), -2 - Math.round(H * 0.08 * hash(j * 3.3)), 2, '#ffd27a');
    }
  // knee cracks (standing, from the sim's cracked knees)
  if (standing) {
    const kn = Math.min(2, Math.round(((p.knees ?? 0) / Math.max(1, p.kneesMax ?? 3)) * 2));
    for (let j = 0; j < kn; j++) {
      const x = ox + (j ? spr.ax + (W - spr.ax) * 0.5 : spr.ax * 0.5),
        y = -Math.round(legH * 0.55);
      crack(g, x - 2, y - 3, 6, j * 7);
      if (motion && (p.t * 6 + j * 0.37) % 1 < 0.3) star(g, x + 3, y - 4, 2, '#ffe28a');
    }
  }
  // ---- hits knock gibs off and throw sparks
  gibs(g, u, ox + W * 0.6, oy + by + H * 0.4, p.hitS, 17, GIBS, 5);
  if (motion && p.hitS >= 0 && p.hitS < 0.14) drawFx(g, 'sparks2', ox + W * 0.6, oy + by + H * 0.42, u, { scale: 0.55, angle: Math.PI + ((p.t * 7) % 1), alpha: 1 - p.hitS / 0.14 });
  // ---- the attacks' world effects
  if (atk?.kind === 'stomp') stompFx(g, atk.s, ox, W, spr.ax, u);
  if (atk?.kind === 'barrage') shells(g, atk.s, ox, oy + by, W, H, u);
  if (atk?.kind === 'pulse' && hp) pulseFx(g, atk.s, ox + W * hp[0], oy + by * 0.4 + H * hp[1], u);
}

/** The cannon ports: dim → hot orange through the telegraph (stepped), a white flash on each shot. */
function ports(g: G, s: number, ox: number, oy: number, W: number, H: number, u: number) {
  const A = TEMPLE_ATTACK.barrage;
  for (const [i, [fx, fy]] of PORTS.entries()) {
    const x = Math.round(ox + W * fx),
      y = Math.round(oy + H * fy);
    // the barrel juts out of the face
    g.fillStyle = '#2a2224';
    g.fillRect(x, y - 1, Math.max(3, Math.round(u * 0.16)), 3);
    const L = x + Math.max(3, Math.round(u * 0.16));
    if (s < A.wind) {
      const k = step(s / A.wind, 3);
      g.fillStyle = k < 0.34 ? '#8a3a10' : k < 0.67 ? '#ff7a1a' : '#ffd08a';
      g.fillRect(L - 1, y - 1, 2, 3);
    } else {
      const a = s - A.wind;
      const shot = Math.floor(a / 0.18);
      const f = a - shot * 0.18;
      if (shot < 5 && shot % 3 === i && f < 0.06 && motion) star(g, L + 2, y, f < 0.033 ? 3 : 2, '#ffb040');
      else {
        g.fillStyle = '#ff7a1a';
        g.fillRect(L - 1, y, 2, 1);
      }
    }
  }
}

/** Five shells arc from the ports to burst on the ground ahead (sprite px, forward = +x). */
function shells(g: G, s: number, ox: number, oy: number, W: number, H: number, u: number) {
  const A = TEMPLE_ATTACK.barrage;
  const a = s - A.wind;
  if (a < 0) return;
  const FLIGHT = 0.42;
  for (let i = 0; i < 5; i++) {
    const t = a - i * 0.18;
    if (t < 0) continue;
    const [fx, fy] = PORTS[i % 3];
    const x0 = ox + W * fx + u * 0.2,
      y0 = oy + H * fy;
    const x1 = x0 + u * (2.0 + i * 0.55),
      y1 = -1;
    if (t < FLIGHT) {
      const k = t / FLIGHT;
      const x = x0 + (x1 - x0) * k,
        y = y0 + (y1 - y0) * k - Math.sin(k * Math.PI) * u * 0.7;
      // the shell and its stepped trail
      g.fillStyle = '#ffe8b0';
      g.fillRect(Math.round(x), Math.round(y), 2, 2);
      g.fillStyle = '#ff8a2a';
      for (let j = 1; j <= 3; j++) {
        const kk = Math.max(0, k - j * 0.04);
        g.fillRect(Math.round(x0 + (x1 - x0) * kk), Math.round(y0 + (y1 - y0) * kk - Math.sin(kk * Math.PI) * u * 0.7), 1, 1);
      }
      // muzzle smoke where it left
      if (t < 0.3) drawFx(g, 'dust1', x0, y0, u, { scale: 0.25 + t, alpha: 1 - t / 0.3 });
    } else if (t < FLIGHT + 0.32) {
      const k = (t - FLIGHT) / 0.32;
      if (motion) drawFx(g, 'sparks2', x1, y1 - 2, u, { scale: 0.45, angle: i * 1.3, alpha: 1 - k });
      drawFx(g, 'dust2', x1, y1, u, { scale: 0.5 + k * 0.6, pivot: 'b', alpha: 1 - k });
    }
  }
}

/** The stomp lands: dust from both feet, a crack racing along the ground and a stepped shockwave rolling ahead. */
function stompFx(g: G, s: number, ox: number, W: number, ax: number, u: number) {
  const a = s - TEMPLE_ATTACK.stomp.wind;
  if (a < 0 || a > 0.55) return;
  const k = a / 0.55;
  const foot = ox + ax + (W - ax) * 0.5;
  drawFx(g, 'dust2', foot, -1, u, { scale: 0.9 + k * 1.2, pivot: 'b', alpha: 1 - k });
  drawFx(g, 'dust2', ox + ax * 0.5, -1, u, { scale: 0.6 + k, pivot: 'b', flip: true, alpha: (1 - k) * 0.8 });
  // the crack: a jagged ink line along the floor, out ahead of the foot
  const len = Math.round(Math.min(1, a / 0.2) * u * 2.6);
  g.fillStyle = '#14081a';
  let y = -1;
  for (let x = 0; x < len; x++) {
    if (hash(x * 1.7) < 0.2) y = y === -1 ? -2 : -1;
    g.fillRect(Math.round(foot + x), y, 1, 1);
  }
  // the shockwave: two stepped arcs of hazard orange rolling forward along the ground, breaking up as they go
  for (let r = 0; r < 2; r++) {
    const age = a - r * 0.08;
    if (age < 0 || age > 0.4) continue;
    const kk = age / 0.4;
    const cx = foot + u * (0.3 + kk * 3.2);
    const R = Math.round(u * (0.25 + kk * 0.2));
    g.fillStyle = kk < 0.4 ? '#ffe2a0' : '#ff8a2a';
    const n = Math.max(5, Math.round(R * 1.2));
    for (let i = 0; i <= n; i++) {
      if (kk > 0.6 && i % 2) continue;
      const th = Math.PI + (i / n) * Math.PI * 0.5; // the rear-facing quarter: a wave front leaning forward
      g.fillRect(Math.round(cx + Math.cos(th + Math.PI / 2) * R * 0.6), Math.round(-1 + Math.sin(th) * R), kk < 0.45 ? 2 : 1, kk < 0.45 ? 2 : 1);
    }
  }
}

/** The heart: crimson with a hot core, beating faster as it is exposed and racing through a pulse telegraph. */
function heart(g: G, x: number, y: number, u: number, p: BossPose, atk: { kind: TempleAttack; s: number } | null, state: number) {
  const winding = atk?.kind === 'pulse' && atk.s < TEMPLE_ATTACK.pulse.wind;
  const hz = winding ? 3.4 : state >= 5 ? 1.9 : 1.3;
  const bt = p.t * hz;
  const bp = bt - Math.floor(bt);
  const env = (q: number) => (q >= 0 && q < 0.16 ? 1 - q / 0.16 : 0);
  const pop = Math.max(env(bp), 0.55 * env(bp - 0.24)) * (0.4 + 0.6 * motion);
  const r = Math.round(u * (state >= 5 ? 0.22 : 0.14) * (1 + pop * 0.25));
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const q = (dx * dx) / (r * r) + (dy * dy) / (r * r * 1.3);
      if (q > 1) continue;
      g.fillStyle = q < 0.12 ? (pop > 0.5 ? '#fff0f0' : '#ffb0b8') : q < 0.45 ? '#ff3054' : q < 0.8 ? '#c0143c' : '#6a0a24';
      g.fillRect(Math.round(x + dx), Math.round(y + dy), 1, 1);
    }
  // its standing ring of dots (fatter while it winds up a pulse)
  const R = Math.round(r * (1.7 + (winding ? 0.5 : 0)));
  const dots = winding ? 20 : 12;
  g.fillStyle = winding ? '#ffd0dc' : '#ff3054';
  for (let a = 0; a < dots; a++) {
    const th = (a / dots) * Math.PI * 2 + p.t * 0.8;
    g.fillRect(Math.round(x + Math.cos(th) * R), Math.round(y + Math.sin(th) * R), winding ? 2 : 1, winding ? 2 : 1);
  }
}

/** The heart's pulse: stepped sound-arcs either side (never a full ring round it: a ring reads as a reticle). */
function pulseFx(g: G, s: number, x: number, y: number, u: number) {
  const a = s - TEMPLE_ATTACK.pulse.wind;
  if (a < 0) return;
  for (let ring = 0; ring < 3; ring++) {
    const age = a - ring * 0.08;
    if (age < 0 || age > 0.35) continue;
    const k = age / 0.35;
    const R = Math.round(u * (0.4 + k * 2.4));
    const n = Math.max(6, Math.round(R * 0.8));
    g.fillStyle = k < 0.4 ? '#ffd0dc' : '#ff3054';
    const sz = k < 0.45 ? 2 : 1;
    for (const side of [0, Math.PI])
      for (let i = 0; i < n; i++) {
        if (k > 0.6 && i % 2) continue;
        const th = side + (i / (n - 1) - 0.5) * 1.0;
        g.fillRect(Math.round(x + Math.cos(th) * R), Math.round(y + Math.sin(th) * R), sz, sz);
      }
  }
}

/** Split down its length: the halves topple apart, gibs and coolant fly, the heart swells and bursts (no flash). */
function death(g: G, spr: Sprite, state: number, p: BossPose, u: number, d: number) {
  const W = spr.w,
    H = spr.h;
  const name = `temple-${state}`;
  for (const side of [1, -1] as const) {
    const half = artHalf(name, u, Math.PI / 2 - 0.1, H / u / 2, side, true);
    if (!half) continue;
    const t = Math.min(d, 2);
    const x = side * (0.5 * u * t + 0.25 * u * t * t);
    const y = Math.min(H * 0.04, -0.6 * u * t + 2.4 * u * t * t);
    g.save();
    g.translate(Math.round(x + half.px - half.ax), Math.round(y + half.py - half.ay));
    g.rotate(side * Math.min(1.2, t * t * 0.7));
    g.drawImage(half.c, -Math.round(half.px), -Math.round(half.py));
    g.restore();
  }
  gibs(g, u, 0, -H * 0.5, d, 31, GIBS, 12, 4.5);
  // coolant and sparks spray from the split (stepped pixels, thinning out)
  if (d < 1.2)
    for (let i = 0; i < 36; i++) {
      if (d > 0.7 && i % 2) continue;
      const a = -Math.PI / 2 + (hash(i * 2.1) - 0.5) * 2.2;
      const sp = (2 + hash(i * 5.3) * 4) * u;
      const x = Math.cos(a) * sp * d,
        y = -H * 0.5 + Math.sin(a) * sp * d + 7 * u * d * d;
      g.fillStyle = i % 4 === 0 ? '#ffe28a' : i % 2 ? '#7af2b4' : '#c6ffe0';
      g.fillRect(Math.round(x), Math.round(Math.min(-1, y)), 2, 2);
    }
  // the heart rises out of the split, throbs and bursts
  const hy = -H * 0.5 - d * u * 0.7;
  if (d < 1.3) {
    const fake: BossPose = { ...p, t: p.t, hitS: -1 };
    heart(g, 0, hy, u, fake, d > 0.9 ? { kind: 'pulse', s: 0 } : null, 5);
  } else if (d < 2.1) {
    const k = (d - 1.3) / 0.8;
    for (let i = 0; i < 40; i++) {
      const a = hash(i) * Math.PI * 2,
        r = k * (1 + hash(i * 3)) * u * 1.6;
      g.fillStyle = i % 3 ? '#ff3054' : '#ffd27a';
      g.fillRect(Math.round(Math.cos(a) * r), Math.round(-H * 0.5 - 0.9 * u + Math.sin(a) * r + k * k * u), 2, 2);
    }
  }
}
