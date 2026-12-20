import { describe, expect, it } from 'vitest';
import { ASPECTS, CATALOG, LEAVE, LEGENDARIES, MUTATIONS, RELICS, SOULS, cardAt, cardDef } from '../sim/cards';

describe('RIPCORD card catalog', () => {
  it('ships 12 aspects (3 per family), 14 relics (2 teach a fusion), 8 legendaries and the thinning mutations', () => {
    expect(ASPECTS).toHaveLength(12);
    for (const soul of SOULS) expect(ASPECTS.filter((a) => a.family === soul)).toHaveLength(3);
    expect(RELICS).toHaveLength(14);
    expect(RELICS.filter((r) => r.teaches).map((r) => r.teaches)).toEqual(['Feedback', 'Grinder']);
    expect(LEGENDARIES).toHaveLength(8);
    for (const verb of ['exorcise', 'consecrate', 'twin'])
      expect(MUTATIONS.filter((m) => m.id.startsWith(verb + ':'))).toHaveLength(4);
    for (const legacy of ['Kennel', 'Copper', 'Spawn', 'Fangs', 'Conductor', 'Broodmother', 'Mimic jaw', 'Thunder god', 'Supercell', 'Speaker stack', 'Dynamo', 'Red tide'])
      expect(MUTATIONS.some((m) => m.name === legacy)).toBe(true);
  });
  it('has unique ids, icons, rarities and card lines of at most 28 characters', () => {
    const ids = CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const def of [...CATALOG, LEAVE]) {
      expect(cardDef(def.id)).toBe(def);
      expect(def.icon).toMatch(/^[a-z-]+$/);
      expect(def.name.length).toBeGreaterThan(0);
      expect(def.weight).toBeGreaterThanOrEqual(0);
      for (const line of def.lines ?? [def.short]) expect(line.length, line).toBeLessThanOrEqual(28);
      expect([0, 1, 2, 3]).toContain(def.rarity);
    }
    for (const a of ASPECTS) {
      expect(a.lines).toHaveLength(3);
      expect([0, 1, 2].map((lv) => cardAt(a, lv).rarity)).toEqual([0, 1, 2]);
      expect(cardAt(a, 2).name).toBe(a.name + ' III');
    }
    expect(LEGENDARIES.every((l) => l.rarity === 3)).toBe(true);
  });
  it('gates the Hubcap Halo behind the meta unlock', () => {
    const hubcap = cardDef('hubcap-halo')!;
    const state = {
      own: { Maw: 2, Blood: 2, Volt: 1, Siren: 1 },
      local: 'Siren' as const,
      aspects: {},
      owned: new Set<string>(),
      relics: 0,
      relicSlots: 5,
      unlocks: [] as string[],
    };
    expect(hubcap.canWork(state)).toBe(false);
    expect(hubcap.canWork({ ...state, unlocks: ['archbishop-slain'] })).toBe(true);
    // Exorcise keeps at least five own teeth; consecrate only targets the local soul.
    expect(cardDef('exorcise:Maw')!.canWork(state)).toBe(true);
    expect(cardDef('exorcise:Maw')!.canWork({ ...state, own: { Maw: 1, Blood: 1, Volt: 1, Siren: 1 } })).toBe(false);
    expect(cardDef('consecrate:Siren')!.canWork(state)).toBe(true);
    expect(cardDef('consecrate:Maw')!.canWork(state)).toBe(false);
  });
});
