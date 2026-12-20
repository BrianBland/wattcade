import { makeRng } from '../../../core/rng';
import { RECOVERY } from './archetypes';
import type { Course, Pace, Soul } from './types';

// Stakes (v4): health, the hanged death and the district blinds. Pure: no ctx, no DOM, no load.
// Health drains only when a hostile reaches the hero on a work segment, outside the ride's settle
// grace, while he is moving; it refills on cue. At zero he is hanged: the run ends (game.ts wipes
// the build and deals a fresh hand) while the ride, the world and the trainer carry on.
// Each district has a blind: a damage toll its foes must take before the district ends. A ward can
// cancel one soul's damage or count it double. Missing the toll hangs the hero too.

export type Ward = { soul: Soul; rule: 'cancel' | 'double' };
export type BlindState = 'open' | 'cleared' | 'failed';
export type Blind = {
  district: number;
  name: string;
  toll: number;
  dealt: number;
  ward: Ward | null;
  endsAt: number;
  state: BlindState;
};
export type Dying = { at: number; cause: 'health' | 'blind'; until: number };
/** snapshot.stakes (seam, snapshotFormat 6). */
export type StakesView = {
  health: number;
  hurtAt: number;
  healAt: number;
  run: number;
  deaths: number;
  /** Blinds cleared this ride (every run). */
  cleared: number;
  dying: Dying | null;
  blind: Blind | null;
};
export type StakesEvent =
  | { type: 'hurt'; amount: number; why: string }
  | { type: 'death'; cause: Dying['cause'] }
  | { type: 'respawn'; run: number }
  | { type: 'blind-cleared'; district: number; name: string }
  | { type: 'blind-failed'; district: number; name: string; hanged: boolean };

/** A blind as planned before the ride: its place in the order, where its district starts and ends, its ward.
 *  The toll is set from tunables when the blind opens (live tuning applies at the next blind). */
export type BlindPlan = { district: number; name: string; order: number; last: boolean; start: number; endsAt: number; ward: Ward | null };
export type BlindOpts = {
  /** Chance a blind from `wardFrom` on carries a ward. */
  wardChance: number;
  wardFrom: number;
  souls: readonly Soul[];
  /** Player-facing name for a district (course.ts theme map). */
  name(district: number): string;
  /** Districts that get no blind (the cooldown at daybreak). */
  skip?(district: number): boolean;
};

/**
 * One blind per district, in order. Wards come from their own rng fork (`seed ^ 0x5eed`), so the
 * course's own draws never move. Single-district courses (the 12-minute cathedral) get none.
 */
export function planBlinds(course: Course, seed: number, o: BlindOpts): BlindPlan[] {
  const spans = new Map<number, { start: number; end: number }>();
  for (const s of course.stages) {
    const span = spans.get(s.district);
    if (span) span.end = s.start + s.len;
    else spans.set(s.district, { start: s.start, end: s.start + s.len });
  }
  if (spans.size < 2) return [];
  const rng = makeRng((seed ^ 0x5eed) >>> 0);
  const list = [...spans].filter(([d]) => !o.skip?.(d));
  return list.map(([district, { start, end }], i) => {
    // Always two draws, so a tunable change never shifts the next blind's ward.
    const roll = rng(),
      pick = rng();
    let ward: Ward | null = null;
    if (i >= o.wardFrom && roll < o.wardChance) {
      const k = Math.floor(pick * o.souls.length * 2);
      ward = { soul: o.souls[k % o.souls.length], rule: k < o.souls.length ? 'cancel' : 'double' };
    }
    return { district, name: o.name(district), order: i, last: i === list.length - 1, start, endsAt: end, ward };
  });
}

/** What hurt the hero, or dealt damage: a soul, the blade, a finisher. */
export type Source = Soul | 'blade' | 'rip' | 'sacrifice';
export type StakesNum = (k: string, d: number, lo: number, hi: number, step: number, desc?: string) => () => number;
/** One frame of the ride the stakes judge: only the cue state, never raw watts (ERG + Grade parity). */
export type StakesFrame = {
  t: number;
  dt: number;
  moving: boolean;
  on: boolean;
  settling: boolean;
  pace: Pace;
};

