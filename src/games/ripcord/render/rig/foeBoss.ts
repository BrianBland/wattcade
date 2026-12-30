// RIPCORD v4 Bestiary: bosses in the pixel stage. The boss id `archbishop` is the War Temple (foeTemple.ts: a walking
// cult tower that stomps, fires a cannon barrage, kneels on cracked legs and bares its heart). Elites (cut from the
// rider's Midjourney lineup: the Kennelmaster, `market-saint` = the Broker, `foundry-abbot` = the Foreman,
// `ossuary-queen` = the Scrap Queen) breathe, crack, buckle, recoil and attack on a telegraphed lunge, and are cleaved
// like the commons. Drawn at the origin (feet), `u` art px per unit.
import { hash } from '../art';
import type { BossView } from '../../sim/boss';
import { artEntry, hasArt, type ArtMode } from './foeArt';
import { drawFx } from './fxAtlas';
import { artHalf, artSprite } from './foeSprites';
import { blowMove, type BossMove } from './bossMoves';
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
  if (!hasArt(look === 'archbishop' ? 'temple-1' : look)) return fallback(g, look, pose, u);
  g.save();
  const m = g.getTransform();
  if (m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1) g.setTransform(1, 0, 0, 1, Math.round(m.e), Math.round(m.f));
  g.imageSmoothingEnabled = false;
  if (look === 'archbishop') drawTemple(g, pose, u);
  else elite(g, look, pose, u);
  g.restore();
}

// ---------- elites ----------
const CHIPS: Record<string, string[]> = {
  kennelmaster: ['plate1', 'spring0', 'gear0', 'cable2'],
  'ossuary-queen': ['hand0', 'hand1', 'skull0', 'servo0'],
  'foundry-abbot': ['plate3', 'gear4', 'spring2', 'plate5'],
  'market-saint': ['board1', 'plate0', 'lens1', 'cable0'],
};
/** Where each elite's blow gathers (fractions of its sprite, facing +x): the light that swells there as it winds up. */
const GATHER: Record<string, readonly [number, number]> = {
  kennelmaster: [0.3, 0.04], // the whip hand
  'market-saint': [0.78, 0.1], // the Broker's blade tray
  'foundry-abbot': [0.56, 0.62], // the furnace belly
  'ossuary-queen': [0.82, 0.97], // the throne's front limbs
};
/** The blow gathering: a hot light swelling to the moment it lands, then going out with it. */
function gather(g: G, look: BossLook, a: NonNullable<BossPose['attack']>, x: number, y: number, u: number) {
  const k = a.s < a.wind ? smooth(a.s / a.wind) : Math.max(0, 1 - (a.s - a.wind) / 0.3);
  if (k <= 0) return;
  const r = u * (look === 'foundry-abbot' ? 0.5 : 0.32) * (0.35 + 0.65 * k);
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
function eliteMove(p: BossPose): BossMove {
  const down = p.down ?? 0,
    m = Math.max(0.4, motion);
  const swinging = !!p.attack && !((p.fled ?? -1) > 0) && down <= 0.3;
  const v = { ...(swinging ? blowMove(p.attack!.kind, p.attack!.s, p.attack!.wind, m) : blowMove('', -1, 1)) };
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
const CHEST: Record<BossLook, readonly [x: number, y: number, r: number]> = {
  kennelmaster: [0.64, 0.3, 0.3],
  'market-saint': [0.63, 0.4, 0.3],
  'foundry-abbot': [0.6, 0.44, 0.34],
  'ossuary-queen': [0.44, 0.76, 0.32],
  archbishop: [0.5, 0.44, 0.46],
};
/** Where the plate it wears is now, off its feet (own units: ahead of it, up), and its radius. */
export function chestOf(look: BossLook, p: BossPose): { x: number; y: number; r: number } | null {
  const temple = look === 'archbishop';
  const e = artEntry(temple ? `temple-${templeState(p)}` : look);
  if (!e) return null;
  const [fx, fy, r] = CHEST[look];
  const x = (fx * e.w - e.ax) / e.ref,
    y = (e.ay - fy * e.h) / e.ref;
  if (temple) return { x, y, r };
  const m = eliteMove(p),
    up = y * m.sy * (1 - 0.1 * (p.down ?? 0));
  return { x: m.dx + x * m.sx + m.lean * up, y: m.lift + up, r };
}
/** Cut the giant's cutout at density `u` before it is on stage, a look a call (its first drawing takes some 40 ms). */
export function warmBoss(look: BossLook, u: number, step: number): void {
  const mode = (['foe', 'ready', 'tint', 'edge'] as const)[step];
  if (mode) artSprite(look === 'archbishop' ? 'temple-1' : look, u, mode);
}
function elite(g: G, look: BossLook, p: BossPose, u: number) {
  const d = p.dying;
  if (d > 2.4) return;
  const spr = artSprite(look, u, lineOf(p, look))!;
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
  const mv = eliteMove(p);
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
  const nCr = Math.round((1 - p.armor) * 6);
  for (let i = 0; i < nCr; i++) crack(g, -spr.ax + spr.w * (0.25 + hash(i * 2.3 + look.length) * 0.5), -spr.ay + sink + spr.h * (0.2 + hash(i * 4.1) * 0.35), Math.round(spr.h * 0.1), i * 13);
  g.restore();
  if (p.attack && down <= 0.3) {
    const f = GATHER[look];
    gather(g, look, p.attack, -spr.ax + spr.w * f[0] + lean * spr.h * (1 - f[1]), (-spr.ay + spr.h * f[1]) * sy, u);
  }
  gibs(g, u, 0, -spr.h * 0.55, p.hitS, 7 + look.length, 5, 2.6, 0.9, CHIPS[look], 0);
  if (motion && p.hitS >= 0 && p.hitS < 0.14) drawFx(g, 'sparks2', 0, -spr.h * 0.55, u, { scale: 0.45, angle: Math.PI, alpha: 1 - p.hitS / 0.14 });
}

/** Before the art loads: a gold block so the fight still reads. */
function fallback(g: G, look: BossLook, pose: BossPose, u: number) {
  const big = look === 'archbishop';
  g.fillStyle = pose.hitS >= 0 && pose.hitS < 0.05 ? '#fff6e6' : '#b9832f';
  g.fillRect(Math.round(-u * (big ? 2 : 0.6)), Math.round(-u * (big ? 4 : 2.2)), Math.round(u * (big ? 4 : 1.2)), Math.round(u * (big ? 4 : 2.2)));
}
