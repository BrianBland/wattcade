// RIPCORD's adaptive score, as pure functions of the snapshot. No WebAudio here: audio.ts turns
// the notes into nodes. The bar grid is stretched per segment so every change of load lands on a
// downbeat, and the last bar before it is a four-beat count-in the rider can hear coming.

export type Note = {
  f: number;
  to?: number;
  dur: number;
  vol: number;
  at?: number;
  /** fade-in seconds */ atk?: number;
  wave?: OscillatorType | 'noise';
  filter?: BiquadFilterType;
  q?: number;
};

/** Stacked inharmonic partials: a cracked church bell. */
export const toll = (f: number, vol: number, dur: number, at = 0): Note[] =>
  [1, 2.01, 2.76, 4.07].map((m, i) => ({
    f: f * m,
    dur: dur / (1 + i * 0.45),
    vol: vol / (1 + i),
    at,
  }));
export const thud = (f: number, vol: number, dur: number, at = 0): Note => ({
  f,
  to: f * 0.35,
  dur,
  vol,
  at,
});
export const hiss = (f: number, vol: number, dur: number, at = 0, to?: number, q = 1): Note => ({
  wave: 'noise',
  filter: 'bandpass',
  f,
  to,
  dur,
  vol,
  at,
  q,
});

/** Musical layers, from the bare recovery bed up to the full sprint mix. */
export type Tier = 'rest' | 'drive' | 'hot';
const TIER: Record<string, Tier> = {
  easy: 'rest',
  warm: 'rest',
  float: 'rest',
  vo2off: 'rest',
  tempo: 'drive',
  threshold: 'drive',
  grind: 'drive',
  over: 'drive',
  under: 'drive',
  ramp: 'drive',
  vo2on: 'hot',
  sprint: 'hot',
  spin: 'hot',
  pyramid: 'hot',
};
export const tierOf = (pace: string | undefined): Tier => TIER[pace ?? ''] ?? 'drive';

/** Sixteenth-note length the grid aims for per tier: 120, 128 and 142 BPM. */
const BASE_STEP: Record<Tier, number> = {
  rest: 0.125,
  drive: 0.117,
  hot: 0.106,
};
export const BEAT = 4; // steps per beat
export const BAR = 16; // steps per bar

/** A bar grid counted back from the next change of load: step 0 is that change's downbeat. */
export type Grid = { end: number; step: number };

/**
 * The grid for a segment ending at `end`, seen at time `t`. It keeps the current grid while the
 * end holds still and stretches a new one so the remaining time is a whole number of bars.
 */
export function planGrid(prev: Grid | null, t: number, end: number, pace: string | undefined): Grid {
  if (prev && Math.abs(prev.end - end) < 0.05) return prev;
  const left = Math.max(0.001, end - t);
  const bar = BASE_STEP[tierOf(pace)] * BAR;
  const bars = Math.max(1, Math.round(left / bar));
  return { end, step: Math.min(0.15, Math.max(0.085, left / bars / BAR)) };
}

/** The step index at time t (negative before the change), and its sim time. */
export const stepAt = (g: Grid, t: number): number => Math.floor((t - g.end) / g.step + 1e-6);
export const timeOf = (g: Grid, k: number): number => g.end + k * g.step;

/** Sim times of the four count-in beats and the downbeat for a grid. */
export const countInTimes = (g: Grid): number[] => [-16, -12, -8, -4, 0].map((k) => timeOf(g, k));

export type MusicView = {
  pace: string | undefined;
  /** Band or pace of the next segment, for the count-in's colour. */
  next: string | undefined;
  district: number;
  faction: string | undefined;
  boss: boolean;
  calm: boolean;
  /** 0–1 while a surge or trial is held, else -1. */
  tension: number;
  /** The count-in plays only when a change is coming before the ride ends. */
  countIn: boolean;
};

