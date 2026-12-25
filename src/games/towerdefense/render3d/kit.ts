// Shared building blocks for the code-built aliens: parametric shell and limb geometry,
// rigid placement and two-bone IK, brood-coloured chitin materials, ichor droplets, and the common enemy API.
import * as THREE from './three';
import { detail } from './three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { V, clamp, fbm, hex, mix, paint, rng, smooth, type RGB } from './util';

/** kinetic = gatling rounds, lightning = tesla, fire = burning (flamethrower, ground fire), blast = mortar shell,
 *  fireball = a lobbed fireball's impact, laser = heavy prism beam, rail = railgun slug (punches holes, see td-3d-rail) */
export type Weapon = 'kinetic' | 'lightning' | 'fire' | 'blast' | 'fireball' | 'laser' | 'rail';
/** how a kill takes the body apart: intact (cooked or electrocuted whole), chip (a piece or two shot off), dramatic (torn apart) */
export function gibStyle(kind: Weapon): 'intact' | 'chip' | 'dramatic' {
  return kind === 'lightning' || kind === 'fire' ? 'intact' : kind === 'kinetic' || kind === 'rail' ? 'chip' : 'dramatic';
}
export interface AlienEnv {
  scene: THREE.Scene;
  ground(x: number, z: number): number;
  /** point and unit tangent on the road at arc length s */
  path(s: number): { x: number; z: number; tx: number; tz: number };
  /** road length; walking wraps around inside it */
  length: number;
  /** world units per rig unit: the game draws a species larger by putting it in a scaled group (crowd.ts); the rig
   * works in that group's units, so a part's world matrix goes through rigM() before its points are used */
  unit?: number;
}
const _rigPool = Array.from({ length: 8 }, () => new THREE.Matrix4()); let _rigI = 0;
/** a part's matrix in the rig's own units (its world matrix without the crowd group's scale); a pooled temporary */
export function rigM(env: AlienEnv, m: THREE.Matrix4): THREE.Matrix4 {
  const u = env.unit ?? 1; if (u === 1) return m;
  const r = _rigPool[_rigI = (_rigI + 1) & 7].copy(m), e = r.elements, k = 1 / u;
  for (let i = 0; i < 16; i++) if (i % 4 !== 3) e[i] *= k; // scale rows x, y, z (the group is a pure scale at the origin)
  return r;
}
/** the API the test page drives every alien through */
export interface Alien {
  readonly name: string;
  readonly centre: THREE.Vector3; readonly gibCentre: THREE.Vector3;
  readonly isGibbed: boolean; readonly flying: boolean;
  readonly partCount: number;
  /** the game drives where along its path it is (world units); null: it walks its own clock */
  drive: number | null;
  hit(from: THREE.Vector3, power: number, kind: Weapon): void;
  /** `level` is the weapon tier (1-3): a higher-tier tesla kill leaves more and harder death spasms */
  gib(from: THREE.Vector3, kind: Weapon, level?: number): void;
  /** the body segments a Railgun slug can punch through (limbs are too thin to show a hole) */
  roots(): THREE.Object3D[];
  rebuild(): void;
  step(dt: number): void;
  update(t: number, mode: string): void;
  triangles(): number;
  setVisible(v: boolean): void;
}

