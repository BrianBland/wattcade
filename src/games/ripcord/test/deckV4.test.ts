// v4 Deck: the opposite's dread while a reel crawls, burns and the fusion merge (render/reels.ts, pure parts).
import { describe, expect, it } from 'vitest';
import { passTimes, reelPos, runesFor, type Reel } from '../sim/reel';
import type { Rune } from '../sim/types';
import { BURN_S, DREAD_SPEED, FUSE_MERGE_S, burnsOf, dreadOf, fusionOf, heldLook, reelLook } from '../render/reels';
import { haloDrive } from '../render/reelWorld';
import { riteChips, riteOf } from '../render/hud';
import { layout } from '../render/layout';
import { stakesLine } from '../render/buildCard';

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

describe('RIPCORD v4 Rite hint (render/hud.ts)', () => {
  const schism = { id: 'rite:schism', name: 'Schism', kind: 'rite', recipe: ['Maw', 'Siren', 'Maw'] as Rune[] };
  const fusion = { id: 'tome:frenzy', name: 'Tome of Frenzy', kind: 'fusion', teaches: 'Frenzy' };
  it('names no Rite without a Rite tome', () => {
    expect(riteOf({ slots: ['Maw', 'Siren', 'Maw', 'Blood'], tomes: [fusion], rite: null } as never)).toBeNull();
  });
  it('rings the sockets clockwise from where a ready recipe starts', () => {
    // RING is Y(0) → A(2) → B(3) → Z(1). Maw at A, Siren at B, Maw at Z: the recipe starts at A.
    const slots: Rune[] = ['Volt', 'Maw', 'Maw', 'Siren'];
    const hint = riteOf({ slots, tomes: [fusion, schism], rite: { id: schism.id, name: schism.name, recipe: schism.recipe } } as never)!;
    expect(hint.ready).toBe(true);
    expect(hint.sockets).toEqual([2, 3, 1]);
    expect(hint.lit).toEqual([true, true, true]);
  });
  it('shows a held recipe with the sigils that already sit lit, best start first', () => {
    const slots: Rune[] = ['Maw', 'Blood', 'Volt', 'Maw'];
    const hint = riteOf({ slots, tomes: [schism], rite: null } as never)!;
    expect(hint.ready).toBe(false);
    // Best placement keeps two of three: Maw at B(3) … Maw at Y(0) with Z(1) wanting Siren.
    expect(hint.lit.filter(Boolean)).toHaveLength(2);
    expect(hint.sockets.map((i) => slots[i] === hint.recipe[hint.sockets.indexOf(i)])).toEqual(hint.lit);
  });
  for (const [w, h] of [
    [1180, 820],
    [820, 1180],
  ] as const) {
    it(`fits the recipe chips inside the cast label at ${w}×${h}, clear of the medallion`, () => {
      const l = layout(w, h, { top: 0, right: 0, bottom: 0, left: 0 });
      const t = l.castLabel;
      const hint = { id: 'rite:schism', name: 'Schism', recipe: schism.recipe, ready: false, sockets: [0, 2, 3], lit: [true, false, true] };
      const { rects } = riteChips(l, hint);
      expect(rects).toHaveLength(3);
      for (const r of rects) {
        expect(r.x).toBeGreaterThanOrEqual(t.x);
        expect(r.x + r.w).toBeLessThanOrEqual(t.x + t.w + 0.01);
        expect(r.y).toBeGreaterThanOrEqual(t.y + 22); // below the Rite's name
        expect(r.y + r.h).toBeLessThanOrEqual(t.y + t.h);
        expect(r.x + r.w).toBeLessThanOrEqual(l.cast.x);
        expect(r.w * l.scale).toBeGreaterThanOrEqual(24); // a sigil chip reads at ≥ 24 CSS px
      }
      // Portrait gives the row to "R casts it" once the recipe sits; landscape keeps the chips.
      expect(riteChips(l, { ...hint, ready: true }).rects).toHaveLength(t.h >= 70 ? 3 : 0);
    });
  }
});

describe('RIPCORD v4 ride card stakes line (render/buildCard.ts)', () => {
  it('counts runs, deaths and blinds cleared, and hides without stakes', () => {
    expect(stakesLine({ runs: 3, deaths: 2, blinds: 1 })).toBe('Run 3  ·  2 deaths  ·  1 blind cleared');
    expect(stakesLine({ runs: 1, deaths: 0, blinds: 4 })).toBe('Run 1  ·  never hanged  ·  4 blinds cleared');
    expect(stakesLine({})).toBe('');
  });
});

describe('RIPCORD v4 burns and fusions from the sim fx (respins start on the landing tick)', () => {
  const free = (index: number, at: number): Reel => reel({ id: 50 + index, index, kind: 'free', start: at, stop: at + 0.75 });
  const fx = (kind: string, at: number, power: number, soul?: string, rune?: string) => ({ id: power * 7 + at, at, travel: 0, x: 0.19, kind, power, soul, rune, weight: 0 });
  it('reads a burn off its fx and the two free respins, and holds those windows still while it plays', () => {
    const at = 20;
    // Socket 2 landed Blood and burnt the Volt held in socket 1; both respin free from `at`.
    const s = { t: at + 0.2, slots: ['Maw', 'Volt', 'Blood', 'Siren'] as Rune[], reels: [null, free(1, at), free(2, at), null], fx: [fx('roll', at, 3, 'Blood'), fx('burn', at, 3, 'Blood', 'Volt')] };
    const [b] = burnsOf(s as never);
    expect(b).toMatchObject({ index: 2, with: 1, rune: 'Blood', other: 'Volt' });
    expect(b.age).toBeCloseTo(0.2, 5);
    const spinning = reelLook(s as never, 1);
    expect(spinning.spinning).toBe(true);
    expect(heldLook(spinning, true).spinning).toBe(false);
    // Baseline: an ordinary reroll (not a free respin) is never held.
    const roll = reel({ start: at, stop: at + 1 });
    expect(heldLook(reelLook({ t: at + 0.2, reels: [roll] } as never, 0), true).spinning).toBe(true);
    // Past BURN_S it is over.
    expect(burnsOf({ ...s, t: at + BURN_S + 0.01 } as never)).toEqual([]);
  });
  it('reads a fusion whose landing socket is the freed one (its reel is already the respin)', () => {
    const at = 30;
    // Socket 0 landed Siren beside Blood in socket 2 (learned Banshee): socket 2 becomes Banshee, socket 0 respins free.
    const s = { t: at + 0.1, slots: ['Siren', 'Maw', 'Banshee', 'Volt'] as Rune[], reels: [free(0, at), null, null, null], fx: [fx('roll', at, 1, 'Siren'), fx('fuse', at, 1, 'Blood', 'Banshee')] };
    const f = fusionOf(s as never)!;
    expect(f).toMatchObject({ index: 0, freed: 0, keep: 2, into: 'Banshee', flying: 'Siren', stays: 'Blood' });
    expect(fusionOf({ ...s, fx: [] } as never)).toBeNull();
  });
});
