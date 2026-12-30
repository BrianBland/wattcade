import { describe, expect, it } from 'vitest';
import { runHeadless } from '../../../core';
import { module as game } from '../index';
import { scenarios } from '../scenarios';
import { createBoss, phaseOf } from '../sim/boss';
import { makeCourse } from '../sim/course';
import type { BossId, Pace, Segment, Stage } from '../sim/types';

const num = (_k: string, d: number) => () => d;
function stage(boss: BossId, rows: Array<[number, Pace, string?]>, index = 0, piece: Stage['piece'] = 'archbishop'): Stage {
  return {
    index,
    start: index * 60,
    len: 60,
    name: boss,
    district: 0,
    districtName: 'test',
    piece,
    faction: 'Siren',
    theme: piece,
    boss,
    segments: rows.map(([at, pace, label], i): Segment => ({ at, len: (rows[i + 1]?.[0] ?? 60) - at, pace, label: label ?? pace })),
  };
}
/** Ride a course through the boss module at 10 Hz; `armor` is what its plates leave standing. */
function ride(stages: Stage[], armor: (t: number) => number = () => 1) {
  const course = makeCourse(stages);
  const boss = createBoss(num);
  const events: string[] = [];
  const phases: string[] = [];
  for (let t = 0.1; t <= course.duration + 1e-6; t += 0.1) {
    const at = course.at(t);
    for (const e of boss.tick({ t, stage: at.stage, seg: at.seg, qualified: false })) events.push(e.type);
    boss.armorTo(armor(t));
    const p = boss.view()?.phase;
    if (p && p !== phases.at(-1)) phases.push(p);
  }
  return { boss, events, phases, view: boss.view(), duration: course.duration };
}
const archbishop = () => [
  stage('archbishop', [[0, 'over'], [10, 'under'], [20, 'over'], [30, 'under'], [40, 'over'], [50, 'under']], 0),
  stage('archbishop', [[0, 'ramp']], 1),
  stage('archbishop', [[0, 'vo2on'], [15, 'vo2off'], [30, 'vo2on'], [45, 'vo2off']], 2),
  stage('archbishop', [[0, 'tempo'], [40, 'sprint']], 3),
];

