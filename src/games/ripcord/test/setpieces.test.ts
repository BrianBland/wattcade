import { describe, expect, it } from 'vitest';
import { createObjective, eligibleSegments, objectiveSpecs, type CueView, type ObjectiveEvent } from '../sim/setpieces';
import { cathedralCourse } from '../sim/course';
import type { Pace, Segment, SetPieceId, Stage } from '../sim/types';

// Objectives read only the ride's judgment (on / settling / fix) and the course segment, so a
// rider on cue always wins and a rider off cue never does. Stage shapes follow audit §4.1.
const DT = 1 / 30;
const GRACE = 2.5;

function stage(piece: SetPieceId, rows: ReadonlyArray<readonly [number, Pace]>): Stage {
  const segments: Segment[] = [];
  let at = 0;
  for (const [len, pace] of rows) {
    segments.push({ at, len, pace, label: pace });
    at += len;
  }
  return { index: 0, start: 0, len: at, name: piece, district: 0, districtName: '', piece, faction: 'Wolf', theme: piece, segments };
}
/** One stage per §4.2 piece in its §4.1 archetype shape. */
const shapes: Record<string, Stage> = {
  bellyard: stage('bellyard', [[60, 'easy']]),
  procession: stage('procession', [
    [45, 'threshold'],
    [15, 'float'],
  ]),
  kennel: stage('kennel', [[60, 'spin']]),
  foundry: stage('foundry', [[60, 'grind']]),
  organ: stage('organ', [
    [30, 'vo2on'],
    [30, 'vo2off'],
    [30, 'vo2on'],
    [30, 'vo2off'],
  ]),
  rooftops: stage('rooftops', [
    [8, 'sprint'],
    [12, 'float'],
    [8, 'sprint'],
    [12, 'float'],
    [8, 'sprint'],
    [12, 'float'],
  ]),
  counterweight: stage('counterweight', [
    [30, 'over'],
    [30, 'under'],
    [30, 'over'],
    [30, 'under'],
  ]),
  mirror: stage('mirror', [[60, 'tempo']]),
  censer: stage('censer', [
    [15, 'pyramid'],
    [15, 'pyramid'],
    [15, 'pyramid'],
    [15, 'pyramid'],
  ]),
  nave: stage('nave', [[60, 'ramp']]),
  choir: stage('choir', [[60, 'tempo']]),
  elite: stage('elite', [
    [45, 'threshold'],
    [15, 'float'],
  ]),
  archbishop: stage('archbishop', [
    [30, 'over'],
    [30, 'under'],
  ]),
};

type Rider = (sec: number, seg: Segment) => Partial<CueView>;
/** The ride's settle grace: the first GRACE seconds of each segment, as ride.ts reports it. */
function run(s: Stage, rider: Rider) {
  const spec = objectiveSpecs[s.piece]!;
  const m = createObjective(s.piece, s, spec, spec.unitS, 0.7, GRACE);
  const events: ObjectiveEvent[] = [];
  let progress = 0;
  for (let sec = 0; sec < s.len; sec += DT) {
    const seg = s.segments.find((g) => sec >= g.at && sec < g.at + g.len)!;
    const settling = sec - seg.at < GRACE;
    const cue: CueView = { on: false, settling, moving: true, fix: '', ...rider(sec, seg) };
    events.push(...m.tick(DT, sec, cue));
    const v = m.view();
    expect(v.progress).toBeGreaterThanOrEqual(progress - 1e-9); // never goes backwards…
    if (!spec.continuous) progress = v.progress; // …except a broken continuous hold
    expect(v.verb.length).toBeLessThanOrEqual(18);
  }
  events.push(...m.close());
  return { m, events, view: m.view() };
}
/** On cue except inside the settle grace, where the ride is still catching up. */
const onCue: Rider = (sec, seg) => ({ on: sec - seg.at >= GRACE });

