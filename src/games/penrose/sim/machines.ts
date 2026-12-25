/**
 * Pure strict-TypeScript machine state machines for Penrose Pedals.
 * Implements auto-latching 2-position/detent machines, FTP-relative see-saws & beams
 * (with ERG cadence-surge parity), signed wind loads, clutch bridge warning/recoil,
 * and clean HUD status/progress indicators.
 */

import {
  clamp, DEG, isGapHidden, lerp, matFromBasisPos, matFromPosQuat, matFromPosRotX, matFromPosRotY, matFromPosRotZ,
  matMul, quatFromAxisAngle, quatFromUnitVectors, quatIdentity, quatSlerp,
  transformDir, transformPoint, UP_SKETCH, V, v3Cross, v3Dot, v3Neg, v3Norm, v3Sub,
  type Mat4, type OccluderBox, type Quat, type Vec3,
} from './math';
import { ftur, L3, sAt, SimRoad, turtle, wallLoopPts, type WallFrame } from './road';
import type { FaceKey, SimEvent, SimMachine } from './types';

type EmitFn = (e: Omit<SimEvent, 'id'>) => void;

const CRANK_TICK_DEG = 18;

/** Helper for detent-based machines with auto-latch on arrival. */
function makeDetentStepper(
  detents: readonly number[],
  startAngle: number,
  speedDegPerDrive: number,
  wrap360 = false,
) {
  const sorted = [...detents].sort((a, b) => a - b);
  let ang = startAngle;
  let sweep: 1 | -1 = startAngle <= sorted[0] + 0.5 ? 1 : -1;
  let targetDeg: number | null = null;
  let tickAccum = 0;

  const nearestIdx = (): number => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < sorted.length; i++) {
      let d = Math.abs(sorted[i] - ang);
      if (wrap360) d = Math.min(d, 360 - d);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };

  const pickNextTarget = (dirHint: -1 | 0 | 1 = 0): number => {
    const idx = nearestIdx();
    if (wrap360) {
      const step = dirHint < 0 ? -1 : 1;
      const next = (idx + step + sorted.length) % sorted.length;
      sweep = step > 0 ? 1 : -1;
      return sorted[next];
    }
    if (sorted.length === 2) {
      const next = idx === 0 ? 1 : 0;
      sweep = next > idx ? 1 : -1;
      return sorted[next];
    }
    if (dirHint !== 0) {
      const next = clamp(idx + dirHint, 0, sorted.length - 1);
      if (next !== idx) {
        sweep = dirHint > 0 ? 1 : -1;
        return sorted[next];
      }
    }
    let next = idx + sweep;
    if (next < 0 || next >= sorted.length) {
      sweep = (sweep * -1) as 1 | -1;
      next = clamp(idx + sweep, 0, sorted.length - 1);
    }
    return sorted[next];
  };

  return {
    get ang() { return ang; },
    at(deg: number): boolean {
      let d = Math.abs(ang - deg);
      if (wrap360) d = Math.min(d, 360 - d);
      return d < 0.5;
    },
    atAnyDetent(): boolean {
      return sorted.some((d) => this.at(d));
    },
    onPress(m: SimMachine, dirHint: -1 | 0 | 1, emit: EmitFn): void {
      if (!m.on) {
        targetDeg = pickNextTarget(dirHint);
        m.on = true;
        emit({ kind: 'engage', pos: m.capPos });
      } else if (sorted.length === 2) {
        // Pressing again mid-swing reverses to the opposite detent
        const other = sorted.find((d) => d !== targetDeg) ?? sorted[0];
        targetDeg = other;
        sweep = other > ang ? 1 : -1;
        emit({ kind: 'engage', pos: m.capPos });
      } else {
        // Multi-stop: pressing mid-swing disengages cleanly to nearest detent
        m.on = false;
        targetDeg = null;
        emit({ kind: 'disengage', pos: m.capPos });
      }
    },
    /** Autopilot helper: engage toward a specific detent angle (or disengage if already there). */
    driveTo(m: SimMachine, wantDeg: number | null): void {
      if (wantDeg === null || this.at(wantDeg)) {
        m.on = false;
        targetDeg = null;
        return;
      }
      targetDeg = wantDeg;
      if (wrap360) {
        const cw = ((wantDeg - ang) % 360 + 360) % 360;
        sweep = cw <= 180 ? 1 : -1;
      } else {
        sweep = wantDeg >= ang ? 1 : -1;
      }
      m.on = true;
    },
    step(m: SimMachine, dt: number, drive: number, emit: EmitFn, activeLoad: number): number {
      const lo = sorted[0], hi = sorted[sorted.length - 1];
      if (m.on && drive > 0 && targetDeg !== null) {
        const delta = drive * speedDegPerDrive;
        let diff = targetDeg - ang;
        if (wrap360) {
          diff = ((targetDeg - ang + 540) % 360) - 180;
          if (Math.abs(diff) === 180) diff = sweep * 180;
        }
        if (Math.abs(diff) <= delta + 0.05) {
          ang = wrap360 ? ((targetDeg % 360) + 360) % 360 : targetDeg;
          m.on = false;
          targetDeg = null;
          tickAccum = 0;
          emit({ kind: 'latch', pos: m.capPos });
          return 0; // Immediate resistance drop on detent lock!
        }
        const stepSign = Math.sign(diff) || sweep;
        ang += stepSign * delta;
        if (wrap360) ang = ((ang % 360) + 360) % 360;
        tickAccum += delta;
        if (tickAccum >= CRANK_TICK_DEG) {
          tickAccum -= CRANK_TICK_DEG;
          emit({ kind: 'crankTick', pos: m.capPos, pitch: 0.9 + 0.25 * clamp((ang - lo) / Math.max(1, hi - lo), 0, 1) });
        }
        return activeLoad;
      }
      if (!m.on) {
        // Settle gently onto nearest detent
        const tgt = sorted[nearestIdx()];
        let diff = tgt - ang;
        if (wrap360) diff = ((tgt - ang + 540) % 360) - 180;
        const stepAmt = clamp(diff, -60 * dt, 60 * dt);
        ang += stepAmt;
        if (wrap360) ang = ((ang % 360) + 360) % 360;
      }
      return 0;
    },
  };
}

