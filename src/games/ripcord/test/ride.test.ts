import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, testProfile, TuningRegistry } from '../../../core';
import type { TrainerCapabilities } from '../../../contracts';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import { PACES, PUSH } from '../sim/archetypes';
import { surgeCount } from '../sim/course';
import type { State } from '../sim/game';

type Mode = 'resistance' | 'erg' | 'sim';
const caps: Record<Mode, TrainerCapabilities | null> = {
  resistance: null,
  erg: { erg: true, resistance: false, sim: false },
  sim: { erg: false, resistance: false, sim: true },
};
function session(script: string, minutes: 20 | 32 | 45, mode: Mode = 'resistance', simOpts: Record<string, unknown> = {}) {
  let dataHub: DataHub | undefined;
  if (caps[mode]) {
    dataHub = new DataHub();
    dataHub.capabilities = () => caps[mode];
  }
  const s = createGameSession({
    game,
    profile: testProfile(),
    input: new InputHub(),
    fake: { script },
    seed: 3,
    simOpts: { minutes, ...simOpts },
    ...(dataHub ? { dataHub } : {}),
  });
  return { s, state: () => s.sim.snapshot() as State };
}

/** Rider power per second as ×FTP, from the session's 1 Hz samples. */
function zones(samples: ReadonlyArray<{ power: number }>, ftp: number) {
  const f = samples.map((x) => x.power / ftp);
  return {
    above88: f.filter((x) => x >= 0.88).length,
    above105: f.filter((x) => x >= 1.05).length,
    recovery: f.filter((x) => x <= 0.66 + 0.5 / ftp).length / f.length,
  };
}

// Whole rides at 30 Hz: give them room on a busy machine.
const LONG = 60_000;

