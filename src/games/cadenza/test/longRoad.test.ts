import { describe, expect, it, vi } from 'vitest';
import { buildTrack } from '../sim/track';
import { rideTimeline } from './fixtures';

/** The road is built again whenever 30 s of streamed music lands, mid-ride, so its cost may only follow its length. */
const options = { difficulty: 'elite' as const, mode: 'mono' as const, seed: 1 };
/** `rounds` of break, build (a helix), drop (a launch, then a bank) and verse: 120 s each. */
const mix = (rounds: number) => rideTimeline(Array.from({ length: rounds }, (_, i) => i * 120).flatMap((t) => [[t, t + 25, 'break'], [t + 25, t + 45, 'build'], [t + 45, t + 70, 'drop'], [t + 70, t + 120, 'verse']] as Array<[number, number, 'break' | 'build' | 'drop' | 'verse']>));

describe('a long road', () => {
  it('takes work in line with its length', () => {
    const work = (rounds: number) => { const tl = mix(rounds), spy = vi.spyOn(Math, 'max'); const t = buildTrack(tl, options), n = spy.mock.calls.length; spy.mockRestore(); expect(t.stunts.length).toBeGreaterThan(rounds); return n; };
    expect(work(24)).toBeLessThan(work(6) * 4.5);
  });

  it('is under a roof exactly where it has a tunnel', () => {
    const t = buildTrack(mix(12), options); expect(t.tunnels.length).toBeGreaterThan(10);
    expect(Array.from(t.tunnel)).toEqual(Array.from(t.tunnel, (_, i) => (t.tunnels.some((x) => i / t.hz >= x.t0 && i / t.hz < x.t1) ? 1 : 0)));
  });
});
