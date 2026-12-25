// Motion-comfort helpers for Warm-up Ride: scale flashes, flicker, shimmer and bob by `motionScale(profile)`.
import { hash01, type BiomeId } from '../sim/terrain';
import type { BiomeLook } from './paint';
import { portalFlash } from './portal';
import { seamKind } from './seam';

/** Portal transition flash strength, suppressed to 0 under reduced motion. */
export function portalFlashStrength(since: number, motion: number): number {
  return portalFlash(since) * motion;
}

/** Vertical Moon/underwater rider bob in buffer px; steady (0) when stopped or under reduced motion. */
export function riderBob(
  biome: BiomeId,
  gear: BiomeLook['rider'],
  speed: number,
  driveIn: number,
  t: number,
  motion: number,
  phase = 0,
  moonAmp = 2,
): number {
  if (speed <= 1 || motion <= 0) return 0;
  if (biome === 'moon' && driveIn < 0.5) return -Math.abs(Math.sin(t * 2.2 + phase)) * moonAmp * motion;
  if (gear === 'scuba') return Math.sin(t * 1.4 + phase) * motion;
  return 0;
}

/** Star alpha multiplier: gentle twinkle normally, calm steady glow under reduced motion. */
export function starTwinkle(t: number, i: number, h: number, motion: number): number {
  return 0.75 + (0.5 * Math.sin(t * (1 + h * 2) + i) - 0.25) * motion;
}

/** Drive-In marquee text alpha: neon buzz normally, steady alpha under reduced motion. */
export function marqueeAlpha(t: number, fade: number, motion: number): number {
  const buzz = Math.sin(t * 9) * (Math.sin(t * 0.7) > 0.8 ? 1 : 0);
  return fade * (motion > 0 ? 0.85 + 0.15 * buzz * motion : 0.92);
}

/** Drive-In projector beam alpha: 24 Hz film flicker normally, steady beam under reduced motion. */
export function projectorFlicker(t: number, motion: number): number {
  return motion > 0 ? 0.05 + (0.025 * Math.sin(t * 24) + 0.02 * hash01(Math.floor(t * 12))) * motion : 0.06;
}

/** Ground contact shadow under a rider, shrinking and softening as Moon/scuba bob lifts the bike. */
export function contactShadowParams(bob: number, scale = 1): { rx: number; ry: number; alpha: number } {
  const lift = Math.max(0, -bob);
  const shrink = Math.max(0.65, 1 - lift * 0.1);
  return {
    rx: 9.5 * scale * shrink,
    ry: 1.6 * scale * shrink,
    alpha: 0.28 * Math.max(0.45, 1 - lift * 0.18),
  };
}

/** Subtle wind-streak intensity (0..1) above `thresholdKph`; 0 at idle/Z2 or under reduced motion. */
export function windStreakIntensity(kph: number, thresholdKph: number, motion: number): number {
  if (motion <= 0 || kph <= thresholdKph) return 0;
  return Math.min(1, (kph - thresholdKph) / 18) * motion;
}

/** True when crossing a non-portal biome gateway should play a gentle arrival chime. */
export function shouldPlayGatewayChime(
  prevBiome: BiomeId | null,
  nextBiome: BiomeId,
  driveIn: number,
  ducked: boolean,
): boolean {
  if (!prevBiome || prevBiome === nextBiome || driveIn >= 0.5 || ducked) return false;
  return seamKind({ from: prevBiome, to: nextBiome }) === 'gate';
}