const HARD = new Set(['fight', 'spin', 'grind', 'chase', 'push', 'threshold', 'vo2on', 'sprint', 'over', 'under']);
export const harder = (next: string | undefined): boolean => HARD.has(next ?? '');

// D phrygian, low octave. One bass note per half bar.
const BASS = [73.42, 73.42, 77.78, 73.42, 87.31, 73.42, 77.78, 69.3];
const SCALE = [293.66, 311.13, 349.23, 392, 440, 466.16, 523.25, 587.33]; // D Eb F G A Bb C D
/** One motif per district, in scale degrees; the faction lifts its starting degree. */
const MOTIFS = [
  [0, 1, 4, 3],
  [4, 5, 3, 1],
  [7, 5, 4, 1],
  [0, 3, 1, 0],
];
const LIFT: Record<string, number> = { Wolf: 0, Blood: 1, Storm: 2, Bell: 4 };
const degree = (d: number): number => SCALE[d % 8]! * 2 ** Math.floor(d / 8);
/** The motif for a district and faction, as frequencies. */
export const motif = (district: number, faction: string | undefined): number[] =>
  MOTIFS[Math.abs(Math.floor(district)) % MOTIFS.length]!.map((d) => degree(d + (LIFT[faction ?? ''] ?? 0)));

/** A short detuned saw chord: the choir stab. */
const stab = (root: number, vol: number, dur: number): Note[] =>
  [1, 1.19, 1.5].flatMap((m) =>
    [0.996, 1.004].map((d): Note => ({
      wave: 'sawtooth',
      filter: 'lowpass',
      f: root * m * d,
      dur,
      vol,
      atk: 0.02,
      q: 1.4,
    })),
  );

/**
 * Every note that starts on step k. Steps are sixteenths; the bar position counts from the
 * downbeat of the next change, so the last bar of any segment is always bar -1.
 */
export function score(v: MusicView, g: Grid, k: number): Note[] {
  const i = ((k % BAR) + BAR) % BAR;
  const bar = Math.floor(k / BAR);
  const tier = v.calm ? 'rest' : tierOf(v.pace);
  const beat = g.step * BEAT;
  const notes: Note[] = [];
  const counting = v.countIn && bar === -1;
  // Drone: a low bell under everything, every bar in a fight, every other bar at rest.
  if (i === 0 && (tier !== 'rest' || bar % 2 === 0)) notes.push(...toll(tier === 'hot' ? 110 : 73.42, 0.02, beat * 6));
  // Bass: long at rest, offbeat eighths in drive, driving eighths when hot.
  const root = BASS[((bar % 4) * 2 + (i >> 3) + 8) % BASS.length]!;
  if (tier === 'rest' ? i === 0 : tier === 'drive' ? i % 4 === 2 : i % 2 === 0)
    notes.push({
      wave: 'sawtooth',
      filter: 'lowpass',
      f: root,
      dur: tier === 'rest' ? beat * 3.5 : g.step * 1.6,
      vol: tier === 'rest' ? 0.03 : 0.042,
      atk: 0.012,
    });
  if (tier !== 'rest') {
    // Kick and toms.
    if (tier === 'hot' ? i % 4 === 0 : i === 0 || i === 7 || i === 10) notes.push(thud(112, 0.085, 0.13));
    if (i === 4 || i === 12)
      notes.push(hiss(1500, 0.045, 0.09, 0, 800, 1.2), {
        wave: 'triangle',
        f: 185,
        to: 130,
        dur: 0.07,
        vol: 0.03,
      });
    if (i === 14 && bar % 2 !== 0) notes.push({ f: 98, to: 70, dur: 0.16, vol: 0.05 });
    // Hats: eighths in drive, double-time sixteenths when hot.
    if (tier === 'hot' || i % 2 === 0) notes.push(hiss(7200, i % 4 === 2 ? 0.024 : 0.012, 0.025, 0, undefined, 2));
  }
  // Choir stabs ride the hot layer.
  if (tier === 'hot' && (i === 0 || i === 10)) notes.push(...stab(bar % 2 ? 233.08 : 146.83, 0.008, beat * 0.7));
  // The district motif, a quiet bell line every fourth bar.
  if (bar % 4 === -2 || bar % 4 === 2) {
    if (i % 4 === 0) notes.push(...toll(motif(v.district, v.faction)[i / 4]!, 0.016, beat * 1.6).slice(0, 2));
  }
  // Boss theme: a tritone organ pedal and a falling line.
  if (v.boss) {
    if (i === 0)
      notes.push(
        ...[73.42, 103.83].map((f): Note => ({
          wave: 'sawtooth',
          filter: 'lowpass',
          f,
          dur: beat * 3.8,
          vol: 0.018,
          atk: 0.08,
        })),
      );
    if (bar % 2 !== 0 && i % 4 === 0)
      notes.push({
        wave: 'triangle',
        f: [293.66, 261.63, 233.08, 207.65][i / 4]!,
        dur: beat * 0.9,
        vol: 0.03,
      });
  }
  // Tension riser while a surge or trial is held: one rising sweep per beat, climbing with progress.
  if (v.tension >= 0 && i % 4 === 0) {
    const p = Math.min(1, v.tension);
    const f = 300 * 2 ** (p * 2.5);
    notes.push({
      ...hiss(f, 0.02 + p * 0.03, beat * 0.95, 0, f * 1.5, 3),
      atk: beat * 0.8,
    });
  }
  // Count-in: four rising ticks in the last bar, a snare fill into a harder change, a crash on the one.
  if (counting && i % 4 === 0) {
    const up = harder(v.next);
    const n = i / 4;
    const f = (up ? [440, 554.37, 659.25, 880] : [587.33, 440, 440, 440])[n]!;
    notes.push(
      { wave: 'triangle', f, dur: 0.09, vol: n === 0 ? 0.07 : 0.06 },
      hiss(2500, 0.045, 0.025, 0, undefined, 8),
    );
  }
  if (counting && harder(v.next) && i >= 12) notes.push(hiss(1700, 0.02 + (i - 12) * 0.008, 0.06, 0, 900, 1.2));
  return notes;
}

