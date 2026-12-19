// The run director (owner: Run): turns one sim snapshot + a render time into a RunFrame. It owns the level, the
// choreographer, foe placement and the camera, asks Blade's planner for the swings (strikes.ts), bends the hero's
// plan to meet victims on other tiers, and freezes the hero's clock on hitstop. Pure (no DOM): the renderer passes
// the clock, the motion scale and the play band. A jump in the clock (cold start, seek, resume) starts over.
import type { Kind, Pace, SetPieceId } from '../../sim/types';
import { RunCamera, type CamView } from './camera';
import { createChoreo, type Choreo } from './choreo';
import { createLevel, type LevelStage, type RunLevel } from './level';
import { createPlacer, standable, type Placed, type SimFoe } from './place';
import { freezeAt, planStrikes, deathAt, strikeOf, type StrikeFx } from './strikes';
import type { RunFrame, Strike } from './types';
import { nominalX, U, worldX } from './tune';
import { topAt } from './physics';

/** What the director reads from the sim snapshot (`State` satisfies it). */
export type DirState = {
  t: number;
  travel: number;
  velocity: number;
  enemies: readonly (SimFoe & { hit?: number; kind: Kind })[];
  fx: readonly (StrikeFx & { travel?: number })[];
  stage: { index: number; theme: SetPieceId; boss?: string | null };
  cue: { kind: Pace; on: boolean; moving: boolean };
};
export type DirOpts = {
  /** Real seconds since the last frame (clamped by the caller). */
  dt: number;
  motion: number;
  view: CamView;
  /** Juice shake in CSS px (already × motion). */
  shakeX?: number;
  shakeY?: number;
};
export type DirFrame = RunFrame & {
  foes: readonly Placed[];
  /** Zoom punch for the final blit (fraction). */
  punch: number;
  /** World-units shift between the sim's fractions and the world (overlays use it too). */
  drift: number;
  /** Where the boss stands (boss stages). */
  boss?: { x: number; y: number };
};

/** How wild the traversal gets for each pace: recovery flows, work blocks fly. */
export const INTENSITY: Record<Pace, number> = {
  easy: 0.15,
  warm: 0.15,
  float: 0.15,
  vo2off: 0.15,
  under: 0.2,
  tempo: 0.5,
  grind: 0.5,
  ramp: 0.6,
  pyramid: 0.6,
  spin: 0.7,
  threshold: 0.8,
  over: 0.9,
  vo2on: 1,
  sprint: 1,
};
/** Screen fraction the boss stands at (the old overlays' BOSS). */
const BOSS_Q = 0.81;
const SEED = 0x51ce;

export interface Director {
  frame(s: DirState, t: number, o: DirOpts): DirFrame;
  readonly level: RunLevel;
  readonly choreo: Choreo;
  reset(): void;
}

