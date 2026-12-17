import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { synthTimeline } from '../../../media/synth/queue';
import { module } from '../index';
import { activeBands, bandLevel, catchBand, drainMeters, freshMeters, MIXER_DEFAULTS } from '../sim/mixer';
import { assignBands, type Block } from '../sim/track';
import type { CadenzaSnapshot } from '../sim/sim';

const blk = (t: number, band: 0 | 1 | 2 = 1, color = 0): Block => ({ t, lane: 0, color, zone: 0, band });

/** Ride a short synth set with the mixer on; sample the snapshot's mixer once a second. */
function ride(opts: { autopilot: boolean; mixer?: boolean; ship?: string }) {
  const timeline = synthTimeline({ style: 'edm', songs: 1, short: true });
  const profile = testProfile({ achievements: ['cz_sets'], gameData: { cadenza: { ship: opts.ship ?? 'triad' } } });
  const s = createGameSession({ game: module, profile, input: new NullInput(), media: { timeline }, fake: { script: 'target-follow' }, simOpts: { autopilot: opts.autopilot, difficulty: 'pro' } });
  if (opts.mixer !== false) s.tuning.set('cadenza.mixer', true);
  const samples: NonNullable<CadenzaSnapshot['mixer']>[] = [];
  let snap = s.sim.snapshot() as CadenzaSnapshot;
  while (!s.sim.isOver()) { s.step(30); snap = s.sim.snapshot() as CadenzaSnapshot; if (snap.mixer && snap.started) samples.push(snap.mixer); }
  return { samples, snap };
}

describe('Cadenza mixer', () => {
  it('gives every block a band from the onsets it sits on, sharing coincident onsets out', () => {
    const blocks = [blk(1), blk(2), blk(3), blk(4), blk(5), blk(6)];
    // every block sits on a kick + a hat: the rule alternates rather than always taking the low
    const onsets = blocks.flatMap((b) => [{ t: b.t + 0.01, band: 0 }, { t: b.t - 0.02, band: 2 }]);
    assignBands(blocks, onsets);
    expect(blocks.map((b) => b.band)).toEqual([0, 2, 0, 2, 0, 2]);
    // a lone onset wins; nothing nearby = mid
    const lone = [blk(10), blk(20)];
    assignBands(lone, [{ t: 10.03, band: 2 }, { t: 20.2, band: 0 }]);
    expect(lone.map((b) => b.band)).toEqual([2, 1]);
  });

  it('a real track uses all three bands', () => {
    const timeline = synthTimeline({ style: 'edm', songs: 1, short: true });
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), media: { timeline }, simOpts: { autopilot: true } });
    const blocks = (s.sim.snapshot() as CadenzaSnapshot).track.blocks.filter((b) => b.color >= 0);
    const share = [0, 1, 2].map((b) => blocks.filter((x) => x.band === b).length / blocks.length);
    for (const x of share) expect(x).toBeGreaterThan(0.15);
  });

  it('drains only the bands that are playing, refills on a catch, and fades a band below the line', () => {
    const blocks = [blk(10, 0), blk(11, 0), blk(30, 2)];
    expect(activeBands(blocks, 0, 10.5, 4)).toEqual([true, false, false]);
    expect(activeBands(blocks, 2, 20, 4)).toEqual([false, false, false]);
    expect(activeBands(blocks, 2, 27, 4)).toEqual([false, false, true]);
    const m = freshMeters();
    drainMeters(m, [true, false, false], 2, MIXER_DEFAULTS);
    expect(m[0]).toBeCloseTo(1 - 2 * MIXER_DEFAULTS.drain);
    expect(m[1]).toBe(1);
    m[2] = 0.5; catchBand(m, 2, MIXER_DEFAULTS); expect(m[2]).toBeCloseTo(0.5 + MIXER_DEFAULTS.fill);
    catchBand(m, 2, MIXER_DEFAULTS, false); expect(m[2]).toBeCloseTo(0.5 + MIXER_DEFAULTS.fill - MIXER_DEFAULTS.miss);
    catchBand(m, 1, MIXER_DEFAULTS); expect(m[1]).toBe(1);
    expect(bandLevel(0.25, 0.25)).toBe(1);
    expect(bandLevel(0.1, 0.25)).toBe(0);
    expect(bandLevel(0.175, 0.25)).toBeCloseTo(0.5);
  });

  it('is off by default and only on Triad', () => {
    expect((ride({ autopilot: true, mixer: false }).snap.mixer)).toBeNull();
    expect((ride({ autopilot: true, ship: 'lancer' }).snap.mixer)).toBeNull();
  });

  it('a rider who catches the blocks keeps the music whole; one who never steers loses a band', () => {
    const good = ride({ autopilot: true }).samples;
    expect(good.length).toBeGreaterThan(30);
    const fullShare = good.filter((m) => m.levels.every((l) => l > 0.99)).length / good.length;
    expect(fullShare).toBeGreaterThan(0.9);
    const lazy = ride({ autopilot: false }).samples;
    expect(lazy.some((m) => m.levels.some((l) => l < 0.01))).toBe(true);
  });
});
