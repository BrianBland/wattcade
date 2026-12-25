import { describe, expect, it } from 'vitest';
import { testProfile } from '../../../core';
import { awardSession } from '../../../progression';
import { achievements } from '../achievements';
import { scenarioTests } from '../../scenarioTests';
import { module } from '../index';
import { scenarios } from '../scenarios';

describe('lighthouse scenarios (runHeadless)', () => {
  scenarioTests(module, scenarios, {
    also: {
      // a fresh steady half hour gets one modest game reward without lowering the later goals
      'z2-docks': (_r, { records: [record] }) => {
        const result = awardSession(testProfile(), record, achievements);
        expect(result.newAchievements.map((a) => a.id)).toEqual(['lh_foundations']);
        expect(awardSession(result.profile, record, achievements).newAchievements).toEqual([]);
      },
      // every weathered storm emits stormWeathered; 2nd weathered by 25 min (slack)
      'storm-ready': ([r]) => {
        const w = r.events.filter((e) => e.type === 'stormWeathered');
        expect(w.length).toBe(Number(r.summary.stormsWeathered));
        expect(w.length).toBeGreaterThanOrEqual(2);
        expect(w[1].t).toBeLessThan(25 * 60);
        expect(r.summary.shipsLost).toBe(0);
      },
    },
  });
});