export function createDirector(seed = SEED): Director {
  let level: RunLevel = createLevel(seed, [{ index: 0, theme: 'bellyard' }]);
  let choreo = createChoreo(level);
  const placer = createPlacer();
  const camera = new RunCamera();
  let lastT = -Infinity;
  let holdAcc = 0;
  let pt = 0;
  let drift = 0;
  let stageIndex = -1;
  let lastFx = -1;
  let foes: Placed[] = [];
  const attacked = new Set<number>();
  let lastStrikes: readonly Strike[] = [];
  let bossY = NaN;
  let cold = true;

  const stageOf = (s: DirState): LevelStage => ({ index: s.stage.index, theme: s.stage.theme, ...(s.stage.boss ? { boss: s.stage.boss } : {}) });

  function start(s: DirState, t: number) {
    level = createLevel(seed, [stageOf(s)]);
    choreo = createChoreo(level);
    placer.reset();
    camera.reset();
    attacked.clear();
    holdAcc = 0;
    pt = t;
    drift = 0;
    stageIndex = s.stage.index;
    lastFx = s.fx.length ? s.fx[s.fx.length - 1].id : -1;
    foes = [];
    lastStrikes = [];
    bossY = NaN;
    choreo.reset(t, nominalX(s.travel), s.cue.moving ? s.velocity * U : 0);
    cold = false;
  }

  return {
    get level() {
      return level;
    },
    get choreo() {
      return choreo;
    },
    reset() {
      cold = true;
    },
    frame(s, t, o) {
      if (cold || t < lastT - 0.05 || t - lastT > 0.5) start(s, t);
      const dt = Math.max(0, Math.min(0.1, t - lastT));
      lastT = t;
      if (s.stage.index !== stageIndex) {
        stageIndex = s.stage.index;
        level.enterStage(stageOf(s));
      }
      const nominal = nominalX(s.travel);
      const speed = s.cue.moving ? Math.max(0, s.velocity * U) : 0;
      const intensity = (INTENSITY[s.cue.kind] ?? 0.4) * (s.cue.on ? 1 : 0.75);
      // Hitstop: the hero's clock stops on contact (the sim never pauses; the choreographer catches up).
      const hold = freezeAt(lastStrikes, t, o.motion);
      if (hold.hero > 0) holdAcc += dt;
      pt = Math.max(pt, t - holdAcc);
      const live = foes.filter((f) => f.reaction !== 'dead');
      const hero = choreo.step(pt, {
        nominal,
        speed,
        intensity,
        foes: live.map((f) => ({ x: f.x, y: f.y })),
      });
      drift += (hero.x - nominal - drift) * (1 - Math.exp(-1.4 * dt));
      // Thrown back by a foe that got through.
      for (const f of s.fx) {
        if (f.id <= lastFx) continue;
        if (f.kind === 'knock') choreo.knock();
      }
      if (s.fx.length) lastFx = Math.max(lastFx, s.fx[s.fx.length - 1].id);
      // Swings (Blade's planner) and the plan bent to meet victims on other tiers.
      const strikes = planStrikes(s, t, hero, foes);
      lastStrikes = strikes;
      for (const st of strikes) {
        if (attacked.has(st.id) || st.contactAt < t) continue;
        attacked.add(st.id);
        const v = foes.find((f) => st.victims.includes(f.id) && f.reaction !== 'dead');
        if (v) choreo.attack(st.id, st.contactAt - holdAcc, v.x, v.y, st.weight);
      }
      if (attacked.size > 64) for (const id of attacked) if (!strikes.some((st) => st.id === id)) attacked.delete(id);
      const viewW = o.view.w / Math.max(1, camera.u * o.view.px || 1);
      foes = placer.place(
        {
          t,
          dt,
          travel: s.travel,
          drift,
          enemies: s.enemies,
          hero,
          predict: (at) => choreo.predict(at - holdAcc),
          deathAt,
          strikeOf: (id) => strikeOf(id) as Strike | undefined,
          viewRight: camera.x + viewW / 2,
        },
        level,
      );
      let boss: DirFrame['boss'];
      if (s.stage.boss) {
        // The boss is a giant: it stands on the lowest ground near its x that is not far below the hero's tier.
        const bx = worldX(s.travel, BOSS_Q) + drift;
        let ty = -Infinity;
        for (const dx of [-3, -1.5, 0, 1.5, 3])
          for (const q of standable(level, bx + dx)) {
            const y = topAt(q, bx + dx);
            if (y >= hero.y - 3.6 && (ty === -Infinity || y < ty)) ty = y;
          }
        if (ty === -Infinity) ty = hero.y;
        bossY = Number.isFinite(bossY) ? bossY + (ty - bossY) * (1 - Math.exp(-3 * dt)) : ty;
        boss = { x: bx, y: bossY };
      } else bossY = NaN;
      const land = hero.grounded ? null : choreo.landing();
      let punch = 0;
      for (const st of strikes) {
        const since = t - st.contactAt;
        if (since >= 0 && since < 0.45 && st.weight >= 2) punch = Math.max(punch, 0.035 * (st.weight - 1) * Math.exp(-9 * since));
      }
      punch *= Math.max(0, Math.min(1, o.motion));
      const camera_ = camera.update(
        { dt, hero, landing: land, speed, foes, shakeX: o.shakeX ?? 0, shakeY: o.shakeY ?? 0, punch, boss: boss?.x },
        o.view,
      );
      // Keep the level's cache bounded.
      level.prune(hero.x - 40);
      const { punch: _p, ...cam } = camera_;
      void _p;
      return {
        t,
        level,
        hero,
        strikes,
        foes,
        camera: cam,
        speed: Math.max(0, Math.min(1, speed / 14)),
        freeze: freezeAt(strikes, t, o.motion).foe,
        punch,
        drift,
        ...(boss ? { boss } : {}),
      };
    },
  };
}
