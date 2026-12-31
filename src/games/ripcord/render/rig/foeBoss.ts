// RIPCORD v4 Bestiary: bosses in the pixel stage. The boss id `archbishop` is the War Temple (foeTemple.ts: a walking
// cult tower that stomps, fires a cannon barrage, kneels on cracked legs and bares its heart). Elites (cut from the
// rider's Midjourney lineup: the Kennelmaster, `market-saint` = the Broker, `foundry-abbot` = the Foreman,
// `ossuary-queen` = the Scrap Queen) breathe, crack, buckle, recoil and attack on a telegraphed lunge, and are cleaved
// like the commons. The Broker moves limb by limb instead (broker.ts). Drawn at the origin (feet), `u` art px per unit.
import { hash } from '../art';
import type { BossView } from '../../sim/boss';
import { artEntry, hasArt, type ArtMode } from './foeArt';
import { drawFx } from './fxAtlas';
import { artHalf, artSprite } from './foeSprites';
import { blowMove, stanceAt, type BossMove, type BossStance } from './bossMoves';
import { BROKER, brokerPose, brokerPoints } from './broker';
import { FOREMAN, foremanPose, foremanPoints } from './foreman';
import { KENNELMASTER, kennelPose, kennelPoints } from './kennelmaster';
import { drawLimbs, limbArt, limbCut, type P2, type Placed, type Rig } from './limbs';
import type { BodyIn } from './puppet';
import { BossGait } from './foeBossWarp';
import { gibs, smooth } from './temple';
import { drawTemple, setTempleMotion, templeState } from './foeTemple';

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
  setTempleMotion(m);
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
  const doll = DOLLS[look];
  if (!hasArt(look === 'archbishop' ? 'temple-1' : doll ? limbArt(doll.rig, doll.cracks[0]) : look)) return fallback(g, look, pose, u);
  g.save();
  const m = g.getTransform();
  if (m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1) g.setTransform(1, 0, 0, 1, Math.round(m.e), Math.round(m.f));
  g.imageSmoothingEnabled = false;
  if (look === 'archbishop') drawTemple(g, pose, u);
  else if (doll) limbed(g, look, doll, pose, u);
  else elite(g, look as Painted, pose, u);
  g.restore();
}

// ---------- elites ----------
const CHIPS: Record<string, string[]> = {
  kennelmaster: ['plate1', 'spring0', 'gear0', 'cable2'],
  'ossuary-queen': ['hand0', 'hand1', 'skull0', 'servo0'],
  'foundry-abbot': ['plate3', 'gear4', 'spring2', 'plate5'],
  'market-saint': ['board1', 'plate0', 'lens1', 'cable0'],
};
/** Where each elite's blow is (fractions of its cutout, facing +x): the light that swells there as it winds up, and goes
 *  out where it lands. */
