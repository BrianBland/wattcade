// Phase 0 (docs/spinfu/PROMOTION.md §3): the on-cue meter, rank cap, boss effort and combo rules.
import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as spinfu } from '../index';
import type { SpinFuSnapshot } from '../sim/types';

function session(script: string, seed: number, opts: { pairing?: string; ergOnly?: boolean } = {}) {
  let dataHub: DataHub | undefined;
  if (opts.ergOnly) {
    dataHub = new DataHub();
    dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
  }
  return createGameSession({
    game: spinfu,
    profile: testProfile(),
    input: new InputHub(),
    fake: { script },
    seed,
    ...(dataHub ? { dataHub } : {}),
    simOpts: { backstage: false, ...(opts.pairing ? { pairing: opts.pairing } : {}) },
  });
}
const snap = (s: ReturnType<typeof session>) => s.sim.snapshot() as SpinFuSnapshot;

/** Steps until the first wave is graded; returns its wave-clear event data. */
function firstWave(s: ReturnType<typeof session>) {
  for (let i = 0; i < 30 * 120 && s.recorder.events.every((e) => e.type !== 'wave-clear'); i++) s.step(1);
  return s.recorder.events.find((e) => e.type === 'wave-clear')!.data as Record<string, unknown>;
}

describe('Spin-Fu on-cue grading', () => {
  it('judges a heavy wave: follow-cue is on cue, a zone-2 spinner is told to grind and capped below S', () => {
    const good = session('follow-cue', 3, { pairing: 'mallet_vending' });
    const bad = session('z2', 3, { pairing: 'mallet_vending' });
    // Past the intro (2.4 s) and the cue grace (2.5 s).
    good.step(30 * 9);
    bad.step(30 * 9);
    expect(snap(good).cue).toMatchObject({ active: true, state: 'on', fix: 'none' });
    expect(snap(bad).cue).toMatchObject({ active: true, state: 'off', fix: 'grind' });
    expect(firstWave(good)).toMatchObject({ rank: 'S' });
    const w = firstWave(bad);
    expect(w.rank).not.toBe('S');
    expect(Number(w.cuePct)).toBeLessThan(0.35);
  });

  it('shows the on-cue share on the rank stamp', () => {
    const s = session('follow-cue', 4, { pairing: 'toothbrushes_boots' });
    firstWave(s);
    s.step(2);
    expect(snap(s).banner.stamp?.cuePct).toBeGreaterThan(0.9);
  });

  it('off cue for longer than comboOffCueS breaks the combo (positive baseline: on cue it keeps building)', () => {
    // Heavy orbit wave: both riders KO things, but z2 spins over the grind band.
    const good = session('follow-cue', 5, { pairing: 'bowling_pins' });
    const bad = session('z2', 5, { pairing: 'bowling_pins' });
    let goodBroken = false;
    let badBroken = false;
    let goodPeak = 0;
    let badPeak = 0;
    for (let i = 0; i < 30 * 28; i++) {
      good.step(1);
      bad.step(1);
      const g = snap(good).rider.combo;
      const b = snap(bad).rider.combo;
      if (g < goodPeak && snap(good).rider.totalBonks === 0) goodBroken = true;
      if (b < badPeak && snap(bad).rider.totalBonks === 0) badBroken = true;
      goodPeak = Math.max(goodPeak, g);
      badPeak = Math.max(badPeak, b);
    }
    expect(goodPeak).toBeGreaterThan(3);
    expect(goodBroken).toBe(false);
    expect(badPeak).toBeGreaterThan(0);
    expect(badBroken).toBe(true);
  });

  it('bosses take the effort they ask for: a z2 rider sees the boss bow out, follow-cue KOs it', () => {
    const good = session('follow-cue', 6, { pairing: 'boss_duckzilla' });
    const bad = session('z2', 6, { pairing: 'boss_duckzilla' });
    expect(firstWave(good)).toMatchObject({ rank: 'S' });
    expect(good.recorder.events.some((e) => e.type === 'boss-defeated')).toBe(true);
    const w = firstWave(bad);
    expect(bad.recorder.events.some((e) => e.type === 'boss-defeated')).toBe(false);
    expect(['A', 'B', 'C']).toContain(w.rank);
    bad.step(2);
    expect(snap(bad).banner.stamp?.bossBowed).toBe(true);
  });

  it('ERG-only trainers judge cadence alone: follow-cue still earns >= 85% S, z2 does not', () => {
    const run = (script: string) => {
      const s = session(script, 1, { ergOnly: true });
      s.step(30 * 60 * 30);
      expect(snap(s).cue?.erg).toBe(true);
      return s.sim.summary!();
    };
    const good = run('follow-cue');
    const bad = run('z2');
    expect(Number(good.waves)).toBeGreaterThan(30);
    expect(Number(good.sRankPct)).toBeGreaterThanOrEqual(85);
    expect(Number(bad.sRankPct)).toBeLessThan(50);
  });

  // Cue calls (PROMOTION.md §5, tuned 2026-12-13): the cue asks for the surge, so riding on cue answers it.
  it('rope tug: the HEAVE! call raises the published power (grade) or cadence (ERG-only) and the judged floor', () => {
    const watch = (ergOnly: boolean) => {
      const s = session('follow-cue', 1, { pairing: 'rope_tug', ergOnly });
      let base: { powerFtp: number; cadence: number } | null = null;
      let call: { powerFtp: number; cadence: number; powerMin?: number; lo?: number } | null = null;
      for (let i = 0; i < 30 * 40 && !call; i++) {
        s.step(1);
        const sn = snap(s);
        const hooks = sn.hooks as { powerFtp: number; cadence: number };
        if (sn.phase !== 'wave') continue;
        if (!sn.cue?.call && !base) base = { ...hooks };
        if (sn.cue?.call === 'HEAVE!') call = { ...hooks, powerMin: sn.cue?.powerMin, lo: sn.cue?.lo };
      }
      return { base: base!, call: call! };
    };
    const grade = watch(false);
    expect(grade.base).toBeTruthy();
    expect(grade.call).toBeTruthy();
    expect(grade.call.powerFtp).toBeGreaterThan(grade.base.powerFtp * 1.2);
    expect(grade.call.powerMin!).toBeGreaterThan(grade.base.powerFtp);
    expect(grade.call.cadence).toBe(grade.base.cadence); // grind it: the cadence cue stays put
    const erg = watch(true);
    expect(erg.call.cadence).toBeGreaterThan(erg.base.cadence + 8);
    expect(erg.call.lo!).toBeGreaterThan(erg.base.cadence);
  });

  it('tightrope: the lean cue moves against the gusts, and following it keeps the act on cue where steady riding drifts off', () => {
    const run = (script: string) => {
      const s = session(script, 2, { pairing: 'waiter_tightrope' });
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < 30 * 40; i++) {
        s.step(1);
        const sn = snap(s);
        if (sn.phase !== 'wave' || !sn.cue?.active) continue;
        const c = (sn.hooks as { cadence: number }).cadence;
        lo = Math.min(lo, c);
        hi = Math.max(hi, c);
      }
      return { lo, hi, wave: firstWave(s) };
    };
    const good = run('follow-cue');
    const bad = run('z2');
    // Positive baseline: the cue really moves (gusts push it well off the act's 85 rpm).
    expect(good.hi - good.lo).toBeGreaterThan(8);
    expect(Number(good.wave.cuePct)).toBeGreaterThan(0.9);
    expect(Number(bad.wave.cuePct)).toBeLessThan(Number(good.wave.cuePct));
  });

  it('duck lane war: PUSH!! calls are judged, so a steady rider drops off cue during them and a cue-follower does not', () => {
    const good = session('follow-cue', 3, { pairing: 'duck_lanewar' });
    const bad = session('z2', 3, { pairing: 'duck_lanewar' });
    let sawCall = false;
    let badOffInCall = false;
    for (let i = 0; i < 30 * 45; i++) {
      good.step(1);
      bad.step(1);
      if (snap(good).cue?.call === 'PUSH!!') sawCall = true;
      if (snap(bad).cue?.call === 'PUSH!!' && snap(bad).cue?.state === 'off') badOffInCall = true;
    }
    expect(sawCall).toBe(true);
    expect(badOffInCall).toBe(true);
    expect(firstWave(good)).toMatchObject({ rank: 'S' });
    expect(firstWave(bad).rank).not.toBe('S');
  });
});
