// RIPCORD Bestiary: the bosses. Every one of them is hung together from its own limbs (limbs.ts) and moves them itself:
// the four elites (cut from the rider's Midjourney lineup: the Kennelmaster, `market-saint` = the Broker, `foundry-abbot` =
// the Foreman, `ossuary-queen` = the Scrap Queen) and the boss id `archbishop`, the War Temple, one skeleton per form it
// fights in (temple.ts). This file knows what they share: the line they wear, the lights of their blows, cracks, chips and
// where the plate on their chest is. Drawn at the origin (feet), `u` art px per unit.
import { hash } from '../art';
import type { BossView } from '../../sim/boss';
import { hasArt, type ArtMode } from './foeArt';
import { drawFx } from './fxAtlas';
import { artBit } from './foeSprites';
import { BROKER, brokerPose, brokerPoints } from './broker';
import { FOREMAN, foremanPose, foremanPoints } from './foreman';
import { KENNELMASTER, kennelPose, kennelPoints } from './kennelmaster';
import { drawLimbs, ease, limbArt, limbCut, type P2, type Placed, type Rig } from './limbs';
import type { BodyIn } from './puppet';
import { QUEEN, queenPose, queenPoints } from './queen';
import { BossGait } from './foeBossWarp';
import { TEMPLES, templePoints, templePose, templeState, type TempleState } from './temple';
import { drawTempleFall, drawTempleLights, TEMPLE_FALL } from './foeTemple';

type G = CanvasRenderingContext2D;
export type BossLook = 'archbishop' | 'kennelmaster' | 'ossuary-queen' | 'foundry-abbot' | 'market-saint';
export type BossPose = {
  t: number;
  /** 0..1 armor left. */
  armor: number;
  /** 0..1 slump onto the knees (the War Temple). */
  slump: number;
  /** Seconds since the last hit landed on the show clock (-1 none recent): the stagger holds through a hitstop. */
  hitS: number;
  phase: 'first' | 'second';
  /** Seconds since death (-1 alive). */
  dying: number;
  facing: 1 | -1;
  /** 0..1 heart exposure. */
  heart?: number;
  /** Seconds since it fled (-1 not fleeing): the limp. */
  fled?: number;
  /** How a boss that lives through its last fight leaves (the War Temple's fate: run/finale.ts). */
  leave?: 'limp' | 'strideOff';
  /** Leg phase in cycles from its world motion (`bossGait`); without it the legs shuffle in place. */
  gait?: number;
  /** The sim's attack (`BossView.attack`): its kind, seconds since the wind-up began and the wind-up's length slam lands at `s = wind`). */
  attack?: { kind: string; s: number; wind: number };
  /** Beaten down, 0..1 (an elite sags onto its legs, head low; the War Temple kneels through `slump`). */
  down?: number;
  /** How far off the floor it is in a leap, 0..1 and in its own units, and seconds since it came down (a boss with limbs
   *  folds and springs). */
  air?: number;
  rise?: number;
  landS?: number;
  /** How far ahead of it the wall its blow runs to is (own units). */
  ahead?: number;
  /** The ground it has covered the way it faces and its speed (own units): what its feet step to. */
  walk?: { d: number; v: number };
};

let motion = 1;
export const setBossMotion = (m: number) => {
  motion = m;
};

/** The leg clock the renderer feeds with the boss's world x each frame (reset it when no boss is on stage). */
export const bossGait = new BossGait();

/** Map the sim's view to a pose (the renderer sets `hitS` from the director's blow). `clock` drives the idle motion:
 *  pass the show clock (it stops in hitstop, so a freeze holds the boss too). */
export function bossPoseOf(v: BossView, t: number, facing: 1 | -1 = -1, clock = t): BossPose {
  return {
    t: clock,
    armor: v.armor,
    slump: 0,
    hitS: -1,
    // the War Temple's second phase is its organ loft and the chase
    phase: v.phase === 'second' || v.phase === 'organ' || v.phase === 'chase' ? 'second' : 'first',
    dying: v.slainAt >= 0 ? t - v.slainAt : -1,
    facing,
    heart: v.heart,
    fled: v.fledAt >= 0 ? t - v.fledAt : -1,
    ...attackOf(v, t),
  };
}

