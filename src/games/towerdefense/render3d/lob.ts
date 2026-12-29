// Lobbed munitions: the turret's Fireball and the Mortar shell.
// Both fly a ballistic arc to a lead point. A shared soft-particle system (one additive and one smoke layer, drawn as
// point sprites) carries flame, smoke, dust, sparks and embers, so a dozen effects cost two draw calls.
//   Mortar: a finned shell with a hazard band and a smoke trail; impact flash, light pulse, shock ring, a dust column,
//           sparks, tumbling rock debris and a scorched crater.
//   Fireball: a volcanic bomb: a tumbling lump of black basalt crust split by glowing orange lava cracks, trailing
//           orange fire, thick dark smoke and dripping lava; on impact it bursts into a splash of molten blobs and
//           glowing rock chunks that cool to black, with burning patches on the ground and flames that cling to anything
//           it set alight. All orange to deep red: no white-hot yellow.
import * as THREE from 'three';
import { V, fbm, paint, rng, smooth, worley } from './util';

// ---------- soft particles ----------
const BLOB = paint(128, 128, (x, y) => {
  const dx = x - 63.5, dy = y - 63.5, d = Math.hypot(dx, dy) / 64, n = fbm(x / 14, y / 14, 501) * 0.55 + fbm(x / 6, y / 6, 502) * 0.25;
  const a = Math.max(0, smooth(1, 0.25, d + (n - 0.4) * 0.5)) * smooth(1, 0.7, d) * 255; return [a, a, a];
}, false);
/** a ragged tongue of flame: a hot middle broken up at the edges into wisps and holes */
const FLAME = paint(128, 128, (x, y) => {
  const dx = (x - 63.5) / 64, dy = (y - 63.5) / 64, d = Math.hypot(dx * 1.15, dy * 0.85), n = fbm(x / 9, y / 9, 521) * 0.6 + fbm(x / 4, y / 4, 522) * 0.4;
  const a = Math.max(0, smooth(0.95, 0.15, d + (n - 0.5) * 1.1)) ** 1.6 * smooth(1, 0.75, d) * 255; return [a, a, a];
}, false);
const VERT = /* glsl */`
  attribute float size; attribute float alpha; attribute vec3 tint; attribute float spin;
  varying float vA; varying vec3 vC; varying float vS;
  uniform float uScale; uniform float uPersp;
  void main() { vA = alpha; vC = tint; vS = spin; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size * uScale / mix(1.0, max(0.05, -mv.z), uPersp); }`;
const FRAG = /* glsl */`
  uniform sampler2D uTex; varying float vA; varying vec3 vC; varying float vS;
  void main() {
    vec2 p = gl_PointCoord - 0.5; float c = cos(vS), s = sin(vS); p = mat2(c, -s, s, c) * p;
    float a = texture2D(uTex, p + 0.5).r * vA; if (a < 0.004) discard;
    gl_FragColor = vec4(vC * a, a);
  }`;
