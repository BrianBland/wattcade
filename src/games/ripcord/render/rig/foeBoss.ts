// RIPCORD v4 Bestiary: bosses in the pixel stage. The boss id `archbishop` is the War Temple (foeTemple.ts: a walking
// cult tower that stomps, fires a cannon barrage, kneels on cracked legs and bares its heart). Elites (cut from the
// rider's Midjourney lineup: the Kennelmaster, `market-saint` = the Broker, `foundry-abbot` = the Foreman,
// `ossuary-queen` = the Scrap Queen) breathe, crack, buckle, recoil and attack on a telegraphed lunge, and are cleaved
// like the commons. Drawn at the origin (feet), `u` art px per unit.
import { hash } from '../art';
import type { BossView } from '../../sim/boss';
import { hasArt, type ArtMode } from './foeArt';
import { drawFx } from './fxAtlas';
import { artHalf, artSprite } from './foeSprites';
import { BossGait } from './foeBossWarp';
import { gibs, smooth, star } from './temple';
import { drawTemple, onClock, setTempleMotion } from './foeTemple';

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
  /** v8: beaten down, 0..1 (an elite sags onto its legs, head low; the War Temple kneels through `slump`). */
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
    slump: v.slump,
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
const hitMode = (p: BossPose, key: string) => bossHitMode(p, motion, tintFrames(key, p.hitS));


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
/** An elite's telegraphed blow: a 0.6 s wind-up (reared back, crouched, its flavour glowing), a 0.45 s lunge, then
 *  recovery. Runs from the sim's attack event (structural `attack`). */
const ELITE_ATTACK = { wind: 0.6, act: 0.45 } as const;
export function eliteAttackS(p: Pick<BossPose, 'attack'>): number {
  if (!p.attack) return -1;
  const s = onClock(p.attack, ELITE_ATTACK.wind);
  return s >= 0 && s < ELITE_ATTACK.wind + ELITE_ATTACK.act ? s : -1;
}
/** Where each elite's flavour fires (fractions of its sprite, facing +x). */
const FLAVOUR: Record<string, readonly [number, number]> = {
  kennelmaster: [0.3, 0.04], // the barbed whip cracks overhead
  'market-saint': [0.78, 0.1], // the Broker's blade tray fires
  'foundry-abbot': [0.56, 0.62], // the furnace belly
  'ossuary-queen': [0.82, 0.97], // the throne's front limbs slam
};
function eliteFlavour(g: G, look: BossLook, s: number, x: number, y: number, u: number) {
  const W = ELITE_ATTACK.wind;
  const a = s - W;
  if (look === 'foundry-abbot') {
    // the furnace flares through the wind-up and belches on the blow
    const k = a < 0 ? s / W : Math.max(0, 1 - a / ELITE_ATTACK.act);
    const r = Math.round(u * (0.12 + k * 0.16));
    g.fillStyle = k > 0.7 ? '#fff2c0' : '#ffb040';
    for (let dy = -r; dy <= r; dy++) {
      const w = Math.round(Math.sqrt(r * r - dy * dy) * 0.7);
      if ((dy + Math.floor(s * 30)) % 2 && k < 0.5) continue;
      g.fillRect(Math.round(x - w), Math.round(y + dy), w * 2 + 1, 1);
    }
    if (a >= 0 && a < 0.3) drawFx(g, 'dust1', x + u * (0.3 + a * 2), y, u, { scale: 0.35 + a * 1.5, alpha: 1 - a / 0.3 });
    return;
  }
  if (a < 0) {
    // the telegraph: a ticking glint where the blow comes from, faster as it nears
    if (Math.floor(s * (6 + s * 14)) % 2 === 0) star(g, x, y, Math.max(1, Math.round(u * 0.05)), '#ffd576', 1, '#ffd576');
    return;
  }
  if (look === 'market-saint') {
    // two blades loosed off the holo tray: a flash and a tracer each
    for (const at of [0, 0.18]) {
      const q = a - at;
      if (q < 0 || q > 0.12) continue;
      star(g, x, y, Math.round(u * 0.14 * (1 - q / 0.12)) + 1, '#ffd576', 1, '#ffd576');
      g.fillStyle = '#ffe9b0';
      g.fillRect(Math.round(x + u * (0.3 + q * 30)), Math.round(y), Math.round(u * 0.5), 1);
    }
  } else if (a < 0.25) {
    drawFx(g, look === 'ossuary-queen' ? 'dust2' : 'sparks2', x, y, u, { scale: 0.45 + a * 2, pivot: look === 'ossuary-queen' ? 'b' : 'c', angle: 0, alpha: 1 - a / 0.25 });
  }
}
function elite(g: G, look: BossLook, p: BossPose, u: number) {
  const d = p.dying;
  if (d > 2.4) return;
  const spr = artSprite(look, u, hitMode(p, look))!;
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
  let sx = 1 - br * 0.015,
    sy = 1 + br * 0.025,
    lean = second ? 0.06 : 0,
    dx = 0;
  let hitDip = 0;
  if (p.hitS >= 0 && p.hitS < 0.4) {
    // staggered: snapped back, squashed, knees dipping
    const k = 1 - p.hitS / 0.4;
    lean -= 0.36 * k * k;
    sx += 0.1 * k * k;
    sy -= 0.1 * k * k;
    dx = -Math.round(k * k * 0.22 * u);
    hitDip = 0.16 * k;
  }
  if (fled > 0) lean += Math.sin(fled * 8) * 0.1; // the limp
  const down = p.down ?? 0;
  if (down > 0) {
    lean += 0.2 * down;
    hitDip = Math.max(hitDip, 0.34 * down);
  }
  const as = fled > 0 || down > 0.3 || p.hitS >= 0 && p.hitS < 0.4 ? -1 : eliteAttackS(p);
  if (as >= 0) {
    const m = Math.max(0.4, motion);
    if (as < ELITE_ATTACK.wind) {
      // wind-up: rear back and crouch in three held steps
      const k = Math.min(1, Math.floor((as / ELITE_ATTACK.wind) * 3 + 1) / 3);
      lean -= 0.14 * k * m;
      sy -= 0.05 * k;
      sx += 0.03 * k;
      dx -= Math.round(u * 0.12 * k * m);
    } else {
      // the blow: snap forward (lunge, lean, stretch), then ease back
      const a = (as - ELITE_ATTACK.wind) / ELITE_ATTACK.act;
      const k = a < 0.25 ? a / 0.25 : 1 - smooth((a - 0.25) / 0.75);
      lean += 0.22 * k * m;
      sy += 0.04 * k;
      sx -= 0.02 * k;
      dx += Math.round(u * 0.45 * k * m);
    }
  }
  // striding with the run: a heavy waddle on its leg clock
  if (p.gait !== undefined) lean += Math.sin(p.gait * Math.PI * 2) * 0.045 * Math.max(0.5, motion);
  const tremble = second && motion && Math.floor(p.t * 20) % 3 === 0 ? 1 : 0;
  g.translate(dx + tremble, 0);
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
  if (as >= 0) {
    const f = FLAVOUR[look];
    eliteFlavour(g, look, as, -spr.ax + spr.w * f[0] + lean * spr.h * (1 - f[1]), -spr.ay + spr.h * f[1], u);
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
