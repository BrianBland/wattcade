// Universal cross-game property & fuzz invariant gate across every registered Wattcade game.
// Runs each game across idle, intervals, sprints, and an ERG-only trainer asserting finite HUD/summary/commands,
// safe resistance bounds, deterministic replay, and clean disposal.
import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, testProfile } from '../core';
import type { GameModule, TrainerCommand } from '../contracts';
import { InputHub } from '../input';
import { allGames } from './registry';

function assertCommandsValid(commands: readonly TrainerCommand[]): void {
  for (const cmd of commands) {
    if (cmd.mode === 'erg') {
      expect(Number.isFinite(cmd.watts)).toBe(true);
      expect(cmd.watts).toBeGreaterThanOrEqual(0);
    } else if (cmd.mode === 'resistance') {
      expect(Number.isFinite(cmd.levelPct)).toBe(true);
      expect(cmd.levelPct).toBeGreaterThanOrEqual(0);
      expect(cmd.levelPct).toBeLessThanOrEqual(100);
    } else if (cmd.mode === 'sim') {
      expect(Number.isFinite(cmd.gradePct)).toBe(true);
      expect(cmd.gradePct).toBeGreaterThanOrEqual(-25);
      expect(cmd.gradePct).toBeLessThanOrEqual(25);
    }
  }
}

function assertHudAndSummaryFinite(game: GameModule, session: ReturnType<typeof createGameSession>): void {
  const hud = session.sim.hud?.();
  if (hud?.targetZone) {
    expect(Number.isFinite(hud.targetZone.min)).toBe(true);
    expect(Number.isFinite(hud.targetZone.max)).toBe(true);
    expect(hud.targetZone.min).toBeGreaterThanOrEqual(1);
    expect(hud.targetZone.max).toBeLessThanOrEqual(5);
  }
  if (hud?.targetCadence) {
    expect(Number.isFinite(hud.targetCadence.min)).toBe(true);
    if (hud.targetCadence.max !== undefined) {
      expect(Number.isFinite(hud.targetCadence.max)).toBe(true);
      expect(hud.targetCadence.max).toBeGreaterThanOrEqual(hud.targetCadence.min);
    }
  }
  const summary = session.sim.summary();
  for (const [k, v] of Object.entries(summary)) {
    if (typeof v === 'number') {
      expect(Number.isFinite(v), `${game.id} summary.${k} must be finite`).toBe(true);
    }
  }
  assertCommandsValid(session.commands);
}

describe('all games uphold core simulation invariants', () => {
  for (const game of allGames) {
    it(`${game.id}: finite HUD/summary/commands, safe resistance bounds, ERG-only tolerance, and clean dispose`, () => {
      for (const script of ['idle', 'intervals', 'sprints'] as const) {
        const s = createGameSession({
          game,
          profile: testProfile(),
          input: new InputHub(),
          fake: { script },
          seed: 42,
        });
        for (let b = 0; b < 6; b++) {
          s.step(30); // 1s blocks -> 6s per script
          assertHudAndSummaryFinite(game, s);
          // hooks() is only a cheaper way to read snapshot().hooks (scripted riders use it every tick)
          if (s.sim.hooks) expect(s.sim.hooks()).toEqual((s.sim.snapshot() as { hooks?: unknown }).hooks ?? {});
        }
        s.sim.dispose?.();
      }

      // ERG-only trainer fallback never produces NaN or crashes
      const ergHub = new DataHub();
      ergHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
      const ergSession = createGameSession({
        game,
        profile: testProfile(),
        input: new InputHub(),
        dataHub: ergHub,
        fake: { script: 'z2' },
        seed: 77,
      });
      ergSession.step(90);
      assertHudAndSummaryFinite(game, ergSession);
      ergSession.sim.dispose?.();
    });

    it(`${game.id}: deterministic replay for identical seed and script`, () => {
      const run = () => {
        const s = createGameSession({
          game,
          profile: testProfile(),
          input: new InputHub(),
          fake: { script: 'intervals' },
          seed: 123,
        });
        s.step(120);
        const sum = s.sim.summary();
        s.sim.dispose?.();
        return sum;
      };
      expect(run()).toEqual(run());
    });
  }
});
