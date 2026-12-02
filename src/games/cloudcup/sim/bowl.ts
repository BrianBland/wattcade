import { easeBetween, lapAt } from './deck';
import { courses, WIDTH } from './track';

// The far bend of the oval. Blend into and out of the measured racing line
// so a rider keeping the same watts does not feel a step at the timing lines.
export function bowlCorner(at: number) {
  const d = lapAt(at);
  return easeBetween(d, 428, 468) * (1 - easeBetween(d, 610, 650));
}

export function bowlLineRate(at: number, fromX: number, toX: number, step: number) {
  const weight = bowlCorner(at);
  if (!weight || step <= 0) return 1;
  const road = courses[3],
    side = (fromX + toX) / 2;
  const a = road.world(at, side),
    b = road.world(at + 1, side);
  const c = road.track(at),
    d = road.track(at + 1);
  const centre = Math.hypot(d.x - c.x, d.z - c.z);
  const line = Math.hypot(b.x - a.x, b.z - a.z, b.y - a.y);
  const lateralFraction = ((toX - fromX) * WIDTH) / (step * centre);
  const along = Math.sqrt(Math.max(0, 1 - lateralFraction ** 2));
  return 1 + weight * ((along * centre) / line - 1);
}
