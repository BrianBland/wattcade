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
    if (s.burns || s.fusions || s.rites) fail.push('Souls burned, fused or cast without rider input');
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

// A first-ever ride with zero presses: the Maw opening, the coach and the triple nudge never block it.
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
    if (s.burns || s.fusions || s.rites) fail.push('Souls burned, fused or cast without rider input');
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
    if (s.burns || s.fusions || s.rites) fail.push('Souls burned, fused or cast without rider input');
      if (s.burns || s.fusions || s.rites) fail.push('Souls burned, fused or cast without rider input');
      return fail;
    },
  })),
);

// Stakes (v5b, sim/stakes.ts) over 32 minutes, six blinds (the entry, four districts, the War Temple). Deaths come
// only from landed hits (riding off cue); missed blinds leave War Temple layers on and hang nobody. v6: there is one
// War Temple and its fight is the ending: it dies at most once, only when the ending is Fallen, and never limps away
// mid-ride. Every layer kept makes its heart dearer, so on cue (every outer toll paid) it falls; z2 dies about once
// per district and leaves it whole; idle never dies or earns.
const BLINDS_32 = 6;
const stakes = [3, 7].flatMap((seed) =>
  (['follow-cue', 'triples', 'mash', 'z2', 'idle'] as const).map(
    (rider): Scenario => ({
      name: 'stakes32-' + rider + '-' + seed,
      script: rider === 'triples' ? 'follow-cue' : rider,
      seed,
      minutes: 32,
      simOpts: rider === 'triples' ? { minutes: 32, autopilot: 'triples' } : { minutes: 32 },
      assert(s, _stats, run) {
        const fail: string[] = [];
        const deaths = Number(s.deaths),
          blinds = Number(s.blinds);
        const byBlind = run.events.filter((e) => e.type === 'ripcord-death' && e.data?.cause !== 'health').length;
        const ended = run.events.filter((e) => e.type === 'ripcord-blind-cleared' || e.type === 'ripcord-blind-failed').length;
        const endings = run.events.filter((e) => e.type === 'ripcord-ending');
        if (!run.isOver) fail.push('Ride did not end');
        if (ended !== BLINDS_32) fail.push(ended + ' blinds ended, not ' + BLINDS_32);
        if (Number(s.runs) !== deaths + 1) fail.push('runs ' + s.runs + ' after ' + deaths + ' deaths');
        if (byBlind) fail.push('Hanged for a blind ' + byBlind + '×');
        if (endings.length !== 1 || String(endings[0].data?.ending) !== String(s.ending).toLowerCase()) fail.push('Ending ' + s.ending + ' (' + endings.length + ' events)');
        const slain = run.events.filter((e) => e.type === 'ripcord-boss').length;
        if (slain !== (s.ending === 'Fallen' ? 1 : 0)) fail.push('War Temple slain ' + slain + '× with ending ' + s.ending);
        if (run.events.some((e) => e.type === 'ripcord-boss-fled' && e.data?.boss === 'archbishop')) fail.push('War Temple limped away mid-ride');
        if (rider === 'follow-cue' || rider === 'triples') {
          if (deaths) fail.push('Hanged on cue ' + deaths + '×');
          if (blinds < BLINDS_32 - 1) fail.push('Paid only ' + blinds + ' blinds');
          if (s.ending !== 'Fallen') fail.push('On cue, the War Temple was left ' + s.ending);
        } else if (rider === 'mash') {
          if (deaths > 2) fail.push('Mash died ' + deaths + '×');
          if (blinds < 2) fail.push('Mash paid only ' + blinds + ' blinds');
        } else if (rider === 'z2') {
          if (deaths < BLINDS_32 - 2 || deaths > BLINDS_32 + 3) fail.push('z2 died ' + deaths + '×');
          if (blinds > 2) fail.push('z2 paid ' + blinds + ' blinds');
          if (s.ending !== 'Whole') fail.push('z2 left the War Temple ' + s.ending);
        } else if (deaths || blinds || s.score || s.ending !== 'Whole') fail.push('Idle died ' + deaths + '×, paid ' + blinds + ', scored ' + s.score + ', ' + s.ending);
        return fail;
      },
    }),
  ),
);