/** A machine that swings between detents: the press and tick plumbing shared by every crank. `view` is its HUD state. */
function detentMachine(
  stepper: ReturnType<typeof makeDetentStepper>, load: number,
  spec: Pick<SimMachine, 'id' | 'kind' | 'key' | 'name' | 'capPos' | 'size' | 'transform' | 'extra'>,
  view: (on: boolean) => Pick<SimMachine, 'progress' | 'ready' | 'status'>,
): SimMachine {
  let pendingEmit: EmitFn = () => {};
  const m: SimMachine = {
    ...spec, ...view(false), on: false, value: stepper.ang, capNormal: [0, 1, 0],
    press(dirHint) { stepper.onPress(m, dirHint ?? 0, pendingEmit); },
    tick(dt, drive, _bike, _tun, emit) {
      pendingEmit = emit;
      const ld = stepper.step(m, dt, drive, emit, load);
      m.value = stepper.ang;
      Object.assign(m, view(m.on));
      return ld;
    },
  };
  return m;
}

// ---- 1. Turntable / Hub ----

export interface TurntableHandle {
  m: SimMachine;
  road: SimRoad;
  driveTo: (deg: number | null) => void;
}

export function createTurntable(opts: {
  id: string;
  key: FaceKey;
  name: string;
  pivot: Vec3;
  len: number;
  base?: number;
  open: number;
  detents?: number[];
  startAng?: number;
}): TurntableHandle {
  const base = opts.base ?? 0;
  const detents = opts.detents ?? [0, opts.open];
  const start = opts.startAng ?? 0;
  const pivotW = V(opts.pivot[0], opts.pivot[1], opts.pivot[2]);
  const stepper = makeDetentStepper(detents, start, 34, false);
  const groupId = `g_${opts.id}`;
  const getMat = (): Mat4 => matFromPosRotY(pivotW, -(base + stepper.ang) * DEG);

  const road = new SimRoad(L3([0, 0, 0], [opts.len, 0, 0], UP_SKETCH), {
    id: `${opts.id}_road`,
    turntable: true,
    transform: getMat,
    groupId,
  });

  const lo = Math.min(...detents), hi = Math.max(...detents);
  const m = detentMachine(stepper, 0.58, {
    id: opts.id, kind: 'turntable', key: opts.key, name: opts.name, capPos: [pivotW[0], pivotW[1] + 0.08, pivotW[2]], size: 0.55, transform: getMat,
  }, (on) => ({
    progress: clamp((stepper.ang - lo) / Math.max(1, hi - lo), 0, 1),
    ready: stepper.atAnyDetent(),
    status: on ? 'Turning' : `${Math.round(stepper.ang)}°`,
  }));

  return {
    m,
    road,
    driveTo: (d) => stepper.driveTo(m, d),
  };
}

// ---- 2. Crossover Disc ----

export const CROSS_MAP = [
  { W: 'N', N: 'W', E: 'S', S: 'E' },
  { N: 'E', E: 'N', S: 'W', W: 'S' },
] as const;

export const COMPASS_DIRS = { E: [1, 0], N: [0, 1], W: [-1, 0], S: [0, -1] } as const;

interface CrossDiscHandle {
  m: SimMachine;
  roads: [SimRoad, SimRoad];
  centerW: Vec3;
  R: number;
  state: () => 0 | 1 | -1;
  driveToState: (want: 0 | 1 | null) => void;
}

export function createCrossDisc(opts: {
  id: string;
  key: FaceKey;
  name: string;
  center: Vec3;
  R?: number;
}): CrossDiscHandle {
  const R = opts.R ?? 2;
  const centerW = V(opts.center[0], opts.center[1], opts.center[2]);
  const stepper = makeDetentStepper([0, 90], 0, 34, false);
  const groupId = `g_${opts.id}`;
  const getMat = (): Mat4 => matFromPosRotY(centerW, -stepper.ang * DEG);

  const c1 = new SimRoad(turtle(-R, 0, 0, 0).arc(R, 90).pts, { id: `${opts.id}_c1`, transform: getMat, groupId });
  const c2 = new SimRoad(turtle(R, 0, 180, 0).arc(R, 90).pts, { id: `${opts.id}_c2`, transform: getMat, groupId });

  const state = (): 0 | 1 | -1 => (stepper.ang < 0.5 ? 0 : stepper.ang > 89.5 ? 1 : -1);

  const m = detentMachine(stepper, 0.62, {
    id: opts.id, kind: 'crossDisc', key: opts.key, name: opts.name, capPos: [centerW[0], centerW[1] + 0.08, centerW[2]], size: 0.6, transform: getMat,
  }, () => {
    const st = state();
    return { progress: clamp(stepper.ang / 90, 0, 1), ready: st >= 0, status: st === 0 ? 'W–N / E–S' : st === 1 ? 'N–E / S–W' : 'Turning' };
  });

  return {
    m,
    roads: [c1, c2],
    centerW,
    R,
    state,
    driveToState: (w) => stepper.driveTo(m, w === null ? null : w * 90),
  };
}

// ---- 3. Peel Switch (Points) ----

interface PeelSwitchHandle {
  m: SimMachine;
  leaf: SimRoad;
  end: [number, number, number, number];
  atW: Vec3;
  driveDown: (wantDown: boolean) => void;
}

export function createPeelSwitch(opts: {
  id: string;
  key: FaceKey;
  name: string;
  line: SimRoad;
  s: number;
  dir: 1 | -1;
  side: 1 | -1;
  text?: string;
}): PeelSwitchHandle {
  const f = opts.line.at(opts.s);
  const h = Math.atan2(f.d[2], f.d[0]) / DEG + (opts.dir < 0 ? 180 : 0);
  const tp = turtle(f.p[0], f.p[2], h, f.p[1] + 0.006).arc(3, opts.side * 45);
  const P1: Vec3 = [tp.x, tp.y, tp.z];
  const P1W = V(P1[0], P1[1], P1[2]);
  const leafPts = tp.pts.map((q) => ({
    p: [q.p[0] - P1[0], q.p[1] - P1[1], q.p[2] - P1[2]] as Vec3,
    n: q.n,
  }));

  const ha = (h + opts.side * 45) * DEG;
  const axis = v3Norm(V(-Math.sin(ha), 0, Math.cos(ha)));
  const p0 = V(leafPts[0].p[0], leafPts[0].p[1], leafPts[0].p[2]);
  const tipY = (sg: number): number => transformPoint(matFromPosQuat([0, 0, 0], quatFromAxisAngle(axis, sg)), p0)[1];
  const swing = tipY(1) > tipY(-1) ? 1 : -1;
  const stepper = makeDetentStepper([0, 90], 90, 36, false);
  const groupId = `g_${opts.id}`;
  const getMat = (): Mat4 => matFromPosQuat(P1W, quatFromAxisAngle(axis, swing * (stepper.ang / 90) * 0.5));

  const leaf = new SimRoad(leafPts, { id: `${opts.id}_leaf`, transform: getMat, groupId, th: 0.18 });
  leaf.joins.push({ k: 0, to: opts.line, s: opts.s, dir: (opts.dir * -1) as 1 | -1 });
  opts.line.forks.push({ marked: true, s: opts.s, dir: opts.dir, to: leaf, toK: 0, when: () => stepper.ang < 1, text: opts.text ?? '' });

  const hr = h * DEG;
  const C0: Vec3 = [f.p[0] - Math.sin(hr) * opts.side * 0.95, f.p[2] + Math.cos(hr) * opts.side * 0.95, f.p[1]];
  const capW = V(C0[0], C0[1], C0[2] + 0.14);

  const m = detentMachine(stepper, 0.52, {
    id: opts.id, kind: 'peelSwitch', key: opts.key, name: opts.name, capPos: capW, size: 0.5, transform: getMat,
  }, () => ({
    progress: clamp(1 - stepper.ang / 90, 0, 1),
    ready: stepper.ang < 1,
    status: stepper.ang < 1 ? 'Down' : stepper.ang > 89 ? 'Up' : 'Moving',
  }));

  return {
    m,
    leaf,
    end: [P1[0], P1[1], P1[2], h + opts.side * 45],
    atW: f.p,
    driveDown: (wantDown) => stepper.driveTo(m, wantDown ? 0 : 90),
  };
}

