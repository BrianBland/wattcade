import {
  ARCHETYPES,
  DEFAULT_TIMING,
  RECOVERY,
  TRIALABLE,
  askFtp,
  isHard,
  type ArchetypeId,
  type Part,
  type Role,
  type Timing,
} from './archetypes';
import type {
  BossId,
  Course,
  CourseAt,
  CourseOptions,
  CourseWindow,
  OfferKind,
  Pace,
  Segment,
  SetPieceId,
  Soul,
  Stage,
  SurgeKind,
} from './types';

// The road, enemy waves and the trainer share one clock. Only the stage segments can request
// load. Quick jumps, combat RNG and rerolls never do.
type Row = readonly [at: number, pace: Pace, label: string, surge?: SurgeKind];
type Room = {
  name: string;
  piece: SetPieceId;
  faction: Soul; // two extra teeth of the local soul. The campaign never edits a held soul.
  rows: readonly Row[];
  trialAt?: number;
  draftAt?: number;
  offer?: OfferKind;
  boss?: BossId;
};

// Today's twelve-minute cathedral, one 60 s stage per room. `pace` is today's band through the
// ride's legacy table (tempo = pace, threshold = fight, under = chase).
const cathedral: readonly Room[] = [
  { name: 'Antenna Roofs', piece: 'bellyard', faction: 'Siren', rows: [[0, 'easy', 'Signal up']] },
  {
    name: 'Puppet march',
    piece: 'rooftops',
    faction: 'Blood',
    rows: [
      [0, 'warm', 'Puppet march'],
      [36, 'tempo', 'Roof run'],
    ],
  },
  {
    name: 'Kennel train',
    piece: 'kennel',
    faction: 'Maw',
    trialAt: 30,
    rows: [
      [0, 'tempo', 'The kennels'],
      [22, 'spin', 'Hound rush'],
      [50, 'warm', 'Underpass'],
    ],
  },
  {
    name: 'Night market',
    piece: 'market',
    faction: 'Volt',
    draftAt: 3,
    offer: 'mutation',
    rows: [
      [0, 'warm', 'Night market'],
      [37, 'tempo', 'Gate climb'],
    ],
  },
  {
    name: 'Riot line',
    piece: 'procession',
    faction: 'Maw',
    trialAt: 14,
    rows: [
      [0, 'threshold', 'Shield wall'],
      [45, 'threshold', 'Soul hunt', 'capture'],
    ],
  },
  {
    name: 'Bone ferry',
    piece: 'ferry',
    faction: 'Blood',
    draftAt: 7,
    offer: 'mutation',
    rows: [[0, 'easy', 'Bone ferry']],
  },
  {
    name: 'Holo hall',
    piece: 'mirror',
    faction: 'Volt',
    trialAt: 30,
    rows: [
      [0, 'tempo', 'Holo panels'],
      [20, 'spin', 'Twin blades'],
      [50, 'tempo', 'Broken glass'],
    ],
  },
  {
    name: 'Crane foundry',
    piece: 'foundry',
    faction: 'Siren',
    rows: [
      [0, 'grind', 'Iron ascent'],
      [45, 'grind', 'Sealed core', 'seal'],
    ],
  },
  {
    name: 'Cult march',
    piece: 'censer',
    faction: 'Maw',
    draftAt: 7,
    offer: 'legendary',
    rows: [[0, 'easy', 'Cult march']],
  },
  {
    name: 'War Temple',
    piece: 'archbishop',
    faction: 'Siren',
    boss: 'archbishop',
    trialAt: 30,
    rows: [
      [0, 'under', 'Pursuit'],
      [23, 'threshold', 'Siege'],
      [50, 'tempo', 'Cross the spine'],
    ],
  },
  {
    name: 'Last chase',
    piece: 'nave',
    faction: 'Blood',
    boss: 'archbishop',
    trialAt: 14,
    rows: [
      [0, 'under', 'Last chase'],
      [45, 'under', 'Soul hunt', 'capture'],
    ],
  },
  { name: 'Daybreak', piece: 'escape', faction: 'Volt', rows: [[0, 'easy', 'Daybreak']] },
];

