import { expect, it } from 'vitest';
import type { SessionRecord } from '../../../contracts';
import { testRecord } from '../../../core/testProfile';
import { achievements } from '../achievements';
import { testProfile } from '../../../core';
import { ITEMS } from '../../../cosmetics/catalog';
const rec = (gameSummary = {}, events: SessionRecord['events'] = []) => testRecord({ gameId: 'lighthouse', gameSummary, events });
const a = achievements.find(a => a.id === 'lh_foundations')!;
it('rewards opening the hillside, including established islands, not repeated build transactions', () => {
  expect(a.check!(testProfile(), rec({ districtsOpen: 1, buildingsBuilt: 5 }), [])).toBe(false);
  expect(a.check!(testProfile(), rec({ districtsOpen: 2 }), [])).toBe(true);
  expect(a.check!(testProfile(), rec({}, [{ t: 0, type: 'districtUnlocked', data: { district: 'hillside' } }]), [])).toBe(true);
  expect(a.check!(testProfile(), { ...rec({ districtsOpen: 5 }), gameId: 'dungeon' }, [])).toBe(false);
  expect(ITEMS.filter(i => 'achievement' in i.source && i.source.achievement === a.id)).toHaveLength(1);
});
