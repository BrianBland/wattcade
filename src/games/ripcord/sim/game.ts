import type { GameContext, GameSim, ControlHint, CoachCue } from '../../../contracts';
import { ride } from './ride';
import { ELITE_NAMES, buildCourse, districtLabel, surgeOf } from './course';
import { createStakes, planBlinds } from './stakes';
import { readTiming } from './archetypes';
import { createCombat, HERO_X } from './combat';
import { createBoss, type BossEvent } from './boss';
import { createAutopilot, isAutopilot } from './autopilot';
import { makeRng } from '../../../core/rng';
import { createBuild, finishers, sockets, type Hand } from './build';
import { draftKind } from './offers';
import { cardDef } from './cards';
import { anticipation, runesFor, stripFor, type Reel, type Stake } from './reel';
import { compoundOf, isCompound, NEIGHBOURS, OPPOSITE, parentsOf, SOUL_LIST as souls, soulOfRune } from './souls';
import type { Effect, FxKind, KillEvent, Kind, Offer, Rune, Soul, StageView, Strike, Tome } from './types';
import { affinity, createV8, isWork, workSeconds, type V8View } from './v8';
import { arenaOf, type ArenaEvent, type ArenaPlan } from './arena';
import { deepen, hasPerk, patronCard } from './forge';
import { createOverkill, TIER_NAMES, type OverkillEnd } from './overkill';
import { powerCurve, typicalShape } from '../../../progression/powerProfile';

// The orchestrator: the clock, input, hand and prizes. Content lives in course.ts, enemies in combat.ts,
// souls and mutations in build.ts.
export type State = ReturnType<ReturnType<typeof createSim>['snapshot']>;
/** The Forge at daybreak: what is on the anvil for the ichor he has, and a purchase (false: he can't afford it). The lobby
 *  wrapper owns the save; a ride without one has no Forge. */
export type ForgeDeps = { stall(): Offer | null; buy(id: string): boolean };
/** Ride options from the lobby (sim/lobby.ts) or simOpts. 20 minutes, no patron, the plain road and no onboarding by default. */
export type RideOpts = {
  seed?: number;
  minutes?: 20 | 32 | 45;
  /** The soul he rides for (forge.ts): its aspect from the start, its opposite off the wheel. */
  patron?: Soul | null;
  /** How many of the Depths' rules are on. */
  depth?: number;
  /** What the Forge has made for him (perks). */
  forged?: readonly string[];
  forge?: ForgeDeps;
  firstRide?: boolean;
  unlocks?: readonly string[];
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
  /** The build engine's save (cards, deck edits, tithes, a waiting seal). */
  build: unknown;
  captures: Soul[];
  seal: Soul;
  prey: Soul;
  nums: Record<(typeof counters)[number], number> & { objectives?: number; setPieces?: number; knocks?: number };
  flags: { tripled: boolean };
  /** The rest of the summary's counters (a save from before them counts from zero). */
  tallies?: Record<string, number>;
  /** Health, runs, deaths and the blinds (sim/stakes.ts). */
  stakes?: unknown;
  /** Slack, the Rite's charge and the boss rooms (sim/v8.ts). */
  v8?: unknown;
};
/** Juice weight per effect (render/juice.ts): 1 tick, 2 heavy (brute/armored kills, big spells, knock), 3 huge (big rips, the sacrifice, a boss kill). */
const WEIGHTS: Partial<Record<FxKind, Effect['weight']>> = {
  shadow: 3, boss: 3, elite: 3, death: 3, 'blind-cleared': 3, 'blind-failed': 3, respawn: 2, knock: 2, hurt: 1, break: 1, detonate: 1,
};
export const weightFor = (kind: FxKind, power: number, foe?: Kind): Effect['weight'] => {
  if (kind === 'kill') return power >= 2 || foe === 'brute' ? 2 : 1;
  if (kind === 'rip') return power >= 10 ? 3 : 2;
  if (kind === 'spell') return power >= 5 ? 2 : 0;
  return WEIGHTS[kind] ?? 0;
};
/** The War Temple's fate as the summary reads it (`none`: the ride ended before its district did). */
const ENDING_NAMES = { fallen: 'Fallen', crippled: 'Crippled', whole: 'Whole', none: 'Unfinished' } as const;
/** Seconds the build sheet stays up when nobody puts it away. */
const SHEET_S = 14;
const counters = [
  'reserves', 'fill', 'shadow', 'drafts', 'score', 'rolls', 'surges', 'casts', 'rips', 'onS',
  'quads', 'stolen', 'earned', 'kills',
] as const;