// ---- 4. Camera Crank ----

interface CameraCrankHandle {
  m: SimMachine;
  ang: () => number;
  at: (deg: number) => boolean;
  driveTo: (deg: number | null) => void;
}

export function createCameraCrank(opts: {
  id: string;
  key: FaceKey;
  at: Vec3;
  detents: number[];
}): CameraCrankHandle {
  const start = opts.detents[0];
  const stepper = makeDetentStepper(opts.detents, start, 36, false);
  const capW = V(opts.at[0], opts.at[1], opts.at[2] + 0.08);
  const lo = Math.min(...opts.detents), hi = Math.max(...opts.detents);

  const m = detentMachine(stepper, 0.45, {
    id: opts.id, kind: 'camera', key: opts.key, name: 'Camera', capPos: capW, size: 0.55, extra: () => ({ ang: stepper.ang }),
  }, (on) => ({
    progress: clamp((stepper.ang - lo) / Math.max(1, hi - lo), 0, 1),
    ready: stepper.atAnyDetent(),
    status: on ? 'Turning' : stepper.at(0) ? 'Front' : `${Math.round(stepper.ang)}°`,
  }));

  return {
    m,
    ang: () => stepper.ang,
    at: (d) => stepper.at(d),
    driveTo: (d) => stepper.driveTo(m, d),
  };
}

// ---- 5. Drawbridge (hinged road leaf, optionally also an occluder!) ----

interface DrawbridgeHandle {
  m: SimMachine;
  road: SimRoad;
  down: () => boolean;
  occluder: OccluderBox;
  driveTo: (deg: number | null) => void;
}

export function createDrawbridge(opts: {
  id: string;
  key: FaceKey;
  hinge: Vec3;
  at: Vec3;
  len?: number;
  w?: number;
  raised?: boolean;
  /** 'z' rotates in X-Y (standard drawbridge along -x); 'x' rotates in Y-Z (mobius along -y). */
  axis?: 'z' | 'x';
}): DrawbridgeHandle {
  const len = opts.len ?? 2.4, w = opts.w ?? 1.4, axis = opts.axis ?? 'z';
  const hingeW = V(opts.hinge[0], opts.hinge[1], opts.hinge[2]);
  const start = opts.raised ? 90 : 0;
  const stepper = makeDetentStepper([0, 90], start, 36, false);
  const groupId = `g_${opts.id}`;

  const getMat = (): Mat4 =>
    axis === 'z'
      ? matFromPosRotZ(hingeW, -(stepper.ang / 90) * (Math.PI / 2))
      : matFromPosRotX(hingeW, (stepper.ang / 90) * 1.1);

  const pts = axis === 'z'
    ? L3([0, 0, 0.006], [-len, 0, 0.006], UP_SKETCH)
    : L3([0, -len, 0], [0, 0, 0], UP_SKETCH);

  const road = new SimRoad(pts, { id: `${opts.id}_road`, transform: getMat, groupId, th: 0.14 });
  const occluder: OccluderBox = axis === 'z'
    ? { min: [-len, -0.33, -w / 2], max: [0, -0.03, w / 2], transform: getMat }
    : { min: [-w / 2, -0.18, -len], max: [w / 2, 0.02, 0], transform: getMat };

  const capW = V(opts.at[0], opts.at[1], opts.at[2] + 0.08);

  const m = detentMachine(stepper, 0.6, {
    id: opts.id, kind: 'drawbridge', key: opts.key, name: 'Drawbridge', capPos: capW, size: 0.6, transform: getMat,
  }, () => ({
    progress: clamp(1 - stepper.ang / 90, 0, 1),
    ready: stepper.atAnyDetent(),
    status: stepper.ang < 1 ? 'Down' : stepper.ang > 89 ? 'Raised' : 'Moving',
  }));

  return {
    m,
    road,
    down: () => stepper.ang < 1,
    occluder,
    driveTo: (d) => stepper.driveTo(m, d),
  };
}

// ---- 6. Spring See-Saw (FTP-relative effort + ERG cadence surge parity!) ----

interface SeesawHandle {
  m: SimMachine;
  beam: SimRoad;
  tip: () => number;
}

export function createSeesaw(opts: {
  id: string;
  key: FaceKey;
  /** Sketch position of the low/left beam end at rest. */
  P: Vec3;
  baseDeg: number;
  side: 1 | -1;
}): SeesawHandle {
  const a = Math.asin(1 / 2.5);
  const X = 2.5 * Math.cos(a);
  const outerW = V(opts.P[0], opts.P[1], opts.P[2]);
  const outerMat = matFromPosRotY(outerW, -opts.baseDeg * DEG);
  let c = 0;
  let tip = 0;
  let wasTipped = false;
  const groupId = `g_${opts.id}`;

  const getMat = (): Mat4 => {
    const k = clamp((c - 0.1) / 0.8, 0, 1);
    const sm = k * k * (3 - 2 * k);
    const pivotMat = matFromPosRotZ([X, 1, 0], a * (1 - 2 * sm));
    return matMul(outerMat, pivotMat);
  };

  const beam = new SimRoad(L3([-2.5, 0, 0], [2.5, 0, 0], UP_SKETCH), {
    id: `${opts.id}_beam`,
    transform: getMat,
    groupId,
    th: 0.35,
  });

  const capLocal = V(X, -0.85 * opts.side, 1.35);
  const capW = transformPoint(outerMat, capLocal);

  const m: SimMachine = {
    id: opts.id,
    kind: 'seesaw',
    key: opts.key,
    name: 'Spring',
    on: false,
    value: 0,
    progress: 0,
    ready: false,
    status: 'Resting',
    capPos: capW,
    capNormal: [0, 1, 0],
    size: 0.6,
    transform: getMat,
    tick(dt, _drive, bike, tun, emit) {
      const holdFtp = lerp(tun.seesawHoldFtp, tun.seesawPeakFtp, c);
      // Real FTP-relative effort + ERG cadence-surge parity!
      let eff = bike.ftpFraction;
      if (bike.ergMode && bike.cadence >= tun.surgeRpm) {
        eff = Math.max(eff, tun.seesawPeakFtp + 0.16);
      }
      if (m.on && bike.cadence > 20) {
        c += (eff - holdFtp) * 1.15 * dt;
      } else {
        c -= 0.26 * dt;
      }
      c = clamp(c, 0, 1);
      const k = clamp((c - 0.1) / 0.8, 0, 1);
      tip = k * k * (3 - 2 * k);
      if (tip > 0.95 && !wasTipped) {
        wasTipped = true;
        emit({ kind: 'springTip', pos: capW });
      } else if (tip < 0.5) {
        wasTipped = false;
      }
      m.value = c;
      m.progress = tip;
      m.ready = tip > 0.95;
      m.status = tip > 0.95 ? 'Tipped' : m.on ? `${Math.round(c * 100)}%` : 'Resting';
      return m.on && bike.cadence > 20 ? 0.25 + 1.15 * c : 0;
    },
    extra: () => ({ c }),
  };

  return { m, beam, tip: () => tip };
}

