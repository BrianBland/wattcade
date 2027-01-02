import { makeRng } from '../../../core/rng';
import { RECOVERY } from './archetypes';
import { shuffle } from './course';
import { SOUL_LIST } from './souls';
import type { BossId, Course, Num, Pace, Soul, Stage } from './types';

// The boss rooms. Pure: no ctx, no DOM.
// A boss fight is a distance race inside a fixed room. Each plate sits on one of the fight's existing work segments
// (the workout never changes): during it the hero drives the boss toward the far wall at run pace × flow, and reaching
// the wall before the bell breaks the plate. Each plate runs the opposite way across the room from the last. A
// recovery is the counter-attack (the boss leaps over the hero, nothing at stake, the next plate's suit lit: the reroll
// window); an over-under's under is the lean-in (off the plan cue the hero gives ground, on cue he holds). For
// `v8ExposeS` after a break a Rite pins the boss (the next assault starts `v8ExposeHead` across) or, a recipe Rite,
// breaks the next plate outright; a Rite during an assault outside that window rushes the boss toward the wall.
// Elites: one plate, then the seal surge as the finisher. The 45-minute mid boss: a plate per over, its boss surge the
// finisher. The War Temple: four plates, one per suit in an order from its own stream, then the final chase.

type ArenaKind = 'elite' | 'mid' | 'temple';
type PlateState = 'pending' | 'broken' | 'missed';
type ArenaPhase = 'assault' | 'counter' | 'under' | 'expose' | 'chase' | 'done';
export type Span = { start: number; end: number };
/** `surge`: the plate sits on a boss surge (a max effort): Strain never does, so hot souls hit cold there. */
type PlatePlan = Span & { n: number; stage: number; pace: Pace; len: number; surge: boolean; suit: Soul; dir: 1 | -1 };
export type ArenaPlan = {
  id: number;
  kind: ArenaKind;
  boss: BossId;
  district: number;
  /** Stage indices the room stands in (the War Temple's may be split by road stages on the 45). */
  stages: number[];
  plates: PlatePlan[];
  /** Over-under unders: the boss leans in. */
  leans: Span[];
  /** The finisher: an elite's seal surge, the mid boss's surge, the War Temple's final chase. */
  finisher: Span | null;
};

const isWork = (pace: Pace) => !RECOVERY.has(pace) && pace !== 'warm';

/**
 * The ride's arenas from its boss stages: elites, the mid boss and the War Temple. Plates take the existing work
 * segments (never added or reshaped): every work segment that is not an over-under's under (a lean-in) and not the
 * fight's last surge (its finisher). The War Temple's four plates take the four suits once each, in an order from
 * their own stream (`seed ^ 0xa4e7a`); elite and mid-boss plates wear the stage's Demand (its home cult).
 */
export function planArenas(course: Pick<Course, 'stages'>, suitOf: (stage: Stage) => Soul | null, seed: number): ArenaPlan[] {
  const rng = makeRng((seed ^ 0xa4e7a) >>> 0);
  const groups: Stage[][] = [];
  for (const s of course.stages) {
    if (!s.boss) continue;
    const g = groups.find((x) => x[0].boss === s.boss && x[0].district === s.district);
    if (g) g.push(s);
    else groups.push([s]);
  }
  return groups.map((stages, id) => {
    const boss = stages[0].boss!;
    const segs = stages.flatMap((s) => {
      const overs = s.segments.some((g) => g.pace === 'over');
      return s.segments.map((g) => ({ stage: s, seg: g, start: s.start + g.at, end: s.start + g.at + g.len, lean: overs && g.pace === 'under' && !g.surge }));
    });
    const finisher = [...segs].reverse().find((x) => x.seg.surge) ?? null;
    const kind: ArenaKind = boss === 'archbishop' ? 'temple' : stages.some((s) => s.segments.some((g) => g.surge === 'boss')) ? 'mid' : 'elite';
    const order = kind === 'temple' ? shuffle([...SOUL_LIST], rng) : [];
    const plates = segs
      .filter((x) => x !== finisher && !x.lean && isWork(x.seg.pace))
      .map((x, n): PlatePlan => ({
        n,
        start: x.start,
        end: x.end,
        stage: x.stage.index,
        pace: x.seg.pace,
        len: x.seg.len,
        surge: !!x.seg.surge,
        suit: kind === 'temple' ? order[n % order.length] : (suitOf(x.stage) ?? x.stage.faction),
        dir: n % 2 ? -1 : 1,
      }));
    return {
      id,
      kind,
      boss,
      district: stages[0].district,
      stages: stages.map((s) => s.index),
      plates,
      leans: segs.filter((x) => x.lean).map(({ start, end }) => ({ start, end })),
      finisher: finisher ? { start: finisher.start, end: finisher.end } : null,
    };
  });
}

