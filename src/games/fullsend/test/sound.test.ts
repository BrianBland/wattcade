import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile, NullInput } from '../../../core';
import { module } from '../index';
import type { FullSendSnapshot } from '../sim/sim';
import { layerSwitchNow, MUSIC_BAR, soundBeds, soundCues, type Cue } from '../render/soundCues';

describe('sound cues', () => {
  it('a ride fires countdown ticks, GO, landings and medals, and nothing on the first frame', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'hook-responsive' }, simOpts: { tour: 'quick', autolean: true }, seed: 3 });
    const snap = () => (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    let prev: FullSendSnapshot | null = null;
    const seen = new Map<Cue, number>();
    expect(soundCues(null, snap())).toEqual([]);
    for (let i = 0; i < 30 * 60 * 9; i++) {
      s.step(1);
      const cur = snap();
      for (const c of soundCues(prev, cur)) seen.set(c, (seen.get(c) ?? 0) + 1);
      prev = cur;
    }
    for (const c of ['tick', 'go', 'land', 'perfect', 'medal', 'launch', 'arrive', 'smash'] as Cue[]) expect(seen.get(c) ?? 0, c).toBeGreaterThan(0);
    expect(seen.get('tick')! % 3).toBe(0);
    // the booster ramp is announced once per launch up a layer, never every frame it stays in view
    expect(seen.get('megaRamp') ?? 0).toBeGreaterThan(0);
    expect(seen.get('megaRamp')!).toBeLessThanOrEqual((seen.get('launch') ?? 0) + (seen.get('moonShot') ?? 0) + 2);
  });
  it('a landed flip, a new mega ramp and an opening glide each fire once', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, simOpts: { tour: 'quick' }, seed: 3 });
    s.step(30 * 30);
    const base = (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    const quiet = { ...base, flip: null, mega: null, gliding: false };
    expect(soundCues(quiet, quiet)).toEqual([]);
    expect(soundCues(quiet, { ...quiet, flip: { name: 'BACKFLIP', age: 0 } })).toContain('flip');
    expect(soundCues({ ...quiet, flip: { name: 'BACKFLIP', age: 2 } }, { ...quiet, flip: { name: 'BACKFLIP', age: 2.03 } })).not.toContain('flip');
    expect(soundCues({ ...quiet, flip: { name: 'BACKFLIP', age: 2 } }, { ...quiet, flip: { name: 'FRONTFLIP', age: 0 } })).toContain('flip');
    expect(soundCues(quiet, { ...quiet, mega: 500 })).toContain('megaRamp');
    expect(soundCues({ ...quiet, mega: 500 }, { ...quiet, mega: 500 })).not.toContain('megaRamp');
    expect(soundCues(quiet, { ...quiet, gliding: true })).toContain('glide');
    expect(soundCues({ ...quiet, gliding: true }, { ...quiet, gliding: true })).not.toContain('glide');
    // a plain crash is a crash; a leap hazard hit (crash + scorch on the same tick) sizzles instead
    expect(soundCues(quiet, { ...quiet, crashAt: 99 })).toContain('crash');
    const hit = soundCues(quiet, { ...quiet, crashAt: 99, scorchAt: 99 });
    expect(hit).toContain('scorch');
    expect(hit).not.toContain('crash');
  });
  it('beds: the rocket follows power, the wind speed, and the music follows the layer', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, simOpts: { tour: 'quick' }, seed: 3 });
    s.step(30 * 30);
    const b = soundBeds((s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot());
    expect(b.rocket).toBeGreaterThan(0.15);
    expect(b.wind).toBeGreaterThan(0);
    expect(b.music).toBe('ground');
    expect(b.musicLp).toBe(9000); // cruising: the bed is open
    const snap = (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    const easy = soundBeds({ ...snap, phase: 'effort', ftpFrac: 0.5 }).musicLp, hard = soundBeds({ ...snap, phase: 'effort', ftpFrac: 1.3 }).musicLp;
    expect(easy).toBeLessThan(hard);
    expect(hard).toBeLessThanOrEqual(9000);
    expect(easy).toBeGreaterThan(0);
  });
  it('music layers change on a bar line, a sprint on the half bar, the first layer at once', () => {
    expect(layerSwitchNow(5, null, 'ground')).toBe(true);
    expect(layerSwitchNow(MUSIC_BAR, 'ground', 'sky')).toBe(true);
    for (const st of [1, 3, 4, 7]) expect(layerSwitchNow(st, 'ground', 'sky'), String(st)).toBe(false);
    expect(layerSwitchNow(MUSIC_BAR / 2, 'ground', 'sprint')).toBe(true);
    expect(layerSwitchNow(MUSIC_BAR / 2, 'sprint', 'sprintGold')).toBe(false);
    expect(layerSwitchNow(2 * MUSIC_BAR, 'sprint', 'sprintGold')).toBe(true);
  });
});