export function createSim(ctx: GameContext, opts?: RideOpts) {
  const minutes = opts?.minutes ?? 20,
    patron = opts?.patron ?? null,
    depth = opts?.depth ?? 0,
    forged = opts?.forged ?? [],
    firstRide = !!opts?.firstRide,
    resumed = opts?.resume;
  const courseSeed = resumed?.courseSeed ?? Math.floor(ctx.rng() * 2 ** 32);
  const course = buildCourse({
    minutes,
    rng: makeRng(courseSeed),
    timing: readTiming(ctx.tuning.num.bind(ctx.tuning)),
  });
  // The autopilot draws from its own fork, so a ride without it keeps the exact same stream.
  const mode = (opts as { autopilot?: unknown } | undefined)?.autopilot;
  const pilot = isAutopilot(mode) ? createAutopilot(mode, makeRng(Math.floor(ctx.rng() * 2 ** 32))) : null;
  const { duration } = course;
  const trainer = ride(ctx);
  const num = deepen(ctx.tuning.num.bind(ctx.tuning), depth);
  // Ride and roll (sim/v8.ts): Demand suits, Strain, heavies, the boss rooms and the distance gate.
  const v8 = makeV8();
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
  const gateFlow = num('v8GateFlow', 0.6, 0.3, 1, 0.01, 'A gate sits at this share of the district free-run distance');
  // Boss rooms (sim/arena.ts): a room's stages race inside it, so road gates skip them; the War Temple's plates
  // stand for its heart.
  const arenaStages = new Set(v8.arenas.flatMap((a) => a.stages));
  const templeArena = v8.arenas.find((a) => a.kind === 'temple')!;
  // Stakes (sim/stakes.ts): health, the hanged death and one gate per district.
  const districtStages = (d: number) => course.stages.filter((s) => s.district === d);
  const stakes = createStakes(
    num,
    planBlinds(course, {
      name: (d) => {
        const boss = districtStages(d).find((s) => s.boss)?.boss;
        return boss ? ELITE_NAMES[boss] : districtLabel(districtStages(d)[0]) + ' toll';
      },
      skip: (d) => districtStages(d).every((s) => s.piece === 'escape'),
    }),
    {
      // The toll is distance to the gate: a share of the district's free run.
      toll: (p) => Math.round(v8.runMps * workSeconds(course, p.district, arenaStages) * gateFlow()),
      plates: templeArena.plates.map((p) => p.suit + ' plate'),
    },
  );
  const overkill = createOverkill(num, (s) => powerCurve(ctx.profile).at(s).w);
  const vaultTithes = num('vaultTithes', 5, 0, 20, 1, 'Tithes in the second vault (the third holds this much more, and a legendary)'),
    overTithes = num('overkillTithes', 3, 0, 12, 1, 'Tithes per overkill tier on a surge (a third of it on a sprint)'),
    overRite = num('overkillRite', 0.3, 0, 1, 0.05, 'Share of a Rite an overkill tier charges on a surge (a third of it on a sprint)'),
    overRip = num('overkillRip', 0.5, 0, 2, 0.1, 'Each overkill tier throws the Rip after it this much further'),
    tripleTithes = num('tripleTithes', 1, 0, 5, 1, 'Tithes for rolling a Triple'),
    quartetTithes = num('quartetTithes', 3, 0, 10, 1, 'Tithes for rolling a Quartet'),
    quartetRite = num('quartetRite', 0.1, 0, 0.5, 0.05, 'Share of a Rite a rolled Quartet charges');
  const blindTithes = num('blindTithes', 4, 0, 12, 1, 'Tithes for paying a blind'),
    slamHurt = num('bossSlamHurt', 0.07, 0, 0.5, 0.01, 'Health a boss slam takes from an off-cue hero');
  let tomeDue = false,
    /** The last hanged run's build name, for an ending reached before the new run has drafted a card. */
    fallen = '';
  const rollS = num('rollS', 20, 10, 40, 0.5);
  const riteHeal = num('riteHeal', 0.25, 0, 0.6, 0.05);
  const earnS = num('surgeHoldS', 9, 5, 12, 0.5);
  const releaseS = num('releaseS', 1, 0.3, 3, 0.1),
    stipendTithes = num('stipendTithes', 15, 0, 50, 1, 'Tithes a ride starts with, once Blood Money is forged'),
    heirloomAt = num('heirloomAtS', 45, 2, 120, 1, 'Seconds into the ride an Heirloom deals its relics'),
    forgeAt = num('forgeAtS', 12, 4, 40, 1, 'The Forge opens this far into daybreak'),
    forgeS = num('forgeS', 25, 8, 90, 1, 'Seconds the Forge waits for a choice'),
    span = num('choiceS', 10, 4, 22, 1, 'Seconds a card tray stays open before it takes the preselect');
  // The tray never opens on a toll's payoff or straight after another pick (v6: no stacked drafts).
  const tollQuiet = num('tollQuietS', 3, 0, 8, 0.5, 'Seconds after a toll resolves before a tray may open'),
    draftGap = num('draftGapS', 8, 0, 30, 1, 'Seconds after a pick before the next tray may open');
  const endingQuiet = num('endingQuietS', 10, 0, 20, 0.5, "Seconds after the War Temple's fate is decided before a tray may open (its fate plays on the road)");
  /** No tray opens before this (a toll's payoff, the last pick's gap). */
  let quietUntil = 0;
  /** The stage whose market has opened (one in every easy stage, once its draft is out of the way). */
  let marketed = -1;
  const marketAt = num('marketAtS', 30, 15, 45, 1, 'Seconds into an easy stage before the market opens');
  /** Trays won on the road (a paid toll's tome, the last vault's legendary), held until the payoff has played. */
  const held: Omit<Offer, 'until' | 'at'>[] = [];
  /** An Heirloom still to deal (a resumed ride dealt it long ago). */
  let heirloom = hasPerk(forged, 'heirloom') && !resumed;
  /** The vault's legendary still to be drawn; the tier of the surge a Rip is waiting on. */
  let vaultDue = false,
    ripTier = 0;
  /** Overkill, vaults and landed sets, for the summary. */
  const tiers = [0, 0, 0, 0];
  let vaultsOpened = 0,
    setsRolled = 0,
    bestW = 0;
  const blades = num('cutsPerRev', 2, 1, 4, 1),
    warning = num('warningS', 8, 5, 10, 1);
  const ripDeadline = num('ripDeadlineS', 6, 4, 7, 0.25);
  const ripMetres = num('ripMetres', 1.5, 0, 6, 0.25, 'A Rip throws him this many metres toward the gate for every foe on the chain');
  const pulseRevs = num('pulseRevs', 3.6, 2, 7, 0.1),
    miss = num('offCueRate', 0.28, 0, 0.6, 0.01);
  const paddle = num('paddle', 0.6, 0.3, 0.9, 0.05),
    rollGap = num('rollGapS', 0.44, 0.25, 0.9, 0.01);
  // Slot reels (sim/reel.ts): a reroll spins before it counts; a triple or quartet in play spins longer.
  const reelS = num('reelS', 0.9, 0.5, 1.6, 0.05),
    teaseS = num('reelTeaseS', 0.55, 0.2, 1, 0.05),
    quadTeaseS = num('reelQuadTeaseS', 0.85, 0.3, 1.2, 0.05),
    staggerS = num('reelStaggerS', 0.3, 0.15, 0.6, 0.01);
  // A learned pair fuses and the freed socket respins free, once the fusing soul has arrived on the still window
  // (Deck's FUSE_MERGE_S 0.26).
  const freeSpinS = num('freeSpinS', 0.75, 0.4, 1.4, 0.05),
    respinFuseS = num('respinFuseS', 0.26, 0, 1, 0.02);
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
  const extra = opts as { build?: unknown; drafts?: unknown } | undefined; // simOpts: preset card ids, `drafts: false`
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const build = createBuild({
    tuning: { num },
    unlocks: opts?.unlocks ?? [],
    ban: patron ? [OPPOSITE[patron]] : [],
  });
  let where = course.at(0);
  /** The wheel's two local teeth are the stage's Demand (inside a boss room, the plate suit lit at `at`). */
  const local = (stage: typeof where.stage, at: number) => ({ ...stage, faction: v8.demandOf(stage, at) ?? stage.faction });
  build.enterStage(local(where.stage, 0));
  if (patron) build.take(patronCard(patron));
  if (hasPerk(forged, 'stipend')) build.reward('objective', stipendTithes());
  for (const id of strings(extra?.build)) build.take(id);
  /** The build a new run starts from (the patron's card, dev presets): `hang` restores it after `build.wipe()`. */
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
  let cue = trainer.tick(where, 0, 0, { strain: 0, notches: 0 });
  /** The Strain the trainer was sent this tick, and run-long readouts for the summary. */
  let sentStrain = 0,
    slips = 0,
    heavies = 0,
    broken = 0,
    strainS = 0,
    strainPeak = 0,
    extraJ = 0;
  /** Per district, its work intervals (the par marker moves only in work). */
  const workSpans = new Map<number, [number, number][]>();
  for (const s of course.stages)
    for (const g of s.segments)
      if (isWork(g) && !arenaStages.has(s.index)) {
        const list = workSpans.get(s.district) ?? [];
        list.push([s.start + g.at, s.start + g.at + g.len]);
        workSpans.set(s.district, list);
      }
  /** Metres run per district (uncapped: the flow the gates are fitted against). */
  const ranBy = new Map<number, number>();
  const workBy = (district: number, at: number) => (workSpans.get(district) ?? []).reduce((n, [a, b]) => n + Math.max(0, Math.min(b, at) - a), 0);
  /** Rerolls he can hold. */
  const bank = hasPerk(forged, 'fourth') ? 4 : 3;
  let reserves = 1,
    fill = 0,
    unlockAt = 0,
    lastSlot = -1,
    changedAt = -10,
    pulse = 0,
    active = -1;
  const captures: Soul[] = [];
  let earned = 0,
    prey = hand.lead;
  let surge = 0,
    qualified = false,
    nextDraft = resumed ? 0 : (where.stage.draftAt ?? 0),
    drafts = 0;
  let seal: Soul = souls[Math.floor(ctx.rng() * souls.length)];
  let offer: Offer | null = null,
    tap: unknown,
    armed = false;
  let release = 0,
    pending = false,
    /** The Rite's charge, 0..1 (sim/v8.ts: work above the plan). */
    shadow = 0;
  /** One reel per socket (the last one stays after it lands, for the HUD's settle and link). */
  const reels: (Reel | null)[] = sockets.map(() => null);
  const landed = sockets.map(() => true);
  /** How many of a kind he held as each socket was pressed: a set pays only when the roll made it. */
  const heldCount = sockets.map(() => 0);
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
    quads = 0,
    stolen = 0,
    fusions = 0,
    devours = 0,
    gorge = 0,
    gorgeAt = -Infinity;
  // Live checkpoints open for a few seconds after a district boundary. Kills before a resume are carried as a base.
  let boundary = -Infinity,
    killsBase = 0;
  let sheetEnd = -1;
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
    struck: (s, power) => v8.strike(s, power, t),
    landed: (e) => stakes.hit(e.armor),
    exposure: () => stakes.exposure(),
    // (a boss fights him alone: only its own blows reach him in its room)
    duel: () => !noBoss && !!v8.arena.active,
    rng: makeRng((courseSeed ^ 0xf0e5) >>> 0),
  });
  // Bosses and elites (sim/boss.ts) read the cue only. `simOpts.noBoss` stubs them for tests.
  const noBoss = (opts as { noBoss?: unknown } | undefined)?.noBoss === true;
  const bossFight = createBoss(num);
  const available = () => !offer && !jackpot && !stakes.dying && t >= unlockAt && t < duration && cue.moving;
  const ready = () => available() && shadow >= 1;
  /** A banked wild (a capture) lands the Demand on the next off-suit reroll, free. */
  const demandNow = () => v8.demandOf(where.stage, t);
  const wildFor = (index: number) => {
    const d = demandNow();
    return captures.length > 0 && !!d && affinity(slots[index], d) !== 'aligned';
  };
  const usable = (index: number) =>
    available() && landed[index] && (reserves >= build.rules().rerollCost || wildFor(index));
  const pool = () => Array.from(new Set(build.teeth()));
  const live = () => landed.slice();
  /** Spinning sockets don't count. With every reel spinning the hand lies dormant (no pulses). */
  const handNow = (): Hand =>
    landed.some(Boolean)
      ? build.hand(slots, landed.every(Boolean) ? undefined : live())
      : { name: 'Rainbow', strength: 1, lead: hand.lead, count: 0, mult: 1, notes: [], form: null, glow: [] };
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
    const { stake, match } = anticipation(others(base), kind !== 'jackpot' ? slots[index] : null, pool());
    const stop = base + tease(stake);
    const id = ++reelSerial;
    const land = runesFor(stop - from, stake);
    const reel: Reel = {
      id,
      index,
      kind,
      start: from,
      stop,
      strip: stripFor({ id, from: slots[index], target, land, pool: pool(), match: stake ? match : undefined }),
      land,
      stake: stake,
    };
    if (stake && match) reel.match = match;
    reels[index] = reel;
    landed[index] = false;
  }
  /** The learned pair `incoming` makes with a landed neighbour of `index`, if any. */
  function fuseAt(index: number, incoming: Rune): Reel['fuse'] {
    if (isCompound(incoming)) return;
    const learned = build.learned();
    for (const j of NEIGHBOURS[index]) {
      const v = landed[j] ? slots[j] : null;
      const into = v && !isCompound(v) ? compoundOf(incoming, v) : undefined;
      if (into && learned.has(into)) return { into, freed: j };
    }
  }
  /** A free respin (after a fusion): no reserve, drawn now, it starts `delay` s from now (the merge plays on the still
   *  window first) and lands after the others. */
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
  }
  /** Feed this frame's kills to the build once. Its strikes' own kills wait for the next frame. */
  function settle() {
    for (const e of killed.splice(0)) {
      if (e.by === 'Maw') devour(e);
      apply(build.killed(e));
    }
    const gain = build.drainCharge();
    if (cue.on) v8.feed(gain);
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
    return n;
  }
  function discharge() {
    if (!landed.some(Boolean)) return; // every reel spinning: the hand lies dormant
    do active = (active + 1) % slots.length;
    while (!landed[active]);
    if (landed.every(Boolean)) apply(build.pulse(slots, active));
    else apply(build.pulse(liveSlots(), landed.slice(0, active).filter(Boolean).length));
    v8.pack(combat.pack, t);
  }
  /**
   * A press: the outcome is drawn now (ctx.rng), then the socket spins and only counts once it lands
   * (landSocket). Pressing a spinning socket does nothing.
   */
  function replace(index: number) {
    if (!usable(index)) return;
    // A banked wild lands the Demand on an off-suit socket.
    const wild = wildFor(index);
    // First ride: by about minute 3 the next reroll of an off-lead socket completes a triple.
    const nudge = firstRide && !tripled && t >= 150 && hand.count === 2 && !hand.partner && slots[index] !== hand.lead;
    const incoming = wild ? demandNow()! : nudge ? hand.lead : build.reroll(ctx.rng, slots, index);
    unlockAt = t + rollGap();
    if (wild) {
      captures.shift();
      stolen++;
    } else reserves -= build.rules().rerollCost;
    heldCount[index] = hand.count;
    spin(index, incoming, 'roll', t, t + reelS(), lastStop() + staggerS());
    hand = handNow();
  }
  /** A socket lands: it counts again, its roll strikes fire and the hand is told. */
  function landSocket(index: number, incoming: Rune) {
    const previous = slots[index];
    const kind = reels[index]?.kind;
    slots = [...slots];
    slots[index] = incoming;
    landed[index] = true;
    hand = handNow();
    if (kind === 'jackpot') {
      changedAt = t;
      lastSlot = -1;
      return;
    }
    const strikes = build.rolled(incoming, liveSlots(), index);
    if (kind !== 'free') rolls++;
    // A set he rolled himself pays.
    if (kind === 'roll' && hand.count >= 3 && hand.count > heldCount[index]) {
      setsRolled++;
      tithe('objective', hand.count === 4 ? quartetTithes() : tripleTithes());
      if (hand.count === 4) v8.feed(quartetRite());
    }
    if (hand.count === 4) quads++;
    if (hand.count >= 3) tripled = true;
    changedAt = t;
    lastSlot = index;
    effect('roll', 0.19, index + 1, soulOfRune(incoming), undefined, isCompound(incoming) ? { rune: incoming } : undefined);
    apply(strikes);
    emit('reroll', { index, previous, incoming, hand: hand.name, ...(kind === 'free' ? { free: true } : {}) });
    if (kind) settleRunes(index);
  }
  /** After a landing: a learned pair fuses (the freed socket respins free). */
  function settleRunes(index: number) {
    const reel = reels[index]!;
    const fuse = fuseAt(index, slots[index]);
    if (fuse) {
      const { into, freed } = fuse;
      reel.fuse = fuse;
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
    v8.spend();
    const rite = riteNow();
    const burn = build.sacrifice(slots);
    v8.feed(build.drainCharge()); // (Hubcap Halo gives some of it back)
    // The cast re-deals only the cold sockets, so the build survives a Rite.
    const warm = v8.keep();
    const next = slots.map((s, i) => (burn.keep[i] || warm[i] ? s : build.draw(ctx.rng)));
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
    // On the road a Rite is a breach: the current heavy shatters and the hero rushes toward the gate.
    const g = stakes.gate();
    const m = v8.breach(g && g.state === 'open' ? g.toll : 0, !!rite);
    if (m > 0) stakes.advance(m);
    apply(strikes);
    killed.push(...combat.hurtAll(50));
    // Score and a temporary cutting frenzy scale with the hand.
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
      build.offer(kind, ctx.rng) ?? build.offer('aspect', ctx.rng) ?? build.offer('mutation', ctx.rng);
    offer = next && { ...next, until: t + span(), at: t };
    armed = false;
  }
  function choose(side: number) {
    if (!offer) return;
    const i = Math.max(0, Math.min(offer.options.length - 1, side)),
      card = offer.options[i],
      price = offer.prices?.[i];
    if (offer.kind === 'forge') {
      // (too dear: the tray stays up)
      if (!opts?.forge?.buy(card.id)) return say('Needs ' + (price! - (offer.purse ?? 0)) + ' more ichor', 2);
      say('Forged • ' + card.name, 2.4);
      effect('pick', 0.22, card.rarity + 1, card.family);
      emit('forged', { id: card.id });
      offer = null;
      armed = false;
      anvil = t + 1.5;
      return;
    }
    if (price !== undefined) bought++;
    if (price !== undefined) build.buy(card.id, price);
    else build.take(card.id);
    effect('card', 0.22, card.rarity + 1, card.family);
    emit('card', { id: card.id, kind: offer.kind, name: card.name });
    if (card.id === 'leave') say(card.short);
    offer = null;
    armed = false;
    unlockAt = t + rollGap();
    quietUntil = Math.max(quietUntil, t + draftGap());
  }
  /** When the Forge may next open (-1: it is done for this ride); cards bought at the market; the first stage of daybreak. */
  let anvil = 0,
    bought = 0;
  const dawn = course.stages.findIndex((s) => s.piece === 'escape');
  /** A timed-out aspect tray leaves the cards on the altar for tithes. */
  function decline() {
    build.take('leave');
    emit('card', { id: 'leave', kind: offer!.kind, name: 'Leave it' });
    say('Tithes taken');
    offer = null;
    armed = false;
    unlockAt = t + rollGap();
    quietUntil = Math.max(quietUntil, t + draftGap());
  }
  /** Every plate of a boss room broke (an elite's full reward); true outside one. */
  const platesWon = (stage: typeof where.stage) => {
    const a = arenaOf(v8.arenas, stage.index);
    return !a || v8.arena.states(a.id).every((x) => x === 'broken');
  };
  /** Elite and mid-boss plates broken / resolved this ride (the summary). */
  let elitePlates = 0,
    elitePlatesMax = 0;
  /** An elite or the mid boss dies at its finisher surge (earned, or the stage's end); its plates decide
   *  the reward: all broken, the full one (elite tithes, its seal); otherwise the lesser (the kill alone). */
  function slayElite(stage: typeof where.stage) {
    const a = noBoss ? null : arenaOf(v8.arenas, stage.index);
    if (!a || a.kind === 'temple') return;
    for (const e of bossFight.slay(t, platesWon(stage))) bossEvent(e);
  }
  /** Boss room events: a plate broken or missed, a Rite pinning the boss. */
  function arenaEvent(e: ArenaEvent) {
    const a: ArenaPlan = v8.arenas[e.arena];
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
    }
    const states = v8.arena.states(a.id);
    if (!noBoss) bossFight.armorTo(1 - states.filter((x) => x === 'broken').length / Math.max(1, states.length));
    if (broken) effect('break', 0.81, 3, suit, undefined, { weight: 2 });
    say(broken ? suit + ' plate broken' : suit + ' plate holds', 2);
    emit('plate', { arena: e.arena, kind: a.kind, n: e.n, suit, broken, by: broken ? e.by : '' });
  }
  /** Close a finish stage: pay the surge, arm the Rip and remember a cracked seal. */
  function finish(stage = where.stage) {
    ripTier = 0;
    const over = overkill.end();
    if (over) overdone(over);
    slayElite(stage);
    const kind = surgeOf(stage);
    if (!kind) return;
    if (qualified) {
      surges++;
      score += 350;
    }
    emit('finish', { room: stage.index, earned: qualified, held: Math.round(surge * 10) / 10 });
    // A missed elite plate still kills the elite at the surge, but its seal stays shut (no legendary draft).
    if (kind === 'seal' && qualified && platesWon(stage)) build.crackSeal(seal);
    if (qualified) tithe('objective');
    pending = combat.chain > 0;
    release = 0;
    trainer.save();
  }
  /** An effort is over: what he put on top of its ask is paid. */
  function overdone(o: OverkillEnd) {
    tiers[o.tier]++;
    if (!o.tier) return;
    if (o.best) bestW = Math.max(bestW, o.avg);
    const share = o.surge ? 1 : 1 / 3;
    const paid = tithe('objective', Math.max(1, Math.round(overTithes() * o.tier * share)));
    v8.feed(overRite() * o.tier * share);
    if (o.surge) ripTier = o.tier;
    score += 200 * o.tier;
    effect('overkill', HERO_X, o.tier, hand.lead, undefined, { weight: o.surge && o.tier > 1 ? 3 : 2 });
    say(TIER_NAMES[o.tier] + (o.best ? ' • your best ' : ' • ') + o.avg + ' ' + o.unit + ' • +' + paid + (paid === 1 ? ' tithe' : ' tithes'), 3);
    emit('overkill', { tier: o.tier, avg: o.avg, unit: o.unit, best: o.best, surge: o.surge });
  }
  function bossEvent(e: BossEvent) {
    // A slam lands on an off-cue hero; on cue (or settling into a new ask, or while he can't be hurt) he dodges it.
    if (e.type === 'boss-slam') {
      const off = !cue.on && !(cue.settling && cue.moving);
      if (off && stakes.open()) {
        stakes.hurt(slamHurt(), 'slam');
        v8.arena.slam();
      }
      // Off cue just after a hit it rolls over him (no health, no dodge): only on cue, or where he can't be hurt
      // (recovery, settling, respawn grace), does he dodge it.
      else if (cue.moving && (!off || stakes.exposure() === 'safe')) effect('dodge', HERO_X, 1, undefined, undefined, { weight: 0 });
    }
    if (e.quiet) return;
    if (e.say) say(e.say);
    emit(e.type, e.data);
    if (e.type === 'boss-slain') {
      if (qualified || e.data.full) score += 600;
      effect('elite', 0.81, 3);
      if (e.data.full !== false) tithe('elite');
    }
  }
  /** The hanged death: the run ends (cards, relics, hand, tithes, captures and the charge are lost); the ride, the world and the trainer carry on. */
  function hang() {
    if (build.owned().length) fallen = build.name();
    // build.wipe() drops the run and names the read tomes (the codex keeps them); the next run starts
    // from the ride's opening build (the patron's card, dev presets), and his best card if he forged a Keepsake.
    const keep = hasPerk(forged, 'keepsake') ? build.best() : null;
    const read = build.wipe();
    build.load(fresh);
    if (keep && !build.view([]).cards.some((c) => c.id === keep)) build.take(keep);
    toCodex(read);
    captures.length = 0;
    armed = pending = false;
    offer = jackpot = null;
    held.length = 0;
    tomeDue = vaultDue = false;
    combat.resetChain();
    shadow = fill = immolation = pulse = release = 0;
    v8.spend();
    v8.setSlack();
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
        reserves = bank; // a gate reached refills the reroll bank
        tithe('objective', blindTithes());
        tomeDue = true;
        quietUntil = Math.max(quietUntil, t + tollQuiet());
        effect('blind-cleared', 0.81, e.district + 1);
        say('Stripped its ' + e.layer, 2.2);
        emit('blind-cleared', { district: e.district, name: e.name, layer: e.layer });
      } else if (e.type === 'vault') {
        // Past the gate: rerolls, tithes and a wild in the second vault; more tithes and a legendary in the last.
        vaultsOpened++;
        tithe('objective', vaultTithes() * (e.n - 1));
        if (e.n === 2) {
          reserves = bank;
          captures.push(prey);
        } else vaultDue = true;
        quietUntil = Math.max(quietUntil, t + tollQuiet());
        effect('vault', 0.81, e.n);
        say(e.n === 2 ? 'Vault open' : 'Last vault open', 2.2);
        emit('vault', { district: e.district, n: e.n });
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
        canRoll: sockets.map((_, i) => usable(i)),
        recipes: build.tomes().flatMap((b) => (b.recipe ? [b.recipe] : [])),
        rite: riteNow()?.id ?? null,
        v8: viewV8(),
      });
    if (tap === 'build') {
      // The build sheet is only a view: it opens over the ride for a while, and shuts on a second tap.
      sheetEnd = t < sheetEnd ? -1 : t + SHEET_S;
      tap = undefined;
    }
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
        // Consent: a tray that times out never takes an aspect (a hot soul is a choice), only tithes.
        if (offer.kind === 'aspect') decline();
        else if (offer.prices) offer = null; // (he keeps his tithes)
        else choose(offer.preselect);
      }
    } else if (l || tap === 'slack') {
      // (nothing invested off suit: a stray squeeze must not leave a Slack the rider can't see)
      if (v8.canSlack) v8.toggle();
    } else if (r || tap === 'cast') sacrifice();
    else {
      const index = sockets.findIndex((b) => pressed.has(b.face) || pressed.has(b.arrow) || tap === b.face);
      if (index !== -1) replace(index);
    }
    tap = undefined;
  }
  /** The hand as the strain controller reads it. */
  function handIn() {
    const aspects = Object.fromEntries(Object.entries(build.state().aspects).map(([soul, a]) => [soul, (a?.level ?? -1) + 1]));
    return {
      t,
      at: where,
      slots,
      landed,
      rank: hand.name,
      bite: hand.bite,
      wild: hand.wild,
      aspects,
      suspended: !!offer || !!stakes.dying,
      erg: cue.erg,
      ergCap: ctx.profile.settings.ergCapFtpFraction,
      loadFtp: trainer.planLoad(where),
    };
  }
  /** After the trainer tick: the held share, auto-slip, the Rite, the heavy and the metres. */
  function road(dt: number, turns: number) {
    const bike = ctx.bike();
    const { plan } = cue;
    const { metres } = v8.after({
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
    if (v8.applied > 0) {
      strainS += dt;
      strainPeak = Math.max(strainPeak, v8.applied);
      extraJ += Math.max(0, Math.min(bike.power3s - plan.watts, plan.watts * v8.applied)) * dt;
    }
    for (const e of v8.drain()) {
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
    shadow = v8.charge;
  }
  /** snapshot.v8 (the renderer's seam). */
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
        gapS: Math.round(((g.dealt - par) / v8.runMps) * 10) / 10,
        district: g.district,
        flow: Math.round(((ranBy.get(g.district) ?? 0) / Math.max(1, v8.runMps * total)) * 1000) / 1000,
        ran: Math.round(g.ran),
        vaults: g.vaults,
        marks: g.marks.map(Math.round),
      };
    }
    return v8.view({ stage: where.stage, seg: where.seg, t, gate, wilds: captures.length });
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
      if (stage.district !== prev.district) boundary = t;
      finish(prev);
      qualified = false;
      surge = 0;
      build.enterStage(local(stage, t));
      if (stage.draftAt !== undefined) nextDraft = t + stage.draftAt;
    }
    // Inside a boss room the wheel's local teeth follow the plate suit lit at each bell.
    const suit = v8.demandOf(stage, t);
    if (suit) build.setLocal(suit);
    const strainIn = v8.begin(handIn(), dt);
    sentStrain = strainIn.strain;
    cue = trainer.tick(where, t, dt, strainIn);
    fx = fx.filter((f) => t - f.at < 2.6);
    stakes.tick({ t, dt, moving: cue.moving, on: cue.on, settling: cue.settling, pace: where.seg.pace });
    stakeEvents();
    // A paid blind offers a tome (Souls' build.offer) once nothing else is open.
    if (tomeDue && !offer && !jackpot && !stakes.dying) {
      tomeDue = false;
      const tome = build.offer('tome', ctx.rng);
      if (tome) held.push(tome);
    }
    if (vaultDue && !offer && !jackpot && !stakes.dying) {
      vaultDue = false;
      const prize = build.vault(ctx.rng);
      if (prize) held.push(prize);
    }
    if (heirloom && t >= heirloomAt() && !offer && !jackpot && !stakes.dying) {
      heirloom = false;
      const relics = build.offer('relic', ctx.rng);
      if (relics) held.push(relics);
    }
    if (held.length && !offer && !jackpot && !stakes.dying && t >= quietUntil) offer = { ...held.shift()!, until: t + span(), at: t };
    if (jackpot && t >= jackpot.fire - 1e-9) fire();
    landReels();
    if (nextDraft && t >= nextDraft && t >= quietUntil && !offer && extra?.drafts !== false) {
      nextDraft = 0;
      openDraft();
    }
    // The market: in every easy stage, for a rider with tithes to spend.
    if (marketed !== stage.index && stage.segments[0].pace === 'easy' && sec >= marketAt() && stage.district > 0 && stage.piece !== 'escape' && t >= quietUntil && !offer && !held.length && !jackpot && !stakes.dying && extra?.drafts !== false) {
      marketed = stage.index;
      const stall = build.offer('shop', ctx.rng);
      if (stall) offer = { ...stall, until: t + span(), at: t };
    }
    // The Forge: in the cool-down, once the War Temple's fate has played, until he leaves it or has spent what he can.
    if (opts?.forge && stage.piece === 'escape' && anvil >= 0 && t >= anvil && sec >= (stage.index === dawn ? forgeAt() : 0) && !offer && !held.length && !jackpot && !stakes.dying && duration - t > 12) {
      const on = opts.forge.stall();
      anvil = -1;
      if (on) offer = { ...on, until: Math.min(duration - 6, t + forgeS()), at: t };
    }
    input();
    // An ease (a hot socket pressed, Slack, a picker) lands in this same tick.
    const eased = v8.recheck(handIn());
    if (eased.strain < sentStrain - 1e-12) {
      trainer.ease(eased.strain, eased.notches);
      sentStrain = eased.strain;
    }
    // Lock the advertised prize at the first warning. Rerolls before it steer the hunt.
    const huntAt = where.seg.at + where.seg.len - warning();
    if (cue.road.hunt && before < huntAt && sec >= huntAt) prey = hand.lead;
    if (cue.on) {
      onS += dt;
      if (cue.push && !cue.settling) {
        surge += dt;
        if (!qualified && surge >= earnS()) {
          qualified = true;
          const sealed = surgeOf(stage) === 'seal';
          if (!sealed) {
            // A wild: the next reroll of an off-suit socket lands the Demand.
            captures.push(prey);
            earned++;
          }
          say(sealed ? 'Seal cracked' : prey + ' captured');
          effect('pick', 0.22);
          // The War Temple's final chase earned (it falls if every plate broke too).
          const fin = templeArena.finisher;
          if (fin && t >= fin.start - 1e-9 && t <= fin.end + 1e-9) stakes.chase();
        }
      }
    }
    const go = cue.push || where.seg.pace === 'sprint';
    const over = overkill.tick({
      dt,
      key: go ? stage.index + ':' + where.seg.at : '',
      surge: cue.push,
      sec: where.segSec,
      len: where.seg.len,
      moving: cue.moving && !stakes.dying,
      erg: cue.erg,
      watts: ctx.bike().power3s,
      askW: cue.plan.watts,
      rpm: cue.rpm,
      cueRpm: cue.hooks.cadence,
    });
    if (over) overdone(over);
    const crank = ctx.bike().crankRevs;
    const turns = cue.moving ? Math.max(0, crank - prevRev) : 0;
    prevRev = crank;
    rev += turns;
    // Hanged, the hero swings nothing; the world keeps moving.
    const cuts = stakes.dying ? 0 : Math.floor(rev * blades()) - Math.floor((rev - turns) * blades());
    killed.push(...combat.step(dt, turns, cuts, { hand, slots: liveSlots(), mods: build.mods(), burning: t < immolation, qualified }));
    road(dt, turns);
    if (!noBoss) {
      for (const e of bossFight.tick({ t, stage, seg: where.seg, qualified, free: v8.arena.free, plate: v8.arena.plate })) bossEvent(e);
      // An elite falls the moment its finisher surge is earned.
      const fin = v8.arena.active?.finisher;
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
          // The blast throws him down the road: some metres for every foe on the chain, again for each detonation.
          // An overdone surge throws him further.
          const thrown = order.length * ripMetres() * blasts.reduce((a, b) => a + b, 0) * (1 + overRip() * ripTier);
          stakes.advance(thrown);
          ranBy.set(where.stage.district, (ranBy.get(where.stage.district) ?? 0) + thrown);
        } else say('Chain slipped');
        pending = false;
        combat.resetChain();
      }
    }
    if (cue.moving) {
      const rate = cue.on ? 1 : miss();
      if (reserves < bank) {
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
    const n = { reserves, fill, shadow, drafts, score, rolls, surges, casts, rips, onS, quads, stolen, earned };
    return {
      v: 1,
      courseSeed,
      t,
      rev,
      serial,
      slots: [...slots],
      build: build.save(),
      captures: [...captures],
      seal,
      prey,
      nums: { ...n, kills: killsBase + combat.kills, ...combat.totals() },
      flags: { tripled },
      tallies: { vaultsOpened, setsRolled, bought, fusions, rites, devours, elitePlates, elitePlatesMax, heavies, broken, slips, strainS, strainPeak, extraJ, bestW, tier1: tiers[1], tier2: tiers[2], tier3: tiers[3] },
      stakes: stakes.save(),
      v8: v8.save(),
    };
  }
  function restore(c: Checkpoint) {
    t = c.t;
    rev = c.rev;
    serial = c.serial;
    slots = [...c.slots];
    build.load(c.build);
    captures.splice(0, captures.length, ...c.captures);
    seal = c.seal;
    prey = c.prey;
    ({ reserves, fill, shadow, drafts, score, rolls, surges, casts, rips, onS, quads, stolen, earned } = c.nums);
    killsBase = c.nums.kills;
    combat.carry(c.nums);
    ({ tripled } = c.flags);
    const k = (key: string) => c.tallies?.[key] ?? 0;
    [vaultsOpened, setsRolled, bought, fusions, rites, devours] = ['vaultsOpened', 'setsRolled', 'bought', 'fusions', 'rites', 'devours'].map(k);
    [elitePlates, elitePlatesMax, heavies, broken, slips] = ['elitePlates', 'elitePlatesMax', 'heavies', 'broken', 'slips'].map(k);
    [strainS, strainPeak, extraJ, bestW] = ['strainS', 'strainPeak', 'extraJ', 'bestW'].map(k);
    [tiers[1], tiers[2], tiers[3]] = ['tier1', 'tier2', 'tier3'].map(k);
    if (c.stakes) stakes.load(c.stakes);
    if (c.v8) v8.load(c.v8);
    where = course.at(t);
    build.enterStage(local(where.stage, t));
    hand = build.hand(slots);
    boundary = t;
    unlockAt = t + 1;
  }
  if (resumed) restore(resumed);
  /** The script hooks: the strained target (the rider holds it) unless the pilot rides only the plan (`boost-slip`). */
  function hooksNow() {
    const base = cue.hooks;
    if (mode === 'boost-slip') return { ...base, planFtp: base.powerFtp };
    const s = v8.applied;
    const powerFtp = s > 0 ? (cue.erg ? Math.min(ctx.profile.settings.ergCapFtpFraction, base.powerFtp * (1 + s)) : base.powerFtp * (1 + s)) : base.powerFtp;
    return { ...base, powerFtp, planFtp: base.powerFtp };
  }
  function snapshot() {
    const countdown = cue.road.left;
    const { stage, sec } = where;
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
      nextBoss: course.stages[stage.index + 1]?.boss,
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
      hooks: hooksNow(),
      /** Ride and roll (sim/v8.ts): Demand, sockets, Strain, the gate, heavies, the Rite, the boss room. */
      v8: viewV8(),
      rev,
      travel: combat.travel,
      velocity: combat.velocity,
      enemies: combat.enemies,
      objective: combat.objective,
      knocked: combat.knocked,
      fx,
      mixHole,
      /** Health, the run, the hanged beat and the district's blind (sim/stakes.ts). */
      stakes: stakes.view(),
      slots,
      /** Every card's name, for the ending's build card (meta.buildName finds the mutations). */
      mods: build.view(slots).cards.map((c) => c.name),
      build: build.view(slots),
      /** The build sheet is open (tapped open from the strip or Pause). */
      sheet: t < sheetEnd && !offer,
      offer,
      hand,
      chain: combat.chain,
      pending,
      shadow,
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
      codex: codexBase + [...codexed].filter((id) => !(opts?.unlocks ?? []).includes('seen:' + id)).length,
      /** Per socket: its latest reel (spinning while t < stop; the HUD settles and links after). */
      reels: reels.map((r) => r),
      /** A sacrifice spinning up: the finisher fires at `fire`. */
      jackpot: jackpot ? { at: jackpot.at, fire: jackpot.fire, strength: jackpot.hand.strength, lead: jackpot.hand.lead } : null,
      /** The War Temple is dead (its fate is `fallen`). */
      dead: stakes.ending === 'fallen',
      kills: killsBase + combat.kills,
      patron,
      depth,
      vaults: vaultsOpened,
      /** Rerolls he can hold. */
      bank,
      minutes,
      boss: noBoss ? null : bossFight.view(),
      score,
      prey,
      seal,
      qualified,
      surge: Math.min(1, surge / earnS()),
      /** A surge or a sprint under way: what he averages and the marks past its ask (sim/overkill.ts). */
      overkill: overkill.view(),
      sealLeft: Math.max(0, Math.ceil(earnS() - surge)),
      banner: t < bannerEnd ? banner : '',
      warning: countdown <= warning() && cue.road.next ? (cue.road.hunt ? 'push' : 'room') : '',
      countdown,
    };
  }
  return {
    update,
    snapshot,
    hooks: hooksNow,
    isOver: () => t >= duration,
    checkpoint: () =>
      t - boundary > 4 || t >= duration || offer || tomeDue || vaultDue || held.length || pending || jackpot || stakes.dying || !landed.every(Boolean) ? null : checkpointData(),
    receive(action: unknown) {
      tap = action;
    },
    /** A word from the layer round the ride (a bounty paid). */
    notice(text: string) {
      say(text, 3);
      effect('pick', 0.22, 2);
    },
    menuActions: () => (t < duration ? [{ id: 'build', label: 'Your build and souls', action: 'build' }] : []),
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
                label: 'Reroll ' + slots[i],
                active: usable(i),
              })),
            ),
            {
              button: 'paddles',
              label:
                [v8.canSlack ? 'L • ' + (v8.slack ? 'Arm' : 'Ease') : '', ready() ? 'R • ' + (riteNow()?.name ?? 'Sacrifice') : '']
                  .filter(Boolean)
                  .join(' / ') || 'Sacrifice',
              active: ready() || v8.canSlack,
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
      wilds: stolen,
      rips,
      sacrifices: casts,
      vaults: vaultsOpened,
      overkills: tiers[1] + tiers[2] + tiers[3],
      godslayers: tiers[3],
      bestSurge: bestW,
      sets: setsRolled,
      bought,
      platesBroken: elitePlates + stakes.platesBroken,
      fusions,
      rites,
      devours,
      onCue: Math.round((onS / Math.max(1, t)) * 100) + '%',
      archbishop: { fallen: 'Slain', crippled: 'Crippled', whole: 'Escaped', none: 'Unfinished' }[stakes.ending ?? 'none'],
      build: build.owned().length || !fallen ? build.name() : fallen,
      tithes: build.view(slots).tithes,
      elites: [...bossFight.slain].filter((id) => id !== 'archbishop').length,
      scars: bossFight.scarLine(),
      runs: stakes.run,
      deaths: stakes.deaths,
      blinds: stakes.cleared,
      ending: ENDING_NAMES[stakes.ending ?? 'none'],
      gates: stakes.cleared + '/' + stakes.gates,
      plates: stakes.platesBroken + '/' + templeArena.plates.length,
      elitePlates: elitePlates + '/' + elitePlatesMax,
      heavies,
      heaviesBroken: broken,
      slips,
      strainS: Math.round(strainS),
      strainPeak: Math.round(strainPeak * 1000) / 1000,
      strainKj: Math.round(extraJ / 100) / 10,
    }),
    dispose() {
      ctx.resistance.clear('ripcord');
      ctx.resistance.useVirtualGears(false);
    },
  } satisfies GameSim & { notice(text: string): void };
}
