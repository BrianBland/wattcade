// The game's aliens in 3D: a pool of code-built aliens per species, drawn a chunk of the pool at a
// time (one skinned mesh per material, skin.ts; walkers posed at 30 Hz, eased on the GPU), handed out
// to the sim's live enemies and taken back a while after they die (their corpses lie where they fell meanwhile).
// The sim decides where each one is: an alien walks a Track (its lane or Glider flight, sampled from the level's
// geometry) and the renderer drives its arc position from the enemy's distance along it, so feet plant where the
// sim's body moves.
import { finish, type Work } from '../../kit/sliced';
import * as THREE from 'three';
import { mergeStaticKind } from './merge';
import { isFree, isPosed } from './pool';
import { AlienSkin } from './skin';
import { withDetail } from './three';
import { Warrior } from './warrior';
import { Glider } from './glider';
import { Broodmother } from './brood';
import { makeSpecies } from './species';
import { Insect } from './insect';
import type { Alien, AlienEnv } from './kit';
import { V } from './util';

export { speciesOf, START, Track, type Species } from './track';
import { START, Track, type Species } from './track';
const GROW = 4;

/** room behind an alien's arc position for its body and tail (its rig wraps arc positions before this) */
const PAD = 2;
/** where a pooled alien walks: its track, its offset across the road (world, + = right of travel) and its ground */
class Route {
  track: Track | null = null; off = 0;
  ground: (x: number, z: number, q: number) => number;
  constructor(ground: (x: number, z: number, q: number) => number) { this.ground = ground; }
}
/**
 * How much larger than the test page's models the game draws each species, so they fill their sim size (a Warrior's
 * hit radius is 2.7 game units, its model ~2.5 long). A species lives in its own scaled group: its rig works in that
 * group's units, and the crowd converts its track, ground and hits.
 */
export const SPECIES_SCALE: Partial<Record<Species, number>> = { glider: 1.5, brood: 1.6, tyrant: 1.35, molten: 1.35, storm: 1.35 };
export const WALKER_SCALE = 1.8;
export const scaleOf = (s: Species) => SPECIES_SCALE[s] ?? WALKER_SCALE;
export interface Member {
  readonly a: Alien; readonly species: Species; readonly tops: THREE.Object3D[];
  readonly route: Route;
  /** the enemy it stands for (-1: free), when it died (sim seconds; -1 alive), its last hit seen */
  id: number; diedAt: number; hitT: number;
  /** bumped each time the body is handed to a new enemy (marks left on the last one fall away) */
  gen: number;
  /** just handed out: posed on its first frame whatever its turn, so its last life never shows */
  fresh: boolean;
  /** its own copies of its species' materials, brought up to date from them (see ownLook) */
  readonly look: () => void;
  /** posed every frame (0) or every other (1, 2) */
  half: number;
  /** its group's scale: world = S x the rig's units (its centre, drive and hits convert through it) */
  readonly S: number;
}

