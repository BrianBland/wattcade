// RIPCORD Bestiary: the archbishop fight's War Temple, mapped onto the v6 rig (temple.ts: the jointed walker with its
// wind-up, slam and fall). This adapter turns the sim's BossView pose into a TempleLook: its damage
// state from armour, slump and heart, its legs on the gait clock, the sim's STOMP (and a standing sweep) as the
// wind-up and slam, the CANNON BARRAGE (three ports on its face glow, then flash as they fire: the shells are
// run/slam.ts's) over a planted stance, the bared heart's PULSE, and its death as the fall. Pure timing helpers are
// exported for tests.
import { lineOf, type BossPose } from './foeBoss';
import { drawFx } from './fxAtlas';
import { artSprite } from './foeSprites';
import { drawWarTemple, glow, setWarTempleMotion, TEMPLE_ANIM, TEMPLE_HEART, type TempleAnim } from './temple';

type G = CanvasRenderingContext2D;
type TempleAttack = 'stomp' | 'barrage' | 'pulse';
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
let motion = 1;
export const setTempleMotion = (m: number) => {
  motion = m;
  setWarTempleMotion(m);
};
const step = (k: number, n: number) => Math.min(1, Math.floor(k * n + 1e-6) / n); // drawn in n steps
/** What it fires from per damage state: painted lamps, guns and its open mouth (fractions of the sprite, facing +x). */
const PORTS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  1: [[0.72, 0.25], [0.64, 0.31], [0.66, 0.4]],
  2: [[0.733, 0.209], [0.78, 0.415], [0.64, 0.36]],
  3: [[0.8, 0.255], [0.64, 0.337], [0.63, 0.545]],
  4: [[0.91, 0.563], [0.73, 0.377], [0.69, 0.61]],
  5: [[0.575, 0.38], [0.46, 0.59], [0.5, 0.72]],
};
const HEART: Record<number, readonly [number, number]> = { 4: [0.69, 0.5], 5: TEMPLE_HEART };

/** Seconds into an attack on the art's own clock (`wind` s of telegraph): the sim's wind-up is stretched to it so the
 *  slam lands on the sim's `hit`, and the blow plays in real seconds after it. */
export function onClock(a: { s: number; wind: number }, wind: number): number {
  return a.s < a.wind ? (a.s / a.wind) * wind : wind + (a.s - a.wind);
}

/** Which attack plays: the sim's (`BossPose.attack`: stomp, barrage, sweep; the sweep is the heart's pulse once it
 *  kneels, else a stomp) on the art's clock, or none. */
export function templeAttackOf(p: BossPose, state: number): { kind: TempleAttack; s: number } | null {
  if (!p.attack) return null;
  const q = p.attack.kind;
  const k: TempleAttack = q === 'barrage' ? 'barrage' : q === 'sweep' && state >= 4 ? 'pulse' : q === 'pulse' ? 'pulse' : 'stomp';
  const A = TEMPLE_ATTACK[k];
  const s = onClock(p.attack, A.wind);
  return s >= 0 && s < A.wind + A.act ? { kind: k, s } : null;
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
  drawWarTemple(g, { state, anim, s, facing: p.facing, t: p.t, gait: p.gait ?? p.t * 0.6, hitS: p.hitS, line: lineOf(p, 'temple') }, u);
  if (!atk || atk.kind === 'stomp') return;
  const spr = artSprite(`temple-${state}`, u);
  if (!spr) return;
  g.save();
  g.scale(p.facing, 1);
  const ox = -spr.ax,
    oy = -spr.ay;
  if (atk.kind === 'barrage') {
    ports(g, PORTS[state], atk.s, ox, oy, spr.w, spr.h, u);
  } else {
    const hp = HEART[state] ?? [0.5, 0.45];
    pulseFx(g, atk.s, ox + spr.w * hp[0], oy + spr.h * hp[1], u);
  }
  g.restore();
}

/** The cannon ports: light swells in each through the telegraph, then they fire in turn. */
function ports(g: G, at: (typeof PORTS)[number], s: number, ox: number, oy: number, W: number, H: number, u: number) {
  const A = TEMPLE_ATTACK.barrage;
  for (const [i, [fx, fy]] of at.entries()) {
    const x = ox + W * fx,
      y = oy + H * fy;
    if (s < A.wind) {
      const k = step(s / A.wind, 3);
      glow(g, x, y, u * (0.14 + 0.2 * k), '255,150,50', 0.3 + 0.6 * k);
      glow(g, x, y, u * 0.09, '255,240,200', 0.8 * k);
    } else {
      const a = s - A.wind,
        f = a - i * 0.18;
      glow(g, x, y, u * 0.3, '255,140,40', 0.5 * Math.max(0, 1 - a / A.act));
      if (f >= 0 && f < 0.12) glow(g, x, y, u * 0.62, '255,225,170', (motion ? 0.95 : 0.5) * (1 - f / 0.12));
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
