import type { GameContext, GameSim, ControlHint, CoachCue } from '../../../contracts';
import { ride } from './ride';
import { trials } from './trial';
import { ELITE_NAMES, archbishop, buildCourse, districtLabel, surgeOf } from './course';
import { createStakes, planBlinds } from './stakes';
import { readTiming } from './archetypes';
import { createCombat } from './combat';
import { createBoss, type BossEvent } from './boss';
import { createAutopilot, isAutopilot, trialHooks } from './autopilot';
import { makeRng } from '../../../core/rng';
import { createBuild, finishers, sockets, souls, type Mod } from './build';
import { draftKind } from './offers';
import { cardDef } from './cards';
import { anticipation, decayFor, runesFor, stripFor, type Reel, type Stake } from './reel';
import { compoundOf, isCompound, NEIGHBOURS, opposes, OPPOSITE, parentsOf, RING, soulOfRune } from './souls';
import type { Effect, FxKind, KillEvent, Kind, Offer, OfferKind, Rune, Soul, StageView, Strike, Tome } from './types';
import type { Hand } from './build';
import type { OathId } from './meta';
import { affinity, createV8, isWork, workSeconds, type V8, type V8View } from './v8';
import { arenaOf, type ArenaEvent, type ArenaPlan } from './arena';
import { powerCurve, typicalShape } from '../../../progression/powerProfile';

// Integration-owned orchestrator: the clock, input, hand and prizes. Content lives in course.ts,
// enemies in combat.ts, souls and mutations in build.ts. Wave packages change their modules and
// send call-site patches through NOTES.
export type State = ReturnType<ReturnType<typeof createSim>['snapshot']>;
/** Ride options from the lobby (sim/lobby.ts) or simOpts. 12 minutes, no oath and no onboarding by default. */
export type RideOpts = {
  seed?: number;
  minutes?: 12 | 20 | 32 | 45;
  oath?: OathId;
  firstRide?: boolean;
  unlocks?: readonly string[];
  scars?: readonly string[];
  resume?: Checkpoint;
};
/** Plain data at a district boundary (live updates). The resumed ride rebuilds the course from `courseSeed`;
 *  enemies on screen, the chain and the trainer's level are not carried (they rebuild within seconds). */
export type Checkpoint = {
  v: 1;
  courseSeed: number;
  t: number;
  rev: number;
  serial: number;
  slots: Rune[];
  /** Legacy mutation names (a checkpoint without `build` restores these as cards). */
  mods: Mod[];
  history: Soul[];
  /** The build engine's save (cards, deck edits, tithes, a waiting seal). */
  build?: unknown;
  captures: Soul[];
  seal: Soul;
  prey: Soul;
  nums: Record<(typeof counters)[number], number> & { objectives?: number; setPieces?: number; knocks?: number };
  flags: { rare: boolean; tripled: boolean; dead: boolean };
  /** Health, runs, deaths and the blinds (sim/stakes.ts). */
  stakes?: unknown;
  /** v8: Slack and the Rite's charge (sim/v8.ts). */
  v8?: unknown;
};
/** Juice weight per effect (render/juice.ts): 1 tick, 2 heavy (brute/armored kills, big spells, knock), 3 huge (big rips, the sacrifice, a boss kill). */
export const weightFor = (kind: FxKind, power: number, foe?: Kind): Effect['weight'] =>
  kind === 'kill'
    ? power >= 2 || foe === 'brute' ? 2 : 1
    : kind === 'rip'
      ? power >= 10 ? 3 : 2
      : kind === 'spell'
        ? power >= 5 ? 2 : 0
        : kind === 'shadow' || kind === 'boss' || kind === 'elite' || kind === 'death' || kind === 'blind-cleared' || kind === 'blind-failed'
          ? 3
          : kind === 'respawn'
            ? 2
            : kind === 'hurt'
              ? 1
          : kind === 'knock'
            ? 2
            : kind === 'break' || kind === 'detonate'
              ? 1
              : 0;
/** The War Temple's fate as the summary reads it (`none`: the ride ended before its district did). */
const ENDING_NAMES = { fallen: 'Fallen', crippled: 'Crippled', whole: 'Whole', none: 'Unfinished' } as const;
/** The hero's x on screen (combat's HERO_X), for his own fx. */
const HERO_X = 0.09;
const counters = [
  'reserves', 'fill', 'shadow', 'drafts', 'score', 'rolls', 'surges', 'casts', 'rips', 'onS',
  'powers', 'quads', 'stolen', 'earned', 'kills',
] as const;