function stages(rooms: readonly Room[], len = 60): Stage[] {
  return rooms.map(({ rows, ...room }, index) => ({
    ...room,
    index,
    start: index * len,
    len,
    district: 0,
    districtName: 'Clockwork cathedral',
    theme: room.piece,
    segments: rows.map(([at, pace, label, surge], i): Segment => {
      const seg: Segment = { at, len: (rows[i + 1]?.[0] ?? len) - at, pace, label };
      if (surge) seg.surge = surge;
      return seg;
    }),
  }));
}

/** A course over contiguous stages. The 1e-6 slack matches the original room clock. */
export function makeCourse(list: readonly Stage[]): Course {
  const last = list[list.length - 1];
  const duration = last.start + last.len;
  function at(t: number): CourseAt {
    let i = 0;
    while (list[i + 1] && t + 1e-6 >= list[i + 1].start) i++;
    const stage = list[i];
    const sec = Math.max(0, t - stage.start);
    const segs = stage.segments;
    let j = 0;
    while (segs[j + 1] && sec + 1e-6 >= segs[j + 1].at) j++;
    const seg = segs[j];
    const inS = Math.max(0, seg.at + seg.len - sec);
    const after = segs[j + 1] ? { stage, seg: segs[j + 1] } : list[i + 1] && { stage: list[i + 1], seg: list[i + 1].segments[0] };
    return { stage, sec, seg, segSec: sec - seg.at, next: after ? { ...after, inS } : undefined };
  }
  function window(t: number, aheadS: number): CourseWindow {
    const out: CourseWindow = [];
    for (const stage of list)
      for (const seg of stage.segments) {
        const start = stage.start + seg.at,
          end = start + seg.len;
        if (end <= t + 1e-6 || start >= t + aheadS) continue; // the same slack as at()
        out.push(seg.surge ? { start, end, pace: seg.pace, label: seg.label, surge: seg.surge } : { start, end, pace: seg.pace, label: seg.label });
      }
    return out;
  }
  return { duration, stages: list, at, window };
}

// ---------- the ride director (20, 32 and 45 minutes) ----------
// An entry, districts drawn from shuffle bags, the Archbishop across the last boundary, then
// daybreak. Every candidate course is checked (`audit`) and the first that passes is ridden.