interface P { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; s0: number; s1: number; spin: number; spinV: number; drag: number; grav: number; kind: number }
// kinds: 0 flame, 1 smoke, 2 dust, 3 spark, 4 ember, 5 flash, 6 lava flame, 7 lava flash, 8 lava drop, 9 volcanic smoke
class Layer {
  readonly pts: THREE.Points; private list: P[] = []; private geo = new THREE.BufferGeometry();
  readonly mat: THREE.ShaderMaterial;
  constructor(scene: THREE.Scene, additive: boolean, private max: number, tex: THREE.Texture = BLOB) {
    for (const [n, k] of [['position', 3], ['size', 1], ['alpha', 1], ['tint', 3], ['spin', 1]] as const) this.geo.setAttribute(n, new THREE.BufferAttribute(new Float32Array(max * k), k));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTex: { value: tex }, uScale: { value: 100 }, uPersp: { value: 0 } }, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.pts = new THREE.Points(this.geo, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = additive ? 6 : 5; scene.add(this.pts);
  }
  add(p: P) { if (this.list.length < this.max) this.list.push(p); }
  step(dt: number, ground: (x: number, z: number) => number) {
    for (const q of this.list) {
      q.age += dt; q.v.y += q.grav * dt; q.v.multiplyScalar(Math.exp(-q.drag * dt)); q.p.addScaledVector(q.v, dt); q.spin += q.spinV * dt;
      if (q.kind === 3 || q.kind === 4 || q.kind === 8) { const g = ground(q.p.x, q.p.z); if (q.p.y < g) { q.p.y = g; q.v.y *= -0.3; q.v.x *= 0.5; q.v.z *= 0.5; } }
    }
    this.list = this.list.filter((q) => q.age < q.life);
  }
  draw() {
    const a = this.geo.attributes, pos = a.position.array as Float32Array, sz = a.size.array as Float32Array, al = a.alpha.array as Float32Array, ti = a.tint.array as Float32Array, sp = a.spin.array as Float32Array;
    this.list.forEach((q, i) => {
      const t = q.age / q.life; pos[i * 3] = q.p.x; pos[i * 3 + 1] = q.p.y; pos[i * 3 + 2] = q.p.z;
      sz[i] = q.s0 + (q.s1 - q.s0) * Math.sqrt(t); sp[i] = q.spin;
      const [r, g, b, al0] = colour(q.kind, t, q.age); ti[i * 3] = r; ti[i * 3 + 1] = g; ti[i * 3 + 2] = b; al[i] = al0;
    });
    this.geo.setDrawRange(0, this.list.length);
    for (const k of ['position', 'size', 'alpha', 'tint', 'spin']) a[k].needsUpdate = true;
  }
  clear() { this.list.length = 0; }
}
/** colour and opacity over life (0..1) for each particle kind; HDR values feed the bloom */
function colour(kind: number, t: number, age: number): [number, number, number, number] {
  switch (kind) {
    case 0: { // flame: white-yellow → orange → deep red, fading
      const k = smooth(0, 0.35, t), j = smooth(0.35, 1, t);
      return [3.2 - k * 1.2 - j * 1.4, 2.2 - k * 1.3 - j * 0.75, 0.9 - k * 0.7 - j * 0.15, (1 - smooth(0.55, 1, t)) * 0.85];
    }
    case 1: return [0.16, 0.15, 0.14, smooth(0, 0.15, t) * (1 - smooth(0.4, 1, t)) * 0.55]; // smoke
    case 2: return [0.34, 0.27, 0.2, smooth(0, 0.1, t) * (1 - smooth(0.3, 1, t)) * 0.5]; // dust
    case 3: return [3.5, 2.2, 0.9, 1 - t]; // spark
    case 4: { const f = 0.6 + 0.4 * Math.sin(age * 40); return [2.6 * f, 1.0 * f, 0.25 * f, 1 - smooth(0.6, 1, t)]; } // ember
    case 6: { // lava flame: deep orange → red → smouldering, never white
      const k = smooth(0, 0.4, t), j = smooth(0.4, 1, t);
      return [1.5 - k * 0.7 - j * 0.6, 0.42 - k * 0.24 - j * 0.12, 0.05 - k * 0.03, (1 - smooth(0.5, 1, t)) * 0.7];
    }
    case 7: return [1.7, 0.5, 0.07, 1 - t]; // lava flash
    case 10: { // flamethrower jet: a yellow-orange throat cooling to orange and red tongues
      const k = smooth(0, 0.3, t), j = smooth(0.3, 1, t);
      return [2.3 - k * 0.7 - j * 1.1, 1.0 - k * 0.62 - j * 0.32, 0.25 - k * 0.2 - j * 0.04, smooth(0, 0.04, t) * (1 - smooth(0.45, 1, t)) * 0.55];
    }
    case 9: return [0.05, 0.04, 0.035, smooth(0, 0.12, t) * (1 - smooth(0.35, 1, t)) * 0.75]; // volcanic smoke
    case 8: { const f = 1 - smooth(0.3, 1, t); return [2.4 * f + 0.25, 0.75 * f + 0.05, 0.1 * f, 1 - smooth(0.85, 1, t)]; } // lava drop, cooling
    default: return [4, 3, 2, 1 - t]; // flash
  }
}

