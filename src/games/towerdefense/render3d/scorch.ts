// Railgun scorch marks on bosses. The test page's see-through holes (rail.ts RailHoles) patch each struck mesh's own
// material, which the crowd's skinned draws can't carry, and a walker's hole is a few pixels at the game's zoom. A
// boss is big enough to wear the hit: where the slug enters and leaves, a painted mark is stuck to the part it struck
// and rides it as the boss walks, twitches and dies. Each mark is a seared, cracked char patch with a violet lip and
// bore glow that cools like the holes (white-hot violet, deep purple by ~3 s, by ~6 s a dark wound with a faint ember
// in it, so it still reads on a dark shell); the char stays until the boss's body goes back to the pool. All marks are two instanced draws: char, then glow.
import * as THREE from 'three';
import { scorchHeat } from './scorchMath';
import { paintClock, queuePaint } from './util';

export { scorchHeat };
const MAX = 64;
/** how bright a cooled scorch still glows (of its fresh glow) */
const EMBER = 0.14;
const _M = new THREE.Matrix4(), _c = new THREE.Color();
const PER_BOSS = 14;

interface Mark { owner: object; gen: number; obj: THREE.Object3D; local: THREE.Matrix4; t0: number; seed: number }

/** what a mark sticks to: a pool member and the generation it was struck in (a reused body sheds its marks) */
export interface ScorchOwner { gen: number }

function noise2(seed: number) {
  const h = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const sm = (t: number) => t * t * (3 - 2 * t);
  const v = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
  return (x: number, y: number) => v(x, y) * 0.55 + v(x * 2.1, y * 2.1) * 0.3 + v(x * 4.3, y * 4.3) * 0.15;
}

/** paint the char (rgb + alpha) and glow (rgb, additive) sheets: four variants side by side so marks differ */
function sheets(): { char: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
  const S = 128, N = 4, W = S * N;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = S; return c; };
  const cc = mk(), gc = mk(), cg = cc.getContext('2d')!, gg = gc.getContext('2d')!;
  const ci = cg.createImageData(W, S), gi = gg.createImageData(W, S);
  const noises = Array.from({ length: N }, (_, v) => [noise2(11 + v * 7), noise2(97 + v * 13)] as const);
  const tex = (c: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const char = tex(cc, true), glow = tex(gc, false);
  // a row of all four variants per step, between frames while the game loads (see util queuePaint)
  let y = 0;
  queuePaint(char, (until) => {
    for (; y < S; y++) {
      if (y > 0 && paintClock() >= until) return false;
      for (let v = 0; v < N; v++) row(v, y);
    }
    cg.putImageData(ci, 0, 0); gg.putImageData(gi, 0, 0);
    char.needsUpdate = true; glow.needsUpdate = true;
    return true;
  });
  return { char, glow };
  function row(v: number, y: number) {
    const [n, crack] = noises[v]!;
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * 2 - 1, w = (y + 0.5) / S * 2 - 1, a = Math.atan2(w, u);
      // a ragged rim: the radius wanders with angle, the edge frays with fine noise
      const rim = 0.62 + 0.16 * (n(Math.cos(a) * 1.6 + 3, Math.sin(a) * 1.6 + 3) - 0.5) * 2;
      const d = Math.hypot(u, w) / rim, fray = (n(u * 6 + 9, w * 6 + 9) - 0.5) * 0.22;
      const k = Math.max(0, Math.min(1, (1.0 - d + fray) / 0.28));
      // char: the bore near-black, seared carapace around it with crazed cracks, soot fading outward
      const cr = Math.abs(crack(u * 5 + 1, w * 5 + 1) - 0.5) < 0.035 ? 1 : 0, grain = n(u * 14, w * 14);
      const bore = Math.max(0, 1 - d / 0.42), lip = Math.exp(-(((d - 0.5) / 0.12) ** 2));
      const ash = Math.exp(-(((d - 0.72) / 0.16) ** 2)), shade = 0.04 + (0.16 + 0.34 * ash) * grain * (1 - bore) + 0.1 * lip;
      const i = (y * W + v * S + x) * 4;
      ci.data[i] = 255 * Math.min(1, shade * 1.0); ci.data[i + 1] = 255 * Math.min(1, shade * 0.9); ci.data[i + 2] = 255 * Math.min(1, shade * 0.95);
      ci.data[i + 3] = 255 * Math.min(1, k * (0.75 + 0.25 * grain) + bore * 0.4);
      // glow: the lip hottest, the bore a deep ember, cracks catching light; white-hot in the core of the lip
      const halo = Math.exp(-(((d - 0.5) / 0.3) ** 2)), g = Math.min(1, (lip * 1.1 + halo * 0.45 + bore * 0.7 + cr * k * 0.7) * (0.7 + 0.5 * grain)) * k;
      gi.data[i] = 255 * g; gi.data[i + 1] = 255 * g; gi.data[i + 2] = 255 * g; gi.data[i + 3] = 255;
    }
  }
}

const VARIANT = `
attribute float aVariant;
varying float vVariant;
`;
/** each instance picks its quarter of the sheet */
function variantPatch(m: THREE.Material) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = VARIANT + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv.x = (vMapUv.x + aVariant) * 0.25;\n#endif');
  };
  m.customProgramCacheKey = () => 'scorch-variant';
}

/** drawn (the raycaster ignores visibility: merged-away originals and other hidden parts must not take a mark) */
function shown(o: THREE.Object3D | null): boolean { for (; o; o = o.parent) if (!o.visible) return false; return true; }

