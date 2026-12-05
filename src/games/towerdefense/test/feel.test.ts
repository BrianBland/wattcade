// Game-feel helpers: frame report, 3D shake, sound bus and the coach.
import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import { FrameStats, reportLine } from '../render/frameStats';
import { shakeOffset, SHAKE_PX_PER_UNIT, SHAKE_ROLL } from '../render3d/shake';
import { streakLook, STREAK_ON, STREAK_WARN } from '../render3d/telegraphLook';
import { jitterPitch, pickVoices, SfxBus, JITTER, type SfxReq } from '../render/sfxBus';
import { Coach, LEARN_AFTER, WRONG_S, SHOW_S, type Learned } from '../render/coach';
import type { TdSnapshot } from '../sim/types';

describe('frame report', () => {
  it('reports percentiles, 1% lows, long frames and fps by block', () => {
    const f = new FrameStats();
    for (let i = 0; i < 990; i++) f.add(16.6);
    for (let i = 0; i < 10; i++) f.add(60);
    f.add(5000); // a background tab: not a frame
    f.mark('tower: tesla', 40, 3); f.mark('aliens: skitter', 120, 9);
    const r = f.report();
    expect(r.frames).toBe(1000);
    expect(r.p50).toBeCloseTo(17, 0);
    expect(r.p99).toBeGreaterThan(16); expect(r.long).toBe(10); expect(r.worst).toBe(60);
    expect(r.hitches[0].what).toBe('aliens: skitter');
    expect(reportLine(r)).toMatch(/fps avg · 1% low \d+ fps/);
  });
  it('shows a hot device fading block by block', () => {
    const f = new FrameStats();
    for (let i = 0; i < 18000; i++) f.add(16.67); // 5 min at 60
    for (let i = 0; i < 9000; i++) f.add(33.3);   // 5 min at 30
    expect(f.report().blocks.map(Math.round)).toEqual([60, 30]);
  });
});

describe('3D shake', () => {
  it('is still at no trauma and grows with trauma squared, within its bound', () => {
    expect(shakeOffset(0, 1.2, 9)).toEqual({ x: 0, y: 0, roll: 0 });
    let big = 0, small = 0;
    for (let t = 0; t < 2; t += 0.01) { big = Math.max(big, Math.abs(shakeOffset(1, t, 9).x)); small = Math.max(small, Math.abs(shakeOffset(0.5, t, 9).x)); }
    expect(big).toBeLessThanOrEqual(SHAKE_PX_PER_UNIT * 9 + 1e-9);
    expect(small / big).toBeCloseTo(0.25, 1);
    for (let t = 0; t < 2; t += 0.05) expect(Math.abs(shakeOffset(1, t, 9).roll)).toBeLessThanOrEqual(SHAKE_ROLL + 1e-9);
  });
  it('moves smoothly (no frame-to-frame jumps a 60 Hz random walk would make)', () => {
    for (let t = 0; t < 1; t += 1 / 60) expect(Math.abs(shakeOffset(1, t + 1 / 60, 9).x - shakeOffset(1, t, 9).x)).toBeLessThan(SHAKE_PX_PER_UNIT * 9 * 0.9);
  });
});

describe('charge streak', () => {
  it('pulses while announced, burns steady and longer while charging', () => {
    expect(streakLook(null, 1).alpha).toBe(0);
    const warn = [0, 0.05, 0.1, 0.15].map((t) => streakLook('warn', t).alpha);
    expect(Math.max(...warn) - Math.min(...warn)).toBeGreaterThan(0.15);
    expect(streakLook('warn', 0).len).toBe(STREAK_WARN);
    expect(streakLook('on', 0)).toMatchObject({ alpha: 0.75, len: STREAK_ON });
  });
});

describe('sound bus', () => {
  const req = (name: SfxReq['name'], prio: number, order: number, vol?: number): SfxReq => ({ name, prio, order, vol });
  it('plays the most important first, one per name, at most four', () => {
    const got = pickVoices([req('shoot', 2, 0), req('shoot', 2, 1, 0.9), req('teslaCrack', 4, 2), req('chitinCrunch', 3, 3), req('explode', 5, 4), req('bossDie', 9, 5), req('mortarThump', 5, 6)]);
    expect(got.map((r) => r.name)).toEqual(['bossDie', 'explode', 'mortarThump', 'teslaCrack']);
  });
  it('varies combat sounds a little and keeps stings and UI exact', () => {
    expect(jitterPitch('uiSelect', 1, 0)).toBe(1);
    expect(jitterPitch('bossDie', 1, 1)).toBe(1);
    expect(jitterPitch('chitinCrunch', 1, 0)).toBeCloseTo(1 - JITTER);
    expect(jitterPitch('chitinCrunch', 0.8, 1)).toBeCloseTo(0.8 * (1 + JITTER));
  });
  it('flushes once per frame', () => {
    const out: string[] = [], bus = new SfxBus((n) => out.push(n), () => 0.5);
    bus.want('shoot'); bus.want('rail'); bus.flush(); bus.flush();
    expect(out.sort()).toEqual(['rail', 'shoot']);
  });
});

describe('coach', () => {
  const ride = () => createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 7, simOpts: { skipGarage: true } });
  const memory = (l: Learned = {}) => { let kept = { ...l }; return { load: () => ({ ...kept }), save: (x: Learned) => { kept = { ...x }; } }; };
  it('names an introduced alien and its counter', () => {
    const session = ride(); session.step(30 * 5);
    const s = session.sim.snapshot() as TdSnapshot;
    const tip = new Coach(memory()).tip(s, { kind: 'brute', element: 'red' });
    expect(tip).toMatchObject({ title: 'Warrior' });
    expect(tip!.target).toContain('Fireball');
  });
  it('prompts the counter weapon after a few wrong seconds, and stops once the colour is learned', () => {
    const session = ride();
    session.step(30 * 40);
    const s0 = session.sim.snapshot() as TdSnapshot;
    const wrongWeapon = s0.brood.weapon === 'gatling' ? 'rail' : 'gatling';
    const at = (t: number): TdSnapshot => ({ ...s0, t, lull: 0, weapon: wrongWeapon, swapLeft: 0, workshop: null, brood: { ...s0.brood, countdownS: 0 }, flow: s0.flow && { ...s0.flow, stage: 'build' } });
    const c = new Coach(memory());
    expect(c.tip(at(100))).toBeNull();
    expect(c.tip(at(100 + WRONG_S + 0.1))?.key).toBe(`counter:${s0.brood.color}`);
    expect(c.tip(at(100 + WRONG_S + SHOW_S + 1))).toBeNull(); // shown long enough: rests
    const learned = new Coach(memory({ [s0.brood.color]: LEARN_AFTER }));
    learned.tip(at(100)); expect(learned.tip(at(100 + WRONG_S + 1))).toBeNull();
  });
  it('counts a mounted counter once per ride', () => {
    const session = ride(); session.step(30 * 40);
    const s0 = session.sim.snapshot() as TdSnapshot, store = memory(), c = new Coach(store);
    const right = { ...s0, lull: 0, weapon: s0.brood.weapon, swapLeft: 0, workshop: null, brood: { ...s0.brood, countdownS: 0 } };
    c.tip(right); c.tip({ ...right, t: right.t + 1 });
    expect(store.load()[s0.brood.color]).toBe(1);
  });
});