// ---------- debris, decals ----------
const ROCK = new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.95 });
const RING = paint(128, 128, (x, y) => { const r = Math.hypot(x - 64, y - 64) / 64; const a = Math.exp(-(((r - 0.82) / 0.09) ** 2)) * (0.7 + 0.3 * fbm(x / 8, y / 8, 512)) * 255; return [a, a, a]; }, false);
const SCORCH = paint(128, 128, (x, y) => { const r = Math.hypot(x - 64, y - 64) / 64 + (fbm(x / 10, y / 10, 511) - 0.5) * 0.45; const a = smooth(0.95, 0.35, r) * 235; return [a, a, a]; }, false);

// ---------- lava bomb ----------
/** basalt crust broken into plates by cracks of molten lava: colour, and the glow of the cracks */
const LAVA_CRACK = (x: number, y: number) => { const w = worley(x / 18, y / 18, 77), w2 = worley(x / 7, y / 7, 78); return Math.max(smooth(0.11, 0.0, w.f2 - w.f1), 0.5 * smooth(0.06, 0.0, w2.f2 - w2.f1)); };
const LAVA_COL = paint(256, 128, (x, y) => {
  const c = LAVA_CRACK(x, y), n = fbm(x / 9, y / 9, 79), b = 26 + n * 34;
  return [b + c * 200, b * 0.85 + c * 70, b * 0.8 + c * 10];
});
const LAVA_EMI = paint(256, 128, (x, y) => {
  const c = LAVA_CRACK(x, y), glow = c ** 1.3, hot = smooth(0.7, 1, c), pores = smooth(0.62, 0.8, fbm(x / 5, y / 5, 80)) * 0.25;
  return [255 * Math.min(1, glow + pores), 95 * glow + 70 * hot + 20 * pores, 12 * glow + 20 * hot];
});
function lavaGeo(r: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 4), pos = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), uv: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const u = Math.atan2(v.z, v.x) / (Math.PI * 2) + 0.5, w = Math.acos(v.y) / Math.PI;
    const k = 0.78 + 0.32 * fbm(u * 6, w * 4, seed) + 0.1 * fbm(u * 18, w * 10, seed + 3); // lumpy, pitted
    pos.setXYZ(i, v.x * r * k, v.y * r * k * 0.9, v.z * r * k); uv.push(u * 2, w);
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
}
const lavaMat = (glow: number) => new THREE.MeshStandardMaterial({ map: LAVA_COL, emissiveMap: LAVA_EMI, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.92, metalness: 0.05 });

export type Munition = 'fire' | 'mortar';
const MAX_DECALS = 48, MAX_ROCKS = 160, ROCK_LIFE = 8;
interface Shot { kind: Munition; a: THREE.Vector3; b: THREE.Vector3; T: number; t: number; apex: number; mesh: THREE.Object3D; onHit: (p: THREE.Vector3) => void; trailT: number; spin: THREE.Vector3 }
/** a chunk of debris; `lift`: how far its middle rests above the ground. A mortar's chips are drawn together, a
 *  fireball's glowing chunks (`cool`) are meshes of their own */
interface Rock { m: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; age: number; lift: number; cool?: THREE.MeshStandardMaterial }
interface Burn { at: () => THREE.Vector3 | null; r: number; t: number; T: number; spawn: number; flame: number }