/** The downbeat of a change: a crash, plus a low hit if the load is going up. */
export function downbeat(next: string | undefined): Note[] {
  return harder(next)
    ? [thud(96, 0.16, 0.4), hiss(5200, 0.06, 0.7, 0, 2600, 0.6), ...toll(146.83, 0.03, 1.2)]
    : [hiss(4800, 0.035, 0.5, 0, 2400, 0.6), ...toll(293.66, 0.025, 1.0)];
}

/** Composite sounds a frame may start for sim effects, most important first. */
export const MAX_FX_PER_FRAME = 3;
const RANK: Record<string, number> = {
  rip: 0,
  shadow: 0,
  boss: 0,
  objective: 1,
  pick: 1,
  trial: 1,
  roll: 1,
  card: 2,
  knock: 2,
  elite: 2,
  detonate: 3,
  spell: 3,
  tithe: 3,
  break: 4,
  kill: 4,
  slash: 5,
};
export type FxLike = { id: number; at: number; kind: string };
/** New effects worth voicing this frame: unseen, fresh and capped by rank. */
export function freshFx<T extends FxLike>(fx: readonly T[], after: number, t: number): T[] {
  return fx
    .filter((f) => f.id > after && t - f.at < 0.2)
    .sort((a, b) => (RANK[a.kind] ?? 6) - (RANK[b.kind] ?? 6) || a.id - b.id)
    .slice(0, MAX_FX_PER_FRAME);
}

/** Length of the silence carved out before a big hit (the Rip, the Afterimage), clamped to 180–300 ms. */
export const holeFor = (kind: string, power: number): number =>
  Math.min(0.3, Math.max(0.18, kind === 'rip' ? Math.min(8, Math.max(3, power)) * 0.036 : 0.14 + power * 0.03));
