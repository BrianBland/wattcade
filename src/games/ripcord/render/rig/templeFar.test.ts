import { describe, expect, it } from 'vitest';
import { FAR_ENDING_S, farFoot, farPose, farShows, farState } from './templeFar';

describe('the War Temple on the horizon (v5b stakes)', () => {
  it('cracks, kneels and bares its heart as its layers are stripped', () => {
    expect(farState(0, 6)).toBe(1);
    expect(farState(1, 6)).toBe(2);
    expect(farState(2, 6)).toBe(3);
    expect(farState(4, 6)).toBe(4); // 60 %: crippled, kneeling
    expect(farState(5, 6)).toBe(5); // only its heart left
    expect(farState(0, 0)).toBe(1);
    const states = Array.from({ length: 8 }, (_, i) => farState(i, 7));
    expect(states).toEqual([...states].sort((a, b) => a - b));
  });

  it('plays each ending: falls behind the roofs, limps off, walks away into the haze', () => {
    const walk = farPose(null, -1, 3);
    expect(walk).toMatchObject({ dx: 0, sink: 0, tilt: 0, scale: 1, alpha: 1 });
    const fallen = farPose('fallen', FAR_ENDING_S.fallen * 0.9, 0);
    expect(fallen.tilt).toBeGreaterThan(0.8);
    expect(fallen.sink).toBeGreaterThan(0.6);
    const limp = farPose('crippled', FAR_ENDING_S.crippled * 0.6, 0);
    expect(limp.dx).toBeGreaterThan(0.8);
    expect(limp.tilt).toBeGreaterThan(0);
    const whole = farPose('whole', FAR_ENDING_S.whole * 0.6, 0);
    expect(whole.dx).toBeGreaterThan(0.6);
    expect(whole.scale).toBeLessThan(0.8);
    for (const e of ['fallen', 'crippled', 'whole'] as const) expect(farPose(e, FAR_ENDING_S[e], 0).alpha).toBeLessThan(0.05);
  });

  it('holds still with motion off except for the ending itself', () => {
    expect(farPose(null, -1, 0.2, 0).bob).toBe(0);
    expect(farPose('fallen', 0.3, 0, 0).shake).toBe(0);
    expect(farPose('fallen', 0.3, 0, 1).shake).not.toBe(0);
    expect(farPose('fallen', 3, 0, 0).tilt).toBeGreaterThan(0); // the fall still plays (no shake, no bob)
  });

  it('hides while the War Temple fights in person and once its beat is over', () => {
    expect(farShows(false, null, -1)).toBe(true);
    expect(farShows(true, null, -1)).toBe(false);
    expect(farShows(false, 'whole', 1)).toBe(true);
    expect(farShows(false, 'whole', FAR_ENDING_S.whole + 0.1)).toBe(false);
  });

  it('stands on the skyline, then among the dawn city streets for its ending', () => {
    const ph = 240,
      horizon = 100,
      ground = 180;
    // On the skyline its feet are behind the mid city (never hanging over the horizon), above the dawn city's streets.
    const far = farFoot(horizon, ground, ph, false);
    expect(far).toBeGreaterThan(horizon);
    expect(far).toBeLessThan(farFoot(horizon, ground, ph, true));
    const near = farFoot(horizon, ground, ph, true);
    expect(near).toBeGreaterThan(horizon);
    expect(near).toBeLessThan(ground);
  });
});