/** The arena a stage stands in, or null. */
export const arenaOf = (plans: readonly ArenaPlan[], stage: number) => plans.find((a) => a.stages.includes(stage)) ?? null;
/** The plate suit lit at `t`: the first plate whose bell hasn't rung (it lights at the previous bell, so a recovery
 *  before it is the reroll window), else the last plate's. Plan-only, so a press never moves it. */
export function suitAt(a: ArenaPlan, t: number): Soul | null {
  const p = a.plates.find((x) => x.end > t + 1e-9) ?? a.plates.at(-1);
  return p?.suit ?? null;
}

export type ArenaEvent =
  | { type: 'plate-broken'; arena: number; kind: ArenaKind; n: number; by: 'run' | 'rite' }
  | { type: 'plate-missed'; arena: number; kind: ArenaKind; n: number }
  | { type: 'pin'; arena: number; recipe: boolean };
export type ArenaView = {
  kind: ArenaKind;
  boss: BossId;
  /** The room's width in metres (the War Temple's widened by the gates missed). */
  room: number;
  /** 0..1 across the room, left to right. */
  heroAt: number;
  bossAt: number;
  /** The way the current (or next) plate is driven: +1 toward the right wall, −1 toward the left. */
  dir: 1 | -1;
  phase: ArenaPhase;
  /** The current (or next) plate: its suit, index, the race so far (0..1; below 0 the boss has the hero pinned). */
  suit: Soul | null;
  plate: number;
  count: number;
  progress: number;
  plates: { suit: Soul; state: PlateState; surge: boolean }[];
  /** Seconds left in the expose window (0 shut). */
  expose: number;
  /** Seconds to the wall at the current pace (assault only, else 0), and to the plate's bell. */
  wallS: number;
  bellS: number;
};

type ArenaTick = {
  t: number;
  dt: number;
  stage: number;
  /** On the plan cue (or settling into it while moving). */
  graced: boolean;
  moving: boolean;
  dying: boolean;
  /** Edge against the plate's suit (v8), and the cue cadence its cuts are counted at. */
  edge: number;
  cueRpm: number;
  cutsPerRev: number;
  /** Share of the outer gates missed (0..1): it widens the War Temple's rooms. */
  missed: number;
};

