import type { GameEvent, SessionRecord, TrainerCommand } from '../contracts';
import type { MediaSpec } from '../core/headless';

export type ScenarioSummary = Record<string, number | string>;
export interface ScenarioRun { mixerCommands: TrainerCommand[]; isOver: boolean; events: Array<{ t: number } & GameEvent> }

/** One headless ride in a game's scenarios.ts. Vitest runs it (`scenarioTests`), and so does `npm run sim -- --all`. */
export interface Scenario {
  name: string; script: string; minutes: number; seed: number;
  simOpts?: Record<string, unknown>;
  media?: MediaSpec;   // music for games with requires.media (default: one synth EDM song)
  /** The ride may end once this holds (asked every 10 s of it): what `assert` checks is settled, and the rest is only time. */
  until?(summary: ScenarioSummary): boolean;
  /** Failures, in words (none = passed). */
  assert(summary: ScenarioSummary, stats: SessionRecord['stats'], run: ScenarioRun): string[];
  /** Ride every one of these seeds, and check `assertAvg` on their averaged numbers (robust to one unlucky seed). */
  seeds?: number[]; assertAvg?(avg: Record<string, number>): string[];
  /** Checks across all seeds' runs (for rare events where one seed may simply never get the chance). */
  assertRuns?(runs: ScenarioRun[]): string[];
  /**
   * Achievements this ride must unlock on a fresh profile, and lifetime tallies it must move. They guard the summary
   * keys and event names the achievements read against renames in the sim. Several seeds count as consecutive rides.
   */
  unlocks?: string[]; counts?: string[];
}
