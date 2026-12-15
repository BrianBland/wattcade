import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, makeRng, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as spinfu } from '../index';
import { createDirectorState, pickNextWave } from '../sim/director';
import { PAIRING_BY_ID, pairingsForClass, ROSTER, surgeOrbitRadius } from '../sim/roster';
import type { SpinFuCheckpoint, SpinFuSnapshot, WeightClass } from '../sim/types';

// These tests time the show itself, so they skip the backstage lobby (test/lobby.test.ts covers it).
function makeSession(script = 'cadence-follow', seed = 42, simOpts?: Record<string, unknown>) {
  return createGameSession({
    game: spinfu,
    profile: testProfile(),
    input: new InputHub(),
    fake: { script },
    seed,
    simOpts: { backstage: false, ...simOpts },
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

    // Advance into a round transition and verify strict synchronized order:
    // 1) curtains close over outgoing stage, 2) swap behind 100%-closed curtains with weapon hidden,
    // 3) curtains reopen & rider drops in, 4) action banner announces ONLY after curtains reopen!
    const outgoingId = (s.sim.snapshot() as SpinFuSnapshot).pairingId;
    let sawClosingOutgoing = false;
    let sawClosedHiddenSwapped = false;
    let sawTransDrop = false;
    let sawAnnouncedAfterOpen = false;
    for (let i = 0; i < 30 * 90; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      if (snap.phase === 'transition') {
        const u = snap.phaseT / Math.max(0.1, snap.phaseDuration);
        if (u > 0.05 && u < 0.28) {
          expect(snap.pairingId).toBe(outgoingId);
          expect(snap.banner.visible).toBe(false);
          sawClosingOutgoing = true;
        } else if (u >= 0.36 && u <= 0.46) {
          expect(snap.studio.curtainClose).toBe(1);
          expect(snap.weapon.visible).toBe(false);
          expect(snap.banner.visible).toBe(false);
          expect(snap.pairingId).not.toBe(outgoingId);
          sawClosedHiddenSwapped = true;
        } else if (u > 0.52 && u < 0.72 && snap.weapon.visible && snap.rider.dropY > 0.5 && snap.rider.dropY < 13) {
          expect(snap.banner.visible).toBe(false);
          sawTransDrop = true;
        } else if (u >= 0.78) {
          expect(snap.studio.curtainClose).toBe(0);
          expect(snap.banner.visible).toBe(true);
          sawAnnouncedAfterOpen = true;
        }
      }
      if (sawClosingOutgoing && sawClosedHiddenSwapped && sawTransDrop && sawAnnouncedAfterOpen) break;
    }
    expect(sawClosingOutgoing).toBe(true);
    expect(sawClosedHiddenSwapped).toBe(true);
    expect(sawTransDrop).toBe(true);
    expect(sawAnnouncedAfterOpen).toBe(true);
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

  it('enforces Act-1 rhythm ceiling (TOO FAST! snout bounce) on gator_piranhas, then telegraphs 4-beat count-in into uncapped Feeding Frenzy', () => {
    // Over-spinning in Act 1 triggers jawChatter and closed-snout TOO FAST! bounce!
    const tooFast = makeSession('spin', 107, { pairing: 'gator_piranhas' });
    let sawChatter = false;
    let sawTooFastWord = false;
    for (let i = 0; i < 30 * 14; i++) {
      tooFast.step(1);
      const snap = tooFast.sim.snapshot() as SpinFuSnapshot;
      if (snap.conveyor.jawChatter) sawChatter = true;
      if (snap.impacts.some((im) => im.word === 'TOO FAST!')) sawTooFastWord = true;
    }
    expect(sawChatter).toBe(true);
    expect(sawTooFastWord).toBe(true);

    // Following target cadence chomps Act 1 cleanly, hits 4-beat telegraph (lifting rpmMax immediately!), then enters Act 2 Frenzy!
    const rhythm = makeSession('target-follow', 107, { pairing: 'gator_piranhas' });
    const act1Hud = rhythm.sim.hud?.();
    expect(act1Hud?.targetCadence?.min).toBe(80);
    expect(act1Hud?.targetCadence?.max).toBe(98);

    let sawTelegraph = false;
    let telegraphLiftedMax = false;
    let sawFrenzy = false;
    const seenBeats = new Set<number>();
    const seenSeq = new Set<number>();
    for (let i = 0; i < 30 * 38; i++) {
      rhythm.step(1);
      const snap = rhythm.sim.snapshot() as SpinFuSnapshot;
      if (snap.phase !== 'wave') continue;
      for (const cue of snap.audioCues) {
        if (seenSeq.has(cue.seq)) continue;
        seenSeq.add(cue.seq);
        if (cue.kind === 'count_in' && cue.beat) seenBeats.add(cue.beat);
      }
      if (snap.midRush.telegraph) {
        sawTelegraph = true;
        const tHud = rhythm.sim.hud?.();
        if (tHud?.targetCadence?.max === undefined && (tHud?.targetCadence?.min ?? 0) >= 100) {
          telegraphLiftedMax = true;
        }
      }
      if (snap.midRush.active && snap.conveyor.frenzy && snap.midRush.label === 'FEEDING FRENZY!!') {
        sawFrenzy = true;
        break;
      }
    }
    expect(sawTelegraph).toBe(true);
    expect(telegraphLiftedMax).toBe(true);
    expect(seenBeats.size).toBe(4);
    expect(sawFrenzy).toBe(true);
  });

  it('delivers genuine meta-variance across wave structures (steady recovery, mega_target audit stack, double_time timber surge)', () => {
    // 1. Steady recovery wave (fans_airplanes) stays pure uninterrupted flow — never fires a mid-wave rush!
    const recovery = makeSession('target-follow', 113, { pairing: 'fans_airplanes' });
    let recoveryInterrupted = false;
    for (let i = 0; i < 30 * 50; i++) {
      recovery.step(1);
      const snap = recovery.sim.snapshot() as SpinFuSnapshot;
      if (snap.phase === 'grade') break;
      if (snap.midRush.active || snap.midRush.telegraph) recoveryInterrupted = true;
    }
    expect(recoveryInterrupted).toBe(false);

    // 2. Mega-Target wave (shredder_paper) spawns a towering golden BOSS AUDIT!! mega-stack mid-wave!
    const audit = makeSession('target-follow', 113, { pairing: 'shredder_paper' });
    let sawMegaStack = false;
    for (let i = 0; i < 30 * 28; i++) {
      audit.step(1);
      const snap = audit.sim.snapshot() as SpinFuSnapshot;
      if (snap.enemies.some((e) => e.isGolden && e.scale >= 1.35)) {
        sawMegaStack = true;
        break;
      }
    }
    expect(sawMegaStack).toBe(true);

    // 3. Double-Time wave (sawmill_logs) shifts its cadence floor up and lifts its ceiling for TIMBER SURGE!!
    const timber = makeSession('target-follow', 113, { pairing: 'sawmill_logs' });
    let sawSurgeShift = false;
    for (let i = 0; i < 30 * 34; i++) {
      timber.step(1);
      const snap = timber.sim.snapshot() as SpinFuSnapshot;
      if (snap.phase === 'wave' && snap.midRush.active && snap.midRush.label === 'TIMBER SURGE!!') {
        const hud = timber.sim.hud?.();
        if ((hud?.targetCadence?.min ?? 0) >= 100 && hud?.targetCadence?.max === undefined) {
          sawSurgeShift = true;
          break;
        }
      }
    }
    expect(sawSurgeShift).toBe(true);
  });

  it('triggers brief anime impact frames on heavy climaxes and honors shakeScale=0 motion comfort', () => {
    // Harbor winch catch landing triggers a 1-2 frame impact flash that decays right back to 0!
    const s = makeSession('sprints', 131, { pairing: 'winch_catches' });
    let sawImpactFrame = false;
    let decayedBackToZero = false;
    for (let i = 0; i < 30 * 18; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      if (snap.studio.impactFrameS > 0.01) {
        sawImpactFrame = true;
      } else if (sawImpactFrame && snap.studio.impactFrameS === 0) {
        decayedBackToZero = true;
        break;
      }
    }
    expect(sawImpactFrame).toBe(true);
    expect(decayedBackToZero).toBe(true);

    // Setting shakeScale=0 suppresses all cameraShake for reduced-motion comfort!
    const calm = makeSession('sprints', 131, { pairing: 'winch_catches' });
    calm.tuning.set('spinfu.shakeScale', 0);
    let maxShake = 0;
    for (let i = 0; i < 30 * 12; i++) {
      calm.step(1);
      const snap = calm.sim.snapshot() as SpinFuSnapshot;
      maxShake = Math.max(maxShake, snap.studio.cameraShake);
    }
    expect(maxShake).toBe(0);
  });

  it('paces warmup waves to steady/gold_rush structures before introducing double_time or mega_target twists', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = makeSession('cadence-follow', seed);
      const wave1 = s.sim.snapshot() as SpinFuSnapshot;
      const p1 = PAIRING_BY_ID[wave1.pairingId];
      expect(p1?.mode).toBe('orbit');
      expect(['steady', 'gold_rush']).toContain(p1?.structure);
      // Advance into wave 2 (still warmup) and ensure it never picks pans_clocks (double_time)
      s.step(30 * 55);
      const wave2 = s.sim.snapshot() as SpinFuSnapshot;
      if (wave2.waveNumber === 2) {
        expect(wave2.pairingId).not.toBe('pans_clocks');
      }
    }
  });

  it('rolls a diverse 16-item Harbor Winch loot table with true rare legendaries and persists caughtSpecies + SECRET CATCH!! + NEW RECORD!!', () => {
    // 1. Verify rare MYSTERY UFO awards SECRET CATCH!!, persists discoveredSecrets & caughtSpecies, and beats record!
    const profile = testProfile();
    profile.gameData.spinfu = {
      v: 1,
      bestScore: 500,
      bestWaves: 2,
      bestCombo: 5,
      totalKos: 10,
      bossesDefeated: 0,
      pairingBests: { winch_catches: 2 },
    };
    let saved: { discoveredSecrets?: string[]; pairingsCleared?: string[]; caughtSpecies?: string[] } | undefined;
    const s = createGameSession({
      game: spinfu,
      profile,
      input: new InputHub(),
      fake: { script: 'sprints' },
      seed: 149,
      simOpts: { pairing: 'winch_catches', winchCatch: 'mystery_ufo', backstage: false },
      onSave: (d) => {
        saved = d as { discoveredSecrets?: string[]; pairingsCleared?: string[]; caughtSpecies?: string[] };
      },
    });
    let sawUfoLabel = false;
    let sawRareTier = false;
    let sawSecretCatchWord = false;
    let sawNewRecordWord = false;
    for (let i = 0; i < 30 * 44; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      if (snap.conveyor.winchCatchLabel === 'MYSTERY UFO') {
        sawUfoLabel = true;
        if (snap.conveyor.winchCatchTier === 'rare') sawRareTier = true;
      }
      if (snap.impacts.some((im) => im.word === 'SECRET CATCH!!')) sawSecretCatchWord = true;
      if (snap.impacts.some((im) => im.word === 'NEW RECORD!!')) sawNewRecordWord = true;
      if (snap.phase === 'grade') break;
    }
    s.sim.dispose?.();
    expect(sawNewRecordWord).toBe(true);
    expect(sawUfoLabel).toBe(true);
    expect(sawRareTier).toBe(true);
    expect(sawSecretCatchWord).toBe(true);
    expect(saved?.discoveredSecrets).toContain('harbor_ufo');
    expect(saved?.caughtSpecies).toContain('mystery_ufo');
    expect(saved?.pairingsCleared).toContain('winch_catches');
    expect(spinfu.progressLine?.(saved)).toContain('★1');

    // 2. Verify weighted distribution across 15 seeds: diverse species & UFO is genuinely rare (NOT every 5th catch)!
    const seenIds = new Set<string>();
    let totalCatches = 0;
    let ufoCount = 0;
    for (let seed = 1; seed <= 15; seed++) {
      const r = makeSession('sprints', seed * 17, { pairing: 'winch_catches' });
      let prevCuts = 0;
      for (let i = 0; i < 30 * 36; i++) {
        r.step(1);
        const snap = r.sim.snapshot() as SpinFuSnapshot;
        if (snap.conveyor.winchCatchId) seenIds.add(snap.conveyor.winchCatchId);
        if (snap.conveyor.cuts > prevCuts) {
          prevCuts = snap.conveyor.cuts;
          totalCatches++;
          if (snap.conveyor.winchCatchId === 'mystery_ufo') ufoCount++;
        }
        if (snap.phase === 'grade') break;
      }
    }
    expect(totalCatches).toBeGreaterThanOrEqual(40);
    expect(seenIds.size).toBeGreaterThanOrEqual(10);
    expect(ufoCount / Math.max(1, totalCatches)).toBeLessThan(0.18);
  });

  it('honors profile.settings.reducedMotion by suppressing cameraShake, cameraZoomPunch, and impactFrameS', () => {
    const runWith = (reducedMotion: boolean) => {
      const profile = testProfile();
      profile.settings = { ...profile.settings, reducedMotion };
      const s = createGameSession({
        game: spinfu,
        profile,
        input: new InputHub(),
        fake: { script: 'sprints' },
        seed: 42,
        simOpts: { backstage: false },
      });
      let maxShake = 0;
      let maxPunch = 0;
      let maxImpact = 0;
      for (let i = 0; i < 30 * 25; i++) {
        s.step(1);
        const snap = s.sim.snapshot() as SpinFuSnapshot;
        maxShake = Math.max(maxShake, snap.studio.cameraShake);
        maxPunch = Math.max(maxPunch, snap.studio.cameraZoomPunch);
        maxImpact = Math.max(maxImpact, snap.studio.impactFrameS);
      }
      s.sim.dispose?.();
      return { maxShake, maxPunch, maxImpact };
    };
    const normal = runWith(false);
    expect(normal.maxShake).toBeGreaterThan(0);
    const reduced = runWith(true);
    expect(reduced.maxShake).toBe(0);
    expect(reduced.maxPunch).toBe(0);
    expect(reduced.maxImpact).toBe(0);
  });

  it('slices juicy fruits cleanly with zero bonks in target cadence and bursts slices + juice_drop + juice floor mess', () => {
    const s = makeSession('cadence-follow', 173, { pairing: 'knives_veggies' });
    let sawSlice = false;
    let sawJuiceDrop = false;
    let sawJuiceMess = false;
    for (let i = 0; i < 30 * 24; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      if (snap.debris.some((d) => d.kind === 'slice')) sawSlice = true;
      if (snap.debris.some((d) => d.kind === 'juice_drop')) sawJuiceDrop = true;
      if (snap.mess.some((m) => m.kind === 'juice')) sawJuiceMess = true;
    }
    const snap = s.sim.snapshot() as SpinFuSnapshot;
    expect(snap.rider.totalKos).toBeGreaterThanOrEqual(10);
    expect(snap.rider.totalBonks).toBe(0);
    expect(sawSlice).toBe(true);
    expect(sawJuiceDrop).toBe(true);
    expect(sawJuiceMess).toBe(true);
  });

  it('leaves drifting dust trails behind dust bunnies, muddy prints behind boots, and icy frost shards off the frozen salmon', () => {
    const s = makeSession('idle', 181, { pairing: 'dusters_bunnies' });
    let sawDustPuff = false;
    let sawDustMess = false;
    for (let i = 0; i < 30 * 10; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      if (snap.debris.some((d) => d.kind === 'dust_puff')) sawDustPuff = true;
      if (snap.mess.some((m) => m.kind === 'dust')) sawDustMess = true;
      if (sawDustPuff && sawDustMess) break;
    }
    expect(sawDustPuff).toBe(true);
    expect(sawDustMess).toBe(true);

    const boots = makeSession('idle', 182, { pairing: 'toothbrushes_boots' });
    let sawMudMess = false;
    for (let i = 0; i < 30 * 10; i++) {
      boots.step(1);
      if ((boots.sim.snapshot() as SpinFuSnapshot).mess.some((m) => m.kind === 'mud')) {
        sawMudMess = true;
        break;
      }
    }
    expect(sawMudMess).toBe(true);

    const salmon = makeSession('cadence-follow', 183, { pairing: 'salmon_piggy' });
    let sawFrostShard = false;
    for (let i = 0; i < 30 * 8; i++) {
      salmon.step(1);
      if ((salmon.sim.snapshot() as SpinFuSnapshot).debris.some((d) => d.kind === 'shard')) {
        sawFrostShard = true;
        break;
      }
    }
    expect(sawFrostShard).toBe(true);
  });

  it('runs chill recovery breaks (loading_buffer, laundry_spin, vinyl_dj) in ordinary feather rotation without bonks', () => {
    // 1. Direct loading_buffer test: pedal fills 0 -> 100% with data_bit stream and GAME LOADED!!
    const active = makeSession('cadence-follow', 193, { pairing: 'loading_buffer' });
    let sawDataBits = false;
    let sawGameLoaded = false;
    for (let i = 0; i < 30 * 38; i++) {
      active.step(1);
      const snap = active.sim.snapshot() as SpinFuSnapshot;
      if (snap.debris.some((d) => d.kind === 'data_bit')) sawDataBits = true;
      if (snap.impacts.some((im) => im.word === 'GAME LOADED!!')) sawGameLoaded = true;
      if (snap.phase === 'grade') break;
    }
    expect(sawDataBits).toBe(true);
    expect(sawGameLoaded).toBe(true);

    // 2. Idle triggers loadingStalled after spin-up grace
    const stalled = makeSession('idle', 193, { pairing: 'loading_buffer' });
    stalled.step(30 * 8);
    expect((stalled.sim.snapshot() as SpinFuSnapshot).conveyor.loadingStalled).toBe(true);

    // 3. Laundry Spin Cycle & Vinyl DJ Groove chill breaks stream bubbles/stars and hit 100% cleanly!
    for (const [id, debrisKind, doneWord] of [
      ['laundry_spin', 'bubble', 'SPARKLING CLEAN!!'],
      ['vinyl_dj', 'star', 'PLATINUM MIX!!'],
    ] as const) {
      const s = makeSession('cadence-follow', 211, { pairing: id });
      let sawDebris = false;
      let sawDone = false;
      for (let i = 0; i < 30 * 38; i++) {
        s.step(1);
        const snap = s.sim.snapshot() as SpinFuSnapshot;
        if (snap.debris.some((d) => d.kind === debrisKind)) sawDebris = true;
        if (snap.impacts.some((im) => im.word === doneWord)) sawDone = true;
        if (snap.phase === 'grade') break;
      }
      expect(sawDebris).toBe(true);
      expect(sawDone).toBe(true);
    }

    // 4. Checkpoint resume remains valid with zero forced 15m override
    const resumed = makeSession('cadence-follow', 197, {
      resume: {
        waveNumber: 12,
        episodeNumber: 3,
        score: 4000,
        totalKos: 120,
        totalBonks: 2,
        wavesCleared: 11,
        bestCombo: 25,
        sRanks: 6,
        bossesDefeated: 2,
        hype: 80,
        ratingsPct: 92,
        calK: 0.0022,
        recentIds: ['noodles_ducks'],
        actIndex: 1,
        actStep: 2,
        inWarmup: false,
        warmupStep: 0,
      } satisfies SpinFuCheckpoint,
    });
    expect((resumed.sim.snapshot() as SpinFuSnapshot).waveNumber).toBe(13);
  });

  it('runs Inverted Factory Siege: high cadence floods Rival Cyclist in factory_ducks and high torque stamps armored Mega Venders in factory_vending', () => {
    // 1. Swarm flood (factory_ducks): fast cadence overwhelms Rival Cyclist's defense and scores BREACHED!!
    const swarm = makeSession('sprints', 223, { pairing: 'factory_ducks' });
    let sawBreach = false;
    for (let i = 0; i < 30 * 32; i++) {
      swarm.step(1);
      const snap = swarm.sim.snapshot() as SpinFuSnapshot;
      if (snap.impacts.some((im) => im.word === 'BREACHED!!')) sawBreach = true;
      if (snap.phase === 'grade') break;
    }
    expect(sawBreach).toBe(true);
    expect((swarm.sim.snapshot() as SpinFuSnapshot).conveyor.cuts).toBeGreaterThanOrEqual(4);

    // 2. Heavy armored siege (factory_vending): high wattage stamps Mega Venders that shrug off defense (ARMOR!!) & CRUSHED!!
    const heavy = makeSession('target-follow', 227, { pairing: 'factory_vending' });
    let sawArmor = false;
    let sawCrushed = false;
    for (let i = 0; i < 30 * 32; i++) {
      heavy.step(1);
      const snap = heavy.sim.snapshot() as SpinFuSnapshot;
      if (snap.impacts.some((im) => im.word === 'ARMOR!!')) sawArmor = true;
      if (snap.impacts.some((im) => im.word === 'CRUSHED!!')) sawCrushed = true;
      if (snap.phase === 'grade') break;
    }
    expect(sawArmor).toBe(true);
    expect(sawCrushed).toBe(true);
    expect((heavy.sim.snapshot() as SpinFuSnapshot).conveyor.cuts).toBeGreaterThanOrEqual(3);
  });

  it('makes the factory rival fight back: it blocks units and only a broken guard stuns it', () => {
    const s = makeSession('cadence-follow', 223, { pairing: 'factory_ducks' });
    let blocked = 0;
    let breached = 0;
    let broke = false;
    let stunnedWithGuardLeft = false;
    const seen = new Set<number>();
    for (let i = 0; i < 30 * 34; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      for (const im of snap.impacts) {
        if (seen.has(im.id)) continue;
        seen.add(im.id);
        if (im.word === 'BLOCKED!') blocked++;
        if (im.word === 'BREACHED!!') breached++;
        if (im.word === 'GUARD BROKEN!!') broke = true;
      }
      if ((snap.conveyor.rivalBonkedS ?? 0) > 0 && (snap.conveyor.rivalGuard ?? 1) > 0.5) stunnedWithGuardLeft = true;
      if (snap.phase === 'grade') break;
    }
    expect(blocked).toBeGreaterThan(0);
    expect(breached).toBeGreaterThan(blocked);
    expect(broke).toBe(true);
    expect(stunnedWithGuardLeft).toBe(false);
  });

  it('runs the duck tug-of-war: cruising pushes the line and overpowers the rival tower; coasting gets jammed', () => {
    const run = (script: string) => {
      const s = makeSession(script, 7, { pairing: 'duck_lanewar' });
      const words = new Set<string>();
      let sawRivalDuck = false;
      let minGuard = 1;
      const megaIds = new Set<number>();
      for (let i = 0; i < 30 * 60; i++) {
        s.step(1);
        const snap = s.sim.snapshot() as SpinFuSnapshot;
        if (snap.pairingId !== 'duck_lanewar') break;
        for (const im of snap.impacts) if (im.word) words.add(im.word);
        if (snap.enemies.some((e) => e.side === 'rival')) sawRivalDuck = true;
        for (const e of snap.enemies) if (e.side !== 'rival' && e.isGolden) megaIds.add(e.id);
        minGuard = Math.min(minGuard, snap.conveyor.rivalGuard ?? 1);
        if (snap.phase === 'grade') break;
      }
      return { words, sawRivalDuck, minGuard, megas: megaIds.size };
    };
    // Answering the PUSH!! calls (megas only stamp during one) overpowers the tower.
    const cruise = run('follow-cue');
    expect(cruise.sawRivalDuck).toBe(true);
    expect(cruise.words.has('CLASH!')).toBe(true);
    expect(cruise.words.has('PUSH!!')).toBe(true);
    expect(cruise.megas).toBeGreaterThan(0);
    expect(cruise.words.has('OVERPOWERED!!')).toBe(true);
    // A steady rider who ignores the calls stamps no megas and can't topple it in time.
    const steady = run('z2');
    expect(steady.words.has('PUSH!!')).toBe(true);
    expect(steady.megas).toBe(0);
    expect(steady.words.has('OVERPOWERED!!')).toBe(false);
    const coast = run('idle');
    expect(coast.sawRivalDuck).toBe(true);
    expect(coast.words.has('JAMMED!')).toBe(true);
    expect(coast.minGuard).toBe(1);
  });

  it('runs the rope tug-of-war: pulling at target drags bigger and bigger foes into the mud; coasting eats mud', () => {
    const run = (script: string) => {
      const s = makeSession(script, 7, { pairing: 'rope_tug' });
      const words = new Set<string>();
      let maxFoe = 0;
      for (let i = 0; i < 30 * 60; i++) {
        s.step(1);
        const snap = s.sim.snapshot() as SpinFuSnapshot;
        if (snap.pairingId !== 'rope_tug') break;
        for (const im of snap.impacts) if (im.word) words.add(im.word);
        maxFoe = Math.max(maxFoe, snap.conveyor.tugFoe ?? 0);
        if (snap.phase === 'grade') break;
      }
      const snap = s.sim.snapshot() as SpinFuSnapshot;
      return { words, maxFoe, won: snap.conveyor.cuts, lost: snap.conveyor.tugLosses ?? 0 };
    };
    // Grinding on cue and answering every HEAVE! call drags foe after foe into the mud.
    const strong = run('follow-cue');
    expect(strong.won).toBeGreaterThanOrEqual(3);
    expect(strong.words.has('DUCK PILE-UP!!')).toBe(true);
    expect(strong.maxFoe).toBeGreaterThanOrEqual(3);
    expect(strong.lost).toBe(0);
    // The right power spun out over the grind band slips the rope.
    const spunOut = run('target-follow');
    expect(spunOut.words.has('SLIPPING! GRIND!')).toBe(true);
    expect(spunOut.won).toBeLessThan(strong.won);
    const coast = run('idle');
    expect(coast.won).toBe(0);
    expect(coast.lost).toBeGreaterThan(2);
    expect(coast.words.has('FACEFUL OF MUD!!')).toBe(true);
  });

  it('keeps the tightrope going as an encore until the plates fall, getting harder', () => {
    const run = (script: string) => {
      const s = makeSession(script, 7, { pairing: 'waiter_tightrope' });
      const words = new Set<string>();
      let encoreAt = -1;
      let endT = 0;
      let firstSweet = 0;
      let lastSweet = 0;
      for (let i = 0; i < 30 * 200; i++) {
        s.step(1);
        const snap = s.sim.snapshot() as SpinFuSnapshot;
        if (snap.pairingId !== 'waiter_tightrope') break;
        for (const im of snap.impacts) if (im.word) words.add(im.word);
        if (snap.phase === 'grade') break;
        if (snap.phase !== 'wave') continue;
        if (snap.conveyor.balanceEncore && encoreAt < 0) encoreAt = snap.t;
        if (!firstSweet) firstSweet = snap.conveyor.balanceSweet ?? 0;
        lastSweet = snap.conveyor.balanceSweet ?? 0;
        endT = snap.t;
      }
      return { words, encoreAt, endT, firstSweet, lastSweet };
    };
    const steady = run('z2');
    expect(steady.encoreAt).toBeGreaterThan(30);
    expect(steady.words.has('ENCORE!! KEEP THEM UP!')).toBe(true);
    expect(steady.words.has('PLATTER DOWN!!')).toBe(true);
    expect(steady.endT).toBeGreaterThan(steady.encoreAt + 10);
    expect(steady.lastSweet).toBeLessThan(steady.firstSweet - 0.1);
    // Positive baseline: a wobbling rider who never keeps 2 plates up gets no encore and ends on time.
    const spin = run('spin');
    expect(spin.encoreAt).toBe(-1);
    expect(spin.words.has('PLATTER DOWN!!')).toBe(false);
  });

  it('runs bike-powered PR D modes: Waiter Tightrope Balance, Bike Carnival Slingshot, and Bike Piano Hoist', () => {
    // 1. Waiter Tightrope Balance: cadence-follow stacks courses & scores COURSE UP!!; idle tilts & wobbles TOO SLOW!!
    const bal = makeSession('cadence-follow', 239, { pairing: 'waiter_tightrope' });
    let sawCourseUp = false;
    let maxStack = 1;
    for (let i = 0; i < 30 * 24; i++) {
      bal.step(1);
      const snap = bal.sim.snapshot() as SpinFuSnapshot;
      maxStack = Math.max(maxStack, snap.conveyor.balanceStack ?? 1);
      if (snap.impacts.some((im) => im.word === 'COURSE UP!!' || im.word === 'PERFECT BALANCE!!')) {
        sawCourseUp = true;
      }
    }
    expect(sawCourseUp).toBe(true);
    expect(maxStack).toBeGreaterThanOrEqual(4);

    const balIdle = makeSession('idle', 239, { pairing: 'waiter_tightrope' });
    let sawTooSlow = false;
    for (let i = 0; i < 30 * 12; i++) {
      balIdle.step(1);
      if ((balIdle.sim.snapshot() as SpinFuSnapshot).impacts.some((im) => im.word === 'TOO SLOW!!')) {
        sawTooSlow = true;
        break;
      }
    }
    expect(sawTooSlow).toBe(true);

    // 2. Bike Carnival Slingshot: sprints wind up & auto-fire into pins (STRIKE!! / MEGA SHOT!!)
    const sling = makeSession('sprints', 241, { pairing: 'bike_slingshot' });
    let sawFlight = false;
    let sawStrike = false;
    for (let i = 0; i < 30 * 24; i++) {
      sling.step(1);
      const snap = sling.sim.snapshot() as SpinFuSnapshot;
      if ((snap.conveyor.launchFlight ?? 0) > 0) sawFlight = true;
      if (snap.impacts.some((im) => im.word === 'STRIKE!!' || im.word === 'MEGA SHOT!!')) sawStrike = true;
      if (snap.phase === 'grade') break;
    }
    expect(sawFlight).toBe(true);
    expect(sawStrike).toBe(true);
    expect((sling.sim.snapshot() as SpinFuSnapshot).conveyor.cuts).toBeGreaterThanOrEqual(3);

    // 3. Bike Piano Hoist: target-follow hoists Grand Piano up multiple floors; idle slips downward!
    const hoist = makeSession('target-follow', 251, { pairing: 'piano_hoist' });
    let sawFloorUp = false;
    for (let i = 0; i < 30 * 28; i++) {
      hoist.step(1);
      const snap = hoist.sim.snapshot() as SpinFuSnapshot;
      if (snap.impacts.some((im) => im.word?.startsWith('FLOOR ') || im.word === 'PENTHOUSE!!')) sawFloorUp = true;
      if (snap.phase === 'grade') break;
    }
    expect(sawFloorUp).toBe(true);
    expect((hoist.sim.snapshot() as SpinFuSnapshot).conveyor.cuts).toBeGreaterThanOrEqual(3);

    const hoistSlip = makeSession('idle', 251, { pairing: 'piano_hoist' });
    hoistSlip.step(30 * 10);
    // Idle starts near bottom; verify it never climbs and stays low
    expect((hoistSlip.sim.snapshot() as SpinFuSnapshot).conveyor.cuts).toBe(0);
  });

  it('uses least-played-first shuffle bags so every class cycles fairly across a 45m ride and checkpoints playCounts', () => {
    const dir = createDirectorState();
    const rng = makeRng(313);
    const counts = new Map<string, number>();
    const bossWaves: number[] = [];
    let totalS = 0;
    let wave = 0;

    while (totalS < 45 * 60) {
      wave++;
      const pick = pickNextWave(dir, rng);
      const p = pick.pairing;
      counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
      if (p.weightClass === 'boss') bossWaves.push(wave);
      totalS += pick.durationS + 8.5;
    }

    // Every single stage in the roster should be visited in a 45-minute ride,
    // and within each weight class play counts must stay tightly balanced (max - min <= 1)!
    expect(counts.size).toBe(ROSTER.length);
    for (const wc of ['feather', 'cruise', 'swarm', 'sprint', 'heavy', 'boss'] as WeightClass[]) {
      const classCounts = pairingsForClass(wc).map((p) => counts.get(p.id) ?? 0);
      const min = Math.min(...classCounts);
      const max = Math.max(...classCounts);
      expect(max - min).toBeLessThanOrEqual(1);
    }
    // 2-Act boss cadence spaces bosses cleanly (~12 waves apart, never back-to-back)
    expect(bossWaves.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < bossWaves.length; i++) {
      expect(bossWaves[i]! - bossWaves[i - 1]!).toBeGreaterThanOrEqual(10);
    }

    // Verify playCounts persists across checkpoint() -> resume!
    const s = makeSession('cadence-follow', 317);
    let cp: SpinFuCheckpoint | null = null;
    for (let i = 0; i < 30 * 90; i++) {
      s.step(1);
      const got = s.sim.checkpoint?.() as SpinFuCheckpoint | null;
      if (got) {
        cp = got;
        break;
      }
    }
    expect(cp).not.toBeNull();
    expect(cp?.playCounts && Object.keys(cp.playCounts).length).toBeGreaterThanOrEqual(1);
  });

  it('emits bespoke HitStyle audio cues across factory, balance, launcher, and chill break modes', () => {
    const seen = new Set<string>();
    const collect = (script: string, pairing: string, seconds: number) => {
      const s = makeSession(script, 331, { pairing });
      for (let i = 0; i < 30 * seconds; i++) {
        s.step(1);
        for (const c of (s.sim.snapshot() as SpinFuSnapshot).audioCues) {
          if (c.hitStyle) seen.add(c.hitStyle);
        }
      }
    };

    collect('sprints', 'factory_ducks', 12);
    collect('idle', 'waiter_tightrope', 12);
    collect('sprints', 'bike_slingshot', 15);
    collect('cadence-follow', 'laundry_spin', 12);
    collect('cadence-follow', 'vinyl_dj', 12);

    expect(seen.has('stamp')).toBe(true);
    expect(seen.has('plate_smash')).toBe(true);
    expect(seen.has('twang')).toBe(true);
    expect(seen.has('bubble_pop')).toBe(true);
    expect(seen.has('vinyl_groove')).toBe(true);
  });

  it('runs PR 2 deepened stage mechanics: Laundry 3-phase, Vinyl Groove-Lock, Tightrope Wind Gusts, Slingshot target rotation, and Boss Counter Bombs', () => {
    // 1. Laundry 3-phase cycle: wash -> rinse -> spin_dry
    const wash = makeSession('cadence-follow', 401, { pairing: 'laundry_spin' });
    const phases = new Set<string>();
    for (let i = 0; i < 30 * 34; i++) {
      wash.step(1);
      const snap = wash.sim.snapshot() as SpinFuSnapshot;
      if (snap.conveyor.laundryPhase) phases.add(snap.conveyor.laundryPhase);
      if (snap.phase === 'grade') break;
    }
    expect(phases.has('wash')).toBe(true);
    expect(phases.has('rinse')).toBe(true);
    expect(phases.has('spin_dry')).toBe(true);

    // 2. Vinyl DJ 33⅓ RPM Groove-Lock sweet spot
    const vinyl = makeSession('cadence-follow', 409, { pairing: 'vinyl_dj' });
    let sawGrooveLock = false;
    for (let i = 0; i < 30 * 24; i++) {
      vinyl.step(1);
      if ((vinyl.sim.snapshot() as SpinFuSnapshot).conveyor.grooveLocked) sawGrooveLock = true;
    }
    expect(sawGrooveLock).toBe(true);

    // 3. Waiter Tightrope mid-wave Circus Wind Gusts
    const bal = makeSession('cadence-follow', 419, { pairing: 'waiter_tightrope' });
    let sawWind = false;
    for (let i = 0; i < 30 * 22; i++) {
      bal.step(1);
      if (((bal.sim.snapshot() as SpinFuSnapshot).conveyor.windDir ?? 0) !== 0) sawWind = true;
    }
    expect(sawWind).toBe(true);

    // 4. Bike Slingshot cycles target setups (pins -> vending -> duckzilla) across shots
    const sling = makeSession('sprints', 421, { pairing: 'bike_slingshot' });
    const targetKinds = new Set<string>();
    for (let i = 0; i < 30 * 28; i++) {
      sling.step(1);
      const snap = sling.sim.snapshot() as SpinFuSnapshot;
      for (const e of snap.enemies) targetKinds.add(e.kind);
      if (snap.phase === 'grade') break;
    }
    expect(targetKinds.has('pins')).toBe(true);
    expect(targetKinds.has('vending')).toBe(true);
    expect(targetKinds.has('duckzilla')).toBe(true);

    // 5. Boss telegraphed bomb lobs & spin-counter bonus damage
    const boss = makeSession('target-follow', 431, { pairing: 'boss_duckzilla' });
    let sawSwatPrompt = false;
    for (let i = 0; i < 30 * 18; i++) {
      boss.step(1);
      const snap = boss.sim.snapshot() as SpinFuSnapshot;
      if (snap.impacts.some((im) => im.word === 'SWAT IT BACK!!')) sawSwatPrompt = true;
      if (snap.phase === 'grade') break;
    }
    expect(sawSwatPrompt).toBe(true);
  });

  it('runs all 8 PR 3 expansion stages (36 total) cleanly with boss shield cracks, balloon blitz, espresso hoist, and alpine cablecar', () => {
    expect(ROSTER.length).toBe(36);

    // 1. boss_rival_mech: stamps heavy siege units and cracks shields -> boss-defeated / breaches
    const bossMech = makeSession('target-follow', 501, { pairing: 'boss_rival_mech' });
    let sawShieldCrack = false;
    for (let i = 0; i < 30 * 32; i++) {
      bossMech.step(1);
      const snap = bossMech.sim.snapshot() as SpinFuSnapshot;
      if (snap.impacts.some((im) => im.word === 'SHIELD CRACKED!!' || im.word === 'EMPEROR K.O.!!')) sawShieldCrack = true;
      if (snap.phase === 'grade') break;
    }
    expect(sawShieldCrack).toBe(true);

    // 2. slingshot_balloons: rapid swarm launcher fires into 7-balloon clusters
    const slingBal = makeSession('sprints', 509, { pairing: 'slingshot_balloons' });
    let sawBalloons = false;
    for (let i = 0; i < 30 * 18; i++) {
      slingBal.step(1);
      const snap = slingBal.sim.snapshot() as SpinFuSnapshot;
      if (snap.enemies.some((e) => e.kind === 'balloon_animals')) sawBalloons = true;
    }
    expect(sawBalloons).toBe(true);
    expect((slingBal.sim.snapshot() as SpinFuSnapshot).conveyor.cuts).toBeGreaterThanOrEqual(2);

    // 3. espresso_press: hoists Cafe Espresso Cart up floors smoothly
    const esp = makeSession('cadence-follow', 521, { pairing: 'espresso_press' });
    let sawVending = false;
    for (let i = 0; i < 30 * 24; i++) {
      esp.step(1);
      const snap = esp.sim.snapshot() as SpinFuSnapshot;
      if (snap.enemies.some((e) => e.kind === 'vending')) sawVending = true;
    }
    expect(sawVending).toBe(true);
    expect((esp.sim.snapshot() as SpinFuSnapshot).conveyor.cuts).toBeGreaterThanOrEqual(2);

    // 4. sky_cablecar: zero-bonk alpine chill break reaches SUMMIT REACHED!!
    const cable = makeSession('cadence-follow', 523, { pairing: 'sky_cablecar' });
    let sawSummit = false;
    for (let i = 0; i < 30 * 44; i++) {
      cable.step(1);
      const snap = cable.sim.snapshot() as SpinFuSnapshot;
      if (snap.impacts.some((im) => im.word === 'SUMMIT REACHED!!')) sawSummit = true;
      if (snap.phase === 'grade') break;
    }
    expect(sawSummit).toBe(true);

    // 5. Smoke-check remaining 4 new pairings score KOs cleanly
    for (const [id, script] of [
      ['boss_gator_king', 'cadence-follow'],
      ['factory_butts', 'sprints'],
      ['tightrope_teacups', 'cadence-follow'],
      ['bubble_parade', 'cadence-follow'],
    ] as const) {
      const s = makeSession(script, 541, { pairing: id });
      s.step(30 * 22);
      expect((s.sim.snapshot() as SpinFuSnapshot).rider.totalKos).toBeGreaterThan(0);
    }
  });

  it('spawns orbit Golden Surge Runners from the outer rim outside cruise reach; only a surge on the SURGE! call catches them (grade: power, ERG-only: cadence)', () => {
    const runManual = (id: string, cadence: number, ftpMult: number, opts: { ergOnly?: boolean; seconds?: number } = {}) => {
      const pairing = PAIRING_BY_ID[id]!;
      const expectedSurgeR = surgeOrbitRadius(pairing.weapon);
      const ftp = testProfile().ftp;
      let dataHub: DataHub | undefined;
      if (opts.ergOnly) {
        dataHub = new DataHub();
        dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
      }
      const s = createGameSession({
        game: spinfu,
        profile: testProfile(),
        input: new InputHub(),
        fake: false,
        seed: 701,
        ...(dataHub ? { dataHub } : {}),
        simOpts: { pairing: id, backstage: false },
      });
      const goldenFirstDist = new Map<number, number>();
      let sawSettledOutsideReach = false;
      let sawCall = false;
      let callPower = 0;
      let callCadence = 0;
      let surgeGoldHits = 0;
      let maxReach = 0;
      const seenImpacts = new Set<number>();
      for (let i = 0; i < 30 * (opts.seconds ?? 50); i++) {
        s.bikeStore.ingestTrainer({
          power: Math.round(ftp * pairing.targetFtp * ftpMult),
          cadence,
        });
        s.step(1);
        const snap = s.sim.snapshot() as SpinFuSnapshot;
        if (snap.phase === 'wave') {
          if (snap.weapon.reach > maxReach) maxReach = snap.weapon.reach;
          if (snap.cue?.call === 'SURGE!') {
            sawCall = true;
            const hooks = snap.hooks as { powerFtp: number; cadence: number };
            callPower = Math.max(callPower, hooks.powerFtp);
            callCadence = Math.max(callCadence, hooks.cadence);
          }
          for (const e of snap.enemies) {
            if (e.isGolden && e.orbitLife > 0 && e.state === 'approach') {
              const d = Math.hypot(e.x, e.z);
              if (!goldenFirstDist.has(e.id)) goldenFirstDist.set(e.id, d);
              if (Math.abs(d - expectedSurgeR) < 0.25 && snap.weapon.reach + snap.weapon.headRadius * 1.05 < d - e.r * 0.72) {
                sawSettledOutsideReach = true;
              }
            }
          }
          for (const im of snap.impacts) {
            if (seenImpacts.has(im.id)) continue;
            seenImpacts.add(im.id);
            if (im.word === 'SURGE GOLD!!') surgeGoldHits++;
          }
        }
        if (snap.phase === 'grade') break;
      }
      s.sim.dispose?.();
      return { goldenFirstDist: [...goldenFirstDist.values()], sawSettledOutsideReach, sawCall, callPower, callCadence, surgeGoldHits, maxReach };
    };
    const id = 'toothbrushes_boots';
    const p = PAIRING_BY_ID[id]!;

    // Negative baseline: steady target cruise never kills orbiting Golden Surge Runners, though the cue calls SURGE!.
    const cruise = runManual(id, p.cueRpm, 1.0);
    expect(cruise.goldenFirstDist.length).toBeGreaterThanOrEqual(1);
    expect(cruise.goldenFirstDist.every((d) => d > 9.5)).toBe(true);
    expect(cruise.sawSettledOutsideReach).toBe(true);
    expect(cruise.sawCall).toBe(true);
    expect(cruise.callPower).toBeGreaterThan(p.targetFtp * 1.2);
    expect(cruise.surgeGoldHits).toBe(0);

    // Grade/resistance: a power surge answers the call; spinning up at the same power doesn't.
    const powerSurge = runManual(id, p.cueRpm, 1.32);
    expect(powerSurge.maxReach).toBeGreaterThan(cruise.maxReach + 0.8);
    expect(powerSurge.surgeGoldHits).toBeGreaterThanOrEqual(1);
    const spinOnly = runManual(id, p.cueRpm + 15, 1.0);
    expect(spinOnly.surgeGoldHits).toBe(0);

    // ERG-only (the trainer holds the watts): the call asks for cadence, and a cadence surge catches them.
    const ergCruise = runManual(id, p.cueRpm, 1.0, { ergOnly: true });
    expect(ergCruise.callCadence).toBeGreaterThan(p.cueRpm + 10);
    expect(ergCruise.surgeGoldHits).toBe(0);
    const ergSurge = runManual(id, p.cueRpm + 15, 1.0, { ergOnly: true });
    expect(ergSurge.maxReach).toBeGreaterThan(ergCruise.maxReach + 0.8);
    expect(ergSurge.surgeGoldHits).toBeGreaterThanOrEqual(1);

    // GOLD RUSH!! (gold_rush acts) brings the runners down into reach: a steady rider catches some there.
    const rush = runManual('gloves_butts', PAIRING_BY_ID['gloves_butts']!.cueRpm, 1.0, { seconds: 80 });
    expect(rush.surgeGoldHits).toBeGreaterThanOrEqual(1);
  });

  it('never spawns golden surge targets during feather Z1-Z2 recovery orbit waves', () => {
    for (const id of ['fans_airplanes', 'noodles_ducks', 'dusters_bunnies'] as const) {
      const s = makeSession('cadence-follow', 709, { pairing: id });
      let sawGolden = false;
      for (let i = 0; i < 30 * 55; i++) {
        s.step(1);
        const snap = s.sim.snapshot() as SpinFuSnapshot;
        if (snap.enemies.some((e) => e.isGolden)) sawGolden = true;
        if (snap.phase === 'grade') break;
      }
      s.sim.dispose?.();
      expect(sawGolden).toBe(false);
    }
  });

  it('keeps Heavy Orbit Mega-Targets and Boss Counter Bombs alive across visible outer approaches instead of frame-1 deletion', () => {
    // 1. Heavy orbit mega_target (salmon_piggy GOLD VAULT!!): spawns at outer rim, survives >1.5s approaching, takes multi-hit torque!
    const heavy = makeSession('target-follow', 719, { pairing: 'salmon_piggy' });
    let megaId = -1;
    let megaFirstDist = 0;
    let megaTicksAlive = 0;
    let sawMegaGold = false;
    for (let i = 0; i < 30 * 44; i++) {
      heavy.step(1);
      const snap = heavy.sim.snapshot() as SpinFuSnapshot;
      const mega = snap.enemies.find((e) => e.isGolden && e.orbitLife === 0 && e.maxHp >= 4 && e.state === 'approach');
      if (mega) {
        if (megaId < 0) {
          megaId = mega.id;
          megaFirstDist = Math.hypot(mega.x, mega.z);
        }
        if (mega.id === megaId) megaTicksAlive++;
      }
      if (snap.impacts.some((im) => im.word === 'MEGA GOLD!!')) sawMegaGold = true;
      if (snap.phase === 'grade') break;
    }
    heavy.sim.dispose?.();
    expect(megaId).toBeGreaterThan(0);
    expect(megaFirstDist).toBeGreaterThan(9.5);
    expect(megaTicksAlive).toBeGreaterThan(45); // >1.5s visible approach (not deleted on frame 1!)
    expect(sawMegaGold).toBe(true);

    // 2. Boss Counter Bombs (boss_duckzilla SWAT IT BACK!!): spawn outside weapon reach, hop visibly inward, and trigger COUNTER -2!!
    const boss = makeSession('target-follow', 727, { pairing: 'boss_duckzilla' });
    let bombId = -1;
    let bombFirstDist = 0;
    let bombTicksAlive = 0;
    let sawCounter = false;
    for (let i = 0; i < 30 * 28; i++) {
      boss.step(1);
      const snap = boss.sim.snapshot() as SpinFuSnapshot;
      const bomb = snap.enemies.find((e) => e.isGolden && !e.isBoss && e.orbitLife === 0 && e.state === 'approach');
      if (bomb) {
        if (bombId < 0) {
          bombId = bomb.id;
          bombFirstDist = Math.hypot(bomb.x, bomb.z);
        }
        if (bomb.id === bombId) bombTicksAlive++;
      }
      if (snap.impacts.some((im) => im.word === 'COUNTER -2!!')) sawCounter = true;
      if (snap.phase === 'grade') break;
    }
    boss.sim.dispose?.();
    expect(bombId).toBeGreaterThan(0);
    expect(bombFirstDist).toBeGreaterThan(7.5);
    expect(bombTicksAlive).toBeGreaterThan(20); // visibly approaches from outer arc before impact!
    expect(sawCounter).toBe(true);
  });

  it('replaces free random gold on Conveyor and Chomp with earned Streak Gold after 6 clean cuts or bites', () => {
    for (const id of ['sawmill_logs', 'gator_piranhas'] as const) {
      // Negative: zero golden freebies at wave start and zero golden spawns when stalling/bonking
      const stalled = makeSession('idle', 733, { pairing: id });
      let sawGoldIdle = false;
      for (let i = 0; i < 30 * 14; i++) {
        stalled.step(1);
        const snap = stalled.sim.snapshot() as SpinFuSnapshot;
        if (snap.enemies.some((e) => e.isGolden)) sawGoldIdle = true;
      }
      stalled.sim.dispose?.();
      expect(sawGoldIdle).toBe(false);

      // Positive: steady clean cuts/bites earn a STREAK GOLD!! target entering visibly from far left (x < -9)
      const active = makeSession('target-follow', 733, { pairing: id });
      let goldFirstX = 0;
      let sawStreakGold = false;
      const seenGoldIds = new Set<number>();
      for (let i = 0; i < 30 * 28; i++) {
        active.step(1);
        const snap = active.sim.snapshot() as SpinFuSnapshot;
        for (const e of snap.enemies) {
          if (e.isGolden && !seenGoldIds.has(e.id)) {
            seenGoldIds.add(e.id);
            if (goldFirstX === 0) goldFirstX = e.x;
          }
        }
        if (snap.impacts.some((im) => im.word === 'STREAK GOLD!!')) sawStreakGold = true;
        if (snap.phase === 'grade') break;
      }
      active.sim.dispose?.();
      expect(goldFirstX).toBeLessThan(-8.5);
      expect(sawStreakGold).toBe(true);
    }
  });
});



