// RIPCORD Bestiary: what burns and smokes on the War Temple (temple.ts moves its limbs; foeBoss.ts draws them): its eyes,
// brighter as a blow gathers; its bared heart, beating; its broken mast tips; sparks off its knee; and the dust of its fall.
import type { Placed } from './limbs';
import { hash } from '../art';
import { drawFx } from './fxAtlas';
import { templePoints, type TempleState } from './temple';

type G = CanvasRenderingContext2D;
/** Seconds it takes to fall: when its trunk hits the floor, when it starts to go, and when it is gone. */
export const TEMPLE_FALL = { hits: 1.85, fades: 3, gone: 3.6 };

/** A light on it (it adds to the paint under it). */
function glow(g: G, x: number, y: number, r: number, rgb: string, a: number) {
  if (a <= 0.01) return;
  g.save();
  g.globalCompositeOperation = 'lighter';
  const c = g.createRadialGradient(x, y, 0, x, y, r);
  c.addColorStop(0, `rgba(${rgb},${a})`);
  c.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = c;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.restore();
}

/** Over its limbs. `k`: px per px of its art. */
export function drawTempleLights(g: G, state: TempleState, at: Record<string, Placed>, p: { t: number; dying: number; attack?: { s: number; wind: number } }, u: number, k: number, m: number) {
  const q = templePoints(state, at),
    dead = p.dying >= 0,
    winds = p.attack && p.attack.s < p.attack.wind ? p.attack.s / p.attack.wind : 0;
  // its eyes: they flicker as it dies, and go out as its legs give
  const lit = dead ? (p.dying < 1 && Math.floor(p.dying * 18) % 3 ? 0.9 * (1 - p.dying) : 0) : 0.35 + 0.65 * winds;
  for (const [x, y] of q.eyes) glow(g, x * k, y * k, u * (0.1 + 0.16 * lit), '255,70,50', 0.85 * lit);
  if (state === 5 && !(p.dying > TEMPLE_FALL.hits)) {
    // a lub-dub, racing while a blow gathers and as it dies
    const beat = (p.t * (dead ? 4.6 : winds ? 3.4 : 1.9)) % 1,
      env = (b: number) => (b >= 0 && b < 0.16 ? 1 - b / 0.16 : 0),
      pop = Math.max(env(beat), 0.55 * env(beat - 0.24)) * (m > 0 ? 1 : 0.4);
    glow(g, q.chest[0] * k, q.chest[1] * k, u * (0.42 + 0.2 * pop), '255,70,110', 0.25 + 0.55 * pop);
  }
  if (dead) return;
  // smoke that rises, grows and thins, from more of it as it is torn apart
  for (const [i, [x, y]] of q.vents.slice(0, state >= 3 ? 2 : 1).entries())
    for (let j = 0; j < 3; j++) {
      const age = (p.t * 0.7 + j / 3 + i * 0.29) % 1;
      drawFx(g, 'dust1', x * k + Math.sin(age * 5 + i) * u * 0.08, y * k - age * u * 0.9, u, { scale: 0.1 + age * 0.26, alpha: 0.7 * (1 - age) });
    }
  // the leg it kneels on spits sparks
  if (state === 4 && m > 0 && (p.t * 1.7) % 1 < 0.14) drawFx(g, 'sparks2', at.thigh.x * k, at.thigh.y * k, u, { scale: 0.35, angle: -1.2, alpha: 0.9 });
}

/** The dust its trunk throws up all along where it comes down on its face. */
export function drawTempleFall(g: G, d: number, u: number) {
  const b = d - TEMPLE_FALL.hits;
  if (b < 0 || d > TEMPLE_FALL.gone) return;
  const k = b / (TEMPLE_FALL.gone - TEMPLE_FALL.hits);
  // (low, so the wreck shows over it)
  for (let i = 0; i < 4; i++)
    drawFx(g, 'dust2', (i * 0.7 - 0.6) * u, -1, u, { scale: (0.5 + k * 0.9) * (0.8 + 0.4 * hash(i)), pivot: 'b', flip: i % 2 === 1, alpha: 0.8 * (1 - k) ** 2 });
}
