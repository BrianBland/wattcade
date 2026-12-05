// The pure half of the boss tells (render3d/telegraph.ts): how the Ram's charge streak looks for its charge state.
/** game units of road the charge streak covers ahead of the boss: announced, and while charging */
export const STREAK_WARN = 26, STREAK_ON = 36;

/** how strongly the streak shows (0..1) and how far it reaches, for the boss's charge state at time t (seconds) */
export function streakLook(charge: 'warn' | 'on' | null, t: number): { alpha: number; len: number; speed: number } {
  if (charge === 'warn') return { alpha: 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 3)), len: STREAK_WARN, speed: 0.6 };
  if (charge === 'on') return { alpha: 0.75, len: STREAK_ON, speed: 2.4 };
  return { alpha: 0, len: 0, speed: 0 };
}

