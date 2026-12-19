// RIPCORD v3 hero + foe drawing seam (owner: the Blade/Bestiary workstreams). The run director calls these with the
// low-resolution pixel-stage context already transformed to WORLD space (1 unit = hero height, +y up is flipped by
// the caller: draw with y growing DOWN from the feet, i.e. feet at (0,0) after `toLocal`). Stub until the rig lands.
import type { FoePlace, HeroPose, RunFrame, Strike } from '../run/types';
import { drawFoeRig } from './foe';

type G = CanvasRenderingContext2D;

/** Draw the hero at the origin (feet), facing +x, in art pixels where `u` art px = 1 world unit. */
export function drawHero(g: G, hero: HeroPose, strikes: readonly Strike[], frame: RunFrame, u: number): void {
  g.save();
  g.rotate(hero.spin);
  g.fillStyle = '#fff1ce';
  g.fillRect(-0.15 * u, -u, 0.3 * u, u);
  g.fillStyle = '#ffbf61';
  g.fillRect(0.1 * u, -0.9 * u, 0.12 * u, 1.6 * u * (strikes.length ? 1 : 0.6));
  g.restore();
  void frame;
}

/** Draw one foe at the origin (feet). Deaths go to the gore layer: also call `drawFoeFx` (back + front) per frame. */
export function drawFoe(g: G, foe: FoePlace, frame: RunFrame, u: number): void {
  drawFoeRig(g, foe, frame, u);
}
export { drawFoeFx, releaseFoes, setFoeMotion } from './foe';
export { loadFoeArt } from './foeArt';
export { bossPoseOf, drawBossRig, setBossMotion, type BossLook, type BossPose } from './foeBoss';
