import { makeRng } from '../../../core/rng';
import { RECOVERY } from './archetypes';
import type { Course, Pace, Soul } from './types';

// Stakes (v5b): health, the hanged death, the district blinds and the War Temple's condition. Pure: no ctx, no DOM,
// no load. Health drops only when a telegraphed attack visibly lands: a foe's wind-up or a boss slam connecting with
// an off-cue hero on a work segment, outside the settle grace, while he moves (`open()`); on cue he blocks or dodges
// it. It refills on cue. At zero he is hanged: the run ends (game.ts wipes the build and deals a fresh hand) while
// the ride, the world and the trainer carry on.
// Each district has a blind: a damage toll its foes must take before the district ends. A ward can cancel one soul's
// damage or count it double. A paid blind strips one layer off the War Temple; a missed one leaves it on (nobody is
// hanged for a blind). Damage dealt off cue pays only `blindOffCue` of itself, so the Temple's condition follows the
// cue. The last blind is the War Temple fight itself (its heart). v6: the Temple carries every layer the ride failed
// to strip into that fight, so its heart toll grows by `blindCarry` per layer kept: the whole ride's tolls set how
// hard the fight is, not the last few points of one meter. Pay the heart and it falls; otherwise, with at least
// `templeCrippledShare` of it stripped, it limps off, else it walks away whole. A resolved blind's outcome title holds
// the next toll's meter back for `blindHoldS` (it never starts under "TEMPLE KEEPS ITS …"; blows still count).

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
export type Dying = { at: number; cause: 'health'; until: number };
export type Ending = 'fallen' | 'crippled' | 'whole';
/** The War Temple's condition: `max` layers, `stripped` the ones paid blinds took off, in order. */
export type Temple = { layers: number; max: number; stripped: string[] };
/** snapshot.stakes (seam, snapshotFormat 7). */
export type StakesView = {
  health: number;
  hurtAt: number;
  healAt: number;
  run: number;
  deaths: number;
  /** Blinds cleared this ride (every run). */
  cleared: number;
  dying: Dying | null;
  /** The open blind; `layer` is the War Temple layer paying it strips. */
  blind: (Blind & { layer: string }) | null;
  temple: Temple;
  /** The blind that resolved last (paid or missed) and when, for the gate's outcome title. */
  last: { district: number; layer: string; state: 'cleared' | 'failed'; at: number } | null;
  /** Decided when the War Temple's district ends (null before, and on rides without blinds). */
  ending: Ending | null;
  /** When the ending was decided (the horizon Temple's ending beat starts from it). */
  endedAt: number | null;
};
export type StakesEvent =
  | { type: 'hurt'; amount: number; why: string }
  | { type: 'death'; cause: Dying['cause'] }
  | { type: 'respawn'; run: number }
  | { type: 'blind-cleared'; district: number; name: string; layer: string }
  | { type: 'blind-failed'; district: number; name: string; layer: string }
  | { type: 'ending'; ending: Ending; stripped: number; max: number };

/** The War Temple's layers, outermost first: blind i strips layer i; the last blind always guards its heart. */
export const TEMPLE_LAYERS = ['armour', 'cannons', 'left leg', 'bell', 'right leg', 'spine', 'organ'] as const;
export function templeLayers(n: number): string[] {
  if (n <= 0) return [];
  return [...TEMPLE_LAYERS.slice(0, Math.min(n - 1, TEMPLE_LAYERS.length)), ...Array.from({ length: Math.max(0, n - 1 - TEMPLE_LAYERS.length) }, (_, i) => 'plating ' + (i + 2)), 'heart'];
}
/** The ending for a Temple with `stripped` of `max` layers gone, `heart` = the War Temple fight's toll was paid
 *  (it falls whatever it still carried: those layers only made the fight harder). */
export function endingOf(stripped: number, max: number, crippledShare: number, heart = stripped >= max): Ending {
  return heart ? 'fallen' : stripped >= Math.ceil(max * crippledShare - 1e-9) ? 'crippled' : 'whole';
}
/** The boss arena's ending: the fight alone decides it. Every plate and the chase: it falls; `crippledAt` plates broken:
 *  it limps off; else it walks away whole. Missed gates only make its rooms wider. */
