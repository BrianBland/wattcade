// Universal cross-game property & fuzz invariant gate across every registered Wattcade game.
// Runs each game across every script and an ERG-only trainer asserting finite HUD/summary/commands,
// safe resistance bounds, deterministic replay, and clean disposal.
import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, SCRIPTS, TimelineInput, runHeadless, testProfile } from '../core';
import type { TrainerCommand } from '../contracts';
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

/** Returns the path of the first non-finite number found, or null. */
function findBad(v: unknown, path = '$', depth = 0): string | null {
  if (typeof v === 'number') return Number.isFinite(v) ? null : `${path}=${v}`;
  if (v === null || typeof v !== 'object' || depth > 8) return null;
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) { // typed arrays (terrain, water grids): same check, no per-element Object.entries
    const a = v as unknown as ArrayLike<number | bigint>;
    for (let i = 0; i < a.length; i++) { const x = a[i]; if (typeof x === 'number' && !Number.isFinite(x)) return `${path}.${i}=${x}`; }
    return null;
  }
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const r = findBad(x, `${path}.${k}`, depth + 1);
    if (r) return r;
  }
  return null;
}

function assertHudAndCommands(session: ReturnType<typeof createGameSession>): void {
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
  assertCommandsValid(session.commands);
}

describe('all games uphold core simulation invariants', () => {
  for (const game of allGames) {
    for (const script of Object.keys(SCRIPTS)) {
      it(`${game.id} x ${script}: finite snapshot, HUD and summary, safe commands`, () => {
        const s = createGameSession({
          game, profile: testProfile(), input: new TimelineInput(SCRIPTS[script].input), seed: 7,
          simOpts: { autopilot: true }, fake: { script },
        });
        const check = () => {
          const snap = s.sim.snapshot();
          expect(findBad(snap)).toBeNull();
          // hooks() is only a cheaper way to read snapshot().hooks (scripted riders use it every tick)
          if (s.sim.hooks) expect(s.sim.hooks()).toEqual((snap as { hooks?: unknown }).hooks ?? {});
          assertHudAndCommands(s);
        };
        for (let t = 0; t < 120 && !s.sim.isOver(); t += 3) { s.step(90); check(); }
        const rec = s.finish();
        expect(findBad(rec.gameSummary) ?? findBad(rec.stats)).toBeNull();
        s.sim.dispose?.();
      }, 15_000); // 2 sim-minutes per game x script; watershed's water grid makes it ~1.7-2 s locally
    }

    it(`${game.id}: ERG-only tolerance and clean dispose`, () => {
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
      assertHudAndCommands(ergSession);
      expect(findBad(ergSession.sim.summary())).toBeNull();
      ergSession.sim.dispose?.();
    });

    // long enough for every random draw a game makes in a normal ride (Full Send's first leaps, a golden hamster)
    it(`${game.id}: deterministic replay for identical seed and script`, () => {
      const minutes = { fullsend: 8, hamster: 5 }[game.id] ?? 3;
      const ride = () => {
        const r = runHeadless({ game, script: 'mash', minutes, seed: 9, simOpts: { autopilot: true, tour: 'quick' } });
        return [r.summary, r.stats, r.events, r.mixerCommands];
      };
      expect(ride()).toEqual(ride());
    }, 30_000);
  }
});