// ---------- geometry builders ----------
/** param surface f(u, v) over a (nu × nv) grid; u wraps when `wrap` */
export function surface(nu: number, nv: number, f: (u: number, v: number, out: THREE.Vector3) => void): THREE.BufferGeometry {
  // the crowd (game zoom) builds at a share of the counts, like the primitives, but smaller: curved shells carry most
  // of an alien's triangles and at game zoom a whole segment is a few dozen pixels (checked by pixel diff)
  const k = detail() < 1 ? detail() * 0.4 : 1; nu = Math.max(6, Math.round(nu * k)); nv = Math.max(4, Math.round(nv * k));
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], p = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { f(i / nu, j / nv, p); pos.push(p.x, p.y, p.z); uv.push(i / nu, j / nv); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
export interface PodOpts { L: number; W: number; Ht: number; Hb: number; keel?: number; rim?: number; flare?: number; seed: number; k?: number; kBack?: number; nose?: number; tail?: number; sq?: number; /** 0: no organic lumps (machined plate) */ lumps?: number }
/** a closed armoured body segment along Z (−Z front): superellipse section, dorsal keel, posterior rim, pleural ridge, pitted */
export function podGeo(o: PodOpts, nu = 72, nv = 36): THREE.BufferGeometry {
  const k = o.k ?? 2.4, e = o.sq ?? 0.72;
  return surface(nu, nv, (u, v, out) => {
    // round the section the way that winds the faces outward (the other way the hull rendered inside out: only its far
    // inner wall drew, lit backwards, and overlapping segments showed through each other)
    const th = (1 - u) * Math.PI * 2, sx = Math.sin(th), sy = -Math.cos(th), top = sy > 0;
    const zn = v * 2 - 1, end = zn < 0 ? (o.nose ?? 1) : (o.tail ?? 1);
    const kk = zn > 0 ? (o.kBack ?? k) : k; // a high back exponent gives a squared-off posterior lip that overhangs the next plate
    const prof = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(zn), kk)), 1 / kk) * (1 - (1 - end) * Math.abs(zn));
    const cx = Math.sign(sx) * Math.pow(Math.abs(sx), e), cy = Math.sign(sy) * Math.pow(Math.abs(sy), e);
    const rim = (o.rim ?? 0) * Math.exp(-(((v - 0.8) / 0.07) ** 2));
    let x = cx * o.W * prof * (1 + rim), y = cy * (top ? o.Ht : o.Hb) * prof * (1 + (top ? rim : rim * 0.3));
    if (top) y += (o.keel ?? 0) * prof * Math.exp(-((sx / 0.1) ** 2));
    x += (o.flare ?? 0) * prof * Math.sign(sx) * Math.exp(-(((sy + 0.05) / 0.14) ** 2));
    const n = 1 + ((fbm(u * 9, v * 5, o.seed) - 0.5) * 0.07 + (fbm(u * 30, v * 16, o.seed + 1) - 0.5) * 0.025) * (o.lumps ?? 1);
    out.set(x * n, y * n, zn * o.L * 0.5);
  });
}
/** lathe along +Y from 0 to len: radius profile r(t), plus a knuckle at the base */
export function limbGeo(len: number, r: (t: number) => number, seed: number): THREE.BufferGeometry {
  const body = surface(20, 24, (u, v, out) => {
    const th = u * Math.PI * 2, rr = r(v) * (1 + (fbm(u * 6, v * 6, seed) - 0.5) * 0.12);
    const cap = v < 0.04 ? Math.sqrt(v / 0.04) : v > 0.96 ? Math.sqrt((1 - v) / 0.04) : 1;
    out.set(Math.cos(th) * rr * cap, v * len, Math.sin(th) * rr * 0.8 * cap);
  });
  return mergeGeometries([body, new THREE.SphereGeometry(r(0) * 1.05, 14, 10)].map((g) => g.toNonIndexed()))!;
}
/** a section that is pointed at ±X (blade edges) and lens-shaped in Z */
const bladeSection = (th: number, w: number, t: number) => [Math.sign(Math.cos(th)) * Math.pow(Math.abs(Math.cos(th)), 0.55) * w, Math.sign(Math.sin(th)) * Math.pow(Math.abs(Math.sin(th)), 1.4) * t] as const;
/** an armoured limb segment along +Y: blade-edged section, overlapping plate bands, optional spur off the far end toward +X */
/** a fleshy limb along +Y from 0 to len (a reptile's or an elephant's, not a plated insect's): round, tapering from r0
 *  to r1 with a muscle bulge and wrinkled skin; `foot` ends it in a broad pad with blunt claws splayed toward local +X */
