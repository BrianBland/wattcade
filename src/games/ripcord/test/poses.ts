import { ANTICIPATION, FOLLOW, RECOVER, heroHold } from '../render/run/strikes';
import type { HeroPose, Move, Strike, StrikeKind } from '../render/run/types';

export const MOVES: Move[] = ['run', 'sprint', 'jump', 'flip', 'double', 'fall', 'land', 'roll', 'slide', 'wallrun', 'walljump', 'vault', 'ledge', 'swing', 'dive', 'plunge', 'dash'];
export const KINDS: StrikeKind[] = ['cleave', 'uppercut', 'sweep', 'thrust', 'spin', 'plunge', 'aerial', 'execute'];
const GROUNDED = new Set<Move>(['run', 'sprint', 'land', 'slide', 'dash', 'wallrun']);

export const pose = (move: Move, t: number, over: Partial<HeroPose> = {}): HeroPose => {
  const air = !GROUNDED.has(move);
  return { x: t * 8, y: air ? 1 : 0, vx: 8, vy: air ? 2 : 0, move, moveT: (t % 0.8) / 0.8, moveS: t % 0.8, grounded: !air, lean: 0, spin: 0, ...over };
};
export const strike = (kind: StrikeKind, weight: 1 | 2 | 3, startAt = 0): Strike => {
  const contactAt = startAt + ANTICIPATION[weight];
  return { id: 1, kind, weight, startAt, contactAt, endAt: contactAt + heroHold({ weight }) + FOLLOW[weight] + RECOVER[weight], victims: [1] };
};