describe('RIPCORD ride', () => {
  it('follow-cue at 32 minutes: 9–12 min at ≥ 0.88 FTP, ≥ 90 s at ≥ 1.05, ≥ 25 % recovery', () => {
    const { s } = session('follow-cue', 32);
    s.step(32 * 60 * 30);
    const rec = s.finish();
    const z = zones(rec.samples, testProfile().ftp);
    expect(z.above88).toBeGreaterThanOrEqual(9 * 60);
    expect(z.above88).toBeLessThanOrEqual(12 * 60);
    expect(z.above105).toBeGreaterThanOrEqual(90);
    expect(z.recovery).toBeGreaterThanOrEqual(0.25);
    expect(rec.gameSummary.surges).toBe(surgeCount(32));
  }, LONG);

  it('cue and judgment agree on every tick, across every kind of segment change', () => {
    const fixes = new Set<string>(),
      paces = new Set<string>();
    for (const [script, mode, minutes] of [
      ['follow-cue', 'resistance', 45],   // the long ride has every pace; the others are here for how they miss
      ['mash', 'resistance', 20],
      ['z2', 'resistance', 20],
      ['spin', 'erg', 20],
      ['grind', 'resistance', 20],
      ['follow-cue', 'erg', 32],
    ] as const) {
      const { s, state } = session(script, minutes, mode);
      let prev: State | null = null;
      for (let i = 0; i < minutes * 60 * 30; i += 4) {
        s.step(4);
        const snap = state();
        const c = snap.cue;
        const power = Math.round(s.ctx.bike().power3s),
          rpm = Math.round(c.rpm);
        // The fix names the gauge that is off. No fix means both gauges are in band.
        if (c.fix === 'Spin up') expect(rpm).toBeLessThan(c.low);
        else if (c.fix === 'Slow spin') expect(rpm).toBeGreaterThan(c.high!);
        else if (c.fix === 'Push') expect(power).toBeLessThan(c.minW);
        else if (c.fix === 'Ease off') expect(power).toBeGreaterThan(c.maxW);
        else if (c.fix === '') {
          expect(rpm).toBeGreaterThanOrEqual(c.low);
          if (c.high) expect(rpm).toBeLessThanOrEqual(c.high);
        }
        fixes.add(c.fix);
        paces.add(c.kind);
        // The cue always judges the segment it is in, and settles after each change.
        expect(c.kind).toBe(snap.seg.pace);
        if (snap.t < snap.duration) expect(c.kind).toBe(snap.timeline[0].pace);
        if (prev && prev.seg.label + prev.stage.index !== snap.seg.label + snap.stage.index && snap.sec - c.seg.at < 0.2) {
          expect(c.settling).toBe(true);
          // The rpm announced before the change is the rpm asked after it.
          if (prev.cue.nextRpm !== null && !c.push) expect(c.hooks.cadence).toBe(prev.cue.nextRpm);
        }
        prev = snap;
      }
      s.finish();
    }
    // Positive baselines: every fix happened and every interval pace was judged.
    expect([...fixes].sort()).toEqual(['', 'Ease off', 'Pedal', 'Push', 'Slow spin', 'Spin up'].sort());
    for (const p of ['sprint', 'float', 'vo2on', 'vo2off', 'over', 'under', 'ramp', 'pyramid', 'grind', 'threshold'])
      expect(paces.has(p), p).toBe(true);
  }, LONG);

  it('follow-cue rides on cue through every archetype once settled', () => {
    const { s, state } = session('follow-cue', 32);
    const time: Record<string, [on: number, all: number]> = {};
    for (let i = 0; i < 32 * 60 * 30; i++) {
      s.step(1);
      const c = state().cue;
      if (c.settling || !c.moving) continue;
      const t = (time[c.kind] ??= [0, 0]);
      t[1]++;
      if (c.on) t[0]++;
    }
    for (const [pace, [on, all]] of Object.entries(time)) expect(on / all, pace).toBeGreaterThan(0.85);
    s.finish();
  }, LONG);

  const ergSeen = new Set<string>();
  for (const minutes of [20, 32, 45] as const)
    it(minutes + ' min ERG-only: never resistance, never extra watts for a surge or a sprint, cadence lifts instead', () => {
      const { s, state } = session('follow-cue', minutes, 'erg');
      const seen = ergSeen;
      for (let i = 0; i < minutes * 60 * 30; i += 5) {
        s.step(5);
        const { cue, seg, stage } = state();
        if (cue.settling) continue;
        seen.add(cue.kind + (cue.push ? '+' : ''));
        const pace = PACES[cue.kind];
        // The trainer holds the stage's own watts: the float's during a sprint, the work's during a surge.
        if (cue.kind === 'sprint') expect(cue.hooks.powerFtp).toBeCloseTo(PACES.float.ftp);
        else if (cue.kind !== 'ramp') expect(cue.hooks.powerFtp).toBeCloseTo(pace.ftp);
        if (cue.push) expect(cue.hooks.cadence).toBe(PUSH.rpm);
        else if (cue.kind === 'vo2on') expect(cue.hooks.cadence).toBe(pace.rpm + 8);
        else if (cue.kind === 'over') expect(cue.hooks.cadence).toBe(pace.rpm + 6);
        else if (cue.kind === 'sprint') expect(cue.hooks.cadence).toBe(pace.rpm);
        expect(seg.pace).toBe(cue.kind);
        expect(stage.len).toBeGreaterThan(0);
      }
      expect(s.commands.some((c) => c.mode === 'erg')).toBe(true);
      expect(s.commands.some((c) => c.mode === 'resistance')).toBe(false);
      expect(s.finish().gameSummary.surges).toBe(surgeCount(minutes));
    }, LONG);
  it('ERG-only rides above met every special case (positive baseline)', () => {
    for (const k of ['sprint', 'vo2on', 'over', 'threshold+', 'under+', 'ramp']) expect(ergSeen.has(k), k).toBe(true);
  });

  it('ERG-only riders who ignore the cue earn no surge: idle and steady zone 2', () => {
    for (const script of ['idle', 'z2']) {
      const { s } = session(script, 32, 'erg');
      s.step(32 * 60 * 30);
      expect(s.finish().gameSummary.surges, script).toBe(0);
    }
  }, LONG);

  it('SIM-only grade follows the archetype: flat recoveries, a steep grind, a light sprint', () => {
    const { s, state } = session('follow-cue', 45, 'sim');
    const grade: Record<string, number> = {};
    for (let i = 0; i < 45 * 60 * 30; i += 5) {
      s.step(5);
      const c = s.mixer.command;
      if (c?.mode === 'sim' && !state().cue.push) grade[state().cue.kind] = c.gradePct;
    }
    expect(s.commands.every((c) => c.mode === 'sim')).toBe(true);
    for (const p of ['easy', 'vo2off', 'float']) expect(grade[p], p).toBe(0);
    expect(grade.grind).toBeGreaterThan(grade.threshold);
    expect(grade.sprint).toBeLessThan(grade.threshold);
    expect(grade.vo2on).toBeGreaterThan(grade.tempo);
    s.finish();
  }, LONG);

  it('ERG: low power while the trainer steps up into a segment never reads as off cue', () => {
    const pushes = (stepS: number) => {
      const saved = JSON.stringify({ 'ripcord.ergStepS': stepS });
      const storage = { getItem: (k: string) => (k.endsWith('.ripcord') ? saved : null), setItem() {}, removeItem() {} };
      const dataHub = new DataHub();
      dataHub.capabilities = () => caps.erg;
      const s = createGameSession({ game, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, seed: 3, simOpts: { minutes: 20 }, dataHub, tuningRegistry: new TuningRegistry({ profileId: 'test', storage }) });
      let n = 0,
        start = 0,
        left = 0;
      for (let i = 0; i < 20 * 60 * 30 && !s.sim.isOver(); i++) {
        s.step(1);
        const snap = s.sim.snapshot() as State;
        if (snap.seg.left > left) start = snap.t; // a new segment
        left = snap.seg.left;
        if (snap.cue.fix === 'Push' && snap.t - start < 7.9) n++;
      }
      s.finish();
      return n;
    };
    expect(pushes(0)).toBeGreaterThan(60); // the baseline: without it an on-cue ERG rider is told to push
    expect(pushes(8)).toBe(0);
  }, LONG);

  it('45 minutes with the autopilot: bounded state, finite numbers, a clean finish', () => {
    const { s, state } = session('follow-cue', 45, 'resistance', { autopilot: 'triples' });
    const finite = (v: unknown, path: string): void => {
      if (typeof v === 'number') expect(Number.isFinite(v), path).toBe(true);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) finite(x, path + '.' + k);
    };
    let staged = 0;
    for (let i = 0; i < 45 * 60; i++) {
      s.step(30);
      const snap = state();
      expect(snap.fx.length).toBeLessThan(128);
      expect(snap.enemies.length).toBeLessThan(32);
      expect(snap.timeline.length).toBeLessThan(24);
      // the War Temple stays on the road to play the ending's scene
      if (snap.stakes.ending) (expect(snap.boss?.id, 'at ' + i + ' s').toBe('archbishop'), staged++);
      if (i % 60 === 0) {
        finite(snap, 'snapshot');
        finite(s.sim.hud?.(), 'hud');
      }
    }
    expect(staged).toBeGreaterThan(30);
    expect(s.sim.isOver()).toBe(true);
    const sum = s.finish().gameSummary;
    finite(sum, 'summary');
    expect(sum.surges).toBe(surgeCount(45));
    expect(Number(sum.sacrifices)).toBeGreaterThan(20);
  }, LONG);
});
