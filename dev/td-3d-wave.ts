// Full-wave stress scene for the 3D test page (?wave=1): the peak of a real run (a 20-minute headless ride peaks at
// 66 aliens alive with 13 towers built), so frame rate can be judged against the game's worst case, not one model.
import * as THREE from 'three';
import { BRIDGES, groundOn } from './td-3d-env';
import { mergeStatic, mergeStaticAll } from './td-3d-merge';
import { SpriteBatcher } from './td-3d-sprites';
import { Batcher } from './td-3d-batch';
import { AlienSkin } from './td-3d-skin';
import { withDetail } from './td-3d-three';
import { TeslaTower } from './td-3d-tesla';
import { Flamethrower, Mortar, PrismLens } from './td-3d-towers';
import { Warrior } from './td-3d-warrior';
import { Glider } from './td-3d-glider';
import { Broodmother } from './td-3d-brood';
import { makeSpecies, type SpeciesId } from './td-3d-species';
import { Insect } from './td-3d-insect';
import { Outpost } from './td-3d-outpost';
import type { Alien, AlienEnv } from './td-3d-kit';
import { V, rng } from './td-3d-util';

export const WAVE_TOWERS = 13, WAVE_ALIENS = 66;
type AnyTower = TeslaTower | Flamethrower | PrismLens | Mortar;
/** what each wave alien is, in the mix a late wave fields */
export const WAVE_MIX: Array<[string, number]> = [['warrior', 14], ['glider', 14], ['skitter', 11], ['ram', 8], ['bulwark', 6], ['stalker', 6], ['brood', 4], ['tyrant', 1], ['molten', 1], ['hydra', 1], ['storm', 1]];

