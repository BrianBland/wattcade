// Phase 0 (docs/spinfu/PROMOTION.md §3): the on-cue meter, rank cap, boss effort and combo rules.
import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as spinfu } from '../index';
import type { SpinFuSnapshot } from '../sim/types';
import { cueHalves } from '../render/overlay';

function session(script: string, seed: number, opts: { pairing?: string; ergOnly?: boolean; difficulty?: number } = {}) {
  let dataHub: DataHub | undefined;
  if (opts.ergOnly) {
    dataHub = new DataHub();
    dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
  }
  return createGameSession({
    game: spinfu,
    profile: opts.difficulty ? testProfile({ settings: { ...testProfile().settings, difficulty: opts.difficulty } }) : testProfile(),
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
  it('the sticker always points at a gauge that is off, and every gauge that is off has a fix', () => {
    const seen = new Set<string>();
    for (const [script, seed, difficulty] of [['z2', 1, 1], ['mash', 2, 1], ['grind', 3, 0.6], ['spin', 4, 1.3], ['follow-cue', 5, 0.6]] as const) {
      const s = session(script, seed, { difficulty });
      for (let i = 0; i < 30 * 60 * 6; i += 5) {
        s.step(5);
        const c = snap(s).cue;
        if (!c?.active) continue;
        const { rpmOff, powerOff } = cueHalves(c);
        if (c.fix === 'push' || c.fix === 'ease_off') expect(powerOff, `${script} ${c.fix}`).toBe(true);
        else if (c.fix !== 'none') expect(rpmOff, `${script} ${c.fix}`).toBe(true);
        else expect(rpmOff || powerOff, `${script} on cue`).toBe(false);
        seen.add(c.fix);
      }
    }
    // Positive baseline: the rides above hit every kind of fix, so the checks weren't vacuous.
    expect([...seen].sort()).toEqual(['ease_off', 'grind', 'none', 'push', 'slow_down', 'spin_up']);
  });

  it('judges watts at the rider\'s difficulty: an easier trainer and an easier cue, and calibration keeps it that way', () => {
    // The mixer scales Spin-Fu's resistance by difficulty, so at 0.6 the cue rpm makes 0.6× the watts.
    const easy = session('follow-cue', 4, { pairing: 'toothbrushes_boots', difficulty: 0.6 });
    const full = session('follow-cue', 4, { pairing: 'toothbrushes_boots' });
    easy.step(30 * 9);
    full.step(30 * 9);
    const hook = (s: ReturnType<typeof session>) => Number(snap(s).hooks.powerFtp);
    expect(hook(easy)).toBeCloseTo(hook(full) * 0.6, 1);
    // Riding those 0.6× watts at the cue rpm is on cue (it used to say PUSH! with the needle in the green).
    expect(snap(easy).cue).toMatchObject({ active: true, state: 'on', fix: 'none' });
    expect(snap(full).cue).toMatchObject({ active: true, state: 'on', fix: 'none' });
    expect(firstWave(easy)).toMatchObject({ rank: 'S' });
    firstWave(full);
    // Calibration learns the trainer at difficulty 1, so the next act's resistance stays 0.6× (it used to undo it).
    for (let i = 0; i < 30 * 20; i++) { easy.step(1); full.step(1); }
    const level = (s: ReturnType<typeof session>) => {
      const c = s.mixer.command;
      return c && c.mode === 'resistance' ? c.levelPct : NaN;
    };
    expect(level(full)).toBeGreaterThan(5);
    expect(level(easy) / level(full)).toBeGreaterThan(0.5);
    expect(level(easy) / level(full)).toBeLessThan(0.7);
  });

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
