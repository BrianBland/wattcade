import { RECOVERY } from './archetypes';
import type { Course, Num, Pace } from './types';

// Stakes (v5b): health, the hanged death, the district blinds and the War Temple's condition. Pure: no ctx, no DOM,
// no load. Health drops only when a telegraphed attack visibly lands: a foe's wind-up or a boss slam connecting with
// an off-cue hero on a work segment, outside the settle grace, while he moves (`open()`); on cue he blocks or dodges
// it. It refills on cue. At zero he is hanged: the run ends (game.ts wipes the build and deals a fresh hand) while
// the ride, the world and the trainer carry on.
// Each district has a blind: a gate some metres down the road (sim/v8.ts covers them, only in work). Reached before the
// district ends, it strips one layer off the War Temple; missed, the layer stays on (nobody is hanged for a blind; it
// makes the Temple's rooms wider). A death keeps the metres and the deadline. The last district has no gate: the War
// Temple's fight stands there (sim/arena.ts). Its plates are the Temple's inner layers (`plate()` strips one): it falls
// when every plate broke and the chase was earned (`chase()`), limps off with at least `v8CrippledPlates` broken, else it
// walks away whole. A resolved blind's outcome title holds the next one's meter back for `blindHoldS`.

type BlindState = 'open' | 'cleared' | 'failed';
type Blind = {
  district: number;
  name: string;
  toll: number;
  dealt: number;
  /** Metres run in the district in all, past its gate too, and the vaults beyond the gate opened so far (0–2). */
  ran: number;
  vaults: number;
  endsAt: number;
  state: BlindState;
};
type Dying = { at: number; until: number };
export type Ending = 'fallen' | 'crippled' | 'whole';
/** The War Temple's condition: `max` layers, `stripped` the ones paid blinds took off, in order. */
type Temple = { layers: number; max: number; stripped: string[] };
/** snapshot.stakes. */
export type StakesView = {
  health: number;
  hurtAt: number;
  healAt: number;
  run: number;
  deaths: number;
  /** Blinds cleared this ride (every run). */
  cleared: number;
  /** Gates on this ride. */
  gates: number;
  dying: Dying | null;
  /** The open blind; `layer` is the War Temple layer paying it strips. */
  blind: (Blind & { layer: string }) | null;
  temple: Temple;
  /** The blind that resolved last (paid or missed) and when, for the gate's outcome title. */
  last: { district: number; layer: string; state: 'cleared' | 'failed'; at: number } | null;
  /** Decided when the War Temple's district ends (null before). */
  ending: Ending | null;
  /** When the ending was decided (the horizon Temple's ending beat starts from it). */
  endedAt: number | null;
};
type StakesEvent =
  | { type: 'hurt'; amount: number; why: string }
  | { type: 'death' }
  | { type: 'respawn'; run: number }
  | { type: 'blind-cleared'; district: number; name: string; layer: string }
  | { type: 'vault'; district: number; n: number }
  | { type: 'blind-failed'; district: number; name: string; layer: string }
  | { type: 'ending'; ending: Ending; stripped: number; max: number };

/** The War Temple's layers, outermost first: blind i strips layer i; the last blind always guards its heart. */
const TEMPLE_LAYERS = ['armour', 'cannons', 'left leg', 'bell', 'right leg', 'spine', 'organ'] as const;
export function templeLayers(n: number): string[] {
  if (n <= 0) return [];
  return [...TEMPLE_LAYERS.slice(0, Math.min(n - 1, TEMPLE_LAYERS.length)), ...Array.from({ length: Math.max(0, n - 1 - TEMPLE_LAYERS.length) }, (_, i) => 'plating ' + (i + 2)), 'heart'];
}
/** The ending: the War Temple's fight alone decides it. Every plate and the chase: it falls; `crippledAt` plates broken:
 *  it limps off; else it walks away whole. Missed gates only make its rooms wider. */
export function endingOf(platesBroken: number, crippledAt: number, heart: boolean): Ending {
  return heart ? 'fallen' : platesBroken >= crippledAt ? 'crippled' : 'whole';
}

/** A blind as planned before the ride: its place in the order, where its district starts and ends.
 *  The toll is set from tunables when the blind opens (live tuning applies at the next blind). */
export type BlindPlan = { district: number; name: string; order: number; last: boolean; start: number; endsAt: number };
type BlindOpts = {
  /** Player-facing name for a district (course.ts theme map). */
  name(district: number): string;
  /** Districts that get no blind (the cooldown at daybreak). */
  skip?(district: number): boolean;
};

/** One blind per district, in order. */
export function planBlinds(course: Course, o: BlindOpts): BlindPlan[] {
  const spans = new Map<number, { start: number; end: number }>();
  for (const s of course.stages) {
    const span = spans.get(s.district);
    if (span) span.end = s.start + s.len;
    else spans.set(s.district, { start: s.start, end: s.start + s.len });
  }
  const list = [...spans].filter(([d]) => !o.skip?.(d));
  return list.map(([district, { start, end }], i) => ({ district, name: o.name(district), order: i, last: i === list.length - 1, start, endsAt: end }));
}

/** One frame of the ride the stakes judge: only the cue state, never raw watts (ERG + Grade parity). */
export type StakesFrame = {
  t: number;
  dt: number;
  moving: boolean;
  on: boolean;
  settling: boolean;
  pace: Pace;
};

/** `toll`: a blind's gate in metres. `plates`: the names of the War Temple's plates, its inner layers. */
type Road = { toll(p: BlindPlan): number; plates: readonly string[] };

