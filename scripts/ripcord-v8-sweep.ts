// RIPCORD v8 balance sweep (DESIGN §9, retargeted 2026-12-21): archetypes × seeds × ride lengths × trainer modes,
// headless, flag on.
//   npx tsx scripts/ripcord-v8-sweep.ts [--seeds 30] [--minutes 32] [--mode resistance|erg] [--riders a,b] [--tune k=v,…]
//     [--profile curve|plain] [--jobs 8] [--flow] [--fit]
// Prints one row per rider: gates paid, War Temple plates and elite plates broken, endings, deaths, extra work vs the
// no-press rider, strain seconds, slips, Rites, and a pass/fail column against the §9 targets. `--profile curve` (the
// default) rides a rider with hard efforts on record at the typical curve shape, so the personal ceiling binds on short
// hard reps; `plain` has no power curve (the FTP fallback caps everything above FTP).
import { spawn } from 'node:child_process';
import { createGameSession, DataHub, testProfile, TuningRegistry } from '../src/core';
import type { Profile, TrainerCapabilities } from '../src/contracts';
import { InputHub } from '../src/input';
import { module as game } from '../src/games/ripcord/index';
import type { State } from '../src/games/ripcord/sim/game';
import { POWER_DURATIONS, TYPICAL_SHAPE } from '../src/progression/powerProfile';

type Rider = { name: string; script: string; autopilot?: string };
const RIDERS: Rider[] = [
  { name: 'no-press', script: 'follow-cue' },
  { name: 'demand', script: 'follow-cue', autopilot: 'demand' },
  { name: 'boost', script: 'follow-cue', autopilot: 'boost' },
  { name: 'boost-slip', script: 'follow-cue', autopilot: 'boost-slip' },
  { name: 'z2', script: 'z2' },
  { name: 'mash', script: 'mash' },
];
const CAPS: Record<string, TrainerCapabilities | null> = { resistance: null, erg: { erg: true, resistance: false, sim: false } };

function arg(k: string, d: string) {
  const i = process.argv.indexOf('--' + k);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : d;
}
const seeds = Number(arg('seeds', '30')),
  first = Number(arg('first', '1')),
  minutes = Number(arg('minutes', '32')) as 20 | 32 | 45,
  mode = arg('mode', 'resistance'),
  profileKind = arg('profile', 'curve'),
  jobs = Number(arg('jobs', '1')),
  showFlow = process.argv.includes('--flow');
const riders = arg('riders', RIDERS.map((r) => r.name).join(',')).split(',').map((n) => RIDERS.find((r) => r.name === n)!);
const tuneArg = arg('tune', '');
const tune = Object.fromEntries(
  tuneArg
    .split(',')
    .filter(Boolean)
    .map((kv) => kv.split('=') as [string, string])
    .map(([k, v]) => ['ripcord.' + k, Number(v)]),
);

/** A rider with a hard effort on record at every tracked duration, at the typical curve shape (FTP 200). */
export function curveProfile(): Profile {
  const p = testProfile();
  const bests = Object.fromEntries(
    POWER_DURATIONS.map((d) => [String(d), { allTime: { w: Math.round(p.ftp * TYPICAL_SHAPE[d]), at: 0, gameId: 'sweep' }, recent: [] }]),
  );
  return { ...p, power: { v: 1, bests, rides: 10, lastRideAt: 0 } };
}

export type RideResult = {
  seed: number;
  gates: number;
  max: number;
  plates: number;
  platesMax: number;
  elitePlates: number;
  elitePlatesMax: number;
  ending: string;
  deaths: number;
  kj: number;
  strainS: number;
  strainPeak: number;
  slips: number;
  rites: number;
  flows: number[];
  /** Largest strained ERG/resistance target seen above the cap, ×FTP (≤ 0 = never above). */
  overCap: number;
};

const pair = (v: unknown) => String(v ?? '0/0').split('/').map(Number) as [number, number];

