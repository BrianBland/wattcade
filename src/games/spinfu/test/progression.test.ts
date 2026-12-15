// Phase 1 (docs/spinfu/PROMOTION.md §4): the summary keys, events and save sets the achievements read.
import { describe, expect, it } from 'vitest';
import type { Profile } from '../../../contracts';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { achievements } from '../achievements';
import { module as spinfu } from '../index';
import type { SpinFuCheckpoint, SpinFuSave } from '../sim/types';

function session(script: string, seed: number, simOpts: Record<string, unknown>, profile: Profile = testProfile()) {
  return createGameSession({
    game: spinfu, profile, input: new InputHub(), fake: { script }, seed, simOpts,
    onSave: (d) => { profile.gameData.spinfu = d; },
  });
}
type S = ReturnType<typeof session>;
/** Steps until the first wave is graded. */
function firstWave(s: S): void {
  for (let i = 0; i < 30 * 200 && s.recorder.events.every((e) => e.type !== 'wave-clear'); i++) s.step(1);
  expect(s.recorder.events.some((e) => e.type === 'wave-clear')).toBe(true);
}
const events = (s: S, type: string) => s.recorder.events.filter((e) => e.type === type);
const firstWaveSummary = (script: string, pairing: string, seed = 1) => {
  const s = session(script, seed, { pairing });
  firstWave(s);
  return s.sim.summary();
};
const ach = (id: string) => achievements.find((a) => a.id === id)!;

