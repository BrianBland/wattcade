// The mist the fighters stand in: a soft disc of the district's own air behind the hero and behind every living enemy, so
// the painted city fades exactly where the rider has to look and stays sharp everywhere else.
import type { RunFrame } from './types';
import { makeCanvas, rgb, type Canvas, type G } from '../paint/kit';

const N = 64;
const discs = new Map<string, Canvas>();
function disc(c: string): Canvas {
  let d = discs.get(c);
  if (d) return d;
  d = makeCanvas(N, N);
  const g = d.getContext('2d')!;
  const [r, gg, b] = rgb(c);
  const f = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  for (const [at, a] of [[0, 1], [0.35, 0.72], [0.7, 0.24], [1, 0]] as const) f.addColorStop(at, `rgba(${r},${gg},${b},${a})`);
  g.fillStyle = f;
  g.fillRect(0, 0, N, N);
  discs.set(c, d);
  return d;
}

/** Half width and height (world units) and strength. */
const HERO = [2.2, 1.6, 0.7] as const;
const FOE = [1.35, 1, 0.5] as const;

export function drawMist(g: G, frame: Pick<RunFrame, 'hero' | 'foes'>, u: number, toScreen: (x: number, y: number) => [number, number], air: string): void {
  const d = disc(air);
  const put = (x: number, y: number, [hw, hh, a]: readonly [number, number, number]) => {
    const [sx, sy] = toScreen(x, y);
    g.globalAlpha = a;
    g.drawImage(d, sx - hw * u, sy - hh * u, 2 * hw * u, 2 * hh * u);
  };
  g.save();
  g.imageSmoothingEnabled = true;
  for (const f of frame.foes) if (f.reaction !== 'dead' && !f.prop) put(f.x, f.y + 0.7, FOE);
  put(frame.hero.x, frame.hero.y + 1, HERO);
  g.restore();
}

export function releaseMist(): void {
  for (const c of discs.values()) c.width = 0;
  discs.clear();
}
