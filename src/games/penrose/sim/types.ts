/**
 * Shared pure-data types for Penrose Pedals sim and renderer.
 * Zero Three.js or DOM imports.
 */

import type { CadenceTarget, Tuning, ZoneTarget } from '../../../contracts';
import type { Mat4, OccluderBox, Vec2, Vec3 } from './math';
import type { SimRoad } from './road';

export type FaceKey = 'y' | 'a' | 'b' | 'z';
export const FACE_KEYS: readonly FaceKey[] = ['y', 'a', 'b', 'z'];

export type ThemeId = 'dusk' | 'garden' | 'town' | 'prism' | 'night' | 'brass' | 'cube';

type MachineKind =
  | 'turntable'
  | 'crossDisc'
  | 'peelSwitch'
  | 'cadenceLift'
  | 'seesaw'
  | 'camera'
  | 'windSock'
  | 'conveyor'
  | 'companion'
  | 'clutchBridge'
  | 'doors'
  | 'seam'
  | 'drawbridge'
  | 'wallArm'
  | 'awning'
  | 'wallLift'
  | 'tide'
  | 'pool';

export interface BikeInput {
  cadence: number;
  /** Real FTP fraction (power3s / ftp). */
  ftpFraction: number;
  /** Normalized gear multiplier (0.72..1.38, 1.0 at neutral gear). */
  gearScale: number;
  /** True when trainer is in ERG mode (enables cadence-surge parity for effort machines). */
  ergMode: boolean;
}

/** Bike <-> Game tunables (every balance constant lives in ctx.tuning). Returns a reader for the current values. */
export function bindTunables(t: Tuning) {
  const knobs = {
    gradeBase: t.num('gradeBase', 1.0, 0, 5, 0.5, 'Base trainer grade % on flat ground'),
    gradePerLoad: t.num('gradePerLoad', 4.5, 0, 10, 0.5, 'Extra grade % at full machine/spring load'),
    gradeSlopeMax: t.num('gradeSlopeMax', 3.0, 0, 6, 0.5, 'Max extra grade % climbing walls/ramps'),
    gradeWindHead: t.num('gradeWindHead', 2.5, 0, 5, 0.5, 'Extra grade % riding directly into headwind'),
    gradeWindTail: t.num('gradeWindTail', 1.5, 0, 4, 0.5, 'Grade % relief riding with tailwind'),
    effortAtFtp: t.num('effortAtFtp', 160, 80, 300, 5, 'Tide effort units at 100% FTP (rises >100, full at 140)'),
    seesawHoldFtp: t.num('seesawHoldFtp', 0.68, 0.4, 1.0, 0.02, 'FTP fraction where see-saw starts winding'),
    seesawPeakFtp: t.num('seesawPeakFtp', 1.02, 0.7, 1.4, 0.02, 'FTP fraction needed to hold see-saw fully tipped'),
    beamPushFtp: t.num('beamPushFtp', 0.96, 0.65, 1.35, 0.02, 'FTP fraction needed to raise hard-push wall beams'),
    surgeRpm: t.num('surgeRpm', 86, 72, 105, 1, 'Cadence surge rpm alternative for effort mechanics in ERG mode'),
    wheelSpeedBase: t.num('wheelSpeedBase', 1.85, 1.1, 2.8, 0.05, 'Base wheel rolling speed (m/s) at 80 rpm'),
    wheelSpeedMin: t.num('wheelSpeedMin', 0.78, 0.4, 1.0, 0.02, 'Wheel speed multiplier at soft cadence'),
    wheelSpeedMax: t.num('wheelSpeedMax', 1.30, 1.0, 1.8, 0.05, 'Wheel speed multiplier at brisk cadence'),
  };
  return () => Object.fromEntries(Object.entries(knobs).map(([k, get]) => [k, get()])) as { [K in keyof typeof knobs]: number };
}
export type SimTunables = ReturnType<ReturnType<typeof bindTunables>>;

