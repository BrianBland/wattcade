import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runHeadless, type HeadlessResult } from '../../../core';
import { rideOnce, scenarioTests } from '../../scenarioTests';
import { module as game } from '../index';
import { scenarios } from '../scenarios';

// Every scenario ride of the game, once: its own checks first, then what must hold between those rides.
describe('RIPCORD scenarios', () => {
  const lastBlind = (r: HeadlessResult) => r.events.filter((e) => /blind-(cleared|failed)/.test(e.type)).at(-1)!.type;
  scenarioTests(game, scenarios, {
    also: {
      // v6: the plain follow-cue rider pays every toll, so the War Temple falls, and its only death is the ending.
      'stakes32-follow-cue-7': ([r]) => {
        expect(r.summary.blinds).toBe(6);
        expect(lastBlind(r)).toBe('ripcord-blind-cleared');
        expect(r.summary.ending).toBe('Fallen');
        expect(r.summary.archbishop).toBe('Slain');
        const boss = r.events.filter((e) => e.type === 'ripcord-boss');
        expect(boss).toHaveLength(1);
        expect(boss[0].t).toBeCloseTo(r.events.find((e) => e.type === 'ripcord-ending')!.t, 3);
      },
      // Mash (≈45 % on cue) misses outer tolls, so the Temple brings them into the fight and its heart holds.
      'stakes32-mash-7': ([r]) => {
        expect(Number(r.summary.blinds)).toBeLessThan(6);
        expect(lastBlind(r)).toBe('ripcord-blind-failed');
        expect(r.summary.ending).not.toBe('Fallen');
      },
    },
  });
  it('every one rides its full length', () => {
    for (const sc of scenarios) expect(rideOnce(game, sc).simMinutes, sc.name).toBe(sc.minutes);
  }, 60_000);
});

// Golden replay recorded at 2d482800 (before the Wave 0 split into course/combat/build/autopilot).
// With autopilot off, every original scenario must keep its summary, trainer commands and event
// stream exactly. Intended diffs since the recording (none change these five rides):
// - F6: a capture no longer auto-arms placement. The scripts never press, so nothing moves.
// - D1: chargeS 32 → 50. Only gates the sacrifice, which the scripts never fire.
// - W1-C (honest combat): spawns follow stage time, armor turns away off-cue cuts, foes that reach
//   the hero knock him back, set-piece objectives and a capped chain. Summaries (kills, score,
//   new objectives/setPieces/knocks keys) and event hashes were regenerated; every `mixer` hash and
//   command count is unchanged, because combat never touches the load.
// - W2-A: boss phase events (enter, phase, knee, fled) and the `elites`/`scars` summary fields.
//   Kills and trainer commands are unchanged.
// - W1-B build engine (regenerated on purpose): drafts now offer three cards from the build
//   engine and the timeout takes the best-fit preselect, so the five no-press rides end with a
//   different build (summary.build, the new summary.tithes), different strikes (kills, score) and
//   `ripcord-card` instead of `ripcord-mutation` events. Offers draw from ctx.rng, and kills from
//   strikes, the sacrifice and the Rip feed the build's `killed` hook. Trainer commands (count and
//   mixer hash) are unchanged for all five.
// - v3 Reels: rerolls spin before they count and the sacrifice fires after a jackpot spin-up. The five
//   rides never press, so summaries, trainer commands and event hashes are all unchanged (only
//   autopilot rides, which this file does not pin, see the delays).
// - v4 soul rename (Wolf→Maw, Storm→Volt, Bell→Siren): soul strings in events and card names change, so every
//   event hash and summary.build string was regenerated. Kills, scores and every mixer hash are unchanged.
// - v4 strike forms (sim/forms.ts): Maw bites close, Blood wounds a line, Volt arcs, Siren rings and shoves,
//   so pulses hit different foes: kills, knocks, score and event hashes moved a little. Mixer hashes unchanged.
// - v4 Stakes (sim/stakes.ts): summaries gain `runs`, `deaths` and `blinds`. The 12-minute cathedral has one
//   district, so it has no blinds; z2 and spin are hanged once by health (foes reaching an off-cue hero), and
//   the new run's fresh hand changes their kills, score, knocks, build, tithes and event hashes. Every `mixer`
//   hash and command count is unchanged (stakes never touch the load; also checked against main for 20/32/45).
// - v4 boss attacks (sim/boss.ts): bosses wind up, slam and leave a punish window on their own clock; a slam
//   takes `bossSlamHurt` from an off-cue hero, so the off-cue rides' health and hangings can move. The attack
//   events stay in the sim (quiet). Mixer hashes unchanged.
// - v4 opposites, fusions and tomes: two fusion relics join the relic pool and summaries gain burns, fusions
//   and rites, so event hashes changed. The no-press rides never burn or fuse; their kills match. Mixer unchanged.
// - v4 Maw devours (game.ts `devour`): a Maw kill stacks gorge (`gorgeBoost` per stack on Maw strikes, round score)
//   and heals on cue; Brood raises thralls every few devours instead of Hunt's pups, and cards speak cyber-metal
//   (summary.build names, new `devours`). Kills move slightly, scores rise with gorge. Mixer hashes unchanged.
// - v4 trial shapes: the hand's form picks the trial (a compound rides both parents' legs) and `ripcord-awaken`
//   names the rune, so the two rides that win trials changed event hashes. Summaries and mixer unchanged.
// - v5b visible hits (sim/combat.ts, sim/stakes.ts): foes close in, wind up (`atk`) and strike instead of barging
//   past; off cue the blow lands (health, a knock; within `hurtGapS` of a hit it only shoulders past) and the wind-up
//   guards against his off-cue blade, on cue it is blocked or dodged (fx `block`/`dodge`); the off-cue damage ramp is
//   gone (`hurtPerHit` 0.026) and the hanged beat is 1 s (was 2.4). The off-cue rides (z2, mash, spin) kill less
//   (kills, score, devours, knocks, build) and their event hashes moved; deaths stay (z2 2, spin 1). The cathedral
//   has no blinds, so no `ending` key. Every `mixer` hash and command count is unchanged.
// - v6 card tray: `choiceS` 16 → 10, so the no-press rides take each preselect 6 s sooner and the cathedral's scores
//   move by a few points (event hashes too). No blinds in the cathedral, so the toll pause never runs. Mixer unchanged.
// Regenerate deliberately with RIPCORD_GOLDEN=write and explain the diff here.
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

it('leaves a no-press v8 rider on the plan’s trainer commands over the whole 32 minutes', () => {
  const at = (name: string) => rideOnce(game, scenarios.find((s) => s.name === name)!).mixerCommands;
  expect(at('v8-32-none')).toEqual(at('ride32-follow-cue'));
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
