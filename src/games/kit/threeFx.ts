// Three.js helpers for 3D games (renderer-only).
/**
 * Shift a linear `THREE.Fog(color, near, far)` range outward when a camera pulls back (e.g. portrait aspect ratio)
 * so the subject-to-fog distance stays constant instead of pushing horizon scenery into fog.
 */
export function fogRangeForDistance(
  baseNear: number,
  baseFar: number,
  baseDist: number,
  camDist: number,
): { near: number; far: number } {
  const pullback = Math.max(0, camDist - baseDist);
  const near = Math.max(0, baseNear + pullback);
  const far = Math.max(near + 1, baseFar + pullback);
  return { near, far };
}
