import type { BossId, Pace, Segment, Stage } from './types';

// Bosses and elites (W2-A). Every phase is keyed to the stage segment the rider is already
// riding: bosses read the cue and never send trainer commands. Progress needs work on cue
// (`cue.on`, which ERG checks against cadence), so an idle rider cracks nothing, while phases
// still follow the clock so a fight can never stall. The Archbishop's death stays in combat
// (armor, sustained work, the final chase surge); this module stages the phases around it and
// adds the optional Afterimage window bonus. Elites live here entirely.
// v6: on rides with blinds there is one War Temple and its fight is the ending. Combat never slays it mid-fight;
// when its district ends the stakes decide its fate and `conclude()` closes the fight with it: fallen → `slain`,
// crippled or whole → `fled` (no "slain" or "limps away" line of its own: the ending scene says it). Its view then
// stays up through daybreak so the renderer can stage that fate on the same giant.

export type BossPhase = 'approach' | 'knees' | 'nave' | 'organ' | 'chase' | 'first' | 'second' | 'slain' | 'fled';
export type Scar = { boss: BossId; mark: string };
/** A boss attack the renderer stages: wind-up from `at`, the slam at `hit`, a punish window until `end`. */
export type AttackKind = 'stomp' | 'barrage' | 'sweep' | 'whip' | 'loose' | 'slag' | 'grab' | 'summon';
export type BossAttack = { kind: AttackKind; n: number; at: number; hit: number; end: number };
export type BossView = {
  id: BossId;
  phase: BossPhase;
  /** 0..1 armor. Archbishop: combat's plates. Elites: their own. */
  armor: number;
  knees: number;
  kneesMax: number;
  /** 0..1 how far the cathedral has slumped onto its cracked knees. */
  slump: number;
  /** 0..1 progress up the nave. */
  climb: number;
  pipes: number;
  pipesMax: number;
  /** Afterimage window: sim time it closes, -1 when shut. */
  window: number;
  windowMult: number;
  /** 0..1 how exposed the heart is. */
  heart: number;
  /** Sim time the boss fell (-1 alive) or limped away (`fledAt`). */
  slainAt: number;
  fledAt: number;
  phaseAt: number;
  sealWon: boolean;
  verb: string;
  scars: readonly string[];
  /** The current attack (until its punish window closes), null between attacks. */
  attack?: BossAttack | null;
  /** v6: the ride's ending closed this fight (War Temple only): how, and the view stays up after its stages. */
  fate?: 'fallen' | 'crippled' | 'whole';
};
export type BossInput = {
  t: number;
  dt: number;
  stage: Stage;
  seg: Segment;
  segSec: number;
  on: boolean;
  settling: boolean;
  /** Combat's archbishop armor and death, read defensively. */
  armor: number;
  dead: boolean;
  /** The stage surge was earned (game's `qualified`). */
  qualified: boolean;
  /** v8: the hero's flow (0 held by a heavy … 1 running free); work on cue counts at this rate. Absent = 1. */
  flow?: number;
};
/** `quiet` events stay in the sim (game.ts reads them) and are not emitted to the session. */
export type BossEvent = { type: string; say?: string; quiet?: boolean; data: Record<string, string | number | boolean> };
type Num = (k: string, d: number, lo: number, hi: number, step: number) => () => number;