export function fleshLimbGeo(len: number, r0: number, r1: number, seed = 1, foot = 0): THREE.BufferGeometry {
  const g = surface(24, 40, (u, v, out) => {
    const th = u * Math.PI * 2, bulge = 1 + 0.18 * Math.sin(Math.PI * Math.min(1, v * 1.4)), wr = 1 + 0.012 * Math.sin(v * 22 + Math.sin(th * 3) * 0.8);
    const pad = foot ? 1 + (foot / r1 - 1) * smooth(0.72, 1, v) : 1, cap = v > 0.94 ? Math.sqrt(Math.max(0, (1 - v) / 0.06)) : v < 0.06 ? Math.sqrt(v / 0.06) : 1; // closed, rounded ends
    const r = (r0 + (r1 - r0) * v) * bulge * wr * pad * cap * (1 + (fbm(u * 6, v * 9, seed) - 0.5) * 0.08);
    out.set(Math.cos(th) * r, v * len - (foot ? smooth(0.85, 1, v) * foot * 0.15 : 0), Math.sin(th) * r * (foot && v > 0.8 ? 1.15 : 1));
  });
  if (!foot) return g;
  const parts: THREE.BufferGeometry[] = [g.toNonIndexed()];
  for (let i = 0; i < 4; i++) { // toenails round the front of the pad
    const a = (i / 3 - 0.5) * 1.6, c = new THREE.ConeGeometry(foot * 0.22, foot * 0.55, 6); c.rotateZ(-Math.PI / 2 + 0.5); c.rotateY(-a);
    c.translate(Math.cos(a) * foot * 0.95, len - foot * 0.08, Math.sin(a) * foot * 0.95); parts.push(c.toNonIndexed());
  }
  return mergeGeometries(parts)!;
}
export function plateLimbGeo(len: number, w0: number, w1: number, thick: number, bands: number, spur = 0, seed = 1): THREE.BufferGeometry {
  const g = surface(28, 56, (u, v, out) => {
    const th = u * Math.PI * 2, b = (v * bands) % 1, band = v < 0.97 ? 1 + 0.18 * Math.pow(1 - b, 3) : 1;
    const cap = v < 0.05 ? Math.sqrt(v / 0.05) * 0.6 + 0.4 : v > 0.95 ? Math.sqrt((1 - v) / 0.05) * 0.6 + 0.4 : 1;
    const w = (w0 + (w1 - w0) * v) * band * cap, n = 1 + (fbm(u * 5, v * 8, seed) - 0.5) * 0.08;
    const [x, z] = bladeSection(th, w, thick * (w / Math.max(w0, w1)) * band);
    out.set(x * n, v * len, z * n);
  });
  const parts = [g.toNonIndexed()];
  if (spur) { const sp = spikeGeo(w1 * 0.55, spur, 0.9, 0.35); sp.rotateZ(-2.3); sp.translate(w1 * 0.6, len * 0.97, 0); parts.push(sp.toNonIndexed()); }
  return mergeGeometries(parts)!;
}
/** the walking scythe: a long curved blade from the knee (y=0) to its point on the ground (y=len), bulging toward +X,
 *  plated along its spine near the knee, edge sharpening toward the point */
export function scytheLegGeo(len: number, width: number, bulge: number, seed = 2): THREE.BufferGeometry {
  const cx = (t: number) => Math.sin(Math.PI * Math.pow(t, 0.85)) * bulge * len;
  return surface(24, 72, (u, v, out) => {
    const th = u * Math.PI * 2, b = (v * 5) % 1, band = v < 0.55 ? 1 + 0.16 * Math.pow(1 - b, 3) : 1;
    const w = width * Math.pow(1 - v, 0.6) * band + 0.0015, base = v < 0.04 ? 0.5 + 0.5 * Math.sqrt(v / 0.04) : 1;
    let [x, z] = bladeSection(th, w * base, w * 0.38 * base);
    if (x < 0) x *= 1.25; // the cutting edge faces the inside of the curve
    const n = 1 + (fbm(u * 4, v * 10, seed) - 0.5) * 0.06;
    out.set(cx(v) + x * n, v * len, z * n);
  });
}
/** a curved, flattened, serrated blade along +Y (length len) bulging toward +X */
export function bladeGeo(len: number, width: number, bulge: number, teeth: number): THREE.BufferGeometry {
  const curve = (t: number) => V(Math.sin(t * Math.PI) * bulge * len - t * t * bulge * 0.6 * len, t * len, 0);
  const g = surface(16, 40, (u, v, out) => {
    const th = u * Math.PI * 2, c = curve(v), w = width * Math.pow(1 - v, 0.75) + 0.002;
    // section: sharp edge on the inner (−X) side, thick spine on the outer (+X)
    const x = Math.cos(th) * w * (Math.cos(th) < 0 ? 1.25 : 0.8), z = Math.sin(th) * w * 0.32;
    out.set(c.x + x, c.y, c.z + z);
  });
  const parts: THREE.BufferGeometry[] = [g.toNonIndexed()];
  for (let i = 0; i < teeth; i++) {
    const t = 0.12 + (i / teeth) * 0.7, c = curve(t), w = width * Math.pow(1 - t, 0.75), tl = w * 1.1;
    const tooth = new THREE.ConeGeometry(w * 0.3, tl, 4); tooth.translate(0, tl / 2, 0); tooth.rotateZ(Math.PI / 2 + 0.5);
    tooth.translate(c.x - w * 1.1, c.y, 0); parts.push(tooth.toNonIndexed());
  }
  return mergeGeometries(parts)!;
}
export const spikeGeo = (r: number, l: number, bend = 0.4, flat = 1) => { const g = new THREE.ConeGeometry(r, l, 7, 3); g.scale(flat, 1, 1); const p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const t = (p.getY(i) + l / 2) / l; p.setZ(i, p.getZ(i) + t * t * bend * l); } g.translate(0, l / 2, 0); g.computeVertexNormals(); return g; };