/** The sim's current attack, until its punish window closes. */
function attackOf(v: BossView, t: number): { attack?: { kind: string; s: number; wind: number } } {
  const a = v.attack;
  if (!a) return {};
  const s = t - a.at;
  return s >= 0 && t < a.end ? { attack: { kind: a.kind, s, wind: Math.max(0.05, a.hit - a.at) } } : {};
}

/** The hit frame and hold modes: one lighter frame inside a white outline, then a pale outline through the hold.
 *  The tint lasts one DRAWN frame per blow (`tintFrames`), so neither a flurry (v5b #8: the Broker bleached for 1.8 s) nor a frozen show clock (the
 *  Afterimage's hold, v6: the Temple bleached through the freeze) can stretch it. */
export function bossHitMode(p: Pick<BossPose, 'hitS'>, m = motion, drawn = 0): ArtMode {
  if (m <= 0 || p.hitS < 0) return 'plain';
  return p.hitS < 0.034 && drawn <= 1 ? 'tint' : p.hitS < 0.2 ? 'edge' : 'plain';
}
/** Frames drawn since the latest blow per body (a blow = `hitS` falling back): renderer-side, one call per frame. */
const tintMemo = new Map<string, { h: number; n: number }>();
export function tintFrames(key: string, hitS: number): number {
  const m = tintMemo.get(key);
  if (!m || hitS < m.h - 1e-6 || hitS < 0) {
    tintMemo.set(key, { h: hitS, n: 1 });
    return 1;
  }
  m.h = hitS;
  return ++m.n;
}
/** The line it wears: a hit's, else yellow while its blow is coming, else the ember line of every foe. */
export function lineOf(p: BossPose, key: string): ArtMode {
  const hit = bossHitMode(p, motion, tintFrames(key, p.hitS));
  return hit !== 'plain' ? hit : p.attack && p.attack.s < p.attack.wind && (p.down ?? 0) <= 0.3 ? 'ready' : 'foe';
}

/** Jagged ink crack through a sprite (deterministic by seed). */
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
/** Draw a boss at the origin (its feet), facing `pose.facing`. */
export function drawBossRig(g: G, look: BossLook, pose: BossPose, u: number): void {
  const doll = dollOf(look, pose);
  if (!hasArt(limbArt(doll.rig, doll.rig.order[0]))) return fallback(g, look, pose, u);
  g.save();
  const m = g.getTransform();
  if (m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1) g.setTransform(1, 0, 0, 1, Math.round(m.e), Math.round(m.f));
  g.imageSmoothingEnabled = false;
  limbed(g, look, doll, pose, u);
  g.restore();
}

// ---------- what they share ----------
/** Gibs and stones in an analytic arc (px; s seconds since thrown). */
function gibs(g: G, u: number, ox: number, oy: number, s: number, seed: number, n: number, names: string[]) {
  if (s < 0 || s > 0.9) return;
  for (let i = 0; i < n; i++) {
    const vx = (hash(seed + i) * 2 - 0.3) * 2.6 * u,
      vy = -(1.5 + hash(seed + i * 7) * 2.5) * u;
    const x = ox + vx * s,
      y = Math.min(-2, oy + vy * s + 7 * u * s * s);
    const sp = artBit(names[i % names.length], u, s * (8 + i * 3));
    if (sp) g.drawImage(sp.c, Math.round(x - sp.ax), Math.round(y - sp.ay));
  }
}
const CHIPS: Record<BossLook, string[]> = {
  archbishop: ['plate0', 'plate2', 'gear1', 'cable1', 'servo0', 'plate5'],
  kennelmaster: ['plate1', 'spring0', 'gear0', 'cable2'],
  'ossuary-queen': ['hand0', 'hand1', 'skull0', 'servo0'],
  'foundry-abbot': ['plate3', 'gear4', 'spring2', 'plate5'],
  'market-saint': ['board1', 'plate0', 'lens1', 'cable0'],
};
/** The blow gathering: a hot light swelling to the moment it lands, then going out with it. */
function gather(g: G, size: number, s: number, wind: number, x: number, y: number, u: number) {
  const k = s < wind ? ease(s / wind) : Math.max(0, 1 - (s - wind) / 0.3);
  if (k <= 0) return;
  const r = u * size * (0.35 + 0.65 * k);
  g.save();
  g.globalCompositeOperation = 'lighter';
  const glow = g.createRadialGradient(x, y, 0, x, y, r);
  glow.addColorStop(0, `rgba(255,236,170,${0.95 * k})`);
  glow.addColorStop(0.35, `rgba(255,140,50,${0.7 * k})`);
  glow.addColorStop(1, 'rgba(255,60,20,0)');
  g.fillStyle = glow;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.restore();
}
/** Where the plate it wears is now, off its feet (own units: ahead of it, up), and its radius. */
export function chestOf(look: BossLook, p: BossPose): { x: number; y: number; r: number } {
  const doll = dollOf(look, p),
    [x, y] = doll.chest(doll.pose(bodyOf(p)));
  return { x: x / doll.rig.ref, y: -y / doll.rig.ref, r: doll.plate };
}
/** Cut a giant's limbs at density `u`, in every line it can wear, before it is on stage: a few a call, eighteen calls at
 *  the most, the form it comes in first. False: all done. */