// ---- 7. Cadence Lift (buttonless or buttoned faucet lift) ----

interface CadenceLiftHandle {
  m: SimMachine;
  z: () => number;
  occluder?: OccluderBox;
  groupId: string;
}

export function createCadenceLift(opts: {
  id: string;
  step: number;
  floors: number;
  /** Cadence for floor 0, and the rpm above it that reaches the top floor. */
  cadLo: number;
  cadSpan: number;
  rate: number;
  snapBand: number;
  /** Optional local OBB (world coords before lift Y offset) for curtain lifts like c-curtain. */
  occluderLocal?: { min: Vec3; max: Vec3 };
}): CadenceLiftHandle {
  const { cadLo, cadSpan, rate, snapBand } = opts;
  const top = opts.floors * opts.step;
  const groupId = `g_${opts.id}`;

  let lvl = 0;
  let z = 0;
  let moving = false;
  let lastSnappedFloor = 0;

  const getMat = (): Mat4 => matFromPosQuat([0, z, 0]);
  const occluder: OccluderBox | undefined = opts.occluderLocal
    ? { min: opts.occluderLocal.min, max: opts.occluderLocal.max, transform: getMat }
    : undefined;

  const capW: Vec3 = [0, 1, 0];
  const floorHeights = Array.from({ length: opts.floors + 1 }, (_, i) => i * opts.step);

  const m: SimMachine = {
    id: opts.id,
    kind: 'cadenceLift',
    name: 'Lift',
    on: false,
    value: 0,
    progress: 0,
    ready: true,
    status: 'Ground',
    capPos: capW,
    capNormal: [0, 1, 0],
    size: 0.65,
    transform: getMat,
    tick(dt, _drive, bike, _tun, emit) {
      const target = clamp((bike.cadence - cadLo) / cadSpan, 0, 1) * top;
      const prev = lvl;
      if (bike.cadence > 10) lvl += clamp(target - lvl, -rate * dt, rate * dt);
      moving = Math.abs(lvl - prev) > 1e-4;
      let snapped = lvl;
      let floorIdx = -1;
      for (let i = 0; i < floorHeights.length; i++) {
        if (Math.abs(lvl - floorHeights[i]) < snapBand) {
          snapped = floorHeights[i];
          floorIdx = i;
          break;
        }
      }
      z = snapped;
      if (floorIdx >= 0 && floorIdx !== lastSnappedFloor) {
        lastSnappedFloor = floorIdx;
        emit({ kind: 'latch', pos: capW, pitch: 0.85 + floorIdx * 0.14 });
      }
      m.value = z;
      m.progress = top > 0 ? clamp(z / top, 0, 1) : 0;
      m.ready = floorIdx >= 0;
      m.status = floorIdx === 0 ? 'Ground' : floorIdx > 0 ? `Floor ${floorIdx}` : 'Moving';
      return moving ? 0.25 + 0.12 * (z / Math.max(0.5, opts.step)) : 0;
    },
    extra: () => ({ floorIdx: lastSnappedFloor }),
  };

  return { m, z: () => z, occluder, groupId };
}

// ---- 8. Tide (passive effort-driven sea) ----

interface TideHandle {
  m: SimMachine;
  z: () => number;
  frac: () => number;
  groupId: string;
}

export function createTide(opts: { id: string; hi: number }): TideHandle {
  const HI = opts.hi;
  const TAU_S = 12;
  let avg = 100;
  let lvl = 0;
  let z = 0;
  let lastState: 'out' | 'mid' | 'in' = 'out';
  const groupId = `g_${opts.id}`;
  const getMat = (): Mat4 => matFromPosQuat([0, z, 0]);

  const m: SimMachine = {
    id: opts.id,
    kind: 'tide',
    name: 'Tide',
    on: false,
    value: 0,
    progress: 0,
    ready: false,
    status: 'Low tide',
    capPos: [0, 0, 0],
    capNormal: [0, 1, 0],
    size: 0.5,
    transform: getMat,
    tick(dt, _drive, bike, tun, emit) {
      const e = bike.ftpFraction * tun.effortAtFtp;
      avg += (e - avg) * Math.min(1, dt / TAU_S);
      const want = clamp((avg - 100) / 40, 0, 1) * HI;
      lvl += clamp(want - lvl, -0.15 * dt, 0.15 * dt);
      let snapped = lvl;
      if (Math.abs(lvl) < 0.26) snapped = 0;
      else if (Math.abs(lvl - HI) < 0.26) snapped = HI;
      z = snapped;
      const curState = z === HI ? 'in' : z === 0 ? 'out' : 'mid';
      if (curState !== lastState && curState !== 'mid') {
        lastState = curState;
        emit({ kind: 'latch', pitch: curState === 'in' ? 1.25 : 0.85 });
      }
      m.value = z;
      m.progress = clamp(z / HI, 0, 1);
      m.ready = z === HI || z === 0;
      m.status = z === HI ? 'High tide' : z === 0 ? 'Low tide' : `${Math.round((z / HI) * 100)}%`;
      return 0;
    },
    extra: () => ({ z }),
  };

  return { m, z: () => z, frac: () => clamp(z / HI, 0, 1), groupId };
}

// ---- 9. Wind Sock (4-stop compass with signed headwind/tailwind!) ----

