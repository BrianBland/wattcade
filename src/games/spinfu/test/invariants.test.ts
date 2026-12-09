// Property-based & fuzz invariant test suite for Spin-Fu (P2 Systems Correctness).
// Sweeps 50+ seeds, erratic cadence/power profiles, ERG-only fallback, and 20-minute endurance
// asserting zero NaN/Infinity, bounded arrays, strict liveness, safe resistance bounds, and zero floating weapons.
import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as spinfu } from '../index';
import { createDirectorState, pickNextWave } from '../sim/director';
import { ROSTER } from '../sim/roster';
import type { SpinFuSnapshot } from '../sim/types';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertSnapshotInvariants(snap: SpinFuSnapshot): void {
  // 1. Finite numeric state — zero NaN / Infinity anywhere in top-level & sub-objects
  const nums = [
    snap.t,
    snap.phaseT,
    snap.phaseDuration,
    snap.waveNumber,
    snap.episodeNumber,
    snap.weapon.angle,
    snap.weapon.recoil,
    snap.weapon.reach,
    snap.weapon.heat,
    snap.weapon.spinRpm,
    snap.conveyor.beltOffset,
    snap.conveyor.beltSpeed,
    snap.conveyor.jamPct,
    snap.conveyor.jawOpen,
    snap.conveyor.winchProgress,
    snap.conveyor.winchTension,
    snap.rider.crankRevs,
    snap.rider.dropY,
    snap.rider.landSquash,
    snap.rider.faceSplatterS,
    snap.rider.combo,
    snap.rider.score,
    snap.studio.turntableAngle,
    snap.studio.curtainClose,
    snap.studio.propPop,
    snap.studio.hype,
    snap.studio.ratingsPct,
    snap.studio.cameraShake,
    snap.studio.cameraZoomPunch,
    snap.studio.hitstopS,
    snap.studio.impactFrameS,
    snap.studio.resistanceLevelPct,
    snap.studio.targetFtp,
  ];
  for (const n of nums) {
    expect(Number.isFinite(n)).toBe(true);
  }

  // 2. Bounded array invariants (memory & frame-budget safety)
  expect(snap.enemies.length).toBeLessThanOrEqual(44);
  expect(snap.debris.length).toBeLessThanOrEqual(150);
  expect(snap.impacts.length).toBeLessThanOrEqual(16);
  expect(snap.mess.length).toBeLessThanOrEqual(44);
  expect(snap.audioCues.length).toBeLessThanOrEqual(32);

  // 3. Safe trainer resistance & physical bounds
  expect(snap.studio.resistanceLevelPct).toBeGreaterThanOrEqual(0);
  expect(snap.studio.resistanceLevelPct).toBeLessThanOrEqual(100);
  expect(snap.studio.curtainClose).toBeGreaterThanOrEqual(0);
  expect(snap.studio.curtainClose).toBeLessThanOrEqual(1);
  expect(snap.rider.landSquash).toBeGreaterThanOrEqual(0.4);
  expect(snap.rider.landSquash).toBeLessThanOrEqual(1.6);
  expect(snap.studio.impactFrameS).toBeGreaterThanOrEqual(0);

  // 4. Zero floating weapons when transition curtains are fully closed
  if (snap.phase === 'transition' && snap.studio.curtainClose >= 0.99) {
    expect(snap.weapon.visible).toBe(false);
  }

  // 5. All active entity positions & scales remain finite
  for (const e of snap.enemies) {
    expect(Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.z)).toBe(true);
    expect(Number.isFinite(e.scale) && e.scale > 0).toBe(true);
    expect(Number.isFinite(e.squash) && e.squash > 0).toBe(true);
  }
  for (const d of snap.debris) {
    expect(Number.isFinite(d.x) && Number.isFinite(d.y) && Number.isFinite(d.z)).toBe(true);
  }
}

