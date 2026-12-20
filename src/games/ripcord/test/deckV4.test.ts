// v4 Deck: the opposite's dread while a reel crawls, burns and the fusion merge (render/reels.ts, pure parts).
import { describe, expect, it } from 'vitest';
import { passTimes, reelPos, runesFor, type Reel } from '../sim/reel';
import type { Rune } from '../sim/types';
import { BURN_S, DREAD_SPEED, FUSE_MERGE_S, burnsOf, dreadOf, fusionOf, reelLook } from '../render/reels';
import { haloDrive } from '../render/reelWorld';

const land = runesFor(0.9);
const reel = (over: Partial<Reel> = {}): Reel => ({
  id: 1,
  index: 0,
  kind: 'roll',
  start: 10,
  stop: 10.9,
  strip: Array.from({ length: land + 2 }, (_, k): Rune => (k % 2 ? 'Siren' : 'Blood')),
  land,
  stake: 0,
  decay: 3.2,
  ...over,
});

describe('RIPCORD v4 reels: dread, burn, fusion', () => {
  it('dreads only a readable opposite on the payline, and names the socket it would burn', () => {
    // A triple tease crawls a second: several runes pass slowly enough to read.
    const L = runesFor(1.8, 3);
    const r = reel({ stake: 3, match: 'Blood', stop: 11.8, land: L, strip: Array.from({ length: L + 2 }, (_, k): Rune => (k % 2 ? 'Siren' : 'Blood')) });
    // Sockets: 0 spins; 1 holds Maw (Siren's opposite), 2 Blood (no opposite of Siren/Blood here... Volt would be), 3 Volt.
    const slots: Rune[] = ['Blood', 'Maw', 'Blood', 'Volt'];
    let siren = 0,
      blood = 0;
    const slow = passTimes(r).filter((t) => t < r.stop && Math.abs(reelLook({ t, reels: [r] }, 0).speed) < DREAD_SPEED);
    for (const t of slow) {
      const s = { t, reels: [r, null, null, null], slots };
      const d = dreadOf(s, 0);
      const rune = r.strip[Math.round(reelPos(r, t))];
      if (rune === 'Siren') {
        siren++;
        expect(d?.threatened).toEqual([1]); // Siren would take Maw
      } else if (rune === 'Blood') {
        blood++;
        expect(d?.threatened).toEqual([3]); // Blood would take Volt
      }
      expect(d!.k).toBeGreaterThan(0.3);
    }
    expect(siren + blood).toBeGreaterThanOrEqual(2);
    // In the blur (fast) no dread; with no opposite held, none either (positive cases above).
    expect(dreadOf({ t: r.start + 0.12, reels: [r, null, null, null], slots }, 0)).toBeNull();
    const calm = slow.at(-1)!;
    expect(dreadOf({ t: calm, reels: [r, null, null, null], slots: ['Blood', 'Blood', 'Blood', 'Blood'] }, 0)).toBeNull();
    // Compounds are stable: they never burn.
    expect(dreadOf({ t: calm, reels: [r, null, null, null], slots: ['Blood', 'Frenzy', 'Grinder', 'Banshee'] }, 0)).toBeNull();
    // The halo shows the danger.
    const at = slow.at(-1)!;
    expect(haloDrive({ t: at, reels: [r, null, null, null], slots }, 1).tint?.c[0]).toBeGreaterThan(200);
  });

  it('plays a burn on both sockets for BURN_S after the landing', () => {
    const r = reel({ burn: { with: 2 } });
    expect(burnsOf({ t: r.stop - 0.01, reels: [r] })).toEqual([]);
    const b = burnsOf({ t: r.stop + 0.1, reels: [r] });
    expect(b).toEqual([{ index: 0, with: 2, age: expect.closeTo(0.1, 6), rune: r.strip[r.land] }]);
    expect(burnsOf({ t: r.stop + BURN_S + 0.01, reels: [r] })).toEqual([]);
  });

  it('flies the freed soul into the compound socket, then shows the compound', () => {
    // Socket 0 landed Maw beside socket 2's Blood: they fuse into Frenzy in socket 2, socket 0 spins free.
    const r = reel({ strip: [...reel().strip.slice(0, land), 'Maw', 'Volt'], fuse: { into: 'Frenzy', freed: 0 } });
    const slots: Rune[] = ['Volt', 'Siren', 'Frenzy', 'Siren'];
    const f = fusionOf({ t: r.stop + 0.05, reels: [r], slots })!;
    expect(f).toMatchObject({ into: 'Frenzy', keep: 2, freed: 0, flying: 'Maw', stays: 'Blood' });
    expect(f.age).toBeLessThan(FUSE_MERGE_S);
    // The other way round: the landing socket keeps the compound and the neighbour's soul flies in.
    const r2 = reel({ index: 1, strip: [...reel().strip.slice(0, land), 'Volt', 'Volt'], fuse: { into: 'Feedback', freed: 3 } });
    const f2 = fusionOf({ t: r2.stop + 0.3, reels: [null, r2], slots: ['Maw', 'Feedback', 'Maw', 'Maw'] })!;
    expect(f2).toMatchObject({ keep: 1, freed: 3, flying: 'Siren', stays: 'Volt' });
    expect(fusionOf({ t: r2.stop + 2, reels: [null, r2], slots })).toBeNull();
  });
});

describe('RIPCORD v4 sounds', () => {
  it('voices every new souls and stakes effect, short and inside the mix', async () => {
    const { v4Voice } = await import('../render/audio');
    for (const k of ['clang', 'hurt', 'heal', 'devour', 'thrall', 'burn', 'fuse', 'death', 'respawn', 'blind-cleared', 'blind-failed', 'rite']) {
      const v = v4Voice(k, 1)!;
      expect(v, k).not.toBeNull();
      expect(v.notes.length, k).toBeGreaterThan(1);
      const len = Math.max(...v.notes.map((n) => (n.at ?? 0) + n.dur));
      expect(len, k).toBeLessThan(1.8);
      for (const n of v.notes) expect(n.vol, k).toBeLessThanOrEqual(0.3);
    }
    // The run-changing beats outrank the budget; chatter like a clang does not.
    for (const k of ['death', 'respawn', 'blind-cleared', 'blind-failed', 'burn', 'fuse']) expect(v4Voice(k)!.priority, k).toBe(true);
    expect(v4Voice('clang')!.priority).toBe(false);
    expect(v4Voice('kill')).toBeNull();
  });
});