interface WindSockHandle {
  m: SimMachine;
  ang: () => number;
  at: (deg: number) => boolean;
  driveTo: (deg: number | null) => void;
}

export function createWindSock(opts: {
  id: string;
  key?: FaceKey;
  x: number;
  y: number;
  a0: number;
}): WindSockHandle {
  const stepper = makeDetentStepper([0, 90, 180, 270], opts.a0, 44, true);
  const capW = V(opts.x, opts.y, 0.08);
  let pendingEmit: EmitFn = () => {};
  const NAMES = ['East', 'North', 'West', 'South'] as const;

  const m: SimMachine = {
    id: opts.id,
    kind: 'windSock',
    key: opts.key ?? 'y',
    name: 'Wind sock',
    on: false,
    value: opts.a0,
    progress: opts.a0 / 360,
    ready: true,
    status: NAMES[Math.round(opts.a0 / 90) % 4],
    capPos: capW,
    capNormal: [0, 1, 0],
    size: 0.55,
    press(dirHint) { stepper.onPress(m, dirHint ?? 0, pendingEmit); },
    tick(dt, drive, _bike, _tun, emit, wheel) {
      pendingEmit = emit;
      const crankLoad = stepper.step(m, dt, drive, emit, 0.35);
      // Signed headwind (+) / tailwind (-) resistance!
      let windLoad = 0;
      if (wheel.mode === 'road') {
        const hd = wheel.heading;
        const rad = stepper.ang * DEG;
        const headOn = hd[0] * Math.cos(rad) + hd[2] * Math.sin(rad);
        windLoad = headOn > 0 ? 0.55 * headOn : 0.35 * headOn;
      }
      m.value = stepper.ang;
      m.progress = stepper.ang / 360;
      m.ready = stepper.atAnyDetent();
      m.status = m.on ? 'Turning' : `From ${NAMES[Math.round(stepper.ang / 90) % 4]}`;
      return crankLoad + windLoad;
    },
    extra: () => ({ ang: stepper.ang }),
  };

  return {
    m,
    ang: () => stepper.ang,
    at: (d) => stepper.at(d),
    driveTo: (d) => stepper.driveTo(m, d),
  };
}

// ---- 10. Conveyor Belt ----

interface ConveyorHandle {
  m: SimMachine;
}

export function createConveyor(opts: {
  id: string;
  key?: FaceKey;
  x: number;
  y0: number;
  dy: number;
  from: SimRoad;
  lanes: SimRoad[];
  bands: [number, number];
}): ConveyorHandle {
  let off = 0;
  let lastCad = 80;
  const shift = (): number => (lastCad < opts.bands[0] ? 1 : lastCad < opts.bands[1] ? 2 : 3);
  const y1 = opts.y0 + opts.dy * opts.lanes.length;
  const ylo = Math.min(opts.y0, y1) - 0.7;
  const capW = V(opts.x + 1.2, ylo - 0.3, 0.08);

  const m: SimMachine = {
    id: opts.id,
    kind: 'conveyor',
    key: opts.key ?? 'y',
    name: 'Conveyor',
    on: false,
    value: 1,
    progress: 0.5,
    ready: false,
    status: 'Off',
    capPos: capW,
    capNormal: [0, 1, 0],
    size: 0.5,
    tick(_dt, drive, bike) {
      lastCad = bike.cadence;
      if (m.on && drive > 0) off += drive * 2.2;
      const sh = shift();
      m.value = sh;
      m.progress = sh / opts.lanes.length;
      m.ready = m.on;
      m.status = m.on ? `${sh} lane${sh > 1 ? 's' : ''}` : 'Off';
      return m.on && drive > 0 ? 0.25 : 0;
    },
    extra: () => ({ off, shift: shift() }),
  };

  opts.lanes.forEach((lane, i) => {
    opts.from.forks.push({
      s: sAt(opts.from, [opts.x, opts.y0, 0]),
      dir: 1,
      to: lane,
      toS: () => sAt(lane, [opts.x + 0.3, opts.y0 + opts.dy * (i + 1), 0]),
      slide: 0.8,
      when: () => m.on && shift() === i + 1,
      text: `Carried across ${i + 1} lane${i ? 's' : ''}`,
    });
  });

  return { m };
}

// ---- 11. Companion Block on a Rail ----

interface CompanionHandle {
  m: SimMachine;
  held: () => boolean;
  atDist: (d: number) => boolean;
  occluder: OccluderBox;
}

export function createCompanion(opts: {
  id: string;
  key?: FaceKey;
  follow: SimRoad;
  a: Vec3;
  b: Vec3;
}): CompanionHandle {
  const len = Math.hypot(opts.b[0] - opts.a[0], opts.b[1] - opts.a[1]);
  const dir: [number, number] = [(opts.b[0] - opts.a[0]) / (len || 1), (opts.b[1] - opts.a[1]) / (len || 1)];
  const z = opts.a[2];
  let tVal = 0;
  const yaw = -Math.atan2(dir[1], dir[0]);

  const getMat = (): Mat4 => {
    const pos = V(opts.a[0] + dir[0] * tVal * len, opts.a[1] + dir[1] * tVal * len, z);
    return matFromPosRotY(pos, yaw);
  };

  const occluder: OccluderBox = {
    min: [-0.525, 0, -0.525],
    max: [0.525, 1.05, 0.525],
    transform: getMat,
  };

  const capW = V(opts.a[0] - 0.9 * dir[0], opts.a[1] - 0.9 * dir[1], 0.08);
  const m: SimMachine = {
    id: opts.id,
    kind: 'companion',
    key: opts.key ?? 'a',
    name: 'Companion',
    on: false,
    value: 0,
    progress: 0,
    ready: false,
    status: 'Following',
    capPos: capW,
    capNormal: [0, 1, 0],
    size: 0.45,
    transform: getMat,
    tick(_dt, _drive, _bike, _tun, _emit, W) {
      if (!m.on && W.road === opts.follow && W.mode === 'road') {
        const f = W.s / (opts.follow.L || 1);
        tVal = f < 0.5 ? f * 2 : 2 - f * 2;
      }
      m.value = tVal * len;
      m.progress = tVal;
      m.ready = m.on;
      m.status = m.on ? 'Held' : 'Following';
      return 0;
    },
    extra: () => ({ t: tVal }),
  };

  return {
    m,
    held: () => m.on,
    atDist: (x) => Math.abs(tVal * len - x) < 0.25,
    occluder,
  };
}

// ---- 12. Clutch Bridge (dynamic edgeText, catch glow, warning shudder, recoil!) ----

interface ClutchBridgeHandle {
  m: SimMachine;
  len: () => number;
  spans: () => boolean;
  locked: () => boolean;
  span: number;
  max: number;
}

