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
  // Phase 0 (docs/spinfu/PROMOTION.md §3): the show judges effort. A flat zone-2 rider earns S only on feather and
  // on-band cruise waves; a rider who answers every cue earns S almost everywhere and KOs every boss.
  {
    name: 'z2-s-rank-ceiling',
    script: 'z2',
    minutes: 30,
    seed: 1,
    assert(summary, _stats, run) {
      const fail: string[] = [];
      const waves = run.events.filter((e) => e.type === 'wave-clear');
      // Positive baseline: the ride ran a full show and z2 still earns some S ranks (the cap isn't blanket).
      if (waves.length < 30) fail.push(`expected >= 30 graded waves, got ${waves.length}`);
      if (Number(summary.sRanks) < 3) fail.push(`z2 should still S some feather/cruise waves, got ${summary.sRanks}`);
      if (!(Number(summary.cuePct) > 0)) fail.push(`expected a positive mean on-cue %, got ${summary.cuePct}`);
      // Ceiling: zone 2 doesn't earn S on effort waves.
      if (Number(summary.sRankPct) > 45) fail.push(`z2 S-rank share should be <= 45%, got ${summary.sRankPct}%`);
      const hardS = waves.filter((e) => e.data?.rank === 'S' && ['heavy', 'sprint', 'boss'].includes(String(e.data?.weightClass))).length;
      if (hardS > 0) fail.push(`z2 should earn no S on heavy/sprint/boss waves, got ${hardS}`);
      if (Number(summary.bosses) > 1) fail.push(`z2 should KO at most 1 boss, got ${summary.bosses}`);
      return fail;
    },
  },
  {
    name: 'follow-cue-s-rank-floor',
    script: 'follow-cue',
    minutes: 30,
    seed: 1,
    assert(summary, _stats, run) {
      const fail: string[] = [];
      const waves = run.events.filter((e) => e.type === 'wave-clear');
      // Positive baseline: a full show with bosses in it, so the floor below isn't vacuous.
      if (waves.length < 30) fail.push(`expected >= 30 graded waves, got ${waves.length}`);
      const bossWaves = waves.filter((e) => e.data?.weightClass === 'boss').length;
      if (bossWaves < 2) fail.push(`expected >= 2 boss waves in 30 min, got ${bossWaves}`);
      if (Number(summary.sRankPct) < 85) fail.push(`follow-cue S-rank share should be >= 85%, got ${summary.sRankPct}%`);
      if (Number(summary.cuePct) < 90) fail.push(`follow-cue should be on cue >= 90%, got ${summary.cuePct}%`);
      if (Number(summary.bosses) < bossWaves) fail.push(`follow-cue should KO every boss (${summary.bosses}/${bossWaves})`);
      return fail;
    },
  },
  {
    // An idle rider never leaves the backstage lobby (test/lobby.test.ts); this checks a stalled rider mid-show.
    name: 'idle-no-gameover',
    script: 'idle',
    minutes: 2,
    seed: 3,
    simOpts: { backstage: false },
    assert(summary, _stats, run) {
      const fail: string[] = [];
      if (run.isOver) fail.push('idle riding should never trigger game over');
      if (Number(summary.waves) < 1) fail.push('waves should still advance on idle');
      return fail;
    },
  },
];
