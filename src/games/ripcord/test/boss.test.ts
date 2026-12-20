import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, runHeadless, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import { scenarios } from '../scenarios';
import { createBoss, phaseOf, type BossInput } from '../sim/boss';
import { makeCourse } from '../sim/course';
import type { State } from '../sim/game';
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
/** Ride a course through the boss module at 10 Hz with `on` deciding work on cue. */
function ride(stages: Stage[], on: (t: number) => boolean, armor = () => 1, strikes = false) {
  const course = makeCourse(stages);
  const boss = createBoss(num);
  const events: string[] = [];
  const dt = 0.1;
  let hits = 0;
  for (let t = dt; t <= course.duration + 1e-6; t += dt) {
    const at = course.at(t);
    const input: BossInput = { t, dt, stage: at.stage, seg: at.seg, segSec: at.segSec, on: on(t), settling: at.segSec < 1, armor: armor(), dead: false, qualified: false };
    for (const e of boss.tick(input)) events.push(e.type);
    if (on(t) && boss.view()?.id === 'archbishop') hits += boss.hit(1, 0.01, t) > 0 ? 1 : 0;
    else if (on(t) && strikes && t % 1 < dt) boss.hit(2, 0, t); // one pulse a second
  }
  return { boss, events, view: boss.view(), hits, end: boss.end(course.duration) };
}
const archbishop = () => [
  stage('archbishop', [[0, 'over'], [10, 'under'], [20, 'over'], [30, 'under'], [40, 'over'], [50, 'under']], 0),
  stage('archbishop', [[0, 'ramp']], 1),
  stage('archbishop', [[0, 'vo2on'], [15, 'vo2off'], [30, 'vo2on'], [45, 'vo2off']], 2),
  stage('archbishop', [[0, 'tempo'], [40, 'sprint']], 3),
];

describe('RIPCORD bosses', () => {
  it('maps archbishop segments to phases', () => {
    const s = archbishop();
    expect(phaseOf(s[0], s[0].segments[0])).toBe('knees');
    expect(phaseOf(s[1], s[1].segments[0])).toBe('nave');
    expect(phaseOf(s[2], s[2].segments[1])).toBe('organ');
    expect(phaseOf(s[3], s[3].segments[1])).toBe('chase');
  });
  it('cracks a knee per over, climbs, bursts pipes and opens windows when following the cue', () => {
    const { events, view, hits } = ride(archbishop(), () => true);
    expect(view?.knees).toBe(3);
    expect(view?.slump).toBeCloseTo(3 / 4);
    expect(view?.climb).toBeGreaterThan(0.9);
    expect(view?.pipes).toBe(2);
    expect(events.filter((e) => e === 'boss-window')).toHaveLength(2);
    expect(hits).toBeGreaterThan(0); // the window pays ×2.5 while it is open
    expect(view?.phase).toBe('chase');
  });
  it('makes no progress for an idle rider, but phases still follow the clock', () => {
    const { events, view, hits } = ride(archbishop(), () => false);
    expect(view).toMatchObject({ knees: 0, climb: 0, pipes: 0, phase: 'chase' });
    expect(events).not.toContain('boss-knee');
    expect(hits).toBe(0);
  });
  it('an unfinished archbishop limps away wearing its scars', () => {
    const { end, boss } = ride(archbishop(), (t) => t < 30);
    expect(end.map((e) => e.type)).toEqual(['boss-fled']);
    expect(boss.scars.map((s) => s.mark)).toContain('2 cracked knees');
    expect(boss.scarLine()).toMatch(/^archbishop:/);
  });
  it('elites take two phases, fall to steady work and flee scarred when unfinished', () => {
    const kennel = stage('kennelmaster', [[0, 'threshold'], [45, 'threshold']], 0, 'elite');
    const won = ride([kennel], () => true, () => 1, true);
    expect(won.events).toEqual(expect.arrayContaining(['boss-enter', 'boss-phase', 'boss-slain']));
    expect(won.view?.phase).toBe('slain');
    const half = ride([{ ...kennel, boss: 'ossuary-queen' }], (t) => t < 30);
    expect(half.end[0]?.type).toBe('boss-fled');
    expect(half.boss.scars).toEqual([{ boss: 'ossuary-queen', mark: 'cracked crown' }]);
    const idle = ride([{ ...kennel, boss: 'market-saint' }], () => false);
    expect(idle.view?.armor).toBe(1);
    expect(idle.boss.scars).toEqual([]); // nothing to show for an untouched elite
  });
  it('never changes trainer commands', () => {
    // Bosses only read the cue. The same ride with the boss module stubbed out sends the same load.
    const scenario = scenarios.find((s) => s.name === 'cathedral-follow-cue')!;
    const a = runHeadless({ game, ...scenario });
    const b = runHeadless({ game, ...scenario, simOpts: { ...scenario.simOpts, noBoss: true } });
    expect(b.summary.scars).toBe('None');
    expect(a.mixerCommands).toEqual(b.mixerCommands);
  });
  it('stays live for an ERG-only rider through cadence', () => {
    const dataHub = new DataHub();
    dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
    const s = createGameSession({ game, dataHub, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, simOpts: { minutes: 12 } });
    let knees = 0;
    for (let i = 0; i < 720; i++) {
      s.step(30);
      const snap = s.sim.snapshot() as State;
      if (snap.boss?.id === 'archbishop') knees = Math.max(knees, snap.boss.knees);
    }
    expect(knees).toBeGreaterThan(0);
    expect(s.commands.some((c) => c.mode === 'resistance')).toBe(false);
  });
});
