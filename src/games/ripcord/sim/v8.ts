import { makeRng } from '../../../core/rng';
import { askFtp, RECOVERY } from './archetypes';
import { arenaOf, createArena, planArenas, suitAt, type ArenaEvent, type ArenaView } from './arena';
import { shuffle } from './course';
import { isCompound, OPPOSITE, parentsOf, SOUL_LIST } from './souls';
import type { Course, CourseAt, Num, Pace, Rune, Segment, Soul, Stage, Strike } from './types';

// Ride and roll: the rules that tie the hand to the legs. Pure: no ctx, no DOM. Every stage has a Demand suit (the district's home cult, a rival incursion, or the War Temple's four).
// Matching it is free; an invested suit (its aspect level = 1–3 pips) sitting off suit runs hot: Strain adds 5 % of
// the plan per notch (1 neutral, 2 opposed) on steady work and interval efforts (VO2 ONs, overs), holding 2 s and
// ramping 1.5 %/s, easing in the same tick; the personal ceiling binds per segment.
// Uninvested off-suit souls run cold. Edge = rank × the mean socket factor sets how fast marked heavies break; a
// heavy holds the hero, and distance (only in work, on the plan's pace) pays the district's gate. Riding above the
// plan charges the Rite.

type Affinity = 'aligned' | 'neutral' | 'opposed';
type Home = Soul | 'contested' | 'all' | 'none';
/** District home cults (a remap is one row). `contested` rotates every stage, `all` is the War Temple's four. Keyed on
 *  `districtName` (the renderers' key; the labels are Night Market, Bone Foundry, Maglev Kennels, Scrapyard). */
const HOME: Readonly<Record<string, Home>> = {
  'Red Quarter': 'Blood',
  Foundry: 'Maw',
  'Kennel Line': 'Volt',
  Ossuary: 'Siren',
  'Bell yard': 'contested',
  Cathedral: 'all',
  'Clockwork cathedral': 'all',
  Daybreak: 'none',
};
/** Steady paces Strain may sit on (at least `v8StrainMinS` long): never recoveries, warm-up, sprints, surges or ramps. */
const STEADY: ReadonlySet<Pace> = new Set<Pace>(['tempo', 'threshold', 'grind', 'spin', 'under']);
/** Interval efforts Strain sits on whatever their length (2026-12-21): VO2 ONs and the overs of over-unders. The
 *  personal ceiling at twice the rep's length is what keeps a short hard rep safe. */
export const INTERVAL: ReadonlySet<Pace> = new Set<Pace>(['vo2on', 'over']);
/** Compressed ranks: affinity carries the weight. */
const RANK_EDGE: Readonly<Record<string, number>> = { Rainbow: 0.8, Pair: 1, 'Two pair': 1.1, Triple: 1.25, Quartet: 1.5 };

/** Work moves the hero and plants heavies; recoveries and the warm-up hold the par marker still. */
export const isWork = (seg: Pick<Segment, 'pace'>) => !RECOVERY.has(seg.pace) && seg.pace !== 'warm';

/** A rune against the Demand: its suit (aligned), the opposite (opposed), else neutral. A compound takes the better of
 *  its parents and is never opposed (its parents are never opposites). */
export function affinity(r: Rune, demand: Soul): Affinity {
  const ps = parentsOf(r);
  if (ps.includes(demand)) return 'aligned';
  if (!isCompound(r) && OPPOSITE[r] === demand) return 'opposed';
  return 'neutral';
}
/** Investment pips (aspect level 0/1/2 → 1/2/3); a compound takes its higher parent. */
export function pipsOf(r: Rune, aspects: Readonly<Partial<Record<Soul, number>>>): number {
  return Math.max(0, ...parentsOf(r).map((s) => aspects[s] ?? 0));
}


type DemandPlan = {
  /** Demand per stage index (null: none, e.g. daybreak). Recovery stages preview the next work stage's suit. */
  suits: readonly (Soul | null)[];
  /** Each district's suit sequence over its work stages, shown at its start. */
  sequence(district: number): Soul[];
};
/**
 * Home cult + incursions. Each district's home suit drives its work stages and its boss; 1–2 work stages (never the
 * boss, never more than half) are rival incursions drawn from one balanced bag over the ride, so every suit gets
 * similar airtime. Antenna Roofs rotates all four (it teaches the rule); the War Temple demands all four in turn.
 * Its own rng stream (`seed ^ 0x5717e`): course, foes and the wheel never move.
 */