export function rideOnce(r: Rider, seed: number, min: 20 | 32 | 45, trainer = 'resistance', overrides: Record<string, number> = {}, kind = 'curve'): RideResult {
  let dataHub: DataHub | undefined;
  if (CAPS[trainer]) {
    dataHub = new DataHub();
    dataHub.capabilities = () => CAPS[trainer];
  }
  const profile = kind === 'plain' ? testProfile() : curveProfile();
  // Overrides go in as saved values, so tunables read once at the ride's start (plans, room sizes) take them too.
  const saved = JSON.stringify(overrides);
  const storage = { getItem: (k: string) => (k.endsWith('.ripcord') ? saved : null), setItem() {}, removeItem() {} };
  const tuning = new TuningRegistry({ profileId: profile.id, storage });
  const s = createGameSession({
    game,
    profile,
    input: new InputHub(),
    fake: { script: r.script },
    seed,
    simOpts: { minutes: min, v8: true, ...(r.autopilot ? { autopilot: r.autopilot } : {}) },
    tuningRegistry: tuning,
    ...(dataHub ? { dataHub } : {}),
  });
  const flows: number[] = [];
  let district = -1,
    last: State['v8'] | undefined,
    overCap = -1;
  const steps = min * 60 * 30;
  for (let i = 0; i < steps && !s.sim.isOver(); i++) {
    s.step(1);
    if (i % 15) continue;
    const st = s.sim.snapshot() as State;
    const v = st.v8;
    if (!v) continue;
    const st8 = v.strain;
    if (st8.applied > 0) overCap = Math.max(overCap, st8.applied - st8.cap);
    const d = v.gate?.district ?? -1;
    if (d !== district) {
      if (last?.gate) flows.push(last.gate.flow);
      district = d;
    }
    last = v;
  }
  if (last?.gate) flows.push(last.gate.flow);
  const rec = s.finish();
  const sum = rec.gameSummary;
  const [g, m] = pair(sum.gates);
  const [p, pm] = pair(sum.plates);
  const [e, em] = pair(sum.elitePlates);
  return {
    seed,
    gates: g,
    max: m,
    plates: p,
    platesMax: pm,
    elitePlates: e,
    elitePlatesMax: em,
    ending: String(sum.ending ?? 'none'),
    deaths: Number(sum.deaths),
    kj: rec.stats.kj,
    strainS: Number(sum.strainS),
    strainPeak: Number(sum.strainPeak),
    slips: Number(sum.slips),
    rites: Number(sum.sacrifices),
    flows,
    overCap,
  };
}

/** Rides `r` over `list` seeds, in this process or in `jobs` child processes. */
async function rideMany(r: Rider, list: number[]): Promise<RideResult[]> {
  if (jobs <= 1 || list.length < 2) return list.map((seed) => rideOnce(r, seed, minutes, mode, tune, profileKind));
  const chunks: number[][] = Array.from({ length: Math.min(jobs, list.length) }, () => []);
  list.forEach((seed, i) => chunks[i % chunks.length].push(seed));
  const parts = await Promise.all(
    chunks.map(
      (c) =>
        new Promise<RideResult[]>((done, fail) => {
          const argv = ['tsx', process.argv[1], '--worker', r.name, '--list', c.join(','), '--minutes', String(minutes), '--mode', mode, '--profile', profileKind];
          if (tuneArg) argv.push('--tune', tuneArg);
          const child = spawn('npx', argv, { stdio: ['ignore', 'pipe', 'inherit'] });
          let out = '';
          child.stdout.on('data', (b) => (out += b));
          child.on('exit', (code) => (code ? fail(new Error('worker ' + code)) : done(JSON.parse(out.trim().split('\n').at(-1)!))));
        }),
    ),
  );
  return parts.flat().sort((a, b) => a.seed - b.seed);
}

/** The §9 targets (retargeted 2026-12-21), as a pass/fail note per rider. */
function verdict(name: string, x: { gates: number; fallen: number; crippled: number; whole: number; deaths: number; extra: number; overCap: boolean }, noPressGates: number) {
  const fails: string[] = [];
  const need = (ok: boolean, why: string) => ok || fails.push(why);
  if (['no-press', 'demand', 'boost', 'boost-slip'].includes(name)) need(x.deaths === 0, 'deaths');
  // A lucky dealt hand may break one plate without a press.
  if (name === 'no-press') need(x.whole >= 0.9 && x.fallen === 0, 'Whole ≥ 90, never Fallen');
  if (name === 'demand') {
    need(x.gates >= 0.6 && x.gates <= 0.8, 'gates 60–80');
    need(x.crippled >= 0.75, 'Crippled ≥ 75');
    need(x.fallen <= 0.15, 'Fallen ≤ 15');
  }
  if (name === 'boost') {
    need(x.gates >= 0.9, 'gates ≥ 90');
    need(x.fallen >= 0.85, 'Fallen ≥ 85');
    need(x.extra >= 0.04 && x.extra <= 0.08, 'extra 4–8');
    need(!x.overCap, 'cap');
  }
  if (name === 'boost-slip') {
    need(x.gates >= 0.45 && x.gates <= 0.8, 'gates 45–80');
    need(x.fallen <= 0.15, 'Fallen ≤ 15');
    need(x.extra < 0.01, 'extra < 1');
  }
  if (name === 'z2') {
    need(x.gates <= 0.15, 'gates ≤ 15');
    need(x.whole >= 0.999, 'Whole');
  }
  if (name === 'mash') {
    need(x.fallen === 0, 'never Fallen');
    need(x.gates <= noPressGates + 1e-9, 'gates ≤ no-press');
  }
  return fails.length ? 'FAIL ' + fails.join(', ') : 'pass';
}

