import { describe, expect, it } from 'vitest';
import type { GameContext } from '../../../contracts';
import { createGameSession, DataHub, runHeadless, testProfile } from '../../../core';
import { makeRng } from '../../../core/rng';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import { scenarios } from '../scenarios';
import { resolve } from '../sim/build';
import { createCombat, type CombatCue, type Frame } from '../sim/combat';
import { makeCourse } from '../sim/course';
import type { State } from '../sim/game';
import type { Effect, Pace, SetPieceId, Soul, Stage, Strike, SurgeKind } from '../sim/types';

// Honest combat (audit W1-C): off-cue riding visibly loses, foes that reach the hero knock him
// back, spawns follow stage time, the chain is capped and releases in order. None of it ever
// touches the trainer (the golden test pins trainer commands).
const DT = 1 / 30;

function headless(script: string, seed = 3) {
  const base = scenarios.find((s) => s.name === 'cathedral-' + script)!;
  return runHeadless({ game, ...base, seed });
}
const rate = (s: Record<string, number | string>) => Number(s.objectives) / Math.max(1, Number(s.setPieces));

describe('RIPCORD combat: scripted riders', () => {
  for (const seed of [3, 7, 11]) {
    it('separates riders by effort (seed ' + seed + ')', () => {
      const follow = headless('follow-cue', seed).summary;
      const z2 = headless('z2', seed).summary;
      const spin = headless('spin', seed).summary;
      const idle = headless('idle', seed).summary;
      expect(Number(follow.setPieces)).toBeGreaterThan(0);
      expect(rate(follow)).toBeGreaterThanOrEqual(0.8);
      expect(rate(z2)).toBeLessThanOrEqual(0.35);
      // (v5b: foes close in and hold for their wind-up instead of barging past, so the spinner's soul pulses catch
      // more of them: ~0.86 of follow-cue's kills, was ~0.75; the guard turns his off-cue blade away meanwhile)
      expect(Number(spin.kills)).toBeLessThanOrEqual(0.9 * Number(follow.kills));
      expect(Number(spin.kills)).toBeGreaterThan(0); // the spinner still fights, it just loses ground
      expect(idle.kills).toBe(0);
      expect(idle.objectives).toBe(0);
      expect(idle.knocks).toBe(0);
    });
  }

  it('knocks back the off-cue rider and spares the rider on cue', () => {
    const z2 = headless('z2');
    const follow = headless('follow-cue');
    // Positive baseline: riding below the ask lets armor through, and it hurts.
    expect(Number(z2.summary.knocks)).toBeGreaterThan(10);
    expect(Number(follow.summary.knocks)).toBeLessThanOrEqual(1);
    const knocks = z2.events.filter((e) => e.type === 'ripcord-knock').map((e) => e.t);
    expect(knocks.length).toBe(z2.summary.knocks);
    for (let i = 1; i < knocks.length; i++) expect(knocks[i] - knocks[i - 1]).toBeGreaterThanOrEqual(3 - 1e-6);
    // Never a game over: the ride runs to the end either way.
    expect(z2.isOver).toBe(true);
  });

  it('completes the objectives with no presses, rerolls or sacrifices', () => {
    const run = headless('follow-cue');
    expect(run.summary.rerolls).toBe(0);
    expect(run.summary.sacrifices).toBe(0);
    expect(run.summary.objectives).toBe(run.summary.setPieces);
    const won = run.events.filter((e) => e.type === 'ripcord-objective' && e.data?.won === true);
    expect(won).toHaveLength(Number(run.summary.objectives));
  });

  it('ERG-only riders on cue win the objectives too', () => {
    const dataHub = new DataHub();
    dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
    const s = createGameSession({ game, dataHub, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, simOpts: { minutes: 12 } });
    for (let i = 0; i < 720; i++) s.step(30);
    const summary = s.finish().gameSummary;
    expect(rate(summary)).toBeGreaterThanOrEqual(0.8);
  });

  it('publishes the objective and knock fx in the snapshot', () => {
    const s = createGameSession({ game, profile: testProfile(), input: new InputHub(), seed: 3, fake: { script: 'z2' }, simOpts: { minutes: 12 } });
    const seen = { objective: false, knock: false, weight: false };
    for (let i = 0; i < 720 * 30; i += 15) {
      s.step(15);
      const snap = s.sim.snapshot() as State;
      if (snap.objective) {
        seen.objective = true;
        expect(snap.objective.progress).toBeGreaterThanOrEqual(0);
        expect(snap.objective.progress).toBeLessThanOrEqual(1);
      }
      for (const f of snap.fx)
        if (f.kind === 'knock') {
          seen.knock = true;
          seen.weight ||= f.weight === 2;
        }
    }
    expect(seen).toEqual({ objective: true, knock: true, weight: true });
  });
});