export function createStakes(num: StakesNum, plans: readonly BlindPlan[]) {
  const hitHurt = num('hurtPerHit', 0.03, 0, 0.5, 0.005, 'Health a foe takes when it reaches the hero on a work segment'),
    armorMult = num('hurtArmorMult', 1.5, 1, 3, 0.1, 'Armored foes hit this much harder'),
    gapS = num('hurtGapS', 3, 0, 6, 0.1, 'Seconds after a hit when the hero cannot be hurt again'),
    rampS = num('hurtRampS', 20, 0, 60, 1, 'Seconds off cue before a hit deals its full damage'),
    floor = num('hurtFloor', 0.2, 0, 1, 0.05, 'Share of a hit dealt just after slipping off cue'),
    regen = num('regenPerS', 0.02, 0, 0.1, 0.005, 'Health per second regained on cue'),
    dyingS = num('dyingS', 2.4, 1, 5, 0.1, 'The hanged beat: seconds before the new run starts'),
    graceS = num('respawnGraceS', 4, 0, 10, 0.5, 'Seconds after a respawn when the hero cannot be hurt'),
    movingShare = num('blindMovingShare', 0.5, 0, 1, 0.05, 'A failed blind hangs only a rider who moved this share of the district');
  const perS = num('blindTollPerS', 2.2, 0, 10, 0.05, 'Blind toll per second of district time at the first blind'),
    ramp = num('blindRamp', 0, 0, 0.5, 0.01, 'Each later blind asks this much more per second'),
    finale = num('blindFinale', 1.68, 1, 3, 0.01, 'The last blind (the War Temple) asks this much more again');
  const hitCap = num('blindHitCap', 6, 1, 100, 1, 'Most toll one hit can pay (overkill counts up to this)');
  const tollOf = (p: BlindPlan) => Math.round((p.endsAt - p.start) * perS() * (1 + ramp() * p.order) * (p.last ? finale() : 1));

  let health = 1,
    hurtAt = -1,
    healAt = -1,
    run = 1,
    deaths = 0,
    cleared = 0,
    failed = 0,
    safeUntil = -Infinity,
    offS = 0,
    dying: Dying | null = null;
  let frame: StakesFrame = { t: 0, dt: 0, moving: false, on: false, settling: true, pace: 'easy' };
  /** Live blinds in district order; `full` is the planned toll before any proration. */
  const blinds = plans.map((p) => ({ ...p, full: 0, toll: 0, dealt: 0, state: 'open' as BlindState, moved: 0, seen: 0 }));
  let index = 0;
  const queue: StakesEvent[] = [];

  const current = (t: number) => {
    while (index < blinds.length && t >= blinds[index].endsAt - 1e-9 && blinds[index].state !== 'open') index++;
    const b = blinds[index];
    return b && t + 1e-9 >= b.start ? b : null;
  };
  /** The fairness gates: moving, on a work segment, outside the settle grace, not hanged or just respawned. */
  const exposed = () => frame.moving && !frame.settling && !RECOVERY.has(frame.pace) && !dying && frame.t >= safeUntil;

  function die(cause: Dying['cause']) {
    if (dying) return;
    dying = { at: frame.t, cause, until: frame.t + dyingS() };
    health = 0;
    deaths++;
    queue.push({ type: 'death', cause });
  }
  function lose(n: number, why: string) {
    if (n <= 0 || !exposed()) return;
    health = Math.max(0, health - n);
    hurtAt = frame.t;
    queue.push({ type: 'hurt', amount: n, why });
    if (health <= 1e-9) die('health');
  }

  return {
    /** Start a frame: regen on cue, the respawn after the hanged beat, a blind failing at its district's end. */
    tick(f: StakesFrame) {
      frame = f;
      const { t } = f;
      if (dying && t >= dying.until - 1e-9) {
        dying = null;
        health = 1;
        healAt = t;
        run++;
        safeUntil = t + graceS();
        // A blind interrupted by a death asks only for the time that is left of it.
        const b = current(t);
        if (b && b.state === 'open' && b.full) {
          b.toll = Math.round(b.full * Math.max(0, Math.min(1, (b.endsAt - t) / (b.endsAt - b.start))));
          b.dealt = 0;
        }
        queue.push({ type: 'respawn', run });
      }
      // Off cue the hero degrades: the longer he has been off it, the harder a hit lands.
      if (f.on || f.settling) offS = 0;
      else if (f.moving) offS += f.dt;
      if (!dying && f.moving && f.on && health < 1) {
        health = Math.min(1, health + regen() * f.dt);
        if (health >= 1) healAt = t;
      }
      for (const b of blinds) {
        if (b.state !== 'open' || t + 1e-9 < b.start) continue;
        if (!b.full) b.full = b.toll = Math.max(1, tollOf(b));
        if (t < b.endsAt - 1e-9) {
          b.seen += f.dt;
          if (f.moving) b.moved += f.dt;
          continue;
        }
        b.state = 'failed';
        failed++;
        // Idle riders, and riders who stopped for most of it, are never hanged.
        const hanged = !dying && b.seen > 0 && b.moved >= movingShare() * b.seen;
        queue.push({ type: 'blind-failed', district: b.district, name: b.name, hanged });
        if (hanged) die('blind');
      }
    },
    /** Events since the last drain, in order. */
    drain(): StakesEvent[] {
      return queue.splice(0);
    },
    /** A hostile reached the hero (combat's threat check). */
    hit(armored: boolean) {
      if (hurtAt >= 0 && frame.t - hurtAt < gapS()) return;
      const exposure = rampS() > 0 ? Math.min(1, floor() + ((1 - floor()) * offS) / rampS()) : 1;
      lose(hitHurt() * (armored ? armorMult() : 1) * exposure, armored ? 'armor' : 'foe');
    },
    /** Another hurt source (a boss slam, an unstable compound): the same fairness gates as a hit. */
    hurt(n: number, why: string) {
      lose(n, why);
    },
    /** Health back (a Maw devour). */
    heal(n: number) {
      if (dying || n <= 0 || health >= 1) return;
      health = Math.min(1, health + n);
      healAt = frame.t;
    },
    /** Damage the district's foes took. A ward cancels one soul or counts it double. */
    deal(n: number, by: Source) {
      const b = current(frame.t);
      if (!b || b.state !== 'open' || !b.full || dying || n <= 0) return;
      const w = b.ward && b.ward.soul === by ? (b.ward.rule === 'cancel' ? 0 : 2) : 1;
      b.dealt += Math.min(n, hitCap()) * w;
      if (b.dealt >= b.toll - 1e-9) {
        b.state = 'cleared';
        cleared++;
        queue.push({ type: 'blind-cleared', district: b.district, name: b.name });
      }
    },
    view(): StakesView {
      const b = current(frame.t);
      return {
        health,
        hurtAt,
        healAt,
        run,
        deaths,
        cleared,
        dying: dying ? { ...dying } : null,
        blind: b
          ? { district: b.district, name: b.name, toll: b.toll, dealt: Math.min(b.toll, b.dealt), ward: b.ward, endsAt: b.endsAt, state: b.state }
          : null,
      };
    },
    /** The hanged beat, while it plays (the hero cannot act). */
    get dying() {
      return dying;
    },
    get health() {
      return health;
    },
    get run() {
      return run;
    },
    get deaths() {
      return deaths;
    },
    get cleared() {
      return cleared;
    },
    get failed() {
      return failed;
    },
    /** Plain data for a live checkpoint (taken only while nobody is dying). */
    save() {
      return {
        health,
        run,
        deaths,
        cleared,
        failed,
        blinds: blinds.map(({ full, toll, dealt, state, moved, seen }) => ({ full, toll, dealt, state, moved, seen })),
      };
    },
    load(data: unknown) {
      const d = data as ReturnType<ReturnType<typeof createStakes>['save']> | null;
      if (!d || typeof d !== 'object') return;
      ({ health, run, deaths, cleared, failed } = d);
      d.blinds?.forEach((s, i) => blinds[i] && Object.assign(blinds[i], s));
    },
  };
}
export type Stakes = ReturnType<typeof createStakes>;
