import type { SetPieceId } from '../sim/types';

// Each look (sky, parallax set, terrain profile) belongs to a set-piece theme. Today the twelve
// looks map 1:1 to the original rooms; a theme without its own look borrows the Bell yard.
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
export const lookOf = (theme: SetPieceId) => Math.max(0, looks.indexOf(theme));
export const look = (s: { stage: { theme: SetPieceId } }) => lookOf(s.stage.theme);