// ---------- the combat module on its own ----------
function room(piece: SetPieceId, pace: Pace, len = 60, surge?: SurgeKind): Omit<Stage, 'index' | 'start'> {
  return {
    len,
    name: piece,
    district: 0,
    districtName: '',
    piece,
    faction: 'Maw',
    theme: piece,
    segments: surge ? [{ at: 0, len, pace, label: pace, surge }] : [{ at: 0, len, pace, label: pace }],
  };
}
function harness(rooms: Array<Omit<Stage, 'index' | 'start'>>, seed = 1) {
  const course = makeCourse(rooms.map((r, index) => ({ ...r, index, start: rooms.slice(0, index).reduce((n, x) => n + x.len, 0) })));
  const ctx = { tuning: { num: (_k: string, d: number) => () => d }, rng: makeRng(seed) } as unknown as GameContext;
  const fx: Effect[] = [];
  const events: Array<{ t: number; type: string }> = [];
  let t = 0,
    id = 0;
  const cue: CombatCue = { on: true, settling: false, moving: true, fix: '', kind: 'pace' };
  const combat = createCombat(ctx, {
    now: () => t,
    stage: () => course.at(t).stage,
    cue: () => cue,
    id: () => ++id,
    effect: (kind, x, power = 1, soul, foe, extra) =>
      fx.push({ id: ++id, at: t, travel: 0, x, kind, power, soul, foe, weight: 0, ...extra }),
    score: () => {},
    say: () => {},
    emit: (type) => events.push({ t, type }),
  });
  const frame: Frame = { hand: resolve(['Maw', 'Blood', 'Volt', 'Siren']), slots: [], mods: [], burning: false, qualified: false };
  let rev = 0;
  return {
    combat,
    cue,
    fx,
    events,
    course,
    get t() {
      return t;
    },
    /** Ride for `s` seconds at `rpm` (cuts follow the crank, two per rev). */
    ride(s: number, rpm: number, cutsPerRev = 2) {
      for (let i = 0; i < Math.round(s / DT); i++) {
        t += DT;
        const turns = cue.moving ? (rpm / 60) * DT : 0;
        const cuts = Math.floor((rev + turns) * cutsPerRev) - Math.floor(rev * cutsPerRev);
        rev += turns;
        combat.step(DT, turns, cuts, frame);
      }
    },
  };
}
function spawned(h: ReturnType<typeof harness>) {
  return Math.max(0, ...h.combat.enemies.map((e) => e.id));
}