type PieceDef = { arch: ArchetypeId; name: string; faction: Soul; words: Partial<Record<Role, string>> };
/** Set pieces (audit §4.2): the archetype each one rides, its title and its segment labels. */
export const PIECES: Readonly<Record<SetPieceId, PieceDef>> = {
  bellyard: { arch: 'easy', name: 'Antenna Roofs', faction: 'Siren', words: { main: 'Signal up' } },
  procession: { arch: 'threshold', name: 'Riot line', faction: 'Maw', words: { on: 'Split shields', float: 'Regroup' } },
  kennel: { arch: 'spin', name: 'Kennel train', faction: 'Maw', words: { main: 'Outrun the crates' } },
  foundry: { arch: 'grind', name: 'Crane foundry', faction: 'Siren', words: { main: 'Swing the crane' } },
  organ: { arch: 'vo2', name: 'Coil battery', faction: 'Blood', words: { on: 'Charge a coil', off: 'Coils fire' } },
  rooftops: { arch: 'sprint-ladder', name: 'Rooftops', faction: 'Blood', words: { go: 'Leap', float: 'Land' } },
  counterweight: {
    arch: 'over-under',
    name: 'Counterweight',
    faction: 'Siren',
    words: { over: 'Haul a floor', under: 'Hold the line' },
  },
  ferry: { arch: 'easy', name: 'Bone ferry', faction: 'Blood', words: { main: 'Bone ferry' } },
  market: { arch: 'easy', name: 'Night market', faction: 'Volt', words: { main: 'Night market' } },
  mirror: { arch: 'tempo', name: 'Holo hall', faction: 'Volt', words: { main: 'Smash the holos' } },
  censer: { arch: 'pyramid', name: 'Piston pump', faction: 'Maw', words: { step: 'Pump the piston' } },
  nave: { arch: 'ramp', name: 'Collapsing spine', faction: 'Blood', words: { main: 'Outrun the scrap' } },
  choir: { arch: 'tempo', name: 'Signal mast', faction: 'Siren', words: { main: 'Hold the signal' } },
  elite: { arch: 'threshold', name: 'Elite', faction: 'Maw', words: { on: 'Break the guard' } },
  archbishop: {
    arch: 'over-under',
    name: 'War Temple',
    faction: 'Siren',
    words: { over: 'Break its legs', under: 'Hold the line' },
  },
  escape: { arch: 'easy', name: 'Daybreak', faction: 'Volt', words: { main: 'Daybreak' } },
};
const ROLE: Record<Role, string> = {
  main: '',
  on: 'Push',
  off: 'Breathe',
  go: 'Sprint',
  float: 'Float',
  over: 'Over',
  under: 'Under',
  step: '',
};
const STEP_WORDS = ['Pump low', 'Pump higher', 'Top stroke', 'Ease back'];
/** Pieces with their own look in render/scene.ts; others wear their district's theme. */
const LOOKS: ReadonlySet<SetPieceId> = new Set<SetPieceId>([
  'bellyard',
  'rooftops',
  'kennel',
  'market',
  'procession',
  'ferry',
  'mirror',
  'foundry',
  'censer',
  'archbishop',
  'nave',
  'escape',
]);

type District = { name: string; theme: SetPieceId; faction: Soul; boss: BossId };
const DISTRICTS: readonly District[] = [
  { name: 'Kennel Line', theme: 'kennel', faction: 'Maw', boss: 'kennelmaster' },
  { name: 'Red Quarter', theme: 'market', faction: 'Blood', boss: 'market-saint' },
  { name: 'Foundry', theme: 'foundry', faction: 'Siren', boss: 'foundry-abbot' },
  { name: 'Ossuary', theme: 'mirror', faction: 'Volt', boss: 'ossuary-queen' },
];
/** Player-facing boss names (v4 cyber-metal theme; the ids stay). */
export const ELITE_NAMES: Record<BossId, string> = {
  kennelmaster: 'Kennelmaster',
  'market-saint': 'The Broker',
  'foundry-abbot': 'The Foreman',
  'ossuary-queen': 'The Scrap Queen',
  archbishop: 'War Temple',
};
/** Player-facing district names. `districtName` stays the internal key the renderers match on. */
const DISTRICT_LABELS: Record<string, string> = {
  'Bell yard': 'Antenna Roofs',
  'Kennel Line': 'Maglev Kennels',
  'Red Quarter': 'Night Market',
  Foundry: 'Bone Foundry',
  Ossuary: 'Scrapyard',
  Cathedral: 'The Heart',
  'Clockwork cathedral': 'The Heart',
  Daybreak: 'Daybreak',
};
export const districtLabel = (stage: Pick<Stage, 'districtName'>) => DISTRICT_LABELS[stage.districtName] ?? stage.districtName;
/** Work pieces a district draws from: 60 s stages, 120 s intervals and recoveries. */
export const WORK: readonly SetPieceId[] = ['kennel', 'mirror', 'censer', 'choir', 'procession', 'foundry', 'rooftops'];
export const BIG: readonly SetPieceId[] = ['organ', 'counterweight'];
export const REST: readonly SetPieceId[] = ['market', 'ferry'];

