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

// Golden replay of the no-press twenty-minute rides: each keeps its summary, trainer commands and event stream exactly.
// Recorded 2026-12-30, when the game went down to one set of rules (Demand, load, gates in metres, boss rooms) and the
// twelve-minute course, soul trials, burns and damage tolls were cut. Feel, art and HUD changes must not move it.
// Regenerate deliberately with RIPCORD_GOLDEN=write and explain the diff here.
const file = new URL('./golden.json', import.meta.url);
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const pinned = ['follow-cue', 'idle', 'z2', 'mash', 'spin'].map((s) => 'ride20-' + s);
const named = (name: string) => scenarios.find((s) => s.name === name)!;

it('replays every pinned scenario exactly', () => {
  const got = Object.fromEntries(
    pinned.map((name) => {
      const run = rideOnce(game, named(name));
      return [name, { summary: run.summary, commands: run.mixerCommands.length, mixer: hash(run.mixerCommands), events: hash(run.events) }];
    }),
  );
  if (process.env.RIPCORD_GOLDEN === 'write') writeFileSync(file, JSON.stringify(got, null, 2) + '\n');
  expect(got).toEqual(JSON.parse(readFileSync(file, 'utf8')));
}, 60_000);

it('never changes trainer commands when the autopilot plays the hand without a load', () => {
  const run = rideOnce(game, named('pilot32-demand'));
  expect(run.summary.rerolls).toBeGreaterThan(20);
  expect(run.mixerCommands).toEqual(rideOnce(game, named('ride32-follow-cue')).mixerCommands);
  expect(rideOnce(game, named('pilot32-boost')).mixerCommands).not.toEqual(run.mixerCommands);
}, 60_000);

it('replays the autopilot’s presses exactly', () => {
  const scenario = named('pilot32-boost');
  expect(runHeadless({ game, ...scenario }).events).toEqual(rideOnce(game, scenario).events);
}, 60_000);
