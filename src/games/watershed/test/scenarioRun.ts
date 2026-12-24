import { scenarioTests } from '../../scenarioTests';
import { module } from '../index';
import { scenarios } from '../scenarios';

/**
 * The vitest cases of the named Watershed scenarios. These are the longest tests of the suite and a file runs on one
 * worker, so each long ride gets a file of its own (scenarios.*.test.ts) and they run side by side.
 */
export function watershedScenarios(...names: string[]): void {
  scenarioTests(module, names.map((name) => {
    const sc = scenarios.find((s) => s.name === name);
    if (!sc) throw new Error(`no watershed scenario '${name}'`);
    return sc;
  }), { timeoutMs: 300_000 });
}