export function createArena(num: Num, plans: readonly ArenaPlan[], o: { runMps(): number; offMps(): number; everyS(): number; /** How much tougher a district's boss is than the first's (1 and up). */ tough(district: number): number }) {
  const share = num('v8ArenaShare', 0.84, 0.3, 1.2, 0.01, 'a plate room is this share of its work seconds at the plan pace'),
    widen = num('v8ArenaMissWiden', 0.25, 0, 0.5, 0.01, "with every gate missed the War Temple's rooms are this much wider (scaled by the share missed)"),
    exposeS = num('v8ExposeS', 6, 2, 12, 0.5, 'after a plate breaks, a Rite this long pins the boss'),
    exposeHead = num('v8ExposeHead', 0.4, 0, 0.9, 0.05, 'a pinned boss starts the next assault this far across the room'),
    rush = num('v8ArenaRush', 0.25, 0, 0.5, 0.01, 'a Rite during an assault (outside the window) drives the boss this share of the room (a recipe Rite twice)'),
    leanPerS = num('v8ArenaLeanPerS', 0.03, 0, 0.2, 0.005, "on an under, off the plan cue, the hero gives this share of the room per second"),
    guardHp = num('v8ArenaHp', 18, 2, 80, 1, "the boss's guard: like a heavy, it takes this much Edge × cuts every v8HeavyEveryS run seconds"),
    slamBack = num('v8ArenaSlamBack', 0.06, 0, 0.3, 0.01, "a boss's blow that lands on the hero takes back this share of the room"),
    guardS = num('v8ArenaHoldS', 14, 2, 20, 0.5, "the boss's guard holds the hero at most this long each time"),
    leanMax = num('v8ArenaLeanMax', 0.2, 0, 0.5, 0.05, 'most ground the lean-in takes (the next race grows by up to this share)');
  const states = plans.map((a) => a.plates.map((): PlateState => 'pending'));
  const rooms = plans.map((a) => a.plates.map(() => 0));
  let cur: ArenaPlan | null = null,
    /** The race of the arena's next pending plate: progress across the room (0..1, below 0 pinned by the lean-in). */
    x = 0,
    started = -1,
    exposeUntil = -1,
    shatter = false,
    speed = 0,
    phase: ArenaPhase = 'counter',
    now = 0;
  const events: ArenaEvent[] = [];

  /** The arena's next unresolved plate (index), -1 when all have rung. */
  const nextOf = (a: ArenaPlan) => states[a.id].indexOf('pending');
  /** The guard of the boss he is fighting now. */
  const guard = () => guardHp() * o.tough(cur?.district ?? 0);
  /** Step 1's heavy model in closed form: of every `everyS` run seconds, the boss's guard holds the hero
   *  hp ÷ (Edge × cuts/s), at most `v8ArenaHoldS`. */
  const flowOf = (edge: number, cueRpm: number, cutsPerRev: number) => {
    const cps = Math.max(0.1, (cueRpm / 60) * cutsPerRev);
    const hold = Math.min(guardS(), guard() / (Math.max(0.05, edge) * cps));
    return o.everyS() / (o.everyS() + hold);
  };
  const roomOf = (a: ArenaPlan, p: PlatePlan, missed: number) => p.len * o.runMps() * share() * (a.kind === 'temple' ? 1 + widen() * missed : 1);
  function resolve(a: ArenaPlan, n: number, state: 'broken' | 'missed', by: 'run' | 'rite' = 'run') {
    states[a.id][n] = state;
    started = -1;
    x = 0;
    if (state === 'broken') {
      exposeUntil = now + exposeS();
      events.push({ type: 'plate-broken', arena: a.id, kind: a.kind, n, by });
    } else events.push({ type: 'plate-missed', arena: a.id, kind: a.kind, n });
  }
  const within = (s: Span, t: number) => t + 1e-9 >= s.start && t < s.end - 1e-9;

  return {
    plans,
    /** The arena the hero is in (null on the road). */
    get active() {
      return cur;
    },
    /** One tick inside (or outside) an arena: bells, the race, the lean-in. */
    tick(i: ArenaTick) {
      now = i.t;
      speed = 0;
      // Bells (every arena: a fight's last bell is often its stage's end): a plate still pending then is missed.
      for (const b of plans) for (const p of b.plates) if (states[b.id][p.n] === 'pending' && i.t >= p.end - 1e-9) resolve(b, p.n, 'missed');
      cur = arenaOf(plans, i.stage);
      const a = cur;
      if (!a) return;
      const n = nextOf(a);
      const p = n >= 0 ? a.plates[n] : null;
      if (p && within(p, i.t)) {
        if (started !== p.n) {
          started = p.n;
          rooms[a.id][p.n] = roomOf(a, p, i.missed);
          if (shatter) {
            shatter = false;
            resolve(a, p.n, 'broken', 'rite');
          }
        }
        if (states[a.id][p.n] === 'pending') {
          speed = i.dying ? 0 : i.graced ? o.runMps() * flowOf(i.edge, i.cueRpm, i.cutsPerRev) : i.moving ? o.offMps() : 0;
          x += (speed * i.dt) / Math.max(1, rooms[a.id][p.n]);
          if (x >= 1 - 1e-9) resolve(a, p.n, 'broken');
        }
      } else if (p && a.leans.some((s) => within(s, i.t)) && !i.graced && i.moving && !i.dying) {
        // The lean-in: off cue the hero gives ground before the next over (on cue he holds).
        x = Math.max(-leanMax(), x - leanPerS() * i.dt);
      }
      const done = nextOf(a) < 0 && (!a.finisher || i.t >= a.finisher.end - 1e-9);
      const n2 = nextOf(a);
      const assault = n2 >= 0 && within(a.plates[n2], i.t) && states[a.id][n2] === 'pending';
      phase = done
        ? 'done'
        : a.finisher && within(a.finisher, i.t)
          ? 'chase'
          : i.t < exposeUntil
            ? 'expose'
            : assault
              ? 'assault'
              : a.leans.some((s) => within(s, i.t))
                ? 'under'
                : 'counter';
    },
    /**
     * A Rite cast inside an arena. In the expose window it pins the boss (the next assault starts `v8ExposeHead`
     * across) or, a recipe Rite, breaks the next plate outright; during an assault it rushes the boss toward the wall.
     * Returns whether the arena took it (the road's breach is skipped then).
     */
    rite(recipe: boolean): boolean {
      const a = cur;
      if (!a) return false;
      const n = nextOf(a);
      if (n < 0) return true;
      const p = a.plates[n];
      const running = started === p.n;
      if (now < exposeUntil) {
        events.push({ type: 'pin', arena: a.id, recipe });
        if (recipe) {
          if (running) resolve(a, n, 'broken', 'rite');
          else shatter = true;
        } else x = Math.max(x, exposeHead());
        return true;
      }
      if (phase === 'assault' && running) {
        x += rush() * (recipe ? 2 : 1);
        if (x >= 1 - 1e-9) resolve(a, n, 'broken', 'rite');
      }
      return true;
    },
    /** The boss may swing: he is racing it or standing up to it (not while it is down, nor in its finisher). */
    get free() {
      return !!cur && (phase === 'assault' || phase === 'under' || phase === 'counter');
    },
    /** The plate being fought for (-1: none left, or the road). */
    get plate() {
      return cur ? nextOf(cur) : -1;
    },
    /** A strike of the hand's lands on the boss: it pays for that much of his guard at once, so he is driven back. */
    strike(damage: number, edge: number, cueRpm: number, cutsPerRev: number): boolean {
      if (!cur || phase !== 'assault' || started < 0 || damage <= 0) return false;
      const n = nextOf(cur);
      if (n !== started) return false;
      const cuts = Math.max(0.05, edge) * Math.max(0.1, (cueRpm / 60) * cutsPerRev);
      x += (o.runMps() * damage) / (cuts + guard() / o.everyS()) / Math.max(1, rooms[cur.id][n]);
      if (x >= 1 - 1e-9) resolve(cur, n, 'broken');
      return true;
    },
    /** Its blow landed on him: it takes ground back. */
    slam() {
      if (cur && phase === 'assault' && started >= 0) x = Math.max(-leanMax(), x - slamBack());
    },
    /** Plate outcomes of an arena. */
    states: (id: number): readonly PlateState[] => states[id] ?? [],
    drain(): ArenaEvent[] {
      return events.splice(0);
    },
    view(): ArenaView | null {
      const a = cur;
      if (!a) return null;
      const n = nextOf(a);
      const k = n >= 0 ? n : a.plates.length - 1;
      const p = a.plates[k] ?? null;
      const dir = p?.dir ?? 1;
      const room = p ? rooms[a.id][k] || roomOf(a, p, 0) : 0;
      const from = dir > 0 ? 0 : 1;
      // The boss is driven from the plate's start wall; pinned below 0 it backs the hero into that wall. After a break
      // it sits at the last plate's far wall (the expose window), which is the next plate's start wall.
      // The hero starts at the plate's start wall with the boss a step ahead; at the far wall the boss is pinned.
      const gap = phase === 'assault' ? 0.06 : 0.14;
      const across = phase === 'done' || phase === 'chase' ? 1 : Math.max(0, Math.min(1, x));
      const bossAt = from + dir * (gap + across * (1 - gap));
      const heroAt = bossAt - dir * gap;
      const pace = speed > 0 ? speed : o.runMps();
      return {
        kind: a.kind,
        boss: a.boss,
        room: Math.round(room),
        heroAt: round(heroAt),
        bossAt: round(bossAt),
        dir,
        phase,
        suit: suitAt(a, now),
        plate: k,
        count: a.plates.length,
        progress: round(x),
        plates: a.plates.map((q) => ({ suit: q.suit, state: states[a.id][q.n], surge: q.surge })),
        expose: round(Math.max(0, exposeUntil - now)),
        wallS: phase === 'assault' ? round(((1 - x) * room) / pace) : 0,
        bellS: p && n >= 0 ? round(Math.max(0, p.end - now)) : 0,
      };
    },
    save: () => ({ states: states.map((s) => [...s]), x, started, exposeUntil, shatter }),
    load(d: unknown) {
      const v = d as { states?: PlateState[][]; x?: number; started?: number; exposeUntil?: number; shatter?: boolean } | null;
      if (!v || typeof v !== 'object') return;
      v.states?.forEach((s, i) => s.forEach((st, j) => states[i] && j < states[i].length && (states[i][j] = st)));
      x = Number(v.x) || 0;
      started = Number.isFinite(v.started) ? Number(v.started) : -1;
      exposeUntil = Number(v.exposeUntil) || -1;
      shatter = !!v.shatter;
    },
  };
}

const round = (v: number) => Math.round(v * 1000) / 1000;