export interface SimMachine {
  id: string;
  kind: MachineKind;
  key?: FaceKey;
  name: string;
  on: boolean;
  /** Current scalar state (degrees, height m, spring 0..1, length m, banner index, etc.). */
  value: number;
  /** Normalized progress 0..1 for HUD & visual meters. */
  progress: number;
  /** True when aligned/locked/ready at a useful state. */
  ready: boolean;
  /** Short status label shown in controller ActionIndicators. */
  status: string;
  /** World-space position of the machine's interactive cap (Three/world coords). */
  capPos: Vec3;
  /** Cap outward normal (Three/world coords, default [0,1,0]). */
  capNormal: Vec3;
  /** Bloom scale size. */
  size: number;
  /** Optional visibility/liveness predicate (e.g. active wall of The Cube). */
  live?: () => boolean;
  /** Optional custom press handler (overrides default toggle). */
  press?: (dirHint?: -1 | 0 | 1) => void;
  /** Step machine state; returns signed load. */
  tick: (dt: number, drive: number, bike: BikeInput, tun: SimTunables, emit: (e: Omit<SimEvent, 'id'>) => void, wheel: WheelState) => number;
  /** Optional current world transform for renderer synchronization. */
  transform?: () => Mat4;
  /** Optional extra visual state payload (e.g. door match, pool wind, lift floor, clutch catch). */
  extra?: () => Record<string, number | boolean | string>;
}

export interface SimKey {
  id: string;
  /** World position of key pickup. */
  pos: Vec3;
  got: boolean;
  /** Pickup fade progress 0..1. */
  anim: number;
}

export interface SimGate {
  id: string;
  pos: Vec3;
  dir: Vec3;
  open: boolean;
  angle: number;
}

export interface SimEvent {
  id: number;
  kind:
    | 'engage'
    | 'disengage'
    | 'latch'
    | 'perspJoin'
    | 'gapHidden'
    | 'key'
    | 'gateOpen'
    | 'doorMatch'
    | 'portal'
    | 'checkpoint'
    | 'fall'
    | 'win'
    | 'chapterWin'
    | 'clutchWarn'
    | 'clutchSlip'
    | 'springTip'
    | 'bannerStep'
    | 'seamToggle'
    | 'crankTick';
  pos?: Vec3;
  text?: string;
  pitch?: number;
}

export type VisualProp =
  | { kind: 'box'; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; pal?: 'stone' | 'deck' | 'accent' | 'idle' | 'turf' | 'roof' | 'mech' | 'mechDark' | string; groupId?: string }
  | { kind: 'cyl'; x: number; y: number; r: number; z0: number; z1: number; pal?: string; seg?: number; groupId?: string; rotX?: number }
  | { kind: 'dome'; x: number; y: number; z: number; r: number; pal?: string; groupId?: string }
  | { kind: 'roof'; x0: number; y0: number; x1: number; y1: number; z: number; h: number; pal?: string; groupId?: string }
  | { kind: 'tree'; x: number; y: number; z: number; s: number; groupId?: string }
  | { kind: 'loopSlab'; x0: number; y0: number; x1: number; y1: number; z: number; w?: number; pal?: string }
  | { kind: 'cliff'; x: number; y: number; z: number; zBase: number; ang?: number }
  | { kind: 'lighthouse'; x: number; y: number; z0: number; z1: number; r: number }
  | { kind: 'windmill'; x: number; y: number; z: number; machineId: string }
  | { kind: 'sea'; x0: number; y0: number; x1: number; y1: number; machineId: string; gaugeX: number; gaugeY: number; hi: number }
  | { kind: 'pool'; machineId: string; pool: [number, number, number, number]; wz: number; skyRoadPts?: Vec3[]; skyRoadH?: number; gate?: { pos: Vec3; axis: 'x' | 'y'; h0: number; h1: number } }
  | { kind: 'doorPair'; machineId: string; near: Vec3; nearAng: number; far: Vec3; farAng: number; banners: string[]; want: number; fixed?: boolean }
  | { kind: 'seamBar'; machineId: string; pos: Vec3; axis: 'x' | 'y' }
  | { kind: 'clutchVisual'; machineId: string; from: Vec3; to: Vec3; maxLen: number }
  | { kind: 'conveyorVisual'; machineId: string; x: number; y0: number; dy: number; laneCount: number }
  | { kind: 'companionVisual'; machineId: string; a: Vec3; b: Vec3; markDist?: number }
  | { kind: 'liftColumn'; machineId: string; x: number; y: number; zBase: number; step: number; floors: number; deckBox?: [number, number, number, number]; deckThickness?: number; trees?: Array<[number, number]> }
  | { kind: 'turntableVisual'; machineId: string; pivot: Vec3; rad: number }
  | { kind: 'crossDiscVisual'; machineId: string; center: Vec3; rad: number }
  | { kind: 'seesawVisual'; machineId: string; pivot: Vec3 }
  | { kind: 'cameraDial'; machineId: string; pos: Vec3 }
  | { kind: 'windSockVisual'; machineId: string; x: number; y: number; z: number }
  | { kind: 'drawbridgeVisual'; machineId: string; hinge: Vec3 }
  | { kind: 'cubeVisual'; h: number; H: number; cr: number; storey: number };

