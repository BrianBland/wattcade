import { describe, expect } from 'vitest';
import { awardSession, defaultProfile } from '../../../progression';
import { scenarioTests } from '../../scenarioTests';
import { achievements } from '../achievements';
import { module } from '../index';
import { scenarios } from '../scenarios';

describe('scenarios via runHeadless', () => {
  scenarioTests(module, scenarios, {
    also: {
      // a steady fresh half hour earns only the introduction, with actual defeated-sector events
      'z2-half-hour': (_rides, { records: [record] }) => {
        const sectors = record.events.filter(e => e.type === 'bossDefeated').map(e => e.data?.sector);
        expect(sectors).toEqual(sectors.map((_, i) => i + 1));
        expect(awardSession(defaultProfile(), record, achievements).newAchievements.map(a => a.id)).toEqual(['sf_maw']);
      },
    },
  });
});
