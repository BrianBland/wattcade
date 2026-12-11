// Pure two-bone IK for Spin-Fu's cyclist (no Three.js, no DOM).
//
// Legs and arms live in the bike's side plane (Y up, Z forward). A limb segment rests pointing straight
// down (-Y); `angle` is the rotation about +X that swings it onto its target, matching Object3D.rotation.x.

export interface LimbSolve {
  kneeY: number;
  kneeZ: number;
  /** rotation.x for the upper segment (thigh / upper arm). */
  upperAngle: number;
  /** rotation.x for the lower segment (shin / forearm). */
  lowerAngle: number;
  /** False when the target was out of reach and the limb is stretched or folded as far as it goes. */
  reached: boolean;
}

export function newLimbSolve(): LimbSolve {
  return { kneeY: 0, kneeZ: 0, upperAngle: 0, lowerAngle: 0, reached: true };
}

/** rotation.x that points a down-hanging segment along (dy, dz). */
export function segmentAngle(dy: number, dz: number): number {
  return Math.atan2(-dz, -dy);
}

/**
 * Solve a two-bone chain from a root (hip/shoulder) to a target (ankle/wrist) in the Y-Z plane.
 * `bend` +1 puts the middle joint on the forward side of a downward limb (a knee), -1 behind (an elbow).
 * Writes into `out` so per-frame callers allocate nothing.
 */
export function solveTwoBone(
  rootY: number,
  rootZ: number,
  targetY: number,
  targetZ: number,
  upper: number,
  lower: number,
  bend: 1 | -1,
  out: LimbSolve,
): LimbSolve {
  let dy = targetY - rootY;
  let dz = targetZ - rootZ;
  let d = Math.hypot(dy, dz);
  const maxD = upper + lower - 1e-4;
  const minD = Math.abs(upper - lower) + 1e-4;
  out.reached = d <= maxD && d >= minD;
  if (d < 1e-6) {
    dy = -1;
    dz = 0;
    d = minD;
  }
  const uy = dy / d;
  const uz = dz / d;
  const dc = Math.min(maxD, Math.max(minD, d));
  // Law of cosines: angle at the root between the root->target line and the upper segment.
  const cosA = Math.min(1, Math.max(-1, (upper * upper + dc * dc - lower * lower) / (2 * upper * dc)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  // Perpendicular to the reach line; for a downward reach (+1) points forward (+Z).
  const ny = uz * bend;
  const nz = -uy * bend;
  out.kneeY = rootY + upper * (cosA * uy + sinA * ny);
  out.kneeZ = rootZ + upper * (cosA * uz + sinA * nz);
  out.upperAngle = segmentAngle(out.kneeY - rootY, out.kneeZ - rootZ);
  // The lower segment aims at the clamped target along the original reach line.
  const ty = rootY + uy * dc;
  const tz = rootZ + uz * dc;
  out.lowerAngle = segmentAngle(ty - out.kneeY, tz - out.kneeZ);
  return out;
}

/** Pedal spindle position for a crank at `angle` (crankSet.rotation.x); the left pedal is `angle + PI`. */
export function pedalPoint(centerY: number, centerZ: number, radius: number, angle: number): { y: number; z: number } {
  return { y: centerY + radius * Math.cos(angle), z: centerZ + radius * Math.sin(angle) };
}
