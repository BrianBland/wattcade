// RIPCORD v3 Bestiary: gore and debris pieces (pure painters into a `Pix`) and each look's death recipe.
// Juicy cartoon metal (NORTH_STAR): porcelain mask halves, teeth, springs, gears, gold plates, stained glass, the
// brute's halo hubcap and bell. Painted at a rotation so the sprite cache can hold 16 pre-rotated frames per piece.
import type { StrikeKind } from '../run/types';
import type { Look } from './foeKinds';
import { M, Pix } from './foePix';

export type Bit =
  | 'tooth'
  | 'goldtooth'
  | 'spring'
  | 'gear'
  | 'shard'
  | 'maskL'
  | 'maskR'
  | 'plate'
  | 'helm'
  | 'shieldL'
  | 'shieldR'
  | 'jaw'
  | 'spike'
  | 'glass'
  | 'halo'
  | 'cyanHalo'
  | 'bell'
  | 'censer'
  | 'skull'
  | 'cloth'
  | 'fur'
  | 'stone'
  | 'bar'
  | 'wheel'
  | 'frame'
  | 'eye'
  | 'feather'
  | 'wax';

/** Box half-size in units (the painter draws inside ±r). */
export const BIT_R: Record<Bit, number> = {
  tooth: 0.04,
  goldtooth: 0.04,
  spring: 0.08,
  gear: 0.07,
  shard: 0.06,
  maskL: 0.16,
  maskR: 0.16,
  plate: 0.1,
  helm: 0.17,
  shieldL: 0.3,
  shieldR: 0.3,
  jaw: 0.16,
  spike: 0.09,
  glass: 0.07,
  halo: 0.19,
  cyanHalo: 0.2,
  bell: 0.22,
  censer: 0.1,
  skull: 0.1,
  cloth: 0.1,
  fur: 0.08,
  stone: 0.1,
  bar: 0.3,
  wheel: 0.11,
  frame: 0.2,
  eye: 0.03,
  feather: 0.07,
  wax: 0.035,
};
/** Rolls along the floor (rings, wheels) instead of tumbling to rest. */
export const ROLLS: ReadonlySet<Bit> = new Set(['halo', 'cyanHalo', 'wheel', 'gear']);
/** Heavy metal that clanks and barely bounces. */
export const HEAVY: ReadonlySet<Bit> = new Set(['bell', 'helm', 'shieldL', 'shieldR', 'jaw', 'frame', 'stone']);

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
    case 'tooth':
    case 'goldtooth': {
      const m = bit === 'tooth' ? M.bone : M.gold;
      p.next({ lift: 0.2 }).poly(m, ...pts(a, -0.025, -0.035, 0.025, -0.035, 0.02, 0.01, 0.0, 0.04, -0.02, 0.01));
      p.dot(M.blood, 3, ...R(0, -0.03, a));
      return;
    }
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
    case 'maskL':
    case 'maskR': {
      // half a weeping porcelain mask: the eye slit, a tear, the jagged break
      const s = bit === 'maskL' ? -1 : 1;
      const o: number[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = -Math.PI / 2 + (i / 8) * Math.PI;
        o.push(s * Math.cos(t) * 0.11, Math.sin(t) * 0.15);
      }
      o.push(s * 0.01, 0.12, s * -0.02, 0.06, s * 0.015, 0.0, s * -0.015, -0.06, s * 0.01, -0.12);
      p.next({ lift: 0.15 }).poly(M.porc, ...pts(a, ...o));
      p.line(M.ink, 1, ...R(s * 0.03, -0.02, a), ...R(s * 0.08, -0.01, a));
      p.line(M.blood, 3, ...R(s * 0.05, 0.01, a), ...R(s * 0.055, 0.09, a));
      p.dot(M.porc, 4, ...R(s * 0.06, -0.1, a));
      return;
    }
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
    case 'shieldL':
    case 'shieldR': {
      const s = bit === 'shieldL' ? -1 : 1;
      p.next({ grain: 0.12, lift: 0.05 }).poly(M.gold, ...pts(a, 0, -0.26, s * 0.16, -0.26, s * 0.17, -0.02, s * 0.08, 0.2, 0, 0.32, s * 0.02, 0.15, s * -0.02, 0.05, s * 0.02, -0.1));
      p.next({ shade: 'flat' }).poly(M.red, ...pts(a, 0, -0.08, s * 0.12, -0.08, s * 0.12, -0.03, 0, -0.03));
      p.dot(M.gold, 4, ...R(s * 0.12, -0.2, a));
      return;
    }
    case 'jaw':
      p.next({ grain: 0.1 }).poly(M.iron, ...pts(a, -0.14, -0.02, 0.14, -0.01, 0.12, 0.04, -0.12, 0.05));
      for (let i = 0; i < 5; i++) p.dot(M.gold, 4, ...R(-0.1 + i * 0.05, -0.035, a));
      p.next({ shade: 'flat' }).poly(M.blood, ...pts(a, -0.14, 0.0, -0.18, 0.03, -0.13, 0.05));
      return;
    case 'spike':
      p.next().poly(M.iron, ...pts(a, -0.04, 0.05, 0.04, 0.05, 0.0, -0.09));
      p.dot(M.gold, 4, ...R(0, -0.07, a));
      return;
    case 'glass':
      p.next({ shade: 'glow' }).poly(GLASS[v % GLASS.length], ...pts(a, -0.03, -0.06, 0.04, -0.03, 0.02, 0.06, -0.04, 0.03));
      return;
    case 'halo':
    case 'cyanHalo': {
      const m = bit === 'halo' ? M.gold : M.cyan;
      const r = BIT_R[bit] * 0.9;
      // a ring seen at a tilt that spins about its axis (rolling hubcap)
      const sq = 0.35 + 0.65 * Math.abs(Math.cos(a));
      p.next({ shade: 'glow', rim: false }).oval(m, 0, 0, r, r * sq);
      p.cut(...ellipse(0, 0, r * 0.72, r * sq * 0.6, 14));
      return;
    }
    case 'bell':
      p.next({ grain: 0.1, lift: 0.05 }).poly(M.gold, ...pts(a, -0.07, -0.16, 0.07, -0.16, 0.1, -0.04, 0.16, 0.08, -0.16, 0.08, -0.1, -0.04));
      p.line(M.gold, 1, ...R(-0.14, 0.05, a), ...R(0.14, 0.05, a));
      p.lines(M.ink, 1, ...R(0.03, -0.14, a), ...R(0.0, -0.06, a), ...R(0.04, 0.0, a)); // crack
      p.next().oval(M.bronze, ...R(0.0, 0.11, a), 0.04, 0.035);
      return;
    case 'censer':
      p.next().oval(M.gold, 0, 0.02, 0.06, 0.07);
      p.poly(M.gold, ...pts(a, -0.03, -0.04, 0.03, -0.04, 0, -0.09));
      p.next({ shade: 'glow' }).rect(M.fire, ...R(-0.02, 0.0, a), 0.04, 0.035);
      return;
    case 'skull':
      p.next({ lift: 0.1 }).oval(M.bone, 0, 0, 0.07, 0.09, a);
      p.dot(M.ink, 0, ...R(-0.025, -0.01, a)).dot(M.ink, 0, ...R(0.025, -0.01, a)).dot(M.ink, 0, ...R(0.0, 0.04, a));
      return;
    case 'cloth':
      p.next({ grain: 0.05 }).poly(v % 3 === 0 ? M.robe : v % 3 === 1 ? M.cream : M.red, ...pts(a, -0.09, -0.05, 0.06, -0.08, 0.1, 0.0, 0.03, 0.05, 0.05, 0.09, -0.06, 0.06));
      return;
    case 'fur':
      p.next({ grain: 0.2 }).poly(v % 2 ? M.mane : M.fur, ...pts(a, -0.07, 0.0, -0.02, -0.06, 0.0, -0.01, 0.04, -0.07, 0.07, 0.03, -0.03, 0.05));
      return;
    case 'stone':
      p.next({ grain: 0.2 }).poly(M.stone, ...pts(a, -0.09, -0.04, -0.02, -0.09, 0.08, -0.06, 0.09, 0.05, 0.0, 0.09, -0.08, 0.06));
      return;
    case 'bar':
      p.next().limb(M.iron, ...R(0, -0.28, a), ...R(0, 0.28, a), 0.022);
      p.dot(M.gold, 4, ...R(0, -0.26, a));
      return;
    case 'wheel': {
      p.next({ grain: 0.1 }).oval(M.wood, 0, 0, 0.1, 0.1);
      p.next().oval(M.iron, 0, 0, 0.03, 0.03);
      for (let i = 0; i < 3; i++) {
        const t = a + (i / 3) * Math.PI;
        p.line(M.wood, 1, Math.cos(t) * 0.09, Math.sin(t) * 0.09, -Math.cos(t) * 0.09, -Math.sin(t) * 0.09);
      }
      return;
    }
    case 'frame':
      p.next({ grain: 0.12 }).poly(M.gold, ...pts(a, -0.04, -0.19, 0.04, -0.19, 0.04, 0.19, -0.04, 0.19));
      p.dot(M.red, 3, ...R(0, 0, a));
      return;
    case 'eye':
      p.next({ shade: 'glow', rim: false }).oval(M.eye, 0, 0, 0.025, 0.025);
      return;
    case 'feather':
      // a crow's flight feather: slate vane, a pale quill so it reads on the dark stage
      p.next({ shade: 'flat', lift: 0.25 }).poly(M.iron, ...pts(a, -0.07, 0.0, -0.03, -0.022, 0.05, -0.012, 0.07, 0.0, 0.03, 0.02, -0.04, 0.016));
      p.line(M.lilac, 3, ...R(-0.065, 0.0, a), ...R(0.06, 0.0, a));
      return;
    case 'wax':
      p.next({ lift: 0.25 }).oval(M.cream, 0, 0, 0.035, 0.024 + (v % 2) * 0.008, a);
      return;
  }
}
const circle = (cx: number, cy: number, r: number, n: number) => ellipse(cx, cy, r, r, n);
function ellipse(cx: number, cy: number, rx: number, ry: number, n: number) {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(cx + Math.cos((i / n) * tau) * rx, cy + Math.sin((i / n) * tau) * ry);
  return out;
}