export class Wave {
  readonly aliens: Alien[] = [];
  readonly towers: Array<{ kind: string; t: AnyTower }> = [];
  /** the rider's turret, at the end of the road */
  outpost!: Outpost;
  readonly buildMs: number;
  readonly batcher: Batcher | null = null; readonly sprites: SpriteBatcher | null = null; private inert: THREE.Object3D[] = []; private roots: THREE.Object3D[] = []; private handbacks = 0;
  /** each material's look as built, before its tower's level and animation moved it (see Batcher.build) */
  private keys = new Map<THREE.Material, string>();
  private R = rng(9);
  private arcT: number[] = [];
  /** crowd alien meshes before and after baking their rigid pieces */
  /** the crowd's glow lights, kept off: an alien's setVisible(true) switches its light back on, and 70 point lights
   *  make every lit pixel on screen loop over all 70 (that was most of a phone's frame) */
  private lights: THREE.Object3D[] = [];
  private pools: Array<{ light: THREE.PointLight; body: THREE.Object3D }> = []; private poolMesh!: THREE.InstancedMesh;
  /** each crowd alien drawn as one skinned mesh per material (see td-3d-skin.ts); ?skin=0 batches them instead */
  private skins: AlienSkin[] = []; private half: number[] = []; frame = 0; readonly tops: THREE.Object3D[][] = []; private skinned = true;
  /** posed elsewhere (the animation worker, td-3d-anim.ts): update() leaves the aliens alone and their world matrices
   *  arrive ready-made */
  posedElsewhere = false;
  readonly merged = { before: 0, after: 0, reasons: {} as Record<string, number> };
  /** `detail`: share of the usual segment counts (game zoom needs far fewer); `batch`: draw through the Batcher */
  constructor(private env: AlienEnv, scene: THREE.Scene, camera: THREE.Camera, opts: { detail?: number; batch?: boolean; skin?: boolean; aliensOnly?: boolean; map?: { pads: THREE.Vector3[]; base: THREE.Vector3 } } = {}) {
    this.skinned = opts.skin !== false;
    const t0 = performance.now(), before = new Set(scene.children);
    if (opts.batch !== false) this.batcher = new Batcher(scene);
    withDetail(opts.detail ?? 1, () => this.populate(scene, camera, !!opts.aliensOnly, opts.map));
    if (opts.aliensOnly) { // the worker's copy: posing only, nothing drawn
      for (const objs of this.tops) for (const o of objs) o.traverse((c) => { c.updateMatrixWorld = skipHidden; });
      this.buildMs = performance.now() - t0; return;
    }
    const mine = scene.children.filter((o) => !before.has(o));
    // a forward renderer pays for every point light on every lit pixel: ~90 tower and alien glow lights would sink a
    // phone, so the crowd goes without (the bloom still carries their glow); the hero tower and alien keep theirs
    for (const o of mine) o.traverse((c) => { if ((c as THREE.PointLight).isPointLight) { c.visible = false; this.lights.push(c); } });
    this.batcher?.build(mine, this.keys);
    if (opts.batch !== false) this.sprites = new SpriteBatcher(scene, mine); // the towers' glints and flares: one draw per look
    // ~20,000 nodes now only feed the batches and skins (their meshes sit on a hidden layer): hide those subtrees from
    // three for the length of each render, so its scene walk (the view, every shadow and reflection pass) skips them
    this.roots = mine; for (const o of mine) if (collectInert(o, this.inert)) this.inert.push(o);
    const before0 = scene.onBeforeRender as (...a: unknown[]) => void, after0 = scene.onAfterRender as (...a: unknown[]) => void, inert = this.inert, was: boolean[] = [];
    const S = scene as unknown as { onBeforeRender: (...a: unknown[]) => void; onAfterRender: (...a: unknown[]) => void };
    S.onBeforeRender = (...a: unknown[]) => { before0.apply(scene, a); for (let i = 0; i < inert.length; i++) { was[i] = inert[i].visible; inert[i].visible = false; } };
    S.onAfterRender = (...a: unknown[]) => { for (let i = 0; i < inert.length; i++) inert[i].visible = was[i]; after0.apply(scene, a); };
    // each crowd alien's glow light becomes a pool of its colour on the ground under it: one additive draw for all
    const POOL = new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c; })());
    this.poolMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: POOL, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), Math.max(1, this.pools.length));
    this.poolMesh.frustumCulled = false; this.poolMesh.castShadow = this.poolMesh.receiveShadow = false; this.poolMesh.renderOrder = 1; scene.add(this.poolMesh);
    // most of a tower's parts are hidden for good (merged into one mesh, or another level's parts): skip their world
    // matrices; one that's shown again is updated from its parent the same frame
    for (const o of mine) o.traverse((c) => { c.updateMatrixWorld = skipHidden; });
    this.buildMs = performance.now() - t0;
  }
  private populate(scene: THREE.Scene, camera: THREE.Camera, aliensOnly: boolean, map?: { pads: THREE.Vector3[]; base: THREE.Vector3 }) {
    const env = this.env, L = env.length;
    if (!aliensOnly) {
    // a map's own pads, else pads on alternating sides of the road, evenly along it
    const n = map ? map.pads.length : WAVE_TOWERS;
    for (let i = 0; i < n; i++) {
      const p = env.path(0.9 + (i * (L - 1.8)) / (WAVE_TOWERS - 1)), side = i % 2 ? 1 : -1;
      const x = map ? map.pads[i].x : p.x - p.tz * side * 1.5, z = map ? map.pads[i].z : p.z + p.tx * side * 1.5, at = V(x, env.ground(x, z) + 0.02, z);
      const kind = ['tesla', 'flamer', 'prism', 'mortar'][i % 4], level = 1 + (i % 5);
      const t: AnyTower = kind === 'tesla' ? new TeslaTower(scene, at) : kind === 'flamer' ? new Flamethrower(scene, at) : kind === 'prism' ? new PrismLens(scene, at) : new Mortar(scene, at);
      // only the hero Prism gets live reflections; the wave's lenses reflect the sky light
      if (t instanceof PrismLens) { t.staticReflections(); t.solidGlass(); }
      if (this.batcher) t.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && !Array.isArray(m) && !this.keys.has(m)) this.keys.set(m, this.batcher!.matKey(m)); });
      t.setLevel(level); mergeStatic(t.root, sweep(t, at, camera, level), undefined, true); t.setLevel(level);
      this.towers.push({ kind, t });
    }
    {
      const p = env.path(L - 0.5), x = map ? map.base.x : p.x + p.tz * 1.9, z = map ? map.base.z : p.z - p.tx * 1.9, o = new Outpost(scene, V(x, env.ground(x, z) + 0.02, z));
      if (this.batcher) o.root.traverse((c) => { const m = (c as THREE.Mesh).material as THREE.Material | undefined; if (m && !Array.isArray(m) && !this.keys.has(m)) this.keys.set(m, this.batcher!.matKey(m)); });
      const aims = [V(1.2, 0.1, 0), V(-0.5, 0.1, 1.4), V(0.3, 0.6, -1.6)].map((q) => q.add(o.root.position));
      mergeStatic(o.root, (check) => { for (const h of ['gatling', 'fireball', 'rail'] as const) { o.setHead(h); check(); for (let i = 0; i < 270; i++) { o.update(i / 120, 1 / 120, aims[(i / 90) | 0]); if (i % 120 === 5) o.fire(); if (i % 8 === 0) check(); } } o.setHead('gatling'); }, undefined, true);
      this.outpost = o;
    }
    }
    // aliens spaced along the road
    const crowd: THREE.Object3D[] = [];
    const kinds: string[] = []; for (const [k, n] of WAVE_MIX) for (let i = 0; i < n; i++) kinds.push(k);
    for (let i = kinds.length - 1; i > 0; i--) { const j = Math.floor(this.R() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
    kinds.forEach((k, i) => {
      // spread across the road in lanes (each alien walks its own offset copy of the road) so they don't overlap
      const s = 0.4 + (i / kinds.length) * (L - 0.8), lane = ((i % 3) - 1) * 0.36 + (this.R() - 0.5) * 0.1;
      // the ground follows the walk across bridges: the deck while this alien is on the upper pass, else the terrain
      let walkS = s;
      const e: AlienEnv = { ...env, path: (q: number) => { walkS = q; const p = env.path(q); return { x: p.x - p.tz * lane, z: p.z + p.tx * lane, tx: p.tx, tz: p.tz }; } };
      if (BRIDGES.length) e.ground = (x: number, z: number) => groundOn(x, z, walkS, env.ground);
      const pre = new Set(scene.children);
      const a: Alien = k === 'warrior' ? new Warrior(e, s) : k === 'glider' ? new Glider(e, s) : k === 'brood' ? new Broodmother(e, s) : makeSpecies(k as SpeciesId, e, s);
      a.setVisible(true); this.aliens.push(a);
      if (a instanceof Glider) { a.crowd = true; a.crowdPhase = i & 1; }
      // walkers pose at 30 Hz, half of them each frame; their skins ease between the last two poses on the GPU so
      // they still move at 60 Hz (td-3d-skin.ts). Gliders pose every frame: their wings aren't skinned
      this.half.push(this.skinned && !(a instanceof Glider) ? 1 + (i & 1) : a instanceof Insect && a.speed <= 0.3 ? 1 + (i & 1) : 0);
      // bake each part's rigid pieces (plates, scales, spikes, eyes) into one mesh per material: Safari's WebGL runs a
      // batch's multi-draw as one GPU draw per instance, so instances (not triangles) are what a crowd costs a phone.
      // The exercise walks it, jolts it (a lightning reflex, a burn, a stagger) and lets it settle, so anything that
      // moves in any of those stays separate; gibs break off whole parts, which keep working
      const objs = scene.children.filter((o) => !pre.has(o)), at = this.R() * 10;
      const body = objs.find((o) => (o as THREE.Mesh).isMesh || (o as THREE.Group).isGroup);
      for (const o of objs) o.traverse((c) => { if ((c as THREE.PointLight).isPointLight && body) this.pools.push({ light: c as THREE.PointLight, body }); });
      const st = mergeStaticAll(objs, (check) => {
        const p = V(0, 0, 0);
        for (let i = 0; i < 150; i++) {
          if (i === 40) a.hit(p.copy(a.centre).add(V(0.5, 0.3, 0)), 1, 'lightning');
          if (i === 70) a.hit(p.copy(a.centre).add(V(-0.5, 0.3, 0)), 1, 'fire');
          if (i === 100) a.hit(p.copy(a.centre).add(V(0, 0.3, 0.5)), 1, 'kinetic');
          a.step(1 / 20); a.update(at + i / 20, 'walk'); if (i % 3 === 0) check();
        }
      });
      a.rebuild(); // clear the exercise's burn, reflex and stagger
      crowd.push(...objs); this.tops.push(objs);
      this.merged.before += st.before; this.merged.after += st.after; for (const r in st.reasons) this.merged.reasons[r] = (this.merged.reasons[r] ?? 0) + st.reasons[r];
    });
    // the whole crowd as one skinned mesh per material: a few dozen draws instead of thousands
    if (this.skinned) this.skins.push(new AlienSkin(scene, Q_SKIN_TOWERS ? [...this.tops, this.towers.map((x) => x.t.root), [this.outpost.root]] : this.tops, Q_SKIN_TOWERS ? [...this.half, 0, 0] : this.half));
  }
  setVisible(v: boolean) { this.poolMesh.visible = v; for (const a of this.aliens) a.setVisible(v); for (const { t } of this.towers) t.root.visible = v; this.outpost.root.visible = v; }
  /** after the scene's world matrices are current: hand the parts' poses to the batches */
  /** `upload` false (a bench row): keep the lights off and the pools current but leave the batches' poses alone */
  sync(upload = true) {
    for (const l of this.lights) l.visible = false;
    const pm = this.poolMesh; let n = 0;
    if (pm.visible) for (const { light, body } of this.pools) {
      if (!body.visible || light.intensity <= 0) continue;
      if (this.posedElsewhere) _pp.setFromMatrixPosition(light.matrixWorld); else light.getWorldPosition(_pp); // (posed elsewhere: the worker sent the light's world matrix)
      const gy = this.env.ground(_pp.x, _pp.z), h = Math.max(0.05, _pp.y - gy), r = Math.min(1, (light.distance || 1.4) * 0.42 + h * 0.3);
      _pm.makeScale(r * 2, 1, r * 2).setPosition(_pp.x, gy + 0.012, _pp.z); pm.setMatrixAt(n, _pm);
      pm.setColorAt(n, _pc.copy(light.color).multiplyScalar(Math.min(1.5, light.intensity * POOL_K / (1 + h * h * 4)))); n++;
    }
    pm.count = n; pm.instanceMatrix.needsUpdate = true; if (pm.instanceColor) pm.instanceColor.needsUpdate = true;
    if (upload) this.batcher?.sync();
    if (this.batcher && this.batcher.handbacks !== this.handbacks) { this.handbacks = this.batcher.handbacks; this.inert.length = 0; for (const o of this.roots) if (collectInert(o, this.inert)) this.inert.push(o); }
    if (!this.posedElsewhere) for (const sk of this.skins) sk.sync(this.frame); // (posed elsewhere: the worker's skin filled the bones)
  }
  /** the crowd's skin (the animation worker fills its bones on its own copy) */
  get skin(): AlienSkin | null { return this.skins[0] ?? null; }
  update(t: number, dt: number, camera: THREE.Camera, R: () => number, part: 'all' | 'aliens' = 'all') {
    if (!this.posedElsewhere) this.updateAliens(t, dt);
    if (part === 'aliens') return;
    this.updateTowers(t, dt, camera, R);
  }
  /** pose the crowd (half of the walkers each frame) */
  updateAliens(t: number, dt: number) {
    this.frame++;
    if (this.frame === 1) for (const a of this.aliens) if (a instanceof Glider) a.crowdPhase = 0; // and reshapes every Glider
    for (let i = 0; i < this.aliens.length; i++) {
      const a = this.aliens[i], h = this.half[i];
      // not posed this frame: its parts keep last frame's world matrices (skipped by updateMatrixWorld)
      const still = this.frame > 1 && !!h && ((this.frame + h) & 1) === 1; // the first frame poses everyone
      for (const o of this.tops[i]) o.userData.still = still;
      if (still) continue;
      a.step(h ? dt * 2 : dt); a.update(t, 'walk');
    }
  }
  private updateTowers(t: number, dt: number, camera: THREE.Camera, R: () => number) {
    for (const entry of this.towers) {
      const tw = entry.t, at = tw.root.position, target = this.nearest(at);
      if (tw instanceof TeslaTower) { // re-struck ~14 times a second, as the hero's are; staggered so they don't all land on one frame
        const k = this.towers.indexOf(entry); if ((this.arcT[k] = (this.arcT[k] ?? k * 0.017) - dt) <= 0) { tw.update(t, R, false); this.arcT[k] = 0.07; }
      }
      else if (tw instanceof Flamethrower) tw.update(t, dt, target, false);
      else if (tw instanceof PrismLens) tw.update(t, dt, camera);
      else tw.update(t, dt, target);
    }
    // the turret fires its Gatling in bursts at whatever is nearest
    const o = this.outpost; o.update(t, dt, this.nearest(o.root.position), 1.4);
    if ((this.outT -= dt) <= 0) { o.fire(); this.outT = 0.9; }
  }
  private outT = 0;
  private nearest(p: THREE.Vector3): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null, bd = 9;
    for (const a of this.aliens) { if (a.flying) continue; const d = a.centre.distanceToSquared(p); if (d < bd) { bd = d; best = a.centre; } }
    return best;
  }
}