// ---------- placement ----------
export const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh => {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; p.add(o); return o;
};
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m4 = new THREE.Matrix4();
/** orient a +Y part so +Y points along dir and +X toward `side` (rigid; no stretch) */
export function orient(o: THREE.Object3D, at: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3) {
  _y.copy(dir).normalize(); _x.copy(side).addScaledVector(_y, -side.dot(_y));
  if (_x.lengthSq() < 1e-8) _x.set(1, 0, 0).addScaledVector(_y, -_y.x);
  _x.normalize(); _z.crossVectors(_x, _y);
  _m4.makeBasis(_x, _y, _z); o.quaternion.setFromRotationMatrix(_m4); o.position.copy(at);
}
/** two-bone IK: knee position for a chain a→(l1)→knee→(l2)→target, knee bent toward `pole` */
export function ik(a: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const d = target.clone().sub(a), dist = clamp(d.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3); d.normalize();
  const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const perp = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return out.copy(a).addScaledVector(d, along).addScaledVector(perp, h);
}


// ---------- brood-coloured chitin ----------
export interface Palette { dark: number; light: number; vein: number; glow: RGB; membrane: number; memGlow: number; blade: number; bladeGlow: number; eye: number; ichor: number; ichorGlow: number;
  /** glowing seams: how wide (default 0.016) and how bright on the shell (x1); the orange brood runs both hot */
  veinW?: number; glowK?: number }
export function broodMaterials(P: Palette, seed: number) {
  const CH = paint(512, 512, (x, y) => {
    const n = fbm(x / 26, y / 26, seed), m = fbm(x / 7, y / 7, seed + 3), v = fbm(x / 9, y / 55, seed + 1);
    const pit = smooth(0.62, 0.7, fbm(x / 3, y / 3, seed + 4)) * 0.35;
    const c = mix(hex(P.dark), hex(P.light), smooth(0.3, 0.8, n) * 0.75 + (m - 0.5) * 0.25);
    return mix(c, hex(P.vein), smooth(0.02, 0, Math.abs(v - 0.5)) * 0.42 + pit);
  });
  const GL = paint(512, 512, (x, y) => {
    const v = fbm(x / 9, y / 55, seed + 1), g = smooth(P.veinW ?? 0.022, 0, Math.abs(v - 0.5)) * smooth(0.36, 0.68, fbm(x / 40, y / 40, seed + 2));
    return [g * P.glow[0], g * P.glow[1], g * P.glow[2]];
  });
  const BU = paint(512, 512, (x, y) => { const k = (fbm(x / 7, y / 7, seed + 3) * 0.6 + (1 - smooth(0.62, 0.7, fbm(x / 3, y / 3, seed + 4))) * 0.4) * 255; return [k, k, k]; }, false);
  // Native PBR grazing-angle sheen keeps alien silhouettes crisp against dark biome terrain while staying 100% AlienSkin-batchable
  const rimCol = new THREE.Color(P.glow[0] / 255, P.glow[1] / 255, P.glow[2] / 255).lerp(new THREE.Color(0xffffff), 0.28);
  const chitin = (tint: number, glow: number) => new THREE.MeshPhysicalMaterial({
    map: CH, emissiveMap: GL, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: glow * 1.15, bumpMap: BU, bumpScale: 0.6,
    color: new THREE.Color(tint, tint, tint), roughness: 0.34, metalness: 0.14, clearcoat: 0.85, clearcoatRoughness: 0.28,
    sheen: 0.75, sheenRoughness: 0.42, sheenColor: rimCol, envMapIntensity: 1.35,
  });
  return {
    shell: chitin(1, 0.8), leg: chitin(0.88, 0.45), plate: chitin(1.15, 1),
    membrane: new THREE.MeshStandardMaterial({ color: P.membrane, roughness: 0.5, emissive: P.memGlow, emissiveIntensity: 1, emissiveMap: GL, bumpMap: BU, bumpScale: 0.4 }),
    blade: new THREE.MeshPhysicalMaterial({ color: P.blade, roughness: 0.22, metalness: 0.35, clearcoat: 1, emissive: P.bladeGlow, bumpMap: BU, bumpScale: 0.3 }),
    eyeGlow: new THREE.MeshBasicMaterial({ color: P.eye }),
    ichor: new THREE.MeshStandardMaterial({ color: P.ichor, roughness: 0.2, emissive: P.ichorGlow }),
    /** how hot the seams burn (the shells' glow multiplier), smouldering in and out */
    heat: P.glowK ?? 1,
    tex: { GL },
  };
}

