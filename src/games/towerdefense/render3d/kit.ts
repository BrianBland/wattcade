// Shared building blocks for the code-built aliens on the 3D test page: parametric shell and limb geometry,
// rigid placement and two-bone IK, brood-coloured chitin materials, ichor droplets, and the common enemy API.
import * as THREE from './three';
import { seg, detail } from './three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { V, clamp, fbm, hex, mix, paint, rng, smooth, type RGB } from './util';

/** what hit it. kinetic rounds shove and twist; lightning locks every muscle; fire ignites; blast (mortar) concusses */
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
export function limbGeo(len: number, r: (t: number) => number, opts: { spines?: number; spineLen?: number; seed?: number; flat?: number } = {}): THREE.BufferGeometry {
  const flat = opts.flat ?? 0.8;
  const body = surface(20, 24, (u, v, out) => {
    const th = u * Math.PI * 2, rr = r(v) * (1 + (fbm(u * 6, v * 6, opts.seed ?? 3) - 0.5) * 0.12);
    const cap = v < 0.04 ? Math.sqrt(v / 0.04) : v > 0.96 ? Math.sqrt((1 - v) / 0.04) : 1;
    out.set(Math.cos(th) * rr * cap, v * len, Math.sin(th) * rr * flat * cap);
  });
  const parts = [body];
  const knuckle = new THREE.SphereGeometry(r(0) * 1.05, 14, 10); parts.push(knuckle);
  const n = opts.spines ?? 0;
  for (let i = 0; i < n; i++) {
    const t = 0.2 + (i / Math.max(1, n - 1)) * 0.65, sl = (opts.spineLen ?? 0.03) * (1 - t * 0.4);
    const sp = new THREE.ConeGeometry(r(t) * 0.32, sl, 6); sp.translate(0, sl / 2, 0);
    sp.rotateZ(-1.15); sp.translate(r(t) * 0.85, t * len, 0); // spines along the inner (−X after placement → toward body) edge
    sp.rotateY(Math.PI); parts.push(sp);
  }
  return mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g))!;
}
/** a section that is pointed at ±X (blade edges) and lens-shaped in Z */
export const bladeSection = (th: number, w: number, t: number) => [Math.sign(Math.cos(th)) * Math.pow(Math.abs(Math.cos(th)), 0.55) * w, Math.sign(Math.sin(th)) * Math.pow(Math.abs(Math.sin(th)), 1.4) * t] as const;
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
  veinW?: number; glowK?: number;
  /** molten cracks: a second, wide, unmasked crack network (width; ~0.06 covers about a third) and a matte shell */
  cracks?: number; matte?: boolean }
export function broodMaterials(P: Palette, seed: number) {
  const CH = paint(512, 512, (x, y) => {
    const n = fbm(x / 26, y / 26, seed), m = fbm(x / 7, y / 7, seed + 3), v = fbm(x / 9, y / 55, seed + 1);
    const pit = smooth(0.62, 0.7, fbm(x / 3, y / 3, seed + 4)) * 0.35;
    const c = mix(hex(P.dark), hex(P.light), smooth(0.3, 0.8, n) * 0.75 + (m - 0.5) * 0.25);
    const o = mix(c, hex(P.vein), smooth(0.02, 0, Math.abs(v - 0.5)) * 0.42 + pit);
    return [o[0], o[1], o[2]];
  });
  const GL = paint(512, 512, (x, y) => {
    const v = fbm(x / 9, y / 55, seed + 1), g = smooth(P.veinW ?? 0.022, 0, Math.abs(v - 0.5)) * smooth(0.36, 0.68, fbm(x / 40, y / 40, seed + 2));
    if (!P.cracks) return [g * P.glow[0], g * P.glow[1], g * P.glow[2]];
    // sparse molten cracks, a little hotter at the core, so the shell stays dark between them
    const c = smooth(P.cracks, 0, Math.abs(fbm(x / 22, y / 22, seed + 5) - 0.5)) * smooth(0.38, 0.6, fbm(x / 60, y / 60, seed + 6));
    const k = Math.min(1, g + c), w = k * k;
    return [k * P.glow[0], k * P.glow[1] * (0.7 + 0.3 * w), k * P.glow[2] * (0.7 + 0.6 * w)];
  });
  const BU = paint(512, 512, (x, y) => { const k = (fbm(x / 7, y / 7, seed + 3) * 0.6 + (1 - smooth(0.62, 0.7, fbm(x / 3, y / 3, seed + 4))) * 0.4) * 255; return [k, k, k]; }, false);
  // Native PBR grazing-angle sheen keeps alien silhouettes crisp against dark biome terrain while staying 100% AlienSkin-batchable
  const rimCol = new THREE.Color(P.glow[0] / 255, P.glow[1] / 255, P.glow[2] / 255).lerp(new THREE.Color(0xffffff), 0.28);
  const chitin = (tint: number, glow: number) => new THREE.MeshPhysicalMaterial({
    map: CH, emissiveMap: GL, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: glow * 1.15, bumpMap: BU, bumpScale: 0.6,
    color: new THREE.Color(tint, tint, tint), roughness: P.matte ? 0.72 : 0.34, metalness: 0.14, clearcoat: P.matte ? 0.18 : 0.85, clearcoatRoughness: P.matte ? 0.65 : 0.28,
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
    tex: { CH, GL, BU },
  };
}

// ---------- ichor droplets and the splat they leave ----------
const SPLAT = (() => { let t: THREE.Texture | null = null; return () => t ??= paint(128, 128, (x, y) => { const r = Math.hypot(x - 64, y - 64) / 64 + (fbm(x / 9, y / 9, 99) - 0.5) * 0.5; const a = smooth(0.85, 0.55, r) * 255; return [a, a, a]; }, false); })();
export class Ichor {
  private drops: THREE.InstancedMesh; private st: Array<{ p: THREE.Vector3; v: THREE.Vector3; r: number; landed: boolean }> = [];
  private splats: Array<{ m: THREE.Mesh; t: number; size: number }> = [];
  constructor(private env: AlienEnv, private mat: THREE.Material, private splatColor: number, private max = 120) {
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

/** count triangles under a set of objects */
export function triCount(objs: Iterable<THREE.Object3D>): number {
  let n = 0; for (const o of objs) o.traverse((c) => { const g = (c as THREE.Mesh).geometry; if (g) n += (g.index ? g.index.count : g.attributes.position.count) / 3 * ((c as THREE.InstancedMesh).isInstancedMesh ? (c as THREE.InstancedMesh).count : 1); });
  return Math.round(n);
}
void clamp;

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