describe('RIPCORD set-piece objectives', () => {
  it('covers the thirteen asking pieces and nothing else', () => {
    expect(Object.keys(objectiveSpecs).sort()).toEqual(Object.keys(shapes).sort());
    for (const piece of ['ferry', 'market', 'escape'] as const) expect(objectiveSpecs[piece]).toBeUndefined();
  });

  for (const [piece, s] of Object.entries(shapes))
    it(piece + ': a rider on cue wins, an idle or off-cue rider never does', () => {
      const good = run(s, onCue);
      expect(good.view.state).toBe('won');
      expect(good.events.filter((e) => e.type === 'won')).toHaveLength(1);
      expect(good.events.filter((e) => e.type === 'unit')).toHaveLength(good.m.units);
      for (const rider of [() => ({ on: false }), () => ({ on: false, moving: false, fix: 'Pedal' })]) {
        const bad = run(s, rider);
        expect(bad.view.state).toBe('missed');
        expect(bad.events.some((e) => e.type === 'unit')).toBe(false);
        expect(bad.events.filter((e) => e.type === 'missed')).toHaveLength(1);
      }
    });

  it('wins every objective on the twelve-minute course while on cue (fallback segments)', () => {
    for (const s of cathedralCourse.stages) {
      if (!objectiveSpecs[s.piece]) continue;
      expect(run(s, onCue).view.state, s.piece).toBe('won');
      expect(run(s, () => ({ on: false })).view.state, s.piece).toBe('missed');
    }
  });

  it('only counts the eligible paces: riding the floats alone loses the sprint ladder', () => {
    const s = shapes.rooftops;
    expect(eligibleSegments(s, objectiveSpecs.rooftops!).map((g) => g.pace)).toEqual(['sprint', 'sprint', 'sprint']);
    const lazy = run(s, (_sec, seg) => ({ on: seg.pace === 'float' }));
    expect(lazy.view.state).toBe('missed');
    // Positive baseline: the same rider who also holds the sprints wins.
    expect(run(s, (sec, seg) => ({ on: sec - seg.at >= GRACE || seg.pace === 'float' })).view.state).toBe('won');
  });

  it('marks a missed sprint as soon as it can no longer be held, not before', () => {
    const s = shapes.rooftops;
    const r = run(s, (sec, seg) => ({ on: sec >= 20 && sec - seg.at >= GRACE })); // sat out the first go
    expect(r.view.state).toBe('missed');
    expect(r.events.filter((e) => e.type === 'unit')).toHaveLength(0);
  });

  it('splits a shield only for unbroken effort; the settle grace never breaks it', () => {
    const s = shapes.procession;
    // Off cue for one second every four: never five continuous seconds.
    const choppy = run(s, (sec) => ({ on: sec % 4 >= 1 }));
    expect(choppy.events.filter((e) => e.type === 'unit')).toHaveLength(0);
    expect(choppy.view.state).toBe('missed');
    // Positive baseline: the same duty cycle inside the grace keeps its progress.
    expect(run(s, onCue).view.state).toBe('won');
  });

  it('slips the foundry clutch while spinning above the cap, then resumes', () => {
    const s = shapes.foundry;
    const r = run(s, (sec) => (sec >= 10 && sec < 14 ? { on: false, fix: 'Slow spin' } : { on: sec >= GRACE }));
    expect(r.events.filter((e) => e.type === 'slip')).toHaveLength(1);
    expect(r.view.state).toBe('won');
    const m = createObjective('foundry', s, objectiveSpecs.foundry!, 6, 0.7, GRACE);
    m.tick(DT, 12, { on: false, settling: false, moving: true, fix: 'Slow spin' });
    expect(m.view().verb).toBe('Clutch slipped');
  });

  it('fires each charged organ pipe in the OFF half after it', () => {
    const r = run(shapes.organ, onCue);
    const order = r.events.map((e) => e.type).filter((t) => t !== 'won');
    expect(order).toEqual(['unit', 'fire', 'unit', 'fire']);
  });

  it('never asks for more than the fill share of the eligible time', () => {
    for (const s of Object.values(shapes)) {
      const spec = objectiveSpecs[s.piece]!;
      const m = createObjective(s.piece, s, spec, 1000, 0.7, GRACE); // a silly tunable stays winnable
      let sec = 0;
      for (; sec < s.len && m.state !== 'won'; sec += DT) {
        const seg = s.segments.find((g) => sec >= g.at && sec < g.at + g.len)!;
        m.tick(DT, sec, { on: sec - seg.at >= GRACE, settling: sec - seg.at < GRACE, moving: true, fix: '' });
      }
      expect(m.state, s.piece).toBe('won');
    }
  });
});
