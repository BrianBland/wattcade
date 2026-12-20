// RIPCORD Bestiary: the archbishop fight's War Temple, mapped onto the v6 rig (temple.ts: the jointed walker with its
// wind-up, slam, recoil, break and fall). This adapter turns the sim's BossView pose into a TempleLook: its damage
// state from armour, slump and heart, its legs on the gait clock, the sim's STOMP (and a standing sweep) as the
// wind-up and slam, the CANNON BARRAGE (0.6 s telegraph: three ports on its face glow; then five shells, each with a
// muzzle flash, a recoil jolt and smoke, arcing out to burst on the ground ahead) over a planted stance, the bared
// heart's PULSE, and its death as the fall. Pure timing helpers are exported for tests.
import type { BossPose } from './foeBoss';
import { drawFx } from './fxAtlas';
import { artSprite } from './foeSprites';
import { drawWarTemple, setWarTempleMotion, TEMPLE_ANIM, type TempleAnim } from './temple';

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
export const setTempleMotion = (m: number) => {
  motion = m;
  setWarTempleMotion(m);
};
const step = (k: number, n: number) => Math.min(1, Math.floor(k * n + 1e-6) / n); // drawn in n steps
function star(g: G, x: number, y: number, L: number, c: string, core = '#ffffff') {
  x = Math.round(x);
  y = Math.round(y);
  g.fillStyle = c;
  g.fillRect(x - L, y, L * 2 + 1, 1);
  g.fillRect(x, y - L, 1, L * 2 + 1);
  g.fillStyle = core;
  g.fillRect(x, y, 1, 1);
}
/** Muzzle ports on its face (fractions of the sprite, facing +x). */
const PORTS: ReadonlyArray<readonly [number, number]> = [
  [0.9, 0.3],
  [0.94, 0.37],
  [0.9, 0.44],
];
const HEART: Record<number, readonly [number, number]> = { 4: [0.5, 0.42], 5: [0.41, 0.59] };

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

/** The archbishop's anim for a pose: the fall once slain, the stomp and pulse as wind-up → slam, a planted stance
 *  through a barrage, else striding on the gait clock. */
export function templeAnimOf(p: BossPose, state: number): { anim: TempleAnim; s: number; atk: { kind: TempleAttack; s: number } | null } {
  if (p.dying >= 0) return { anim: 'fall', s: p.dying, atk: null };
  if (p.leave) return { anim: p.leave, s: Math.max(0, p.fled ?? 0), atk: null };
  const atk = templeAttackOf(p, state);
  if (atk) {
    const A = TEMPLE_ATTACK[atk.kind];
    if (atk.kind === 'barrage') return { anim: 'stand', s: atk.s, atk };
    return atk.s < A.wind ? { anim: 'windup', s: atk.s, atk } : { anim: 'slam', s: atk.s - A.wind, atk };
  }
  return { anim: 'walk', s: p.t, atk: null };
}

export function drawTemple(g: G, p: BossPose, u: number): void {
  if (p.dying > TEMPLE_ANIM.fallDust) return;
  const state = templeState(p);
  const { anim, s, atk } = templeAnimOf(p, state);
  drawWarTemple(g, { layers: 0, max: 0, state, anim, s, facing: p.facing, t: p.t, gait: p.gait ?? p.t * 0.6, hitS: p.hitS, flashS: p.flashS }, u);
  if (!atk || atk.kind === 'stomp') return;
  const spr = artSprite(`temple-${state}`, u);
  if (!spr) return;
  g.save();
  g.scale(p.facing, 1);
  const ox = -spr.ax,
    oy = -spr.ay;
  if (atk.kind === 'barrage') {
    ports(g, atk.s, ox, oy, spr.w, spr.h, u);
    shells(g, atk.s, ox, oy, spr.w, spr.h, u);
  } else {
    const hp = HEART[state] ?? [0.5, 0.45];
    pulseFx(g, atk.s, ox + spr.w * hp[0], oy + spr.h * hp[1], u);
  }
  g.restore();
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