const order: Record<BossPhase, number> = { approach: 0, knees: 1, nave: 2, organ: 3, chase: 4, first: 0, second: 1, slain: 9, fled: 9 };
const paceToPhase: Partial<Record<Pace, BossPhase>> = {
  over: 'knees',
  under: 'knees',
  ramp: 'nave',
  threshold: 'nave',
  grind: 'nave',
  tempo: 'nave',
  vo2on: 'organ',
  vo2off: 'organ',
  sprint: 'chase',
};
export const bossNames: Record<BossId, string> = {
  archbishop: 'War Temple',
  kennelmaster: 'Kennelmaster',
  'ossuary-queen': 'The Scrap Queen',
  'foundry-abbot': 'The Foreman',
  'market-saint': 'The Broker',
};
/** Elite verbs per phase and the scar each leaves if it limps away. */
const elites: Record<Exclude<BossId, 'archbishop'>, { verbs: [string, string]; scar: [string, string] }> = {
  kennelmaster: { verbs: ['Whip crack', 'Hounds loose'], scar: ['torn whip', 'lost hounds'] },
  'ossuary-queen': { verbs: ['Scrap throne', 'Throne rises'], scar: ['cracked crown', 'broken throne'] },
  'foundry-abbot': { verbs: ['Furnace belly', 'Molten'], scar: ['cold furnace', 'split belly'] },
  'market-saint': { verbs: ['Price check', 'Four arms'], scar: ['bent scale', 'two hands'] },
};
const archVerb: Record<string, string> = {
  approach: 'The temple walks',
  knees: 'Crack its knees',
  nave: 'Climb its spine',
  organ: 'Silence the guns',
  chase: 'Killing blow',
};

/** Each boss's attack rotation: the first phase, then a faster second phase (elites' second, the War Temple from the organ on). */
const ATTACKS: Record<BossId, readonly [first: readonly AttackKind[], second: readonly AttackKind[]]> = {
  archbishop: [['stomp', 'barrage'], ['barrage', 'sweep', 'stomp']],
  kennelmaster: [['whip', 'loose'], ['loose', 'whip', 'whip']],
  'market-saint': [['barrage', 'grab'], ['barrage', 'barrage', 'grab']],
  'foundry-abbot': [['slag', 'stomp'], ['slag', 'slag', 'stomp']],
  'ossuary-queen': [['barrage', 'summon'], ['summon', 'barrage', 'barrage']],
};

/** The phase a boss stage segment stands for. The legacy course's Last chase (piece `nave`) is the chase. */
export function phaseOf(stage: Stage, seg: Segment): BossPhase | null {
  if (seg.surge === 'boss' || stage.piece === 'nave') return 'chase';
  return paceToPhase[seg.pace] ?? null;
}

/** `story` (v6, rides with blinds): the War Temple's fight runs across its district's boss stages and ends only with
 *  `conclude()`: between them it steps back (no view, no "limps away"), and it keeps its cracked knees and pipes. */
/** `arena` (v8, sim/arena.ts): plates replace the knees, the nave climb, the pipe bursts, the Afterimage window and
 *  elite armour stripped by work. The phases and attacks still stage the fight; the game sets an elite's armour from
 *  its plates (`armorTo`) and slays it at its finisher surge (`slay`). */
