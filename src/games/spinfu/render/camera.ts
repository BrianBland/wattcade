// Pure fit-to-content camera framing for Spin-Fu. No DOM, no Three.js.
//
// Each stage describes the world-space box it needs on screen (`StageFraming`); `fitCamera` places the
// camera so that box fills the HUD-safe area at any aspect ratio (iPad landscape AND portrait), and
// `HudViewOffset` recenters the projection on the area above the shell HUD instead of nudging the look
// target. Stages that grow (piano tower floors, plate stacks, orbit swarms) just widen their box and the
// renderer eases toward it, which is the "dynamic zoom".
import type { Insets } from '../../../contracts';
import { computeLayout } from './layout';
import { tightropeStackTop } from './tightrope';
import { climbLoadY, FACTORY_PRESS_X, FACTORY_RIVAL_X, LAUNCH_RIDER_X, LAUNCH_TARGET_X, TUG_RIVAL_HOME_X, TUG_TRAVEL } from '../sim/roster';

export interface StageFraming {
  /** World-space center of the content the rider must see. */
  cx: number;
  cy: number;
  cz: number;
  /** Half extents of that content (world units) across the screen and up the screen. */
  halfW: number;
  halfH: number;
  /** Camera elevation above the horizon, radians (0 = side-on, PI/2 = top-down). */
  pitch: number;
}

interface CameraPose {
  x: number;
  y: number;
  z: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  /** Distance from look target to camera. */
  dist: number;
}

/** Vertical field of view the safe (above-HUD) area should get, degrees. */
const SAFE_FOV_DEG = 42;
/** Extra breathing room around the content box. */
const MARGIN = 1.1;

/**
 * Shell HUD view offset: render a virtual frame of height H + b and show its rows [b, b + H) so the
 * frustum's optical center sits in the middle of the safe area [0, H - b]. Returns the full camera fov
 * that gives the safe area exactly `SAFE_FOV_DEG`.
 */
interface HudViewOffset {
  fullW: number;
  fullH: number;
  offY: number;
  w: number;
  h: number;
  fovDeg: number;
  safeAspect: number;
}

export function hudViewOffset(W: number, H: number, insetTop: number, insetBottom: number): HudViewOffset {
  const w = Math.max(1, W);
  const h = Math.max(1, H);
  const top = Math.max(0, Math.min(h * 0.45, insetTop));
  const bottom = Math.max(0, Math.min(h * 0.45, insetBottom));
  // Virtual frame symmetric around the safe band: pad the top by `bottom` and the bottom by `top`.
  const fullH = h + top + bottom;
  const safeH = h - top - bottom;
  const tanSafe = Math.tan((SAFE_FOV_DEG * Math.PI) / 360);
  const fovDeg = (Math.atan(tanSafe * (fullH / safeH)) * 360) / Math.PI;
  return { fullW: w, fullH, offY: bottom, w, h, fovDeg, safeAspect: w / safeH };
}

/** Space the TV header strip (wave / score / menu) takes at the top of the shot. */
export const HEADER_SAFE_PX = 96;

/**
 * Spin-Fu's own view band: between the header strip and the wave timer bar (which already sits above any shell inset),
 * so the stage centres in the space the game's HUD leaves free whether or not the shell draws a bar.
 */
export function stageViewOffset(W: number, H: number, insets: Insets): HudViewOffset {
  const lay = computeLayout(W, H, insets);
  return hudViewOffset(W, H, insets.top + HEADER_SAFE_PX, Math.max(insets.bottom, H - lay.waveBar.y + 6));
}

/** Distance needed to fit a box of half extents (halfW, halfH) into a view with the given safe aspect. */
export function fitDistance(halfW: number, halfH: number, safeAspect: number): number {
  const tanV = Math.tan((SAFE_FOV_DEG * Math.PI) / 360);
  const tanH = tanV * Math.max(0.2, safeAspect);
  return Math.max(halfH / tanV, halfW / tanH) * MARGIN;
}

export function fitCamera(f: StageFraming, safeAspect: number): CameraPose {
  const dist = fitDistance(f.halfW, f.halfH, safeAspect);
  const cp = Math.cos(f.pitch);
  return {
    x: f.cx,
    y: f.cy + Math.sin(f.pitch) * dist,
    z: f.cz + cp * dist,
    lookX: f.cx,
    lookY: f.cy,
    lookZ: f.cz,
    dist,
  };
}

/** Exponential ease of one framing toward another (frame-rate independent). */
export function easeFraming(cur: StageFraming, target: StageFraming, dt: number, rate = 3.2): StageFraming {
  const k = 1 - Math.exp(-Math.max(0, dt) * rate);
  const lerp = (a: number, b: number) => a + (b - a) * k;
  return {
    cx: lerp(cur.cx, target.cx),
    cy: lerp(cur.cy, target.cy),
    cz: lerp(cur.cz, target.cz),
    halfW: lerp(cur.halfW, target.halfW),
    halfH: lerp(cur.halfH, target.halfH),
    pitch: lerp(cur.pitch, target.pitch),
  };
}

