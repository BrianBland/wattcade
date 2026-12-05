// Headless scenarios for Spin-Fu (run by `npm run sim:all` and Vitest).
import type { SessionRecord, TrainerCommand } from '../../contracts';

export const scenarios: Array<{
  name: string;
  script: string;
  minutes: number;
  seed: number;
  simOpts?: Record<string, unknown>;
  assert(
    summary: Record<string, number | string>,
    stats: SessionRecord['stats'],
    run: {
      mixerCommands: TrainerCommand[];
      isOver: boolean;
      events: Array<{ t: number; type: string; data?: Record<string, number | string | boolean> }>;
    },
  ): string[];
}> = [
  {
    name: 'cadence-follow-show',
    script: 'cadence-follow',
    minutes: 6,
    seed: 1,
    assert(summary, _stats, run) {
      const fail: string[] = [];
      if (run.isOver) fail.push('Spin-Fu should never end early (endless workout)');
      if (Number(summary.waves) < 4) fail.push(`expected >= 4 cleared waves in 6 min, got ${summary.waves}`);
      if (Number(summary.kos) < 30) fail.push(`expected >= 30 KOs, got ${summary.kos}`);
      if (!run.mixerCommands.some((c) => c.mode === 'resistance')) {
        fail.push('expected calibrated resistance trainer commands');
      }
      return fail;
    },
  },
  {
    name: 'target-follow-boss-act',
    script: 'target-follow',
    minutes: 8,
    seed: 2,
    assert(summary, _stats, run) {
      const fail: string[] = [];
      if (run.isOver) fail.push('Spin-Fu should never end early');
      if (Number(summary.waves) < 5) fail.push(`expected >= 5 waves in 8 min, got ${summary.waves}`);
      const resCmds = run.mixerCommands.filter((c): c is Extract<TrainerCommand, { mode: 'resistance' }> => c.mode === 'resistance');
      if (resCmds.length < 2) fail.push('expected multiple resistance level transitions across waves');
      const levels = resCmds.map((c) => c.levelPct);
      const spread = Math.max(...levels) - Math.min(...levels);
      if (spread < 12) fail.push(`expected noticeable resistance spread between light and heavy weapons, got ${spread.toFixed(1)}%`);
      return fail;
    },
  },
  {
    name: 'idle-no-gameover',
    script: 'idle',
    minutes: 2,
    seed: 3,
    assert(summary, _stats, run) {
      const fail: string[] = [];
      if (run.isOver) fail.push('idle riding should never trigger game over');
      if (Number(summary.waves) < 1) fail.push('waves should still advance on idle');
      return fail;
    },
  },
];