// Souls (v4): the rites autopilot takes Rite tomes from paid blinds, rerolls toward a recipe and casts it with R
// (the triples pilot on the same seeds casts at most one, by luck). Both burn opposites and fuse learned pairs;
// Maw devours; the Rites read reach the codex at the end; on cue nobody hangs by health.
const souls = [7, 11].map(
  (seed): Scenario => ({
    name: 'souls32-rites-' + seed,
    script: 'follow-cue',
    seed,
    minutes: 32,
    simOpts: { minutes: 32, autopilot: 'rites' },
    assert(s, _stats, run) {
      const fail: string[] = [];
      const cast = run.events.filter((e) => e.type === 'ripcord-rite').length;
      if (!run.isOver) fail.push('Ride did not end');
      if (Number(s.rites) < 4 || cast !== Number(s.rites)) fail.push('Cast ' + s.rites + ' Rites (' + cast + ' events)');
      if (Number(s.burns) < 10) fail.push('Burned only ' + s.burns);
      if (Number(s.fusions) < 10) fail.push('Fused only ' + s.fusions);
      // (devours follow the build: v6's toll pause lets seed 7's pilot roll into a Siren-led build, 96 devours)
      if (Number(s.devours) < 80) fail.push('Devoured only ' + s.devours);
      const codex = run.events.filter((e) => e.type === 'ripcord-codex').flatMap((e) => String(e.data?.ids ?? '').split(','));
      if (!codex.some((id) => id.startsWith('rite:'))) fail.push('No Rite reached the codex');
      if (run.events.some((e) => e.type === 'ripcord-death' && e.data?.cause === 'health')) fail.push('Hanged by health on cue');
      return fail;
    },
  }),
);

// v8 (ripcord.v8, off by default; simOpts.v8 turns it on): Demand, Edge, Strain, marked heavies, gates paid in
// distance and boss arenas (plates). The no-press rider never strains (its trainer commands equal the plan: test/v8.test.ts); the demand rider
// keeps the stage's suit; boost invests in one suit, holds Strain and pays the most gates; boost-slip lets the 4 s
// auto-slip catch it. Gates are "paid/outer" counts; nobody hangs on cue.
const V8 = [
  { rider: 'none', autopilot: undefined },
  { rider: 'demand', autopilot: 'demand' },
  { rider: 'boost', autopilot: 'boost' },
  { rider: 'boost-slip', autopilot: 'boost-slip' },
] as const;
const paid = (s: Summary) => Number(String(s.gates).split('/')[0]);
const v8 = V8.map(
  ({ rider, autopilot }): Scenario => ({
    name: 'v8-32-' + rider,
    script: 'follow-cue',
    seed: 3,
    minutes: 32,
    simOpts: { minutes: 32, v8: true, ...(autopilot ? { autopilot } : {}) },
    assert(s, _stats, run) {
      const fail: string[] = [];
      if (!run.isOver) fail.push('Ride did not end');
      if (s.v8 !== 1) fail.push('v8 flag did not reach the sim');
      if (s.burns) fail.push('Burned ' + s.burns + ' souls with Burns cut');
      if (run.events.some((e) => e.type === 'ripcord-death' && e.data?.cause === 'health')) fail.push('Hanged by health on cue');
      // The boss arenas (sim/arena.ts): every plate resolves, the War Temple's ending follows its plates.
      const plates = run.events.filter((e) => e.type === 'ripcord-plate');
      if (plates.length !== 4 + Number(String(s.elitePlates).split('/')[1])) fail.push('Plates resolved: ' + plates.length + ' (' + s.plates + ', elites ' + s.elitePlates + ')');
      if (rider === 'none' && s.ending !== 'Whole') fail.push('No-press ended ' + s.ending);
      if (rider === 'boost' && s.elitePlates !== '2/2') fail.push('Boost broke elite plates ' + s.elitePlates);
      if (rider === 'none') {
        // Its dealt hand never lands, so it cuts at the cold rate: heavies hold it their full time.
        if (Number(s.strainS) || Number(s.strainKj) || Number(s.slips)) fail.push('Strained without a press: ' + s.strainS + ' s');
        if (s.rerolls || s.sacrifices) fail.push('Spent a hand without rider input');
      } else if (!Number(s.heaviesBroken)) fail.push(rider + ' broke no heavies');
      else if (rider === 'demand') {
        if (paid(s) < 3) fail.push('Demand paid only ' + s.gates);
      } else {
        // boost-slip lets go within 4 s of every rise, so it only needs to have strained at all.
        if (Number(s.strainS) < (rider === 'boost' ? 120 : 60)) fail.push(rider + ' held Strain only ' + s.strainS + ' s');
        if (Number(s.strainPeak) > 0.25 + 1e-9) fail.push('Strain peaked at ' + s.strainPeak);
        if (rider === 'boost' && paid(s) < 4) fail.push('Boost paid only ' + s.gates);
        if (rider === 'boost-slip' && !Number(s.slips)) fail.push('boost-slip never slipped');
      }
      return fail;
    },
  }),
);

export const scenarios: Scenario[] = [...riders, ...pilots, firstRide, ...directed, ...stakes, ...souls, ...v8];
