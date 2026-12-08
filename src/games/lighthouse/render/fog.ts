// Pure distance-normalized atmospheric fog math so heavy fog stays moody without blanking out portrait or wide views.

/** Default landscape camera orbit distance around the main island. */
export const BASE_FOG_DIST = 68;

/**
 * Compute FogExp2 density for the current fog/storm intensity and camera distance.
 * When the camera pulls back (portrait aspect ratio or Gull Rock zoom-out), density scales inversely with distance
 * so the island's optical visibility stays consistent instead of collapsing into a solid grey whiteout.
 */
export function fogDensityForCamera(fog: number, storm: number, camDist: number): number {
  const f = Math.max(0, Math.min(1, fog));
  const st = Math.max(0, Math.min(1, storm));
  const base = 0.0022 + f * f * 0.0155 + st * 0.0032;
  const distScale = BASE_FOG_DIST / Math.max(BASE_FOG_DIST, camDist);
  return base * distScale;
}