interface LevelHints {
  /** One-sentence nudge shown first (tier 1). */
  nudge: string;
  /** Concise full explanation (tier 2). */
  explain: string;
  /** Optional machine id to pulse/highlight when nudge is shown. */
  focusMachine?: string;
}

export interface SimLevelDef {
  id: string;
  name: string;
  chapter: string;
  chapterIndex: number;
  theme: ThemeId;
  yaws: number[];
  hints: LevelHints;
  /** Framing center & bounding points in sketch coords. */
  center: Vec3;
  pts: Vec3[];
  pad?: number;
  terrain?: boolean;
  /** Build the deterministic level instance. */
  build: () => BuiltSimLevel;
}

export interface BuiltSimLevel {
  roads: SimRoad[];
  machines: SimMachine[];
  keys: SimKey[];
  gates: SimGate[];
  occluders: OccluderBox[];
  visuals: VisualProp[];
  /** Initial wheel spawn. */
  spawn: () => { road: SimRoad; s: number; dir: 1 | -1 };
  /** Optional checkpoint resolver (Cube wall). */
  checkpoint?: () => { road: SimRoad; s: number; dir: 1 | -1 } | null;
  /** Optional per-tick custom updater (e.g., Cube wall turning). */
  onTick?: (dt: number, wheel: WheelState, bike: BikeInput, emit: (e: Omit<SimEvent, 'id'>) => void) => void;
  /** Live bike target guidance for the shared shell HUD. */
  hudTarget?: (wheel: WheelState) => { cadence?: CadenceTarget; zone?: ZoneTarget; hintNudge?: string; focusMachine?: string };
  /** Built-in deterministic autopilot for headless scenarios & "Watch a solve". */
  solve: (wheel: WheelState, out: { cad: number; ftp: number }) => void;
  /** Optional extra camera yaw/roll/sink state getter (used by Cube). */
  cameraState?: () => { yawDeg: number; cubeRotY?: number; cubeSink?: number; wallIndex?: number };
  /** Optional tide level 0..1 getter (for Spring Tide achievement). */
  tideLevel?: () => number | null;
  /** Optional hidden-gap status for diegetic ghost-bridge rendering. */
  hiddenGaps?: () => Array<{ a: Vec3; b: Vec3; hidden: boolean }>;
  /** Optional custom frame override. */
  frameOverride?: { center: Vec3; pts: Vec3[]; pad?: number };
  /** Pier positions collected during build. */
  anchors?: Array<[number, number, number]>;
}