export function createClutchBridge(opts: {
  id: string;
  key?: FaceKey;
  from: SimRoad;
  to: SimRoad;
  btn?: [number, number];
  btnZ?: number;
}): ClutchBridgeHandle {
  const a = opts.from.end(1).p, b = opts.to.end(0).p;
  const span = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const max = span + 0.65;
  const d = v3Norm(v3Sub(b, a));
  let len = 0;
  let recoiling = false;
  let warned = false;
  let tickAccum = 0;

  const capW: Vec3 = opts.btn
    ? V(opts.btn[0], opts.btn[1], (opts.btnZ ?? 0) + 0.08)
    : [a[0] - d[0] * 0.9 + d[2] * 1.1, (opts.btnZ ?? a[1]) + 0.08, a[2] - d[2] * 0.9 + d[0] * 1.1];

  const spans = () => len >= span && len <= max;
  const locked = () => !m.on && !recoiling && len > 0.02;

  const m: SimMachine = {
    id: opts.id,
    kind: 'clutchBridge',
    key: opts.key ?? 'z',
    name: 'Clutch',
    on: false,
    value: 0,
    progress: 0,
    ready: false,
    status: 'Retracted',
    capPos: capW,
    capNormal: [0, 1, 0],
    size: 0.45,
    tick(dt, drive, _bike, _tun, emit) {
      if (recoiling) {
        len = Math.max(0, len - 8 * dt);
        if (len <= 0.01) { len = 0; recoiling = false; warned = false; }
      } else if (m.on && drive > 0) {
        const dl = drive * 0.24;
        len += dl;
        tickAccum += dl;
        if (tickAccum >= 0.28) {
          tickAccum -= 0.28;
          emit({ kind: 'crankTick', pos: capW, pitch: 0.85 + 0.45 * clamp(len / max, 0, 1) });
        }
        if (len >= span && !warned) {
          warned = true;
          emit({ kind: 'clutchWarn', pos: b });
        }
        if (len > max) {
          recoiling = true;
          m.on = false;
          emit({ kind: 'clutchSlip', pos: b, text: 'Clutch slipped! Rewinding bridge' });
        }
      }
      m.value = len;
      m.progress = clamp(len / span, 0, 1);
      m.ready = locked() && spans();
      m.status = recoiling ? 'Slipped!' : m.ready ? 'Locked!' : spans() ? 'Lock now!' : m.on ? 'Winding' : len > 0 ? 'Short' : 'Free';
      return m.on && drive > 0 ? 0.35 + 0.25 * clamp(len / max, 0, 1) : 0;
    },
    extra: () => ({ len, locked: locked(), warn: m.on && len >= span, recoiling }),
  };

  opts.from.gaps.push({
    k: 1,
    to: opts.to,
    toK: 0,
    when: () => locked() && spans(), // 'Bridge locked on the catch' (a gap's text would pop up as a hidden hole)
  });
  opts.from.edgeText = () => (len < span ? 'The bridge stopped short' : 'The bridge was not locked');

  return { m, len: () => len, spans, locked, span, max };
}

// ---- 13. Matching Portal Doors (momentary step button!) ----

export const DOOR_BANNERS = ['#FF6B4A', '#FFC93C', '#46D6C2'] as const;

interface DoorsHandle {
  m?: SimMachine;
  match: () => boolean;
  stepBanner: () => void;
}

export function createDoors(opts: {
  id: string;
  road: SimRoad;
  at: [number, number];
  atZ?: number;
  to: SimRoad;
  want: number;
  banners?: readonly string[];
  fixed?: boolean;
  key?: FaceKey;
  btn?: [number, number];
  text?: string;
}): DoorsHandle {
  const banners = opts.banners ?? DOOR_BANNERS;
  let i = opts.fixed ? opts.want : 0;
  let open = opts.fixed ? 1 : 0;
  const match = () => i === opts.want;
  const capW = V(opts.at[0] + (opts.btn?.[0] ?? 0), opts.at[1] + (opts.btn?.[1] ?? 1.3), (opts.atZ ?? 0) + 0.08);
  let pendingEmit: EmitFn = () => {};

  const stepBanner = () => {
    if (opts.fixed) return;
    i = (i + 1) % banners.length;
    pendingEmit({ kind: match() ? 'doorMatch' : 'bannerStep', pos: capW });
  };

  let m: SimMachine | undefined;
  if (!opts.fixed) {
    m = {
      id: opts.id,
      kind: 'doors',
      key: opts.key ?? 'a',
      name: 'Banner',
      on: false,
      value: i,
      progress: match() ? 1 : 0,
      ready: match(),
      status: match() ? 'Matched' : `Banner ${i + 1}/${banners.length}`,
      capPos: capW,
      capNormal: [0, 1, 0],
      size: 0.45,
      press() { stepBanner(); },
      tick(dt, _drive, _bike, _tun, emit) {
        pendingEmit = emit;
        open += ((match() ? 1 : 0) - open) * Math.min(1, dt * 3.5);
        m!.value = i;
        m!.progress = open;
        m!.ready = match();
        m!.status = match() ? 'Matched!' : `Banner ${i + 1}/${banners.length}`;
        m!.on = false;
        return 0;
      },
      extra: () => ({ i, match: match() }),
    };
  }

  opts.road.forks.push({
    s: sAt(opts.road, [opts.at[0], opts.at[1], opts.atZ ?? 0]),
    dir: 1,
    to: opts.to,
    toS: 0.05,
    when: match,
    text: opts.text ?? 'Through the matching doorway',
  });

  return { m, match, stepBanner };
}

// ---- 14. Reflection Pool ----

interface PoolHandle {
  m: SimMachine;
  still: () => boolean;
  ruffled: () => boolean;
}

export function createPool(opts: { id: string; calm?: number }): PoolHandle {
  const calm = opts.calm ?? 74;
  let wind = 0;
  let lastState: 'still' | 'mid' | 'ruffled' = 'still';

  const m: SimMachine = {
    id: opts.id,
    kind: 'pool',
    name: 'Pool',
    on: false,
    value: 0,
    progress: 0,
    ready: true,
    status: 'Still',
    capPos: [0, 0, 0],
    capNormal: [0, 1, 0],
    size: 0.4,
    tick(dt, _drive, bike, _tun, emit) {
      const target = clamp((bike.cadence - calm) / 10, 0, 1);
      wind += (target - wind) * Math.min(1, dt * 2.5);
      const cur = wind < 0.15 ? 'still' : wind > 0.8 ? 'ruffled' : 'mid';
      if (cur !== lastState && cur !== 'mid') {
        lastState = cur;
        emit({ kind: 'latch', pitch: cur === 'still' ? 1.15 : 0.78 });
      }
      m.value = wind;
      m.progress = wind;
      m.ready = cur !== 'mid';
      m.status = cur === 'still' ? 'Still' : cur === 'ruffled' ? 'Ruffled' : 'Stirring';
      return 0;
    },
    extra: () => ({ wind, still: wind < 0.15 }),
  };

  return { m, still: () => wind < 0.15, ruffled: () => wind > 0.8 };
}

