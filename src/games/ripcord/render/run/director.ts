// The run director (owner: Run): turns one sim snapshot + a render time into a RunFrame. It owns the level, the
// choreographer, foe placement and the camera, asks Blade's planner for the swings (strikes.ts), bends the hero's
// plan to meet victims on other tiers, and freezes the hero's clock on hitstop. Pure (no DOM): the renderer passes
// the clock, the motion scale and the play band. A jump in the clock (cold start, seek, resume) starts over.
import type { Kind, Pace, SetPieceId } from '../../sim/types';
import { RunCamera, type CamView } from './camera';
import { createChoreo, type Choreo } from './choreo';
import { barrierFor, crashKick, createCrash, type CrashView } from './crash';
import { createLevel, type LevelStage, type RunLevel } from './level';
import { createPlacer, standable, type Placed, type SimFoe } from './place';
import { freezeAt, planStrikes, deathAt, strikeOf, type StrikeFx } from './strikes';
import type { RunFrame, Strike } from './types';
import { BOSS_GAP, LOOK_S, nominalX, U } from './tune';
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
  /** Deaths the blade doesn't present (Rite: Rip and sacrifice victims die on its beat). */
  deathAt?: (id: number) => number | undefined;
};
export type DirFrame = RunFrame & {
  foes: readonly Placed[];
  /** Zoom punch for the final blit (fraction). */
  punch: number;
  /** World-units shift between the sim's fractions and the world (overlays use it too). */
  drift: number;
  /** Where the boss stands (boss stages). */
  boss?: { x: number; y: number };
  /** The barrier the hero crashes through into the next district (`run/crash.ts`). */
  crash?: CrashView;
  /** The show clock: render time with every hitstop taken out (the painter's flames, rain and drift run on it, so
   *  the whole world holds on a heavy contact). */
  show: number;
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
/** It shuffles to keep that gap at most this fast (u/s) beyond the run's own speed: a giant does not glide. */
const BOSS_V = 2.2;
/** A boss's body for framing (u): the Archbishop's cutout is 4.6 × 4.3, the elites about 1.7 × 2.5. */
const bossBox = (id: string) => (id === 'archbishop' ? { w: 4.6, h: 4.3 } : { w: 1.8, h: 2.5 });
/** Heavy contacts plant the hero: his run slows to this share of its speed around the contact. */
const PLANT = 0.3;
const PLANT_IN = 0.07,
  PLANT_OUT = 0.2;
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
  let bossY = NaN,
    bossX = NaN;
  let cold = true;
  let show = 0;
  const crash = createCrash();
  let crashHold = 0,
    armFor: LevelStage | null = null;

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
    bossX = NaN;
    show = t;
    crash.clear();
    crashHold = 0;
    armFor = null;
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
        armFor = stageOf(s);
      }
      const nominal = nominalX(s.travel);
      const speed = s.cue.moving ? Math.max(0, s.velocity * U) : 0;
      const intensity = (INTENSITY[s.cue.kind] ?? 0.4) * (s.cue.on ? 1 : 0.75);
      // Hitstop: on a contact the whole presentation holds for the attacker's hold (camera, parallax, hero, foes, the
      // painter's clock, the gore world: frame.freeze); the victim's own flash holds longer. The sim never pauses;
      // the choreographer's clock just runs behind it by the holds so far.
      crashHold = Math.max(0, crashHold - dt);
      const frozen = freezeAt(lastStrikes, t, o.motion).world > 0 || crashHold > 0;
      if (frozen) holdAcc += dt;
      else show += dt;
      pt = Math.max(pt, t - holdAcc);
      const live = foes.filter((f) => f.reaction !== 'dead');
      // Heavy contacts plant the stance: the run slows into the blow and picks up after it.
      let plant = 1;
      for (const st of lastStrikes) {
        if (st.weight < 2) continue;
        const since = t - st.contactAt;
        if (since < -PLANT_IN || since > PLANT_OUT) continue;
        const k = since < 0 ? 1 + since / PLANT_IN : 1 - since / PLANT_OUT;
        plant = Math.min(plant, 1 - (1 - PLANT) * Math.max(0, Math.min(1, k)));
      }
      const hero = choreo.step(pt, {
        nominal,
        speed,
        intensity,
        foes: live.map((f) => ({ x: f.x, y: f.y })),
        plant,
      });
      if (!frozen) drift += (hero.x - nominal - drift) * (1 - Math.exp(-1.4 * dt));
      // A new stage: a barrier across the route where its first room begins, smashed when the hero gets there.
      if (armFor) {
        const b = barrierFor(level, seed, armFor.index, armFor.theme, hero.x);
        if (b) {
          crash.arm(b);
          armFor = null;
        }
      }
      crashHold = Math.max(crashHold, crash.step(hero, show, o.motion));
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
          nominal: nominal + drift,
          frozen,
          enemies: s.enemies,
          hero,
          predict: (at) => choreo.predict(at - holdAcc),
          deathAt: (id) => deathAt(id) ?? o.deathAt?.(id),
          strikeOf: (id) => strikeOf(id) as Strike | undefined,
          viewRight: camera.x + viewW / 2,
        },
        level,
      );
      let boss: DirFrame['boss'];
      if (s.stage.boss) {
        // The boss is a giant a few strides ahead of the hero, never on top of him; it stands on the lowest ground
        // near its x that is not far below the hero's tier.
        const half = bossBox(s.stage.boss).w / 2;
        const want = Math.max(nominal + drift + half + BOSS_GAP, hero.x + half + 1.1);
        // It strides along with the run (the sim keeps it level with the rider) and shuffles to hold the gap.
        if (Number.isFinite(bossX)) {
          bossX += speed * dt;
          bossX += Math.max(-BOSS_V * dt, Math.min(BOSS_V * dt, want - bossX));
        } else bossX = want;
        const bx = bossX;
        let ty = -Infinity;
        for (const dx of [-3, -1.5, 0, 1.5, 3])
          for (const q of standable(level, bx + dx)) {
            const y = topAt(q, bx + dx);
            if (y >= hero.y - 3.6 && (ty === -Infinity || y < ty)) ty = y;
          }
        if (ty === -Infinity) ty = hero.y;
        bossY = Number.isFinite(bossY) ? bossY + (ty - bossY) * (1 - Math.exp(-3 * dt)) : ty;
        boss = { x: bx, y: bossY };
      } else bossY = bossX = NaN;
      const land = hero.grounded ? null : choreo.landing();
      // The next swing's victim (still alive) and where the plan puts the hero in half a second, for the framing.
      let target: { x: number; y: number } | undefined;
      for (const st of strikes) {
        if (st.contactAt < t) continue;
        const v = foes.find((f) => st.victims.includes(f.id) && f.reaction !== 'dead');
        if (v) {
          target = { x: v.x, y: v.y };
          break;
        }
      }
      const ahead = choreo.predict(pt + LOOK_S);
      let punch = 0;
      for (const st of strikes) {
        const since = t - st.contactAt;
        if (since >= 0 && since < 0.45 && st.weight >= 2) punch = Math.max(punch, 0.035 * (st.weight - 1) * Math.exp(-9 * since));
      }
      punch *= Math.max(0, Math.min(1, o.motion));
      const camera_ = camera.update(
        {
          dt,
          hero,
          landing: land,
          ahead,
          target,
          speed,
          foes,
          shakeX: (o.shakeX ?? 0) + crashKick(crash.view, show, o.motion),
          shakeY: (o.shakeY ?? 0) + 0.6 * Math.abs(crashKick(crash.view, show, o.motion)),
          punch,
          frozen,
          ...(boss && s.stage.boss ? { boss: { ...boss, ...bossBox(s.stage.boss) } } : {}),
        },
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
        freeze: Math.max(freezeAt(strikes, t, o.motion).world, crashHold),
        punch,
        drift,
        show,
        ...(boss ? { boss } : {}),
        ...(crash.view ? { crash: crash.view } : {}),
      };
    },
  };
}