type WheelMode = 'spawn' | 'road' | 'hop' | 'fall' | 'win' | 'dead';

export interface WheelState {
  mode: WheelMode;
  t: number;
  road: SimRoad;
  s: number;
  dir: 1 | -1;
  spin: number;
  /** Current world position (Three/world coords). */
  pos: Vec3;
  /** Current road normal (world). */
  normal: Vec3;
  /** Current travel heading (world). */
  heading: Vec3;
  /** Fall velocity/position in camera plane. */
  fallPos: Vec2;
  fallVel: Vec2;
  fallCamZ: number;
  fallFrom: SimRoad | null;
  /** Hop interpolation endpoints. */
  hopA: Vec3;
  hopB: Vec3;
  hopLen: number;
  hopTo: { road: SimRoad; s?: number; k?: 0 | 1; dir?: 1 | -1 } | null;
  /** Last visited safe station checkpoint. */
  lastStation: { road: SimRoad; s: number; dir: 1 | -1; index: number } | null;
}

export interface MachineSnapshot {
  id: string;
  kind: MachineKind;
  key?: FaceKey;
  name: string;
  on: boolean;
  live: boolean;
  value: number;
  progress: number;
  ready: boolean;
  capPos: Vec3;
  capNormal: Vec3;
  size: number;
  extra?: Record<string, number | boolean | string>;
}

export interface PenroseSave {
  done: string[];
  at: number;
  clean?: string[];
}

export interface PenroseSnapshot {
  /** Monotonically increasing counter whenever a new level (or restart) is loaded. */
  loadSeq: number;
  levelIndex: number;
  levelCount: number;
  chapterName: string;
  levelId: string;
  levelName: string;
  theme: ThemeId;
  state: 'play' | 'won' | 'restart';
  wonT: number;
  autopilot: boolean;
  /** Active hint tier: 0 = hidden, 1 = nudge, 2 = full explain. */
  hintTier: 0 | 1 | 2;
  hintText: string;
  focusMachine: string | null;
  /** True when the in-game chapter/level picker overlay is open. */
  pickerOpen: boolean;
  /** Active camera yaw in radians, plus optional paddle peek offset. */
  yawRad: number;
  peekYawRad: number;
  cubeRotY: number;
  cubeSink: number;
  wallIndex: number;
  /** Wheel pose for rendering. */
  wheel: {
    mode: WheelMode;
    t: number;
    pos: Vec3;
    normal: Vec3;
    heading: Vec3;
    spin: number;
    spawnPos: Vec3;
    spawnNormal: Vec3;
  };
  /** Goal endpoint pose (if level has a goal road). */
  goal: { pos: Vec3; normal: Vec3; dir: Vec3 } | null;
  machines: MachineSnapshot[];
  keys: Array<{ id: string; pos: Vec3; anim: number }>;
  gates: Array<{ id: string; angle: number }>;
  hiddenGaps: Array<{ a: Vec3; b: Vec3; hidden: boolean }>;
  /** Road world-space transforms for dynamic roads (groupId -> Mat4). */
  roadTransforms: Record<string, Mat4>;
  /** Current cadence & load for subtle visual effects. */
  cadence: number;
  /** Recent semantic events since sim start (ring buffer; renderer tracks lastEventId). */
  events: SimEvent[];
  /** Catalog summary for chapter picker & progress display. */
  done: string[];
  clean: string[];
  /** Live reference to current built level definition (read-only by renderer on loadSeq change). */
  levelDef: SimLevelDef;
  builtLevel: BuiltSimLevel;
}

export type PenroseAction =
  | { type: 'toggle'; key: FaceKey }
  | { type: 'cmd'; kind: 'restart' | 'next' | 'prev' | 'solve' | 'hint' | 'picker' }
  | { type: 'goto'; index: number }
  | { type: 'closePicker' };
