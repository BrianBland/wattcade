import { ELITE_NAMES } from './course';
import type { BossId, Num, Pace, Segment, Stage } from './types';

// Bosses and elites. Every phase is keyed to the stage segment the rider is already riding: bosses read the course and
// never send trainer commands, and phases follow the clock so a fight can never stall. The fight itself is a race across
// a room (sim/arena.ts): the game sets the boss's armour from its broken plates (`armorTo`) and slays an elite at its
// finisher surge (`slay`). This module stages what surrounds that: the phases, the telegraphed attacks and the scars.
// There is one War Temple and its fight is the ending: between its boss stages it steps back (no view), and when its
// district ends the stakes decide its fate and `conclude()` closes the fight with it: fallen → `slain`, crippled or whole
// → `fled`. Its view then stays up through daybreak so the renderer can stage that fate on the same giant.

type BossPhase = 'approach' | 'knees' | 'nave' | 'organ' | 'chase' | 'first' | 'second' | 'slain' | 'fled';
type Scar = { boss: BossId; mark: string };
/** A boss attack the renderer stages: wind-up from `at`, the slam at `hit`, a punish window until `end`. */
type AttackKind = 'stomp' | 'barrage' | 'sweep' | 'whip' | 'loose' | 'slag' | 'grab';
type BossAttack = { kind: AttackKind; n: number; at: number; hit: number; end: number };
export type BossView = {
  id: BossId;
  phase: BossPhase;
  /** 0..1: its plates still standing (sim/arena.ts). */
  armor: number;
  /** 0..1 how exposed the heart is. */
  heart: number;
  /** Sim time the boss fell (-1 alive) or limped away (`fledAt`). */
  slainAt: number;
  fledAt: number;
  /** The current attack (until its punish window closes), null between attacks. */
  attack?: BossAttack | null;
  /** The ride's ending closed this fight (War Temple only): how, and the view stays up after its stages. */
  fate?: 'fallen' | 'crippled' | 'whole';
};
export type BossInput = {
  t: number;
  stage: Stage;
  seg: Segment;
  /** The stage surge was earned (game's `qualified`). */
  qualified: boolean;
  /** The room lets it swing (not down, nor being finished), and the plate being fought for (sim/arena.ts). */
  free?: boolean;
  plate?: number;
};
/** `quiet` events stay in the sim (game.ts reads them) and are not emitted to the session. */
export type BossEvent = { type: string; say?: string; quiet?: boolean; data: Record<string, string | number | boolean> };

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
  'ossuary-queen': [['sweep', 'barrage'], ['sweep', 'barrage', 'sweep']],
};

/** The phase a boss stage segment stands for. */
export function phaseOf(seg: Segment): BossPhase | null {
  if (seg.surge === 'boss') return 'chase';
  return paceToPhase[seg.pace] ?? null;
}