// ---------- ichor droplets and the splat they leave ----------
const SPLAT = (() => { let t: THREE.Texture | null = null; return () => t ??= paint(128, 128, (x, y) => { const r = Math.hypot(x - 64, y - 64) / 64 + (fbm(x / 9, y / 9, 99) - 0.5) * 0.5; const a = smooth(0.85, 0.55, r) * 255; return [a, a, a]; }, false); })();
export class Ichor {
  private drops: THREE.InstancedMesh; private st: Array<{ p: THREE.Vector3; v: THREE.Vector3; r: number; landed: boolean }> = [];
  private splats: Array<{ m: THREE.Mesh; t: number; size: number }> = [];
  constructor(private env: AlienEnv, mat: THREE.Material, private splatColor: number, private max = 120) {
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), mat, max); this.drops.count = 0; this.drops.frustumCulled = false; this.drops.layers.set(31); env.scene.add(this.drops); // drawn only while it holds drops
  }
  spray(at: THREE.Vector3, dir: THREE.Vector3, n: number, power: number, seed: number) {
    const R = rng(seed + this.st.length * 31 + n);
    for (let i = 0; i < n && this.st.length < this.max; i++) {
      const v = dir.clone().multiplyScalar(power * (0.3 + R() * 0.8)).add(V((R() - 0.5) * power, 0.8 + R() * power, (R() - 0.5) * power));
      this.st.push({ p: at.clone(), v, r: 0.004 + R() ** 3 * 0.014, landed: false });
    }
  }
  /** a pool that spreads out on the ground */
  pool(at: THREE.Vector3, size: number) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: this.splatColor, roughness: 0.18, alphaMap: SPLAT(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.receiveShadow = true; m.position.set(at.x, this.env.ground(at.x, at.z) + 0.004, at.z); m.rotation.y = at.x * 7.1; m.scale.setScalar(0.01);
    this.env.scene.add(m); this.splats.push({ m, t: 0, size });
  }
  step(dt: number) {
    for (const d of this.st) {
      if (d.landed) continue;
      d.v.y -= 6.5 * dt; d.p.addScaledVector(d.v, dt);
      const gy = this.env.ground(d.p.x, d.p.z);
      if (d.p.y < gy + d.r * 0.3) { d.p.y = gy + 0.003; d.landed = true; }
    }
    for (const s of this.splats) { s.t += dt; s.m.scale.setScalar(Math.max(0.01, s.size * smooth(0, 1.6, s.t))); }
  }
  draw() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    this.st.forEach((d, i) => { m4.compose(d.p, q, d.landed ? V(d.r * 1.9, d.r * 0.25, d.r * 1.9) : V(d.r, d.r * 1.3, d.r)); this.drops.setMatrixAt(i, m4); });
    this.drops.count = this.st.length; this.drops.instanceMatrix.needsUpdate = true; this.drops.layers.set(this.st.length ? 0 : 31);
  }
  clear() { this.st.length = 0; this.drops.count = 0; this.drops.layers.set(31); for (const s of this.splats) { this.env.scene.remove(s.m); s.m.geometry.dispose(); (s.m.material as THREE.Material).dispose(); } this.splats.length = 0; }
  set visible(v: boolean) { this.drops.visible = v; for (const s of this.splats) s.m.visible = v; }
}

