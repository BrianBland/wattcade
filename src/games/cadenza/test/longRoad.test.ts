import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MediaContext } from '../../../contracts';
import { synthTimeline } from '../../../media/synth/queue';
import { Announcements, trackCues } from '../sim/announcements';
import { buildTrack, type Track } from '../sim/track';
import { rideTimeline } from './fixtures';

/** The road is built again whenever 30 s of streamed music lands, mid-ride: the same road, for work that follows its length. */
const options = { difficulty: 'elite' as const, mode: 'mono' as const, seed: 1 };
/** `rounds` of break, build (a helix), drop (a launch, then a bank) and verse: 120 s each. */
const mix = (rounds: number) => rideTimeline(Array.from({ length: rounds }, (_, i) => i * 120).flatMap((t) => [[t, t + 25, 'break'], [t + 25, t + 45, 'build'], [t + 45, t + 70, 'drop'], [t + 70, t + 120, 'verse']] as Array<[number, number, 'break' | 'build' | 'drop' | 'verse']>));
afterEach(() => vi.restoreAllMocks());

describe('a long road', () => {
  it('banks, launches and tunnels exactly as before they were looked up by time', () => {
    // Fingerprints from main (c0511bee), where every sample went through every bank, launch and tunnel of the ride.
    const before: Record<number, string> = { 1: '3c8cc534ef10acf8d4d617a50735399d92fd80f6', 2: '7a54bd4de6a537799210f38dc93d3771fc3ad07d', 3: '6464f712a6c4321ef580f8c1d78359085cc937b3' };
    const tl = synthTimeline({ style: 'mixed', songs: 5, seed: 2, mix: 'automix' });
    for (const seed of [1, 2, 3]) {
      const t = buildTrack(tl, { ...options, seed });
      expect(t.stunts.filter((s) => s.kind === 'launch').length).toBeGreaterThan(3); expect(t.stunts.some((s) => s.kind === 'helix')).toBe(true); expect(t.tunnels.length).toBeGreaterThan(3);
      expect(createHash('sha1').update(t.roll).update(t.tunnel).digest('hex')).toBe(before[seed]);
    }
  });

  it('takes work in line with its length', () => {
    const work = (rounds: number) => { const tl = mix(rounds), spy = vi.spyOn(Math, 'max'); const t = buildTrack(tl, options), n = spy.mock.calls.length; spy.mockRestore(); expect(t.stunts.length).toBeGreaterThan(rounds); return n; };
    expect(work(24)).toBeLessThan(work(6) * 4.5);
  });

  it('keeps blocks out of every launch', () => {
    const tl = mix(6), onsets = Array.from({ length: 7200 }, (_, i) => ({ t: i / 10, s: 1, band: 0 as const })), t = buildTrack({ ...tl, onsets }, options);
    const launches = t.stunts.filter((s) => s.kind === 'launch'); expect(launches.length).toBeGreaterThan(3);
    const free = (x: number) => launches.some((l) => x > l.t0 - 0.6 && x < l.t1 + 0.3);
    // hits every 0.1 s, blocks at least 0.11 s apart: every other hit, starting again after each launch
    let last = -1; const want = onsets.map((o) => o.t).filter((x) => x > 2 && x < tl.durationS - 1 && !free(x) && x - last >= 0.11 && ((last = x), true));
    expect(t.blocks.map((b) => b.t)).toEqual(want);
  });
});

describe('cues of a long road', () => {
  const track = buildTrack({ ...mix(12), onsets: Array.from({ length: 5000 }, (_, i) => ({ t: 3 + i * 0.28, s: 0.6, band: (i % 3) as 0 | 1 | 2 })) }, options); // hits all the way
  const show = (t: Track, positions: number[]) => {
    const said: Array<{ id: string; t: number }> = [], a = new Announcements({ announce: (id: string, t: number) => { said.push({ id, t }); } } as unknown as MediaContext);
    a.setTrack(t, positions[0]); for (const p of positions) a.show(p); return { said, untilS: a.untilS };
  };
  it('come up in the order of the whole list, none missing, over steps and jumps', () => {
    const all = trackCues(track), steps = Array.from({ length: 900 }, (_, i) => i / 3);
    expect(show(track, steps).said).toEqual(all.filter((c) => c.t <= steps.at(-1)! + 10));
    for (const jump of [[0, 9, 400.5, 401, 1200], [777.7, 777.8]]) {
      const now = track.rideBlocks.find((b) => b.t0 < jump[0] && b.t1 > jump[0]); // the effort under way is named first
      const want = [...(now ? all.filter((c) => c.t === now.t0 && c.id.includes(':effort:')) : []), ...all.filter((c) => c.t >= jump[0] && c.t <= jump.at(-1)! + 10)], got = show(track, jump);
      expect(got.said).toEqual(want); expect(got.untilS).toBe(Math.max(...want.map((c) => c.t)) + 0.001);
    }
  });
  it('are named only as they come up', () => {
    let named = 0;
    const counted = { ...track, blocks: track.blocks.map((b) => Object.defineProperty({ ...b }, 'lane', { get: () => { named++; return b.lane; } })) };
    const { said } = show(counted, [100, 101]);
    expect(said.length).toBeGreaterThan(5); expect(named).toBeLessThan(track.blocks.length / 5);
  });
});