/** a lobbed shot's arc height over flat ground for a throw of `dist`: Lobber flies a + (b - a) k + sin(pi k) apex */
const lobApex = (dist: number) => 0.35 + dist * 0.28;
/** the arc's launch elevation (radians) from a to b, so a launcher can point along it */
export function lobPitch(a: THREE.Vector3, b: THREE.Vector3) { const dist = Math.hypot(b.x - a.x, b.z - a.z); return Math.atan2(b.y - a.y + Math.PI * lobApex(dist), Math.max(1e-3, dist)); }
export class Lobber {
  private add: Layer; private smoke: Layer; private fire: Layer;
  private shots: Shot[] = []; private burns: Burn[] = []; private rocks: Rock[] = [];
  private decals: THREE.Mesh[] = []; private rings: Array<{ m: THREE.Mesh; age: number }> = [];
  private flash = new THREE.PointLight(0xffb060, 0, 4, 1.6); private fireLight = new THREE.PointLight(0xff7a2a, 0, 2.6, 1.6);
  readonly lights = [this.flash, this.fireLight];
  private flashT = 0; private R = rng(909); private now = 0;
  /** how big the shells and lava bombs (and their trails) are drawn: the game's far camera wants them larger than the close-up test page */
  munitionScale = 1;
  private shellGeo: THREE.BufferGeometry; private shellMats: THREE.Material[];
  // shapes every shot shares: a shot builds none of its own, so none are left behind
  private bandGeo = new THREE.CylinderGeometry(0.0262, 0.0262, 0.014, 18); private finGeo = new THREE.BoxGeometry(0.003, 0.03, 0.022); private ringGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  private chunkGeos = Array.from({ length: 10 }, (_, i) => lavaGeo(0.016, i * 13));
  private chips = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), ROCK, MAX_ROCKS);
  constructor(private scene: THREE.Scene, private ground: (x: number, z: number) => number) {
    this.add = new Layer(scene, true, 1400); this.smoke = new Layer(scene, false, 900); this.fire = new Layer(scene, true, 1600, FLAME);
    scene.add(this.flash, this.fireLight);
    this.chips.castShadow = true; this.chips.frustumCulled = false; this.chips.count = 0; this.chips.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(this.chips);
    // mortar shell: ogive nose, body, hazard band, boat tail; fins added per shot
    this.shellGeo = new THREE.LatheGeometry([[0, -0.07], [0.018, -0.065], [0.024, -0.04], [0.026, 0.0], [0.024, 0.03], [0.016, 0.055], [0.006, 0.07], [0, 0.072]].map(([r, y]) => new THREE.Vector2(r, y)), 18);
    this.shellMats = [new THREE.MeshStandardMaterial({ color: 0x3b3f33, roughness: 0.5, metalness: 0.6 }), new THREE.MeshStandardMaterial({ color: 0xe8c22a, roughness: 0.45, metalness: 0.3 })];
  }
  /** launch a munition from a to b, landing after T seconds; onHit fires at the impact point */
  launch(kind: Munition, a: THREE.Vector3, b: THREE.Vector3, T: number, onHit: (p: THREE.Vector3) => void) {
    let mesh: THREE.Object3D;
    if (kind === 'mortar') {
      const g = new THREE.Group(), body = new THREE.Mesh(this.shellGeo, this.shellMats[0]); body.castShadow = true; g.add(body);
      const band = new THREE.Mesh(this.bandGeo, this.shellMats[1]); band.position.y = 0.012; g.add(band);
      for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(this.finGeo, this.shellMats[0]); const an = (i / 4) * Math.PI * 2; f.position.set(Math.cos(an) * 0.022, -0.065, Math.sin(an) * 0.022); f.rotation.y = -an; g.add(f); }
      mesh = g;
      for (let i = 0; i < 8; i++) this.puff(1, a, V((this.R() - 0.5) * 0.4, 0.3 + this.R() * 0.4, (this.R() - 0.5) * 0.4), 0.06, 0.25, 1.2); // launch smoke
      for (let i = 0; i < 3; i++) this.puff(5, a, V(0, 0.5, 0), 0.12, 0.2, 0.08);
    } else {
      mesh = new THREE.Mesh(lavaGeo(0.06, Math.floor(this.R() * 1000)), lavaMat(3)); mesh.castShadow = true;
    }
    mesh.scale.setScalar(this.munitionScale);
    this.scene.add(mesh);
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    this.shots.push({ kind, a: a.clone(), b: b.clone(), T, t: 0, apex: lobApex(dist), mesh, onHit, trailT: 0, spin: V(this.R() * 9 - 4.5, this.R() * 9 - 4.5, this.R() * 9 - 4.5) });
  }
  /** flames clinging to something for T seconds (target returns null once it's gone) */
  ignite(at: () => THREE.Vector3 | null, radius: number, T: number, lava = false) { this.burns.push({ at, r: radius, t: 0, T, spawn: 0, flame: lava ? 6 : 0 }); }

  /** one step of a flamethrower jet from `from` along `dir`: a fan of fire that
   *  spreads sideways to `cone` radians each way as it slows, swells and rolls upward, shedding embers, with dark smoke
   *  rolling off its far edge */
  jet(from: THREE.Vector3, dir: THREE.Vector3, reach: number, cone = 0.5) {
    const R = this.R, d = dir.clone().normalize(), side = V(-d.z, 0, d.x).normalize();
    for (let i = 0; i < 2; i++) {
      const a = (R() * 2 - 1) * cone * (0.3 + 0.7 * R()), dd = d.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a));
      const v = dd.multiplyScalar(reach * 2.3 * (0.75 + R() * 0.4)).add(V(0, (R() - 0.3) * 0.25, 0));
      this.puff(10, from.clone().addScaledVector(d, R() * 0.03).addScaledVector(side, (R() - 0.5) * 0.06), v, 0.03 + R() * 0.02, 0.24 + R() * 0.2, 0.55 + R() * 0.25, 2, 1.1);
    }
    if (R() < 0.35) { const a = (R() * 2 - 1) * cone; this.puff(4, from.clone(), d.clone().multiplyScalar(Math.cos(a) * reach * 2).addScaledVector(side, Math.sin(a) * reach * 2).add(V(0, 0.4, 0)), 0.012, 0.006, 0.9, 1.2, -2); }
    if (R() < 0.2) { const a = (R() * 2 - 1) * cone; this.puff(9, from.clone().addScaledVector(d, reach * 0.85 * Math.cos(a)).addScaledVector(side, reach * 0.85 * Math.sin(a)).add(V(0, 0.12, 0)), d.clone().multiplyScalar(0.25).add(V(0, 0.4, 0)), 0.14, 0.5, 1.6, 1.5, 0.05); }
  }
  private puff(kind: number, at: THREE.Vector3, v: THREE.Vector3, s0: number, s1: number, life: number, drag = 1.2, grav = 0) {
    const layer = kind === 1 || kind === 2 || kind === 9 ? this.smoke : kind === 10 ? this.fire : this.add;
    layer.add({ p: at.clone(), v, age: 0, life, s0, s1, spin: this.R() * 6.3, spinV: (this.R() - 0.5) * 2, drag, grav, kind });
  }
  private posAt(s: Shot, t: number) {
    const k = t / s.T, out = s.a.clone().lerp(s.b, k); out.y += Math.sin(Math.PI * k) * s.apex; return out;
  }

  step(dt: number) {
    this.now += dt; const R = this.R;
    for (const s of this.shots) {
      s.t = Math.min(s.T, s.t + dt);
      const p = this.posAt(s, s.t), ahead = this.posAt(s, Math.min(s.T, s.t + 0.01)).sub(p);
      s.mesh.position.copy(p);
      if (s.kind === 'fire') s.mesh.rotation.set(s.spin.x * s.t, s.spin.y * s.t, s.spin.z * s.t); // the bomb tumbles
      else if (ahead.lengthSq() > 1e-10) s.mesh.quaternion.setFromUnitVectors(V(0, 1, 0), ahead.normalize());
      s.trailT -= dt;
      if (s.trailT <= 0) {
        s.trailT = 1 / 160;
        const S = this.munitionScale;
        if (s.kind === 'mortar') this.puff(1, p, V((R() - 0.5) * 0.05, 0.05, (R() - 0.5) * 0.05), 0.03 * S, 0.12 * S, 0.9, 2);
        else {
          // orange fire licking off the rock, a thick plume of dark volcanic smoke, and drips of lava falling away
          const o = () => p.clone().add(V((R() - 0.5) * 0.07 * S, (R() - 0.5) * 0.07 * S, (R() - 0.5) * 0.07 * S));
          if (R() < 0.7) this.puff(6, o(), V((R() - 0.5) * 0.2, 0.15 + R() * 0.2, (R() - 0.5) * 0.2), (0.1 + R() * 0.06) * S, 0.03 * S, 0.18 + R() * 0.14, 3);
          if (R() < 0.7) this.puff(9, o(), V((R() - 0.5) * 0.12, 0.18, (R() - 0.5) * 0.12), 0.08 * S, 0.34 * S, 1.6, 1.6, 0.04);
          if (R() < 0.12) this.puff(8, o(), V((R() - 0.5) * 0.3, 0.1, (R() - 0.5) * 0.3), 0.016 * S, 0.01 * S, 0.9, 0.5, -6);
        }
      }
      if (s.kind === 'fire') { this.fireLight.position.copy(p); this.fireLight.intensity = 1.8 * (0.8 + 0.2 * R()); }
      if (s.t >= s.T) this.impact(s);
    }
    this.shots = this.shots.filter((s) => s.t < s.T);
    // things on fire
    for (const b of this.burns) {
      b.t += dt; b.spawn -= dt; const at = b.at();
      if (!at) { b.t = b.T; continue; }
      const k = 1 - smooth(0.7, 1, b.t / b.T);
      if (b.spawn <= 0 && k > 0) {
        b.spawn = 1 / 70;
        const o = V((R() - 0.5) * 2 * b.r, (R() - 0.2) * b.r, (R() - 0.5) * 2 * b.r);
        this.puff(b.flame, at.clone().add(o), V((R() - 0.5) * 0.08, 0.35 + R() * 0.3, (R() - 0.5) * 0.08), b.r * (0.7 + R() * 0.5) * k, b.r * 0.2, 0.35 + R() * 0.25, 2);
        if (R() < 0.25) this.puff(1, at.clone().add(o).add(V(0, b.r, 0)), V(0, 0.25, 0), b.r * 0.6, b.r * 2.2, 1.4, 1.5, 0.05);
        if (R() < 0.08) this.puff(4, at.clone().add(o), V((R() - 0.5) * 0.4, 0.5 + R() * 0.5, (R() - 0.5) * 0.4), 0.012, 0.006, 1.2, 0.8, -2);
      }
    }
    this.burns = this.burns.filter((b) => b.t < b.T);
    const fire = this.burns.length ? this.burns.map((b) => b.at()).find((p) => p) : null;
    if (!this.shots.some((s) => s.kind === 'fire')) {
      if (fire) { this.fireLight.position.copy(fire).add(V(0, 0.15, 0)); this.fireLight.intensity = 1.6 * (0.75 + 0.25 * Math.sin(this.now * 23) * Math.sin(this.now * 9)); } else this.fireLight.intensity = 0;
    }
    this.flashT = Math.max(0, this.flashT - dt); this.flash.intensity = 9 * this.flashT / 0.18 * (this.flashT > 0 ? 1 : 0);
    for (const r of this.rocks) {
      r.age += dt; r.v.y -= 6.5 * dt; r.m.position.addScaledVector(r.v, dt);
      r.m.rotation.x += r.w.x * dt; r.m.rotation.y += r.w.y * dt; r.m.rotation.z += r.w.z * dt;
      const g = this.ground(r.m.position.x, r.m.position.z) + r.lift;
      if (r.cool) r.cool.emissiveIntensity = 2.6 * (1 - smooth(0, 5, r.age)) + 0.05;
      if (r.m.position.y < g) { r.m.position.y = g; r.v.y = Math.abs(r.v.y) * 0.25; r.v.x *= 0.5; r.v.z *= 0.5; r.w.multiplyScalar(0.5); }
    }
    for (const r of this.rings) { r.age += dt; r.m.scale.setScalar(0.05 + smooth(0, 0.35, r.age) * 0.9); (r.m.material as THREE.MeshBasicMaterial).opacity = 0.35 * (1 - smooth(0.05, 0.4, r.age)); }
    this.rings = this.rings.filter((r) => { if (r.age > 0.45) { this.dropRing(r.m); return false; } return true; });
    // a long fight leaves a capped number of scorch marks and settled chunks: the oldest go first
    while (this.decals.length > MAX_DECALS) this.dropDecal(this.decals.shift()!);
    while (this.rocks.length > MAX_ROCKS || (this.rocks.length && this.rocks[0].age > ROCK_LIFE)) { const r = this.rocks.shift()!; this.scene.remove(r.m); if (r.cool && r.cool !== this.rocks[0]?.cool) r.cool.dispose(); }
    this.add.step(dt, this.ground); this.smoke.step(dt, this.ground); this.fire.step(dt, this.ground);
  }

  private dropShot(s: Shot) {
    this.scene.remove(s.mesh); if (s.kind !== 'fire') return;
    const m = s.mesh as THREE.Mesh; m.geometry.dispose(); (m.material as THREE.Material).dispose(); // (each lava bomb is lumpy in its own way)
  }
  private dropRing(m: THREE.Mesh) { this.scene.remove(m); (m.material as THREE.Material).dispose(); }
  private dropDecal(m: THREE.Mesh) { this.scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose(); }

  private impact(s: Shot) {
    const R = this.R, p = s.b.clone(); p.y = this.ground(p.x, p.z);
    this.dropShot(s);
    this.flash.position.copy(p).add(V(0, 0.2, 0)); this.flashT = 0.18;
    this.decal(p, s.kind === 'mortar' ? 0.42 : 0.36);
    if (s.kind === 'mortar') {
      this.flash.color.setHex(0xffc27a);
      for (let i = 0; i < 4; i++) this.puff(5, p.clone().add(V(0, 0.06, 0)), V(0, 0, 0), 0.25 + i * 0.08, 0.5, 0.12);
      for (let i = 0; i < 10; i++) this.puff(0, p.clone().add(V((R() - 0.5) * 0.1, 0.04, (R() - 0.5) * 0.1)), V((R() - 0.5) * 1.2, 0.4 + R() * 0.8, (R() - 0.5) * 1.2), 0.14, 0.05, 0.22, 5);
      for (let i = 0; i < 26; i++) { const a = R() * Math.PI * 2, sp = 0.4 + R() * 1.2; this.puff(2, p.clone().add(V(0, 0.03, 0)), V(Math.cos(a) * sp, 0.2 + R() * 1.4, Math.sin(a) * sp), 0.08, 0.32 + R() * 0.2, 1.6 + R() * 1.2, 2.2, 0.05); }
      for (let i = 0; i < 6; i++) this.puff(1, p.clone().add(V(0, 0.1, 0)), V((R() - 0.5) * 0.2, 0.5 + R() * 0.3, (R() - 0.5) * 0.2), 0.12, 0.45, 2.4, 1.2, 0.02);
      for (let i = 0; i < 30; i++) { const a = R() * Math.PI * 2, sp = 1 + R() * 2.2; this.puff(3, p.clone().add(V(0, 0.03, 0)), V(Math.cos(a) * sp, 0.6 + R() * 1.8, Math.sin(a) * sp), 0.018, 0.008, 0.3 + R() * 0.35, 1.2, -6.5); }
      for (let i = 0; i < 18; i++) {
        const m = new THREE.Object3D(), sc = 0.008 + R() ** 2 * 0.03; m.scale.set(sc, sc * (0.6 + R() * 0.6), sc);
        m.position.copy(p).add(V((R() - 0.5) * 0.1, 0.03, (R() - 0.5) * 0.1));
        const a = R() * Math.PI * 2, sp = 0.4 + R() * 1.1; this.rocks.push({ m, v: V(Math.cos(a) * sp, 0.9 + R() * 1.6, Math.sin(a) * sp), w: V(R() * 20 - 10, R() * 20 - 10, R() * 20 - 10), age: 0, lift: m.scale.y * 0.5 });
      }
      const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.42, 0.3), alphaMap: RING, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.position.copy(p).add(V(0, 0.02, 0)); this.scene.add(ring); this.rings.push({ m: ring, age: 0 });
    } else {
      this.flash.color.setHex(0xff6a1a);
      for (let i = 0; i < 3; i++) this.puff(7, p.clone().add(V(0, 0.08, 0)), V(0, 0, 0), 0.2, 0.36, 0.14);
      // the bomb bursts: a splash of molten blobs, glowing chunks of rock, a gout of orange fire and a dark smoke column
      for (let i = 0; i < 18; i++) { const a = R() * Math.PI * 2, sp = 0.3 + R() * 0.9; this.puff(6, p.clone().add(V(0, 0.05, 0)), V(Math.cos(a) * sp, 0.25 + R() * 0.8, Math.sin(a) * sp), 0.14 + R() * 0.08, 0.05, 0.3 + R() * 0.3, 3.5, 0.6); }
      for (let i = 0; i < 12; i++) this.puff(9, p.clone().add(V((R() - 0.5) * 0.1, 0.12, (R() - 0.5) * 0.1)), V((R() - 0.5) * 0.25, 0.4 + R() * 0.25, (R() - 0.5) * 0.25), 0.12, 0.5, 2.6, 1.2, 0.03);
      for (let i = 0; i < 34; i++) { const a = R() * Math.PI * 2, sp = 0.4 + R() * 1.2; this.puff(8, p.clone().add(V(0, 0.04, 0)), V(Math.cos(a) * sp, 0.6 + R() * 1.4, Math.sin(a) * sp), 0.012 + R() * 0.016, 0.008, 1.2 + R() * 1.6, 0.6, -6.5); }
      const chunk = lavaMat(2.6);
      for (let i = 0; i < 10; i++) {
        const sc = 0.4 + R() * 0.6, m = new THREE.Mesh(this.chunkGeos[i], chunk); m.scale.setScalar(sc); m.castShadow = true;
        m.position.copy(p).add(V((R() - 0.5) * 0.06, 0.03, (R() - 0.5) * 0.06)); this.scene.add(m);
        const a = R() * Math.PI * 2, sp = 0.3 + R() * 0.9; this.rocks.push({ m, v: V(Math.cos(a) * sp, 0.8 + R() * 1.2, Math.sin(a) * sp), w: V(R() * 16 - 8, R() * 16 - 8, R() * 16 - 8), age: 0, lift: 0.5, cool: chunk });
      }
      // burning ground: a few patches of lava fire that flicker for a few seconds
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + R(), d = i ? 0.1 + R() * 0.12 : 0; const q = p.clone().add(V(Math.cos(a) * d, 0.02, Math.sin(a) * d)); this.ignite(() => q, 0.045, 2.6 + R() * 1.5, true); }
    }
    s.onHit(p);
  }
  private decal(p: THREE.Vector3, size: number) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0e0b09, roughness: 1, alphaMap: SCORCH, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    m.position.set(p.x, this.ground(p.x, p.z) + 0.005, p.z); m.rotation.y = this.R() * 6; m.receiveShadow = true; this.scene.add(m); this.decals.push(m);
  }
  /** points are sized in world units: convert to pixels for the current camera (perspective: per point's depth) */
  update(camera: THREE.OrthographicCamera | THREE.PerspectiveCamera, heightPx: number) {
    const persp = (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? 1 : 0;
    const sc = persp ? heightPx / 2 * camera.projectionMatrix.elements[5] : heightPx / ((camera as THREE.OrthographicCamera).top - (camera as THREE.OrthographicCamera).bottom) * camera.zoom;
    for (const m of [this.add.mat, this.smoke.mat, this.fire.mat]) { m.uniforms.uScale.value = sc; m.uniforms.uPersp.value = persp; }
    this.add.draw(); this.smoke.draw(); this.fire.draw();
    let n = 0; for (const r of this.rocks) if (!r.cool && n < MAX_ROCKS) { r.m.updateMatrix(); this.chips.setMatrixAt(n++, r.m.matrix); }
    if (n || this.chips.count) { this.chips.count = n; this.chips.instanceMatrix.needsUpdate = true; }
  }
  clear() {
    for (const s of this.shots) this.dropShot(s); this.shots.length = 0; this.burns.length = 0;
    for (const r of this.rocks) { this.scene.remove(r.m); r.cool?.dispose(); } this.rocks.length = 0; this.chips.count = 0;
    for (const d of this.decals) this.dropDecal(d); this.decals.length = 0;
    this.add.clear(); this.smoke.clear(); this.fire.clear(); this.fireLight.intensity = 0;
  }
}
