import type { Pace } from './types';

// Effort archetypes (audit §4.1): the pace bands and the segment patterns that fill a stage.
// Pure data. ride.ts reads the bands through tunables, course.ts lays stages out of the patterns.

/** A pace band: tunable prefix (`<name>Ftp`, `<name>Rpm`), default ×FTP and rpm. The twelve-minute
 * ride's prefixes (pace, fight, chase) are kept so its live tuning still applies. */
export const PACES: Readonly<Record<Pace, { name: string; ftp: number; rpm: number }>> = {
  easy: { name: 'easy', ftp: 0.52, rpm: 75 },
  warm: { name: 'warm', ftp: 0.63, rpm: 81 },
  tempo: { name: 'pace', ftp: 0.74, rpm: 86 },
  threshold: { name: 'fight', ftp: 0.94, rpm: 87 },
  spin: { name: 'spin', ftp: 0.78, rpm: 96 },
  grind: { name: 'grind', ftp: 0.96, rpm: 73 },
  under: { name: 'chase', ftp: 0.89, rpm: 85 },
  vo2on: { name: 'vo2', ftp: 1.15, rpm: 94 },
  vo2off: { name: 'vo2Off', ftp: 0.55, rpm: 82 },
  // The go's watts come from the rider's own sprint threshold (bike.sprintFtp); this is the fallback.
  sprint: { name: 'sprint', ftp: 1.2, rpm: 106 },
  float: { name: 'float', ftp: 0.62, rpm: 84 },
  over: { name: 'over', ftp: 1.05, rpm: 90 },
  ramp: { name: 'ramp', ftp: 0.8, rpm: 90 }, // climbs to rampToFtp across the segment
  pyramid: { name: 'pyramid', ftp: 0.7, rpm: 85 }, // + pyramidStepRpm per step
};
/** The optional finish push: the cue asks for these watts and rpm against the stage's load. */
export const PUSH = { name: 'push', ftp: 1.15, rpm: 101 };
/** Recovery paces: judged against a ceiling (Ease off), flat in SIM, never host a trial. */
export const RECOVERY: ReadonlySet<Pace> = new Set<Pace>(['easy', 'vo2off', 'float']);
/** Paces whose load changes inside the segment: calibration never learns from them. */
export const TRANSIENT: ReadonlySet<Pace> = new Set<Pace>(['sprint', 'ramp']);
/** The censer's cadence steps (× pyramidStepRpm above pyramidRpm), one per segment. */
export const PYRAMID_STEPS = [0, 1, 2, 1] as const;
/** Paces a soul trial can sit in: steady work the bonus band rides on top of. */
export const TRIALABLE: ReadonlySet<Pace> = new Set<Pace>(['tempo', 'spin', 'threshold', 'grind']);

export type ArchetypeId =
  | 'easy'
  | 'warm'
  | 'tempo'
  | 'threshold'
  | 'vo2'
  | 'sprint-ladder'
  | 'grind'
  | 'spin'
  | 'over-under'
  | 'ramp'
  | 'pyramid';
export type Role = 'main' | 'on' | 'off' | 'go' | 'float' | 'over' | 'under' | 'step';
export type Part = { len: number; pace: Pace; role: Role };

/** Segment timing in seconds, read from tunables once when the course is built. Each range keeps
 * every segment ≥ 8 s, so every change is on screen as `next` for at least the warning time. */
export type Timing = {
  thresholdOnS: number;
  vo2OnS: number;
  sprintOnS: number;
  overOnS: number;
  surgeS: number;
};
export const TIMING: Readonly<Record<keyof Timing, readonly [def: number, lo: number, hi: number]>> = {
  thresholdOnS: [45, 30, 52],
  vo2OnS: [30, 20, 40],
  sprintOnS: [8, 8, 12],
  overOnS: [30, 20, 40],
  surgeS: [15, 12, 20],
};
export const DEFAULT_TIMING = Object.fromEntries(Object.entries(TIMING).map(([k, [d]]) => [k, d])) as Timing;
export function readTiming(num: (k: string, d: number, lo: number, hi: number, step: number) => () => number): Timing {
  const out = {} as Timing;
  for (const [k, [d, lo, hi]] of Object.entries(TIMING)) out[k as keyof Timing] = num(k, d, lo, hi, 1)();
  return out;
}

const repeat = (n: number, parts: readonly Part[]) => Array.from({ length: n }, () => parts).flat();
const steady = (pace: Pace) => () => [{ len: 60, pace, role: 'main' as const }];

/** Each archetype's stage length and segments. Patterns repeat to fill the stage. */
export const ARCHETYPES: Readonly<Record<ArchetypeId, { len: 60 | 120; parts(t: Timing): Part[] }>> = {
  easy: { len: 60, parts: steady('easy') },
  warm: { len: 60, parts: steady('warm') },
  tempo: { len: 60, parts: steady('tempo') },
  spin: { len: 60, parts: steady('spin') },
  grind: { len: 60, parts: steady('grind') },
  ramp: { len: 60, parts: steady('ramp') },
  threshold: {
    len: 60,
    parts: (t) => [
      { len: t.thresholdOnS, pace: 'threshold', role: 'on' },
      { len: 60 - t.thresholdOnS, pace: 'float', role: 'float' },
    ],
  },
  vo2: {
    len: 120,
    parts: (t) =>
      repeat(2, [
        { len: t.vo2OnS, pace: 'vo2on', role: 'on' },
        { len: 60 - t.vo2OnS, pace: 'vo2off', role: 'off' },
      ]),
  },
  'sprint-ladder': {
    len: 60,
    parts: (t) =>
      repeat(3, [
        { len: t.sprintOnS, pace: 'sprint', role: 'go' },
        { len: 20 - t.sprintOnS, pace: 'float', role: 'float' },
      ]),
  },
  'over-under': {
    len: 120,
    parts: (t) =>
      repeat(2, [
        { len: t.overOnS, pace: 'over', role: 'over' },
        { len: 60 - t.overOnS, pace: 'under', role: 'under' },
      ]),
  },
  pyramid: { len: 60, parts: () => PYRAMID_STEPS.map(() => ({ len: 15, pace: 'pyramid' as const, role: 'step' as const })) },
};

/** The load (×FTP) a follow-cue rider is asked for at a pace, at the tunables' defaults. The
 * director balances zones with it. A surge asks for `PUSH.ftp` on top of any work pace. */
export const askFtp = (pace: Pace, u = 0.5, surge = false) =>
  surge ? PUSH.ftp : pace === 'ramp' ? PACES.ramp.ftp + (RAMP_TO - PACES.ramp.ftp) * u : PACES[pace].ftp;
export const RAMP_TO = 1;
/** Hard work for spacing: two hard stages need recovery between them. */
export const HARD_FTP = 0.92;
export const isHard = (pace: Pace) => (pace === 'ramp' ? RAMP_TO : PACES[pace].ftp) >= HARD_FTP;