export function planDemands(course: Pick<Course, 'stages'>, seed: number): DemandPlan {
  const rng = makeRng((seed ^ 0x5717e) >>> 0);
  const stages = course.stages;
  const suits: (Soul | null)[] = stages.map(() => null);
  const seqs = new Map<number, Soul[]>();
  let bag: Soul[] = [];
  const rival = (home: Soul) => {
    if (!bag.some((s) => s !== home)) bag = [...bag, ...shuffle([...SOUL_LIST], rng)];
    const i = bag.findIndex((s) => s !== home);
    return bag.splice(i, 1)[0];
  };
  const districts = [...new Set(stages.map((s) => s.district))];
  for (const d of districts) {
    const list = stages.filter((s) => s.district === d);
    const work = list.filter((s) => s.segments.some(isWork));
    const home = HOME[list[0].districtName] ?? 'contested';
    if (home === 'none') continue;
    if (home === 'contested' || home === 'all') {
      const order = home === 'all' ? shuffle([...SOUL_LIST], rng) : SOUL_LIST.slice();
      const start = home === 'all' ? 0 : Math.floor(rng() * 4);
      work.forEach((s, k) => (suits[s.index] = order[(start + k) % 4]));
    } else {
      for (const s of work) suits[s.index] = home;
      const open = work.filter((s) => !s.boss);
      const most = Math.min(2, Math.floor(work.length / 2), open.length);
      const n = most >= 2 && rng() < 0.5 ? 2 : Math.min(1, most);
      for (const s of shuffle(open.slice(), rng).slice(0, n)) suits[s.index] = rival(home);
    }
    seqs.set(d, work.map((s) => suits[s.index]!));
    // Recovery stages preview the next work stage's suit (decisions fall in recoveries), else the district's last.
    for (const s of list)
      if (suits[s.index] === null) {
        const next = work.find((w) => w.index > s.index) ?? work[work.length - 1];
        suits[s.index] = next ? suits[next.index] : null;
      }
  }
  return { suits, sequence: (d) => seqs.get(d) ?? [] };
}

type HeavyPlan = { at: number; end: number; stage: number };
/** Marked heavies: one per `every` work seconds of each work segment, the first `first` s in, jittered, none in the last
 *  4 s. On stage time from its own rng (`seed ^ 0x4ea7`), so a press never changes the next one. */
export function planHeavies(course: Pick<Course, 'stages'>, seed: number, o: { every: number; first: number; jitter: number }): HeavyPlan[] {
  const rng = makeRng((seed ^ 0x4ea7) >>> 0);
  const out: HeavyPlan[] = [];
  for (const stage of course.stages)
    for (const seg of stage.segments) {
      if (!isWork(seg) || seg.len < o.every) continue;
      const start = stage.start + seg.at,
        end = start + seg.len;
      for (let k = 0; ; k++) {
        const at = start + o.first + k * o.every + (rng() * 2 - 1) * o.jitter;
        if (at > end - 4) break;
        out.push({ at: Math.max(start + 1, at), end, stage: stage.index });
      }
    }
  return out;
}

/** Work seconds of a district: the free-run budget its gate is measured against (`skip`: arena stages, where the
 *  hero races inside the room instead). */
export function workSeconds(course: Pick<Course, 'stages'>, district: number, skip?: ReadonlySet<number>): number {
  let n = 0;
  for (const s of course.stages) if (s.district === district && !skip?.has(s.index)) for (const g of s.segments) if (isWork(g)) n += g.len;
  return n;
}

type SocketV8 = {
  affinity: Affinity | null;
  pips: number;
  /** Off suit and invested, armed, on steady work: it adds notches. */
  hot: boolean;
  notches: number;
  /** Its factor in Edge now (hot: lerped from cold to full by the held share). */
  factor: number;
  /** Hot only: the share of its Strain being ridden (0..1). */
  held: number;
};
export type HeavyView = { id: number; at: number; until: number; hp: number; max: number; suit: Soul | null; cuts: number; /** Blade cuts landed on it so far (the renderer swings on each). */ landed: number };
/** The last blow the hand's strikes landed on what stands in his way (a pulse, a landed roll, a card, a Rite). */
export type HitView = { n: number; at: number; damage: number; soul: Soul; on: 'heavy' | 'boss'; big: boolean };
/** How the last heavy left the road, for the renderer: broken by the blade or a Rite, or it shouldered past. */
export type FelledView = { id: number; at: number; by: 'cuts' | 'rite' | 'past' };
type V8Event =
  | { type: 'slip' }
  | { type: 'slack'; on: boolean }
  | { type: 'heavy'; id: number }
  | { type: 'heavy-broken'; id: number; by: 'cuts' | 'rite' }
  | { type: 'heavy-past'; id: number }
  | ArenaEvent;