/** a foot at arc length s: planted for `duty` of each stride (offset by phase g), else swinging between two footholds */
export function gaitFoot(env: AlienEnv, G: { stride: number; duty: number; lift: number }, g: number, s: number, hold: (sBody: number) => THREE.Vector3, out: THREE.Vector3) {
  const ph = s / G.stride + g, k = Math.floor(ph), f = ph - k;
  const plant = (c: number) => hold((c + (1 - G.duty) + G.duty / 2 - g) * G.stride);
  if (f >= 1 - G.duty) return out.copy(plant(k));
  const t = f / (1 - G.duty), e = t * t * (3 - 2 * t); out.copy(plant(k - 1)).lerp(plant(k), e);
  out.y = env.ground(out.x, out.z) + Math.sin(t * Math.PI) * G.lift; return out;
}

/** count triangles under a set of objects */
export function triCount(objs: Iterable<THREE.Object3D>): number {
  let n = 0; for (const o of objs) o.traverse((c) => { const g = (c as THREE.Mesh).geometry; if (g) n += (g.index ? g.index.count : g.attributes.position.count) / 3 * ((c as THREE.InstancedMesh).isInstancedMesh ? (c as THREE.InstancedMesh).count : 1); });
  return Math.round(n);
}

/** post-mortem spasms after an electrical kill: a seeded schedule of jolts, more and harder at higher tiers */
export class Spasms {
  private left = 0; private wait = 0; private lvl = 1; private R: () => number = () => 0.5;
  start(level: number, R: () => number) { this.lvl = Math.max(1, Math.min(3, level)); this.left = 1 + this.lvl * 2; this.wait = 0.55 + R() * 0.2; this.R = R; }
  stop() { this.left = 0; }
  /** returns a jolt strength (0 when none fires this step) */
  step(dt: number): number {
    if (this.left <= 0) return 0;
    this.wait -= dt; if (this.wait > 0) return 0;
    this.left--; const R = this.R;
    // early jolts come fast and hard, later ones are sparse and weaker
    const fade = this.left / (1 + this.lvl * 2);
    this.wait = 0.18 + R() * 0.35 + (1 - fade) * 0.5;
    return (0.45 + 0.25 * this.lvl) * (0.6 + 0.4 * fade) * (0.8 + R() * 0.4);
  }
}

export interface Part { obj: THREE.Object3D; r: number; vel: THREE.Vector3; ang: THREE.Vector3; rest: boolean }
interface Spring { p: THREE.Vector3; v: THREE.Vector3; yaw: number; yv: number; pitch: number; pv: number }
/** what the Warrior and the configurable Insect share: hit springs, burning, tetany, the break-up at death, its gibs */
export abstract class Walker {
  readonly parts: Part[] = []; readonly centre = new THREE.Vector3(); readonly gibCentre = new THREE.Vector3();
  protected segs: THREE.Group[] = []; protected springs: Spring[] = [];
  protected gibbed = false; protected gibT = 0; protected flash = 0;
  /** pieces broken off at death (chain followers ride along as children of their leader) and the leaders in flight */
  protected detached = new Set<THREE.Object3D>(); private airborne: Part[] = [];
  protected kills = 0; protected deathSide = 1; protected deathDelay = 0; protected deathS = 0; protected deathKind: Weapon = 'kinetic';
  /** lightning tetany: 1 = fully locked, decays; `stall` is gait time lost while locked */
  protected tense = 0; protected stall = 0; private spasms = new Spasms(); protected jolt = 0; private spasmR = rng(1);
  /** mortar concussion (staggers, legs splay), burning (seams flare orange) and how charred the shell is */
  protected daze = 0; protected burn = 0; protected char = 0;
  protected s = 0; protected ichor!: Ichor;
  /** big bodies shrug more off */ private heft: number;
  /** `struck`: the segments a round can hit (first, how many; 0 = all) */
  constructor(protected env: AlienEnv, private size: number, private seed: number, private struck: [number, number]) { this.heft = Math.min(1, 0.16 / size); }
  /** breakable chains and their weights: rounds take small pieces, heavy hits (`big`) whole legs, the head, the abdomen */
  protected abstract chains(big: boolean): Array<[THREE.Object3D[], number]>;
  get partCount() { return this.parts.length; }
  get isGibbed() { return this.gibbed; }
  roots() { return this.segs; }
  triangles() { return triCount(this.parts.map((p) => p.obj)); }
  protected frame(s: number) { const p = this.env.path(s); return { x: p.x, z: p.z, f: V(p.tx, 0, p.tz), right: V(-p.tz, 0, p.tx) }; }
  private spray(at: THREE.Vector3, dir: THREE.Vector3, n: number, power: number) { this.ichor.spray(at.clone().add(V(0, 0.05, 0)), dir, n, power * Math.sqrt(this.size / 0.16), this.kills * 7 + n); }

