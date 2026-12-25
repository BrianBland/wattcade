import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runHeadless } from '../../../core';
import { rideOnce, scenarioTests } from '../../scenarioTests';
import { module as game } from '../index';
import { scenarios } from '../scenarios';

// Every scenario ride of the game, once: its own checks first, then what must hold between those rides.
describe('RIPCORD scenarios', () => {
  scenarioTests(game, scenarios);
  it('every one rides its full length', () => {
    for (const sc of scenarios) expect(rideOnce(game, sc).simMinutes, sc.name).toBe(sc.minutes);
  }, 60_000);
});

// Golden replay (recorded at 2d482800): with the autopilot off, every original cathedral scenario must keep its summary,
// trainer commands and event stream exactly. A change to the game may move summaries and events; the `mixer` hashes and
// command counts never move, because the fight never touches the load. Regenerate deliberately with
// RIPCORD_GOLDEN=write and explain the diff in the commit message.
const file = new URL('./golden.json', import.meta.url);
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const originals = ['follow-cue', 'idle', 'z2', 'mash', 'spin'].map((s) => 'cathedral-' + s);

it('replays every original scenario exactly', () => {
  const got: Record<string, unknown> = {};
  for (const scenario of scenarios.filter((s) => originals.includes(s.name))) {
    const run = rideOnce(game, scenario);
    got[scenario.name] = {
      summary: run.summary,
      commands: run.mixerCommands.length,
      mixer: hash(run.mixerCommands),
      events: hash(run.events),
    };
  }
  expect(Object.keys(got)).toEqual(originals);
  if (process.env.RIPCORD_GOLDEN === 'write')
    writeFileSync(file, JSON.stringify(got, null, 2) + '\n');
  expect(got).toEqual(JSON.parse(readFileSync(file, 'utf8')));
}, 60_000);

it('never changes trainer commands when the autopilot plays the hand', () => {
  // (v8: Strain is the point of boosting, so only its demand pilot, which never strains, keeps the plan)
  for (const scenario of scenarios.filter((s) => s.simOpts?.autopilot && (!s.simOpts.v8 || s.simOpts.autopilot === 'demand'))) {
    // The same ride without the autopilot (same length and seed).
    const { autopilot: _a, ...simOpts } = scenario.simOpts!;
    const plain = rideOnce(game, { ...scenario, simOpts });
    const run = rideOnce(game, scenario);
    expect(run.summary.sacrifices).toBeGreaterThan(0);
    expect(run.mixerCommands).toEqual(plain.mixerCommands);
  }
}, 60_000);

it('replays the autopilot’s presses exactly', () => {
  const scenario = scenarios.find((s) => s.name === 'cathedral-autopilot')!;
  expect(runHeadless({ game, ...scenario }).events).toEqual(rideOnce(game, scenario).events);
}, 60_000);