export function createStakes(num: Num, plans: readonly BlindPlan[], { toll: tollOf, plates }: Road) {
  const hitHurt = num('hurtPerHit', 0.026, 0, 0.5, 0.005, "Health an off-cue hero loses when a foe's attack lands on a work segment"),
    armorMult = num('hurtArmorMult', 1.5, 1, 3, 0.1, 'Armored foes hit this much harder'),
    gapS = num('hurtGapS', 3, 0, 6, 0.1, 'Seconds after a hit when the hero cannot be hurt again'),
    regen = num('regenPerS', 0.02, 0, 0.1, 0.005, 'Health per second regained on cue'),
    dyingS = num('dyingS', 1, 0.6, 5, 0.1, 'The hanged beat: seconds before the new run starts (the stage stays dark until then)'),
    graceS = num('respawnGraceS', 4, 0, 10, 0.5, 'Seconds after a respawn when the hero cannot be hurt'),
    holdS = num('blindHoldS', 2.4, 0, 6, 0.1, "Seconds a resolved gate's outcome title hides the next one's meter"),
    vaultAt = [
      num('vault2At', 1.15, 1, 2, 0.01, 'The second vault stands this far down the district (share of the gate)'),
      num('vault3At', 1.35, 1, 2.5, 0.01, 'The third vault stands this far down the district (share of the gate)'),
    ],
    crippledPlates = num('v8CrippledPlates', 1, 1, 4, 1, 'War Temple plates broken for the crippled ending (all four and the chase: fallen)');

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
  /** Live blinds in district order (`toll` 0 until its district starts). The last is the War Temple's district (`arena`):
   *  never a gate, never paid or missed. */
  const layers = [...templeLayers(plans.length).slice(0, -1), ...plates];
  const blinds = plans.map((p, i) => ({ ...p, layer: layers[i], toll: 0, dealt: 0, ran: 0, vaults: 0, state: 'open' as BlindState, arena: p.last }));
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
    dying = { at: frame.t, until: frame.t + dyingS() };
    health = 0;
    deaths++;
    queue.push({ type: 'death' });
  }
  function decide() {
    if (ending || !blinds.length) return;
    ending = endingOf(platesBroken, crippledPlates(), platesBroken >= plates.length && chased);
    endedAt = frame.t;
    queue.push({ type: 'ending', ending, stripped: stripped.length, max: layers.length });
  }
  function pay(b: (typeof blinds)[number], n: number) {
    b.dealt += n;
    b.ran += n;
    if (b.state === 'open' && b.dealt >= b.toll - 1e-9) {
      b.state = 'cleared';
      cleared++;
      stripped.push(b.layer);
      last = { district: b.district, layer: b.layer, state: 'cleared', at: frame.t };
      queue.push({ type: 'blind-cleared', district: b.district, name: b.name, layer: b.layer });
    }
    // Past the gate the road goes on: a vault, then the last one.
    while (b.state === 'cleared' && b.vaults < vaultAt.length && b.ran >= b.toll * vaultAt[b.vaults]() - 1e-9) queue.push({ type: 'vault', district: b.district, n: ++b.vaults + 1 });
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
        queue.push({ type: 'respawn', run });
      }
      if (!dying && f.moving && f.on && health < 1) {
        health = Math.min(1, health + regen() * f.dt);
        if (health >= 1) healAt = t;
      }
      for (const b of blinds) {
        if (b.arena || b.state !== 'open' || t + 1e-9 < b.start) continue;
        if (!b.toll) b.toll = Math.max(1, tollOf(b));
        if (t < b.endsAt - 1e-6) continue;
        // Missed: the Temple keeps this layer. Nobody is hanged for it.
        b.state = 'failed';
        failed++;
        last = { district: b.district, layer: b.layer, state: 'failed', at: t };
        queue.push({ type: 'blind-failed', district: b.district, name: b.name, layer: b.layer });
      }
      const final = blinds.at(-1);
      if (final && t >= final.endsAt - 1e-6) decide();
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
    /** Metres covered toward the district's gate, and past it toward its vaults. */
    advance(m: number) {
      const b = current(frame.t);
      if (!b || b.state === 'failed' || !b.toll || dying || m <= 0) return;
      pay(b, m);
    },
    /** A War Temple plate resolved (`n` in plate order): a broken one strips its layer. */
    plate(n: number, broken: boolean) {
      if (!broken || ending || n < 0 || n >= plates.length) return;
      platesBroken++;
      stripped.push(plates[n]);
    },
    /** The War Temple's final chase was earned. */
    chase() {
      chased = true;
    },
    /** Distance gates this ride (every district's but the War Temple's). */
    get gates() {
      return blinds.length - 1;
    },
    get platesBroken() {
      return platesBroken;
    },
    /** The open gate (metres covered, its toll in metres), for the race bar and a breach's rush. */
    gate() {
      const b = current(frame.t);
      return b && b.toll ? { district: b.district, toll: b.toll, dealt: Math.min(b.toll, b.dealt), state: b.state, start: b.start, endsAt: b.endsAt, ran: b.ran, vaults: b.vaults, marks: vaultAt.map((f) => b.toll * f()) } : null;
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
        gates: blinds.filter((x) => !x.arena).length,
        dying: dying ? { ...dying } : null,
        blind: b
          ? { district: b.district, name: b.name, toll: b.toll, dealt: Math.min(b.toll, b.dealt), ran: b.ran, vaults: b.vaults, endsAt: b.endsAt, state: b.state, layer: b.layer }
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
    /** The share of the outer gates missed so far (0..1): it widens the War Temple's rooms, the same on any ride length. */
    get missedShare() {
      const outer = blinds.filter((b) => !b.last).length;
      return outer ? failed / outer : 0;
    },
    get ending() {
      return ending;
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
        blinds: blinds.map(({ toll, dealt, ran, vaults, state }) => ({ toll, dealt, ran, vaults, state })),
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
