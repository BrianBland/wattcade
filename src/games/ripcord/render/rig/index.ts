// RIPCORD v3 hero + foe drawing seam (owner: the Blade/Bestiary workstreams). The run director calls these with the
// low-resolution pixel-stage context already transformed to WORLD space (1 unit = hero height, +y up is flipped by
// the caller: draw with y growing DOWN from the feet, i.e. feet at (0,0) after `toLocal`). Stub until the rig lands.
import type { FoePlace, HeroPose, RunFrame, Strike } from '../run/types';
import { drawFoeRig } from './foe';
import { drawHeroRig } from './heroDraw';
export { heroFocus, heroReady, heroRimFor, mirrorHero, resetHero, rigOptions } from './heroDraw';

type G = CanvasRenderingContext2D;

/** Draw the hero at the origin (feet), facing +x, in art pixels where `u` art px = 1 world unit. */
export function drawHero(g: G, hero: HeroPose, strikes: readonly Strike[], frame: RunFrame, u: number): void {
  drawHeroRig(g, hero, strikes, frame, u);
}

/** Draw one foe at the origin (feet). Deaths go to the gore layer: also call `drawFoeFx` (back + front) per frame. */
export function drawFoe(g: G, foe: FoePlace, frame: RunFrame, u: number): void {
  drawFoeRig(g, foe, frame, u);
}
export { drawFoeFx, mirrorFoes, releaseFoes, roomFoes, setFoeMotion } from './foe';
export { loadFoeArt } from './foeArt';
export { bossGait, bossPoseOf, drawBossRig, setBossMotion, type BossLook, type BossPose } from './foeBoss';
