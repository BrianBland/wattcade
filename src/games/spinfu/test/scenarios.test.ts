import { describe, expect, it } from 'vitest';
import { runHeadless } from '../../../core';
import { module as spinfu } from '../index';
import { scenarios } from '../scenarios';

describe('Spin-Fu headless scenarios', () => {
  for (const sc of scenarios) {
    it(sc.name, () => {
      const run = runHeadless({
        game: spinfu,
        script: sc.script,
        minutes: sc.minutes,
        seed: sc.seed,
        simOpts: sc.simOpts,
      });
      const failures = sc.assert(run.summary, run.stats, {
        mixerCommands: run.mixerCommands,
        isOver: run.isOver,
        events: run.events,
      });
      expect(failures).toEqual([]);
    });
  }
});