describe('RIPCORD combat: module', () => {
  it('spawns by stage time, so spinning faster does not farm', () => {
    const slow = harness([room('foundry', 'tempo', 120)]);
    const fast = harness([room('foundry', 'tempo', 120)]);
    slow.cue.on = fast.cue.on = false;
    slow.ride(100, 70);
    fast.ride(100, 120);
    const count = (h: typeof slow) => h.combat.kills + h.combat.escaped + h.combat.enemies.filter((e) => !e.ally).length;
    expect(count(slow)).toBeGreaterThan(40);
    expect(Math.abs(count(fast) - count(slow))).toBeLessThanOrEqual(3);
    // A stopped rider draws no new foes.
    const stopped = harness([room('foundry', 'tempo')]);
    stopped.cue.moving = false;
    stopped.ride(30, 0);
    expect(spawned(stopped)).toBe(0);
  });

  it('off-cue cuts never break armor; on-cue cuts and a matching soul do', () => {
    const h = harness([room('foundry', 'tempo')]);
    const knight = { id: 999, x: 0.3, hp: 5, armor: true, hit: -1, bleed: 0, kind: 'knight' as const };
    (h.combat.enemies as typeof knight[]).push(knight);
    h.cue.on = false;
    h.combat.blade(10, h.cue, { ...frameOf(), burning: false });
    expect(knight.hp).toBe(5);
    h.combat.apply([{ soul: 'Volt', power: 3, tags: [], source: 'pulse' }]);
    expect(knight.hp).toBe(5); // Volt doesn't match a knight
    h.combat.apply([{ soul: 'Siren', power: 1, tags: [], source: 'pulse' }]);
    expect(knight.hp).toBeLessThan(5); // Siren does (its ring falls off with distance)
    expect(knight.hp).toBeGreaterThan(0);
    h.cue.on = true;
    expect(h.combat.blade(2, h.cue, frameOf())).toHaveLength(1);
    expect(knight.hp).toBeLessThanOrEqual(0);
    // Unarmored fodder still takes a weakened off-cue cut (offCueCutPower).
    const monk = { id: 1000, x: 0.3, hp: 2, armor: false, hit: -1, bleed: 0, kind: 'monk' as const };
    (h.combat.enemies as typeof monk[]).push(monk);
    h.cue.on = false;
    h.combat.blade(1, h.cue, frameOf());
    expect(monk.hp).toBeCloseTo(2 - 3 * 0.35);
  });

  it('knocks back on contact with a cooldown, and never while the foe is cut down on cue', () => {
    // Positive baseline: an off-cue rider who never cuts gets knocked, at most once per cooldown.
    const h = harness([room('procession', 'threshold', 120)]);
    h.cue.on = false;
    h.ride(60, 90, 0);
    const knocks = h.events.filter((e) => e.type === 'knock').map((e) => e.t);
    expect(knocks.length).toBeGreaterThan(5);
    for (let i = 1; i < knocks.length; i++) expect(knocks[i] - knocks[i - 1]).toBeGreaterThanOrEqual(3 - 1e-6);
    expect(h.combat.knocked).toBeCloseTo(knocks[knocks.length - 1]);
    expect(h.combat.combo).toBe(0);
    const fx = h.fx.filter((f) => f.kind === 'knock');
    expect(fx.every((f) => f.weight === 2)).toBe(true);
    // Suppression: the same room ridden on cue with the blade never knocks.
    const good = harness([room('procession', 'threshold', 120)]);
    good.ride(60, 90);
    expect(good.events.filter((e) => e.type === 'knock')).toHaveLength(0);
    expect(good.combat.knocked).toBe(-1);
    expect(good.combat.kills).toBeGreaterThan(20);
  });

  it('vaults the nave masonry on cue and is knocked by it off cue', () => {
    const on = harness([room('nave', 'easy')]); // easy: no armored foes, only masonry is a threat
    on.ride(50, 85);
    expect(on.events.filter((e) => e.type === 'knock')).toHaveLength(0);
    const off = harness([room('nave', 'easy')]);
    off.cue.on = false;
    off.ride(50, 85);
    expect(off.events.filter((e) => e.type === 'knock').length).toBeGreaterThan(0);
  });

  it('frees allied hounds from the kennel cages', () => {
    const h = harness([room('kennel', 'spin')]);
    h.cue.kind = 'spin';
    let allies = 0;
    for (let i = 0; i < 50; i++) {
      h.ride(1, 100);
      allies = Math.max(allies, h.combat.enemies.filter((e) => e.ally).length);
    }
    expect(allies).toBeGreaterThan(0);
    expect(h.combat.objective?.state).toBe('won');
  });

  it('caps the threaded chain and releases it in kill order', () => {
    const h = harness([room('procession', 'threshold', 120, 'capture')]);
    h.ride(100, 95);
    expect(h.combat.kills).toBeGreaterThan(24);
    expect(h.combat.chain).toBe(24);
    const before = h.fx.length;
    const { order, kills } = h.combat.release();
    expect(order).toHaveLength(24);
    expect(new Set(order).size).toBe(24);
    expect(h.combat.chain).toBe(0);
    const det = h.fx.slice(before).filter((f) => f.kind === 'detonate');
    expect(det.map((f) => f.order)).toEqual(order.map((_, i) => i));
    expect(det[det.length - 1].weight).toBe(3);
    expect(kills.every((k) => k.by === 'rip' && !k.threaded)).toBe(true);
    expect(h.combat.chain).toBe(0); // rip kills never re-thread
  });

  it('wins objectives on stage time and pays a tithe through the host callback', () => {
    let paid = 0;
    const h = harness([room('bellyard', 'easy'), room('ferry', 'easy')]);
    // The harness host has no tithe hook; rebuild one with it.
    const ctx = { tuning: { num: (_k: string, d: number) => () => d }, rng: makeRng(2) } as unknown as GameContext;
    let t = 0;
    const cue: CombatCue = { on: true, settling: false, moving: true, fix: '', kind: 'easy' };
    const c = createCombat(ctx, {
      now: () => t,
      stage: () => h.course.at(t).stage,
      cue: () => cue,
      id: () => 0,
      effect: () => {},
      score: () => {},
      say: () => {},
      emit: () => {},
      tithe: (n) => (paid += n),
    });
    for (; t < 61; t += DT) c.step(DT, 0.04, 0, frameOf());
    expect(paid).toBe(3);
    expect(c.objectives).toEqual({ won: 1, set: 1 });
    expect(c.objective).toBeNull(); // the ferry asks nothing
  });

  it('survives a 45-minute ride over every piece with bounded state', () => {
    const pieces = Object.keys({
      bellyard: 0, procession: 0, kennel: 0, foundry: 0, organ: 0, rooftops: 0, counterweight: 0,
      ferry: 0, market: 0, mirror: 0, censer: 0, nave: 0, choir: 0, elite: 0, archbishop: 0, escape: 0,
    }) as SetPieceId[];
    const paces: Pace[] = ['easy', 'tempo', 'threshold', 'spin', 'grind', 'vo2on', 'sprint', 'over', 'ramp', 'pyramid'];
    const rooms = Array.from({ length: 45 }, (_, i) => room(pieces[i % pieces.length], paces[i % paces.length], 60, i % 5 === 4 ? 'capture' : undefined));
    const h = harness(rooms, 9);
    const rng = makeRng(4);
    for (let s = 0; s < 45 * 60; s += 2) {
      h.cue.on = rng() < 0.6;
      h.cue.moving = rng() < 0.95;
      h.ride(2, 60 + rng() * 60);
      if (rng() < 0.05) h.combat.apply([{ soul: (['Maw', 'Blood', 'Volt', 'Siren'] as Soul[])[Math.floor(rng() * 4)], power: 2, tags: [], source: 'pulse' }]);
      if (rng() < 0.02) h.combat.release();
      expect(h.combat.enemies.length).toBeLessThanOrEqual(32);
      expect(h.combat.chain).toBeLessThanOrEqual(24);
      for (const e of h.combat.enemies) expect(Number.isFinite(e.x) && Number.isFinite(e.hp)).toBe(true);
      const o = h.combat.objective;
      if (o) expect(Number.isFinite(o.progress)).toBe(true);
      if (s % 120 === 0) h.fx.splice(0, h.fx.length); // the game keeps 2.6 s of fx
    }
    expect(h.t).toBeGreaterThan(45 * 60 - 1);
    const asking = rooms.filter((r) => !['ferry', 'market', 'escape'].includes(r.piece)).length; // they ask nothing
    expect(h.combat.objectives.set).toBe(asking);
    expect(Number.isFinite(h.combat.travel)).toBe(true);
  });
});

