import { describe, expect, it } from 'vitest';
import { runHeadless } from '../../../core';
import { scenarioTests } from '../../scenarioTests';
import { module } from '../index';
import { scenarios } from '../scenarios';

describe('lighthouse scenarios (runHeadless)', () => {
  scenarioTests(module, scenarios, {
    also: {
      // every weathered storm emits stormWeathered; 2nd weathered by 25 min (slack)
      'storm-ready': ([r]) => {
        const w = r.events.filter((e) => e.type === 'stormWeathered');
        expect(w.length).toBe(Number(r.summary.stormsWeathered));
        expect(w.length).toBeGreaterThanOrEqual(2);
        expect(w[1].t).toBeLessThan(25 * 60);
      },
    },
  });
  it('is deterministic', () => {
    const o = { game: module, script: 'mash', minutes: 5, seed: 9 };
    expect(runHeadless(o).summary).toEqual(runHeadless(o).summary);
  });
});
