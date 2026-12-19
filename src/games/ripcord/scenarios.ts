import type { HeadlessResult } from '../../core/headless';
import { surgeCount } from './sim/course';

type Run = Pick<HeadlessResult, 'isOver' | 'mixerCommands' | 'events'>;
type Summary = HeadlessResult['summary'];
type Scenario = {
  name: string;
  script: string;
  seed: number;
  minutes: number;
  simOpts?: Record<string, unknown>;
  assert(s: Summary, stats: HeadlessResult['stats'], run: Run): string[];
};

function ride(s: Summary, run: Run, fail: string[], fights = true, minutes: 12 | 20 | 32 | 45 = 12) {
  if (!run.isOver) fail.push('Ride did not end at ' + minutes + ' minutes');
  if (!run.mixerCommands.some((c) => c.mode === 'resistance')) fail.push('Missing resistance');
  if (run.events.filter((e) => e.type === 'ripcord-finish').length !== surgeCount(minutes)) fail.push('Wrong finish count');
  if (fights && (!s.kills || !s.score)) fail.push('No combat');
}

const riders = ['follow-cue', 'idle', 'z2', 'mash', 'spin'].map((script) => ({
  name: 'cathedral-' + script,
  script,
  seed: 3,
  minutes: 12,
  simOpts: { minutes: 12 }, // simOpts.minutes skips the pre-ride lobby
  assert(s: Summary, _stats: HeadlessResult['stats'], run: Run) {
    const fail: string[] = [];
    ride(s, run, fail, script !== 'idle');
    if (script === 'follow-cue') {
      if (s.surges !== 3 || s.captures !== 2 || s.rips !== 3 || s.archbishop !== 'Slain')
        fail.push('Missed a cue reward');
    } else if (s.surges || s.captures || s.archbishop === 'Slain') fail.push('Free bonus');
    if (script === 'idle' && (s.score || s.awakenings)) fail.push('Idle rewards');
    if (s.rerolls || s.sacrifices || s.placed) fail.push('Spent a hand without rider input');
    return fail;
  },
}));

// The autopilot plays the hand (simOpts.autopilot) on top of the follow-cue rider. Its rider
// also rides each soul trial's band. Trainer commands must match plain follow-cue (golden test).
const pilots = [
  {
    name: 'cathedral-autopilot',
    autopilot: 'triples',
    assert(s: Summary, run: Run, fail: string[]) {
      if (Number(s.rerolls) <= 20) fail.push('Autopilot rerolled only ' + s.rerolls);
      if (Number(s.sacrifices) < 4) fail.push('Autopilot sacrificed only ' + s.sacrifices);
      const big = run.events.filter((e) => e.type === 'ripcord-reroll' && /Triple|Quartet/.test(String(e.data?.hand)));
      if (!big.length && !s.quartets) fail.push('Never built a triple or quartet');
      if (!s.placed) fail.push('Never placed a capture');
    },
  },
  {
    name: 'cathedral-trial-taker',
    autopilot: 'sacrifice',
    assert(s: Summary, _run: Run, fail: string[]) {
      if (Number(s.awakenings) < 2) fail.push('Won only ' + s.awakenings + ' soul trials');
      if (Number(s.sacrifices) < 6) fail.push('Sacrificed only ' + s.sacrifices);
    },
  },
].map(({ name, autopilot, assert }) => ({
  name,
  script: 'follow-cue',
  seed: 3,
  minutes: 12,
  simOpts: { minutes: 12, autopilot },
  assert(s: Summary, _stats: HeadlessResult['stats'], run: Run) {
    const fail: string[] = [];
    ride(s, run, fail);
    if (s.surges !== 3 || s.captures !== 2 || s.archbishop !== 'Slain') fail.push('Missed a cue reward');
    assert(s, run, fail);
    return fail;
  },
}));

// A first-ever ride with zero presses: the Wolf opening, the coach and the triple nudge never block it.
const firstRide: Scenario = {
  name: 'cathedral-first-ride',
  script: 'follow-cue',
  seed: 5,
  minutes: 12,
  simOpts: { minutes: 12, firstRide: true },
  assert(s, _stats, run) {
    const fail: string[] = [];
    ride(s, run, fail);
    if (s.rerolls || s.sacrifices || s.placed) fail.push('Spent a hand without rider input');
    return fail;
  },
};

// The directed rides (simOpts.minutes). Every finish is a surge on top of a work window: the
// follow-cue rider earns each one, riders who ignore the cue earn none.
const directed = ([20, 32, 45] as const).flatMap((minutes) =>
  ['follow-cue', 'idle', 'z2', 'mash', 'spin'].map((script) => ({
    name: 'ride' + minutes + '-' + script,
    script,
    seed: 3,
    minutes,
    simOpts: { minutes },
    assert(s: Summary, _stats: HeadlessResult['stats'], run: Run) {
      const fail: string[] = [];
      ride(s, run, fail, script !== 'idle', minutes);
      if (script === 'follow-cue') {
        if (s.surges !== surgeCount(minutes)) fail.push('Earned ' + s.surges + ' of ' + surgeCount(minutes) + ' surges');
        if (s.archbishop !== 'Slain') fail.push('Archbishop ' + s.archbishop);
      } else if (script === 'mash') {
        // Random 2 s efforts sometimes do hold a surge's watts and rpm; they never hold them all.
        if (Number(s.surges) >= surgeCount(minutes)) fail.push('Mashing earned every surge');
      } else if (s.surges || s.captures || s.archbishop === 'Slain') fail.push('Free bonus');
      if (script === 'idle' && (s.score || s.awakenings)) fail.push('Idle rewards');
      if (s.rerolls || s.sacrifices || s.placed) fail.push('Spent a hand without rider input');
      return fail;
    },
  })),
);

export const scenarios: Scenario[] = [...riders, ...pilots, firstRide, ...directed];