/** snapshot.v8 (the renderer's seam). */
export type V8View = {
  demand: Soul | null;
  /** This district's suit sequence (work stages in order) and which entry is live (-1 in a recovery). */
  sequence: Soul[];
  /** The suit the next district opens with: what its gate wears (null: none, or no more districts). */
  exit: Soul | null;
  seqAt: number;
  /** The work stage the Demand belongs to: the live one, or the next in a recovery (sequence.length past the last). */
  seqI: number;
  sockets: SocketV8[];
  edge: number;
  /** What he hits for, all told: Edge plus what the build's strikes add per cut. The HUD's number. */
  power: number;
  /** The last blow the strikes landed on a heavy or a boss (null before the first). */
  hit: HitView | null;
  /** Edge with every loaded socket's Strain ridden in full (its value armed, in steady work). */
  edgeFull: number;
  rank: number;
  strain: {
    /** Fractions of the plan load: the hand's (capped) ask, and what the trainer carries now. */
    target: number;
    applied: number;
    /** Most Strain the personal / ERG / strainMax caps allow on this segment. */
    cap: number;
    notches: number;
    planW: number;
    targetW: number;
    slack: boolean;
    /** Seconds under the strained target (auto-slip at slipS). */
    under: number;
    eligible: boolean;
    /** A rise waiting out its hold (sim time it starts climbing), else -1. */
    holdUntil: number;
    /** Notches the invested off-suit sockets carry whether armed or not (0: L has nothing to ease or arm), and what
     *  they would ask on this segment once armed (a capped fraction of the plan; 0 where Strain never sits). */
    loaded: number;
    armed: number;
    /** 0..1 toward the auto-slip. */
    slip: number;
  };
  /** The race bar: metres covered, the par marker, the gate (metres), the gap in seconds, and the district's flow so
   *  far (metres run ÷ its whole free-run distance, uncapped). */
  gate: {
    metres: number;
    par: number;
    toll: number;
    gapS: number;
    district: number;
    flow: number;
    /** Past the gate: metres run in all, the vaults opened (0–2) and where they stand. */
    ran: number;
    vaults: number;
    marks: number[];
  } | null;
  heavy: HeavyView | null;
  /** The last heavy's end (null before the first). */
  felled: FelledView | null;
  /** The next heavy's plant time while it is marked (2 s ahead), else -1. */
  marked: number;
  /** The hero is held by a heavy (the skyline stops; the clock and the cranks don't). */
  holding: boolean;
  /** 0..1, the Rite medallion (work above the plan). */
  rite: number;
  /** Banked local wilds (captures): the next off-suit reroll lands the Demand. */
  wilds: number;
  /** Share of this stage's work that is steady (where hot souls can run): pilots and the HUD's preview read it. */
  steady: number;
  /** The boss arena (DESIGN §8, sim/arena.ts): the room, the race, the plates. Null on the road. */
  arena: ArenaView | null;
};

type V8Deps = {
  course: Course;
  seed: number;
  ftp: number;
  /** The personal ceiling (×FTP) for a strained target sustained `durationS` (sim: powerCurve; DESIGN §2 cap). */
  capFtp(durationS: number): number;
};
/** One tick of the hand as the strain controller sees it. */
type HandIn = {
  t: number;
  at: CourseAt;
  slots: readonly Rune[];
  landed: readonly boolean[];
  rank: string;
  /** Cards that bend the hand: its rank counts this much in Edge, or it fits every Demand. */
  bite?: number;
  wild?: boolean;
  aspects: Readonly<Partial<Record<Soul, number>>>;
  /** A picker is open or the hero is hanged: no Strain until it closes (then it holds and ramps again). */
  suspended: boolean;
  erg: boolean;
  ergCap: number;
  /** The plan's trainer load (×FTP) on this segment now. */
  loadFtp: number;
};
type RideIn = {
  t: number;
  dt: number;
  at: CourseAt;
  on: boolean;
  settling: boolean;
  moving: boolean;
  rpm: number;
  low: number;
  cueRpm: number;
  erg: boolean;
  /** Plan watts (the cue's) and the trainer's plan load in watts (unstrained; a surge's load is the stage's). */
  planW: number;
  loadW: number;
  power3s: number;
  turns: number;
  cutsPerRev: number;
  offCuePower: number;
  dying: boolean;
  /** Share of the outer gates missed (0..1): it widens the War Temple's rooms. */
  missed?: number;
};