describe('Spin-Fu property-based & fuzz invariants (P2)', () => {
  it('director pickNextWave honors FTUE warmup, avoids immediate repeats, and visits all 9 gameplay modes across 80 seeds', () => {
    const seenModes = new Set<string>();
    const seenPairings = new Set<string>();

    for (let seed = 1; seed <= 80; seed++) {
      const rng = mulberry32(seed * 9973);
      const dir = createDirectorState();
      let prevId = '';
      for (let wave = 0; wave < 16; wave++) {
        const pick = pickNextWave(dir, rng, 1.0);
        expect(pick.durationS).toBeGreaterThanOrEqual(15);
        expect(pick.durationS).toBeLessThanOrEqual(95);
        expect(pick.pairing.id).not.toBe(prevId);
        // Warmup waves (0 and 1) must be clean steady/gold_rush structures (no double_time/mega_target)
        if (wave < 2) {
          expect(['steady', 'gold_rush']).toContain(pick.pairing.structure);
        }
        prevId = pick.pairing.id;
        seenModes.add(pick.pairing.mode);
        seenPairings.add(pick.pairing.id);
      }
    }

    expect(seenModes).toEqual(new Set(['orbit', 'conveyor', 'chomp', 'winch', 'loading', 'factory', 'balance', 'launcher', 'climb', 'tug']));
    expect(seenPairings.size).toBe(ROSTER.length);
  });

  it('fuzzes all pairings across diverse cadence/power scripts with zero NaN, bounded arrays, and strict liveness', () => {
    const scripts = ['idle', 'z2', 'sprints', 'intervals', 'grind', 'spin', 'cadence-follow', 'target-follow'] as const;

    for (let i = 0; i < ROSTER.length; i++) {
      const pairing = ROSTER[i]!;
      const script = scripts[i % scripts.length]!;
      const s = createGameSession({
        game: spinfu,
        profile: testProfile(),
        input: new InputHub(),
        fake: { script },
        seed: 200 + i * 17,
        simOpts: { pairing: pairing.id },
      });

      // Step 22 seconds per pairing, checking invariants every 0.5s
      for (let step = 0; step < 44; step++) {
        s.step(15);
        const snap = s.sim.snapshot() as SpinFuSnapshot;
        expect(s.sim.isOver()).toBe(false);
        assertSnapshotInvariants(snap);
      }
      s.sim.dispose?.();
    }
  });

  it('survives a 20-minute endless workout endurance run (36,000 ticks) with bounded memory, live waves, and zero drift/NaN', () => {
    const s = createGameSession({
      game: spinfu,
      profile: testProfile(),
      input: new InputHub(),
      fake: { script: 'intervals' },
      seed: 777,
    });

    const seenPhases = new Set<string>();
    const seenModes = new Set<string>();
    // 20 minutes at 30 Hz = 36,000 ticks; sample invariants every 5 seconds (150 ticks)
    for (let block = 0; block < 240; block++) {
      s.step(150);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      expect(s.sim.isOver()).toBe(false);
      assertSnapshotInvariants(snap);
      seenPhases.add(snap.phase);
      seenModes.add(snap.waveMode);
    }

    const finalSnap = s.sim.snapshot() as SpinFuSnapshot;
    expect(finalSnap.rider.wavesCleared).toBeGreaterThanOrEqual(18);
    expect(finalSnap.episodeNumber).toBeGreaterThanOrEqual(3);
    expect(seenPhases.has('wave')).toBe(true);
    expect(seenModes.size).toBeGreaterThanOrEqual(3);
    s.sim.dispose?.();
  });

  it('handles ERG-only trainer fallback cleanly without resistance commands or NaN calibration', () => {
    const ergHub = new DataHub();
    ergHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
    const s = createGameSession({
      game: spinfu,
      profile: testProfile(),
      input: new InputHub(),
      dataHub: ergHub,
      fake: { script: 'target-follow' },
      seed: 313,
    });

    for (let block = 0; block < 40; block++) {
      s.step(30);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      expect(s.sim.isOver()).toBe(false);
      assertSnapshotInvariants(snap);
    }
    expect(s.commands.some((c) => c.mode === 'erg')).toBe(true);
    expect(s.commands.some((c) => c.mode === 'resistance')).toBe(false);
    s.sim.dispose?.();
  });
});
