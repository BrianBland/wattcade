// Chapter 2a (#190): the belly's rules, pure. Waking up (cadence opens the eyes in two slow blinks), the spare parts
// (grab each one with A as you ride past it, or the bike scoops it up: generous), and the drill's layers (flesh,
// cartilage, bone), read off the drill scene's effort plan so the bore depth is effort-gated like the scene itself.
// Drill II (#193) reuses it through the gate: basalt, obsidian, a crystal geode, spread over its two bores.
import type { Scene } from './types';
import { clamp01, smooth } from '../voxel/noise';

interface BellyTuning {
  /** Pedalling at or above this cadence wakes you (rpm). */ wakeRpm: number;
  /** Seconds of pedalling to open the eyes fully. */ wakeS: number;
  /** A part is in reach this far (scene progress) either side of it. */ partReach: number;
}

export const BELLY_DEFAULTS: BellyTuning = { wakeRpm: 30, wakeS: 30, partReach: 0.07 };

export type PartId = 'bit' | 'gearbox' | 'chain';
interface PartDef { id: PartId; name: string; /** spareParts progress where it lies */ at: number }

/** The survey boat's coring rig, spilled along the last chamber. */
export const PARTS: readonly PartDef[] = [
  { id: 'bit', name: 'the drill bit', at: 0.3 },
  { id: 'gearbox', name: 'the gearbox', at: 0.48 },
  { id: 'chain', name: 'the drive chain', at: 0.66 },
];


/** Wake level for Eyes open: pedalling time, with a floor from the scene clock so a stopped rider still wakes. */
export const wakeFloor = (p: number) => smooth(0.55, 0.95, p);

/** Eyelids (0 shut .. 1 open) for a wake level 0..1: two slow blinks, then open. */
export function lidOpen(wake: number): number {
  const w = clamp01(wake);
  if (w < 0.08) return 0;
  if (w < 0.3) return 0.45 * smooth(0.08, 0.24, w) * (1 - smooth(0.24, 0.3, w)); // first blink: a slit, shut again
  if (w < 0.62) return 0.75 * smooth(0.36, 0.52, w) * (1 - smooth(0.54, 0.62, w)); // second: wider, shut again
  return smooth(0.66, 0.92, w);
}

/** Which part is in reach at spareParts progress `p` (not yet grabbed), else null. */
export function partInReach(p: number, got: ReadonlySet<PartId>, reach: number): PartDef | null {
  return PARTS.find((x) => !got.has(x.id) && Math.abs(p - x.at) <= reach) ?? null;
}

/** Parts ridden past without a grab (the bike scoops them up). */
export const partsPassed = (p: number, got: ReadonlySet<PartId>, reach: number) => PARTS.filter((x) => !got.has(x.id) && p > x.at + reach);

// ---- the drill ----------------------------------------------------------------------------------------------------

type DrillLayerId = 'flesh' | 'cartilage' | 'bone' | 'basalt' | 'obsidian' | 'geode';
export interface DrillLayer {
  id: DrillLayerId; name: string;
  /** Bore thickness (m). */ m: number;
  /** Face / wall colour (hex). */ color: number;
  /** Camera shake (m) and chatter (Hz) while boring it: soft flesh wobbles, bone bucks. */ shake: number; chatter: number;
}

/** The belly's layers, in boring order. Each one is one of drill1's Z3 blocks (80 / 84 / 86 % FTP). */
export const BELLY_LAYERS: readonly DrillLayer[] = [
  { id: 'flesh', name: 'Flesh', m: 1.4, color: 0xd2487e, shake: 0.004, chatter: 5 },
  { id: 'cartilage', name: 'Cartilage', m: 1.2, color: 0xd4e6f0, shake: 0.007, chatter: 11 },
  { id: 'bone', name: 'Bone', m: 0.9, color: 0xfff3da, shake: 0.011, chatter: 19 },
];
/** The gate's layers (Drill II), in boring order: spread over its two Z3 bores by time, not one per bore. */
export const GATE_LAYERS: readonly DrillLayer[] = [
  { id: 'basalt', name: 'Basalt', m: 1.5, color: 0x3b3438, shake: 0.009, chatter: 14 },
  { id: 'obsidian', name: 'Obsidian', m: 1.0, color: 0x2c1a3a, shake: 0.012, chatter: 22 },
  { id: 'geode', name: 'Geode', m: 0.8, color: 0xb48cff, shake: 0.006, chatter: 9 },
];

