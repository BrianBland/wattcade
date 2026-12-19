import { describe, it, expect } from 'vitest';
import { createGameSession, testProfile, NullInput, TuningRegistry } from '../../../core';
import { synthTimeline } from '../../../media/synth/queue';
import { module } from '../index';
import type { SfSnapshot } from '../sim/types';

/** A rider the test steers: fixed power, and a cadence that answers the spin ask over their own base rpm. */
function rig(baseRpm = 90) {
  const profile = testProfile();
  const tuning = new TuningRegistry({ profileId: profile.id, storage: null });
  const s = createGameSession({ game: module, profile, input: new NullInput(), fake: { script: 'z2' }, seed: 3,
    simOpts: { skipHangar: true }, media: { timeline: synthTimeline({ style: 'mixed', songs: 20, seed: 1 }) }, tuningRegistry: tuning });
  const rider = { power: 0.65 };
  s.fakeBike!.useScript({ name: 'steered', description: 'test rider', usesHooks: true, powerFtp: () => rider.power,
    cadence: (_t: number, e?: { hooks?: unknown }) => { const h = (e?.hooks ?? {}) as { cadence?: number; drive?: string }; return h.drive && h.drive !== 'cruise' && Number(h.cadence) > 0 ? Number(h.cadence) : baseRpm; } } as never);
  return { s, rider, snap: () => s.sim.snapshot() as SfSnapshot, seconds: (secs: number) => s.step(Math.round(secs * 30)) };
}
/** Step until the drive rises out of cruise; returns false if it never does. */
function untilRise(r: ReturnType<typeof rig>, maxS = 600) {
  for (let i = 0; i < maxS * 30; i++) { r.s.step(1); if (r.snap().drive.level !== 'cruise' && r.snap().t > 20) return true; }
  return false;
}
describe('drive feel', () => {
  it('forgives a short power overshoot while spinning up into a push/burn, then asks to ease off', () => {
    const r = rig(); expect(untilRise(r)).toBe(true);
    r.rider.power = 0.84; // over the lifted band (≤ 0.78) but inside the spin-up headroom
    r.seconds(3); expect(r.snap().drive.level).not.toBe('cruise'); expect(r.snap().effort.status).toBe('on');
    // Baseline: once the window closes (or with it turned off) the same power is over target.
    r.seconds(5); if (r.snap().drive.level !== 'cruise') expect(r.snap().effort.status).toBe('over');
    const off = rig(); off.s.tuning.set('starfighter.driveSurgeS', 0); expect(untilRise(off)).toBe(true);
    off.rider.power = 0.84; off.seconds(3); expect(off.snap().effort.status).toBe('over');
  }, 30_000);
  it('learns the rider\'s own cruise cadence quickly: the first spin ask fits an 80 rpm rider', () => {
    const r = rig(80); r.seconds(30);
    let rpm: number | null = null, lvl = '';
    for (let i = 0; i < 30 * 600 && rpm === null; i++) { r.s.step(1); const s = r.snap(); if (s.drive.rpm !== null && s.drive.level !== 'cruise') { rpm = s.drive.rpm; lvl = s.drive.level; } }
    expect(rpm).not.toBeNull();
    const base = rpm! - (lvl === 'burn' ? 8 : 4);
    expect(base).toBeGreaterThanOrEqual(79); expect(base).toBeLessThanOrEqual(81);
  }, 30_000);
  it('a 65 rpm grinder is asked for their own rpm plus a little, not the old 75 floor', () => {
    const firstBase = (r: ReturnType<typeof rig>) => {
      r.seconds(30);
      for (let i = 0; i < 30 * 600; i++) { r.s.step(1); const s = r.snap(); if (s.drive.rpm !== null && s.drive.level !== 'cruise') return s.drive.rpm - (s.drive.level === 'burn' ? 8 : 4); }
      return null;
    };
    const grinder = firstBase(rig(65));
    expect(grinder).not.toBeNull(); expect(grinder!).toBeGreaterThanOrEqual(64); expect(grinder!).toBeLessThanOrEqual(66);
    // Baseline: with the floor tuned back up to 75 the same rider is clamped to it.
    const floored = rig(65); floored.s.tuning.set('starfighter.cadenceFloor', 75);
    expect(firstBase(floored)).toBe(75);
  }, 60_000);
  it('calls the push/burn again when Nova cover ends in the middle of one', () => {
    const r = rig(); r.s.tuning.set('starfighter.novaChargeS', 10); r.s.tuning.set('starfighter.novaCoverS', 5);
    let called = 0;
    for (let tries = 0; tries < 12 && !called; tries++) {
      if (!untilRise(r, 300)) break;
      r.seconds(2); // let the phrase-line callout pass, so the banner below is the re-entry one
      r.s.sim.receive!({ type: 'nova' }); r.seconds(1);
      if (r.snap().coverLeft <= 0) { r.seconds(20); continue; }
      expect(r.snap().drive.level).toBe('cruise');
      while (r.snap().coverLeft > 0) r.s.step(1);
      r.s.step(1);
      if (r.snap().drive.level !== 'cruise') { expect(r.snap().banner).toMatch(/^(Push|Burn)/); called++; }
      else r.seconds(30);
    }
    expect(called).toBe(1);
  }, 30_000);
});