async function main() {
  const base = new Map<number, number>();
  let noPressGates = NaN;
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) + '%' : '-');
  const list = Array.from({ length: seeds }, (_, i) => first + i);
  console.log(`RIPCORD v8 sweep: ${seeds} seeds × ${minutes} min, ${mode}, ${profileKind} profile${Object.keys(tune).length ? ', ' + JSON.stringify(tune) : ''}`);
  console.log('| Rider | Gates paid | Temple plates | Elite plates | Fallen | Crippled | Whole | Deaths (mean) | Extra work | Strain s | Slips | Rites | Over cap | §9 |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  // The no-press rider rides first: it is the extra-work baseline and the masher's gates bar.
  const order = [...riders].sort((a, b) => (a.name === 'no-press' ? -1 : b.name === 'no-press' ? 1 : 0));
  const all = await Promise.all(order.map((r) => rideMany(r, list)));
  order.forEach((r, k) => {
    const rows = all[k];
    if (r.name === 'no-press') for (const x of rows) base.set(x.seed, x.kj);
    const n = rows.length;
    const sum = (f: (x: RideResult) => number) => rows.reduce((a, x) => a + f(x), 0);
    const gates = sum((x) => x.gates),
      max = sum((x) => x.max);
    const count = (e: string) => rows.filter((x) => x.ending === e).length;
    const extra = base.size ? sum((x) => (x.kj - (base.get(x.seed) ?? x.kj)) / (base.get(x.seed) ?? x.kj)) / n : NaN;
    const mean = (f: (x: RideResult) => number) => Math.round((sum(f) / n) * 10) / 10;
    const over = Math.max(...rows.map((x) => x.overCap)) > 1e-6;
    if (r.name === 'no-press') noPressGates = max ? gates / max : 0;
    const v = verdict(
      r.name,
      { gates: max ? gates / max : 0, fallen: count('Fallen') / n, crippled: count('Crippled') / n, whole: count('Whole') / n, deaths: sum((x) => x.deaths), extra, overCap: over },
      noPressGates,
    );
    console.log(
      `| ${r.name} | ${pct(gates, max)} | ${pct(sum((x) => x.plates), sum((x) => x.platesMax))} | ${pct(sum((x) => x.elitePlates), sum((x) => x.elitePlatesMax))} | ${pct(count('Fallen'), n)} | ${pct(count('Crippled'), n)} | ${pct(count('Whole'), n)} | ${mean((x) => x.deaths)} | ${Number.isFinite(extra) ? (extra * 100).toFixed(1) + '%' : '-'} | ${mean((x) => x.strainS)} | ${mean((x) => x.slips)} | ${mean((x) => x.rites)} | ${over ? 'YES' : 'no'} | ${v} |`,
    );
    if (process.argv.includes('--rows'))
      console.log(`|   ↳ ${r.name} rides (gates/max plates/max ending) | ${rows.map((x) => x.gates + '/' + x.max + ' ' + x.plates + '/' + x.platesMax + ' ' + x.ending[0]).join(' · ')} |`);
    if (showFlow) {
      const k2 = Math.max(...rows.map((x) => x.flows.length));
      const cols = Array.from({ length: k2 }, (_, j) => {
        const f = rows.map((x) => x.flows[j]).filter((y) => y !== undefined);
        return f.length ? (f.reduce((a, b) => a + b, 0) / f.length).toFixed(2) : '-';
      });
      console.log(`|   ↳ ${r.name} flow per district (metres ÷ free run) | ${cols.join(' · ')} |`);
    }
    if (process.argv.includes('--fit')) {
      // Share of districts whose flow reaches each candidate gate share.
      const outer = rows.flatMap((x) => x.flows);
      const at = (l: number[], g: number) => pct(l.filter((f) => f >= g).length, l.length);
      const gs = [0.5, 0.54, 0.58, 0.6, 0.62, 0.64, 0.66, 0.68, 0.7, 0.72, 0.75, 0.78];
      console.log(`|   ↳ ${r.name} paid at gate ${gs.map((g) => g + ':' + at(outer, g)).join(' ')} |`);
    }
  });
}

if (process.argv[1]?.endsWith('ripcord-v8-sweep.ts')) {
  const worker = arg('worker', '');
  if (worker) {
    const r = RIDERS.find((x) => x.name === worker)!;
    const out = arg('list', '')
      .split(',')
      .map(Number)
      .map((seed) => rideOnce(r, seed, minutes, mode, tune, profileKind));
    process.stdout.write(JSON.stringify(out) + '\n');
  } else void main();
}