export function createV8(num: Num, deps: V8Deps) {
  const step = num('v8StrainStep', 0.05, 0.01, 0.08, 0.005, 'Strain per notch (share of the plan load)'),
    strainMax = num('v8StrainMax', 0.25, 0, 0.35, 0.01, 'most Strain on top of the plan'),
    minSeg = num('v8StrainMinS', 30, 10, 60, 1, 'shortest steady segment Strain may sit on'),
    holdS = num('v8HoldS', 2, 0, 6, 0.5, 'a rise waits this long before it climbs'),
    rampPerS = num('v8RampPerS', 0.015, 0.0025, 0.03, 0.0025, 'Strain climbs this much per second'),
    quietS = num('v8NoRampBeforeHarderS', 8, 0, 15, 1, 'no ramp starts this close to a harder segment'),
    slipS = num('v8SlipS', 4, 1, 10, 0.5, 'seconds under the strained target before auto-slip'),
    slipMargin = num('v8SlipMargin', 0.03, 0, 0.1, 0.005, 'under the strained target by this share counts as under'),
    carry = num('v8StrainCarry', 1, 0, 1, 1, 'Strain carries across back-to-back strainable segments (1, an over-under set) or restarts every segment (0)'),
    heldOf = num('v8HeldOf', 1, 0, 1, 1, 'the held share is judged against the ramping ask (1) or the whole target (0)'),
    creditBand = num('v8CreditBand', 0.01, 0, 0.05, 0.005, 'held share ignores this much (×FTP) above the plan');
  const coldNeutral = num('v8ColdNeutral', 0.5, 0, 1, 0.05, 'an uninvested neutral socket hits this hard'),
    coldOpposed = num('v8ColdOpposed', 0.25, 0, 1, 0.05, 'an uninvested opposed socket hits this hard'),
    pipEdge = num('v8PipEdge', 1 / 3, 0, 1, 0.01, 'each investment pip adds this to a socket');
  const runMps = num('v8RunMps', 4, 1, 10, 0.5, 'metres per work second on the plan cue'),
    offMps = num('v8OffMps', 1, 0, 4, 0.25, 'metres per work second off cue'),
    heavyHp = num('v8HeavyHp', 12, 2, 40, 0.5, 'a marked heavy takes this much Edge × cuts'),
    grow = num('v8Growth', 0.7, 0, 1, 0.01, 'each district, heavies and bosses take this much more (share of their first guard): the build has to keep up'),
    holdMaxS = num('v8HeavyHoldS', 6, 2, 12, 0.5, 'a heavy shoulders past after this long'),
    markS = num('v8HeavyMarkS', 2, 0, 4, 0.5, 'a heavy is marked this long before it plants'),
    strikeHit = num('v8StrikeHit', 1, 0, 3, 0.05, "the hand's strikes (pulses, landed rolls, cards, Rites) hit a heavy or a boss for this much of their power"),
    thrallHit = num('v8ThrallHit', 1, 0, 6, 0.25, 'on every pulse each thrall at his side hits a heavy or a boss this hard');
  const riteFtpS = num('v8RiteFtpS', 12, 2, 30, 0.5, 'a full Rite costs this many FTP-seconds of work above the plan'),
    riteBand = num('v8RiteBand', 0.02, 0, 0.1, 0.005, 'unasked surplus counts above this share of the plan'),
    riteWorkS = num('v8RiteWorkS', 300, 60, 1200, 10, 'on cue, this many seconds of work fill a Rite by themselves'),
    ergRiteWork = num('v8ErgRiteWork', 0.75, 0.3, 1, 0.05, 'ERG: that time, as a share (the trainer holds the watts, so he has no drift over the plan to earn with)'),
    riteUnaskedCap = num('v8RiteUnaskedCap', 0.25, 0, 1, 0.05, 'most unasked surplus counted (share of the plan)'),
    ergRpmBand = num('v8ErgRpmBand', 3, 0, 8, 1, 'ERG without a hot hand: rpm over the cue past this earns the Rite'),
    ergGraceS = num('v8ErgHeldGraceS', 8, 0, 12, 0.5, 'ERG, the first seconds of a segment: on-cue cadence holds the Strain the trainer is ramping to'),
    ergRpmMax = num('v8ErgRpmMax', 8, 0, 15, 1, 'ERG: most rpm over the cue counted (1 % of the plan each)'),
    rush = num('v8RiteRush', 0.08, 0, 0.3, 0.01, 'a breach rushes this share of the gate (a recipe Rite twice)');
  const plan = {
    every: num('v8HeavyEveryS', 12, 6, 30, 1, 'work seconds between marked heavies')(),
    first: num('v8HeavyFirstS', 3, 1, 8, 0.5, 'the first heavy plants this far into a work segment')(),
    jitter: num('v8HeavyJitterS', 1, 0, 3, 0.25, 'heavy schedule jitter')(),
  };
  const { course } = deps;
  const demands = planDemands(course, deps.seed);
  // Boss fights are arenas (sim/arena.ts): plates on the fight's own work segments; no heavies plant in a room (the
  // schedule is drawn first, so the road's heavies never move).
  const arenas = planArenas(course, (s) => demands.suits[s.index] ?? null, deps.seed);
  const inArena = new Set(arenas.flatMap((a) => a.stages));
  const schedule = planHeavies(course, deps.seed, plan).filter((h) => !inArena.has(h.stage));
  // A short ride climbs to the War Temple in fewer, steeper steps: as many cards in hand there, as hard a god.
  const temple = Math.max(1, ...arenas.map((a) => a.district));
  const climb = Math.max(1, 5 / temple);
  const tough = (district: number) => 1 + grow() * district * climb;
  const arena = createArena(num, arenas, { runMps, offMps, everyS: () => plan.every, tough });

  let slack = false,
    applied = 0,
    target = 0,
    cap = 0,
    notches = 0,
    rising = false,
    holdUntil = -1,
    segKey = '',
    under = 0,
    held = 0,
    charge = 0,
    edge = 1,
    edgeFull = 1,
    rank = 1,
    loaded = 0,
    armedAsk = 0,
    eligible = false,
    planW = 0;
  /** The hand as the last tick read it, for the strikes that land after it; and how he was riding. */
  let demandAt: Soul | null = null,
    pips: HandIn['aspects'] = {},
    armedAt = false,
    wild = false;
  let riding = { graced: false, offCue: 1, cueRpm: 90, cutsPerRev: 2 };
  let hit: HitView | null = null,
    /** Strike power landed since the last look, averaged over some seconds, per cut (the HUD's number). */
    fresh = 0,
    cutsSince = 0,
    perCut = 0;
  let sockets: SocketV8[] = [];
  let heavy: (HeavyView & { end: number; turned: number }) | null = null;
  let felled: FelledView | null = null;
  /** The heavy leaves the road: its event, and its fate for the renderer. */
  const fell = (t: number, by: FelledView['by']) => {
    if (!heavy) return;
    felled = { id: heavy.id, at: t, by };
    events.push(by === 'past' ? { type: 'heavy-past', id: heavy.id } : { type: 'heavy-broken', id: heavy.id, by });
    heavy = null;
  };
  let clock = 0;
  let next = 0,
    serial = 0;
  const events: V8Event[] = [];

  /** The stage's Demand; inside an arena at `t`, the plate suit lit then (it changes only at bells). */
  const demandOf = (stage: Stage, t?: number) => {
    const a = t === undefined || !inArena.has(stage.index) ? null : arenaOf(arenas, stage.index);
    return a ? suitAt(a, t!) : (demands.suits[stage.index] ?? null);
  };
  /** Where Strain may sit: steady work at least minSeg long, or an interval effort; never a surge. */
  const steady = (seg: Segment) => !seg.surge && (INTERVAL.has(seg.pace) || (STEADY.has(seg.pace) && seg.len >= minSeg()));
  const full = (pips: number) => 1 + pips * pipEdge();
  const steadyShare = (stage: Stage) => {
    const work = stage.segments.filter(isWork).reduce((n, g) => n + g.len, 0);
    return work ? stage.segments.filter((g) => isWork(g) && steady(g)).reduce((n, g) => n + g.len, 0) / work : 0;
  };

  /** The sockets, Edge and the hand's Strain ask. `armed` false (Slack, suspended) makes hot sockets cold. */
  function read(h: HandIn, armed: boolean) {
    const demand = demandOf(h.at.stage, h.t);
    [demandAt, pips, armedAt] = [demand, h.aspects, armed];
    // A Rainbow (and a hand a card made wild) fits every Demand: no suit, no Strain.
    const rainbow = h.rank === 'Rainbow' || !!h.wild;
    wild = rainbow;
    eligible = steady(h.at.seg);
    let n = 0;
    loaded = 0;
    sockets = h.slots.map((r, i) => {
      if (!demand) return { affinity: null, pips: 0, hot: false, notches: 0, factor: 1, held: 0 };
      const a = affinity(r, demand),
        pips = pipsOf(r, h.aspects);
      if (rainbow) return { affinity: a, pips, hot: false, notches: 0, factor: 1, held: 0 };
      const cold = a === 'aligned' ? full(pips) : a === 'neutral' ? coldNeutral() : coldOpposed();
      const weight = h.landed[i] && a !== 'aligned' && pips > 0 ? (a === 'opposed' ? 2 : 1) : 0;
      loaded += weight;
      const hot = weight > 0 && armed && eligible;
      const k = hot ? weight : 0;
      n += k;
      return { affinity: a, pips, hot, notches: k, factor: hot ? cold + (full(pips) - cold) * held : h.landed[i] ? cold : Math.min(cold, coldNeutral()), held: hot ? held : 0 };
    });
    const mean = sockets.length ? sockets.reduce((s, x) => s + x.factor, 0) / sockets.length : 1;
    rank = h.bite ?? RANK_EDGE[h.rank] ?? 1;
    edge = rank * (rainbow ? 1 : mean);
    const best = sockets.length ? sockets.reduce((s, x, i) => s + (h.landed[i] && x.affinity !== 'aligned' && x.pips > 0 ? full(x.pips) : x.factor), 0) / sockets.length : 1;
    edgeFull = rank * (rainbow ? 1 : best);
    // The caps: strainMax, the personal ceiling at twice the segment's length, and the ERG cap. Only the increment is
    // capped: the plan itself is never lowered.
    const seg = h.at.seg;
    const load = Math.max(0.01, h.loadFtp);
    cap = Math.max(0, Math.min(strainMax(), deps.capFtp(2 * seg.len) / load - 1, h.erg ? h.ergCap / load - 1 : Infinity));
    notches = n;
    armedAsk = eligible ? Math.min(cap, loaded * step()) : 0;
    return Math.min(cap, n * step());
  }

  /** How well a rune's strike fits the Demand: the sockets' own rule (an invested one off suit hits full once its load is ridden). */
  function fit(r: Rune): number {
    if (!demandAt || wild) return 1;
    const a = affinity(r, demandAt),
      n = pipsOf(r, pips);
    if (a === 'aligned') return full(n);
    const cold = a === 'neutral' ? coldNeutral() : coldOpposed();
    return n > 0 && armedAt && eligible ? cold + (full(n) - cold) * held : cold;
  }

  /** A blow beyond his own cuts lands on what stands in his way: a heavy's shield, or the boss he is driving back. Off
   *  cue it glances like his cuts. */
  function land(power: number, soul: Soul, t: number, big: boolean) {
    const damage = power * strikeHit() * (riding.graced ? 1 : riding.offCue);
    if (damage <= 0) return;
    fresh += damage;
    const on = heavy ? 'heavy' : arena.strike(damage, edge, riding.cueRpm, riding.cutsPerRev) ? 'boss' : null;
    if (!on) return;
    if (heavy) {
      heavy.hp -= damage;
      if (heavy.hp <= 1e-9) fell(t, 'cuts');
    }
    // (one blow: what lands in the same tick adds up)
    hit = hit && hit.at === t && hit.on === on ? { ...hit, damage: hit.damage + damage, big: hit.big || big } : { n: (hit?.n ?? 0) + 1, at: t, damage, soul, on, big };
  }

  return {
    demandOf,
    arenas,
    arena,
    get slack() {
      return slack;
    },
    /** L has something to do: a load to ease (now or at the next bell), or Slack to lift. */
    get canSlack() {
      return slack || loaded > 0;
    },
    /** L paddle / the strain tag: Slack drops the load to the plan now; the next squeeze re-arms. */
    toggle() {
      slack = !slack;
      if (slack) [applied, rising] = [0, false];
      under = 0;
      events.push({ type: 'slack', on: slack });
    },
    /** Death sets Slack (sticky, like the paddle). */
    setSlack() {
      if (slack) return;
      slack = true;
      applied = 0;
      rising = false;
      events.push({ type: 'slack', on: true });
    },
    /** Start of a tick: the hand's ask and the ramp. Returns the Strain the trainer carries this tick. */
    begin(h: HandIn, dt: number) {
      const key = h.at.stage.index + ':' + h.at.seg.at;
      if (key !== segKey) {
        // A segment starts at the plan (Strain restarts from zero, a hot hand holds and ramps again), unless it follows
        // a strainable segment back to back and is strainable itself (an over-under set): then Strain carries across
        // the bell, clamped at once to the new segment's cap below (an ease), never stepping up.
        const keep = carry() >= 1 && eligible && steady(h.at.seg) && applied > 0;
        segKey = key;
        if (!keep) {
          applied = 0;
          rising = false;
          under = 0;
          held = 0;
        }
      }
      const armed = !h.suspended && !slack;
      const ask = read(h, armed);
      target = armed ? ask : 0;
      if (target <= applied + 1e-12) {
        applied = target;
        rising = false;
      } else if (!rising) {
        const left = h.at.seg.len - h.at.segSec;
        const harder = h.at.next && askFtp(h.at.next.seg.pace, 0, !!h.at.next.seg.surge) > askFtp(h.at.seg.pace, h.at.segSec / h.at.seg.len);
        if (!(harder && left <= quietS())) {
          rising = true;
          holdUntil = h.t + holdS();
        }
      }
      if (rising && h.t >= holdUntil - 1e-9) applied = Math.min(target, applied + rampPerS() * dt);
      if (rising && applied >= target - 1e-12) rising = false;
      return { strain: applied, notches: notches };
    },
    /** Later in the same tick (after presses, Slack): a lower ask lands at once. Returns the Strain now. */
    recheck(h: HandIn): { strain: number; notches: number } {
      const armed = !h.suspended && !slack;
      const ask = read(h, armed);
      target = armed ? ask : 0;
      if (target < applied - 1e-12) {
        applied = target;
        rising = false;
      }
      return { strain: applied, notches };
    },
    /** After the trainer tick: the held share, auto-slip, the Rite charge, the heavy and the distance (metres). */
    after(r: RideIn): { metres: number } {
      planW = r.planW;
      const F = deps.ftp;
      const work = isWork(r.at.seg);
      // The held share of the hot souls' Strain (the strain cue), judged on measured watts, on the plan cue only.
      const targetW = r.planW * target,
        appliedW = r.planW * applied,
        band = creditBand() * F;
      // `v8HeldOf` 1: judged against the current (ramping) ask, 0: against the whole target.
      const ask = heldOf() >= 1 ? appliedW : targetW;
      held = applied > 0 && r.on && r.moving && !r.settling ? clamp01((Math.min(r.power3s - r.planW, appliedW) - band) / Math.max(1, ask - band)) : 0;
      // ERG: the trainer drives the watts, its 3 s power lags each step up and settles a little under the target. With
      // on-cue cadence the Strain is held through the step up (`v8ErgHeldGraceS`) and whenever the measured watts sit
      // within the auto-slip margin of the strained target (real watts, never ERG alone).
      if (r.erg && applied > 0 && r.moving && r.rpm >= r.low) {
        const settled = r.power3s >= r.planW * (1 + applied) * (1 - slipMargin());
        if (r.at.segSec < ergGraceS() || settled) held = 1;
      }
      // Auto-slip: under the strained target for slipS (ERG: cadence under the band) drops to Slack.
      if (applied > 0 && r.moving && !r.dying) {
        const low = r.erg ? r.rpm < r.low : r.power3s < r.planW * (1 + applied) * (1 - slipMargin());
        under = low ? under + r.dt : 0;
        if (under >= slipS()) {
          slack = true;
          applied = 0;
          rising = false;
          under = 0;
          events.push({ type: 'slip' });
        }
      } else under = 0;
      // The Rite: held Strain in full, unasked surplus above a deadband (on cue, in work). ERG without a hot hand: rpm.
      const graced = r.on || (r.settling && r.moving);
      if (work && r.moving && graced && !r.dying) {
        const surplus = r.power3s - r.loadW,
          strainW = r.loadW * applied;
        let credit = Math.max(0, Math.min(surplus, strainW)) + Math.min(riteUnaskedCap() * r.loadW, Math.max(0, surplus - strainW - riteBand() * r.loadW));
        if (r.erg && applied <= 0) {
          // ERG holds the watts: a surge's ask is its cadence lift, so on cue it pays the planned push; else rpm over
          // the cue.
          credit = r.at.seg.surge
            ? Math.max(0, r.planW - r.loadW - riteBand() * r.loadW)
            : r.loadW * 0.01 * Math.max(0, Math.min(ergRpmMax(), r.rpm - r.cueRpm - ergRpmBand()));
        }
        charge = Math.min(riteFtpS() * F, charge + credit * r.dt + (r.on ? (riteFtpS() * F * r.dt) / (riteWorkS() * (r.erg ? ergRiteWork() : 1)) : 0));
      }
      // Marked heavies: planted on stage time; one holds the hero until broken or holdMaxS.
      const t = r.t;
      clock = t;
      riding = { graced, offCue: r.offCuePower, cueRpm: r.cueRpm, cutsPerRev: r.cutsPerRev };
      // What the strikes add per cut, over the last ten seconds or so of cranking.
      cutsSince += r.turns * r.cutsPerRev;
      if (cutsSince >= 7) {
        perCut += (fresh / cutsSince - perCut) * (1 - Math.exp(-cutsSince / 20));
        fresh = cutsSince = 0;
      }
      if (heavy && t >= heavy.end - 1e-9) fell(t, 'past');
      while (next < schedule.length && schedule[next].end <= t) next++;
      if (!heavy && next < schedule.length && schedule[next].at <= t + 1e-9) {
        const p = schedule[next++];
        const hp = heavyHp() * tough(r.at.stage.district);
        heavy = { id: ++serial, at: t, until: Math.min(p.end, t + holdMaxS()), hp, max: hp, suit: demandOf(r.at.stage), cuts: 0, landed: 0, turned: 0, end: p.end };
        events.push({ type: 'heavy', id: heavy.id });
      }
      if (heavy && !r.dying) {
        // Cuts are capped at the cue's cadence (spinning can't farm), Edge sets their bite, off cue they glance.
        const turns = Math.min(r.turns, (r.cueRpm / 60) * r.dt * 1.05);
        heavy.hp -= turns * r.cutsPerRev * edge * (graced ? 1 : r.offCuePower);
        heavy.turned += turns * r.cutsPerRev;
        heavy.landed = Math.floor(heavy.turned + 1e-9);
        if (heavy.hp <= 1e-9) fell(t, 'cuts');
        else if (t >= heavy.until - 1e-9) fell(t, 'past');
      }
      if (heavy) heavy.cuts = Math.ceil(heavy.hp / Math.max(0.05, edge));
      // The arena: the race runs inside the room (no road metres), on Edge against the plate's suit.
      arena.tick({ t, dt: r.dt, stage: r.at.stage.index, graced: graced && r.moving, moving: r.moving, dying: r.dying, edge, cueRpm: r.cueRpm, cutsPerRev: r.cutsPerRev, missed: r.missed ?? 0 });
      for (const e of arena.drain()) events.push(e);
      if (arena.active) return { metres: 0 };
      // Distance: work only, the plan's pace on cue (never cadence), a crawl off cue, nothing while held or hanged.
      const v = !work || r.dying || heavy ? 0 : graced ? runMps() : r.moving ? offMps() : 0;
      return { metres: v * r.dt };
    },
    /**
     * A strike of the hand's (sim/build.ts: the pulse, a landed roll, what the cards add, a Rite) lands on what stands in
     * his way, as hard as its soul fits the Demand.
     */
    strike(s: Strike, power: number, t: number) {
      land(power * fit(s.form ?? s.soul), s.soul, t, s.source === 'rite' || s.source === 'sacrifice' || s.source === 'roll');
    },
    /** His pack bites too: on every pulse each thrall at his side hits what stands in his way. */
    pack(n: number, t: number) {
      if (n > 0) land(n * thrallHit(), 'Maw', t, false);
    },
    /** The Rite on the road (a breach): shatters the current heavy; the hero rushes `rush` of the gate (×2 for a recipe). */
    breach(toll: number, recipe: boolean): number {
      // In an arena the Rite pins, shatters or rushes the boss instead (sim/arena.ts).
      if (arena.active) {
        arena.rite(recipe);
        for (const e of arena.drain()) events.push(e);
        return 0;
      }
      fell(clock, 'rite');
      return rush() * toll * (recipe ? 2 : 1);
    },
    /** The medallion is spent (a cast, or the run hanged). */
    spend() {
      charge = 0;
    },
    /** Charge a card earned (0..1 of a full Rite). */
    feed(share: number) {
      if (share > 0) charge = Math.min(riteFtpS() * deps.ftp, charge + share * riteFtpS() * deps.ftp);
    },
    /** Which sockets a cast re-deals: only the cold ones (the build survives a Rite). */
    keep(): boolean[] {
      return sockets.map((s) => s.affinity === 'aligned' || s.pips > 0);
    },
    get charge() {
      return Math.min(1, charge / (riteFtpS() * deps.ftp));
    },
    get applied() {
      return applied;
    },
    /** Metres per work second on cue (the par marker's unit for the gap). */
    get runMps() {
      return runMps();
    },
    drain(): V8Event[] {
      return events.splice(0);
    },
    view(o: { stage: Stage; seg: Segment; t: number; gate: V8View['gate']; wilds: number }): V8View {
      const demand = demandOf(o.stage, o.t);
      const seq = demands.sequence(o.stage.district);
      const workStages = course.stages.filter((s) => s.district === o.stage.district && s.segments.some(isWork));
      const live = workStages.findIndex((s) => s.index === o.stage.index);
      const ahead = workStages.findIndex((s) => s.index >= o.stage.index);
      const marked = !heavy && next < schedule.length && schedule[next].at - o.t <= markS() && schedule[next].at > o.t ? schedule[next].at : -1;
      return {
        demand,
        sequence: seq,
        exit: demands.sequence(o.stage.district + 1)[0] ?? null,
        seqAt: live,
        seqI: ahead < 0 ? seq.length : ahead,
        sockets: sockets.map((s) => ({ ...s })),
        edge: round(edge),
        power: round(edge + perCut),
        hit: hit ? { ...hit, damage: round(hit.damage) } : null,
        edgeFull: round(edgeFull),
        rank,
        strain: {
          target: round(target),
          applied: round(applied),
          cap: round(cap),
          notches,
          planW: Math.round(planW),
          targetW: Math.round(planW * (1 + applied)),
          slack,
          under: round(under),
          eligible,
          holdUntil: rising && o.t < holdUntil ? holdUntil : -1,
          loaded,
          armed: round(armedAsk),
          slip: round(Math.min(1, under / slipS())),
        },
        gate: o.gate,
        heavy: heavy ? { id: heavy.id, at: heavy.at, until: heavy.until, hp: round(heavy.hp), max: heavy.max, suit: heavy.suit, cuts: heavy.cuts, landed: heavy.landed } : null,
        felled,
        marked,
        holding: !!heavy,
        rite: round(Math.min(1, charge / (riteFtpS() * deps.ftp))),
        wilds: o.wilds,
        steady: steadyShare(o.stage),
        arena: arena.view(),
      };
    },
    save: () => ({ slack, charge, arena: arena.save() }),
    load(d: unknown) {
      const x = d as { slack?: boolean; charge?: number; arena?: unknown } | null;
      if (!x || typeof x !== 'object') return;
      slack = !!x.slack;
      charge = Number(x.charge) || 0;
      arena.load(x.arena);
    },
  };
}
export type V8 = ReturnType<typeof createV8>;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const round = (x: number) => Math.round(x * 1000) / 1000;