  hit(from: THREE.Vector3, power = 1, kind: Weapon = 'kinetic') {
    if (this.gibbed) return;
    const R = rng(Math.floor(this.s * 1000) + 7 + this.kills * 13), k = this.struck[0] + Math.floor(R() * (this.struck[1] || this.segs.length));
    const dir = this.centre.clone().sub(from).setY(0).normalize(), heft = this.heft;
    if (kind === 'lightning') { this.tense = Math.min(1.25, this.tense + 1.05 * power); this.flash = 0.5; return; }
    if (kind === 'fire') { this.burn = Math.max(this.burn, 2.4 * power); this.flash = 0.6; this.springs.forEach((s) => { s.v.addScaledVector(dir, 0.35 * power * heft); s.pv += -2 * power * heft; }); return; }
    if (kind === 'fireball') this.burn = Math.max(this.burn, 2.4 * power);
    if (kind === 'laser') this.burn = Math.max(this.burn, 0.8 * power);
    if (kind === 'blast' || kind === 'fireball') {
      this.daze = Math.min(1.2, this.daze + power * heft);
      this.springs.forEach((s, i) => { s.v.addScaledVector(dir, 1.6 * power * heft).y += (1.3 - i * 0.04) * power * heft; s.yv += (R() - 0.5) * 6 * power * heft; s.pv += (R() - 0.5) * 8 * power * heft; });
      this.flash = 1; this.spray(this.centre, dir, 14, 1.4); return;
    }
    this.springs.forEach((s, i) => { const w = Math.exp(-(((i - k) / 1.8) ** 2)) * power * heft; s.v.addScaledVector(dir, 1.1 * w).y += 0.5 * w; s.yv += (R() - 0.5) * 9 * w; s.pv += -5 * w; });
    this.flash = 1; this.spray(this.segs[k].position, dir, 10, 1.3);
  }
  /** death by weapon: lightning and fire leave it whole, rounds chip a piece or two off, heavy hits tear it apart */
  gib(from: THREE.Vector3, kind: Weapon = 'kinetic', level = 1) {
    if (this.gibbed) return;
    this.gibbed = true; this.gibT = 0; this.deathS = this.s; this.gibCentre.copy(this.centre);
    const R = rng(this.seed + 91 + 37 * this.kills++), c = this.centre.clone(), dir = c.clone().sub(from).setY(0).normalize();
    const style = gibStyle(kind), heavy = kind === 'blast' || kind === 'fireball', big = style === 'dramatic';
    this.deathSide = R() < 0.5 ? -1 : 1; this.deathKind = kind;
    this.deathDelay = kind === 'lightning' ? 0.38 : heavy ? 0.22 : kind === 'fire' ? 0.15 : 0.06;
    if (kind === 'lightning') { this.tense = 1 + 0.15 * level; this.spasmR = rng(311 + this.kills * 19); this.spasms.start(level, this.spasmR); }
    if (kind === 'fire' || kind === 'fireball') this.burn = Math.max(this.burn, 3.5);
    if (kind === 'laser') this.burn = Math.max(this.burn, 1.2);
    const heft = this.heft;
    if (heavy) this.springs.forEach((s, i) => { s.v.addScaledVector(dir, 1.8 * heft).y += (1.6 - i * 0.04) * heft; s.yv += (R() - 0.5) * 8 * heft; });
    const roll = R(), n = style === 'intact' ? 0 : big ? 4 + Math.floor(roll * 3) : roll < 0.1 ? 0 : roll < 0.55 ? 1 : roll < 0.87 ? 2 : 3;
    const fling = (heavy ? 2.2 : 1) * Math.sqrt(this.size / 0.16);
    const chains = this.chains(big);
    for (let i = 0; i < n; i++) {
      const free = chains.filter(([ch]) => !ch.some((o) => this.detached.has(o)));
      const tot = free.reduce((a, [, w]) => a + w, 0); let x = R() * tot;
      const pick = free.find(([, w]) => (x -= w) < 0); if (!pick) break;
      const [ch] = pick, lead = this.parts.find((p) => p.obj === ch[0])!;
      for (const o of ch) { this.detached.add(o); if (o !== ch[0]) ch[0].attach(o); }
      lead.r = Math.max(lead.r, ...ch.map((o) => this.parts.find((p) => p.obj === o)!.r));
      const out = lead.obj.position.clone().sub(c).setY(0); if (out.lengthSq() < 1e-6) out.set(R() - 0.5, 0, R() - 0.5); out.normalize();
      const mass = ch.length > 3 ? 0.6 : 1;
      lead.vel.copy(out).multiplyScalar((0.25 + R() * 0.35) * fling * mass).addScaledVector(dir, (0.2 + R() * 0.3) * fling * mass); lead.vel.y = (0.55 + R() * 0.6) * Math.sqrt(fling) * mass;
      lead.ang.set((R() - 0.5) * 9 * mass, (R() - 0.5) * 9 * mass, (R() - 0.5) * 9 * mass); lead.rest = false;
      this.airborne.push(lead);
      this.spray(lead.obj.position, out, big ? 10 : 7, big ? 1 : 0.7);
    }
    this.flash = kind === 'lightning' ? 0.8 : 1.2;
    this.spray(c, dir, style === 'intact' ? 5 : big ? 34 : 16, heavy ? 1.5 : 0.9);
    this.ichor.pool(V(c.x + dir.x * 0.05, 0, c.z + dir.z * 0.05), this.size * 3.2);
  }
  rebuild() {
    for (const o of this.detached) if (o.parent !== this.env.scene) this.env.scene.attach(o);
    this.detached.clear(); this.airborne.length = 0; this.tense = 0; this.daze = 0; this.burn = 0; this.char = 0; this.deathKind = 'kinetic'; this.spasms.stop();
    this.gibbed = false; this.ichor.clear();
    for (const s of this.springs) { s.p.set(0, 0, 0); s.v.set(0, 0, 0); s.yaw = s.yv = s.pitch = s.pv = 0; }
  }