// ---- 15. Gravity Seam (instant toggle switch) ----

export function createSeam(opts: { id: string; key?: FaceKey; at: Vec3 }): SimMachine {
  const capW = V(opts.at[0], opts.at[1], opts.at[2] + 0.08);
  let pendingEmit: EmitFn = () => {};
  const m: SimMachine = {
    id: opts.id,
    kind: 'seam',
    key: opts.key ?? 'b',
    name: 'Seam',
    on: false,
    value: 0,
    progress: 0,
    ready: false,
    status: 'Dark',
    capPos: capW,
    capNormal: [0, 1, 0],
    size: 0.45,
    press() {
      m.on = !m.on;
      pendingEmit({ kind: 'seamToggle', pos: capW, pitch: m.on ? 1.2 : 0.85 });
    },
    tick(_dt, _drive, _bike, _tun, emit) {
      pendingEmit = emit;
      m.value = m.on ? 1 : 0;
      m.progress = m.on ? 1 : 0;
      m.ready = m.on;
      m.status = m.on ? 'Lit' : 'Dark';
      return 0;
    },
  };
  return m;
}

// ---- 16. Wall Machines (for The Cube & wall puzzles) ----

function aimInWallQuat(F: WallFrame, deg: number): Quat {
  const a = deg * DEG;
  const d = v3Norm(V(F.u[0] * Math.cos(a), F.u[1] * Math.cos(a), Math.sin(a)));
  const n = v3Norm(V(F.n[0], F.n[1], F.n[2]));
  const u = v3Norm(V(F.u[0], F.u[1], F.u[2]));
  const q1 = quatFromAxisAngle(n, a);
  const ru = transformPoint(matFromPosQuat([0, 0, 0], q1), u);
  return v3Dot(ru, d) >= 0.99 ? q1 : quatFromAxisAngle(n, -a);
}

interface WallArmHandle {
  m: SimMachine;
  road: SimRoad;
  at: (deg: number) => boolean;
  driveTo: (deg: number | null) => void;
  armMat: () => Mat4;
}

export function createWallArm(opts: {
  id: string;
  F: WallFrame;
  parentMat: () => Mat4;
  pivot: [number, number];
  len: number;
  stops: [number, number];
  start?: number;
  key: FaceKey;
  name: string;
  at: [number, number];
  block?: number;
  /** True for hard-push beam (uses FTP-relative effort OR ERG surge!). */
  hardPush?: boolean;
  edgeText?: string;
}): WallArmHandle {
  const F = opts.F;
  const root = F.at(opts.pivot[0], opts.pivot[1], 0.008);
  const rootW = V(root[0], root[1], root[2]);
  const start = opts.start ?? opts.stops[0];
  const stepper = makeDetentStepper(opts.stops, start, 34, false);
  const groupId = `g_${opts.id}`;

  const bs = opts.block;
  const BR = 0.08;
  const pts = bs
    ? ftur([0, 0, 0], F.u, F.n).fwd(opts.len).curl(BR, -90).fwd(bs / 2 - BR).pts
    : L3([0, 0, 0], [F.u[0] * opts.len, F.u[1] * opts.len, F.u[2] * opts.len], F.n);

  const armMat = (): Mat4 => matMul(opts.parentMat(), matFromPosQuat(rootW, aimInWallQuat(F, stepper.ang)));
  const road = new SimRoad(pts, { id: `${opts.id}_road`, transform: armMat, groupId, th: 0.12, edgeText: opts.edgeText });

  const bl = F.at(opts.at[0], opts.at[1], 0.06);
  const blW = V(bl[0], bl[1], bl[2]);
  const nW = v3Norm(V(F.n[0], F.n[1], F.n[2]));
  let pendingEmit: EmitFn = () => {};

  const lo = Math.min(...opts.stops), hi = Math.max(...opts.stops);
  const m: SimMachine = {
    id: opts.id,
    kind: 'wallArm',
    key: opts.key,
    name: opts.name,
    on: false,
    value: start,
    progress: (start - lo) / Math.max(1, hi - lo),
    ready: true,
    status: `${Math.round(start)}°`,
    capPos: blW,
    capNormal: nW,
    size: 0.5,
    transform: armMat,
    press(dirHint) { stepper.onPress(m, dirHint ?? 0, pendingEmit); },
    tick(dt, drive, bike, tun, emit) {
      pendingEmit = emit;
      // Update world-space cap position when cube rotates/sinks
      const pm = opts.parentMat();
      m.capPos = transformPoint(pm, blW);
      m.capNormal = transformDir(pm, nW);
      const canPush = !opts.hardPush
        || bike.ftpFraction >= tun.beamPushFtp
        || (bike.ergMode && bike.cadence >= tun.surgeRpm)
        || bike.cadence >= tun.surgeRpm;
      const effDrive = canPush ? drive : 0;
      const ld = stepper.step(m, dt, effDrive, emit, opts.hardPush ? 0.95 : 0.45);
      m.value = stepper.ang;
      m.progress = clamp((stepper.ang - lo) / Math.max(1, hi - lo), 0, 1);
      m.ready = stepper.atAnyDetent();
      m.status = opts.hardPush && m.on && !canPush ? 'Push harder!' : m.on ? 'Moving' : `${Math.round(stepper.ang)}°`;
      return m.on && drive > 0 ? (opts.hardPush ? (canPush ? 0.95 : 0.55) : ld) : 0;
    },
    extra: () => {
      const uW = v3Norm(V(F.u[0], F.u[1], F.u[2]));
      return {
        len: opts.len,
        block: bs ?? 0,
        nx: nW[0], ny: nW[1], nz: nW[2],
        ux: uW[0], uy: uW[1], uz: uW[2],
      };
    },
  };

  return { m, road, at: (d) => stepper.at(d), driveTo: (d) => stepper.driveTo(m, d), armMat };
}

interface AwningHandle {
  m: SimMachine;
  occluder: OccluderBox;
  driveTo: (deg: number | null) => void;
}