/** A gore piece: a procedural `Bit` or a cutout name from art/foes (teeth, springs, gears, plates, glass…). */
export type PieceName = string;
/** The procedural stand-in for a cutout (used until the art loads, and for physics radius/rolling class). */
export function procOf(name: PieceName): Bit {
  if (name in BIT_R) return name as Bit;
  if (name.startsWith('mask')) return 'maskR';
  if (name.startsWith('visor')) return 'helm';
  if (name.startsWith('skull')) return 'skull';
  if (name.startsWith('lens')) return 'eye';
  if (name.startsWith('servo')) return 'gear';
  if (name.startsWith('cable') || name.startsWith('board') || name.startsWith('hand')) return 'shard';
  if (name === 'hull') return 'plate';
  if (name.startsWith('cage') || name.startsWith('mirror')) return 'frame';
  if (name.startsWith('tooth')) return 'tooth';
  if (name.startsWith('chip')) return 'shard';
  if (name.startsWith('spring')) return 'spring';
  if (name.startsWith('gear') || name.startsWith('bit')) return 'gear';
  if (name.startsWith('plate')) return 'plate';
  if (name.startsWith('glass')) return 'glass';
  if (name === 'houndHead') return 'jaw';
  if (name === 'hammer') return 'bell';
  return 'shard';
}

export type Recipe = {
  bits: ReadonlyArray<readonly [PieceName, number]>;
  /** Only while the foe still wears armor (the templar's shield). */
  armorBits?: ReadonlyArray<readonly [PieceName, number]>;
  /** Bleeds: blood colour index (0 blood, 1 oil, 2 glass glints, 3 dust). */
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