export function arenaEndingOf(platesBroken: number, crippledAt: number, heart: boolean): Ending {
  return heart ? 'fallen' : platesBroken >= crippledAt ? 'crippled' : 'whole';
}
/** The War Temple fight's toll multiplier: its bare heart (`finale`) plus `carry` per outer layer it still carries. */
export const finaleMult = (finale: number, carry: number, kept: number) => finale + carry * Math.max(0, kept);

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
    // v6: never on the heart: the ending reflects the whole ride, not one district's twist against the build it made
    // (a Maw-cancel heart halved a plain Maw rider's damage on a 20-min seed 11 ride: crippled after every outer toll)
    if (i >= o.wardFrom && i < list.length - 1 && roll < o.wardChance) {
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

/** v8: the toll is distance to the gate. `toll` gives a blind's gate in metres (`kept`: outer layers the War Temple
 *  still carries when it opens); `advance` pays it, `deal` does nothing, and a death keeps the metres and the deadline.
 *  `plates` (the boss arena, sim/arena.ts): the War Temple's plates replace its heart gate. Its layers are the outer
 *  gates plus the plates (`plate()` strips one); it falls when every plate broke and the chase was earned (`chase()`),
 *  limps off crippled with at least `v8CrippledPlates` broken, else walks away whole (`arenaEndingOf`). */
export type DistanceMode = { toll(p: BlindPlan, kept: number): number; plates?: readonly string[] };

export function createStakes(num: StakesNum, plans: readonly BlindPlan[], distance?: DistanceMode) {
  const hitHurt = num('hurtPerHit', 0.026, 0, 0.5, 0.005, "Health an off-cue hero loses when a foe's attack lands on a work segment"),
    armorMult = num('hurtArmorMult', 1.5, 1, 3, 0.1, 'Armored foes hit this much harder'),
    gapS = num('hurtGapS', 3, 0, 6, 0.1, 'Seconds after a hit when the hero cannot be hurt again'),
    regen = num('regenPerS', 0.02, 0, 0.1, 0.005, 'Health per second regained on cue'),
    dyingS = num('dyingS', 1, 0.6, 5, 0.1, 'The hanged beat: seconds before the new run starts (the stage stays dark until then)'),
    graceS = num('respawnGraceS', 4, 0, 10, 0.5, 'Seconds after a respawn when the hero cannot be hurt'),
    crippledShare = num('templeCrippledShare', 0.6, 0, 1, 0.05, 'Share of the War Temple stripped for the crippled ending (all of it: fallen)');
  const perS = num('blindTollPerS', 2.2, 0, 10, 0.05, 'Blind toll per second of district time at the first blind'),
    ramp = num('blindRamp', 0, 0, 0.5, 0.01, 'Each later blind asks this much more per second'),
    finaleMul = num('blindFinale', 1.2, 1, 3, 0.01, "The War Temple fight's toll (its heart) with every outer layer stripped: this much more per second"),
    carry = num('blindCarry', 0.25, 0, 1, 0.01, 'Each outer layer the War Temple still carries into its fight adds this much to its toll'),
    holdS = num('blindHoldS', 2.4, 0, 6, 0.1, "Seconds a resolved blind's outcome title hides the next toll's meter (blows still count)");
  const crippledPlates = num('v8CrippledPlates', 1, 1, 4, 1, 'v8: War Temple plates broken for the crippled ending (all four and the chase: fallen)');
  const hitCap = num('blindHitCap', 6, 1, 100, 1, 'Most toll one hit can pay (overkill counts up to this)'),
    offCuePays = num('blindOffCue', 0.25, 0, 1, 0.05, 'Share of the toll damage pays when dealt off cue');
  const kept = () => blinds.filter((b) => !b.last && b.state === 'failed').length;
  const tollOf = (p: BlindPlan) =>
    distance ? distance.toll(p, kept()) : Math.round((p.endsAt - p.start) * perS() * (1 + ramp() * p.order) * (p.last ? finaleMult(finaleMul(), carry(), kept()) : 1));

  let health = 1,
    hurtAt = -1,
    healAt = -1,
    run = 1,
    deaths = 0,
    cleared = 0,
    failed = 0,
    safeUntil = -Infinity,
    dying: Dying | null = null,
    ending: Ending | null = null,
    endedAt: number | null = null;
  let frame: StakesFrame = { t: 0, dt: 0, moving: false, on: false, settling: true, pace: 'easy' };
  /** Live blinds in district order; `full` is the planned toll before any proration. With arena plates the last blind
   *  is the arena (`arena`): never a gate, never paid or missed; its plates are the Temple's inner layers. */
  const plates = distance?.plates?.length && plans.length ? distance.plates : null;
  const layers = plates ? [...templeLayers(plans.length).slice(0, -1), ...plates] : templeLayers(plans.length);
  const blinds = plans.map((p, i) => ({ ...p, layer: layers[i], full: 0, toll: 0, dealt: 0, state: 'open' as BlindState, arena: !!plates && p.last }));
  let platesBroken = 0,
    chased = false;
  /** Layers stripped, in order. */
  const stripped: string[] = [];
  let last: StakesView['last'] = null;
  let index = 0;
  const queue: StakesEvent[] = [];

  const current = (t: number) => {
    while (index < blinds.length && t >= blinds[index].endsAt - 1e-9 && blinds[index].state !== 'open') index++;
    const b = blinds[index];
    return b && !b.arena && t + 1e-9 >= b.start ? b : null;
  };
  /** The view holds a new toll's meter back while the last blind's outcome title shows (blows still count). */
  const held = (b: { start: number }, t: number) => !!last && last.at <= b.start + 1e-9 && t < last.at + holdS();
  /** The fairness gates: moving, on a work segment, outside the settle grace, not hanged or just respawned. */
  const exposed = () => frame.moving && !frame.settling && !RECOVERY.has(frame.pace) && !dying && frame.t >= safeUntil;
  /** An attack landing now would hurt: exposed, and past the last hit's gap (else he blocks or dodges it). */
  const open = () => exposed() && !(hurtAt >= 0 && frame.t - hurtAt < gapS());

  function die() {
    if (dying) return;
    dying = { at: frame.t, cause: 'health', until: frame.t + dyingS() };
    health = 0;
    deaths++;
    queue.push({ type: 'death', cause: 'health' });
  }
  function decide() {
    if (ending || !blinds.length) return;
    const heart = plates ? platesBroken >= plates.length && chased : blinds.at(-1)!.state === 'cleared';
    ending = plates ? arenaEndingOf(platesBroken, crippledPlates(), heart) : endingOf(stripped.length, layers.length, crippledShare(), heart);
    endedAt = frame.t;
    queue.push({ type: 'ending', ending, stripped: stripped.length, max: layers.length });
  }
  function pay(b: (typeof blinds)[number], n: number) {
    b.dealt += n;
    if (b.dealt >= b.toll - 1e-9) {
      b.state = 'cleared';
      cleared++;
      stripped.push(b.layer);
      last = { district: b.district, layer: b.layer, state: 'cleared', at: frame.t };
      queue.push({ type: 'blind-cleared', district: b.district, name: b.name, layer: b.layer });
    }
  }
  function lose(n: number, why: string) {
    if (n <= 0 || !open()) return;
    health = Math.max(0, health - n);
    hurtAt = frame.t;
    queue.push({ type: 'hurt', amount: n, why });
    if (health <= 1e-9) die();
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
        // A blind interrupted by a death asks only for the time that is left of it (v8: the metres stay).
        const b = current(t);
        if (b && b.state === 'open' && b.full && !distance) {
          b.toll = Math.round(b.full * Math.max(0, Math.min(1, (b.endsAt - t) / (b.endsAt - b.start))));
          b.dealt = 0;
        }
        queue.push({ type: 'respawn', run });
      }
      if (!dying && f.moving && f.on && health < 1) {
        health = Math.min(1, health + regen() * f.dt);
        if (health >= 1) healAt = t;
      }
      for (const b of blinds) {
        if (b.arena || b.state !== 'open' || t + 1e-9 < b.start) continue;
        if (!b.full) b.full = b.toll = Math.max(1, tollOf(b));
        if (t < b.endsAt - 1e-9) continue;
        // Missed: the Temple keeps this layer. Nobody is hanged for it.
        b.state = 'failed';
        failed++;
        last = { district: b.district, layer: b.layer, state: 'failed', at: t };
        queue.push({ type: 'blind-failed', district: b.district, name: b.name, layer: b.layer });
      }
      const final = blinds.at(-1);
      if (final && t >= final.endsAt - 1e-9) decide();
    },
    /** Events since the last drain, in order. */
    drain(): StakesEvent[] {
      return queue.splice(0);
    },
    /** Would an attack landing now hurt? Off cue (the caller's judgment) and this: it lands. */
    open,
    /** Off cue, why a blow would not hurt: `safe` (recovery, settling, standstill, respawn grace: he blocks it) or
     *  `gap` (just hit: it barges past him), else `hit`. */
    exposure(): 'hit' | 'gap' | 'safe' {
      return !exposed() ? 'safe' : open() ? 'hit' : 'gap';
    },
    /** A foe's attack landed on the hero (combat's wind-up connecting). */
    hit(armored: boolean) {
      lose(hitHurt() * (armored ? armorMult() : 1), armored ? 'armor' : 'foe');
    },
    /** Another hurt source (a boss slam): the same fairness gates as a hit. */
    hurt(n: number, why: string) {
      lose(n, why);
    },
    /** Health back (a Maw devour). */
    heal(n: number) {
      if (dying || n <= 0 || health >= 1) return;
      health = Math.min(1, health + n);
      healAt = frame.t;
    },
    /** Damage the district's foes took. A ward cancels one soul or counts it double; off cue it pays `blindOffCue`. */
    deal(n: number, by: Source) {
      if (distance) return;
      const b = current(frame.t);
      if (!b || b.state !== 'open' || !b.full || dying || n <= 0) return;
      const w = b.ward && b.ward.soul === by ? (b.ward.rule === 'cancel' ? 0 : 2) : 1;
      const cue = frame.on || frame.settling ? 1 : offCuePays();
      pay(b, Math.min(n, hitCap()) * w * cue);
    },
    /** v8: metres covered toward the district's gate. */
    advance(m: number) {
      if (!distance) return;
      const b = current(frame.t);
      if (!b || b.state !== 'open' || !b.full || dying || m <= 0) return;
      pay(b, m);
    },
    /** v8 arena: a War Temple plate resolved (`n` in plate order): a broken one strips its layer. */
    plate(n: number, broken: boolean) {
      if (!plates || !broken || ending || n < 0 || n >= plates.length) return;
      platesBroken++;
      stripped.push(plates[n]);
    },
    /** v8 arena: the War Temple's final chase was earned. */
    chase() {
      chased = true;
    },
    /** Distance gates this ride (the outer blinds when plates guard the Temple's heart). */
    get gates() {
      return plates ? blinds.length - 1 : blinds.length;
    },
    get platesBroken() {
      return platesBroken;
    },
    /** v8: the open gate (metres covered, its toll in metres), for the race bar and a breach's rush. */
    gate() {
      const b = current(frame.t);
      return b && b.full ? { district: b.district, toll: b.toll, dealt: Math.min(b.toll, b.dealt), state: b.state, start: b.start, endsAt: b.endsAt } : null;
    },
    view(): StakesView {
      const open = current(frame.t);
      const b = open && !held(open, frame.t) ? open : null;
      return {
        health,
        hurtAt,
        healAt,
        run,
        deaths,
        cleared,
        dying: dying ? { ...dying } : null,
        blind: b
          ? { district: b.district, name: b.name, toll: b.toll, dealt: Math.min(b.toll, b.dealt), ward: b.ward, endsAt: b.endsAt, state: b.state, layer: b.layer }
          : null,
        temple: { layers: layers.length - stripped.length, max: layers.length, stripped: [...stripped] },
        last: last ? { ...last } : null,
        ending,
        endedAt,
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
    /** The share of the outer gates missed so far (0..1): it widens the War Temple's rooms, the same on any ride length. */
    get missedShare() {
      const outer = blinds.filter((b) => !b.last).length;
      return outer ? failed / outer : 0;
    },
    get ending() {
      return ending;
    },
    /** Blinds planned this ride (the Temple's layers). */
    get layers() {
      return layers.length;
    },
    /** Plain data for a live checkpoint (taken only while nobody is dying). */
    save() {
      return {
        health,
        run,
        deaths,
        cleared,
        failed,
        ending,
        endedAt,
        stripped: [...stripped],
        platesBroken,
        chased,
        blinds: blinds.map(({ full, toll, dealt, state }) => ({ full, toll, dealt, state })),
      };
    },
    load(data: unknown) {
      const d = data as ReturnType<ReturnType<typeof createStakes>['save']> | null;
      if (!d || typeof d !== 'object') return;
      ({ health, run, deaths, cleared, failed } = d);
      ending = d.ending ?? null;
      endedAt = d.endedAt ?? null;
      stripped.splice(0, stripped.length, ...(d.stripped ?? []));
      platesBroken = d.platesBroken ?? 0;
      chased = !!d.chased;
      d.blinds?.forEach((s, i) => blinds[i] && Object.assign(blinds[i], s));
    },
  };
}
export type Stakes = ReturnType<typeof createStakes>;