export class Crowd {
  readonly members: Member[] = [];
  private skins: AlienSkin[] = [];
  private inert: THREE.Object3D[] = [];
  private lights: THREE.Object3D[] = [];
  private pools: Array<{ light: THREE.PointLight; body: THREE.Object3D; S: number }> = [];
  private poolMesh: THREE.InstancedMesh;
  frame = 0;
  private roots = new Map<number, THREE.Group>();
  private rootFor(S: number) {
    let r = this.roots.get(S);
    if (!r) { r = new THREE.Group(); r.scale.setScalar(S); this.scene.add(r); r.updateMatrixWorld(true); this.roots.set(S, r); }
    return r;
  }
  buildMs = 0;
  constructor(private scene: THREE.Scene, private terrain: (x: number, z: number) => number, private detail = 0.3) {
    const POOL = new THREE.CanvasTexture((() => {
      const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c;
    })());
    this.poolMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: POOL, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 160);
    this.poolMesh.frustumCulled = false; this.poolMesh.castShadow = this.poolMesh.receiveShadow = false; this.poolMesh.renderOrder = 1; this.poolMesh.count = 0; scene.add(this.poolMesh);
    // ~20,000 nodes only feed the skins (their meshes sit on a hidden layer): hide them from three's scene walks
    const S = scene as unknown as { onBeforeRender: (...a: unknown[]) => void; onAfterRender: (...a: unknown[]) => void };
    const before0 = S.onBeforeRender, after0 = S.onAfterRender, was: boolean[] = [];
    S.onBeforeRender = (...a: unknown[]) => { before0.apply(scene, a); const inert = this.inert; for (let i = 0; i < inert.length; i++) { was[i] = inert[i].visible; inert[i].visible = false; } };
    S.onAfterRender = (...a: unknown[]) => { const inert = this.inert; for (let i = 0; i < inert.length; i++) inert[i].visible = was[i]; after0.apply(scene, a); };
  }
  /** add `n` of a species as one chunk (its own skins) */
  grow(species: Species, n: number) { finish(this.growWork(species, n)); }
  /** `grow` in pieces (see kit/sliced): an alien per piece, then their skins */
  *growWork(species: Species, n: number): Work {
    const S = scaleOf(species), root = this.rootFor(S), scene = root as unknown as THREE.Scene, chunk: Member[] = [];
    let built = 0;
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      withDetail(this.detail, () => {
        const route = new Route((x, z) => this.terrain(x, z));
        const env: AlienEnv = {
          scene, length: 1e4, unit: S,
          path: (q: number) => { lastQ = q; const p = route.track ? route.track.at((q - PAD) * S) : { x: 0, z: 0, tx: 1, tz: 0 }; return { x: (p.x - p.tz * route.off) / S, z: (p.z + p.tx * route.off) / S, tx: p.tx, tz: p.tz }; },
          ground: (x: number, z: number) => route.ground(x * S, z * S, (lastQ - PAD) * S) / S,
        };
        let lastQ = 0;
        const pre = new Set(scene.children), s0 = PAD + 1 + i * 0.3;
        const a: Alien = species === 'warrior' ? new Warrior(env, s0) : species === 'glider' ? new Glider(env, s0) : species === 'brood' ? new Broodmother(env, s0) : makeSpecies(species, env, s0);
        a.setVisible(true);
        const k = this.members.length + i;
        if (a instanceof Glider) { a.crowd = true; a.crowdPhase = k & 1; }
        const half = !(a instanceof Glider) ? 1 + (k & 1) : 0;
        const objs = scene.children.filter((o) => !pre.has(o)), body = objs.find((o) => (o as THREE.Mesh).isMesh || (o as THREE.Group).isGroup);
        for (const o of objs) o.traverse((c) => { if ((c as THREE.PointLight).isPointLight && body) this.pools.push({ light: c as THREE.PointLight, body, S }); });
        // bake each part's rigid pieces into one mesh per material; the exercise walks it, jolts it and lets it settle, so
        // anything that moves in any of those stays separate
        // the first of a species exercises; the rest replay it when their trees line up (render3d/merge.ts)
        mergeStaticKind(`alien:${species}`, objs, (check) => {
          const p = V(0, 0, 0);
          for (let j = 0; j < 150; j++) {
            if (j === 40) a.hit(p.copy(a.centre).add(V(0.5, 0.3, 0)), 1, 'lightning');
            if (j === 70) a.hit(p.copy(a.centre).add(V(-0.5, 0.3, 0)), 1, 'fire');
            if (j === 100) a.hit(p.copy(a.centre).add(V(0, 0.3, 0.5)), 1, 'kinetic');
            a.step(1 / 20); a.update(j / 20, 'walk'); if (j % 3 === 0) check();
          }
        });
        a.rebuild();
        chunk.push({ a, species, tops: objs, route, id: -1, diedAt: -1, hitT: 0, gen: 0, fresh: false, look: ownLook(objs), half, S });
      });
      built += performance.now() - t0;
      yield;
    }
    const t0 = performance.now();
    const skin = new AlienSkin(this.scene, chunk.map((m) => m.tops), chunk.map((m) => m.half), true);
    yield* skin.work;
    this.skins.push(skin);
    for (const m of chunk) {
      for (const o of m.tops) o.traverse((c) => { if ((c as THREE.PointLight).isPointLight) { c.visible = false; this.lights.push(c); } c.updateMatrixWorld = skipHidden; });
      for (const o of m.tops) if (collectInert(o, this.inert)) this.inert.push(o);
      m.a.setVisible(false);
      this.members.push(m);
    }
    this.buildMs += built + performance.now() - t0;
  }
  /** a free alien of this species (growing the pool if none is), placed on its track */
  take(species: Species, id: number, track: Track, off: number, ground: (x: number, z: number, q: number) => number): Member {
    let m = this.members.find((x) => x.species === species && isFree(x));
    if (!m) { // a corpse of its kind gives way first, else the pool grows
      const dead = this.members.filter((x) => x.species === species && x.diedAt >= 0).sort((p, q) => p.diedAt - q.diedAt)[0];
      if (dead) { this.release(dead); m = dead; } else { this.grow(species, GROW); m = this.members.find((x) => x.species === species && isFree(x))!; }
    }
    m.id = id; m.diedAt = -1; m.hitT = 0; m.gen++; m.fresh = true; m.route.track = track; m.route.off = off; m.route.ground = ground;
    m.a.rebuild(); m.a.setVisible(true);
    for (const o of m.tops) o.userData.still = false;
    return m;
  }
  release(m: Member) { m.id = -1; m.diedAt = -1; m.a.setVisible(false); m.a.drive = null; }
  /** pose the aliens in use (walkers every other frame, Gliders every frame) */
  update(t: number, dt: number) {
    this.frame++;
    for (const m of this.members) {
      if (!isPosed(m)) continue;
      const still = this.frame > 1 && !m.fresh && !!m.half && ((this.frame + m.half) & 1) === 1;
      for (const o of m.tops) o.userData.still = still;
      if (still) continue;
      m.a.step(m.half ? dt * 2 : dt); m.a.update(t, 'walk'); m.look(); m.fresh = false;
    }
  }
  /** after the scene's world matrices: glow pools under the living, then the skins' bones */
  sync() {
    for (const l of this.lights) l.visible = false;
    const pm = this.poolMesh; let n = 0;
    for (const { light, body, S } of this.pools) {
      if (!body.visible || light.intensity <= 0 || n >= 160) continue;
      light.getWorldPosition(_pp);
      const gy = this.terrain(_pp.x, _pp.z), h = Math.max(0.05, _pp.y - gy), r = Math.min(1.8, ((light.distance || 1.4) * 0.42 + h * 0.3 / S) * S);
      _pm.makeScale(r * 2, 1, r * 2).setPosition(_pp.x, gy + 0.012, _pp.z); pm.setMatrixAt(n, _pm);
      pm.setColorAt(n, _pc.copy(light.color).multiplyScalar(Math.min(1.5, light.intensity * 0.6 / (1 + h * h * 4)))); n++;
    }
    pm.count = n; pm.instanceMatrix.needsUpdate = true; if (pm.instanceColor) pm.instanceColor.needsUpdate = true;
    for (const sk of this.skins) sk.sync(this.frame);
  }
  get size() { return this.members.length; }
}
/** An alien animates its heat, shock and char by writing its species' shared materials as it is posed, so the last one
 *  posed would colour them all (one burnt corpse, a flickering swarm). Dress it in copies of its own; the returned
 *  function copies the colours over, to be called right after it is posed. Patched materials (torn wings) are its own */