/** District kinds per ride length (§4.3). The Archbishop holds the last district. */
type Kind = 'elite' | 'interval' | 'boss' | 'cathedral';
const PLANS: Record<20 | 32 | 45, { entry: number; kinds: readonly Kind[]; cooldown: boolean; extra: boolean }> = {
  20: { entry: 3, kinds: ['elite', 'interval', 'cathedral'], cooldown: false, extra: false },
  32: { entry: 4, kinds: ['elite', 'interval', 'interval', 'elite', 'cathedral'], cooldown: true, extra: false },
  45: {
    entry: 5,
    kinds: ['elite', 'interval', 'elite', 'boss', 'interval', 'elite', 'cathedral'],
    cooldown: true,
    extra: true,
  },
};
/** How many surge finishes a ride of this length holds: one per elite, one per boss phase. */
export function surgeCount(minutes: 12 | 20 | 32 | 45) {
  if (minutes === 12) return 3;
  const kinds = PLANS[minutes].kinds;
  return kinds.filter((k) => k === 'elite' || k === 'boss').length + 2;
}

/** A stage before it gets its place on the clock. */
type Draft = Omit<Stage, 'index' | 'start'>;

function bag<T>(items: readonly T[], rng: () => number) {
  let pool: T[] = [];
  return {
    draw(skip?: (v: T) => boolean): T {
      if (!pool.length) pool = shuffle([...items], rng);
      const i = skip ? pool.findIndex((v) => !skip(v)) : 0;
      return pool.splice(i < 0 ? 0 : i, 1)[0];
    },
  };
}
function shuffle<T>(list: T[], rng: () => number) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function make(
  piece: SetPieceId,
  d: { name: string; theme: SetPieceId; faction?: Soul; index: number },
  timing: Timing,
  o: { arch?: ArchetypeId; parts?: Part[]; name?: string; surge?: [SurgeKind, string]; words?: PieceDef['words'] } = {},
): Draft {
  const def = PIECES[piece];
  const arch = o.arch ?? def.arch;
  const parts = o.parts ?? ARCHETYPES[arch].parts(timing);
  const words = { ...def.words, ...o.words };
  const name = o.name ?? def.name;
  let steps = 0;
  const label = (p: Part) =>
    p.role === 'step' ? STEP_WORDS[steps++ % 4] : (words[p.role] ?? (p.role === 'main' ? name : ROLE[p.role]));
  const rows = parts.map((p) => ({ ...p, label: label(p) }));
  if (o.surge) {
    // The surge sits inside the last work window, never after it: the stage keeps its length.
    const last = rows[rows.length - 1];
    const s = timing.surgeS;
    if (last.len >= s + 8) rows.splice(rows.length - 1, 1, { ...last, len: last.len - s }, { ...last, len: s });
    rows[rows.length - 1].label = o.surge[1];
  }
  let at = 0;
  const segments = rows.map((r, i): Segment => {
    const seg: Segment = { at, len: r.len, pace: r.pace, label: r.label };
    if (o.surge && i === rows.length - 1) seg.surge = o.surge[0];
    at += r.len;
    return seg;
  });
  return {
    name,
    len: at,
    district: d.index,
    districtName: d.name,
    piece,
    faction: def.faction,
    theme: LOOKS.has(piece) ? piece : d.theme,
    segments,
  };
}

/** Back-to-back hard stages (work at ≥ 0.92 FTP) need 30 s at recovery pace between them: the
 * first one's tail plus the second one's head. Inside a stage the archetype sets the spacing.
 * `hard`: the previous stage had hard work; `rest`: recovery since its last hard segment. */
type Walk = { rest: number; hard: boolean };
function walk(w: Walk, stage: Pick<Stage, 'segments'>): Walk | null {
  let rest = w.hard ? w.rest : Infinity,
    hard = false;
  for (const seg of stage.segments) {
    if (isHard(seg.pace) || seg.surge) {
      if (!hard && rest < 30) return null;
      hard = true;
      rest = 0;
    } else if (askFtp(seg.pace) + 0.03 <= 0.66) rest += seg.len;
  }
  return { rest, hard };
}
function orders<T>(list: readonly T[]): T[][] {
  return permutations(list.length).map((o) => o.map((i) => list[i]));
}
const permuted: number[][][] = [[[]]];
/** Every order of the indices below n, in lexicographic order (kept: a course asks hundreds of times). */
function permutations(n: number): number[][] {
  return (permuted[n] ??= Array.from({ length: n }, (_, i) => permutations(n - 1).map((o) => [i, ...o.map((j) => (j < i ? j : j + 1))])).flat());
}

