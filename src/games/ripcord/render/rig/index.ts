// RIPCORD v3 hero + foe drawing seam (owner: the Blade/Bestiary workstreams). The run director calls these with the
// low-resolution pixel-stage context already transformed to WORLD space (1 unit = hero height, +y up is flipped by
// the caller: draw with y growing DOWN from the feet, i.e. feet at (0,0) after `toLocal`), `u` art px = 1 world unit.
export { drawHeroRig as drawHero, heroFocus, heroReady, heroRimFor, mirrorHero, resetHero, rigOptions } from './heroDraw';
// (deaths go to the gore layer: also call `drawFoeFx`, back + front, per frame)
export { drawFoeRig as drawFoe, drawFoeFx, mirrorFoes, releaseFoes, roomFoes, setFoeMotion } from './foe';
export { loadFoeArt } from './foeArt';
export { bossGait, bossPoseOf, chestOf, drawBossRig, setBossMotion, warmBoss, type BossLook, type BossPose } from './foeBoss';