function ownLook(tops: THREE.Object3D[]): () => void {
  const own = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  for (const o of tops) o.traverse((c) => {
    const m = c as THREE.Mesh, s = m.material as THREE.MeshStandardMaterial | undefined;
    if (!s?.color || m.userData.merged || s.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return;
    let k = own.get(s); if (!k) own.set(s, (k = s.clone()));
    m.material = k;
  });
  return () => { for (const [s, k] of own) { k.color.copy(s.color); if (s.emissive) { k.emissive.copy(s.emissive); k.emissiveIntensity = s.emissiveIntensity; } } };
}
const base = THREE.Object3D.prototype.updateMatrixWorld;
/** world matrices, skipping what can't have changed: hidden parts, an alien between its half-rate poses, and a tower's
 *  still subtrees (merge.ts freezeStill) unless an ancestor moved this frame, and still alien parts baked into
 *  the skin bone of the part they ride on (skin.ts) */
function skipHidden(this: THREE.Object3D, force?: boolean) {
  if (!this.visible || this.userData.still || this.userData.baked) return;
  if (this.userData.frozen && !force && !this.matrixWorldNeedsUpdate) return;
  base.call(this, force);
}

/** the largest subtrees under `o` that three would draw nothing from: meshes, sprites and lines only on the hidden
 *  layer (taken over by the skins), lights switched off. Returns whether `o` itself is such a subtree */
function collectInert(o: THREE.Object3D, out: THREE.Object3D[]): boolean {
  const r = o as THREE.Mesh & THREE.Light & THREE.Sprite;
  let inert = !(r.isLight && o.visible) && !((r.isMesh || r.isSprite || (o as THREE.Line).isLine || (o as THREE.Points).isPoints) && (o.layers.mask & 1));
  if ((o as THREE.Camera).isCamera) inert = false;
  const kids = o.children.map((c) => collectInert(c, [])); // first pass: which children are inert
  if (inert && kids.every(Boolean)) return true;
  o.children.forEach((c, i) => { if (kids[i]) out.push(c); else collectInert(c, out); });
  return false;
}
const _pp = new THREE.Vector3(), _pm = new THREE.Matrix4(), _pc = new THREE.Color();
export { Insect };
