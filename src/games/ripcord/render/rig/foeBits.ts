// RIPCORD v3 Bestiary: gore and debris pieces (pure painters into a `Pix`) and each look's death recipe.
// Juicy cartoon metal (NORTH_STAR): springs, gears, boards, plates, glass. Painted at a rotation so the sprite cache can hold 16 pre-rotated frames per piece.
import type { StrikeKind } from '../run/types';
import type { Look } from './foeKinds';
import { M, Pix } from './foePix';

export type Bit =
  | 'spring'
  | 'gear'
  | 'shard'
  | 'plate'
  | 'helm'
  | 'glass'
  | 'skull'
  | 'cloth'
  | 'stone'
  | 'bar'
  | 'frame'
  | 'eye';

/** Box half-size in units (the painter draws inside ±r). */
export const BIT_R: Record<Bit, number> = {
  spring: 0.08,
  gear: 0.07,
  shard: 0.06,
  plate: 0.1,
  helm: 0.17,
  glass: 0.07,
  skull: 0.1,
  cloth: 0.1,
  stone: 0.1,
  bar: 0.3,
  frame: 0.2,
  eye: 0.03,
};
/** Rolls along the floor (gears) instead of tumbling to rest. */
export const ROLLS: ReadonlySet<Bit> = new Set(['gear']);
/** Heavy metal that clanks and barely bounces. */
export const HEAVY: ReadonlySet<Bit> = new Set(['helm', 'frame', 'stone']);

const tau = Math.PI * 2;
type V = [number, number];
const R = (x: number, y: number, a: number): V => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const pts = (a: number, ...xy: number[]) => {
  const out: number[] = [];
  for (let i = 0; i < xy.length; i += 2) out.push(...R(xy[i], xy[i + 1], a));
  return out;
};
const GLASS = [M.glassC, M.glassR, M.glassA, M.glassV, M.glassG];

/** Paint one piece centred on the anchor, rotated by `a` (radians, screen y-down sense). `v` picks a variant. */
export function paintBit(p: Pix, bit: Bit, a: number, v = 0): void {
  switch (bit) {
    case 'spring': {
      p.next({ rim: false });
      for (let i = 0; i < 5; i++) {
        const y = -0.06 + i * 0.03;
        p.limb(M.gold, ...R(-0.035, y, a), ...R(0.035, y + 0.015, a), 0.012);
      }
      return;
    }
    case 'gear': {
      p.next({ grain: 0.1 });
      const teeth: number[] = [];
      for (let i = 0; i < 16; i++) {
        const t = (i / 16) * tau + a,
          r = i % 2 ? 0.05 : 0.068;
        teeth.push(Math.cos(t) * r, Math.sin(t) * r);
      }
      p.poly(v % 2 ? M.bronze : M.gold, ...teeth);
      p.cut(...circle(0, 0, 0.018, 8));
      return;
    }
    case 'shard':
      p.next({ lift: 0.15 }).poly(M.porc, ...pts(a, -0.05, -0.03, 0.04, -0.05, 0.05, 0.02, -0.01, 0.05));
      p.dot(M.ink, 1, ...R(0.0, 0.0, a));
      return;
    case 'plate':
      p.next({ grain: 0.15, lift: 0.1 }).poly(v % 2 ? M.bronze : M.gold, ...pts(a, -0.09, -0.04, 0.08, -0.06, 0.1, 0.03, -0.07, 0.06));
      p.dot(M.gold, 4, ...R(-0.05, -0.02, a)).dot(M.gold, 4, ...R(0.05, -0.03, a));
      return;
    case 'helm':
      p.next({ grain: 0.12 }).poly(M.gold, ...pts(a, -0.12, 0.13, -0.13, -0.06, -0.06, -0.15, 0.06, -0.15, 0.13, -0.07, 0.14, 0.13));
      p.rect(M.ink, ...R(0.0, -0.035, a), 0.13, 0.03);
      p.line(M.gold, 4, ...R(-0.05, -0.13, a), ...R(0.05, -0.13, a));
      p.next().limb(M.red, ...R(-0.02, -0.15, a), ...R(-0.2, -0.05, a), 0.03, 0.015);
      return;
    case 'glass':
      p.next({ shade: 'glow' }).poly(GLASS[v % GLASS.length], ...pts(a, -0.03, -0.06, 0.04, -0.03, 0.02, 0.06, -0.04, 0.03));
      return;
    case 'skull':
      p.next({ lift: 0.1 }).oval(M.bone, 0, 0, 0.07, 0.09, a);
      p.dot(M.ink, 0, ...R(-0.025, -0.01, a)).dot(M.ink, 0, ...R(0.025, -0.01, a)).dot(M.ink, 0, ...R(0.0, 0.04, a));
      return;
    case 'cloth':
      p.next({ grain: 0.05 }).poly(v % 3 === 0 ? M.robe : v % 3 === 1 ? M.cream : M.red, ...pts(a, -0.09, -0.05, 0.06, -0.08, 0.1, 0.0, 0.03, 0.05, 0.05, 0.09, -0.06, 0.06));
      return;
    case 'stone':
      p.next({ grain: 0.2 }).poly(M.stone, ...pts(a, -0.09, -0.04, -0.02, -0.09, 0.08, -0.06, 0.09, 0.05, 0.0, 0.09, -0.08, 0.06));
      return;
    case 'bar':
      p.next().limb(M.iron, ...R(0, -0.28, a), ...R(0, 0.28, a), 0.022);
      p.dot(M.gold, 4, ...R(0, -0.26, a));
      return;
    case 'frame':
      p.next({ grain: 0.12 }).poly(M.gold, ...pts(a, -0.04, -0.19, 0.04, -0.19, 0.04, 0.19, -0.04, 0.19));
      p.dot(M.red, 3, ...R(0, 0, a));
      return;
    case 'eye':
      p.next({ shade: 'glow', rim: false }).oval(M.eye, 0, 0, 0.025, 0.025);
      return;
  }
}
const circle = (cx: number, cy: number, r: number, n: number) => ellipse(cx, cy, r, r, n);
function ellipse(cx: number, cy: number, rx: number, ry: number, n: number) {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(cx + Math.cos((i / n) * tau) * rx, cy + Math.sin((i / n) * tau) * ry);
  return out;
}