/** Small D: a trial needs a long work segment (≥ 30 s of a trialable pace); at most one per segment. */
export const TRIAL_MIN_S = 30;
/** Where a trial fits: a whole preview + window inside one steady work segment of at least `minS`. */
export function trialSpot(stage: Draft, minS = TRIAL_MIN_S): number | undefined {
  if (stage.segments.some((s) => s.surge)) return;
  for (const seg of stage.segments) {
    if (!TRIALABLE.has(seg.pace) || seg.len < Math.max(minS, 7 + 12 + 2)) continue;
    const at = seg.len >= 60 ? seg.at + 30 : seg.at + 14;
    if (at - 7 >= seg.at && at + 12 <= seg.at + seg.len) return at;
  }
}

function attempt(minutes: 20 | 32 | 45, rng: () => number, timing: Timing): Draft[] | null {
  const plan = PLANS[minutes];
  const work = bag(WORK, rng),
    big = bag(BIG, rng),
    rest = bag(REST, rng),
    themes = bag(DISTRICTS, rng);
  const out: Draft[] = [];
  // Entry: wake the bells, warm up, a first drill and the first draft on a warm stage.
  const yard = { name: 'Bell yard', theme: 'bellyard' as SetPieceId, faction: 'Siren' as Soul, index: 0 };
  const entry: Draft[] = [
    make('bellyard', yard, timing),
    make('bellyard', yard, timing, { arch: 'warm', name: 'Antenna climb', words: { main: 'Climb the masts' } }),
    make('procession', yard, timing, { arch: 'tempo', name: 'Shield drill', words: { main: 'Shield drill' } }),
    make('bellyard', yard, timing, { arch: 'warm', name: 'Relay tower', words: { main: 'Climb the tower' } }),
    make('kennel', yard, timing),
  ].slice(0, plan.entry);
  if (plan.entry === 3) [entry[1], entry[2]] = [entry[2], entry[1]];
  const warm = entry.filter((s) => s.segments[0].pace === 'warm').pop()!;
  warm.draftAt = 7;
  warm.offer = 'aspect';
  for (const s of entry) s.trialAt = trialSpot(s);
  out.push(...entry);
  let sealed = false,
    last: District | undefined;
  let state: Walk = { rest: 0, hard: false };
  for (const s of entry) state = walk(state, s) ?? state;
  for (const [i, kind] of plan.kinds.entries()) {
    const index = i + 1;
    const d: District =
      kind === 'cathedral'
        ? { name: 'Cathedral', theme: 'archbishop', faction: 'Siren', boss: 'archbishop' }
        : themes.draw((v) => v === last);
    last = d;
    const where = { ...d, index };
    const offer: OfferKind = sealed ? 'legendary' : 'aspect';
    sealed = kind === 'elite';
    // Draw the district, then ride it in an order that keeps 30 s of recovery between hard
    // stages. If no order works, draw again: the bags move on, so the next draw differs.
    let chosen: Draft[] | undefined;
    for (let tries = 0; !chosen && tries < 24; tries++) {
      // Skip work pieces ridden in the last few stages (the bag refills between districts).
      const recent = out.slice(-3).map((s) => s.piece);
      const pick = () => {
        const piece = work.draw((v) => recent.includes(v));
        recent.push(piece);
        return make(piece, where, timing);
      };
      const rec = make(rest.draw(), where, timing);
      rec.draftAt = 7;
      rec.offer = rec.piece === 'market' && offer === 'aspect' ? 'shop' : offer;
      let middle: Draft[];
      let end: Draft | undefined;
      if (kind === 'elite' || kind === 'boss') {
        const boss = kind === 'boss';
        end = make('elite', where, timing, {
          name: ELITE_NAMES[d.boss],
          arch: boss ? 'over-under' : undefined,
          parts: boss ? undefined : [{ len: 60, pace: 'threshold', role: 'on' }],
          surge: boss ? ['boss', 'Bring it down'] : ['seal', 'Sealed core'],
        });
        end.faction = d.faction;
        end.boss = d.boss;
        // 240 s before the fight: three work stages, or one work stage and an interval piece.
        middle = boss || rng() < 0.5 ? [rec, pick(), pick(), pick()] : [rec, pick(), make(big.draw(), where, timing)];
      } else if (kind === 'interval') middle = [rec, make(big.draw(), where, timing), pick(), pick()];
      else {
        const knees = make('archbishop', where, timing, { surge: ['boss', 'Kneecap'] });
        knees.boss = 'archbishop';
        // Two hard pieces (the nave and the knees), so two rests: the first may follow an elite.
        const calm = make(rest.draw((v) => v === rec.piece), where, timing);
        middle = [make('nave', where, timing), rec, calm, knees, ...(plan.extra ? [pick()] : [])];
      }
      const fits = orders(middle).filter((o) => {
        let w: Walk | null = state;
        const run = [...o, ...(end ? [end] : [])];
        for (const [j, s] of run.entries()) {
          const before = j ? run[j - 1] : out[out.length - 1];
          if (s.piece === before.piece && WORK.includes(s.piece)) return false;
          if (!(w = walk(w, s))) return false;
        }
        return true;
      });
      if (fits.length) chosen = [...fits[Math.floor(rng() * fits.length)], ...(end ? [end] : [])];
    }
    if (!chosen) return null;
    // v3 drew one trial per district here. The draw stays (same condition, one rng call) so the course
    // stream and every later stage are unchanged; small D then offers a trial in every long work segment.
    if (chosen.some((s) => trialSpot(s, 0) !== undefined)) rng();
    for (const s of chosen) s.trialAt = trialSpot(s);
    for (const s of chosen) state = walk(state, s) ?? state;
    out.push(...chosen);
  }
  // The Archbishop's last stand: a breath in the organ loft, the pipes, then the final chase.
  const cathedral = { name: 'Cathedral', theme: 'archbishop' as SetPieceId, index: plan.kinds.length };
  const finale = make('archbishop', cathedral, timing, {
    name: 'The Heart',
    parts: [
      { len: 30, pace: 'float', role: 'float' },
      { len: 15, pace: 'vo2on', role: 'on' },
      { len: 15, pace: 'under', role: 'under' },
    ],
    words: { float: 'Into the heart', on: 'Heart guns' },
    surge: ['boss', 'Final chase'],
  });
  finale.boss = 'archbishop';
  const dawn = { name: 'Daybreak', theme: 'escape' as SetPieceId, index: plan.kinds.length + 1 };
  out.push(finale, make('escape', dawn, timing));
  if (plan.cooldown) out.push(make('escape', dawn, timing, { name: 'Cooldown', words: { main: 'Cooldown' } }));
  return out;
}