describe('Spin-Fu progression keys', () => {
  it('emits winch-catch {species, tier} on every landed catch; the Mystery UFO unlocks Close Encounter', () => {
    const s = session('target-follow', 67, { pairing: 'winch_catches', winchCatch: 'mystery_ufo' });
    firstWave(s);
    const catches = events(s, 'winch-catch');
    expect(catches.length).toBeGreaterThan(1);
    expect(catches[0]!.data).toMatchObject({ species: 'mystery_ufo', tier: 'rare' });
    // One event per landed catch: the sim counts each catch as a wave cut.
    expect(catches.length).toBe(Number(events(s, 'wave-clear')[0]!.data?.kos));
    const rec = s.finish();
    expect(ach('fu_ufo').check!(testProfile(), rec, [])).toBe(true);
    expect(Number(rec.gameSummary.speciesCount)).toBe(new Set(catches.map((e) => e.data?.species)).size);
  });

  it('boss-defeated carries the pairing id for orbit, siege and chomp bosses', () => {
    for (const boss of ['boss_duckzilla', 'boss_clutter', 'boss_rival_mech', 'boss_gator_king']) {
      const s = session('follow-cue', 6, { pairing: boss });
      firstWave(s);
      expect(events(s, 'boss-defeated').map((e) => e.data?.boss), boss).toEqual([boss]);
      expect(s.sim.summary()).toMatchObject({ bosses: 1, bossesBeatenCount: 1 });
    }
  });

  it('save sets persist across rides, dedupe, and merge forward from an old save', () => {
    const profile = testProfile();
    // An old save without the Phase 1 sets.
    profile.gameData.spinfu = { v: 1, bestScore: 10, bestWaves: 2, bestCombo: 3, totalKos: 50, bossesDefeated: 0, caughtSpecies: ['giant_boot'] } satisfies SpinFuSave;
    for (let ride = 0; ride < 2; ride++) {
      const s = session('follow-cue', 6, { pairing: 'boss_duckzilla' }, profile);
      firstWave(s);
      const rec = s.finish();
      const save = profile.gameData.spinfu as SpinFuSave;
      expect(save.bossesBeaten).toEqual(['boss_duckzilla']);
      expect(save.actsS).toEqual(['boss_duckzilla']);
      // Showstopper's set: an act S-ranked on a second, different show.
      expect(save.actsS2).toEqual(ride === 0 ? [] : ['boss_duckzilla']);
      expect(save.caughtSpecies).toEqual(['giant_boot']);
      expect(rec.gameSummary).toMatchObject({ actsSCount: 1, actsS2Count: ride, bossesBeatenCount: 1, speciesCount: 1 });
    }
  });

  it('a live checkpoint/resume keeps ride stats and does not double count the save', () => {
    const profile = testProfile();
    const s = session('follow-cue', 6, { pairing: 'factory_vending' }, profile);
    let ckpt: SpinFuCheckpoint | null = null;
    for (let i = 0; i < 30 * 200 && !ckpt; i++) { s.step(1); ckpt = s.sim.checkpoint?.() as SpinFuCheckpoint | null; }
    expect(ckpt).not.toBeNull();
    const before = s.sim.summary();
    expect(Number(before.guardBreaks)).toBeGreaterThan(0);
    s.swapSim(spinfu, ckpt);
    const after = s.sim.summary();
    for (const k of ['guardBreaks', 'heavyS', 'surgeKos', 'kos', 'sRanks', 'actsSCount', 'actsS2Count']) expect(after[k], k).toBe(before[k]);
    s.step(30 * 5);
    const rec = s.finish();
    const save = profile.gameData.spinfu as SpinFuSave;
    expect(save.totalKos).toBe(Number(rec.gameSummary.kos));
    expect(save.actsS).toEqual(['factory_vending']);
    // The act was first S-ranked on this show (before the swap), so it isn't a second show.
    expect(save.actsS2).toEqual([]);
  });

  it('heavy S ranks count toward heavyS, and act stats show only for played acts', () => {
    const sm = firstWaveSummary('follow-cue', 'mallet_vending', 3);
    expect(sm).toMatchObject({ heavyS: 1, spinS: 0, sRanks: 1 });
    expect(sm).not.toHaveProperty('tugBestFoe');
    expect(sm).not.toHaveProperty('bestEncoreS');
    expect(sm).not.toHaveProperty('guardBreaks');
    expect(Object.keys(sm).slice(0, 5)).toEqual(['score', 'sRankPct', 'cuePct', 'waves', 'bosses']);
    expect(firstWaveSummary('follow-cue', 'sawmill_logs', 3)).toMatchObject({ heavyS: 0, spinS: 1, sprintS: 1 });
    // Swarm S counts toward spinS but not sprintS (Spin Doctor needs some sprints among them).
    expect(firstWaveSummary('follow-cue', 'tacks_balloons', 3)).toMatchObject({ spinS: 1, sprintS: 0 });
  });

  it('tugBestFoe rises with each foe out-pulled (follow-cue answers the HEAVE! calls, z2 spins out)', () => {
    const goodSm = firstWaveSummary('follow-cue', 'rope_tug');
    const badSm = firstWaveSummary('z2', 'rope_tug');
    expect(badSm).toHaveProperty('tugBestFoe');
    const good = Number(goodSm.tugBestFoe);
    const bad = Number(badSm.tugBestFoe);
    expect(good).toBeGreaterThanOrEqual(3);
    expect(good).toBeLessThanOrEqual(4);
    expect(bad).toBeLessThan(good);
    // Random mashing spikes (capped, held over tugHoldS, spun out) never out-pulls the golden Duckzilla.
    for (const seed of [1, 2, 3, 4]) expect(Number(firstWaveSummary('mash', 'rope_tug', seed).tugBestFoe)).toBeLessThan(4);
  });

  it('bestEncoreS records the Tightrope encore (on-cue balance lasts longer than z2)', () => {
    const good = Number(firstWaveSummary('follow-cue', 'waiter_tightrope').bestEncoreS);
    const bad = Number(firstWaveSummary('z2', 'waiter_tightrope').bestEncoreS);
    expect(bad).toBeGreaterThan(0);
    expect(good).toBeGreaterThan(bad);
  });

  it('guardBreaks counts GUARD BROKEN!! on the Factory Rival but not the lane war', () => {
    expect(Number(firstWaveSummary('follow-cue', 'factory_vending').guardBreaks)).toBeGreaterThan(Number(firstWaveSummary('z2', 'factory_vending').guardBreaks));
    expect(Number(firstWaveSummary('z2', 'factory_vending').guardBreaks)).toBeGreaterThan(0);
    expect(firstWaveSummary('follow-cue', 'duck_lanewar')).not.toHaveProperty('guardBreaks');
  });

  it('surgeKos counts orbiting Golden Surge Runners: answering the SURGE! call catches them, spinning off cue does not', () => {
    expect(Number(firstWaveSummary('follow-cue', 'toothbrushes_boots').surgeKos)).toBeGreaterThan(0);
    expect(firstWaveSummary('z2', 'toothbrushes_boots').surgeKos).toBe(0);
    // Grade/resistance: a spinner at steady power isn't surging (and spinning out on heavy waves doesn't count either).
    expect(firstWaveSummary('spin', 'toothbrushes_boots').surgeKos).toBe(0);
    expect(firstWaveSummary('z2', 'bowling_pins').surgeKos).toBe(0);
    // GOLD RUSH!! brings them into reach for anyone pedalling.
    expect(Number(firstWaveSummary('z2', 'gloves_butts').surgeKos)).toBeGreaterThan(0);
  });

  // The arcade curve (PROMOTION.md §2/§5, tuned 2026-12-13): no hard achievement without riding the cue.
  it('no hard achievement on a 30-minute z2, grind, spin, z2-drift or mash ride; follow-cue earns Heavyweight and Spin Doctor', () => {
    const HARD = ['fu_heavyweight', 'fu_spin_doctor', 'fu_encore', 'fu_wrangler', 'fu_prime_time'];
    const ride = (script: string, seed = 1) => {
      const s = session(script, seed, {});
      s.step(30 * 60 * 30);
      const rec = { ...s.finish(), id: 'r', profileId: 'p', startedAt: 0 };
      return achievements.filter((a) => a.check?.(testProfile(), rec, [])).map((a) => a.id);
    };
    const good = ride('follow-cue');
    expect(good).toEqual(expect.arrayContaining(['fu_heavyweight', 'fu_spin_doctor']));
    for (const script of ['z2', 'grind', 'spin', 'z2-drift', 'mash']) {
      expect(ride(script).filter((id) => HARD.includes(id)), script).toEqual([]);
    }
  }, 30_000); // six 30-minute rides: ~1.3 s alone, past the 5 s default under a loaded parallel check:fast
});
