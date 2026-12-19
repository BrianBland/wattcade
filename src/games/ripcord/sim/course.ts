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
  { name: 'Bell yard', piece: 'bellyard', faction: 'Bell', rows: [[0, 'easy', 'Wake the bells']] },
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
    name: 'Kennel car',
    piece: 'kennel',
    faction: 'Wolf',
    trialAt: 30,
    rows: [
      [0, 'tempo', 'The kennels'],
      [22, 'spin', 'Hound rush'],
      [50, 'warm', 'Underpass'],
    ],
  },
  {
    name: 'Red market',
    piece: 'market',
    faction: 'Storm',
    draftAt: 3,
    offer: 'mutation',
    rows: [
      [0, 'warm', 'Red market'],
      [37, 'tempo', 'Gate climb'],
    ],
  },
  {
    name: 'Shield line',
    piece: 'procession',
    faction: 'Wolf',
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
    name: 'Mirror hall',
    piece: 'mirror',
    faction: 'Storm',
    trialAt: 30,
    rows: [
      [0, 'tempo', 'Mirrors'],
      [20, 'spin', 'Twin blades'],
      [50, 'tempo', 'Broken glass'],
    ],
  },
  {
    name: 'Bell foundry',
    piece: 'foundry',
    faction: 'Bell',
    rows: [
      [0, 'grind', 'Iron ascent'],
      [45, 'grind', 'Sealed relic', 'seal'],
    ],
  },
  {
    name: 'Procession',
    piece: 'censer',
    faction: 'Wolf',
    draftAt: 7,
    offer: 'legendary',
    rows: [[0, 'easy', 'Procession']],
  },
  {
    name: 'Archbishop',
    piece: 'archbishop',
    faction: 'Bell',
    boss: 'archbishop',
    trialAt: 30,
    rows: [
      [0, 'under', 'Pursuit'],
      [23, 'threshold', 'Siege'],
      [50, 'tempo', 'Cross the nave'],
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
  { name: 'Daybreak', piece: 'escape', faction: 'Storm', rows: [[0, 'easy', 'Daybreak']] },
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
        if (end <= t || start >= t + aheadS) continue;
        out.push(seg.surge ? { start, end, pace: seg.pace, label: seg.label, surge: seg.surge } : { start, end, pace: seg.pace, label: seg.label });
      }
    return out;
  }
  return { duration, stages: list, at, window };
}

export function buildCourse(o: CourseOptions): Course {
  if (o.minutes !== 12) throw new Error('RIPCORD: the ' + o.minutes + '-minute course is not built yet');
  return makeCourse(stages(cathedral));
}

/** The original twelve-minute course, for renderers and tests that need it without a sim. */
export const cathedralCourse = buildCourse({ minutes: 12, rng: () => 0, unlocks: [] });
/** A finish is a stage with a surge segment: the push that captures a soul or cracks a seal. */
export const surgeOf = (stage: Stage) => stage.segments.find((s) => s.surge)?.surge;
/** Kills feed the Rip chain in finish stages and boss stages. */
export const climbs = (stage: Stage) => !!stage.boss || !!surgeOf(stage);