const place = (drafts: readonly Draft[]): Stage[] => {
  let start = 0;
  return drafts.map((d, index) => {
    const stage = { ...d, index, start };
    start += d.len;
    return stage;
  });
};

/** Every rule a built course must keep (audit §4.3). Empty when the course passes. */
export function audit(stages: readonly Stage[], minutes: number): string[] {
  const fail: string[] = [];
  const duration = stages.reduce((s, x) => s + x.len, 0);
  if (duration !== minutes * 60) fail.push('Lasts ' + duration + ' s');
  let w: Walk = { rest: 0, hard: false },
    above = 0,
    over = 0,
    easy = 0;
  for (const stage of stages) {
    let segEnd = 0;
    for (const seg of stage.segments) {
      if (seg.at !== segEnd) fail.push(stage.name + ' has a gap');
      segEnd = seg.at + seg.len;
      if (seg.len < 8) fail.push(stage.name + ' changes inside 8 s');
      // A follow-cue rider rides 3 % over the ask; the ramp is integrated in 1 s steps.
      for (let s = 0; s < seg.len; s++) {
        const ftp = askFtp(seg.pace, (s + 0.5) / seg.len, !!seg.surge) + 0.03;
        if (ftp >= 0.88) above++;
        if (ftp >= 1.05) over++;
        if (ftp < 0.66 - 1e-9) easy++; // warm (exactly 0.66) is left out: a margin for the real ride
      }
    }
    if (segEnd !== stage.len) fail.push(stage.name + ' segments do not fill it');
    const next = walk(w, stage);
    if (!next) fail.push(stage.name + ' follows hard work without 30 s of recovery');
    w = next ?? { rest: 0, hard: true };
    if (stage.trialAt !== undefined) {
      const seg = stage.segments.find((s) => stage.trialAt! >= s.at && stage.trialAt! < s.at + s.len)!;
      if (stage.segments.some((s) => s.surge)) fail.push(stage.name + ' mixes a trial and a surge');
      if (!TRIALABLE.has(seg.pace) || stage.trialAt - 7 < seg.at || stage.trialAt + 12 > seg.at + seg.len)
        fail.push(stage.name + ' trial leaves its steady segment');
    }
  }
  for (const n of new Set(stages.map((s) => s.district)))
    if (!stages.some((s) => s.district === n && s.segments.every((g) => RECOVERY.has(g.pace) || g.pace === 'warm')))
      fail.push('District ' + n + ' has no recovery');
  const k = duration / 1920;
  if (above < 560 * k || above > 680 * k) fail.push('≥0.88 FTP for ' + above + ' s');
  if (over < 90 * k || over > 330 * k) fail.push('≥1.05 FTP for ' + over + ' s');
  if (easy < 0.25 * duration) fail.push('Recovery ' + Math.round((easy / duration) * 100) + '%');
  for (let i = 1; i < stages.length; i++)
    if (stages[i].piece === stages[i - 1].piece && WORK.includes(stages[i].piece))
      fail.push(stages[i].name + ' twice in a row');
  return fail;
}