export class Scorches {
  private marks: Mark[] = [];
  private char: THREE.InstancedMesh; private glow: THREE.InstancedMesh;
  private variant: THREE.InstancedBufferAttribute;
  private ray = new THREE.Raycaster();
  /** world size of a mark (its quad's side) */
  size = 0.5;
  constructor(scene: THREE.Scene) {
    const { char, glow } = sheets();
    const geo = new THREE.PlaneGeometry(1, 1);
    this.variant = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    geo.setAttribute('aVariant', this.variant);
    const cm = new THREE.MeshBasicMaterial({ map: char, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: true });
    const gm = new THREE.MeshBasicMaterial({ map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5, toneMapped: false });
    variantPatch(cm); variantPatch(gm);
    this.char = new THREE.InstancedMesh(geo, cm, MAX); this.glow = new THREE.InstancedMesh(geo, gm, MAX);
    for (const m of [this.char, this.glow]) { m.frustumCulled = false; m.castShadow = m.receiveShadow = false; m.count = 0; m.renderOrder = 2; scene.add(m); }
    this.glow.setColorAt(0, new THREE.Color(0, 0, 0)); // allocate instance colours
    this.ray.layers.enableAll();
  }
  /** a slug from `from` toward `to` struck `owner`'s body (its top objects `roots`): mark where it went in and came out.
   *  Returns how many marks it left */
  strike(owner: ScorchOwner, roots: THREE.Object3D[], from: THREE.Vector3, to: THREE.Vector3, t: number): number {
    const dir = to.clone().sub(from); const len = dir.length(); if (len < 1e-4) return 0; dir.divideScalar(len);
    // the crowd stops updating parts that never move on the part they ride ("baked" into its skin bone): bring the
    // whole body's matrices up to date for the ray, and pin each mark to the moving part (the bone) it rides on
    for (const r of roots) r.updateWorldMatrix(true, true);
    this.ray.set(from, dir); this.ray.far = len + 4;
    const hits = this.ray.intersectObjects(roots, true).filter((h) => (h.object as THREE.Mesh).isMesh && h.face && !(h.object as THREE.InstancedMesh).isInstancedMesh && !(h.object as THREE.Mesh).userData.noScorch && shown(h.object));
    if (!hits.length) return 0;
    // entry: the first surface; exit: the last one along the same line (the far side, seen when the boss turns)
    const picks = hits.length > 1 && hits[hits.length - 1].distance - hits[0].distance > this.size * 0.6 ? [hits[0], hits[hits.length - 1]] : [hits[0]];
    let n = 0;
    for (const h of picks) {
      let o = h.object;
      while (!o.userData.moves && !roots.includes(o) && o.parent) o = o.parent;
      const nrm = h.face!.normal.clone().transformDirection(h.object.matrixWorld);
      if (nrm.dot(dir) > 0 === (h === picks[0])) nrm.negate(); // face out of the body: toward the shot at the entry, away at the exit
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), nrm);
      const spin = new THREE.Quaternion().setFromAxisAngle(nrm, (t * 7.3 + n * 2.1) % (Math.PI * 2));
      const world = new THREE.Matrix4().compose(h.point.clone().addScaledVector(nrm, 0.004), spin.multiply(q), new THREE.Vector3(this.size, this.size, this.size));
      const local = new THREE.Matrix4().copy(o.matrixWorld).invert().multiply(world);
      // a boss wears at most PER_BOSS: the oldest (coolest) go first
      const mine = this.marks.filter((m) => m.owner === owner);
      if (mine.length >= PER_BOSS) this.marks.splice(this.marks.indexOf(mine[0]), 1);
      if (this.marks.length >= MAX) this.marks.shift();
      this.marks.push({ owner, gen: owner.gen, obj: o, local, t0: t, seed: (this.marks.length * 7 + n * 3 + Math.floor(t * 13)) & 3 });
      n++;
    }
    return n;
  }
  /** place the marks on their parts and cool them; `alive(owner)`: its body is still out (walking or a corpse) */
  update(t: number, alive: (owner: ScorchOwner) => boolean) {
    this.marks = this.marks.filter((m) => (m.owner as ScorchOwner).gen === m.gen && alive(m.owner as ScorchOwner));
    const M = _M, c = _c;
    let i = 0;
    for (const m of this.marks) {
      M.multiplyMatrices(m.obj.matrixWorld, m.local);
      this.char.setMatrixAt(i, M); this.glow.setMatrixAt(i, M);
      const h = scorchHeat(t - m.t0);
      // violet like the slug: white-hot violet while fresh, deep purple as it cools, then a faint ember that stays so
      // the wound still reads on a dark shell
      c.setRGB(0.4 + 0.9 * h * h, 0.05 + 0.5 * h * h * h, 0.95 + 1.65 * h * h).multiplyScalar(2.4 * Math.max(EMBER, Math.min(1, h * 2.2)));
      this.glow.setColorAt(i, c);
      this.variant.setX(i, m.seed);
      i++;
    }
    this.char.count = this.glow.count = i;
    this.char.instanceMatrix.needsUpdate = this.glow.instanceMatrix.needsUpdate = true;
    if (this.glow.instanceColor) this.glow.instanceColor.needsUpdate = true;
    this.variant.needsUpdate = true;
  }
  get count() { return this.marks.length; }
  /** where each mark sits now (world), its heat and its world normal: for the dev page's captures */
  points(t: number): Array<{ p: THREE.Vector3; heat: number }> {
    return this.marks.map((m) => { _M.multiplyMatrices(m.obj.matrixWorld, m.local); return { p: new THREE.Vector3().setFromMatrixPosition(_M), heat: scorchHeat(t - m.t0) }; });
  }
  clear() { this.marks.length = 0; this.char.count = this.glow.count = 0; }
  dispose() {
    for (const m of [this.char, this.glow]) { m.removeFromParent(); (m.material as THREE.MeshBasicMaterial).map?.dispose(); (m.material as THREE.Material).dispose(); }
    this.char.geometry.dispose();
  }
}