/** dev switch while measuring: skin the towers and the turret along with the crowd */
const Q_SKIN_TOWERS = typeof location !== 'undefined' && new URLSearchParams(location.search).get('skintowers') === '1'; // off: towers' per-tower materials make more draws skinned than batched
const _pp = new THREE.Vector3(), _pm = new THREE.Matrix4(), _pc = new THREE.Color();
/** a glow pool's strength per unit of the light's intensity (matched by eye to the point lights it stands in for) */
const POOL_K = 0.6;
const base = THREE.Object3D.prototype.updateMatrixWorld;
/** world matrices, skipping what can't have changed: hidden parts, an alien between its half-rate poses, and a tower's
 *  still subtrees (td-3d-merge.ts freezeStill) unless an ancestor moved this frame, and still alien parts baked into
 *  the skin bone of the part they ride on (td-3d-skin.ts) */
function skipHidden(this: THREE.Object3D, force?: boolean) {
  if (!this.visible || this.userData.still || this.userData.baked) return;
  if (this.userData.frozen && !force && !this.matrixWorldNeedsUpdate) return;
  base.call(this, force);
}

/** the largest subtrees under `o` that three would draw nothing from: meshes, sprites and lines only on the hidden
 *  layer (taken over by the batches and skins), lights switched off. Returns whether `o` itself is such a subtree */
