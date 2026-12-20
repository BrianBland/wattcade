import { describe, expect, it } from 'vitest';
import { TEMPLE_ANIM, templePose, templeSlamReach, templeStateOf, type TempleAnim, type TempleLook } from './temple';
import { farAnim } from './templeFar';

const look = (anim: TempleAnim, s: number, o: Partial<TempleLook> = {}): TempleLook => ({ layers: 0, max: 6, anim, s, facing: -1, t: s, ...o });

describe('the War Temple rig (v6)', () => {
  it('picks its damage state by layers stripped, never healing as more go', () => {
    expect(templeStateOf(0, 6)).toBe(1);
    expect(templeStateOf(5, 6)).toBe(5);
    expect(templeStateOf(0, 0)).toBe(1);
    const s = Array.from({ length: 8 }, (_, i) => templeStateOf(i, 7));
    expect(s).toEqual([...s].sort((a, b) => a - b));
    expect(new Set(s).size).toBe(5); // all five states show up over a ride
  });

  it('walks with its legs scissoring and its feet planted', () => {
    const a = templePose(look('walk', 0, { gait: 0.25 })),
      b = templePose(look('walk', 0, { gait: 0.75 }));
    expect(a.front).toBeLessThan(-0.1); // front foot forward
    expect(a.back).toBeGreaterThan(0.1);
    expect(b.front).toBeGreaterThan(0.1); // and the other way half a cycle on
    expect(a.rise).toBeLessThan(0); // the hips drop as the legs spread
  });

  it('winds up (rears, lifts its front leg, eyes heat) then stamps it down in the slam', () => {
    const rest = templePose(look('stand', 0));
    const wind = templePose(look('windup', TEMPLE_ANIM.windup - 0.01));
    expect(wind.front).toBeLessThan(-0.5);
    expect(wind.tilt).toBeLessThan(0); // rears back
    expect(wind.glow).toBeGreaterThan(rest.glow + 0.4);
    expect(wind.tremble).toBe(1);
    const contact = templePose(look('slam', 0.1));
    expect(contact.front).toBeGreaterThan(wind.front + 0.3); // the leg came down
    expect(contact.sq).toBeGreaterThan(0.05); // and the squash rings out
    expect(contact.tilt).toBeGreaterThan(0); // lurching forward into it
    expect(templePose(look('slam', TEMPLE_ANIM.slam)).front).toBeCloseTo(0, 2); // settled
    expect(templeSlamReach(1).wave).toBeGreaterThan(templeSlamReach(1).foot);
  });

  it('recoils away and breaks with a jolt, both settling', () => {
    const r = templePose(look('recoil', 0.05));
    expect(r.tilt).toBeLessThan(-0.05);
    expect(r.dx).toBeLessThan(0);
    expect(Math.abs(templePose(look('recoil', TEMPLE_ANIM.recoil)).tilt)).toBeLessThan(0.01);
    expect(templePose(look('break', 0.05)).shake).not.toBe(0);
    expect(templePose(look('break', 0.6)).shake).toBe(0);
  });

  it('falls: shudders, buckles, topples about its feet and lies still', () => {
    expect(templePose(look('fall', 0.2)).rot).toBe(0);
    expect(templePose(look('fall', 0.2)).shake).not.toBe(0);
    const buckle = templePose(look('fall', TEMPLE_ANIM.fallBuckle - 0.01));
    expect(buckle.back).toBeGreaterThan(0.3);
    expect(buckle.rise).toBeLessThan(-0.05);
    const mid = templePose(look('fall', (TEMPLE_ANIM.fallBuckle + TEMPLE_ANIM.fallImpact) / 2)).rot;
    expect(mid).toBeGreaterThan(0.1);
    expect(mid).toBeLessThan(1);
    const down = templePose(look('fall', TEMPLE_ANIM.fall + 2));
    expect(down.rot).toBeGreaterThan(1.4);
    expect(down.shake).toBe(0);
    expect(down.glow).toBe(0); // its eyes are out
  });

  it('limps on its cracked front leg, listing forward', () => {
    const step = templePose(look('limp', TEMPLE_ANIM.limpStep * 0.2));
    expect(step.tilt).toBeGreaterThan(0.08);
    expect(step.rise).toBeLessThan(-0.02);
    expect(templePose(look('limp', TEMPLE_ANIM.limpStep * 0.7)).rise).toBeCloseTo(0, 6);
  });

  it('honours motion off: no shake or tremble, the poses still play', () => {
    const w = templePose(look('windup', TEMPLE_ANIM.windup - 0.01, { motion: 0 }));
    expect(w.tremble).toBe(0);
    expect(w.front).toBeLessThan(-0.5);
    const s = templePose(look('slam', 0.1, { motion: 0 }));
    expect(s.shake).toBe(0);
    expect(templePose(look('slam', 0.1)).shake).not.toBe(0); // baseline
  });

  it('kneeling states lurch with the whole body (no legs to swing)', () => {
    const k = templePose(look('windup', TEMPLE_ANIM.windup - 0.01, { state: 4 }));
    expect(k.front).toBe(0);
    expect(k.rise).toBeGreaterThan(0.05);
    expect(templePose(look('walk', 0, { state: 5, gait: 0.25 })).tilt).toBeGreaterThan(0.03);
  });

  it('plays the skyline endings on the same rig', () => {
    expect(farAnim(null, -1)).toBe('walk');
    expect(farAnim('fallen', -0.5)).toBe('walk');
    expect(farAnim('fallen', 1)).toBe('fall');
    expect(farAnim('crippled', 1)).toBe('limp');
    expect(farAnim('whole', 1)).toBe('strideOff');
  });
});
