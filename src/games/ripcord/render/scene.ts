import type { SetPieceId } from '../sim/types';

// Each look (sky, parallax set, terrain profile) belongs to a set-piece theme. Today the twelve
// looks map 1:1 to the original rooms. A newer theme borrows the closest look until it has one.
const looks: readonly SetPieceId[] = [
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
];
const borrow: Partial<Record<SetPieceId, SetPieceId>> = {
  organ: 'archbishop',
  choir: 'censer',
  counterweight: 'kennel',
  elite: 'foundry',
};
export const lookOf = (theme: SetPieceId) => {
  const i = looks.indexOf(theme);
  return i >= 0 ? i : Math.max(0, looks.indexOf(borrow[theme] ?? 'bellyard'));
};
export const look = (s: { stage: { theme: SetPieceId } }) => lookOf(s.stage.theme);

/** Pieces under open sky, where the dead god reclines on the horizon. */
const open: ReadonlySet<SetPieceId> = new Set<SetPieceId>([
  'bellyard',
  'procession',
  'kennel',
  'foundry',
  'rooftops',
  'counterweight',
  'ferry',
  'market',
  'nave',
  'archbishop',
  'escape',
]);
export const outdoor = (theme: SetPieceId) => open.has(theme);

/** The ride's progress, 0 at the first stage and 1 at the last: the god looms with it. */
export function rideProgress(s: { stage: { index: number; count?: number } }) {
  const n = s.stage.count ?? 12;
  return n > 1 ? Math.max(0, Math.min(1, s.stage.index / (n - 1))) : 0;
}

/** The set piece's objective progress (W1-C), else how far through the stage we are. */
export function pieceProgress(s: { sec: number; stage: { len: number }; objective?: { progress?: number } | null }) {
  const p = s.objective?.progress;
  if (typeof p === 'number' && Number.isFinite(p)) return Math.max(0, Math.min(1, p));
  return Math.max(0, Math.min(1, s.sec / Math.max(1, s.stage.len)));
}

/** District light from the strip: Bell Yard dusk, Kennel Line steel, Red Quarter, Foundry gold, Cathedral. */
export type DistrictTint = { haze: string; bone: string; shade: string };
const tints: Array<[RegExp, DistrictTint]> = [
  [/kennel/i, { haze: '#5b6fa8', bone: '#d8dcec', shade: '#3a4470' }],
  [/red|market/i, { haze: '#c23a4e', bone: '#f2d6c8', shade: '#6e1e36' }],
  [/foundry|forge/i, { haze: '#e8a23a', bone: '#f6e2b0', shade: '#7a3e1c' }],
  [/^cathedral|archbishop/i, { haze: '#b89ad8', bone: '#f3ead2', shade: '#5a4380' }],
];
const dusk: DistrictTint = { haze: '#b0527e', bone: '#eadcc0', shade: '#5c3360' };
export function districtTint(s: { stage: { districtName?: string } }): DistrictTint {
  const n = s.stage.districtName ?? '';
  for (const [re, t] of tints) if (re.test(n)) return t;
  return dusk;
}