export function createBoss(num: Num, opts: { story?: boolean; arena?: boolean } = {}) {
  const kneesMax = num('bossKnees', 4, 2, 6, 1),
    kneeFrac = num('bossKneeFrac', 0.6, 0.3, 0.9, 0.05),
    kneeS = num('bossKneeS', 5, 3, 12, 0.5),
    pipesMax = num('bossPipes', 6, 3, 8, 1),
    windowS = num('bossWindowS', 6, 3, 10, 0.5),
    windowMult = num('bossWindowMult', 2.5, 1, 4, 0.1),
    eliteWork = num('eliteArmorPerS', 0.014, 0.005, 0.06, 0.001),
    eliteHit = num('eliteArmorPerHit', 0.004, 0, 0.03, 0.001),
    attackS = num('bossAttackS', 7, 3, 15, 0.5),
    attackDelayS = num('bossAttackDelayS', 4, 1, 10, 0.5),
    windupS = num('bossWindupS', 0.7, 0.3, 1.5, 0.05),
    punishS = num('bossPunishS', 1.2, 0.4, 3, 0.1),
    rage = num('bossRageMult', 0.75, 0.4, 1, 0.05);
  let id: BossId | null = null;
  let phase: BossPhase = 'approach',
    phaseAt = 0,
    knees = 0,
    climb = 0,
    pipes = 0,
    window = -1,
    armor = 1,
    slainAt = -1,
    fledAt = -1,
    sealWon = false,
    work = 0,
    segRef: Segment | null = null,
    segOn = 0,
    segPaid = false,
    stageRef: Stage | null = null,
    attack: BossAttack | null = null,
    attacks = 0,
    nextAttack = Infinity,
    slammed = false;
  /** The ending that closed the War Temple's fight (v6), null while it is open. */
  let fate: BossView['fate'] | null = null,
    /** Story rides: the War Temple stepped back between its boss stages (its fight state kept). */
    away = false;
  const scars: Scar[] = [];
  const slain = new Set<BossId>();
  const archScars = () => {
    const marks: string[] = [];
    if (knees) marks.push(knees + ' cracked knee' + (knees > 1 ? 's' : ''));
    if (pipes) marks.push(pipes + ' burst pipe' + (pipes > 1 ? 's' : ''));
    if (climb >= 0.5) marks.push('scaled spine');
    return marks;
  };
  function setPhase(next: BossPhase, t: number, out: BossEvent[]) {
    if (next === phase) return;
    phase = next;
    phaseAt = t;
    const verb = verbOf();
    out.push({ type: 'boss-phase', say: id ? bossNames[id] + ' • ' + verb : verb, data: { boss: id ?? '', phase } });
  }
  function verbOf() {
    if (!id) return '';
    // (story rides: no blow kills it, the heart toll does)
    if (id === 'archbishop') return opts.story && phase === 'chase' ? 'Break its heart' : (archVerb[phase] ?? '');
    if (phase === 'slain') return 'Slain';
    if (phase === 'fled') return 'Limps away';
    return elites[id].verbs[phase === 'second' ? 1 : 0];
  }
  /** Leaving a boss's last stage unfinished: it limps away wearing scars. */
  function leave(t: number, out: BossEvent[]) {
    if (!id || slain.has(id) || phase === 'fled') return;
    const marks = id === 'archbishop' ? archScars() : [elites[id].scar[phase === 'second' ? 1 : 0]];
    if (id !== 'archbishop' && armor > 0.8) marks.length = 0;
    for (const mark of marks) scars.push({ boss: id, mark });
    phase = 'fled';
    fledAt = t;
    out.push({ type: 'boss-fled', say: bossNames[id] + ' limps away', data: { boss: id, scars: marks.join(', ') } });
  }
  function enter(stage: Stage, t: number, out: BossEvent[]) {
    const next = stage.boss ?? null;
    if (next === id && next) return; // the Archbishop spans several stages
    if (fate && !next) {
      // its fate is decided: it stays (fallen or walking off) through daybreak
      stageRef = stage;
      return;
    }
    if (opts.story && !fate && (id === 'archbishop' || away) && (!next || next === 'archbishop')) {
      // one fight across the district's boss stages: it steps back to the skyline between them and returns as it was
      stageRef = stage;
      if (!next) {
        if (id) away = true;
        id = null;
        attack = null;
        window = -1;
        return;
      }
      if (away) {
        away = false;
        id = next;
        attack = null;
        nextAttack = t + attackDelayS();
        out.push({ type: 'boss-enter', say: bossNames[next], data: { boss: next } });
        return;
      }
    }
    leave(t, out);
    id = next;
    stageRef = stage;
    knees = climb = pipes = work = 0;
    window = slainAt = fledAt = -1;
    fate = null;
    armor = 1;
    sealWon = false;
    phase = id === 'archbishop' ? 'approach' : 'first';
    phaseAt = t;
    attack = null;
    attacks = 0;
    nextAttack = id ? t + attackDelayS() : Infinity;
    if (id) out.push({ type: 'boss-enter', say: bossNames[id], data: { boss: id } });
  }
  /** Telegraphed attacks on their own clock, so the boss visibly fights whatever the rider does. */
  function strike(t: number, out: BossEvent[]) {
    if (!id || phase === 'slain' || phase === 'fled') {
      attack = null;
      return;
    }
    if (attack && t >= attack.end) attack = null;
    if (attack && !slammed && t >= attack.hit - 1e-9) {
      slammed = true;
      out.push({ type: 'boss-slam', quiet: true, data: { boss: id, kind: attack.kind, n: attack.n } });
    }
    if (!attack && t >= nextAttack - 1e-9) {
      const late = id === 'archbishop' ? order[phase] >= order.organ : phase === 'second';
      const list = ATTACKS[id][late ? 1 : 0];
      attack = { kind: list[attacks % list.length], n: ++attacks, at: t, hit: t + windupS(), end: t + windupS() + punishS() };
      slammed = false;
      nextAttack = t + attackS() * (late ? rage() : 1);
      out.push({ type: 'boss-attack', quiet: true, data: { boss: id, kind: attack.kind, n: attack.n } });
    }
  }
  function tick(i: BossInput): BossEvent[] {
    const out: BossEvent[] = [];
    if (i.stage !== stageRef) enter(i.stage, i.t, out);
    if (!id) return out;
    strike(i.t, out);
    if (fate) return out;
    const working = i.on && !i.settling;
    const fresh = i.seg !== segRef;
    if (fresh) {
      // A just-finished OFF half? The window opens on the OFF itself, below.
      segRef = i.seg;
      segOn = 0;
      segPaid = false;
    }
    if (id === 'archbishop') {
      armor = i.armor;
      if (i.dead) {
        if (phase !== 'slain') {
          phase = 'slain';
          slainAt = i.t;
          slain.add(id);
        }
        return out;
      }
      const target = phaseOf(i.stage, i.seg);
      if (target && order[target] > order[phase]) setPhase(target, i.t, out);
      if (opts.arena) return out;
      const overs = i.stage.segments.some((s) => s.pace === 'over');
      const w = i.flow === undefined ? i.dt : i.dt * i.flow;
      if (working) segOn += w;
      if (phase === 'knees' && knees < kneesMax()) {
        // Each over half cracks a knee. Courses without overs crack one per kneeS of work.
        const crack = overs
          ? i.seg.pace === 'over' && !segPaid && segOn >= kneeFrac() * i.seg.len
          : working && (work += w) >= kneeS();
        if (crack) {
          if (overs) segPaid = true;
          else work = 0;
          knees++;
          out.push({ type: 'boss-knee', say: 'Knee cracked ' + knees + '/' + kneesMax(), data: { knees } });
        }
      }
      if (phase === 'nave' && working) climb = Math.min(1, climb + w / Math.max(10, i.seg.len));
      if (phase === 'organ') {
        if (i.seg.pace === 'vo2on' && !segPaid && segOn >= kneeFrac() * i.seg.len && pipes < pipesMax()) {
          segPaid = true;
          pipes++;
          out.push({ type: 'boss-pipe', data: { pipes } });
        }
        // Every OFF half opens an optional, announced Afterimage window. Never required.
        if (fresh && i.seg.pace === 'vo2off') {
          window = i.t + windowS();
          out.push({ type: 'boss-window', say: 'Afterimage window ×' + windowMult(), data: { until: window } });
        }
      }
      if (window >= 0 && i.t >= window) window = -1;
      return out;
    }
    // Elites: two phases, armor stripped by work on cue and by hits, an optional seal surge.
    if (phase === 'slain') return out;
    if (opts.arena) {
      if (i.qualified && !sealWon && i.stage.segments.some((s) => s.surge === 'seal')) {
        sealWon = true;
        out.push({ type: 'boss-seal', say: bossNames[id] + "'s seal broken", data: { boss: id } });
      }
      if (phase === 'first' && armor <= 0.5) setPhase('second', i.t, out);
      return out;
    }
    if (working) armor = Math.max(0, armor - eliteWork() * (i.flow === undefined ? i.dt : i.dt * i.flow));
    if (i.qualified && !sealWon && i.stage.segments.some((s) => s.surge)) {
      sealWon = true;
      out.push({ type: 'boss-seal', say: bossNames[id] + "'s seal broken", data: { boss: id } });
    }
    if (phase === 'first' && armor <= 0.5) setPhase('second', i.t, out);
    if (armor <= 0) {
      phase = 'slain';
      slainAt = i.t;
      slain.add(id);
      out.push({ type: 'boss-slain', say: bossNames[id] + ' slain', data: { boss: id } });
    }
    return out;
  }
  /** v6: the ride's ending closes the War Temple's fight (sim/stakes.ts decides it when its district ends): fallen
   *  slays it, crippled or whole sends it off wearing its scars. Silent: the ending scene speaks for it. */
  function conclude(ending: NonNullable<BossView['fate']>, t: number) {
    if (id !== 'archbishop' || fate) return;
    fate = ending;
    attack = null;
    window = -1;
    if (ending === 'fallen') {
      phase = 'slain';
      slainAt = t;
      slain.add(id);
    } else {
      for (const mark of archScars()) scars.push({ boss: id, mark });
      phase = 'fled';
      fledAt = t;
    }
    phaseAt = t;
  }
  /** v8 arena: an elite dies at its finisher surge, `full` when its plates broke (the lesser reward otherwise). */
  function slay(t: number, full: boolean): BossEvent[] {
    if (!id || id === 'archbishop' || phase === 'slain' || phase === 'fled') return [];
    armor = 0;
    phase = 'slain';
    slainAt = t;
    phaseAt = t;
    slain.add(id);
    return [{ type: 'boss-slain', say: bossNames[id] + ' slain', data: { boss: id, full } }];
  }
  return {
    tick,
    conclude,
    slay,
    /** v8 arena: an elite's armour follows its plates (1 untouched … 0 every plate broken). */
    armorTo(a: number) {
      if (id && id !== 'archbishop' && phase !== 'slain') armor = Math.max(0, Math.min(1, a));
    },
    /** Close out an unfinished fight at the end of the ride. */
    end(t: number): BossEvent[] {
      const out: BossEvent[] = [];
      leave(t, out);
      return out;
    },
    /**
     * A blast or sacrifice landed for `base` armor in combat. Elites lose their own armor;
     * the Archbishop returns the extra strip owed by an open Afterimage window.
     */
    hit(power: number, base: number, t: number): number {
      if (!id || phase === 'slain' || phase === 'fled') return 0;
      if (id !== 'archbishop') {
        if (!opts.arena) armor = Math.max(0, armor - eliteHit() * power);
        return 0;
      }
      return window >= 0 && t < window ? base * (windowMult() - 1) : 0;
    },
    view(): BossView | null {
      if (!id) return null;
      const km = kneesMax();
      return {
        id,
        phase,
        armor,
        knees,
        kneesMax: km,
        slump: Math.min(1, knees / km),
        climb,
        pipes,
        pipesMax: pipesMax(),
        window,
        windowMult: windowMult(),
        heart: id === 'archbishop' ? Math.min(1, Math.max(phase === 'chase' ? 0.7 : 0, 1 - armor)) : 1 - armor,
        slainAt,
        fledAt,
        phaseAt,
        sealWon,
        attack: attack && phase !== 'slain' && phase !== 'fled' ? { ...attack } : null,
        ...(fate ? { fate } : {}),
        verb: verbOf(),
        scars: scars.filter((s) => s.boss === id).map((s) => s.mark),
      };
    },
    get scars(): readonly Scar[] {
      return scars;
    },
    get slain(): ReadonlySet<BossId> {
      return slain;
    },
    /** Compact summary string for meta (W2-D): `boss:mark,mark;boss:mark`, or 'None'. */
    scarLine(): string {
      const by = new Map<BossId, string[]>();
      for (const s of scars) by.set(s.boss, [...(by.get(s.boss) ?? []), s.mark]);
      return [...by].map(([b, m]) => b + ':' + m.join(',')).join(';') || 'None';
    },
  };
}
export type BossFight = ReturnType<typeof createBoss>;