export function createAwning(opts: {
  id: string;
  F: WallFrame;
  parentMat: () => Mat4;
  u0: number;
  u1: number;
  z: number;
  depth: number;
  key: FaceKey;
  at: [number, number];
}): AwningHandle {
  const F = opts.F;
  const hinge = F.at((opts.u0 + opts.u1) / 2, opts.z, 0.02);
  const hingeW = V(hinge[0], hinge[1], hinge[2]);
  const w = opts.u1 - opts.u0, d = opts.depth;
  const bx = v3Norm(V(F.u[0], F.u[1], F.u[2]));
  const by: Vec3 = [0, 1, 0];
  const bz = v3Norm(V(F.n[0], F.n[1], F.n[2]));
  const qFold = quatFromUnitVectors(bz, by);
  const stepper = makeDetentStepper([0, 90], 90, 36, false);

  // Basis transform aligning local X=u, Y=up, Z=n (right-handed)
  const xBasis = v3Dot(v3Cross(by, bz), bx) < 0 ? v3Neg(bx) : bx;
  const basisMat = matFromBasisPos(xBasis, by, bz, [0, 0, 0]);

  const getMat = (): Mat4 => {
    const q = quatSlerp(quatIdentity(), qFold, stepper.ang / 90);
    return matMul(opts.parentMat(), matFromPosQuat(hingeW, q));
  };
  const occluder: OccluderBox = {
    min: [-w / 2, -0.04, 0],
    max: [w / 2, 0.04, d],
    transform: () => matMul(getMat(), basisMat),
  };

  const bl = F.at(...opts.at, 0.06);
  const blW = V(bl[0], bl[1], bl[2]);
  const nW = bz;
  let pendingEmit: EmitFn = () => {};

  const m: SimMachine = {
    id: opts.id,
    kind: 'awning',
    key: opts.key,
    name: 'Awning',
    on: false,
    value: 90,
    progress: 0,
    ready: false,
    status: 'Folded',
    capPos: blW,
    capNormal: nW,
    size: 0.5,
    transform: () => matMul(getMat(), basisMat),
    press(dirHint) { stepper.onPress(m, dirHint ?? 0, pendingEmit); },
    tick(dt, drive, _bike, _tun, emit) {
      pendingEmit = emit;
      const pm = opts.parentMat();
      m.capPos = transformPoint(pm, blW);
      m.capNormal = transformDir(pm, nW);
      const ld = stepper.step(m, dt, drive, emit, 0.42);
      m.value = stepper.ang;
      m.progress = clamp(1 - stepper.ang / 90, 0, 1);
      m.ready = stepper.ang < 0.5;
      m.status = stepper.ang < 0.5 ? 'Out' : stepper.ang > 89.5 ? 'Folded' : 'Moving';
      return ld;
    },
    extra: () => ({ w, d }),
  };

  return { m, occluder, driveTo: (dg) => stepper.driveTo(m, dg) };
}

interface WallLiftHandle {
  m: SimMachine;
  loop: SimRoad;
  z: () => number;
  moving: () => boolean;
}

export function createWallLift(opts: {
  id: string;
  F: WallFrame;
  parentMat: () => Mat4;
  u: [number, number];
  h: number;
  lo: number;
  hi: number;
}): WallLiftHandle {
  let lvl = 0;
  let z = opts.lo;
  let moving = false;
  const groupId = `g_${opts.id}`;
  const getMat = (): Mat4 => matMul(opts.parentMat(), matFromPosQuat([0, z, 0]));
  const loop = new SimRoad(wallLoopPts(opts.F, opts.u[0], opts.u[1], 0, opts.h, 0.4, 0.02), {
    id: `${opts.id}_loop`,
    closed: true,
    transform: getMat,
    groupId,
  });

  const m: SimMachine = {
    id: opts.id,
    kind: 'wallLift',
    name: 'Wall lift',
    on: false,
    value: opts.lo,
    progress: 0,
    ready: true,
    status: 'Low',
    capPos: [0, 0, 0],
    capNormal: [0, 1, 0],
    size: 0.4,
    transform: getMat,
    tick(dt, _drive, bike) {
      const target = clamp((bike.cadence - 55) / 30, 0, 1);
      const prev = lvl;
      lvl += clamp(target - lvl, -0.7 * dt, 0.7 * dt);
      moving = Math.abs(lvl - prev) > 1e-4;
      let zz = opts.lo + (opts.hi - opts.lo) * lvl;
      if (Math.abs(zz - opts.hi) < 0.06) zz = opts.hi;
      if (Math.abs(zz - opts.lo) < 0.06) zz = opts.lo;
      z = zz;
      m.value = z;
      m.progress = clamp(lvl, 0, 1);
      m.ready = z === opts.hi || z === opts.lo;
      m.status = z === opts.hi ? 'Top' : z === opts.lo ? 'Bottom' : 'Moving';
      return moving ? 0.15 : 0;
    },
    extra: () => {
      const uW = v3Norm(V(opts.F.u[0], opts.F.u[1], opts.F.u[2]));
      const nW = v3Norm(V(opts.F.n[0], opts.F.n[1], opts.F.n[2]));
      const cSk = opts.F.at((opts.u[0] + opts.u[1]) / 2, opts.h / 2, -0.01);
      const cW = V(cSk[0], cSk[1], cSk[2]);
      const r0Sk = opts.F.at(opts.u[0] - 0.35, (opts.lo + opts.hi + opts.h) / 2, 0.02);
      const r1Sk = opts.F.at(opts.u[1] + 0.35, (opts.lo + opts.hi + opts.h) / 2, 0.02);
      const r0W = V(r0Sk[0], r0Sk[1], r0Sk[2]);
      const r1W = V(r1Sk[0], r1Sk[1], r1Sk[2]);
      return {
        lo: opts.lo, hi: opts.hi, h: opts.h, w: opts.u[1] - opts.u[0],
        cx: cW[0], cy: cW[1], cz: cW[2],
        r0x: r0W[0], r0y: r0W[1], r0z: r0W[2],
        r1x: r1W[0], r1y: r1W[1], r1z: r1W[2],
        ux: uW[0], uy: uW[1], uz: uW[2],
        nx: nW[0], ny: nW[1], nz: nW[2],
      };
    },
  };

  return { m, loop, z: () => z, moving: () => moving };
}

// ---- 17. Hidden-Gap / Live-Gap Occlusion Helper ----

export function addLiveGap(
  A: SimRoad, kA: 0 | 1, B: SimRoad, kB: 0 | 1,
  getOccluders: () => readonly OccluderBox[],
  getViewDirD: () => Vec3,
  text: string,
): { hidden: () => boolean; a: () => Vec3; b: () => Vec3 } {
  const hidden = () => isGapHidden(A.end(kA).p, B.end(kB).p, getOccluders(), getViewDirD());
  A.gaps.push({ k: kA, to: B, toK: kB, when: hidden, text });
  B.gaps.push({ k: kB, to: A, toK: kA, when: hidden, text });
  A.edgeText = B.edgeText = 'The hole was in plain sight';
  return { hidden, a: () => A.end(kA).p, b: () => B.end(kB).p };
}