/** The slice of the sim snapshot the framing reads (kept structural so tests can build it by hand). */
export interface FramingInput {
  pairingId: string;
  conveyor: { active: boolean; mode: string; climbHeight?: number; balanceStack?: number; cuts?: number };
  weapon: { reach: number };
  enemies: ReadonlyArray<{ x: number; z: number; r: number; state: string }>;
}

const ORBIT_MIN_R = 6.6;
const ORBIT_MAX_R = 10.8;
/** Enemies further out than this are still walking in from the spawn ring and don't widen the shot. */
const ORBIT_SPAWN_IGNORE_R = 10.9;

/** Where the camera should look for the current stage. Pure: same snapshot slice -> same framing. */
export function stageFraming(s: FramingInput): StageFraming {
  if (!s.conveyor.active) {
    // Orbit arena: widen to keep every incoming enemy (and the weapon's reach) in shot.
    let far = s.weapon.reach + 3.2;
    for (const e of s.enemies) {
      if (e.state !== 'approach') continue;
      const d = Math.hypot(e.x, e.z) + e.r;
      if (d < ORBIT_SPAWN_IGNORE_R && d > far) far = d;
    }
    const R = Math.max(ORBIT_MIN_R, Math.min(ORBIT_MAX_R, far + 0.6));
    const pitch = 0.6;
    return { cx: 0, cy: 0.6, cz: 0.4, halfW: R, halfH: R * Math.sin(pitch) + 1.1, pitch };
  }
  switch (s.conveyor.mode) {
    case 'factory':
      // The whole long belt: your bike + press on the left to the rival's arena on the right.
      return {
        cx: (FACTORY_PRESS_X - 3.2 + FACTORY_RIVAL_X + 2.6) / 2,
        cy: 1.4,
        cz: 1.45,
        halfW: (FACTORY_RIVAL_X + 2.6 - (FACTORY_PRESS_X - 3.2)) / 2,
        halfH: 3.0,
        pitch: 0.55,
      };
    case 'balance': {
      const top = tightropeStackTop(s.conveyor.balanceStack ?? 1);
      return { cx: 0, cy: top * 0.5 + 0.3, cz: 1.45, halfW: 5.6, halfH: top * 0.5 + 1.2, pitch: 0.34 };
    }
    case 'launcher':
      // Your bike and the fork at one end, the whole bullseye at the other, and the arc of the shot between them.
      return {
        cx: (LAUNCH_RIDER_X - 1.4 + LAUNCH_TARGET_X + 2.3) / 2,
        cy: 1.9,
        cz: 1.45,
        halfW: (LAUNCH_TARGET_X + 2.3 - (LAUNCH_RIDER_X - 1.4)) / 2,
        halfH: 3.4,
        pitch: 0.42,
      };
    case 'tug':
      // Both bikes at full rope travel either way, plus the mud pit between them.
      return { cx: 0, cy: 1.35, cz: 1.45, halfW: TUG_RIVAL_HOME_X + TUG_TRAVEL + 1.0, halfH: 2.5, pitch: 0.4 };
    case 'climb': {
      // Step out one storey at a time: frame the street (rider) up to one floor above the hoisted load,
      // drifting left onto the skyscraper's facade so the higher-floor gags come into view.
      const top = climbLoadY((s.conveyor.cuts ?? 0) + 1, 0) + 3.8;
      const halfH = Math.max(3.9, top / 2 + 0.7);
      const grow = Math.max(0, halfH - 3.9);
      return {
        cx: -1.2 - Math.min(4.2, grow * 0.3),
        cy: top / 2 - 0.1,
        cz: 1.45,
        halfW: 5.6 + grow * 0.25,
        halfH,
        pitch: 0.3 - Math.min(0.12, grow * 0.008),
      };
    }
    case 'loading':
      if (s.pairingId === 'sky_cablecar') {
        // Gondola hanging from the inclined haul cable, with the mountainside streaming below (cablecar.ts).
        return { cx: -1.2, cy: 3.0, cz: 1.45, halfW: 6.8, halfH: 4.0, pitch: 0.26 };
      }
      return { cx: -0.6, cy: 1.8, cz: 1.45, halfW: 6.4, halfH: 2.9, pitch: 0.42 };
    default:
      // Conveyor / gator chomp / harbor winch: front-wheel tool + the incoming lane.
      return { cx: -0.6, cy: 1.3, cz: 1.45, halfW: 6.8, halfH: 2.7, pitch: 0.54 };
  }
}