/** A gore piece: a procedural `Bit` or a cutout name from art/foes (springs, gears, plates, glass…). */
export type PieceName = string;
/** The procedural stand-in for a cutout (used until the art loads, and for physics radius/rolling class). */
export function procOf(name: PieceName): Bit {
  if (name in BIT_R) return name as Bit;
  if (name.startsWith('visor')) return 'helm';
  if (name.startsWith('skull')) return 'skull';
  if (name.startsWith('lens')) return 'eye';
  if (name.startsWith('servo')) return 'gear';
  if (name.startsWith('cable') || name.startsWith('board') || name.startsWith('hand')) return 'shard';
  if (name === 'hull') return 'plate';
  if (name.startsWith('cage') || name.startsWith('mirror')) return 'frame';
  if (name.startsWith('chip')) return 'shard';
  if (name.startsWith('spring')) return 'spring';
  if (name.startsWith('gear')) return 'gear';
  if (name.startsWith('plate')) return 'plate';
  if (name.startsWith('glass')) return 'glass';
  return 'shard';
}

type Recipe = {
  bits: ReadonlyArray<readonly [PieceName, number]>;
  /** Bleeds: blood colour index (0 blood, 1 oil, 2 glitch blocks, 3 dust). */
  fluid: 0 | 1 | 2 | 3;
  /** Drops in the burst at weight 1 (×1.6 per extra weight). */
  drops: number;
  /** Cleaves into two halves (false: shatters whole). */
  halves: boolean;
};
export const RECIPES: Record<Look, Recipe> = {
  // v4 cyber deaths: chrome plates, gears, severed cables, circuit boards, lenses, servos (gibs from bestiary.py)
  monk: { bits: [['skull0', 1], ['cable0', 1], ['cable2', 1], ['board0', 1], ['spring0', 1], ['lens1', 1], ['cloth', 2]], fluid: 0, drops: 52, halves: true },
  acolyte: { bits: [['visor0', 1], ['gear0', 1], ['gear3', 1], ['spring1', 1], ['cable1', 1], ['servo0', 1], ['cloth', 3]], fluid: 0, drops: 44, halves: true },
  knight: { bits: [['visor1', 1], ['plate0', 1], ['plate1', 1], ['plate3', 1], ['spring2', 1], ['gear1', 1], ['board1', 1], ['cable2', 1]], fluid: 0, drops: 40, halves: true },
  hound: { bits: [['gear2', 1], ['gear5', 1], ['spring0', 1], ['cable0', 1], ['cable3', 1], ['lens0', 1], ['plate4', 1], ['servo1', 1], ['board2', 1]], fluid: 1, drops: 44, halves: true },
  wraith: { bits: [['board3', 1], ['lens2', 1]], fluid: 2, drops: 12, halves: false },
  brute: { bits: [['plate0', 1], ['plate2', 1], ['plate4', 1], ['plate5', 1], ['servo0', 1], ['servo1', 1], ['hand0', 1], ['gear4', 1], ['spring1', 1], ['cable1', 1], ['cable3', 1]], fluid: 1, drops: 70, halves: true },
  masonry: { bits: [['hull', 1], ['plate1', 1], ['plate3', 1], ['cable0', 1], ['stone', 4]], fluid: 3, drops: 20, halves: false },
  cage: { bits: [['cage-broken', 1], ['plate2', 1], ['spring0', 1], ['cable1', 1], ['bar', 2]], fluid: 3, drops: 10, halves: false },
  mirror: { bits: [['board0', 1], ['board2', 1], ['frame', 2], ['cable2', 1]], fluid: 2, drops: 8, halves: false },
};

/** The cut a strike leaves, in world terms: the cut line's angle (0 = horizontal, + rising toward the strike's
 *  travel), how hard the upper half flies (units/s) and how hard it spins (rad/s). */
export function cutOf(kind: StrikeKind | undefined, weight: number): { angle: number; launch: number; spin: number; lift: number } {
  const w = Math.max(1, Math.min(3, weight));
  switch (kind) {
    case 'sweep':
    case 'spin':
      return { angle: 0.08, launch: 3.2 + w * 1.4, spin: 7 + w * 3, lift: 2.6 + w };
    case 'thrust':
      return { angle: -0.05, launch: 4 + w * 1.8, spin: 4 + w * 2, lift: 1.5 + w * 0.6 };
    case 'uppercut':
      return { angle: 0.7, launch: 1.4 + w * 0.6, spin: 9 + w * 3, lift: 6.5 + w * 1.6 };
    case 'plunge':
    case 'execute':
      return { angle: Math.PI / 2, launch: 1.8 + w * 0.6, spin: 3 + w, lift: 2.2 + w * 0.8 };
    case 'aerial':
      return { angle: -0.9, launch: 2.4 + w, spin: 6 + w * 2, lift: 1.5 + w * 0.5 };
    case 'cleave':
    default:
      return { angle: -0.6, launch: 2.6 + w * 1.2, spin: 6 + w * 2.5, lift: 3.4 + w * 1.1 };
  }
}
