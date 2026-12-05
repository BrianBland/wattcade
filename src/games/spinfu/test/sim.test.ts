import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as spinfu } from '../index';
import type { SpinFuCheckpoint, SpinFuSnapshot } from '../sim/types';

function makeSession(script = 'cadence-follow', seed = 42, simOpts?: Record<string, unknown>) {
  return createGameSession({
    game: spinfu,
    profile: testProfile(),
    input: new InputHub(),
    fake: { script },
    seed,
    simOpts,
  });
}

describe('Spin-Fu deterministic simulation', () => {
  it('publishes zero-button HUD with target cadence and power zone', () => {
    const s = makeSession('z2', 1);
    const hud = s.sim.hud?.();
    expect(hud?.controls).toEqual([]);
    expect(hud?.touchControls).toEqual([]);
    expect(hud?.gears).toBe(false);
    expect(hud?.targetCadence?.min).toBeGreaterThan(40);
    expect(hud?.targetZone?.source).toBe('power');
  });

  it('mirrors crankRevs 1:1 into weapon angle', () => {
    const s = makeSession('z2', 1);
    s.step(90); // 3s
    const snap = s.sim.snapshot() as SpinFuSnapshot;
    const revs = s.bikeStore.get().crankRevs;
    const expected = ((revs * Math.PI * 2) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    const diff = Math.abs(snap.weapon.angle - expected);
    const wrappedDiff = Math.min(diff, Math.PI * 2 - diff);
    expect(wrappedDiff).toBeLessThan(0.05);
  });

  it('clears waves and scores KOs across multiple pairings without ever ending', () => {
    const s = makeSession('cadence-follow', 7);
    s.step(30 * 180); // 3 minutes
    const snap = s.sim.snapshot() as SpinFuSnapshot;
    expect(s.sim.isOver()).toBe(false);
    expect(snap.rider.totalKos).toBeGreaterThan(20);
    expect(snap.rider.wavesCleared).toBeGreaterThanOrEqual(2);
    expect(snap.rider.score).toBeGreaterThan(500);
  });

  it('is strictly deterministic for the same seed and script', () => {
    const a = makeSession('cadence-follow', 99);
    const b = makeSession('cadence-follow', 99);
    a.step(30 * 90);
    b.step(30 * 90);
    expect(a.sim.summary()).toEqual(b.sim.summary());
    const sa = a.sim.snapshot() as SpinFuSnapshot;
    const sb = b.sim.snapshot() as SpinFuSnapshot;
    expect(sa.pairingId).toBe(sb.pairingId);
    expect(sa.rider.score).toBe(sb.rider.score);
  });

  it('recovers from comedy dogpile via spin-off shockwave with no game over', () => {
    // Let idle let enemies cling, then switch to spinning via a pairing with fast foes
    const s = makeSession('idle', 5, { pairing: 'tacks_balloons' });
    s.step(30 * 14);
    const snap = s.sim.snapshot() as SpinFuSnapshot;
    expect(s.sim.isOver()).toBe(false);
    expect(snap.rider.totalBonks).toBeGreaterThan(0);
    expect(snap.rider.clingCount).toBeGreaterThan(0);
  });

  it('emits a between-wave live checkpoint that resumes cleanly', () => {
    const s = makeSession('cadence-follow', 11);
    let cp: SpinFuCheckpoint | null = null;
    for (let i = 0; i < 30 * 90; i++) {
      s.step(1);
      const c = s.sim.checkpoint?.() as SpinFuCheckpoint | null;
      if (c) {
        cp = c;
        break;
      }
    }
    expect(cp).not.toBeNull();
    const resumed = makeSession('cadence-follow', 11, { resume: cp! });
    const snap = resumed.sim.snapshot() as SpinFuSnapshot;
    expect(snap.rider.score).toBe(cp!.score);
    expect(snap.rider.wavesCleared).toBe(cp!.wavesCleared);
  });

  it('awards STRIKE!! or SPARE! only when a full bowling pin cluster is cleared', () => {
    const s = makeSession('target-follow', 3, { pairing: 'bowling_pins' });
    const words: string[] = [];
    let flatCrashCount = 0;
    const seen = new Set<number>();
    for (let i = 0; i < 30 * 28; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      for (const im of snap.impacts) {
        if (seen.has(im.id)) continue;
        seen.add(im.id);
        if (im.word) words.push(im.word);
        else flatCrashCount++;
      }
    }
    expect(flatCrashCount).toBeGreaterThan(5);
    const snap = s.sim.snapshot() as SpinFuSnapshot;
    const bowlingCallouts = words.filter((w) => w === 'STRIKE!!' || w === 'SPARE!');
    expect(bowlingCallouts.length).toBeGreaterThanOrEqual(1);
    expect(bowlingCallouts.length).toBeLessThan(snap.rider.totalKos / 2);
  });

  it('runs continuous conveyor sprint waves (sawmill logs) with cuts, slash impacts, and zero bonks', () => {
    const s = makeSession('target-follow', 17, { pairing: 'sawmill_logs' });
    const styles = new Set<string>();
    const seen = new Set<number>();
    for (let i = 0; i < 30 * 18; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      for (const im of snap.impacts) {
        if (seen.has(im.id)) continue;
        seen.add(im.id);
        styles.add(im.style);
      }
    }
    const snap = s.sim.snapshot() as SpinFuSnapshot;
    expect(snap.waveMode).toBe('conveyor');
    expect(snap.conveyor).not.toBeNull();
    expect(snap.conveyor!.cuts).toBeGreaterThanOrEqual(4);
    expect(snap.rider.totalBonks).toBe(0);
    expect(snap.rider.score).toBeGreaterThan(200);
    expect(styles.has('slash')).toBe(true);
    expect(styles.has('crash')).toBe(false);
  });

  it('uses clean pop_ring impacts (no comic crash) on balloon animals', () => {
    const s = makeSession('cadence-follow', 23, { pairing: 'tacks_balloons' });
    const styles = new Set<string>();
    const seen = new Set<number>();
    for (let i = 0; i < 30 * 18; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      for (const im of snap.impacts) {
        if (seen.has(im.id)) continue;
        seen.add(im.id);
        styles.add(im.style);
      }
    }
    expect(styles.has('pop_ring')).toBe(true);
    expect(styles.has('crash')).toBe(false);
  });

  it('spawns golden bonus targets, mid-wave rushes, and temporary floor mess cleared on wave transition', () => {
    const s = makeSession('cadence-follow', 31, { pairing: 'tacks_balloons' });
    let sawGolden = false;
    let sawMidRush = false;
    let maxMess = 0;
    for (let i = 0; i < 30 * 40; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      if (snap.enemies.some((e) => e.isGolden)) sawGolden = true;
      if (snap.midRush.active) sawMidRush = true;
      if (snap.mess.length > maxMess) maxMess = snap.mess.length;
    }
    expect(sawGolden).toBe(true);
    expect(sawMidRush).toBe(true);
    expect(maxMess).toBeGreaterThan(3);
  });

  it('pelts the cyclist with PAPER JAM! on low output during shredder_paper, while active pedaling shreds cleanly', () => {
    const stalled = makeSession('idle', 41, { pairing: 'shredder_paper' });
    let sawPaperJamWord = false;
    let peakJamPct = 0;
    for (let i = 0; i < 30 * 14; i++) {
      stalled.step(1);
      const snap = stalled.sim.snapshot() as SpinFuSnapshot;
      if (snap.conveyor.jamPct > peakJamPct) peakJamPct = snap.conveyor.jamPct;
      if (snap.impacts.some((im) => im.word === 'PAPER JAM!')) sawPaperJamWord = true;
    }
    const stalledSnap = stalled.sim.snapshot() as SpinFuSnapshot;
    expect(stalled.sim.isOver()).toBe(false);
    expect(peakJamPct).toBeGreaterThan(0.5);
    expect(sawPaperJamWord).toBe(true);
    expect(stalledSnap.rider.totalBonks).toBeGreaterThanOrEqual(1);

    const active = makeSession('target-follow', 41, { pairing: 'shredder_paper' });
    active.step(30 * 14);
    const activeSnap = active.sim.snapshot() as SpinFuSnapshot;
    expect(activeSnap.rider.totalBonks).toBe(0);
    expect(activeSnap.conveyor.cuts).toBeGreaterThanOrEqual(3);
  });

  it('drives the animatronic alligator jaw 1:1 with crank rotation and chomps leaping piranhas', () => {
    const s = makeSession('target-follow', 53, { pairing: 'gator_piranhas' });
    let minJaw = 1;
    let maxJaw = 0;
    let sawLeapY = 0;
    for (let i = 0; i < 30 * 18; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      if (snap.phase === 'wave') {
        minJaw = Math.min(minJaw, snap.conveyor.jawOpen);
        maxJaw = Math.max(maxJaw, snap.conveyor.jawOpen);
        for (const e of snap.enemies) {
          if (e.state === 'approach' && e.y > sawLeapY) sawLeapY = e.y;
        }
      }
    }
    const snap = s.sim.snapshot() as SpinFuSnapshot;
    expect(snap.waveMode).toBe('chomp');
    expect(maxJaw - minJaw).toBeGreaterThan(0.8);
    expect(sawLeapY).toBeGreaterThan(1.5);
    expect(snap.conveyor.cuts).toBeGreaterThanOrEqual(4);
    expect(snap.rider.score).toBeGreaterThan(250);
  });

  it('hauls absurd ocean catches in Harbor Winch Tug-of-War under power and slips back on idle', () => {
    const hauling = makeSession('target-follow', 67, { pairing: 'winch_catches' });
    let sawLabel = '';
    let maxTension = 0;
    for (let i = 0; i < 30 * 24; i++) {
      hauling.step(1);
      const snap = hauling.sim.snapshot() as SpinFuSnapshot;
      if (snap.conveyor.winchCatchLabel) sawLabel = snap.conveyor.winchCatchLabel;
      if (snap.conveyor.winchTension > maxTension) maxTension = snap.conveyor.winchTension;
    }
    const haulSnap = hauling.sim.snapshot() as SpinFuSnapshot;
    expect(haulSnap.waveMode).toBe('winch');
    expect(sawLabel.length).toBeGreaterThan(3);
    expect(maxTension).toBeGreaterThan(0.35);
    expect(haulSnap.conveyor.cuts).toBeGreaterThanOrEqual(2);

    const idle = makeSession('idle', 67, { pairing: 'winch_catches' });
    idle.step(30 * 14);
    const idleSnap = idle.sim.snapshot() as SpinFuSnapshot;
    expect(idleSnap.conveyor.cuts).toBe(0);
  });

  it('weaves both orbit and linear battle-bike modes cleanly across an endless multi-wave session', () => {
    const s = makeSession('target-follow', 101);
    const seenModes = new Set<string>();
    const seenPairings = new Set<string>();
    for (let i = 0; i < 30 * 240; i += 15) {
      s.step(15);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      seenModes.add(snap.waveMode);
      seenPairings.add(snap.pairingId);
    }
    expect(s.sim.isOver()).toBe(false);
    expect(seenPairings.size).toBeGreaterThanOrEqual(4);
    expect(seenModes.has('orbit')).toBe(true);
    expect(seenModes.size).toBeGreaterThanOrEqual(2);
  });

  it('hides weapons during curtain close and drops the rider into center stage as curtains open', () => {
    const s = makeSession('target-follow', 73, { pairing: 'gloves_butts' });
    const startSnap = s.sim.snapshot() as SpinFuSnapshot;
    expect(startSnap.phase).toBe('intro');
    expect(startSnap.weapon.visible).toBe(false);
    expect(startSnap.rider.dropY).toBeGreaterThan(10);

    // Step through intro: rider stretches mid-air, squashes deep on landing, and rebounds elastically past 1.0!
    let sawMidDrop = false;
    let sawAirStretch = false;
    let sawLandSquash = false;
    let sawReboundStretch = false;
    for (let i = 0; i < 30 * 2.2; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      if (snap.weapon.visible && snap.rider.dropY > 1 && snap.rider.dropY < 12) {
        sawMidDrop = true;
        if (snap.rider.landSquash > 1.08) sawAirStretch = true;
      }
      if (snap.rider.dropY === 0 && snap.rider.landSquash < 0.7) sawLandSquash = true;
      if (sawLandSquash && snap.rider.dropY === 0 && snap.rider.landSquash > 1.04) sawReboundStretch = true;
    }
    expect(sawMidDrop).toBe(true);
    expect(sawAirStretch).toBe(true);
    expect(sawLandSquash).toBe(true);
    expect(sawReboundStretch).toBe(true);

    // Advance into a round transition and verify weapon stays hidden while curtains close, then drops with rider!
    let sawClosedHidden = false;
    let sawTransDrop = false;
    for (let i = 0; i < 30 * 90; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      if (snap.phase === 'transition') {
        const u = snap.phaseT / Math.max(0.1, snap.phaseDuration);
        if (u < 0.54) {
          expect(snap.weapon.visible).toBe(false);
          sawClosedHidden = true;
        } else if (snap.weapon.visible && snap.rider.dropY > 0.5 && snap.rider.dropY < 13) {
          sawTransDrop = true;
        }
      }
      if (sawClosedHidden && sawTransDrop) break;
    }
    expect(sawClosedHidden).toBe(true);
    expect(sawTransDrop).toBe(true);
  });

  it('sheds loose paper_sheet pages on shredder_paper and splatters the visor across all under-paced linear rides', () => {
    const cases: Array<[string, SpinFuSnapshot['rider']['faceSplatterKind']]> = [
      ['shredder_paper', 'paper'],
      ['sawmill_logs', 'sawdust'],
      ['grater_cheese', 'cheese'],
      ['gator_piranhas', 'water'],
      ['winch_catches', 'kelp'],
    ];

    let sawLoosePaperSheet = false;
    for (const [pairing, expectedSplatter] of cases) {
      const s = makeSession('idle', 83, { pairing });
      let sawSplatter = false;
      for (let i = 0; i < 30 * 14; i++) {
        s.step(1);
        const snap = s.sim.snapshot() as SpinFuSnapshot;
        if (pairing === 'shredder_paper' && snap.debris.some((d) => d.kind === 'paper_sheet')) {
          sawLoosePaperSheet = true;
        }
        if (snap.rider.faceSplatterS > 0 && snap.rider.faceSplatterKind === expectedSplatter) {
          sawSplatter = true;
        }
      }
      expect(sawSplatter).toBe(true);
    }
    expect(sawLoosePaperSheet).toBe(true);
  });

  it('uses a single spanking hand on gloves_butts and enforces cadence on orbit waves', () => {
    const fast = makeSession('cadence-follow', 91, { pairing: 'gloves_butts' });
    const firstSnap = fast.sim.snapshot() as SpinFuSnapshot;
    expect(firstSnap.weapon.headCount).toBe(1);
    fast.step(30 * 24);
    const fastSnap = fast.sim.snapshot() as SpinFuSnapshot;

    const slow = makeSession('grind', 91, { pairing: 'tacks_balloons' });
    slow.step(30 * 24);
    const slowSnap = slow.sim.snapshot() as SpinFuSnapshot;

    const targetSwarm = makeSession('cadence-follow', 91, { pairing: 'tacks_balloons' });
    targetSwarm.step(30 * 24);
    const targetSwarmSnap = targetSwarm.sim.snapshot() as SpinFuSnapshot;

    expect(fastSnap.rider.totalKos).toBeGreaterThanOrEqual(8);
    expect(fastSnap.rider.totalBonks).toBeLessThanOrEqual(1);
    expect(slowSnap.rider.totalBonks).toBeGreaterThan(targetSwarmSnap.rider.totalBonks);
  });
});