function collectInert(o: THREE.Object3D, out: THREE.Object3D[]): boolean {
  const r = o as THREE.Mesh & THREE.Light & THREE.Sprite;
  let inert = !(r.isLight && o.visible) && !((r.isMesh || r.isSprite || (o as THREE.Line).isLine || (o as THREE.Points).isPoints) && (o.layers.mask & 1));
  if ((o as THREE.Camera).isCamera) inert = false;
  const kids = o.children.map((c) => collectInert(c, [])); // first pass: which children are inert
  if (inert && kids.every(Boolean)) return true;
  o.children.forEach((c, i) => { if (kids[i]) out.push(c); else collectInert(c, out); });
  return false;
}

/** a short version of the page's exercise sweep: turning and firing, so moving parts stay separate. A wave tower
 *  never changes level, so only its own level is exercised (the others' parts stay hidden for good) */
function sweep(t: AnyTower, at: THREE.Vector3, camera: THREE.Camera, level: number) {
  const R = rng(5), aims = [V(1.2, 0.1, 0), V(-0.5, 0.1, 1.4), V(0.3, 0.6, -1.6), V(-1.6, 0.1, -0.4)].map((p) => p.add(at));
  return (check: () => void) => {
    for (let l = level; l <= level; l++) {
      t.setLevel(l); check();
      for (let i = 0; i < 240; i++) {
        const tt = i / 120, aim = aims[(i / 60) | 0];
        if (t instanceof TeslaTower) { if (i % 8 === 0) t.update(tt, R, i % 120 < 60); } // re-strikes are what move: one per check
        else if (t instanceof Flamethrower) t.update(tt, 1 / 120, aim, i % 120 < 70, 1.2);
        else if (t instanceof PrismLens) { if (i === 0) t.fire(() => aim, () => {}); t.update(tt, 1 / 120, camera); }
        else { t.update(tt, 1 / 120, aim); if (i % 120 === 10) t.fire(); }
        if (i % 8 === 0) check();
      }
    }
  };
}