const drillLayers = (sc: Pick<Scene, 'id'>): readonly DrillLayer[] => sc.id === 'drill1' ? BELLY_LAYERS : GATE_LAYERS;

/** The layer at bored depth `m` (index into `layers`); a depth on a boundary counts as the layer just finished. */
export function layerAt(layers: readonly DrillLayer[], m: number): number {
  let acc = 0;
  for (let i = 0; i < layers.length; i++) { acc += layers[i].m; if (m <= acc + 1e-9) return i; }
  return layers.length - 1;
}

/** Effort segments at or above this (fraction of FTP) are bores; the rest are the ramp-in, chip-clearing rests and
 *  the last crack. */
const BORE_FTP = 0.75;

type DrillPhase = 'start' | 'bore' | 'rest' | 'crack';
export interface DrillView {
  phase: DrillPhase;
  /** 0..1 through the phase. */ k: number;
  /** The layer at the bit (index into `layers`) and how far through it (0..1). */ layer: number; layerK: number;
  /** Bored depth and the total (m). */ depth: number; total: number;
}

/** Where the drill is at plan seconds `t` into a drill scene. Depth only grows while boring. With one layer per bore
 *  (the belly) each bore cuts its layer; otherwise (the gate) the depth runs on over the bores by plan time. */
export function drillView(sc: Pick<Scene, 'id' | 'effort'>, t: number): DrillView {
  const layers = drillLayers(sc), total = layers.reduce((a, l) => a + l.m, 0), n = sc.effort.length;
  const boreS = sc.effort.reduce((a, [d, v]) => a + (v >= BORE_FTP ? d : 0), 0);
  const perBore = layers.length === sc.effort.filter(([, v]) => v >= BORE_FTP).length;
  const start = (j: number) => layers.slice(0, j).reduce((a, l) => a + l.m, 0);
  /** Depth range of bore j (which starts `before` bore-seconds in and lasts d). */
  const range = (j: number, before: number, d: number): [number, number] =>
    perBore ? [start(j), start(j) + layers[j].m] : [(total * before) / boreS, (total * (before + d)) / boreS];
  let acc = 0, bores = 0, boreAcc = 0, depth = 0;
  for (let i = 0; i < n; i++) {
    const [d, v] = sc.effort[i], bore = v >= BORE_FTP, end = acc + d;
    if (t < end || i === n - 1) {
      const k = d > 0 ? clamp01((t - acc) / d) : 1;
      if (bore) { const [a, b] = range(Math.min(layers.length - 1, bores), boreAcc, d); depth = a + (b - a) * k; }
      let L: number, layerK: number;
      if (perBore) { L = Math.min(layers.length - 1, bore ? bores : Math.max(0, bores - 1)); layerK = bore ? k : bores ? 1 : 0; }
      else { L = layerAt(layers, depth); layerK = clamp01((depth - start(L)) / layers[L].m); }
      const after = sc.effort.slice(i + 1).some(([, x]) => x >= BORE_FTP);
      const phase: DrillPhase = bore ? 'bore' : !bores ? 'start' : after ? 'rest' : 'crack';
      return { phase, k, layer: L, layerK, depth, total };
    }
    if (bore) { depth = range(Math.min(layers.length - 1, bores), boreAcc, d)[1]; boreAcc += d; bores++; }
    acc = end;
  }
  return { phase: 'crack', k: 1, layer: layers.length - 1, layerK: 1, depth: total, total };
}

/** Coggan Z3 (tempo): 76–90 % FTP. */
export const Z3: readonly [number, number] = [0.76, 0.9];
export const planZ3S = (sc: Pick<Scene, 'effort'>) => sc.effort.reduce((a, [d, v]) => a + (v >= Z3[0] && v <= Z3[1] ? d : 0), 0);