describe('RIPCORD bosses', () => {
  it('maps War Temple segments to phases', () => {
    const s = archbishop();
    expect(phaseOf(s[0].segments[0])).toBe('knees');
    expect(phaseOf(s[1].segments[0])).toBe('nave');
    expect(phaseOf(s[2].segments[1])).toBe('organ');
    expect(phaseOf(s[3].segments[1])).toBe('chase');
  });
  it('phases follow the clock and only ever move on; its armour is its plates', () => {
    const r = ride(archbishop(), (t) => (t > 100 ? 0.5 : 1));
    expect(r.phases).toEqual(['knees', 'nave', 'organ', 'chase']);
    expect(r.view).toMatchObject({ armor: 0.5, slainAt: -1, fledAt: -1 });
    expect(r.view!.heart).toBeGreaterThanOrEqual(0.7); // the chase bares it
  });
  it('is one War Temple fight across its stages: steps back between them, and ends only with the ride', () => {
    // a phase, a rest with no boss, then the heart: no "limps away" at the rest, and it comes back as it was
    const rest = { ...stage('archbishop', [[0, 'easy']], 1, 'ferry'), boss: undefined };
    const stages = [archbishop()[0], rest, { ...archbishop()[3], index: 2 }];
    const r = ride(stages);
    expect(r.events).not.toContain('boss-fled');
    expect(r.events.filter((e) => e === 'boss-enter')).toHaveLength(2); // walks in, steps back, walks in again
    expect(r.view).toMatchObject({ id: 'archbishop', phase: 'chase' });
    // the ending concludes it: fallen slays it, the others send it off scarred; its view stays up after its stages
    for (const [ending, phase] of [['fallen', 'slain'], ['crippled', 'fled'], ['whole', 'fled']] as const) {
      const { boss } = ride(stages, () => (ending === 'whole' ? 1 : 0.5));
      boss.conclude(ending, 180);
      const v = boss.view()!;
      expect(v).toMatchObject({ id: 'archbishop', phase, fate: ending, attack: null });
      expect(ending === 'fallen' ? v.slainAt : v.fledAt).toBe(180);
      expect(boss.slain.has('archbishop')).toBe(ending === 'fallen');
      expect(boss.scars.map((s) => s.mark)).toEqual(ending === 'crippled' ? ['broken plates'] : []);
      expect(boss.end(190)).toEqual([]); // nothing more to say
      const daybreak = { ...stage('archbishop', [[0, 'easy']], 3, 'escape'), boss: undefined, start: 180 };
      expect(boss.tick({ t: 181, stage: daybreak, seg: daybreak.segments[0], qualified: false })).toEqual([]);
      expect(boss.view()).toMatchObject({ id: 'archbishop', phase, fate: ending });
    }
  });
  it('elites change phase at half their plates, fall at their surge and flee scarred when it never comes', () => {
    const kennel = stage('kennelmaster', [[0, 'threshold'], [45, 'threshold']], 0, 'elite');
    const won = ride([kennel], (t) => 1 - t / 60);
    expect(won.events).toEqual(expect.arrayContaining(['boss-enter', 'boss-phase']));
    expect(won.boss.slay(60, true)).toMatchObject([{ type: 'boss-slain', data: { full: true } }]);
    expect(won.boss.view()).toMatchObject({ phase: 'slain', slainAt: 60 });
    expect(won.boss.slay(61, true)).toEqual([]); // once
    const half = ride([{ ...kennel, boss: 'ossuary-queen' }], () => 0.6);
    expect(half.boss.end(60)[0]?.type).toBe('boss-fled');
    expect(half.boss.scars).toEqual([{ boss: 'ossuary-queen', mark: 'cracked crown' }]);
    const idle = ride([{ ...kennel, boss: 'market-saint' }]);
    idle.boss.end(60);
    expect(idle.boss.scars).toEqual([]); // nothing to show for an untouched elite
  });
  it('never changes trainer commands', () => {
    // Bosses only read the cue. The same ride with the boss module stubbed out sends the same load.
    const scenario = scenarios.find((s) => s.name === 'ride20-follow-cue')!;
    const a = runHeadless({ game, ...scenario });
    const b = runHeadless({ game, ...scenario, simOpts: { ...scenario.simOpts, noBoss: true } });
    expect(b.summary.scars).toBe('None');
    expect(a.mixerCommands).toEqual(b.mixerCommands);
  });
  it('attacks on a telegraphed clock the renderer can stage: wind-up, slam, punish window', () => {
    const boss = createBoss(num);
    const elite = stage('market-saint', [[0, 'threshold']], 0, 'elite');
    const course = makeCourse([elite, { ...elite, index: 1, start: 60 }]);
    const seen: Array<{ type: string; kind: string; t: number; quiet?: boolean }> = [];
    let windows = 0;
    for (let t = 0.1; t <= 60; t += 0.1) {
      const at = course.at(t);
      for (const e of boss.tick({ t, stage: at.stage, seg: at.seg, qualified: false })) if (e.type === 'boss-attack' || e.type === 'boss-slam') seen.push({ type: e.type, kind: String(e.data.kind), t, quiet: e.quiet });
      // Half its plates go halfway through, so the second phase (faster, new rotation) shows.
      if (t > 30) boss.armorTo(0.4);
      if (t > 55) boss.slay(t, true);
      const a = boss.view()!.attack;
      if (a) {
        windows++;
        expect(a.hit).toBeCloseTo(a.at + 0.95);
        expect(a.end).toBeCloseTo(a.hit + 1.4);
        expect(t).toBeLessThan(a.end + 1e-9);
      }
    }
    const attacks = seen.filter((e) => e.type === 'boss-attack');
    expect(attacks.length).toBeGreaterThanOrEqual(8);
    expect(seen.every((e) => e.quiet)).toBe(true); // stays in the sim, never a session event
    expect(attacks[0].t).toBeCloseTo(3.1, 0);
    expect(attacks.slice(0, 2).map((a) => a.kind)).toEqual(['barrage', 'grab']);
    // Every wind-up is followed by its slam 0.95 s later.
    for (const a of attacks) expect(seen.some((e) => e.type === 'boss-slam' && Math.abs(e.t - a.t - 0.95) < 0.15)).toBe(true);
    expect(windows).toBeGreaterThan(0);
    // Slain: no more attacks.
    expect(boss.view()!.phase).toBe('slain');
    const last = attacks.at(-1)!.t;
    expect(boss.view()!.attack).toBeNull();
    expect(last).toBeLessThan(60);
  });
  it('drops a blow it was winding up when it is beaten down or leaps across, and regroups before the next', () => {
    const boss = createBoss(num);
    const elite = stage('kennelmaster', [[0, 'threshold']], 0, 'elite');
    const at: number[] = [];
    let cut = false;
    for (let t = 0.1; t < 20; t += 0.1) {
      const down = t > 3.5 && t < 6; // (its first wind-up starts at 3 s)
      for (const e of boss.tick({ t, stage: elite, seg: elite.segments[0], qualified: false, free: !down, plate: t < 12 ? 0 : 1 })) {
        if (e.type === 'boss-attack') at.push(t);
        if (e.type === 'boss-slam') expect(t).toBeGreaterThan(6);
      }
      if (down) (expect(boss.view()!.attack).toBeNull(), (cut = true));
      if (t > 12.05 && t < 13.7) expect(boss.view()!.attack).toBeNull();
    }
    expect(cut).toBe(true);
    expect(at[0]).toBeCloseTo(3.1, 0);
    expect(at[1]).toBeGreaterThanOrEqual(7.7);
  });
});
