import type { HeadlessResult } from '../../core/headless';
import type { Scenario, ScenarioRun as Run, ScenarioSummary as Summary } from '../scenario';
import { surgeCount } from './sim/course';

// simOpts.minutes skips the pre-ride lobby. `count` reads "3/6" as 3.
const count = (v: unknown) => Number(String(v).split('/')[0]);
const total = (v: unknown) => Number(String(v).split('/')[1]);

/** What every ride must hold, whoever rides it. */
function ride(s: Summary, run: Run, fail: string[], minutes: 20 | 32 | 45, press: boolean) {
  if (!run.isOver) fail.push('Ride did not end at ' + minutes + ' minutes');
  if (!run.mixerCommands.some((c) => c.mode === 'resistance')) fail.push('Missing resistance');
  if (run.events.filter((e) => e.type === 'ripcord-finish').length !== surgeCount(minutes)) fail.push('Wrong finish count');
  const deaths = Number(s.deaths);
  if (Number(s.runs) !== deaths + 1) fail.push('runs ' + s.runs + ' after ' + deaths + ' deaths');
  // Every gate and every plate resolves, and the War Temple has one ending: it dies once at most, only when Fallen.
  const gates = run.events.filter((e) => e.type === 'ripcord-blind-cleared' || e.type === 'ripcord-blind-failed').length;
  if (gates !== total(s.gates)) fail.push(gates + ' gates ended of ' + s.gates);
  const plates = run.events.filter((e) => e.type === 'ripcord-plate').length;
  if (plates !== total(s.plates) + total(s.elitePlates)) fail.push('Plates resolved: ' + plates + ' (' + s.plates + ', elites ' + s.elitePlates + ')');
  const endings = run.events.filter((e) => e.type === 'ripcord-ending');
  if (endings.length !== 1 || String(endings[0].data?.ending) !== String(s.ending).toLowerCase()) fail.push('Ending ' + s.ending + ' (' + endings.length + ' events)');
  const slain = run.events.filter((e) => e.type === 'ripcord-boss').length;
  if (slain !== (s.ending === 'Fallen' ? 1 : 0)) fail.push('War Temple slain ' + slain + '× with ending ' + s.ending);
  if (Number(s.strainPeak) > 0.25 + 1e-9) fail.push('Strain peaked at ' + s.strainPeak);
  if (press) return;
  if (s.rerolls || s.sacrifices || s.wilds || s.fusions || s.rites) fail.push('Spent a hand without rider input');
  if (Number(s.strainS) || Number(s.strainKj) || Number(s.slips)) fail.push('Strained without a press: ' + s.strainS + ' s');
}

// The no-press riders. Every finish is a surge on top of a work window: the follow-cue rider earns each one, riders who
// ignore the cue earn none. Nobody is hanged on cue; deaths come only from landed hits.
const riders = ([[20, 3], [32, 3], [32, 7], [45, 3]] as const).flatMap(([minutes, seed]) =>
  ['follow-cue', 'idle', 'z2', 'mash', 'spin'].map((script): Scenario => ({
    name: 'ride' + minutes + '-' + script + (seed === 3 ? '' : '-' + seed),
    script,
    seed,
    minutes,
    simOpts: { minutes },
    assert(s, _stats: HeadlessResult['stats'], run) {
      const fail: string[] = [];
      ride(s, run, fail, minutes, false);
      if (script !== 'idle' && (!s.kills || !s.score)) fail.push('No combat');
      if (script === 'follow-cue') {
        if (s.surges !== surgeCount(minutes)) fail.push('Earned ' + s.surges + ' of ' + surgeCount(minutes) + ' surges');
        if (s.deaths) fail.push('Hanged on cue ' + s.deaths + '×');
      } else {
        // Random 2 s efforts sometimes do hold a surge's watts and rpm; they never hold them all.
        if (script === 'mash' ? Number(s.surges) >= surgeCount(minutes) : s.surges || s.captures) fail.push('Free bonus');
        if (s.ending !== 'Whole') fail.push(script + ' left the War Temple ' + s.ending);
        if (count(s.gates) > total(s.gates) / 2) fail.push(script + ' paid ' + s.gates + ' gates');
      }
      if (script === 'z2' && !Number(s.deaths)) fail.push('z2 was never hanged');
      if (script === 'idle' && (s.score || s.deaths || count(s.gates))) fail.push('Idle scored ' + s.score + ', died ' + s.deaths + '×, paid ' + s.gates);
      return fail;
    },
  })),
);

// A first-ever ride with zero presses: the Maw opening, the coach and the triple nudge never block it.
const firstRide: Scenario = {
  name: 'first-ride',
  script: 'follow-cue',
  seed: 5,
  minutes: 20,
  simOpts: { minutes: 20, firstRide: true },
  assert(s, _stats, run) {
    const fail: string[] = [];
    ride(s, run, fail, 20, false);
    return fail;
  },
};

// The autopilot plays the hand (simOpts.autopilot) on top of the follow-cue rider. `demand` keeps the stage's suit and
// never strains; `boost` invests in one suit, holds Strain and pays the most gates; `boost-slip` lets go within 4 s of
// every rise, so the auto-slip catches it; `rites` learns Rites and rolls toward them.
const pilots = ([['demand', 3], ['boost', 3], ['boost-slip', 3], ['rites', 7]] as const).map(
  ([rider, seed]): Scenario => ({
    name: 'pilot32-' + rider,
    script: 'follow-cue',
    seed,
    minutes: 32,
    simOpts: { minutes: 32, autopilot: rider },
    assert(s, _stats, run) {
      const fail: string[] = [];
      ride(s, run, fail, 32, true);
      if (s.deaths) fail.push('Hanged on cue');
      if (!Number(s.heaviesBroken)) fail.push(rider + ' broke no heavies');
      if (rider === 'demand' && count(s.gates) < 3) fail.push('Demand paid only ' + s.gates);
      if (rider === 'boost') {
        if (s.elitePlates !== '2/2') fail.push('Boost broke elite plates ' + s.elitePlates);
        if (count(s.gates) < 4) fail.push('Boost paid only ' + s.gates);
        if (Number(s.strainS) < 120) fail.push('Boost held Strain only ' + s.strainS + ' s');
      }
      if (rider === 'boost-slip') {
        if (Number(s.strainS) < 60) fail.push('Strained only ' + s.strainS + ' s');
        if (!Number(s.slips)) fail.push('boost-slip never slipped');
      }
      if (rider === 'rites') {
        const cast = run.events.filter((e) => e.type === 'ripcord-rite').length;
        if (Number(s.rites) < 3 || cast !== Number(s.rites)) fail.push('Cast ' + s.rites + ' Rites (' + cast + ' events)');
        if (Number(s.fusions) < 10) fail.push('Fused only ' + s.fusions);
        const codex = run.events.filter((e) => e.type === 'ripcord-codex').flatMap((e) => String(e.data?.ids ?? '').split(','));
        if (!codex.some((id) => id.startsWith('rite:'))) fail.push('No Rite reached the codex');
      }
      return fail;
    },
  }),
);

export const scenarios: Scenario[] = [...riders, firstRide, ...pilots];
