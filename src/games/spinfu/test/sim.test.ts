import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, makeRng, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as spinfu } from '../index';
import { createDirectorState, pickNextWave } from '../sim/director';
import { PAIRING_BY_ID, pairingsForClass, ROSTER, surgeOrbitRadius } from '../sim/roster';
import type { ImpactEvent, SpinFuCheckpoint, SpinFuSnapshot, WeightClass } from '../sim/types';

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

/** Rides to the first between-waves checkpoint. */
function firstCheckpoint(s: ReturnType<typeof makeSession>): SpinFuCheckpoint {
  for (let i = 0; i < 30 * 90; i++) {
    s.step(1);
    const cp = s.sim.checkpoint?.() as SpinFuCheckpoint | null;
    if (cp) return cp;
  }
  throw new Error('no checkpoint in 90 s');
}

/** Rides one act until it's graded (or for `seconds`), handing each tick to `see`: every impact once, the kinds that showed up, and the last snapshot. */
function ride(script: string, seed: number, pairing: string, seconds: number, see: (snap: SpinFuSnapshot) => void = () => {}) {
  const s = makeSession(script, seed, { pairing });
  const hits = new Map<number, ImpactEvent>();
  const debris = new Set<string>(), mess = new Set<string>(), enemies = new Set<string>();
  let snap = s.sim.snapshot() as SpinFuSnapshot;
  for (let i = 0; i < 30 * seconds && snap.phase !== 'grade'; i++) {
    s.step(1);
    snap = s.sim.snapshot() as SpinFuSnapshot;
    for (const im of snap.impacts) hits.set(im.id, im);
    for (const d of snap.debris) debris.add(d.kind);
    for (const m of snap.mess) mess.add(m.kind);
    for (const e of snap.enemies) enemies.add(e.kind);
    see(snap);
  }
  const impacts = [...hits.values()];
  return { snap, impacts, words: impacts.map((im) => im.word), debris, mess, enemies };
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
    const s = makeSession(null as unknown as string, 5, { pairing: 'tacks_balloons' });
    s.step(30 * 14);
    const snap = s.sim.snapshot() as SpinFuSnapshot;
    expect(s.sim.isOver()).toBe(false);
    expect(snap.rider.totalBonks).toBeGreaterThan(0);
    expect(snap.rider.clingCount).toBeGreaterThan(0);
    s.fakeBike!.manual.cadence = 60;
    let shock = 0;
    for (let i = 0; i < 30 * 4; i++) {
      s.step(1);
      shock = Math.max(shock, (s.sim.snapshot() as SpinFuSnapshot).rider.shockwaveT);
    }
    expect(shock).toBeGreaterThan(0);
  });

  it('emits a between-wave live checkpoint that resumes cleanly', () => {
    const s = makeSession('cadence-follow', 11);
    const cp = firstCheckpoint(s);
    const resumed = makeSession('cadence-follow', 11, { resume: cp! });
    const snap = resumed.sim.snapshot() as SpinFuSnapshot;
    expect(snap.rider.score).toBe(cp!.score);
    expect(snap.rider.wavesCleared).toBe(cp!.wavesCleared);
  });

  it('awards STRIKE!! or SPARE! only when a full bowling pin cluster is cleared', () => {
    const { impacts, snap } = ride('target-follow', 3, 'bowling_pins', 28);
    const callouts = impacts.filter((im) => im.word === 'STRIKE!!' || im.word === 'SPARE!').length;
    expect(impacts.filter((im) => !im.word).length).toBeGreaterThan(5);
    expect(callouts).toBeGreaterThanOrEqual(1);
    expect(callouts).toBeLessThan(snap.rider.totalKos / 2);
  });

  it('runs continuous conveyor sprint waves (sawmill logs) with cuts, slash impacts, and zero bonks', () => {
    const { impacts, snap } = ride('target-follow', 17, 'sawmill_logs', 18);
    const styles = impacts.map((im) => im.style);
    expect(snap.waveMode).toBe('conveyor');
    expect(snap.conveyor.cuts).toBeGreaterThanOrEqual(4);
    expect(snap.rider.totalBonks).toBe(0);
    expect(snap.rider.score).toBeGreaterThan(200);
    expect(styles).toContain('slash');
    expect(styles).not.toContain('crash');
  });

  it('uses clean pop_ring impacts (no comic crash) on balloon animals', () => {
    const styles = ride('cadence-follow', 23, 'tacks_balloons', 18).impacts.map((im) => im.style);
    expect(styles).toContain('pop_ring');
    expect(styles).not.toContain('crash');
  });

  it('spawns golden bonus targets, mid-wave rushes, and temporary floor mess', () => {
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
    let peakJamPct = 0;
    const stalled = ride('idle', 41, 'shredder_paper', 14, (snap) => { peakJamPct = Math.max(peakJamPct, snap.conveyor.jamPct); });
    expect(peakJamPct).toBeGreaterThan(0.5);
    expect(stalled.words).toContain('PAPER JAM!');
    expect(stalled.snap.rider.totalBonks).toBeGreaterThanOrEqual(1);

    const active = ride('target-follow', 41, 'shredder_paper', 14).snap;
    expect(active.rider.totalBonks).toBe(0);
    expect(active.conveyor.cuts).toBeGreaterThanOrEqual(3);
  });

  it('drives the animatronic alligator jaw 1:1 with crank rotation and chomps leaping piranhas', () => {
    let minJaw = 1, maxJaw = 0, sawLeapY = 0;
    const { snap } = ride('target-follow', 53, 'gator_piranhas', 18, (snap) => {
      if (snap.phase !== 'wave') return;
      minJaw = Math.min(minJaw, snap.conveyor.jawOpen);
      maxJaw = Math.max(maxJaw, snap.conveyor.jawOpen);
      for (const e of snap.enemies) if (e.state === 'approach') sawLeapY = Math.max(sawLeapY, e.y);
    });
    expect(snap.waveMode).toBe('chomp');
    expect(maxJaw - minJaw).toBeGreaterThan(0.8);
    expect(sawLeapY).toBeGreaterThan(1.5);
    expect(snap.conveyor.cuts).toBeGreaterThanOrEqual(4);
    expect(snap.rider.score).toBeGreaterThan(250);
  });

  it('hauls absurd ocean catches in Harbor Winch Tug-of-War under power and slips back on idle', () => {
    let sawLabel = '', maxTension = 0;
    const hauling = ride('target-follow', 67, 'winch_catches', 24, ({ conveyor }) => {
      sawLabel ||= conveyor.winchCatchLabel;
      maxTension = Math.max(maxTension, conveyor.winchTension);
    }).snap;
    expect(hauling.waveMode).toBe('winch');
    expect(sawLabel.length).toBeGreaterThan(3);
    expect(maxTension).toBeGreaterThan(0.35);
    expect(hauling.conveyor.cuts).toBeGreaterThanOrEqual(2);
    expect(ride('idle', 67, 'winch_catches', 14).snap.conveyor.cuts).toBe(0);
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

    for (const [pairing, kind] of cases) {
      let sawSplatter = false;
      const { debris } = ride('idle', 83, pairing, 14, ({ rider }) => { sawSplatter ||= rider.faceSplatterS > 0 && rider.faceSplatterKind === kind; });
      expect(sawSplatter).toBe(true);
      if (pairing === 'shredder_paper') expect(debris).toContain('paper_sheet');
    }
  });

  it('enforces cadence on orbit waves', () => {
    const fast = makeSession('cadence-follow', 91, { pairing: 'gloves_butts' });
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
    let sawChatter = false;
    const tooFast = ride('spin', 107, 'gator_piranhas', 14, (snap) => { sawChatter ||= snap.conveyor.jawChatter; });
    expect(sawChatter).toBe(true);
    expect(tooFast.words).toContain('TOO FAST!');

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
    let recoveryInterrupted = false;
    ride('target-follow', 113, 'fans_airplanes', 50, ({ midRush }) => { recoveryInterrupted ||= midRush.active || midRush.telegraph; });
    expect(recoveryInterrupted).toBe(false);

    // 2. Mega-Target wave (shredder_paper) spawns a towering golden BOSS AUDIT!! mega-stack mid-wave!
    let sawMegaStack = false;
    ride('target-follow', 113, 'shredder_paper', 28, (snap) => { sawMegaStack ||= snap.enemies.some((e) => e.isGolden && e.scale >= 1.35); });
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
    const { snap, debris, mess } = ride('cadence-follow', 173, 'knives_veggies', 24);
    expect(snap.rider.totalKos).toBeGreaterThanOrEqual(10);
    expect(snap.rider.totalBonks).toBe(0);
    expect(debris).toContain('slice');
    expect(debris).toContain('juice_drop');
    expect(mess).toContain('juice');
  });

  it('leaves drifting dust trails behind dust bunnies, muddy prints behind boots, and icy frost shards off the frozen salmon', () => {
    const bunnies = ride('idle', 181, 'dusters_bunnies', 10);
    expect(bunnies.debris).toContain('dust_puff');
    expect(bunnies.mess).toContain('dust');
    expect(ride('idle', 182, 'toothbrushes_boots', 10).mess).toContain('mud');
    expect(ride('cadence-follow', 183, 'salmon_piggy', 8).debris).toContain('shard');
  });

  it('runs chill recovery breaks (loading_buffer, laundry_spin, vinyl_dj) in ordinary feather rotation', () => {
    // 1. Direct loading_buffer test: pedal fills 0 -> 100% with data_bit stream and GAME LOADED!!
    const active = ride('cadence-follow', 193, 'loading_buffer', 38);
    expect(active.debris).toContain('data_bit');
    expect(active.words).toContain('GAME LOADED!!');

    // 2. Idle triggers loadingStalled after spin-up grace
    expect(ride('idle', 193, 'loading_buffer', 8).snap.conveyor.loadingStalled).toBe(true);

    // 3. Laundry Spin Cycle & Vinyl DJ Groove chill breaks stream bubbles/stars and hit 100% cleanly!
    for (const [id, debrisKind, doneWord] of [
      ['laundry_spin', 'bubble', 'SPARKLING CLEAN!!'],
      ['vinyl_dj', 'star', 'PLATINUM MIX!!'],
    ] as const) {
      const { debris, words } = ride('cadence-follow', 211, id, 38);
      expect(debris).toContain(debrisKind);
      expect(words).toContain(doneWord);
    }

    // Checkpoint resume remains valid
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
    const swarm = ride('sprints', 223, 'factory_ducks', 32);
    expect(swarm.words).toContain('BREACHED!!');
    expect(swarm.snap.conveyor.cuts).toBeGreaterThanOrEqual(4);

    // 2. Heavy armored siege (factory_vending): high wattage stamps Mega Venders that shrug off defense (ARMOR!!) & CRUSHED!!
    const heavy = ride('target-follow', 227, 'factory_vending', 32);
    expect(heavy.words).toContain('ARMOR!!');
    expect(heavy.words).toContain('CRUSHED!!');
    expect(heavy.snap.conveyor.cuts).toBeGreaterThanOrEqual(3);
  });

  it('makes the factory rival fight back: it blocks units and only a broken guard stuns it', () => {
    let stunnedWithGuardLeft = false;
    const { words } = ride('cadence-follow', 223, 'factory_ducks', 34, ({ conveyor }) => {
      stunnedWithGuardLeft ||= (conveyor.rivalBonkedS ?? 0) > 0 && (conveyor.rivalGuard ?? 1) > 0.5;
    });
    const count = (word: string) => words.filter((w) => w === word).length;
    expect(count('BLOCKED!')).toBeGreaterThan(0);
    expect(count('BREACHED!!')).toBeGreaterThan(count('BLOCKED!'));
    expect(words).toContain('GUARD BROKEN!!');
    expect(stunnedWithGuardLeft).toBe(false);
  });

  it('runs the duck tug-of-war: cruising pushes the line and overpowers the rival tower; coasting gets jammed', () => {
    const run = (script: string) => {
      let sawRivalDuck = false, minGuard = 1;
      const megaIds = new Set<number>();
      const { words } = ride(script, 7, 'duck_lanewar', 60, (snap) => {
        minGuard = Math.min(minGuard, snap.conveyor.rivalGuard ?? 1);
        for (const e of snap.enemies) {
          if (e.side === 'rival') sawRivalDuck = true;
          else if (e.isGolden) megaIds.add(e.id);
        }
      });
      return { words: new Set(words), sawRivalDuck, minGuard, megas: megaIds.size };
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
      let maxFoe = 0;
      const { words, snap } = ride(script, 7, 'rope_tug', 60, ({ conveyor }) => { maxFoe = Math.max(maxFoe, conveyor.tugFoe ?? 0); });
      return { words: new Set(words), maxFoe, won: snap.conveyor.cuts, lost: snap.conveyor.tugLosses ?? 0 };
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
      let encoreAt = -1, endT = 0, firstSweet = 0, lastSweet = 0;
      const { words } = ride(script, 7, 'waiter_tightrope', 200, (snap) => {
        if (snap.phase !== 'wave') return;
        if (snap.conveyor.balanceEncore && encoreAt < 0) encoreAt = snap.t;
        lastSweet = snap.conveyor.balanceSweet ?? 0;
        firstSweet ||= lastSweet;
        endT = snap.t;
      });
      return { words: new Set(words), encoreAt, endT, firstSweet, lastSweet };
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
    let maxStack = 1;
    const bal = ride('cadence-follow', 239, 'waiter_tightrope', 24, ({ conveyor }) => { maxStack = Math.max(maxStack, conveyor.balanceStack ?? 1); });
    expect(bal.words.some((w) => w === 'COURSE UP!!' || w === 'PERFECT BALANCE!!')).toBe(true);
    expect(maxStack).toBeGreaterThanOrEqual(4);
    expect(ride('idle', 239, 'waiter_tightrope', 12).words).toContain('TOO SLOW!!');

    // 2. Bike Carnival Slingshot: sprints wind up & auto-fire into pins (STRIKE!! / MEGA SHOT!!)
    let sawFlight = false;
    const sling = ride('sprints', 241, 'bike_slingshot', 24, ({ conveyor }) => { sawFlight ||= (conveyor.launchFlight ?? 0) > 0; });
    expect(sawFlight).toBe(true);
    expect(sling.words.some((w) => w === 'STRIKE!!' || w === 'MEGA SHOT!!')).toBe(true);
    expect(sling.snap.conveyor.cuts).toBeGreaterThanOrEqual(3);

    // 3. Bike Piano Hoist: target-follow hoists Grand Piano up multiple floors; idle slips downward!
    const hoist = ride('target-follow', 251, 'piano_hoist', 28);
    expect(hoist.words.some((w) => w?.startsWith('FLOOR ') || w === 'PENTHOUSE!!')).toBe(true);
    expect(hoist.snap.conveyor.cuts).toBeGreaterThanOrEqual(3);
    // Idle starts near bottom; verify it never climbs and stays low
    expect(ride('idle', 251, 'piano_hoist', 10).snap.conveyor.cuts).toBe(0);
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

    // checkpoint() carries playCounts
    const s = makeSession('cadence-follow', 317);
    const cp = firstCheckpoint(s);
    expect(cp?.playCounts && Object.keys(cp.playCounts).length).toBeGreaterThanOrEqual(1);
  });

  it('emits bespoke HitStyle audio cues across factory, balance, launcher, and chill break modes', () => {
    const seen = new Set<string>();
    const collect = (script: string, pairing: string, seconds: number) => ride(script, 331, pairing, seconds, (snap) => {
      for (const c of snap.audioCues) if (c.hitStyle) seen.add(c.hitStyle);
    });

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
    const phases = new Set<string>();
    ride('cadence-follow', 401, 'laundry_spin', 34, ({ conveyor }) => { if (conveyor.laundryPhase) phases.add(conveyor.laundryPhase); });
    expect([...phases]).toEqual(['wash', 'rinse', 'spin_dry']);

    // 2. Vinyl DJ 33⅓ RPM Groove-Lock sweet spot
    let sawGrooveLock = false;
    ride('cadence-follow', 409, 'vinyl_dj', 24, ({ conveyor }) => { sawGrooveLock ||= Boolean(conveyor.grooveLocked); });
    expect(sawGrooveLock).toBe(true);

    // 3. Waiter Tightrope mid-wave Circus Wind Gusts
    let sawWind = false;
    ride('cadence-follow', 419, 'waiter_tightrope', 22, ({ conveyor }) => { sawWind ||= Boolean(conveyor.windDir); });
    expect(sawWind).toBe(true);

    // 4. Bike Slingshot cycles target setups (pins -> vending -> duckzilla) across shots
    const targets = ride('sprints', 421, 'bike_slingshot', 28).enemies;
    for (const kind of ['pins', 'vending', 'duckzilla']) expect(targets).toContain(kind);

    // 5. Boss telegraphed bomb lobs & spin-counter bonus damage
    expect(ride('target-follow', 431, 'boss_duckzilla', 18).words).toContain('SWAT IT BACK!!');
  });

  it('runs all 8 PR 3 expansion stages (36 total) cleanly with boss shield cracks, balloon blitz, espresso hoist, and alpine cablecar', () => {
    expect(ROSTER.length).toBe(36);

    // 1. boss_rival_mech: stamps heavy siege units and cracks shields -> boss-defeated / breaches
    const bossMech = ride('target-follow', 501, 'boss_rival_mech', 32);
    expect(bossMech.words.some((w) => w === 'SHIELD CRACKED!!' || w === 'EMPEROR K.O.!!')).toBe(true);

    // 2. slingshot_balloons: rapid swarm launcher fires into 7-balloon clusters
    const slingBal = ride('sprints', 509, 'slingshot_balloons', 18);
    expect(slingBal.enemies).toContain('balloon_animals');
    expect(slingBal.snap.conveyor.cuts).toBeGreaterThanOrEqual(2);

    // 3. espresso_press: hoists Cafe Espresso Cart up floors smoothly
    const esp = ride('cadence-follow', 521, 'espresso_press', 24);
    expect(esp.enemies).toContain('vending');
    expect(esp.snap.conveyor.cuts).toBeGreaterThanOrEqual(2);

    // 4. sky_cablecar: zero-bonk alpine chill break reaches SUMMIT REACHED!!
    expect(ride('cadence-follow', 523, 'sky_cablecar', 44).words).toContain('SUMMIT REACHED!!');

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
      let sawGolden = false;
      ride('cadence-follow', 709, id, 55, (snap) => { sawGolden ||= snap.enemies.some((e) => e.isGolden); });
      expect(sawGolden).toBe(false);
    }
  });

  it('keeps Heavy Orbit Mega-Targets and Boss Counter Bombs alive across visible outer approaches instead of frame-1 deletion', () => {
    // 1. Heavy orbit mega_target (salmon_piggy GOLD VAULT!!): spawns at outer rim, survives >1.5s approaching, takes multi-hit torque!
    let megaId = -1, megaFirstDist = 0, megaTicksAlive = 0;
    const heavy = ride('target-follow', 719, 'salmon_piggy', 44, (snap) => {
      const mega = snap.enemies.find((e) => e.isGolden && e.orbitLife === 0 && e.maxHp >= 4 && e.state === 'approach');
      if (!mega) return;
      if (megaId < 0) { megaId = mega.id; megaFirstDist = Math.hypot(mega.x, mega.z); }
      if (mega.id === megaId) megaTicksAlive++;
    });
    expect(megaId).toBeGreaterThan(0);
    expect(megaFirstDist).toBeGreaterThan(9.5);
    expect(megaTicksAlive).toBeGreaterThan(45); // >1.5s visible approach (not deleted on frame 1!)
    expect(heavy.words).toContain('MEGA GOLD!!');

    // 2. Boss Counter Bombs (boss_duckzilla SWAT IT BACK!!): spawn outside weapon reach, hop visibly inward, and trigger COUNTER -2!!
    let bombId = -1, bombFirstDist = 0, bombTicksAlive = 0;
    const boss = ride('target-follow', 727, 'boss_duckzilla', 28, (snap) => {
      const bomb = snap.enemies.find((e) => e.isGolden && !e.isBoss && e.orbitLife === 0 && e.state === 'approach');
      if (!bomb) return;
      if (bombId < 0) { bombId = bomb.id; bombFirstDist = Math.hypot(bomb.x, bomb.z); }
      if (bomb.id === bombId) bombTicksAlive++;
    });
    expect(bombId).toBeGreaterThan(0);
    expect(bombFirstDist).toBeGreaterThan(7.5);
    expect(bombTicksAlive).toBeGreaterThan(20); // visibly approaches from outer arc before impact!
    expect(boss.words).toContain('COUNTER -2!!');
  });

  it('replaces free random gold on Conveyor and Chomp with earned Streak Gold after 6 clean cuts or bites', () => {
    for (const id of ['sawmill_logs', 'gator_piranhas'] as const) {
      // Negative: zero golden freebies at wave start and zero golden spawns when stalling/bonking
      let sawGoldIdle = false;
      ride('idle', 733, id, 14, (snap) => { sawGoldIdle ||= snap.enemies.some((e) => e.isGolden); });
      expect(sawGoldIdle).toBe(false);

      // Positive: steady clean cuts/bites earn a STREAK GOLD!! target entering visibly from far left (x < -9)
      let goldFirstX = 0;
      const active = ride('target-follow', 733, id, 28, (snap) => { goldFirstX ||= snap.enemies.find((e) => e.isGolden)?.x ?? 0; });
      expect(goldFirstX).toBeLessThan(-8.5);
      expect(active.words).toContain('STREAK GOLD!!');
    }
  });
});