export function createBoss(num: Num) {
  const attackS = num('bossAttackS', 5, 3, 15, 0.5, 'Seconds between a boss’s attacks'),
    attackDelayS = num('bossAttackDelayS', 3, 1, 10, 0.5, 'Seconds from a boss’s entrance to its first attack'),
    windupS = num('bossWindupS', 0.95, 0.3, 1.5, 0.05, 'Seconds a boss winds up before its blow lands'),
    punishS = num('bossPunishS', 1.4, 0.4, 3, 0.1, 'Seconds a boss is open to the hero’s heavy cuts after its blow'),
    regroupS = num('bossRegroupS', 1.8, 0.5, 6, 0.1, 'Seconds a boss needs before it swings again once it is up or has leapt across the room'),
    rage = num('bossRageMult', 0.75, 0.4, 1, 0.05, 'A boss past half its plates waits this share of the time between attacks');
  let id: BossId | null = null;
  let phase: BossPhase = 'approach',
    armor = 1,
    slainAt = -1,
    fledAt = -1,
    sealWon = false,
    stageRef: Stage | null = null,
    attack: BossAttack | null = null,
    attacks = 0,
    nextAttack = Infinity,
    slammed = false,
    plate = -1;
  /** The ending that closed the War Temple's fight, null while it is open. */
  let fate: BossView['fate'] | null = null,
    /** The War Temple stepped back between its boss stages (its fight state kept). */
    away = false;
  const scars: Scar[] = [];
  const slain = new Set<BossId>();
  const archScars = () => (armor < 1 ? ['broken plates'] : []);
  function setPhase(next: BossPhase, out: BossEvent[]) {
    if (next === phase) return;
    phase = next;
    const verb = verbOf();
    out.push({ type: 'boss-phase', say: id ? ELITE_NAMES[id] + ' • ' + verb : verb, data: { boss: id ?? '', phase } });
  }
  function verbOf() {
    if (!id) return '';
    if (id === 'archbishop') return archVerb[phase] ?? '';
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
    out.push({ type: 'boss-fled', say: ELITE_NAMES[id] + ' limps away', data: { boss: id, scars: marks.join(', ') } });
  }
  function enter(stage: Stage, t: number, out: BossEvent[]) {
    const next = stage.boss ?? null;
    if (next === id && next) return; // the Archbishop spans several stages
    if (fate && !next) {
      // its fate is decided: it stays (fallen or walking off) through daybreak
      stageRef = stage;
      return;
    }
    if (!fate && (id === 'archbishop' || away) && (!next || next === 'archbishop')) {
      // one fight across the district's boss stages: it steps back to the skyline between them and returns as it was
      stageRef = stage;
      if (!next) {
        if (id) away = true;
        id = null;
        attack = null;
        return;
      }
      if (away) {
        away = false;
        id = next;
        attack = null;
        nextAttack = t + attackDelayS();
        out.push({ type: 'boss-enter', say: ELITE_NAMES[next], data: { boss: next } });
        return;
      }
    }
    leave(t, out);
    id = next;
    stageRef = stage;
    slainAt = fledAt = -1;
    fate = null;
    armor = 1;
    sealWon = false;
    phase = id === 'archbishop' ? 'approach' : 'first';
    attack = null;
    attacks = 0;
    nextAttack = id ? t + attackDelayS() : Infinity;
    if (id) out.push({ type: 'boss-enter', say: ELITE_NAMES[id], data: { boss: id } });
  }
  /** Telegraphed attacks on their own clock, so the boss visibly fights whatever the rider does. */
  function strike(t: number, out: BossEvent[], free: boolean, at: number) {
    if (!id || phase === 'slain' || phase === 'fled') {
      attack = null;
      return;
    }
    // Beaten down, or leaping across to its next plate: the blow it was winding up never comes.
    if (!free || at !== plate) {
      plate = at;
      attack = null;
      nextAttack = Math.max(nextAttack, t + regroupS());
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
    strike(i.t, out, i.free ?? true, i.plate ?? -1);
    if (fate) return out;
    if (id === 'archbishop') {
      const target = phaseOf(i.seg);
      if (target && order[target] > order[phase]) setPhase(target, out);
      return out;
    }
    if (phase === 'slain') return out;
    if (i.qualified && !sealWon && i.stage.segments.some((s) => s.surge === 'seal')) {
      sealWon = true;
      out.push({ type: 'boss-seal', say: ELITE_NAMES[id] + "'s seal broken", data: { boss: id } });
    }
    if (phase === 'first' && armor <= 0.5) setPhase('second', out);
    return out;
  }
  /** The ride's ending closes the War Temple's fight (sim/stakes.ts decides it when its district ends): fallen
   *  slays it, crippled or whole sends it off wearing its scars. Silent: the ending scene speaks for it. */
  function conclude(ending: NonNullable<BossView['fate']>, t: number) {
    if (id !== 'archbishop' || fate) return;
    fate = ending;
    attack = null;
    if (ending === 'fallen') {
      phase = 'slain';
      slainAt = t;
      slain.add(id);
    } else {
      for (const mark of archScars()) scars.push({ boss: id, mark });
      phase = 'fled';
      fledAt = t;
    }
  }
  /** An elite dies at its finisher surge, `full` when its plates broke (the lesser reward otherwise). */
  function slay(t: number, full: boolean): BossEvent[] {
    if (!id || id === 'archbishop' || phase === 'slain' || phase === 'fled') return [];
    armor = 0;
    phase = 'slain';
    slainAt = t;
    slain.add(id);
    return [{ type: 'boss-slain', say: ELITE_NAMES[id] + ' slain', data: { boss: id, full } }];
  }
  return {
    tick,
    conclude,
    slay,
    /** Its armour follows its plates (1 untouched … 0 every plate broken). */
    armorTo(a: number) {
      if (id && phase !== 'slain') armor = Math.max(0, Math.min(1, a));
    },
    /** Close out an unfinished fight at the end of the ride. */
    end(t: number): BossEvent[] {
      const out: BossEvent[] = [];
      leave(t, out);
      return out;
    },
    view(): BossView | null {
      if (!id) return null;
      return {
        id,
        phase,
        armor,
        heart: id === 'archbishop' ? Math.min(1, Math.max(phase === 'chase' ? 0.7 : 0, 1 - armor)) : 1 - armor,
        slainAt,
        fledAt,
        attack: attack && phase !== 'slain' && phase !== 'fled' ? { ...attack } : null,
        ...(fate ? { fate } : {}),
      };
    },
    get scars(): readonly Scar[] {
      return scars;
    },
    get slain(): ReadonlySet<BossId> {
      return slain;
    },
    /** Compact summary string for meta: `boss:mark,mark;boss:mark`, or 'None'. */
    scarLine(): string {
      const by = new Map<BossId, string[]>();
      for (const s of scars) by.set(s.boss, [...(by.get(s.boss) ?? []), s.mark]);
      return [...by].map(([b, m]) => b + ':' + m.join(',')).join(';') || 'None';
    },
  };
}
