import { describe, expect, it } from 'vitest';
import { ASPECTS, CATALOG, LEAVE, LEGENDARIES, MUTATIONS, RELICS, SOULS, cardAt, cardDef } from '../sim/cards';

describe('RIPCORD card catalog', () => {
  it('ships 12 aspects (3 per family), 12 relics, 8 legendaries and the thinning mutations', () => {
    expect(ASPECTS).toHaveLength(12);
    for (const soul of SOULS) expect(ASPECTS.filter((a) => a.family === soul)).toHaveLength(3);
    expect(RELICS).toHaveLength(12);
    expect(LEGENDARIES).toHaveLength(8);
    for (const verb of ['exorcise', 'consecrate', 'twin'])
      expect(MUTATIONS.filter((m) => m.id.startsWith(verb + ':'))).toHaveLength(4);
    for (const legacy of ['Kennel', 'Copper', 'Litter', 'Fangs', 'Conductor', 'Pack lord', 'Moon howl', 'Thunder god', 'Supercell', 'Sanctuary', 'Dynamo', 'Red tide'])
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
      own: { Wolf: 2, Blood: 2, Storm: 1, Bell: 1 },
      local: 'Bell' as const,
      aspects: {},
      owned: new Set<string>(),
      relics: 0,
      relicSlots: 5,
      unlocks: [] as string[],
    };
    expect(hubcap.canWork(state)).toBe(false);
    expect(hubcap.canWork({ ...state, unlocks: ['archbishop-slain'] })).toBe(true);
    // Exorcise keeps at least five own teeth; consecrate only targets the local soul.
    expect(cardDef('exorcise:Wolf')!.canWork(state)).toBe(true);
    expect(cardDef('exorcise:Wolf')!.canWork({ ...state, own: { Wolf: 1, Blood: 1, Storm: 1, Bell: 1 } })).toBe(false);
    expect(cardDef('consecrate:Bell')!.canWork(state)).toBe(true);
    expect(cardDef('consecrate:Wolf')!.canWork(state)).toBe(false);
  });
});