function direct(minutes: 20 | 32 | 45, rng: () => number, timing: Timing): Stage[] {
  let best: Stage[] = [],
    fewest = Infinity;
  for (let i = 0; i < 60; i++) {
    const drafts = attempt(minutes, rng, timing);
    if (!drafts) continue;
    const stages = place(drafts);
    const n = audit(stages, minutes).length;
    if (!n) return stages;
    if (n < fewest) [best, fewest] = [stages, n];
  }
  return best;
}

/** `minutes: 12` is the original cathedral, byte for byte. Other lengths are directed from `rng`
 * (its draws happen here, before the ride starts) and segment `timing` tunables. */
export function buildCourse(o: CourseOptions & { timing?: Timing }): Course {
  if (o.minutes === 12) return makeCourse(stages(cathedral));
  return makeCourse(direct(o.minutes, o.rng, o.timing ?? DEFAULT_TIMING));
}
/** The Archbishop's own stages (elites carry other boss ids). */
export const archbishop = (stage: Stage) => stage.boss === 'archbishop';

/** The original twelve-minute course, for renderers and tests that need it without a sim. */
export const cathedralCourse = buildCourse({ minutes: 12, rng: () => 0, unlocks: [] });
/** A finish is a stage with a surge segment: the push that captures a soul or cracks a seal. */
export const surgeOf = (stage: Stage) => stage.segments.find((s) => s.surge)?.surge;
/** Kills feed the Rip chain in finish stages and boss stages. */
export const climbs = (stage: Stage) => !!stage.boss || !!surgeOf(stage);