  step(dt: number) {
    for (const s of this.springs) {
      s.v.addScaledVector(s.p, -140 * dt).multiplyScalar(Math.exp(-11 * dt)); s.p.addScaledVector(s.v, dt);
      s.yv += -140 * s.yaw * dt; s.yv *= Math.exp(-11 * dt); s.yaw += s.yv * dt;
      s.pv += -140 * s.pitch * dt; s.pv *= Math.exp(-11 * dt); s.pitch += s.pv * dt;
    }
    this.flash = Math.max(0, this.flash - dt * 4);
    this.daze = Math.max(0, this.daze - dt * 1.4); this.burn = Math.max(0, this.burn - dt);
    if (this.gibbed && (this.deathKind === 'fire' || this.deathKind === 'fireball')) this.char = Math.min(1, this.char + dt * 0.7); else if (this.burn > 0) this.char = Math.min(0.35, this.char + dt * 0.08);
    if (this.tense > 0) { if (!this.gibbed) this.stall += dt * Math.min(1, this.tense * 1.6); this.tense = Math.max(0, this.tense - dt * (this.gibbed ? 1.6 : 2.3)); }
    if (this.gibbed) {
      this.gibT += dt;
      const j = this.spasms.step(dt), R = this.spasmR;
      if (j) {
        this.tense = Math.max(this.tense, 0.35 + j * 0.6); this.flash = Math.max(this.flash, 0.25 * j); this.jolt = j;
        this.springs.forEach((s, i) => { s.v.y += j * (0.5 + R() * 0.4); s.v.x += (R() - 0.5) * j * 0.6; s.v.z += (R() - 0.5) * j * 0.6; s.yv += (R() - 0.5) * 10 * j; s.pv += (R() - 0.5) * 10 * j * (i > 4 ? 1.6 : 1); });
      }
      this.jolt = Math.max(0, this.jolt - dt * 5);
      for (const p of this.airborne) {
        if (p.rest) continue;
        p.vel.y -= 6.5 * dt; p.obj.position.addScaledVector(p.vel, dt);
        p.obj.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(p.ang.x * dt, p.ang.y * dt, p.ang.z * dt)));
        const gy = this.env.ground(p.obj.position.x, p.obj.position.z) + p.r * 0.35;
        if (p.obj.position.y < gy) { p.obj.position.y = gy; p.vel.y = Math.abs(p.vel.y) * 0.28; p.vel.x *= 0.55; p.vel.z *= 0.55; p.ang.multiplyScalar(0.5); if (p.vel.lengthSq() < 0.004) p.rest = true; }
      }
    }
    this.ichor.step(dt);
  }
}
