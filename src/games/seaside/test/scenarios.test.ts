import { describe, expect, it } from 'vitest';
import { rideOnce, scenarioTests } from '../../scenarioTests';
import { module } from '../index';
import { scenarios } from '../scenarios';

/** Any ride that reaches the Big One has the deep rod ready for it. */
const bigOne: (typeof scenarios)[number]['assert'] = (s, _st, run) => {
  if (!run.events.some((e) => e.type === 'scene' && e.data?.id === 'bigOne')) return [];
  const ready = run.events.find((e) => e.type === 'bigOneReady')?.data;
  return ready?.rod === 'deep' && s['Big One rod'] === 'deep' ? [] : [`Big One: ${JSON.stringify(ready)}, rod ${s['Big One rod']}`];
};

describe('seaside scenarios', () => {
  scenarioTests(module, scenarios.map((sc) => ({ ...sc, assert: (s, st, run) => [...sc.assert(s, st, run), ...bigOne(s, st, run)] })));
  it('not sprinting adds 10–15 min to the ride (fish fights are not paid back by the pace nudge)', () => {
    const min = (script: string) => Number(rideOnce(module, scenarios.find((sc) => sc.script === script)!).summary['Ride minutes']);
    const gap = min('z2') - min('target-follow');
    expect(gap).toBeGreaterThanOrEqual(10);
    expect(gap).toBeLessThanOrEqual(15);
  }, 60_000);
});
