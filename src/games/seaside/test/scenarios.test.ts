import { describe } from 'vitest';
import { scenarioTests } from '../../scenarioTests';
import { module } from '../index';
import { scenarios } from '../scenarios';

/** Any ride that reaches the Big One has the deep rod ready for it. */
const bigOne: (typeof scenarios)[number]['assert'] = (s, _st, run) => {
  if (!run.events.some((e) => e.type === 'scene' && e.data?.id === 'bigOne')) return [];
  const ready = run.events.find((e) => e.type === 'bigOneReady')?.data;
  return ready?.rod === 'deep' && ready.ready === true && s['Big One rod'] === 'deep' ? [] : [`Big One: ${JSON.stringify(ready)}, rod ${s['Big One rod']}`];
};

describe('seaside scenarios', () => {
  scenarioTests(module, scenarios.map((sc) => ({ ...sc, assert: (s, st, run) => [...sc.assert(s, st, run), ...bigOne(s, st, run)] })));
});
