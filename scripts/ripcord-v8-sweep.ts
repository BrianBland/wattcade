// RIPCORD v8 balance sweep (DESIGN §9): archetypes × seeds × ride lengths × trainer modes, headless, flag on.
//   npx tsx scripts/ripcord-v8-sweep.ts [--seeds 30] [--minutes 32] [--mode resistance|erg] [--riders a,b] [--tune k=v,…] [--flow]
// Prints one row per rider: gates paid, endings, deaths, extra work vs the no-press rider, strain seconds, slips,
// Rites, and (with --flow) the mean flow per district (metres ÷ free-run metres) the gates are fitted against.
import { createGameSession, DataHub, testProfile, TuningRegistry } from '../src/core';
import type { TrainerCapabilities } from '../src/contracts';
import { InputHub } from '../src/input';
import { module as game } from '../src/games/ripcord/index';
import type { State } from '../src/games/ripcord/sim/game';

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
  minutes = Number(arg('minutes', '32')) as 20 | 32 | 45,
  mode = arg('mode', 'resistance'),
  showFlow = process.argv.includes('--flow');
const riders = arg('riders', RIDERS.map((r) => r.name).join(',')).split(',').map((n) => RIDERS.find((r) => r.name === n)!);
const tune = Object.fromEntries(
  arg('tune', '')
    .split(',')
    .filter(Boolean)
    .map((kv) => kv.split('=') as [string, string])
    .map(([k, v]) => ['ripcord.' + k, Number(v)]),
);

export type RideResult = {
  gates: number;
  max: number;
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

export function rideOnce(r: Rider, seed: number, min: 20 | 32 | 45, trainer = 'resistance', overrides: Record<string, number> = {}): RideResult {
  let dataHub: DataHub | undefined;
  if (CAPS[trainer]) {
    dataHub = new DataHub();
    dataHub.capabilities = () => CAPS[trainer];
  }
  const profile = testProfile();
  const tuning = new TuningRegistry({ profileId: profile.id, storage: null });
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
  for (const [k, v] of Object.entries(overrides)) tuning.set(k, v);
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
  const [g, m] = String(sum.gates ?? '0/0').split('/').map(Number);
  return {
    gates: g,
    max: m,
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

function main() {
  const base = new Map<number, number>();
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) + '%' : '-');
  console.log(`RIPCORD v8 sweep: ${seeds} seeds × ${minutes} min, ${mode}${Object.keys(tune).length ? ', ' + JSON.stringify(tune) : ''}`);
  console.log('| Rider | Gates paid | Outer gates | Fallen | Crippled | Whole | Deaths (mean) | Extra work | Strain s | Slips | Rites | Over cap |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of riders) {
    const rows: RideResult[] = [];
    for (let seed = 1; seed <= seeds; seed++) {
      const x = rideOnce(r, seed, minutes, mode, tune);
      rows.push(x);
      if (r.name === 'no-press') base.set(seed, x.kj);
    }
    const n = rows.length;
    const gates = rows.reduce((a, x) => a + x.gates, 0),
      max = rows.reduce((a, x) => a + x.max, 0);
    const outer = rows.reduce((a, x) => a + Math.min(x.gates, x.max - 1), 0);
    const count = (e: string) => rows.filter((x) => x.ending === e).length;
    const extra = base.size
      ? rows.reduce((a, x, i) => a + (x.kj - (base.get(i + 1) ?? x.kj)) / (base.get(i + 1) ?? x.kj), 0) / n
      : NaN;
    const mean = (f: (x: RideResult) => number) => Math.round((rows.reduce((a, x) => a + f(x), 0) / n) * 10) / 10;
    console.log(
      `| ${r.name} | ${pct(gates, max)} | ${pct(outer, rows.reduce((a, x) => a + x.max - 1, 0))} | ${pct(count('Fallen'), n)} | ${pct(count('Crippled'), n)} | ${pct(count('Whole'), n)} | ${mean((x) => x.deaths)} | ${Number.isFinite(extra) ? (extra * 100).toFixed(1) + '%' : '-'} | ${mean((x) => x.strainS)} | ${mean((x) => x.slips)} | ${mean((x) => x.rites)} | ${Math.max(...rows.map((x) => x.overCap)) > 1e-6 ? 'YES' : 'no'} |`,
    );
    if (showFlow) {
      const k = Math.max(...rows.map((x) => x.flows.length));
      const cols = Array.from({ length: k }, (_, j) => {
        const v = rows.map((x) => x.flows[j]).filter((f) => f !== undefined);
        return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) : '-';
      });
      console.log(`|   ↳ ${r.name} flow per district (metres ÷ free run) | ${cols.join(' · ')} |`);
    }
    if (process.argv.includes('--fit')) {
      // Share of outer districts (and of hearts) whose flow reaches each candidate gate share.
      const outer = rows.flatMap((x) => x.flows.slice(0, -1)),
        heart = rows.map((x) => x.flows.at(-1) ?? 0);
      const at = (list: number[], g: number) => pct(list.filter((f) => f >= g).length, list.length);
      const gs = [0.5, 0.54, 0.58, 0.6, 0.62, 0.64, 0.66, 0.68, 0.7, 0.72, 0.75, 0.78];
      console.log(`|   ↳ ${r.name} outer paid at gate ${gs.map((g) => g + ':' + at(outer, g)).join(' ')} | heart ${gs.map((g) => g + ':' + at(heart, g)).join(' ')} |`);
    }
  }
}
if (process.argv[1]?.endsWith('ripcord-v8-sweep.ts')) main();