export function warmBoss(look: BossLook, u: number, step: number): boolean {
  const all = (look === 'archbishop' ? TEMPLE : [DOLLS[look]]).flatMap(({ rig }) => rig.order.map((n) => limbArt(rig, n))),
    per = Math.max(3, Math.ceil(all.length / 18)),
    some = all.slice(step * per, step * per + per);
  for (const n of some) for (const m of ['foe', 'ready', 'edge', 'tint'] as const) limbCut(n, u, m);
  return some.length > 0;
}

// ---------- bosses of limbs ----------
/** Seconds between the shells of a volley leaving, and each one's flight (run/slam.ts). */
const SHELL = { gap: 0.07, flight: 0.5 };
/** A light that swells on it through a blow's warning: where (px of its art off its feet), how big (u), and when it is
 *  brightest (s). */
type Lamp = readonly [at: P2, size: number, wind: number];
/** A boss that moves limb by limb: its skeleton and its motion, the middle of the plate it wears and that plate's radius
 *  (u), the limb its cracks run over (about where, px off its joint), and the lights of its blows. */
type Doll = {
  rig: Rig<string>;
  pose(p: BodyIn): Record<string, Placed>;
  chest(at: Record<string, Placed>): P2;
  plate: number;
  cracks?: readonly [limb: string, x: number, y: number];
  lamps(at: Record<string, Placed>, a: { kind: string; s: number; wind: number }): Lamp[];
  /** Lights and smoke on it (`k`: px per px of its art), and when it has faded away once it has come apart (s). */
  lit?(g: G, at: Record<string, Placed>, p: BossPose, u: number, k: number): void;
  gone?: readonly [fades: number, gone: number];
};
/** (Its own file knows its limbs by name; here they are only names.) */
const doll = <L extends string>(d: {
  rig: Rig<L>;
  pose(p: BodyIn): Record<L, Placed>;
  chest(at: Record<L, Placed>): P2;
  plate: number;
  cracks: readonly [limb: L, x: number, y: number];
  lamps(at: Record<L, Placed>, a: { kind: string; s: number; wind: number }): Lamp[];
}): Doll => d as unknown as Doll;
const DOLLS: Record<Exclude<BossLook, 'archbishop'>, Doll> = {
  'market-saint': doll({
    rig: BROKER,
    pose: brokerPose,
    chest: (at) => brokerPoints(at).chest,
    plate: 0.21,
    cracks: ['chest', 33, -25],
    lamps: (at, a) => {
      const q = brokerPoints(at);
      if (a.kind === 'barrage') return q.loads.map((l, i) => [l, 0.3, Math.max(0.12, a.wind - SHELL.flight) + 0.08 + SHELL.gap * i]);
      return [[a.s < a.wind - 0.06 ? q.claw : q.foot, 0.34, a.wind]];
    },
  }),
  'foundry-abbot': doll({
    rig: FOREMAN,
    pose: foremanPose,
    chest: (at) => foremanPoints(at).chest,
    plate: 0.24,
    cracks: ['torso', -30, -120],
    lamps: (at, a) => [[foremanPoints(at).hammer, 0.5, a.wind], [foremanPoints(at).furnace, 0.42, a.wind]],
  }),
  kennelmaster: doll({
    rig: KENNELMASTER,
    pose: kennelPose,
    chest: (at) => kennelPoints(at).chest,
    plate: 0.21,
    cracks: ['torso', -40, -50],
    lamps: (at, a) => [[kennelPoints(at).barb, 0.4, a.wind], [kennelPoints(at).fist, 0.24, a.wind - 0.1]],
  }),
  'ossuary-queen': doll({
    rig: QUEEN,
    pose: queenPose,
    chest: (at) => queenPoints(at).chest,
    plate: 0.21,
    cracks: ['torso', 70, 6],
    lamps: (at, a) => {
      const q = queenPoints(at);
      if (a.kind === 'barrage') return [0, 1, 2].map((i) => [q.muzzle, 0.3, Math.max(0.12, a.wind - SHELL.flight) + SHELL.gap * i]);
      return [[q.blade, 0.42, a.wind]];
    },
  }),
};
/** The War Temple, a form at a time (its paintings show what it has lost: no cracks over them). */
const TEMPLE: Doll[] = TEMPLES.map((rig, i) => {
  const state = (i + 1) as TempleState;
  return {
    rig,
    pose: (p) => templePose(state, p),
    chest: (at) => templePoints(state, at).chest,
    plate: 0.32,
    lamps: (at, a) => {
      const q = templePoints(state, at, a.kind);
      if (a.kind === 'barrage') return q.ports.map((l, n) => [l, 0.42, Math.max(0.12, a.wind - SHELL.flight) + SHELL.gap * n]);
      return [[q.fist, 0.6, a.wind]];
    },
    lit: (g, at, p, u, k) => {
      drawTempleLights(g, state, at, p, u, k, motion);
      if (p.dying >= 0) drawTempleFall(g, p.dying, u);
    },
    gone: [TEMPLE_FALL.fades, TEMPLE_FALL.gone],
  };
});
const dollOf = (look: BossLook, p: BossPose): Doll => (look === 'archbishop' ? TEMPLE[templeState(p) - 1] : DOLLS[look]);
const bodyOf = (p: BossPose): BodyIn => ({ ...p, second: p.phase === 'second', motion });
function limbed(g: G, look: BossLook, { rig, pose, chest, cracks, lamps, lit, gone = [1.8, 2.4] }: Doll, p: BossPose, u: number) {
  const d = p.dying;
  if (d > gone[1]) return;
  const at = pose(bodyOf(p)),
    k = u / rig.ref;
  g.scale(p.facing === 1 ? 1 : -1, 1);
  if (d >= 0) g.globalAlpha = Math.max(0, 1 - Math.max(0, d - gone[0]) / (gone[1] - gone[0]));
  // (cracks run over its chest as its armour goes)
  const n = Math.round((1 - p.armor) * 6),
    [on, cx, cy] = cracks ?? ['', 0, 0];
  drawLimbs(g, rig, at, u, d >= 0 ? 'plain' : lineOf(p, look), {
    [on]: (c: G) => {
      for (let i = 0; i < n; i++) crack(c, cx * k + (hash(i * 2.3) - 0.5) * 0.34 * u, cy * k + (hash(i * 4.1) - 0.8) * 0.3 * u, Math.round(0.2 * u), i * 13);
    },
  });
  lit?.(g, at, p, u, k);
  g.globalAlpha = 1;
  const [x, y] = chest(at);
  if (d >= 0) return gibs(g, u, 0, y * k, d, 31, 9, CHIPS[look]);
  if (p.attack && (p.down ?? 0) <= 0.3) for (const [[lx, ly], size, wind] of lamps(at, p.attack)) gather(g, size, p.attack.s, wind, lx * k, ly * k, u);
  gibs(g, u, x * k, y * k, p.hitS, 7 + look.length, 5, CHIPS[look]);
  if (motion && p.hitS >= 0 && p.hitS < 0.14) drawFx(g, 'sparks2', x * k, y * k, u, { scale: 0.45, angle: Math.PI, alpha: 1 - p.hitS / 0.14 });
}

/** Before the art loads: a gold block so the fight still reads. */
function fallback(g: G, look: BossLook, pose: BossPose, u: number) {
  const big = look === 'archbishop';
  g.fillStyle = pose.hitS >= 0 && pose.hitS < 0.05 ? '#fff6e6' : '#b9832f';
  g.fillRect(Math.round(-u * (big ? 2 : 0.6)), Math.round(-u * (big ? 4 : 2.2)), Math.round(u * (big ? 4 : 1.2)), Math.round(u * (big ? 4 : 2.2)));
}
