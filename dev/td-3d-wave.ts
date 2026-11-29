// Full-wave stress scene for the 3D test page (?wave=1): the peak of a real run (a 20-minute headless ride peaks at
// 66 aliens alive with 13 towers built), so frame rate can be judged against the game's worst case, not one model.
import * as THREE from 'three';
import { mergeStatic } from './td-3d-merge';
import { Batcher } from './td-3d-batch';
import { withDetail } from './td-3d-three';
import { TeslaTower } from './td-3d-tesla';
import { Flamethrower, Mortar, PrismLens } from './td-3d-towers';
import { Warrior } from './td-3d-warrior';
import { Glider } from './td-3d-glider';
import { Broodmother } from './td-3d-brood';
import type { Alien, AlienEnv } from './td-3d-kit';
import { V, rng } from './td-3d-util';

export const WAVE_TOWERS = 13, WAVE_ALIENS = 66;
type AnyTower = TeslaTower | Flamethrower | PrismLens | Mortar;
/** what each wave alien is, in the mix a late wave fields */
export const WAVE_MIX: Array<[string, number]> = [['warrior', 40], ['glider', 18], ['brood', 8]];

export class Wave {
  readonly aliens: Alien[] = [];
  readonly towers: Array<{ kind: string; t: AnyTower }> = [];
  readonly buildMs: number;
  readonly batcher: Batcher | null = null;
  /** each material's look as built, before its tower's level and animation moved it (see Batcher.build) */
  private keys = new Map<THREE.Material, string>();
  private R = rng(9);
  private arcT: number[] = [];
  /** `detail`: share of the usual segment counts (game zoom needs far fewer); `batch`: draw through the Batcher */
  constructor(private env: AlienEnv, scene: THREE.Scene, camera: THREE.Camera, opts: { detail?: number; batch?: boolean } = {}) {
    const t0 = performance.now(), before = new Set(scene.children);
    if (opts.batch !== false) this.batcher = new Batcher(scene);
    withDetail(opts.detail ?? 1, () => this.populate(scene, camera));
    const mine = scene.children.filter((o) => !before.has(o));
    // a forward renderer pays for every point light on every lit pixel: ~90 tower and alien glow lights would sink a
    // phone, so the crowd goes without (the bloom still carries their glow); the hero tower and alien keep theirs
    for (const o of mine) o.traverse((c) => { if ((c as THREE.PointLight).isPointLight) c.visible = false; });
    this.batcher?.build(mine, this.keys);
    // most of a tower's parts are hidden for good (merged into one mesh, or another level's parts): skip their world
    // matrices; one that's shown again is updated from its parent the same frame
    for (const o of mine) o.traverse((c) => { c.updateMatrixWorld = skipHidden; });
    this.buildMs = performance.now() - t0;
  }
  private populate(scene: THREE.Scene, camera: THREE.Camera) {
    const env = this.env, L = env.length;
    // pads on alternating sides of the road, evenly along it
    for (let i = 0; i < WAVE_TOWERS; i++) {
      const p = env.path(0.9 + (i * (L - 1.8)) / (WAVE_TOWERS - 1)), side = i % 2 ? 1 : -1;
      const x = p.x - p.tz * side * 1.5, z = p.z + p.tx * side * 1.5, at = V(x, env.ground(x, z) + 0.02, z);
      const kind = ['tesla', 'flamer', 'prism', 'mortar'][i % 4], level = 1 + (i % 5);
      const t: AnyTower = kind === 'tesla' ? new TeslaTower(scene, at) : kind === 'flamer' ? new Flamethrower(scene, at) : kind === 'prism' ? new PrismLens(scene, at) : new Mortar(scene, at);
      // only the hero Prism gets live reflections; the wave's lenses reflect the sky light
      if (t instanceof PrismLens) { t.staticReflections(); t.solidGlass(); }
      if (this.batcher) t.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && !Array.isArray(m) && !this.keys.has(m)) this.keys.set(m, this.batcher!.matKey(m)); });
      t.setLevel(level); mergeStatic(t.root, sweep(t, at, camera)); t.setLevel(level);
      this.towers.push({ kind, t });
    }
    // aliens spaced along the road
    const kinds: string[] = []; for (const [k, n] of WAVE_MIX) for (let i = 0; i < n; i++) kinds.push(k);
    for (let i = kinds.length - 1; i > 0; i--) { const j = Math.floor(this.R() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
    kinds.forEach((k, i) => {
      const s = 0.4 + (i / kinds.length) * (L - 0.8);
      const a: Alien = k === 'warrior' ? new Warrior(env, s) : k === 'glider' ? new Glider(env, s) : new Broodmother(env, s);
      a.setVisible(true); this.aliens.push(a);
    });
  }
  setVisible(v: boolean) { for (const a of this.aliens) a.setVisible(v); for (const { t } of this.towers) t.root.visible = v; }
  /** after the scene's world matrices are current: hand the parts' poses to the batches */
  sync() { this.batcher?.sync(); }
  update(t: number, dt: number, camera: THREE.Camera, R: () => number) {
    for (const a of this.aliens) { a.step(dt); a.update(t, 'walk'); }
    for (const entry of this.towers) {
      const tw = entry.t, at = tw.root.position, target = this.nearest(at);
      if (tw instanceof TeslaTower) { // re-struck ~14 times a second, as the hero's are; staggered so they don't all land on one frame
        const k = this.towers.indexOf(entry); if ((this.arcT[k] = (this.arcT[k] ?? k * 0.017) - dt) <= 0) { tw.update(t, R, false); this.arcT[k] = 0.07; }
      }
      else if (tw instanceof Flamethrower) tw.update(t, dt, target, false);
      else if (tw instanceof PrismLens) tw.update(t, dt, camera);
      else tw.update(t, dt, target);
    }
  }
  private nearest(p: THREE.Vector3): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null, bd = 9;
    for (const a of this.aliens) { if (a.flying) continue; const d = a.centre.distanceToSquared(p); if (d < bd) { bd = d; best = a.centre; } }
    return best;
  }
}

const base = THREE.Object3D.prototype.updateMatrixWorld;
function skipHidden(this: THREE.Object3D, force?: boolean) { if (this.visible) base.call(this, force); }

/** a short version of the page's exercise sweep: every level, turning and firing, so moving parts stay separate */
function sweep(t: AnyTower, at: THREE.Vector3, camera: THREE.Camera) {
  const R = rng(5), aims = [V(1.2, 0.1, 0), V(-0.5, 0.1, 1.4), V(0.3, 0.6, -1.6), V(-1.6, 0.1, -0.4)].map((p) => p.add(at));
  return (check: () => void) => {
    for (let l = 1; l <= 5; l++) {
      t.setLevel(l); check();
      for (let i = 0; i < 240; i++) {
        const tt = i / 120, aim = aims[(i / 60) | 0];
        if (t instanceof TeslaTower) t.update(tt, R, i % 120 < 60);
        else if (t instanceof Flamethrower) t.update(tt, 1 / 120, aim, i % 120 < 70, 1.2);
        else if (t instanceof PrismLens) { if (i === 0) t.fire(() => aim, () => {}); t.update(tt, 1 / 120, camera); }
        else { t.update(tt, 1 / 120, aim); if (i % 120 === 10) t.fire(); }
        if (i % 8 === 0) check();
      }
    }
  };
}