const GATHER: Record<string, Record<BossStance, readonly [number, number]>> = {
  'ossuary-queen': { idle: [0.42, 0.05], windup: [0.1, 0.14], strike: [0.92, 0.97] }, // the arm over her throne
};
/** An elite drawn from its whole paintings. */
type Painted = Exclude<BossLook, 'archbishop' | 'market-saint' | 'foundry-abbot' | 'kennelmaster'>;
/** The painting it wears now, and for how long (s). One that is down, or running, stands. */
function stanceOf(look: BossLook, p: BossPose): { stance: BossStance; held: number; name: string } {
  const a = p.attack;
  const q = a && (p.down ?? 0) <= 0.3 && !((p.fled ?? -1) > 0) && p.dying < 0 && hasArt(`${look}-strike`) ? stanceAt(a.kind, a.s, a.wind) : { stance: 'idle' as const, held: 1 };
  return { ...q, name: q.stance === 'idle' ? look : `${look}-${q.stance}` };
}
/** The blow gathering: a hot light swelling to the moment it lands, then going out with it. */
function gather(g: G, size: number, s: number, wind: number, x: number, y: number, u: number) {
  const k = s < wind ? smooth(s / wind) : Math.max(0, 1 - (s - wind) / 0.3);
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
/** Its whole-body motion this frame (own units): the blow, a stagger, a slump. */
function eliteMove(look: BossLook, p: BossPose, st = stanceOf(look, p)): BossMove {
  const down = p.down ?? 0,
    m = Math.max(0.4, motion);
  const swinging = !!p.attack && !((p.fled ?? -1) > 0) && down <= 0.3;
  const v = { ...(swinging ? blowMove(p.attack!.kind, p.attack!.s, p.attack!.wind, m) : blowMove('', -1, 1)) };
  if (st.stance !== 'idle') {
    // Its painting has the swing in it: the body only rocks into it, and gives as it changes. A throne stands still.
    const throne = look === 'ossuary-queen',
      pop = Math.exp(-st.held / 0.05) * m;
    v.lean *= throne ? 0 : 0.25;
    v.dx *= throne ? 0 : 0.6;
    v.sx = 1 + (v.sx - 1) * 0.4 + (st.stance === 'strike' ? 0.09 : -0.05) * pop;
    v.sy = 1 + (v.sy - 1) * 0.4 + (st.stance === 'strike' ? -0.1 : 0.07) * pop;
  }
  if (p.hitS >= 0 && p.hitS < 0.4) {
    // staggered: snapped back off its feet, squashed, then it catches itself
    const k = 1 - p.hitS / 0.4;
    v.lean -= 0.34 * k * k * m;
    v.sx += 0.08 * k * k;
    v.sy -= 0.1 * k * k;
    v.dx -= 0.26 * k * k * m;
  }
  v.lean += 0.2 * down;
  return v;
}
/** The middle of each boss's chest (fractions of its cutout, facing +x), and the radius the plate it wears there has (own
 *  units; run/ward.ts). */
const CHEST: Record<Painted, { r: number } & Record<BossStance, readonly [x: number, y: number]>> = {
  'ossuary-queen': { r: 0.23, idle: [0.44, 0.74], windup: [0.4, 0.76], strike: [0.2, 0.78] },
};
/** The War Temple's, per damage state: over its grille, its split hull, and last its heart. */
const TEMPLE_CHEST: ReadonlyArray<readonly [x: number, y: number]> = [
  [0.6, 0.4],
  [0.36, 0.34],
  [0.28, 0.44],
  [0.44, 0.46],
  [0.464, 0.62],
];
const TEMPLE_PLATE = 0.32;
/** Where the plate it wears is now, off its feet (own units: ahead of it, up), and its radius. */
export function chestOf(look: BossLook, p: BossPose): { x: number; y: number; r: number } | null {
  const doll = DOLLS[look];
  if (doll) {
    const [x, y] = doll.chest(doll.pose(bodyOf(p)));
    return { x: x / doll.rig.ref, y: -y / doll.rig.ref, r: doll.plate };
  }
  const temple = look === 'archbishop',
    st = stanceOf(look, p);
  const e = artEntry(temple ? `temple-${templeState(p)}` : st.name);
  if (!e) return null;
  const [fx, fy] = look === 'archbishop' ? TEMPLE_CHEST[templeState(p) - 1] : CHEST[look as Painted][st.stance],
    r = look === 'archbishop' ? TEMPLE_PLATE : CHEST[look as Painted].r;
  const x = (fx * e.w - e.ax) / e.ref,
    y = (e.ay - fy * e.h) / e.ref;
  if (temple) return { x, y, r };
  const m = eliteMove(look, p, st),
    up = y * m.sy * (1 - 0.1 * (p.down ?? 0));
  return { x: m.dx + x * m.sx + m.lean * up, y: m.lift + up, r };
}
/** Every cutout and line a painted giant can wear in its fight, the first needed first. */
export function wardrobe(look: BossLook): Array<[name: string, mode: ArtMode]> {
  const all = (name: string, modes: ArtMode[]) => modes.map((m): [string, ArtMode] => [name, m]);
  if (look === 'archbishop') return [...all('temple-1', ['foe', 'ready', 'tint', 'edge']), ...[2, 3, 4, 5].flatMap((i) => all(`temple-${i}`, ['foe', 'ready']))];
  const dog = hasArt(`${look}-dog`) ? all(`${look}-dog`, ['foe']) : [];
  return [...all(look, ['foe', 'ready', 'tint', 'edge']), ...dog, ...all(`${look}-windup`, ['ready']), ...all(`${look}-strike`, ['ready', 'foe', 'tint', 'edge']), ...all(`${look}-windup`, ['tint', 'edge'])];
}
/** Cut the giant's cutouts at density `u` before it is on stage, one a call (each takes some 40 ms). False: all done. */
export function warmBoss(look: BossLook, u: number, step: number): boolean {
  const doll = DOLLS[look];
  if (doll) {
    // (three limbs a call, in every line it can wear)
    const some = doll.rig.order.slice(step * 3, step * 3 + 3);
    for (const n of some) for (const m of ['foe', 'ready', 'edge', 'tint'] as const) limbCut(limbArt(doll.rig, n), u, m);
    return some.length > 0;
  }
  const w = wardrobe(look)[step];
  if (w) artSprite(w[0], u, w[1]);
  return !!w;
}
function elite(g: G, look: Painted, p: BossPose, u: number) {
  const d = p.dying;
  if (d > 2.4) return;
  const st = stanceOf(look, p);
  const spr = artSprite(st.name, u, lineOf(p, look))!;
  g.scale(p.facing === 1 ? 1 : -1, 1);
  if (d >= 0) {
    // cleaved on the diagonal: the top slides off and spins, the legs buckle
    for (const side of [1, -1] as const) {
      const half = artHalf(look, u, -0.55, spr.h / u / 2, side, false);
      if (!half) continue;
      const t = Math.min(d, 1.6);
      const up = side === 1;
      const x = (up ? 1.6 : 0.2) * u * t;
      const y = Math.min(up ? spr.h * 0.45 : 0, (up ? -2.5 : 0) * u * t + 7 * u * t * t * (up ? 1 : 0.15));
      g.save();
      g.translate(Math.round(half.px - half.ax + x), Math.round(half.py - half.ay + y));
      g.rotate((up ? 1 : 0.3) * Math.min(1.5, t * 2.2));
      g.globalAlpha = Math.max(0, 1 - Math.max(0, d - 1.8) / 0.6);
      g.drawImage(half.c, -Math.round(half.px), -Math.round(half.py));
      g.restore();
    }
    g.globalAlpha = 1;
    gibs(g, u, 0, -spr.h * 0.5, d, 31, 9, 2.6, 0.9, CHIPS[look], 0);
    return;
  }
  const second = p.phase === 'second';
  const fled = p.fled ?? -1;
  const br = Math.sin(p.t * (second ? 5 : 3)) * 0.5 + 0.5;
  const mv = eliteMove(look, p, st);
  // (its hound is in the standing picture; while it swings, the hound sits on at its heel)
  const dog = st.stance === 'idle' ? null : artSprite(`${look}-dog`, u, 'foe');
  if (dog) g.drawImage(dog.c, -dog.ax, -dog.ay);
  const sx = mv.sx - br * 0.015,
    sy = mv.sy + br * 0.025;
  let lean = mv.lean + (second ? 0.05 : 0);
  const down = p.down ?? 0;
  const hitDip = Math.max(p.hitS >= 0 && p.hitS < 0.4 ? 0.16 * (1 - p.hitS / 0.4) : 0, 0.34 * down);
  if (fled > 0) lean += Math.sin(fled * 8) * 0.1; // the limp
  // striding with the run: a heavy waddle on its leg clock
  if (p.gait !== undefined) lean += Math.sin(p.gait * Math.PI * 2) * 0.045 * Math.max(0.5, motion);
  const tremble = second && motion && Math.floor(p.t * 20) % 3 === 0 ? 1 : 0;
  g.translate(Math.round(mv.dx * u) + tremble, -Math.round(mv.lift * u));
  // knees buckle as the armor goes (lower body squashes)
  const legH = Math.round(spr.h * 0.3);
  const split = spr.h - legH;
  const buckle = (1 - p.armor) * 0.18 + (second ? 0.06 : 0) + hitDip;
  g.save();
  g.scale(sx, sy);
  g.transform(1, 0, -lean, 1, 0, 0);
  g.save();
  g.scale(1, 1 - buckle);
  g.drawImage(spr.c, 0, split, spr.w, legH, -spr.ax, -legH, spr.w, legH);
  g.restore();
  const sink = Math.round(legH * buckle);
  g.drawImage(spr.c, 0, 0, spr.w, split, -spr.ax, -spr.ay + sink, spr.w, split);
  // (cracks run over its chest, wherever the swing has put it)
  const nCr = Math.round((1 - p.armor) * 6),
    [cx, cy] = CHEST[look][st.stance];
  for (let i = 0; i < nCr; i++) crack(g, -spr.ax + spr.w * cx + (hash(i * 2.3 + look.length) - 0.5) * 0.6 * u, -spr.ay + sink + spr.h * cy + (hash(i * 4.1) - 0.7) * 0.6 * u, Math.round(0.24 * u), i * 13);
  g.restore();
  if (p.attack && down <= 0.3) {
    const f = GATHER[look][st.stance];
    gather(g, 0.32, p.attack.s, p.attack.wind, -spr.ax + spr.w * f[0] + lean * spr.h * (1 - f[1]), (-spr.ay + spr.h * f[1]) * sy, u);
  }
  gibs(g, u, 0, -spr.h * 0.55, p.hitS, 7 + look.length, 5, 2.6, 0.9, CHIPS[look], 0);
  if (motion && p.hitS >= 0 && p.hitS < 0.14) drawFx(g, 'sparks2', 0, -spr.h * 0.55, u, { scale: 0.45, angle: Math.PI, alpha: 1 - p.hitS / 0.14 });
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
  cracks: readonly [limb: string, x: number, y: number];
  lamps(at: Record<string, Placed>, a: { kind: string; s: number; wind: number }): Lamp[];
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
const DOLLS: Partial<Record<BossLook, Doll>> = {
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
};
const bodyOf = (p: BossPose): BodyIn => ({ ...p, second: p.phase === 'second', motion });
function limbed(g: G, look: BossLook, { rig, pose, chest, cracks, lamps }: Doll, p: BossPose, u: number) {
  const d = p.dying;
  if (d > 2.4) return;
  const at = pose(bodyOf(p)),
    k = u / rig.ref;
  g.scale(p.facing === 1 ? 1 : -1, 1);
  if (d >= 0) g.globalAlpha = Math.max(0, 1 - Math.max(0, d - 1.8) / 0.6);
  // (cracks run over its chest as its armour goes)
  const n = Math.round((1 - p.armor) * 6),
    [on, cx, cy] = cracks;
  drawLimbs(g, rig, at, u, d >= 0 ? 'plain' : lineOf(p, look), {
    [on]: (c: G) => {
      for (let i = 0; i < n; i++) crack(c, cx * k + (hash(i * 2.3) - 0.5) * 0.34 * u, cy * k + (hash(i * 4.1) - 0.8) * 0.3 * u, Math.round(0.2 * u), i * 13);
    },
  });
  g.globalAlpha = 1;
  const [x, y] = chest(at);
  if (d >= 0) return gibs(g, u, 0, y * k, d, 31, 9, 2.6, 0.9, CHIPS[look], 0);
  if (p.attack && (p.down ?? 0) <= 0.3) for (const [[lx, ly], size, wind] of lamps(at, p.attack)) gather(g, size, p.attack.s, wind, lx * k, ly * k, u);
  gibs(g, u, x * k, y * k, p.hitS, 7 + look.length, 5, 2.6, 0.9, CHIPS[look], 0);
  if (motion && p.hitS >= 0 && p.hitS < 0.14) drawFx(g, 'sparks2', x * k, y * k, u, { scale: 0.45, angle: Math.PI, alpha: 1 - p.hitS / 0.14 });
}

/** Before the art loads: a gold block so the fight still reads. */
function fallback(g: G, look: BossLook, pose: BossPose, u: number) {
  const big = look === 'archbishop';
  g.fillStyle = pose.hitS >= 0 && pose.hitS < 0.05 ? '#fff6e6' : '#b9832f';
  g.fillRect(Math.round(-u * (big ? 2 : 0.6)), Math.round(-u * (big ? 4 : 2.2)), Math.round(u * (big ? 4 : 1.2)), Math.round(u * (big ? 4 : 2.2)));
}