function frameOf(): Frame {
  return { hand: resolve(['Maw', 'Blood', 'Volt', 'Siren']), slots: [], mods: [], burning: false, qualified: false };
}

describe('RIPCORD combat: strike tags', () => {
  const crowd = () => {
    const h = harness([room('bellyard', 'tempo', 120)], 5);
    h.ride(8, 0); // foes spawn while moving, none close in without crank turns
    return h;
  };
  const foes = (h: ReturnType<typeof harness>) => h.combat.enemies.filter((e) => !e.ally && e.hp > 0);
  it('stun holds foes in place while the others close in', () => {
    const h = crowd();
    const before = new Map(foes(h).map((e) => [e.id, e.x]));
    expect(before.size).toBeGreaterThan(2);
    h.combat.apply([{ soul: 'Siren', power: 0, tags: ['stun'], source: 'card' }]);
    h.combat.step(DT, 0.2, 0, frameOf());
    for (const e of foes(h)) if (before.has(e.id)) expect(e.x).toBe(before.get(e.id));
    // Positive baseline: without the stun the same frame moves them.
    const g = crowd();
    const was = new Map(foes(g).map((e) => [e.id, e.x]));
    g.combat.step(DT, 0.2, 0, frameOf());
    expect(foes(g).some((e) => was.has(e.id) && e.x < was.get(e.id)!)).toBe(true);
  });
  it('ally frees a bounded number of gold hounds', () => {
    const h = crowd();
    h.combat.apply([{ soul: 'Siren', power: 0, tags: [], source: 'card' }]);
    expect(h.combat.enemies.filter((e) => e.ally).length).toBe(0);
    for (let i = 0; i < 6; i++) h.combat.apply([{ soul: 'Siren', power: 0, tags: ['ally'], source: 'card' }]);
    expect(h.combat.enemies.filter((e) => e.ally).length).toBe(3);
  });
  it('wide reaches two more foes for a Maw maul', () => {
    const touched = (tags: Strike['tags']) => {
      const h = crowd();
      foes(h).forEach((e, i) => (e.x = 0.15 + i * 0.04)); // the jaws bite close: bring the crowd in
      h.combat.apply([{ soul: 'Maw', power: 0.2, tags: [...tags, 'stun'], source: 'card' }]);
      const held = foes(h).map((e) => [e.id, e.x] as const);
      h.combat.step(DT, 0.2, 0, frameOf());
      return foes(h).filter((e) => held.some(([id, x]) => id === e.id && x === e.x)).length;
    };
    expect(touched(['wide'])).toBeGreaterThan(touched([]));
  });
});
