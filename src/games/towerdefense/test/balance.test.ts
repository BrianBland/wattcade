import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, SCRIPTS, testProfile } from '../../../core';
import { module } from '../index';
import type { TdSnapshot } from '../sim/types';

describe('balance comparisons', () => {
  it('a trough calls for tier II, the next build for more; the trainer stays the rider\'s gearbox', () => {
    for (const seed of [1, 2]) {
      const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), seed,
        fake: { script: 'z2' }, simOpts: { autopilot: true, baseHp: 1000 } });
      for (const [key, value] of Object.entries({ segmentS: 15, troughS: 15, spawnTailS: 2, bossPeakMaxS: 40, firstLullS: 12 })) {
        s.tuning.set(`towerdefense.${key}`, value);
      }
      const snap = () => s.sim.snapshot() as TdSnapshot;
      const effect = () => s.mixer.debug().activeEffects.find(e => e.id === 'weapon')!;
      for (let second = 0; second < 180 && snap().wave < 5; second++) s.step(30);
      expect(snap().wave).toBe(5);
      expect(snap().brood.mode).toBe('resistance');
      expect(snap().brood.cue).toContain('ride easy · tier II');
      expect(snap().suggestedTier).toBe(2);
      expect(snap().flow?.stage).toBe('trough');
      expect(snap().lull).toBe(0);
      expect(effect().mode).toBe('resistance');
      for (let second = 0; second < 60 && snap().wave < 6; second++) s.step(30);
      expect(snap().wave).toBe(6);
      expect(snap().lull).toBe(0);
      expect(snap().suggestedTier).toBeGreaterThanOrEqual(3);
      expect(effect().mode).toBe('resistance');
    }
  });
  it('arms the turret for a rider holding the trough target with a Fireball or Railgun mounted', () => {
    // Rides exactly the published trainer target: tier II's rated power in a trough, never the peak's demand.
    SCRIPTS['td-test-on-target'] = { ...SCRIPTS['target-follow'], name: 'td-test-on-target',
      powerFtp: (_t, e) => Number((e.hooks as { powerFtp?: number } | undefined)?.powerFtp ?? 0.65) };
    const weapons = new Set<string>();
    try {
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), seed,
          fake: { script: 'td-test-on-target' }, simOpts: { autopilot: true, baseHp: 1000 } });
        for (const [key, value] of Object.entries({ segmentS: 15, troughS: 40, spawnTailS: 2, bossPeakMaxS: 40, firstLullS: 12 })) {
          s.tuning.set(`towerdefense.${key}`, value);
        }
        const snap = () => s.sim.snapshot() as TdSnapshot;
        for (let second = 0; second < 300 && !(snap().wave === 5 && snap().lull <= 0); second++) s.step(30);
        expect(snap().set.role).toBe('easy');
        if (snap().weapon === 'gatling') continue;
        weapons.add(snap().weapon);
        expect(snap().hooks.powerFtp).toBeCloseTo(0.6); // tier II's rated power
        const before = Number(s.sim.summary().turretDamage);
        s.step(30 * 30);
        expect(Number(s.sim.summary().turretDamage)).toBeGreaterThan(before);
        if (weapons.size === 2) break;
      }
    } finally { delete SCRIPTS['td-test-on-target']; }
    expect(weapons.size).toBeGreaterThan(0);
  });
  it('keeps broods and forecast packs identical when combat damage and ignition change', () => {
    const plan = (damage: number, ignition: number) => {
      const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), seed: 17,
        fake: { script: 'z2' }, simOpts: { autopilot: true, baseHp: 1000 } });
      s.tuning.set('towerdefense.towerDamageMult', damage);
      s.tuning.set('towerdefense.ignitionChance', ignition);
      const out: unknown[] = [];
      let wave = 0;
      for (let second = 0; second < 16 * 60; second++) {
        s.step(30);
        const field = s.sim.snapshot() as TdSnapshot;
        if (field.wave !== wave) {
          wave = field.wave;
          out.push({ wave, forecast: field.forecast }); // brood.color follows the mounted weapon now (a combat choice); the plan is in the forecast
        }
      }
      expect(s.sim.summary().runsFallen).toBe(0);
      return { out, damage: Number(s.sim.summary().towerDamage) };
    };
    const weak = plan(0.5, 0), strong = plan(2, 1);
    const common = Math.min(weak.out.length, strong.out.length);
    expect(common).toBeGreaterThanOrEqual(5);
    expect(strong.damage).not.toBe(weak.damage);
    expect(strong.out.slice(0, common)).toEqual(weak.out.slice(0, common));
  });
});
