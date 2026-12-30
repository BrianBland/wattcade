// The deck: the fusion merge, the Rite hint and the sounds of souls and stakes (pure parts).
import { describe, expect, it } from 'vitest';
import { runesFor, type Reel } from '../sim/reel';
import type { Rune } from '../sim/types';
import { FUSE_MERGE_S, fusionOf, heldLook, reelLook } from '../render/reels';
import { riteOf } from '../render/hud';
import { stakesLine } from '../render/buildCard';
import { v4Voice } from '../render/audio';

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
  ...over,
});

describe('RIPCORD reels: fusion', () => {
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

describe('RIPCORD sounds', () => {
  it('voices every new souls and stakes effect, short and inside the mix', () => {
    for (const k of ['clang', 'hurt', 'heal', 'devour', 'thrall', 'fuse', 'death', 'respawn', 'blind-cleared', 'blind-failed', 'rite']) {
      const v = v4Voice(k, 1)!;
      expect(v, k).not.toBeNull();
      expect(v.notes.length, k).toBeGreaterThan(1);
      const len = Math.max(...v.notes.map((n) => (n.at ?? 0) + n.dur));
      expect(len, k).toBeLessThan(1.8);
      for (const n of v.notes) expect(n.vol, k).toBeLessThanOrEqual(0.3);
    }
    // The run-changing beats outrank the budget; chatter like a clang does not.
    for (const k of ['death', 'respawn', 'blind-cleared', 'blind-failed', 'fuse']) expect(v4Voice(k)!.priority, k).toBe(true);
    expect(v4Voice('clang')!.priority).toBe(false);
    expect(v4Voice('kill')).toBeNull();
  });
});

describe('RIPCORD Rite hint (render/hud.ts)', () => {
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
});

describe('RIPCORD ride card stakes line (render/buildCard.ts)', () => {
  it('counts runs, deaths and gates cleared', () => {
    expect(stakesLine({ runs: 3, deaths: 2, blinds: 1 })).toBe('Run 3  ·  2 deaths  ·  1 gate cleared');
    expect(stakesLine({ runs: 1, deaths: 0, blinds: 4 })).toBe('Run 1  ·  never hanged  ·  4 gates cleared');
  });
});

describe('RIPCORD fusions from the sim fx (respins start on the landing tick)', () => {
  const free = (index: number, at: number): Reel => reel({ id: 50 + index, index, kind: 'free', start: at, stop: at + 0.75 });
  const fx = (kind: string, at: number, power: number, soul?: string, rune?: string) => ({ id: power * 7 + at, at, travel: 0, x: 0.19, kind, power, soul, rune, weight: 0 });
  it('holds the freed window still while its soul leaves, never an ordinary reroll', () => {
    const at = 20;
    const spinning = reelLook({ t: at + 0.2, slots: ['Maw'], reels: [free(0, at)] } as never, 0);
    expect(spinning.spinning).toBe(true);
    expect(heldLook(spinning, true).spinning).toBe(false);
    const roll = reel({ start: at, stop: at + 1 });
    expect(heldLook(reelLook({ t: at + 0.2, reels: [roll] } as never, 0), true).spinning).toBe(true);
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
