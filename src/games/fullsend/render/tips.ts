// The caution-plate words for Full Send's Coach cues (sim/coach.ts). Pure: the renderer draws the plate while the
// shell's Coach shows the cue (GameRenderer.coach), so these follow the Coach's timing, mastery and Tips setting.
import type { FsTipId } from '../sim/coach';

export function tipPlate(tip: FsTipId, s: { jetRpm: number; moonRings: number }): string {
  switch (tip) {
    case 'fork': return 'Fork ahead! On the road, press ◀ or ▶ to pick your next set piece and scenery.';
    case 'gears': return 'Sprint coming: shift up a few gears now, then go all out when it says GO.';
    case 'lean': return 'Airtime! Lean with the paddles or ◀ ▶ so you land parallel to the slope.';
    case 'landing': return 'Level out! Lean with the paddles or ◀ ▶ to land parallel to the road. Clean landings build FLOW: free speed.';
    case 'lift': return 'Keep your FLOW up to fill LIFT. When it\'s full, a booster ramp appears ahead and launches you into the sky.';
    case 'sky': return `Sky Islands! Hold B and spin above ${Math.round(s.jetRpm)} rpm to jet up to the rings: ${Math.round(s.moonRings)} rings and a full meter open the Moon.`;
    case 'glide': return 'Falling! Hold the left paddle (or ◀) to pull back and glide down to the road instead of the sea.';
    case 'moon': return 'The Moon: low gravity and limited time. Rings give you more moon time.';
    case 'sea': return 'Splashdown! Keep pedalling: you\'ll breach back up to the road.';
    case 'wind': return 'Headwind: the pedals feel heavier for a while. A tailwind will pay it back.';
    case 'erg': return 'GO! Your trainer sets the load: no need to shift. Spin hard and hold the sprint target.';
  }
}

/** Plate opacity: fades in over a third of a second, and out as fast once the Coach takes the cue down. */
export function plateAlpha(sinceShown: number, sinceGone: number | null): number {
  const a = Math.max(0, Math.min(1, sinceShown * 3));
  return sinceGone == null ? a : Math.max(0, Math.min(a, 1 - sinceGone * 3));
}