export function createSim(ctx: GameContext, opts?: RideOpts) {
  const minutes = opts?.minutes ?? 12,
    oath = opts?.oath ?? 'none',
    firstRide = !!opts?.firstRide,
    resumed = opts?.resume;
  // The 12-minute course ignores its rng, so only longer rides draw a seed (the 12-minute stream is golden).
  const courseSeed = resumed?.courseSeed ?? (minutes === 12 ? 0 : Math.floor(ctx.rng() * 2 ** 32));
  const course = buildCourse({
    minutes,
    rng: minutes === 12 ? ctx.rng : makeRng(courseSeed),
    unlocks: opts?.unlocks ?? [],
    timing: readTiming(ctx.tuning.num.bind(ctx.tuning)),
  });
  // The autopilot draws from its own fork, so a ride without it keeps the exact same stream.
  const mode = (opts as { autopilot?: unknown } | undefined)?.autopilot;
  const pilot = isAutopilot(mode) ? createAutopilot(mode, makeRng(Math.floor(ctx.rng() * 2 ** 32))) : null;
  const { duration } = course;
  const trainer = ride(ctx),
    challenges = trials(ctx);
  const num = ctx.tuning.num.bind(ctx.tuning);
  // v8 ride and roll (sim/v8.ts), off by default: the tunable `ripcord.v8` or simOpts.v8, read once per ride.
  const v8on = num('v8', 0, 0, 1, 1, 'v8 ride and roll: Demand suits, Strain, heavies and the distance gate (sim core)')() >= 1 || (opts as { v8?: unknown } | undefined)?.v8 === true;
  const v8: V8 | null = v8on ? makeV8() : null;
  function makeV8() {
    const curve = powerCurve(ctx.profile);
    const capShare = num('v8CapShare', 0.95, 0.6, 1, 0.01, 'v8: the strained target stays under this share of your best for twice the segment');
    const capTypical = num('v8CapTypical', 0.9, 0, 1.1, 0.01, 'v8: that ceiling is never under this share of the typical curve at your FTP (bests set by following plans say little)');
    const capFallback = num('v8CapFallbackFtp', 1, 0.8, 1.3, 0.01, 'v8: without a hard effort near that length, the strained target stays under this ×FTP');
    return createV8(num, {
      course,
      seed: (courseSeed ^ 0x0800) >>> 0,
      ftp: ctx.profile.ftp,
      capFtp: (d) => {
        const e = curve.at(d);
        const known = e.source !== 'ftp' && e.hard ? (capShare() * e.w) / ctx.profile.ftp : capFallback();
        return Math.max(known, capTypical() * typicalShape(d));
      },
    });
  }
  const offCuePower = num('offCueCutPower', 0.35, 0, 1, 0.05, 'Off-cue cuts deal this share and never break armor');
  const gateFlow = num('v8GateFlow', 0.6, 0.3, 1, 0.01, 'v8: a gate sits at this share of the district free-run distance'),
    gateFinale = num('v8GateFinale', 0.62, 0.3, 1, 0.01, "v8: the War Temple's gate (its heart) with every outer layer stripped"),
    gateCarry = num('v8GateCarry', 0.2, 0, 0.5, 0.01, 'v8: each outer layer the War Temple still carries widens its gate by this share'),
    gateMax = num('v8GateMax', 0.97, 0.5, 1, 0.01, 'v8: no gate asks more than this share of the free-run distance');
  // v8 boss arenas (sim/arena.ts): the room's stages race inside it, so road gates skip them; the War Temple's plates
  // stand for its heart.
  const arenaStages = new Set(v8?.arenas.flatMap((a) => a.stages) ?? []);
  const templeArena = v8?.arenas.find((a) => a.kind === 'temple') ?? null;
  // Stakes (sim/stakes.ts): health, the hanged death and one blind per district. Wards draw from
  // their own fork of the course seed, so the course and the trainer never move.
  const districtStages = (d: number) => course.stages.filter((s) => s.district === d);
  const stakes = createStakes(
    num,
    planBlinds(course, courseSeed, {
      // v8 retires wards (the draws stay: their own fork).
      wardChance: v8 ? 0 : num('blindWardChance', 0.5, 0, 1, 0.05, 'Chance a blind carries a ward')(),
      wardFrom: num('blindWardFrom', 2, 0, 6, 1, 'The first blind that may carry a ward')(),
      souls,
      name: (d) => {
        const boss = districtStages(d).find((s) => s.boss)?.boss;
        return boss ? ELITE_NAMES[boss] : districtLabel(districtStages(d)[0]) + ' toll';
      },
      skip: (d) => districtStages(d).every((s) => s.piece === 'escape'),
    }),
    // v8: the toll is distance to the gate, a share of the district's free run (the War Temple's grows per layer kept).
    v8
      ? {
          toll: (p, kept) =>
            Math.round(
              v8.runMps * workSeconds(course, p.district, arenaStages) * Math.min(gateMax(), p.last ? gateFinale() * (1 + gateCarry() * kept) : gateFlow()),
            ),
          ...(templeArena ? { plates: templeArena.plates.map((p) => p.suit + ' plate') } : {}),
        }
      : undefined,
  );
  const blindTithes = num('blindTithes', 4, 0, 12, 1, 'Tithes for paying a blind'),
    slamHurt = num('bossSlamHurt', 0.05, 0, 0.5, 0.01, 'Health a boss slam takes from an off-cue hero');
  let tomeDue = false,
    /** The last hanged run's build name, for an ending reached before the new run has drafted a card. */
    fallen = '';
  const rollS = num('rollS', 20, 10, 40, 0.5),
    chargeS = num('chargeS', 50, 20, 80, 1); // the Afterimage: about one sacrifice a minute on cue
  const riteHeal = num('riteHeal', 0.25, 0, 0.6, 0.05);
  const earnS = num('surgeHoldS', 9, 5, 12, 0.5);
  const releaseS = num('releaseS', 1, 0.3, 3, 0.1),
    span = num('choiceS', 10, 4, 22, 1, 'Seconds a card tray stays open before it takes the preselect');
  // The tray never opens on a toll's payoff or straight after another pick (v6: no stacked drafts).
  const tollQuiet = num('tollQuietS', 3, 0, 8, 0.5, 'Seconds after a toll resolves before a tray may open'),
    draftGap = num('draftGapS', 8, 0, 30, 1, 'Seconds after a pick before the next tray may open');
  const endingQuiet = num('endingQuietS', 10, 0, 20, 0.5, "Seconds after the War Temple's fate is decided before a tray may open (its fate plays on the road)");
  /** No tray opens before this (a toll's payoff, the last pick's gap). */
  let quietUntil = 0;
  /** A paid toll's tome, drawn at the toll (so the rng stream is unchanged) and held until the payoff has played. */
  let heldTome: Omit<Offer, 'until' | 'at'> | null = null;
  const blades = num('cutsPerRev', 2, 1, 4, 1),
    warning = num('warningS', 8, 5, 10, 1);
  const ripDeadline = num('ripDeadlineS', 6, 4, 7, 0.25);
  const pulseRevs = num('pulseRevs', 3.6, 2, 7, 0.1),
    miss = num('offCueRate', 0.28, 0, 0.6, 0.01);
  const paddle = num('paddle', 0.6, 0.3, 0.9, 0.05),
    rollGap = num('rollGapS', 0.44, 0.25, 0.9, 0.01);
  // Slot reels (sim/reel.ts): a reroll spins before it counts; a triple or quartet in play spins longer.
  const reelS = num('reelS', 0.9, 0.5, 1.6, 0.05),
    teaseS = num('reelTeaseS', 0.55, 0.2, 1, 0.05),
    quadTeaseS = num('reelQuadTeaseS', 0.85, 0.3, 1.2, 0.05),
    staggerS = num('reelStaggerS', 0.3, 0.15, 0.6, 0.01);
  // v4 souls: an opposite burns out with a small free burst and both sockets respin free; a learned
  // pair fuses and the freed socket respins free. Free respins never burn again unless `burnChain`.
  const burnPower = num('burnPower', 1.5, 0, 4, 0.25),
    freeSpinS = num('freeSpinS', 0.75, 0.4, 1.4, 0.05),
    // The free respin can wait for the burn (Deck's BURN_S 0.45) or the fusing soul's arrival (FUSE_MERGE_S 0.26)
    // on the still window. Off (0) until Run's boss-slam dodges stop leaning on seed-7 timing (see NOTES).
    respinBurnS = num('respinBurnS', 0.45, 0, 1, 0.05),
    respinFuseS = num('respinFuseS', 0.26, 0, 1, 0.02),
    burnChain = num('burnChain', 0, 0, 1, 1);
  // The Maw devour family: heal per devour, gorge stacks (sustain soul; Stakes owns health).
  const devourHeal = num('devourHeal', 0.008, 0, 0.05, 0.001),
    gorgeS = num('gorgeS', 2.5, 0.5, 6, 0.25),
    gorgeMax = num('gorgeMax', 5, 1, 8, 1),
    gorgeBoost = num('gorgeBoost', 0.12, 0, 0.4, 0.01);
  // The sacrifice jackpot: all four reels spin up and the new souls land left to right (Z, Y, B, A),
  // the first `jackpotLandS` after the press, then `jackpotStaggerS` apart; only the deciding (last)
  // reel teases, for `jackpotTeaseS`. The finisher fires `jackpotPunchS` after the last landing, so
  // the new hand's name punches in first.
  const jackpotLandS = num('jackpotLandS', 0.45, 0.25, 0.8, 0.05),
    jackpotStaggerS = num('jackpotStaggerS', 0.18, 0.08, 0.3, 0.01),
    jackpotTeaseS = num('jackpotTeaseS', 0.3, 0, 0.5, 0.05),
    jackpotPunchS = num('jackpotPunchS', 0.15, 0.05, 0.4, 0.01);
  // Cards bend the hand and its strikes. Nothing in the build reaches the trainer.
  // Oath of the Maw (id `wolves`): start with Kennel and draw no Blood teeth. Oaths are rules, never watts.
  const extra = opts as { build?: unknown; drafts?: unknown } | undefined; // simOpts: preset card ids, `drafts: false`
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const build = createBuild({
    rng: ctx.rng,
    tuning: ctx.tuning,
    unlocks: opts?.unlocks ?? [],
    ban: oath === 'wolves' ? ['Blood'] : [],
  });
  let where = course.at(0);
  /** v8: the wheel's two local teeth are the stage's Demand (inside an arena, the plate suit lit at `at`). */
  const local = (stage: typeof where.stage, at: number) => (v8 ? { ...stage, faction: v8.demandOf(stage, at) ?? stage.faction } : stage);
  build.enterStage(local(where.stage, 0));
  if (oath === 'wolves') build.take('kennel');
  for (const id of strings(extra?.build)) build.take(id);
  /** The build a new run starts from (the oath's card, dev presets): `hang` restores it after `build.wipe()`. */
  const fresh = build.save();
  // A first-ever ride opens on a Maw pair.
  let slots: Rune[] = sockets.map((_, i) => (firstRide && i < 2 ? 'Maw' : build.draw(ctx.rng, firstRide ? 'Maw' : undefined))),
    hand = build.hand(slots);
  let tripled = false;
  let fx: Effect[] = [];
  let t = 0,
    rev = 0,
    prevRev = ctx.bike().crankRevs,
    serial = 0;
  let cue = trainer.tick(where, 0, 0, v8 ? { strain: 0, notches: 0 } : undefined);
  /** v8: the Strain the trainer was sent this tick, and run-long readouts for the summary. */
  let sentStrain = 0,
    slips = 0,
    heavies = 0,
    broken = 0,
    strainS = 0,
    strainPeak = 0,
    extraJ = 0;
  /** v8: per district, its work intervals (the par marker moves only in work). */
  const workSpans = new Map<number, [number, number][]>();
  for (const s of course.stages)
    for (const g of s.segments)
      if (isWork(g) && !arenaStages.has(s.index)) {
        const list = workSpans.get(s.district) ?? [];
        list.push([s.start + g.at, s.start + g.at + g.len]);
        workSpans.set(s.district, list);
      }
  /** v8: metres run per district (uncapped: the flow the gates are fitted against). */
  const ranBy = new Map<number, number>();
  const workBy = (district: number, at: number) => (workSpans.get(district) ?? []).reduce((n, [a, b]) => n + Math.max(0, Math.min(b, at) - a), 0);
  let reserves = 1,
    fill = 0,
    unlockAt = 0,
    lastSlot = -1,
    changedAt = -10,
    pulse = 0,
    active = -1;
  const captures: Soul[] = [];
  let placing = false,
    earned = 0,
    prey = hand.lead;
  let surge = 0,
    qualified = false,
    nextDraft = 0,
    drafts = 0;
  let seal: Soul = souls[Math.floor(ctx.rng() * souls.length)];
  let offer: Offer | null = null,
    tap: unknown,
    armed = false;
  let release = 0,
    pending = false,
    shadow = 0;
  /** One reel per socket (the last one stays after it lands, for the HUD's settle and link). */
  const reels: (Reel | null)[] = sockets.map(() => null);
  const landed = sockets.map(() => true);
  let reelSerial = 0;
  /** A sacrifice waiting for its jackpot to spin up: the hand and the burn were locked at the press. */
  let jackpot: { at: number; fire: number; hand: Hand; strikes: Strike[]; rite?: Tome } | null = null;
  /** Tomes read this ride that already went to the codex (death or the ride's end), and the codex's size. */
  const codexBase = (opts?.unlocks ?? []).filter((u) => /^seen:(tome|rite):/.test(u)).length;
  const codexed = new Set<string>();
  let rites = 0;
  // Dev captures: simOpts.taps = [[t, action], …] presses through the tap path at sim time t.
  const taps = (Array.isArray((opts as { taps?: unknown } | undefined)?.taps) ? (opts as { taps: unknown[] }).taps : [])
    .filter((x): x is [number, string] => Array.isArray(x) && typeof x[0] === 'number' && typeof x[1] === 'string')
    .sort((a, b) => a[0] - b[0]);
  let score = 0;
  let rolls = 0,
    surges = 0,
    casts = 0,
    rips = 0,
    onS = 0,
    powers = 0,
    quads = 0,
    stolen = 0,
    burns = 0,
    fusions = 0,
    devours = 0,
    gorge = 0,
    gorgeAt = -Infinity;
  // Live checkpoints open for a few seconds after a district boundary (every fourth room on the
  // single-district cathedral). Kills before a resume are carried as a base.
  const single = course.stages.every((s) => s.district === course.stages[0].district);
  let boundary = -Infinity,
    killsBase = 0,
    slainBefore = false;
  let banner = '',
    bannerEnd = 0,
    immolation = 0;
  const say = (message: string, s = 2.1) => {
    banner = message;
    bannerEnd = t + s;
  };
  const emit = (type: string, data?: Record<string, string | number | boolean>) =>
    ctx.emit({ type: 'ripcord-' + type, data });
  // Kills feed the build's `killed` hook at the end of the frame (see settle()).
  const killed: KillEvent[] = [];
  const effect = (kind: FxKind, x: number, power = 1, soul?: Soul, foe?: Kind, extra?: Partial<Pick<Effect, 'weight' | 'order' | 'rune'>>) =>
    fx.push({ id: ++serial, at: t, travel: combat.travel, kind, x, power, soul, foe, ...extra, weight: extra?.weight ?? weightFor(kind, power, foe) });
  /** Sim time the music bus last ducked for a hit (the sacrifice or a Rip), -1 none. */
  let mixHole = -1;
  const combat = createCombat(ctx, {
    now: () => t,
    stage: () => where.stage,
    cue: () => cue,
    id: () => ++serial,
    effect,
    score: (n) => (score += n),
    say,
    emit,
    tithe: (n) => tithe('objective', n), // a won set-piece objective (Debt Collector adds its bonus)
    chainBonus: () => build.rules().chainBonus, // Censer Chain threads more victims
    landed: (e) => stakes.hit(e.armor),
    exposure: () => stakes.exposure(),
    dealt: (n, by) => stakes.deal(n, by),
    // v6: with blinds there is one War Temple and its fate is the ending; no blow slays it mid-fight
    mortal: () => !stakes.layers,
    anyPierce: () => !!v8,
    ...(v8 ? { rng: makeRng((courseSeed ^ 0xf0e5) >>> 0) } : {}),
  });
  // Bosses and elites (sim/boss.ts) read the cue only. `simOpts.noBoss` stubs them for tests.
  const noBoss = (opts as { noBoss?: unknown } | undefined)?.noBoss === true;
  const bossFight = createBoss(num, { story: stakes.layers > 0, arena: !!v8 });
  /** A blast landed: elites lose armor, an open Afterimage window strips the Archbishop ×2.5. */
  const bossHit = (power: number, base: number) => {
    if (noBoss) return;
    const extra = bossFight.hit(power, base, t);
    if (extra) combat.breakArmor(extra);
  };
  const available = () => !offer && !jackpot && !stakes.dying && t >= unlockAt && t < duration && cue.moving;
  const ready = () => available() && shadow >= 1;
  const canSwitch = () => !v8 && available() && captures.length > 0 && slots.some((s) => s !== captures[0]);
  /** v8: a banked wild (a capture) lands the Demand on the next off-suit reroll, free. */
  const demandNow = () => v8?.demandOf(where.stage, t) ?? null;
  const wildFor = (index: number) => {
    const d = demandNow();
    return !!v8 && captures.length > 0 && !!d && affinity(slots[index], d) !== 'aligned';
  };
  const usable = (index: number) =>
    available() && landed[index] && (placing ? captures[0] !== slots[index] : reserves >= build.rules().rerollCost || wildFor(index));
  const pool = () => Array.from(new Set(build.teeth()));
  const live = () => landed.slice();
  /** Spinning sockets don't count. With every reel spinning the hand lies dormant (no pulses). */
  const handNow = (): Hand =>
    landed.some(Boolean)
      ? build.hand(slots, landed.every(Boolean) ? undefined : live())
      : { name: 'Rainbow', strength: 1, lead: hand.lead, count: 0, mult: 1, notes: [], passive: 'The reels are spinning', form: null, glow: [] };
  const liveSlots = () => (landed.every(Boolean) ? slots : slots.filter((_, i) => landed[i]));
  /** What socket j will show when a reel stopping at `stop` lands. */
  const shownAt = (j: number, stop: number) => (landed[j] || !reels[j] || reels[j]!.stop >= stop ? (landed[j] ? slots[j] : null) : reels[j]!.strip[reels[j]!.land]);
  /** Start socket `index` spinning toward `target`, stopping no earlier than `earliest`; a stake adds `tease(stake)`. */
  function spin(
    index: number,
    target: Rune,
    kind: Reel['kind'],
    from: number,
    earliest: number,
    minStop = 0,
    tease = (stake: Stake) => (stake === 4 ? quadTeaseS() : stake === 3 ? teaseS() : 0),
  ) {
    const others = (stop: number) =>
      sockets.flatMap((_, j) => {
        const v = j === index ? null : shownAt(j, stop);
        return v ? [v] : [];
      });
    const base = Math.max(earliest, minStop);
    // A reroll never repeats its discard; a jackpot draw (or a kept soul) can land anything.
    const { stake, match } = anticipation(others(base), kind !== 'jackpot' ? slots[index] : (null as unknown as Soul), pool());
    const stop = base + tease(stake as Stake);
    const id = ++reelSerial;
    const land = runesFor(stop - from, stake as Stake);
    const reel: Reel = {
      id,
      index,
      kind,
      start: from,
      stop,
      strip: stripFor({ id, from: slots[index], target, land, pool: pool(), match: stake ? match : undefined }),
      land,
      stake: stake as Stake,
      decay: decayFor(stake as Stake),
    };
    if (stake && match) reel.match = match;
    // The reel tease can carry dread: say now whether this landing will burn out or fuse.
    if (kind !== 'jackpot') {
      const at = (j: number) => (j === index ? target : shownAt(j, stop));
      Object.assign(reel, forecast(index, target, at, kind));
    }
    reels[index] = reel;
    landed[index] = false;
  }
  /** What landing `incoming` at `index` would do, given what socket j shows (`at(j)`, null while spinning). */
  function forecast(index: number, incoming: Rune, at: (j: number) => Rune | null, kind: Reel['kind']): Pick<Reel, 'burn' | 'fuse'> {
    if (isCompound(incoming)) return {};
    if (!v8 && (kind === 'roll' || burnChain() >= 1)) {
      // Clockwise from this socket: the first held opposite burns with it.
      const k = RING.indexOf(index as 0 | 1 | 2 | 3);
      for (let step = 1; step < RING.length; step++) {
        const j = RING[(k + step) % RING.length];
        const v = at(j);
        if (v && opposes(incoming, v)) return { burn: { with: j } };
      }
    }
    const learned = build.learned();
    for (const j of NEIGHBOURS[index]) {
      const v = at(j);
      const into = v && !isCompound(v) ? compoundOf(incoming, v) : undefined;
      if (into && learned.has(into)) return { fuse: { into, freed: j } };
    }
    return {};
  }
  /** A free respin (after a burn or a fusion): no reserve, drawn now, it lands after the others. */
  /** A free respin, starting `delay` s from now (the burn or the merge plays on the still window first). */
  function freeSpin(index: number, delay = 0) {
    const incoming = build.reroll(ctx.rng, slots, index);
    spin(index, incoming, 'free', t + delay, t + delay + freeSpinS(), lastStop() + staggerS());
  }
  /** Latest stop among spinning reels (staggers a new reel behind them). */
  const lastStop = () => Math.max(-Infinity, ...reels.map((r, i) => (r && !landed[i] ? r.stop : -Infinity)));

  function apply(list: readonly Strike[]) {
    if (!list.length) return;
    // A gorged Maw bites bigger: every strike carrying Maw grows with the stacks.
    if (gorge > 0) {
      const k = 1 + gorgeBoost() * gorge;
      list = list.map((s) => (parentsOf(s.form ?? s.soul).includes('Maw') && s.power > 0 ? { ...s, scale: (s.scale ?? 1) * k } : s));
    }
    killed.push(...combat.apply(list));
    for (const s of list) {
      const power = s.power * (s.scale ?? 1);
      bossHit(power, 0.011 * power);
    }
  }
  /** Feed this frame's kills to the build once. Its strikes' own kills wait for the next frame. */
  function settle() {
    for (const e of killed.splice(0)) {
      if (e.by === 'Maw') devour(e);
      apply(build.killed(e));
    }
    const gain = build.drainCharge();
    if (cue.on && !v8) shadow = Math.min(1, shadow + gain);
  }
  /**
   * Maw devours what it kills: it heals (the sustain soul, through Stakes), and devours in quick succession
   * gorge the jaws (up to `gorgeMax` stacks, each `gorgeBoost` more Maw power; they fall away after `gorgeS`).
   */
  function devour(e: KillEvent) {
    devours++;
    gorge = t - gorgeAt <= gorgeS() ? Math.min(gorgeMax(), gorge + 1) : 1;
    gorgeAt = t;
    effect('devour', e.x, gorge, 'Maw', e.kind);
    // Sustain judges the cue like everything else: an off-cue rider's devours don't mend him.
    if (cue.on || (cue.settling && cue.moving)) heal(devourHeal() * (1 + 0.1 * (gorge - 1)));
  }
  function tithe(source: 'objective' | 'elite' | 'rip', base?: number) {
    const n = build.reward(source, base);
    if (n) effect('tithe', 0.5, n);
  }
  function discharge() {
    if (!landed.some(Boolean)) return; // every reel spinning: the hand lies dormant
    do active = (active + 1) % slots.length;
    while (!landed[active]);
    if (landed.every(Boolean)) apply(build.pulse(slots, active));
    else apply(build.pulse(liveSlots(), landed.slice(0, active).filter(Boolean).length));
  }
  /**
   * A press: the outcome is drawn now (ctx.rng), then the socket spins and only counts once it lands
   * (landSocket). A placed capture is no roll: it lands at once. Pressing a spinning socket does nothing.
   */
  function replace(index: number) {
    if (!usable(index)) return;
    const guaranteed = placing;
    // v8: with no reserve to spend, or with a banked wild on an off-suit socket, the wild lands the Demand.
    const wild = wildFor(index);
    // First ride: by about minute 3 the next reroll of an off-lead socket completes a triple.
    const nudge = firstRide && !tripled && t >= 150 && hand.count === 2 && !hand.partner && slots[index] !== hand.lead;
    const incoming = guaranteed ? captures.shift()! : wild ? demandNow()! : nudge ? hand.lead : build.reroll(ctx.rng, slots, index);
    placing = false;
    unlockAt = t + rollGap();
    if (guaranteed) {
      stolen++;
      landSocket(index, incoming, true);
      return;
    }
    if (wild) {
      captures.shift();
      stolen++;
    } else reserves -= build.rules().rerollCost;
    spin(index, incoming, 'roll', t, t + reelS(), lastStop() + staggerS());
    hand = handNow();
  }
  /** A socket lands: it counts again, its roll strikes fire and the hand is told. */
  function landSocket(index: number, incoming: Rune, placed = false) {
    const previous = slots[index];
    const roll = reels[index]?.kind !== 'jackpot' || placed;
    slots = [...slots];
    slots[index] = incoming;
    landed[index] = true;
    hand = handNow();
    if (!roll) {
      if (placing && !slots.some((s) => s !== captures[0])) placing = false;
      changedAt = t;
      lastSlot = -1;
      return;
    }
    const kind = reels[index]?.kind;
    const strikes = build.rolled(incoming, liveSlots(), index);
    if (kind !== 'free') rolls++;
    if (hand.count === 4) quads++;
    if (hand.count >= 3) tripled = true;
    changedAt = t;
    lastSlot = index;
    effect('roll', 0.19, index + 1, soulOfRune(incoming), undefined, isCompound(incoming) ? { rune: incoming } : undefined);
    apply(strikes);
    emit('reroll', { index, previous, incoming, guaranteed: placed, hand: hand.name, ...(kind === 'free' ? { free: true } : {}) });
    if (!placed && kind) settleRunes(index, kind);
  }
  /** After a landing: an opposite burns out (both respin free), else a learned pair fuses (the freed one respins free). */
  function settleRunes(index: number, kind: Reel['kind']) {
    const reel = reels[index]!;
    const now = forecast(index, slots[index], (j) => (landed[j] ? slots[j] : null), kind);
    delete reel.burn;
    delete reel.fuse;
    if (now.burn) {
      const j = now.burn.with;
      const soul = slots[index] as Soul;
      reel.burn = { with: j };
      burns++;
      effect('burn', 0.19, index + 1, soul, undefined, { rune: OPPOSITE[soul] });
      emit('burn', { index, with: j, soul, opposite: OPPOSITE[soul] });
      apply([
        { soul, power: burnPower(), tags: ['wide'], source: 'burn' },
        { soul: OPPOSITE[soul], power: burnPower(), tags: ['wide'], source: 'burn' },
      ]);
      freeSpin(index, respinBurnS());
      freeSpin(j, respinBurnS());
      hand = handNow();
    } else if (now.fuse) {
      const { into, freed } = now.fuse;
      reel.fuse = { into, freed };
      slots = [...slots];
      slots[index] = into;
      fusions++;
      effect('fuse', 0.19, index + 1, soulOfRune(into), undefined, { rune: into });
      emit('fuse', { index, freed, into });
      freeSpin(freed, respinFuseS());
      hand = handNow();
    }
  }
  /** Land every reel whose stop has come. */
  function landReels() {
    for (let i = 0; i < reels.length; i++) {
      const r = reels[i];
      if (r && !landed[i] && t >= r.stop - 1e-9) landSocket(i, r.strip[r.land]);
    }
  }
  /**
   * R paddle: the jackpot. The hand and the burn lock at the press and the souls that replace it are
   * drawn now. All four reels spin up and land left to right; the finisher fires once the last one
   * has landed and the new hand has punched in (fire()).
   */
  function sacrifice() {
    if (!ready()) return;
    shadow = 0;
    v8?.spend();
    const rite = riteNow();
    const burn = build.sacrifice(slots);
    // v8: the cast re-deals only the cold sockets, so the build survives a Rite.
    const keepV8 = v8?.keep();
    const next = slots.map((s, i) => (burn.keep[i] || keepV8?.[i] ? s : build.draw(ctx.rng)));
    // Left to right across the diamond: Z, Y, B, A. Clear first, so each reel's tease sees only
    // the souls that land before it. Only the deciding reel (A) may tease.
    for (let i = 0; i < reels.length; i++) {
      reels[i] = null;
      landed[i] = false;
    }
    [1, 0, 3, 2].forEach((i, k) =>
      spin(i, next[i], 'jackpot', t, t + jackpotLandS() + k * jackpotStaggerS(), k ? lastStop() + jackpotStaggerS() : 0, (stake) =>
        k === 3 && stake ? jackpotTeaseS() : 0,
      ),
    );
    jackpot = { at: t, fire: lastStop() + jackpotPunchS(), hand, strikes: rite ? build.riteStrikes(rite.id, hand) : burn.strikes };
    if (rite) jackpot.rite = rite;
    hand = handNow();
    active = -1;
    pulse = 0;
  }
  /** The Rite R would cast now: a held Rite tome whose recipe sits clockwise in the landed sockets. */
  const riteNow = () => (landed.every(Boolean) ? build.rite(slots) : null);
  /** Maw's sustain and the Rite of Gorging heal through Stakes; the fx shows only when it mends something. */
  function heal(n: number) {
    if (n <= 0 || stakes.dying || stakes.view().health >= 1) return;
    stakes.heal(n);
    effect('heal', HERO_X, Math.round(n * 100));
  }
  /** Read tomes go to the persistent codex (meta.ts via the lobby's `ripcord-codex` event). */
  function toCodex(ids: readonly string[]) {
    const fresh = ids.filter((id) => !codexed.has(id) && !(opts?.unlocks ?? []).includes('seen:' + id));
    for (const id of ids) codexed.add(id);
    if (fresh.length) emit('codex', { ids: fresh.join(',') });
  }
  function fire() {
    const { strength, lead, name, form } = jackpot!.hand;
    const { strikes, rite } = jackpot!;
    jackpot = null;
    casts++;
    effect('shadow', 0.25, strength, lead);
    // A Rite rides on the finisher's beat: the renderer draws it over (or instead of) the Afterimage.
    if (rite) {
      rites++;
      effect('rite', 0.25, strength, lead, undefined, { rune: form ?? lead, weight: 3 });
      emit('rite', { id: rite.id, name: rite.name, strength });
      if (rite.id === 'rite:gorge') heal(riteHeal());
    }
    mixHole = t;
    apply(strikes);
    killed.push(...combat.hurtAll(50));
    // v8: on the road a Rite is a breach: the current heavy shatters and the hero rushes toward the gate.
    if (v8) {
      const g = stakes.gate();
      const m = v8.breach(g && g.state === 'open' ? g.toll : 0, !!rite);
      if (m > 0) stakes.advance(m);
    }
    combat.breakArmor(0.09 * strength);
    bossHit(4 + strength, 0.09 * strength);
    // Score, armor penetration and a temporary cutting frenzy scale with the hand.
    // None buy the physical boss seal, bonus captures or a trainer shortcut.
    score += 125 * strength ** 2;
    immolation = Math.max(immolation, t + 1 + strength);
    say(rite ? rite.name : finishers[lead] + ' ×' + strength, 2.6);
    emit('sacrifice', { hand: name, strength, lead });
    unlockAt = t + 1.2;
  }
  function openDraft() {
    const owned = build.owned().map((c) => cardDef(c.id)?.kind);
    const kind = draftKind(where.stage, {
      aspects: owned.filter((k) => k === 'aspect').length,
      relics: owned.filter((k) => k === 'relic').length,
      drafts: drafts++,
    });
    // A legendary slot without a cracked seal, or a full relic row, falls back to another kind.
    const next =
      build.offer(kind, where.stage, ctx.rng) ?? build.offer('aspect', where.stage, ctx.rng) ?? build.offer('mutation', where.stage, ctx.rng);
    offer = next && { ...next, until: t + span(), at: t };
    armed = false;
  }
  function choose(side: number) {
    if (!offer) return;
    const card = offer.options[Math.max(0, Math.min(offer.options.length - 1, side))];
    build.take(card.id);
    effect('card', 0.22, card.rarity + 1, card.family);
    emit('card', { id: card.id, kind: offer.kind, name: card.name });
    say(card.id === 'leave' ? card.short : card.name + ' taken');
    offer = null;
    armed = false;
    unlockAt = t + rollGap();
    quietUntil = Math.max(quietUntil, t + draftGap());
  }
  /** v8: a timed-out aspect tray leaves the cards on the altar for tithes. */
  function decline() {
    build.take('leave');
    emit('card', { id: 'leave', kind: offer!.kind, name: 'Leave it' });
    say('Tithes taken');
    offer = null;
    armed = false;
    unlockAt = t + rollGap();
    quietUntil = Math.max(quietUntil, t + draftGap());
  }
  /** v8: every plate of an arena broke (an elite's full reward); true off the flag or outside an arena. */
  const platesWon = (stage: typeof where.stage) => {
    const a = v8 ? arenaOf(v8.arenas, stage.index) : null;
    return !a || v8!.arena.states(a.id).every((x) => x === 'broken');
  };
  /** v8: elite and mid-boss plates broken / resolved this ride (the summary). */
  let elitePlates = 0,
    elitePlatesMax = 0;
  /** v8 arena: an elite or the mid boss dies at its finisher surge (earned, or the stage's end); its plates decide
   *  the reward: all broken, the full one (elite tithes, its seal); otherwise the lesser (the kill alone). */
  function slayElite(stage: typeof where.stage) {
    const a = v8 && !noBoss ? arenaOf(v8.arenas, stage.index) : null;
    if (!a || a.kind === 'temple') return;
    for (const e of bossFight.slay(t, platesWon(stage))) bossEvent(e);
  }
  /** v8 arena events: a plate broken or missed, a Rite pinning the boss. */
  function arenaEvent(e: ArenaEvent) {
    const a: ArenaPlan = v8!.arenas[e.arena];
    if (e.type === 'pin') {
      say(e.recipe ? 'Next plate shattered' : 'Pinned', 1.8);
      emit('pin', { arena: e.arena, recipe: e.recipe });
      return;
    }
    const broken = e.type === 'plate-broken';
    const suit = a.plates[e.n].suit;
    if (a.kind === 'temple') stakes.plate(e.n, broken);
    else {
      elitePlatesMax++;
      if (broken) elitePlates++;
      const states = v8!.arena.states(a.id);
      if (!noBoss) bossFight.armorTo(1 - states.filter((x) => x === 'broken').length / Math.max(1, states.length));
    }
    if (broken) effect('break', 0.81, 3, suit, undefined, { weight: 2 });
    say(broken ? suit + ' plate broken' : suit + ' plate holds', 2);
    emit('plate', { arena: e.arena, kind: a.kind, n: e.n, suit, broken, by: broken ? e.by : '' });
  }
  /** Close a finish stage: pay the surge, arm the Rip and remember a cracked seal. */
  function finish(stage = where.stage) {
    if (v8) slayElite(stage);
    const kind = surgeOf(stage);
    if (!kind) return;
    if (qualified) {
      surges++;
      score += 350;
    }
    emit('finish', { room: stage.index, earned: qualified, held: Math.round(surge * 10) / 10 });
    // v8: a missed elite plate still kills the elite at the surge, but its seal stays shut (no legendary draft).
    if (kind === 'seal' && qualified && platesWon(stage)) build.crackSeal(seal);
    if (qualified) tithe('objective');
    pending = combat.chain > 0;
    release = 0;
    if (archbishop(stage) && !combat.dead && !stakes.layers) emit('escaped');
    trainer.save();
  }
  function bossEvent(e: BossEvent) {
    // A slam lands on an off-cue hero; on cue (or settling into a new ask, or while he can't be hurt) he dodges it.
    if (e.type === 'boss-slam') {
      const off = !cue.on && !(cue.settling && cue.moving);
      if (off && stakes.open()) stakes.hurt(slamHurt(), 'slam');
      // v6: off cue just after a hit it rolls over him (no health, no dodge): only on cue, or where he can't be hurt
      // (recovery, settling, respawn grace), does he dodge it
      else if (cue.moving && (!off || stakes.exposure() === 'safe')) effect('dodge', HERO_X, 1, undefined, undefined, { weight: 0 });
    }
    if (e.quiet) return;
    if (e.say) say(e.say);
    emit(e.type, e.data);
    if (e.type === 'boss-knee' || e.type === 'boss-pipe') effect('break', 0.81, 2);
    if (e.type === 'boss-slain') {
      score += 600;
      effect('elite', 0.81, 3);
      if (e.data.full !== false) tithe('elite');
    }
  }
  /** The hanged death: the run ends (cards, relics, hand, tithes, captures and the charge are lost); the ride, the world and the trainer carry on. */
  function hang() {
    if (build.owned().length) fallen = build.name();
    // build.wipe() drops the run and names the read tomes (the codex keeps them); the next run starts
    // from the ride's opening build (the oath's card, dev presets).
    const read = build.wipe();
    build.load(fresh);
    toCodex(read);
    captures.length = 0;
    placing = armed = pending = false;
    offer = jackpot = heldTome = null;
    tomeDue = false;
    combat.resetChain();
    shadow = fill = immolation = pulse = release = 0;
    if (v8) {
      v8.spend();
      v8.setSlack();
    }
    reserves = 1;
    active = -1;
    for (let i = 0; i < reels.length; i++) if (!landed[i]) [reels[i], landed[i]] = [null, true];
    hand = handNow();
    say('Hanged', 2.4);
    emit('death', { run: stakes.run, cause: 'health', tomes: read.join(',') });
  }
  /** A new run: a fresh starting hand while the ride rolls on. */
  function respawn(run: number) {
    slots = sockets.map(() => build.draw(ctx.rng));
    for (let i = 0; i < reels.length; i++) [reels[i], landed[i]] = [null, true];
    hand = handNow();
    prey = hand.lead;
    changedAt = t;
    lastSlot = -1;
    unlockAt = t + rollGap();
    say('Run ' + run, 2);
    emit('respawn', { run });
  }
  function stakeEvents() {
    for (const e of stakes.drain()) {
      if (e.type === 'hurt') effect('hurt', HERO_X, Math.round(e.amount * 100));
      else if (e.type === 'death') {
        effect('death', HERO_X, stakes.deaths);
        hang();
      } else if (e.type === 'respawn') {
        respawn(e.run);
        effect('respawn', HERO_X, e.run);
      } else if (e.type === 'blind-cleared') {
        if (v8) reserves = 3; // v8: a gate reached refills the reroll bank
        tithe('objective', blindTithes());
        tomeDue = true;
        quietUntil = Math.max(quietUntil, t + tollQuiet());
        effect('blind-cleared', 0.81, e.district + 1);
        say('Stripped its ' + e.layer, 2.2);
        emit('blind-cleared', { district: e.district, name: e.name, layer: e.layer });
      } else if (e.type === 'blind-failed') {
        quietUntil = Math.max(quietUntil, t + tollQuiet());
        effect('blind-failed', 0.81, e.district + 1);
        say('Temple keeps its ' + e.layer, 2.2);
        emit('blind-failed', { district: e.district, name: e.name, layer: e.layer });
      } else {
        // The War Temple's fate is decided: its fight ends with it (one Temple: fallen is its only death), and the
        // codex keeps every ending reached.
        if (!noBoss) bossFight.conclude(e.ending, t);
        quietUntil = Math.max(quietUntil, t + endingQuiet());
        if (e.ending === 'fallen') {
          score += 2000;
          emit('boss');
        } else emit('escaped');
        effect('ending', 0.81, e.stripped, undefined, undefined, { weight: 0 });
        emit('ending', { ending: e.ending, stripped: e.stripped, max: e.max });
        const id = 'ending:' + e.ending;
        if (!(opts?.unlocks ?? []).includes('seen:' + id)) emit('codex', { ids: id });
      }
    }
  }
  function input() {
    const { pressed, paddleL, paddleR } = ctx.input();
    if (tap === undefined && taps.length && t >= taps[0][0]) {
      // A dev tap on a socket waits (up to 2 s) until the socket can take it.
      const i = sockets.findIndex((b) => b.face === taps[0][1]);
      if (i < 0 || usable(i) || t - taps[0][0] > 2) tap = taps.shift()![1];
    }
    if (pilot && tap === undefined)
      tap = pilot({
        t,
        offer,
        slots,
        hand,
        ready: ready(),
        capture: captures[0],
        placing,
        canSwitch: canSwitch(),
        canRoll: sockets.map((_, i) => usable(i)),
        recipes: build.tomes().flatMap((b) => (b.recipe ? [b.recipe] : [])),
        rite: riteNow()?.id ?? null,
        ...(v8 ? { v8: viewV8() } : {}),
      });
    const l = armed && Math.abs(paddleL) > paddle(),
      r = armed && Math.abs(paddleR) > paddle();
    if (l || r) armed = false;
    if (Math.max(Math.abs(paddleL), Math.abs(paddleR)) < paddle() / 2) armed = true;
    if (offer) {
      // Left / up / right; the paddles pick the outer cards; timeout takes the preselect.
      const last = offer.options.length - 1;
      if (pressed.has('left') || tap === 'left' || l) choose(0);
      else if (pressed.has('right') || tap === 'right' || r) choose(last);
      else if (last === 2 && (pressed.has('up') || tap === 'up')) choose(1);
      else if (t >= offer.until) {
        // v8: consent. A tray that times out never takes an aspect (a hot soul is a choice), only tithes.
        if (v8 && offer.kind === 'aspect') decline();
        else choose(offer.preselect);
      }
    } else if (v8 && (l || tap === 'store' || tap === 'slack')) {
      // (nothing invested off suit: a stray squeeze must not leave a Slack the rider can't see)
      if (v8.canSlack) v8.toggle();
    } else if (l || tap === 'store') {
      if (canSwitch()) placing = !placing;
    } else if (r || tap === 'cast') sacrifice();
    else {
      const index = sockets.findIndex((b) => pressed.has(b.face) || pressed.has(b.arrow) || tap === b.face);
      if (index !== -1) replace(index);
    }
    tap = undefined;
  }
  /** v8: the hand as the strain controller reads it. */
  function handIn() {
    const aspects = Object.fromEntries(Object.entries(build.state().aspects).map(([soul, a]) => [soul, (a?.level ?? -1) + 1]));
    return {
      t,
      at: where,
      slots,
      landed,
      rank: hand.name,
      aspects,
      suspended: !!offer || !!stakes.dying,
      erg: cue.erg,
      ergCap: ctx.profile.settings.ergCapFtpFraction,
      loadFtp: trainer.planLoad(where),
    };
  }
  /** v8 after the trainer tick: the held share, auto-slip, the Rite, the heavy and the metres. Returns the flow. */
  function roadV8(dt: number, turns: number) {
    const core = v8!;
    const bike = ctx.bike();
    const plan = cue.plan!;
    const { metres, flow } = core.after({
      t,
      dt,
      at: where,
      on: cue.on,
      settling: cue.settling,
      moving: cue.moving,
      rpm: cue.rpm,
      low: cue.low,
      cueRpm: cue.hooks.cadence,
      erg: cue.erg,
      planW: plan.watts,
      loadW: plan.loadFtp * ctx.profile.ftp,
      power3s: bike.power3s,
      turns: stakes.dying ? 0 : turns,
      cutsPerRev: blades(),
      offCuePower: offCuePower(),
      dying: !!stakes.dying,
      missed: stakes.missedShare,
    });
    if (metres > 0) {
      stakes.advance(metres);
      ranBy.set(where.stage.district, (ranBy.get(where.stage.district) ?? 0) + metres);
    }
    if (core.applied > 0) {
      strainS += dt;
      strainPeak = Math.max(strainPeak, core.applied);
      extraJ += Math.max(0, Math.min(bike.power3s - plan.watts, plan.watts * core.applied)) * dt;
    }
    for (const e of core.drain()) {
      if (e.type === 'slip') {
        slips++;
        emit('slip');
      } else if (e.type === 'slack') emit('slack', { on: e.on });
      else if (e.type === 'heavy') heavies++;
      else if (e.type === 'heavy-broken') {
        broken++;
        effect('break', 0.3, 2, demandNow() ?? undefined, 'brute', { weight: e.by === 'rite' ? 2 : 1 });
      } else if (e.type === 'plate-broken' || e.type === 'plate-missed' || e.type === 'pin') arenaEvent(e);
    }
    shadow = core.charge;
    return flow;
  }
  /** v8: snapshot.v8 (the renderer's seam; HUD art is step 2). */
  function viewV8(): V8View {
    const g = stakes.gate();
    let gate: V8View['gate'] = null;
    if (g) {
      const total = workBy(g.district, Infinity);
      const par = total > 0 ? (g.toll * workBy(g.district, t)) / total : 0;
      gate = {
        metres: Math.round(g.dealt),
        par: Math.round(par),
        toll: g.toll,
        gapS: Math.round(((g.dealt - par) / v8!.runMps) * 10) / 10,
        district: g.district,
        flow: Math.round(((ranBy.get(g.district) ?? 0) / Math.max(1, v8!.runMps * total)) * 1000) / 1000,
      };
    }
    return v8!.view({ stage: where.stage, seg: where.seg, t, gate, wilds: captures.length });
  }
  function update(dt: number) {
    if (t >= duration) return;
    t = Math.min(duration, t + dt);
    if (duration - t < 1e-6) t = duration;
    const before = where.sec;
    const prev = where.stage;
    where = course.at(t);
    const { stage, sec } = where;
    if (stage !== prev) {
      if (stage.district !== prev.district || (single && stage.index % 4 === 0)) boundary = t;
      finish(prev);
      qualified = false;
      surge = 0;
      build.enterStage(local(stage, t));
      if (stage.draftAt !== undefined) nextDraft = t + stage.draftAt;
    }
    if (v8) {
      // Inside an arena the wheel's local teeth follow the plate suit lit at each bell.
      const d = v8.demandOf(stage, t);
      if (d) build.setLocal(d);
    }
    const strainIn = v8 ? v8.begin(handIn(), dt) : undefined;
    sentStrain = strainIn?.strain ?? 0;
    cue = trainer.tick(where, t, dt, strainIn);
    fx = fx.filter((f) => t - f.at < 2.6);
    stakes.tick({ t, dt, moving: cue.moving, on: cue.on, settling: cue.settling, pace: where.seg.pace });
    stakeEvents();
    // A paid blind offers a tome (Souls' build.offer) once nothing else is open.
    if (tomeDue && !offer && !jackpot && !stakes.dying) {
      tomeDue = false;
      heldTome = build.offer('tome', where.stage, ctx.rng);
    }
    if (heldTome && !offer && !jackpot && !stakes.dying && t >= quietUntil) {
      offer = { ...heldTome, until: t + span(), at: t };
      heldTome = null;
    }
    if (jackpot && t >= jackpot.fire - 1e-9) fire();
    landReels();
    if (nextDraft && t >= nextDraft && t >= quietUntil && !offer && extra?.drafts !== false) {
      nextDraft = 0;
      openDraft();
    }
    input();
    if (v8) {
      // An ease (a hot socket pressed, Slack, a picker) lands in this same tick.
      const now = v8.recheck(handIn());
      if (now.strain < sentStrain - 1e-12) {
        trainer.ease(now.strain, now.notches);
        sentStrain = now.strain;
      }
    }
    // Lock the advertised prize at the first warning. Rerolls before it steer the hunt.
    const huntAt = where.seg.at + where.seg.len - warning();
    if (cue.road.hunt && before < huntAt && sec >= huntAt) prey = hand.lead;
    // v8 retires soul trials (Strain is the hand-shaped ask).
    const awakened = v8 ? null : challenges.update(stage, sec, hand, cue, dt);
    if (awakened) {
      powers++;
      tithe('objective');
      score += awakened.strength * 160;
      reserves = Math.min(3, reserves + 1);
      immolation = Math.max(immolation, t + awakened.strength + 1);
      // The trial's shape came from the hand's form: the strike leads with the first leg and takes the form.
      const lead = awakened.phases[0].soul;
      apply([{ soul: lead, power: 4 + awakened.strength, tags: [], source: 'trial', form: awakened.rune }]);
      emit('awaken', { soul: lead, rune: awakened.rune, strength: awakened.strength });
      say(awakened.rune + ' awakened');
    }
    if (cue.on) {
      onS += dt;
      if (!v8) shadow = Math.min(1, shadow + dt / chargeS());
      if (cue.push && !cue.settling) {
        surge += dt;
        if (!qualified && surge >= earnS()) {
          qualified = true;
          const sealed = surgeOf(stage) === 'seal';
          if (!sealed) {
            // A wild chip: it waits until the rider arms it (L paddle or tap). Rerolls keep working.
            captures.push(prey);
            if (oath === 'gallows') captures.push(prey); // Oath of Gallows: captures ×2
            earned++;
          }
          say(sealed ? 'Seal cracked' : prey + ' captured');
          effect('pick', 0.22);
          // v8 arena: the War Temple's final chase earned (it falls if every plate broke too).
          const fin = templeArena?.finisher;
          if (fin && t >= fin.start - 1e-9 && t <= fin.end + 1e-9) stakes.chase();
        }
      }
    }
    const crank = ctx.bike().crankRevs;
    const turns = cue.moving ? Math.max(0, crank - prevRev) : 0;
    prevRev = crank;
    rev += turns;
    // Hanged, the hero swings nothing; the world keeps moving.
    const cuts = stakes.dying ? 0 : Math.floor(rev * blades()) - Math.floor((rev - turns) * blades());
    killed.push(...combat.step(dt, turns, cuts, { hand, slots: liveSlots(), mods: build.mods(), burning: t < immolation, qualified }));
    const flow = v8 ? roadV8(dt, turns) : undefined;
    if (!noBoss) {
      const { seg, segSec } = where;
      const { on, settling } = cue;
      const input = { t, dt, stage, seg, segSec, on, settling, armor: combat.armor, dead: combat.dead, qualified, ...(flow !== undefined ? { flow } : {}) };
      for (const e of bossFight.tick(input)) bossEvent(e);
      // v8 arena: an elite falls the moment its finisher surge is earned.
      const fin = v8?.arena.active?.finisher;
      if (qualified && fin && t >= fin.start - 1e-9) slayElite(stage);
      if (t === duration) for (const e of bossFight.end(t)) bossEvent(e);
    }
    if (pending) {
      if (cue.on) release += dt;
      if (release >= releaseS() || sec >= ripDeadline()) {
        if (release >= releaseS()) {
          rips++;
          // Censer Chain and The Ripcord detonate again; each detonation scales the hurt.
          const blasts = build.rules().rip;
          score += combat.chain * 15 * blasts.reduce((a, b) => a + b, 0);
          say('Rip ×' + combat.chain, 1.9);
          effect('rip', 0.21, combat.chain);
          emit('rip', { chain: combat.chain });
          mixHole = t;
          // Threaded victims detonate in order (fx `detonate` with `order`); the blast's kills burst
          // after them, left to right. Censer Chain and The Ripcord detonate again, each scaled.
          const first = fx.length;
          const { order, kills } = combat.release();
          killed.push(...kills);
          for (const k of blasts.slice(1)) killed.push(...combat.hurtAll(50 * k, 'rip'));
          fx.slice(first)
            .filter((f) => f.kind === 'kill')
            .sort((a, b) => a.x - b.x)
            .forEach((f, i) => (f.order = order.length + i));
          tithe('rip');
        } else say('Chain slipped');
        pending = false;
        combat.resetChain();
      }
    }
    if (cue.moving) {
      const rate = cue.on ? 1 : miss();
      if (reserves < 3 && oath !== 'gallows') {
        fill += (dt * rate) / rollS();
        if (fill >= 1) {
          fill -= 1;
          reserves++;
          effect('pick', 0.19);
        }
      }
      if (!stakes.dying) pulse += (turns * rate * (hand.count >= 3 ? 1.35 : 1)) / pulseRevs();
      if (pulse >= 1) {
        pulse -= 1;
        discharge();
      }
    }
    settle();
    if (gorge && t - gorgeAt > gorgeS()) gorge = 0;
    stakeEvents();
    if (t === duration) {
      ctx.resistance.clear('ripcord');
      toCodex(build.tomes().map((x) => x.id));
    }
  }
  function checkpointData(): Checkpoint {
    const n = { reserves, fill, shadow, drafts, score, rolls, surges, casts, rips, onS, powers, quads, stolen, earned };
    return {
      v: 1,
      courseSeed,
      t,
      rev,
      serial,
      slots: [...slots],
      mods: build.mods(),
      history: [],
      build: build.save(),
      captures: [...captures],
      seal,
      prey,
      nums: { ...n, kills: killsBase + combat.kills, ...combat.totals() },
      flags: { rare: false, tripled, dead: slainBefore || combat.dead },
      stakes: stakes.save(),
      ...(v8 ? { v8: v8.save() } : {}),
    };
  }
  function restore(c: Checkpoint) {
    t = c.t;
    rev = c.rev;
    serial = c.serial;
    slots = [...c.slots];
    // An older checkpoint carries mutation names and a cracked-seal flag instead of the build.
    if (c.build) build.load(c.build);
    else {
      for (const m of c.mods) if (m !== 'Kennel' || oath !== 'wolves') build.take(m.toLowerCase().replace(/ /g, '-'));
      if (c.flags.rare) build.crackSeal(c.seal);
    }
    captures.splice(0, captures.length, ...c.captures);
    seal = c.seal;
    prey = c.prey;
    ({ reserves, fill, shadow, drafts, score, rolls, surges, casts, rips, onS, powers, quads, stolen, earned } = c.nums);
    killsBase = c.nums.kills;
    combat.carry(c.nums);
    ({ tripled } = c.flags);
    slainBefore = c.flags.dead;
    if (c.stakes) stakes.load(c.stakes);
    if (c.v8 && v8) v8.load(c.v8);
    where = course.at(t);
    build.enterStage(local(where.stage, t));
    hand = build.hand(slots);
    boundary = t;
    unlockAt = t + 1;
  }
  if (resumed) restore(resumed);
  /** The script hooks: the trial band (autopilots), and under v8 the strained target (the rider holds it) unless the
   *  pilot rides only the plan (`boost-slip`). */
  function hooksNow(trial: ReturnType<typeof challenges['update']> | typeof challenges.current, sec: number) {
    const base = pilot ? trialHooks(cue.hooks, trial ?? null, sec, ctx.profile.ftp) : cue.hooks;
    if (!v8) return base;
    if (mode === 'boost-slip') return { ...base, planFtp: base.powerFtp };
    const s = v8.applied;
    const powerFtp = s > 0 ? (cue.erg ? Math.min(ctx.profile.settings.ergCapFtpFraction, base.powerFtp * (1 + s)) : base.powerFtp * (1 + s)) : base.powerFtp;
    return { ...base, powerFtp, planFtp: base.powerFtp };
  }
  function snapshot() {
    const countdown = cue.road.left;
    const trial = v8 ? null : challenges.current;
    const { stage, sec } = where;
    const preview = trial && sec < trial.start;
    const view: StageView & { label: string } = {
      index: stage.index,
      count: course.stages.length,
      piece: stage.piece,
      theme: stage.theme,
      district: stage.district,
      districtName: stage.districtName,
      /** Player-facing district name (districtName stays the renderers' key). */
      label: districtLabel(stage),
      name: stage.name,
      boss: stage.boss,
      ...(v8 ? { nextBoss: course.stages[stage.index + 1]?.boss } : {}),
      start: stage.start,
      len: stage.len,
    };
    return {
      t,
      duration,
      room: stage.index,
      stage: view,
      seg: { pace: where.seg.pace, label: where.seg.label, left: cue.road.left },
      timeline: course.window(t, 120),
      surgeKind: surgeOf(stage),
      sec,
      cue,
      hooks: hooksNow(trial, sec),
      /** v8 (sim/v8.ts): Demand, sockets, Strain, the gate, heavies, the Rite. Absent with the flag off. */
      ...(v8 ? { v8: viewV8() } : {}),
      rev,
      travel: combat.travel,
      velocity: combat.velocity,
      enemies: combat.enemies,
      objective: combat.objective,
      knocked: combat.knocked,
      combo: combat.combo,
      fx,
      mixHole,
      /** Health, the run, the hanged beat and the district's blind (sim/stakes.ts). */
      stakes: stakes.view(),
      slots,
      wheel: build.teeth(),
      /** Every card's name, for the ending's build card (meta.buildName finds the mutations). */
      mods: build.view(slots).cards.map((c) => c.name),
      build: build.view(slots),
      offer,
      hand,
      trial,
      chain: combat.chain,
      pending,
      shadow,
      placing,
      canSwitch: canSwitch(),
      ready: ready(),
      reserves,
      fill,
      canRoll: sockets.map((_, i) => usable(i)),
      active,
      pulse,
      lastSlot,
      changedAt,
      /** v4 souls: tomes held this run, the Rite R would cast (its recipe sits in the sockets), tomes in the codex. */
      tomes: build.tomes(),
      rite: ((r) => (r ? { id: r.id, name: r.name, recipe: r.recipe ?? [] } : null))(riteNow()),
      /** Maw's gorge: stacks (0 none) and the sim time of the last devour. */
      gorge: { stacks: gorge, at: Number.isFinite(gorgeAt) ? gorgeAt : -1 },
      codex: codexBase + [...codexed].filter((id) => !(opts?.unlocks ?? []).includes('seen:' + id)).length,
      /** Per socket: its latest reel (spinning while t < stop; the HUD settles and links after). */
      reels: reels.map((r) => r),
      /** A sacrifice spinning up: the finisher fires at `fire`. */
      jackpot: jackpot ? { at: jackpot.at, fire: jackpot.fire, strength: jackpot.hand.strength, lead: jackpot.hand.lead } : null,
      armor: combat.armor,
      /** The War Temple is dead: slain in the cathedral, or (rides with blinds) its fate is `fallen`. */
      dead: slainBefore || combat.dead || stakes.ending === 'fallen',
      kills: killsBase + combat.kills,
      oath,
      scars: opts?.scars ?? [],
      minutes,
      bossHp: combat.bossHp(),
      boss: noBoss ? null : bossFight.view(),
      score,
      prey,
      seal,
      qualified,
      capture: captures[0] as Soul | undefined,
      surge: Math.min(1, surge / earnS()),
      sealLeft: Math.max(0, Math.ceil(earnS() - surge)),
      banner: t < bannerEnd ? banner : '',
      warning: preview ? 'trial' : countdown <= warning() && cue.road.next ? (cue.road.hunt ? 'push' : 'room') : '',
      countdown: preview ? trial.start - sec : countdown,
    };
  }
  return {
    update,
    snapshot,
    hooks: () => hooksNow(v8 ? null : challenges.current, where.sec),
    isOver: () => t >= duration,
    checkpoint: () =>
      t - boundary > 4 || t >= duration || offer || tomeDue || heldTome || pending || jackpot || stakes.dying || !landed.every(Boolean) || challenges.current ? null : checkpointData(),
    receive(action: unknown) {
      tap = action;
    },
    hud() {
      const controls: ControlHint[] = offer
        ? [
            ...offer.options.map((card, i, all) => ({
              button: (i === 0 ? 'left' : i === all.length - 1 ? 'right' : 'up') as ControlHint['button'],
              label: card.name,
              active: true,
            })),
            { button: 'paddles', label: 'Choose', active: true },
          ]
        : [
            ...sockets.flatMap(({ face, arrow }, i) =>
              [face, arrow].map((button) => ({
                button,
                label: placing ? 'Place ' + captures[0] : 'Reroll ' + slots[i],
                active: usable(i),
              })),
            ),
            {
              button: 'paddles',
              label:
                [v8 ? (v8.canSlack ? 'L • ' + (v8.slack ? 'Arm' : 'Ease') : '') : canSwitch() ? 'L • ' + (placing ? 'Store' : 'Place') : '', ready() ? 'R • ' + (riteNow()?.name ?? 'Sacrifice') : '']
                  .filter(Boolean)
                  .join(' / ') || 'Sacrifice',
              active: ready() || canSwitch() || !!v8?.canSlack,
            },
          ];
      // First ride: the coach waits for the first reroll and never blocks anything.
      const cues: CoachCue[] =
        firstRide && t > 20 && t < duration && !offer && (rolls === 0 || t - changedAt < 1.2)
          ? [{ id: 'ripcord.first-reroll', kind: 'teach', priority: 1, show: { button: sockets[0].face, text: 'Reroll one soul to change the hand' }, learned: rolls > 0 }]
          : [];
      return { gears: cue.sim, controls, touchControls: [], ...(cues.length ? { cues } : {}) };
    },
    summary: () => ({
      score,
      kills: killsBase + combat.kills,
      objectives: combat.objectives.won,
      setPieces: combat.objectives.set,
      knocks: combat.knocks,
      rerolls: rolls,
      quartets: quads,
      surges,
      captures: earned,
      placed: stolen,
      awakenings: powers,
      rips,
      sacrifices: casts,
      burns,
      fusions,
      rites,
      devours,
      onCue: Math.round((onS / Math.max(1, t)) * 100) + '%',
      archbishop: stakes.layers
        ? { fallen: 'Slain', crippled: 'Crippled', whole: 'Escaped', none: 'Unfinished' }[stakes.ending ?? 'none']
        : slainBefore || combat.dead
          ? 'Slain'
          : where.stage.index < course.stages.length - 1
            ? 'Unfinished'
            : 'Escaped',
      build: build.owned().length || !fallen ? build.name() : fallen,
      tithes: build.view(slots).tithes,
      elites: [...bossFight.slain].filter((id) => id !== 'archbishop').length,
      scars: bossFight.scarLine(),
      runs: stakes.run,
      deaths: stakes.deaths,
      blinds: stakes.cleared,
      ...(stakes.layers ? { ending: ENDING_NAMES[stakes.ending ?? 'none'] } : {}),
      ...(v8
        ? {
            v8: 1,
            gates: stakes.layers ? stakes.cleared + '/' + stakes.gates : '0/0',
            plates: templeArena && stakes.layers ? stakes.platesBroken + '/' + templeArena.plates.length : '0/0',
            elitePlates: elitePlates + '/' + elitePlatesMax,
            heavies,
            heaviesBroken: broken,
            slips,
            strainS: Math.round(strainS),
            strainPeak: Math.round(strainPeak * 1000) / 1000,
            strainKj: Math.round(extraJ / 100) / 10,
          }
        : {}),
    }),
    dispose() {
      ctx.resistance.clear('ripcord');
      ctx.resistance.useVirtualGears(false);
    },
  } satisfies GameSim;
}
