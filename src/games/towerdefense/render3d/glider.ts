// The Glider (blue brood flyer) for the 3D test page: a lean, menacing alien wyvern in dark iridescent
// metal armour with a glowing blue core. Built in code:
//   Head: a short barbed skull with big glowing compound eyes, long spines thrusting forward from the cheekbones, a
//   hinged jaw over a blue-lit maw, and a crest of barbs, on a long S-curved neck.
//   Body: one smooth tube of segmented armour plates (blue light in the seams and down the spine) from the neck to the
//   hips; around the chest the armour gives way to a cage of ribs over a blazing blue core. Dorsal spines run the
//   length. The tail is its own long tapering tube of serrated vertebrae with hooked barbs along its flanks, ending in a
//   curved, barbed metal stinger.
//   Wings: one pair, short in span and running along the body from the shoulders back to the tail root (a bat-like
//   'M' with deep scallops): a curved metal arm (humerus, forearm, a hooked thumb claw at the wrist) and three long bowed finger spars carrying a
//   smoky translucent membrane with a blue-lit vein web and trailing edge. Hind legs tuck back with curled talons.
// Flight, after bats and big fictional dragons: slow, heavy beats (a longer power downstroke, the tips lagging the
// shoulder, the wing folding at the wrist on the upstroke), the body heaving against each beat while the head stays
// steady, then long glides on spread wings. The neck and tail follow through in smooth lagging waves, and the path,
// heading and bank all change smoothly. Kinetic hits knock it off line; lightning locks it rigid so it drops. Death:
// it falls out of the sky and lies broken with its wings draped. The membranes start whole: hits tear holes in them
// (ragged for rounds, burning for the laser, railgun and fire), and torn wings can come off.
import * as THREE from './three';
import { seg } from './three';
import { V, fbm, hex, mix, paint, rng, smooth, worley } from './util';
import { type Alien, type AlienEnv, Ichor, type Weapon, Spasms, gibStyle, orient, surface, triCount, rigM } from './kit';

// ---------- materials
// armour: u runs around the body (0 = the spine, 0.5 = the belly), v along it. Segmented gunmetal plates with a
// worn, hammered surface; blue light leaks from the seams between plates and runs down the spine
const ARMOR_COL = paint(256, 256, (x, y) => {
  const u = x / 256, fromSpine = Math.min(u, 1 - u), band = (y / 256) * 8 % 1, n = fbm(x / 26, y / 26, 42), f = fbm(x / 5, y / 5, 43);
  let c = mix(hex(0x1c1f28), hex(0x737a8c), smooth(0.25, 0.85, n) * 0.65 + (f - 0.5) * 0.25);
  c = mix(c, hex(0x4a3a30), smooth(0.55, 0.8, fbm(x / 40, y / 40, 45)) * 0.3); // a bronze cast in places
  c = mix(c, hex(0x07080c), smooth(0.86, 0.96, band) * 0.9 + smooth(0.08, 0.02, fromSpine) * 0.4);
  return mix(c, hex(0x14161c), smooth(0.38, 0.44, fromSpine) * 0.5); // darker belly
});
const ARMOR_GLOW = paint(256, 256, (x, y) => {
  const u = x / 256, fromSpine = Math.min(u, 1 - u), band = (y / 256) * 8 % 1;
  const seam = smooth(0.88, 0.93, band) * smooth(0.98, 0.94, band) * (0.35 + 0.65 * smooth(0.3, 0.0, fromSpine)), line = smooth(0.028, 0.008, fromSpine);
  const g = Math.min(1, seam + line) * 255; return [g * 0.06, g * 0.42, g];
});
const ARMOR_BUMP = paint(256, 256, (x, y) => { const band = (y / 256) * 8 % 1, k = 1 - smooth(0.82, 0.95, band) * 0.8 - fbm(x / 4, y / 4, 46) * 0.15; return [255 * k, 255 * k, 255 * k]; }, false);
function armorMat(repeatV: number, repeatU = 1) {
  const t = (s: THREE.Texture) => { const c = s.clone(); c.repeat.set(repeatU, repeatV); c.needsUpdate = true; return c; };
  return new THREE.MeshPhysicalMaterial({ map: t(ARMOR_COL), emissiveMap: t(ARMOR_GLOW), emissive: 0xffffff, emissiveIntensity: 1.8, bumpMap: t(ARMOR_BUMP), bumpScale: 1.2, roughness: 0.3, metalness: 0.85, clearcoat: 0.8, clearcoatRoughness: 0.25, iridescence: 0.35, iridescenceIOR: 1.6, envMapIntensity: 1.2 });
}
const BODY = armorMat(2.2), TAILM = armorMat(6), HEAD = armorMat(1), LIMB = armorMat(1.2);
HEAD.side = THREE.DoubleSide;
// wing membrane: smoky, translucent, faintly iridescent, with a glowing blue vein web and trailing edge. u runs across
// the three panels (bones at u = 0, 1/3, 2/3), v from the wrist/arm (0) to the trailing edge (1)
const BONE_U = [0, 1 / 3, 2 / 3, 1];
const nearBone = (u: number) => Math.min(...BONE_U.map((b) => Math.abs(u - b)));
const MEM_COL = paint(256, 256, (x, y) => {
  const u = x / 256, v = y / 256, n = fbm(x / 22, y / 22, 71), wr = fbm(x / 2.2, y / 26, 74), cell = worley(x / 26, y / 30, 77);
  let c = mix(hex(0x161820), hex(0x5a6070), smooth(0.2, 0.85, n) * 0.6 + (wr - 0.5) * 0.35);
  c = mix(c, hex(0x08090e), smooth(0.05, 0.0, cell.f2 - cell.f1) * 0.5); // vein web
  return mix(c, hex(0x07080c), smooth(0.035, 0, nearBone(u)) * 0.5 + smooth(0.8, 0.9, v) * 0.4);
});
const MEM_GLOW = paint(256, 256, (x, y) => {
  const v = y / 256, cell = worley(x / 26, y / 30, 77), web = smooth(0.03, 0.0, cell.f2 - cell.f1) * smooth(0.3, 0.7, fbm(x / 50, y / 50, 78)) * 0.5;
  const g = Math.min(1, web + smooth(0.9, 0.985, v) * 0.9) * 255; return [g * 0.05, g * 0.38, g];
});
const WING = new THREE.MeshPhysicalMaterial({ map: MEM_COL, emissiveMap: MEM_GLOW, emissive: 0xffffff, emissiveIntensity: 2.0, roughness: 0.45, metalness: 0.3, iridescence: 0.6, iridescenceIOR: 1.5, side: THREE.DoubleSide, transparent: true, opacity: 0.86 });
const MAX_TEARS = 10;
// wing bones: armour with a blue line along the top
const BONE_GLOW = paint(64, 8, (x) => { const u = x / 64, g = smooth(0.06, 0.0, Math.min(u, 1 - u)) * 255; return [g * 0.05, g * 0.4, g]; });
const BONE = new THREE.MeshPhysicalMaterial({ map: ARMOR_COL, emissiveMap: BONE_GLOW, emissive: 0xffffff, emissiveIntensity: 2.2, roughness: 0.28, metalness: 0.85, clearcoat: 0.8, iridescence: 0.35, envMapIntensity: 1.2 });
// claws, spines, barbs: polished dark steel running into glowing blue at the point (v along the piece)
const TIP_MAP = paint(8, 128, (_x, y) => mix(hex(0x30343e), hex(0x1450e8), smooth(0.45, 0.92, 1 - y / 128)));
const TIP_GLOW = paint(8, 128, (_x, y) => { const g = smooth(0.5, 1, 1 - y / 128) * 255; return [g * 0.04, g * 0.38, g]; });
const CLAW = new THREE.MeshPhysicalMaterial({ map: TIP_MAP, emissiveMap: TIP_GLOW, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.2, metalness: 0.85, clearcoat: 1, envMapIntensity: 1.2 });
const TOOTH = new THREE.MeshPhysicalMaterial({ color: 0xb8c0d0, roughness: 0.2, metalness: 0.6, clearcoat: 1 });
// the stinger: bright blued steel, sheened and iridescent, glowing from within
const STING = new THREE.MeshPhysicalMaterial({ color: 0x8a98c0, emissive: new THREE.Color(0.02, 0.16, 0.7), emissiveIntensity: 1, roughness: 0.16, metalness: 0.95, clearcoat: 1, iridescence: 0.5, envMapIntensity: 1.5 });
// compound eyes: hexagonal facets lit from inside
const FACET = paint(128, 64, (x, y) => { const c = worley(x / 4.5, y / 4.5, 88), k = smooth(0.12, 0.0, c.f2 - c.f1); return mix(mix(hex(0x3a9aff), hex(0x0a3ab8), smooth(0, 0.7, c.f1)), hex(0x020418), k); });
const EYE = new THREE.MeshPhysicalMaterial({ color: 0x000000, emissiveMap: FACET, emissive: 0xffffff, emissiveIntensity: 2.4, roughness: 0.1, clearcoat: 1 });
const MAW = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.03, 0.25, 1.1), side: THREE.DoubleSide });
const CORE = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 0.55, 2.4) });
const SHELL_MATS = [BODY, TAILM, HEAD, LIMB];
const BASE_EMISSIVE = new Map<THREE.MeshStandardMaterial, THREE.Color>([...SHELL_MATS, BONE, WING, CLAW, STING].map((m) => [m, m.emissive.clone()]));
const SHOCK = new THREE.Color(0xbfe8ff);

// ---------- geometry
/** a curved tapering talon/spine along +Y curling toward +X by `curl` radians (outward winding) */
function talonGeo(len: number, r0: number, curl: number, flat = 0.75): THREE.BufferGeometry {
  const g = surface(10, 30, (u, v, out) => {
    const a = curl * v, k = Math.abs(curl) < 1e-3 ? 1e-3 : curl, cx = (len * (1 - Math.cos(a))) / k, cy = (len * Math.sin(a)) / k;
    const th = -u * Math.PI * 2, r = r0 * Math.pow(1 - v, 0.8) + 0.0003, c = Math.cos(th) * r;
    out.set(cx + Math.cos(a) * c, cy - Math.sin(a) * c, Math.sin(th) * r * flat);
  });
  g.computeVertexNormals(); return g;
}
/** a tapered limb segment along +Y */
function limbGeo(len: number, r0: number, r1: number, bulge = 0): THREE.BufferGeometry {
  const g = surface(14, 16, (u, t, out) => {
    const th = -u * Math.PI * 2, cap = Math.min(1, Math.sqrt(Math.min(t, 1 - t) / 0.08) * 0.6 + 0.4), r = (r0 + (r1 - r0) * t + bulge * Math.sin(Math.PI * t)) * cap;
    out.set(Math.cos(th) * r, t * len, Math.sin(th) * r * 0.85);
  });
  g.computeVertexNormals(); return g;
}
const kf = (keys: Array<[number, number]>, t: number) => { for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [a, va] = keys[i - 1], [b, vb] = keys[i]; const k = (t - a) / (b - a), s = k * k * (3 - 2 * k); return va + (vb - va) * s; } return keys[keys.length - 1][1]; };
/** the skull: short, wedge-shaped, with a low crest; local −Z forward, origin at the neck joint */
const SKULL_L = 0.09;
const skullW = (t: number) => kf([[0, 0.016], [0.15, 0.024], [0.42, 0.021], [0.72, 0.012], [1, 0.004]], t);
const skullH = (t: number) => kf([[0, 0.015], [0.2, 0.02], [0.45, 0.016], [0.8, 0.009], [1, 0.003]], t);
function skullGeo(): THREE.BufferGeometry {
  const g = surface(36, 36, (u, t, out) => {
    const th = -u * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), w = skullW(t), h = skullH(t), top = s > 0;
    let y = top ? h * Math.pow(s, 0.6) : -0.01 * Math.pow(-s, 0.8) * kf([[0, 0.9], [0.5, 0.8], [1, 0.35]], t);
    if (top) y += 0.003 * Math.exp(-((c / 0.12) ** 2)) * smooth(0.05, 0.3, t);
    out.set(w * c * (top ? 1 : 0.92), y, 0.004 - t * SKULL_L);
  });
  g.computeVertexNormals(); return g;
}
function jawGeo(): THREE.BufferGeometry {
  const g = surface(24, 24, (u, t, out) => {
    const th = -u * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), w = skullW(0.08 + t * 0.9) * 0.86, h = kf([[0, 0.009], [0.6, 0.007], [1, 0.003]], t);
    out.set(w * c, s > 0 ? h * 0.25 * s : -h * Math.pow(-s, 0.7), -t * SKULL_L * 0.93);
  });
  g.computeVertexNormals(); return g;
}
/** the stinger: a double-edged blade curving down along +Z, broad at the root, tapering to a needle point */
function stingerGeo(len = 0.1, sweep = 1.25): THREE.BufferGeometry {
  const R = len / sweep;
  const g = surface(16, 36, (u, v, out) => {
    const a = sweep * v, cy = -R * (1 - Math.cos(a)), cz = R * Math.sin(a), Ny = Math.cos(a), Nz = Math.sin(a);
    const w = 0.017 * Math.pow(1 - v, 0.75) * (0.75 + 0.25 * smooth(0, 0.2, v)) + 0.0004 + 0.004 * Math.exp(-(((v - 0.12) / 0.08) ** 2));
    const th = -u * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), x = w * c, y = w * 0.42 * Math.sign(s) * Math.pow(Math.abs(s), 1.6);
    out.set(x, cy + Ny * y, cz + Nz * y);
  });
  g.computeVertexNormals(); return g;
}
/** a tube rebuilt every frame along a sampled curve, with an elliptical section (rx across, ry up) */
class Tube {
  readonly mesh: THREE.Mesh; private pos: THREE.BufferAttribute; private nrm: THREE.BufferAttribute;
  constructor(readonly n: number, private m: number, mat: THREE.Material) {
    m = this.m = seg(m, 5); // fewer sides at crowd detail (callers pick the ring count)
    for (let i = 0; i <= m; i++) { this.co.push(Math.cos((i / m) * Math.PI * 2)); this.si.push(Math.sin((i / m) * Math.PI * 2)); }
    const g = new THREE.BufferGeometry(), uv: number[] = [], idx: number[] = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= m; i++) uv.push(i / m, j / n);
    for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) { const a = j * (m + 1) + i, b = a + 1, c = a + m + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    this.pos = new THREE.BufferAttribute(new Float32Array((n + 1) * (m + 1) * 3), 3);
    this.nrm = new THREE.BufferAttribute(new Float32Array((n + 1) * (m + 1) * 3), 3);
    g.setAttribute('position', this.pos); g.setAttribute('normal', this.nrm); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true;
  }
  private T = V(0, 0, 0); private N = V(0, 0, 0); private B = V(0, 0, 0); private co: number[] = []; private si: number[] = [];
  /** the mirror image (x → -x) of `src` as set() would build it from mirrored points: a mirror reverses the turn of
   *  each ring, so vertex i takes src's vertex m - i */
  mirror(src: Tube) {
    const a = this.pos.array as Float32Array, na = this.nrm.array as Float32Array, sa = src.pos.array as Float32Array, sn = src.nrm.array as Float32Array, { n, m } = this;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= m; i++) {
      const d = (j * (m + 1) + i) * 3, s = (j * (m + 1) + m - i) * 3;
      a[d] = -sa[s]; a[d + 1] = sa[s + 1]; a[d + 2] = sa[s + 2]; na[d] = -sn[s]; na[d + 1] = sn[s + 1]; na[d + 2] = sn[s + 2];
    }
    this.pos.needsUpdate = true; this.nrm.needsUpdate = true;
  }
  set(pts: THREE.Vector3[], rx: (t: number) => number, ry: (t: number) => number, up: THREE.Vector3, capA = true, capB = true) {
    const a = this.pos.array as Float32Array, na = this.nrm.array as Float32Array, { n, m, T, N, B } = this; let k = 0;
    if (pts.length !== n + 1) { const src = pts; pts = []; for (let j = 0; j <= n; j++) pts.push(src[Math.round((j * (src.length - 1)) / n)]); }
    for (let j = 0; j <= n; j++) {
      T.copy(pts[Math.min(n, j + 1)]).sub(pts[Math.max(0, j - 1)]).normalize();
      N.copy(up).addScaledVector(T, -up.dot(T)).normalize(); B.crossVectors(T, N);
      const t = j / n, end = (j === 0 && capA) || (j === n && capB) ? 0.25 : 1, X = rx(t) * end, Y = ry(t) * end, p = pts[j];
      for (let i = 0; i <= m; i++) {
        const co = this.co[i], si = this.si[i], c = co * Y, s = si * X;
        // the section's own normal, worked out directly (much cheaper than averaging face normals every frame)
        let nx = N.x * co * X + B.x * si * Y, ny = N.y * co * X + B.y * si * Y, nz = N.z * co * X + B.z * si * Y; const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
        na[k] = nx; a[k++] = p.x + N.x * c + B.x * s; na[k] = ny; a[k++] = p.y + N.y * c + B.y * s; na[k] = nz; a[k++] = p.z + N.z * c + B.z * s;
      }
    }
    this.pos.needsUpdate = true; this.nrm.needsUpdate = true; // never culled (frustumCulled off), so no bounds to refresh
  }
}
/** n+1 evenly spaced points on a Catmull-Rom curve through `ctrl` */
// (a coarse arc-length table: the default 200 steps per curve, for every bone of every wing each frame, was the
// Glider's biggest CPU cost; a few steps per output point spaces them just as evenly to the eye)
/** BufferGeometry.computeVertexNormals for an indexed geometry, the same numbers without the per-vertex method calls
 *  (a Glider's membranes reshape every frame) */
function vertexNormals(g: THREE.BufferGeometry) {
  const pa = g.attributes.position as THREE.BufferAttribute; let na = g.attributes.normal as THREE.BufferAttribute | undefined;
  if (!g.index || pa.itemSize !== 3 || (pa as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || pa.normalized) { g.computeVertexNormals(); return; }
  if (!na || na.count !== pa.count) { na = new THREE.BufferAttribute(new Float32Array(pa.count * 3), 3); g.setAttribute('normal', na); }
  const P = pa.array as Float32Array, N = na.array as Float32Array, I = g.index.array as ArrayLike<number>, n = g.index.count;
  N.fill(0, 0, pa.count * 3);
  for (let i = 0; i < n; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
    const bx = P[b], by = P[b + 1], bz = P[b + 2], cbx = P[c] - bx, cby = P[c + 1] - by, cbz = P[c + 2] - bz, abx = P[a] - bx, aby = P[a + 1] - by, abz = P[a + 2] - bz;
    const x = cby * abz - cbz * aby, y = cbz * abx - cbx * abz, z = cbx * aby - cby * abx;
    N[a] += x; N[a + 1] += y; N[a + 2] += z; N[b] += x; N[b + 1] += y; N[b + 2] += z; N[c] += x; N[c + 1] += y; N[c + 2] += z;
  }
  for (let i = 0; i < pa.count * 3; i += 3) { const x = N[i], y = N[i + 1], z = N[i + 2], k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1); N[i] = x * k; N[i + 1] = y * k; N[i + 2] = z * k; }
  na.needsUpdate = true;
}
// Same numbers as THREE.CatmullRomCurve3(ctrl, false, 'centripetal').getSpacedPoints(n) with arcLengthDivisions
// max(12, 3n), worked out once per segment instead of once per sample (it was a fifth of a Glider's pose)
const CR = new Float64Array(64 * 12), LEN = new Float64Array(1024);
function crPoint(l: number, t: number, out: THREE.Vector3) {
  const p = (l - 1) * t; let i = Math.floor(p), w = p - i;
  if (w === 0 && i === l - 1) { i = l - 2; w = 1; }
  const o = i * 12, w2 = w * w, w3 = w2 * w;
  return out.set(CR[o] + CR[o + 1] * w + CR[o + 2] * w2 + CR[o + 3] * w3, CR[o + 4] + CR[o + 5] * w + CR[o + 6] * w2 + CR[o + 7] * w3, CR[o + 8] + CR[o + 9] * w + CR[o + 10] * w2 + CR[o + 11] * w3);
}
const _e0 = new THREE.Vector3(), _e3 = new THREE.Vector3(), _ca = new THREE.Vector3(), _cb = new THREE.Vector3();
const sampleCurve = (ctrl: THREE.Vector3[], n: number) => {
  const l = ctrl.length;
  if (l - 1 > 64 || Math.max(12, n * 3) >= LEN.length) { const c = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal'); c.arcLengthDivisions = Math.max(12, n * 3); return c.getSpacedPoints(n); }
  for (let i = 0; i < l - 1; i++) {
    const p0 = i > 0 ? ctrl[i - 1] : _e0.subVectors(ctrl[0], ctrl[1]).add(ctrl[0]), p1 = ctrl[i], p2 = ctrl[i + 1], p3 = i + 2 < l ? ctrl[i + 2] : _e3.subVectors(ctrl[l - 1], ctrl[l - 2]).add(ctrl[l - 1]);
    let dt0 = Math.pow(p0.distanceToSquared(p1), 0.25), dt1 = Math.pow(p1.distanceToSquared(p2), 0.25), dt2 = Math.pow(p2.distanceToSquared(p3), 0.25);
    if (dt1 < 1e-4) dt1 = 1.0; if (dt0 < 1e-4) dt0 = dt1; if (dt2 < 1e-4) dt2 = dt1;
    for (let a = 0; a < 3; a++) {
      const x0 = p0.getComponent(a), x1 = p1.getComponent(a), x2 = p2.getComponent(a), x3 = p3.getComponent(a);
      let t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1, t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;
      t1 *= dt1; t2 *= dt1;
      const o = i * 12 + a * 4; CR[o] = x1; CR[o + 1] = t1; CR[o + 2] = -3 * x1 + 3 * x2 - 2 * t1 - t2; CR[o + 3] = 2 * x1 - 2 * x2 + t1 + t2;
    }
  }
  const D = Math.max(12, n * 3); let sum = 0; LEN[0] = 0; crPoint(l, 0, _ca);
  for (let p = 1; p <= D; p++) { crPoint(l, p / D, _cb); sum += _cb.distanceTo(_ca); LEN[p] = sum; _ca.copy(_cb); }
  const out: THREE.Vector3[] = [], il = D + 1;
  for (let d = 0; d <= n; d++) {
    const target = (d / n) * LEN[il - 1]; let low = 0, high = il - 1, i = 0;
    while (low <= high) { i = Math.floor(low + (high - low) / 2); const c = LEN[i] - target; if (c < 0) low = i + 1; else if (c > 0) high = i - 1; else { high = i; break; } }
    i = high; let t: number;
    if (LEN[i] === target) t = i / (il - 1); else t = (i + (target - LEN[i]) / (LEN[i + 1] - LEN[i])) / (il - 1);
    out.push(crPoint(l, t, new THREE.Vector3()));
  }
  return out;
};

// ---------- rest layout (body-local: x right, y up, head toward −Z)
// neck + body tube from the neck joint (s = 0) to the hips (s = 1); the tail from the hips to its tip
const BODY_CTRL = [V(0, 0.07, -0.25), V(0, 0.06, -0.2), V(0, 0.032, -0.14), V(0, 0.012, -0.075), V(0, 0.004, 0.0), V(0, 0.0, 0.07), V(0, -0.002, 0.11)];
const BODY_N = 40;
const outerRx = (s: number) => kf([[0, 0.016], [0.3, 0.02], [0.42, 0.032], [0.6, 0.044], [0.78, 0.04], [1, 0.028]], s);
const outerRy = (s: number) => kf([[0, 0.016], [0.3, 0.019], [0.42, 0.028], [0.62, 0.038], [0.8, 0.032], [1, 0.025]], s);
// the armour pinches in round the chest, where ribs cage the glowing core
const pinch = (s: number) => 1 - 0.42 * smooth(0.5, 0.57, s) * smooth(0.84, 0.77, s);
const bodyRx = (s: number) => outerRx(s) * pinch(s), bodyRy = (s: number) => outerRy(s) * pinch(s);
const TAIL_LEN = 0.56, TAIL_CTRL_N = 7;
const tailBase = (s: number) => 0.026 * Math.pow(1 - s, 1.15) + 0.0022;
const TAIL_SEGS = 22;
/** segmented: each vertebra swells toward its back edge and steps in sharply to the next, so the outline is serrated */
const tailR = (s: number) => { const f = (s * TAIL_SEGS) % 1; return tailBase(s) * (0.84 + 0.34 * f ** 3 * smooth(1, 0.92, f)); };
const HIP = V(0.024, -0.012, 0.085), HOVER_Y = 0.85;
// wing skeleton in its plane (x outward from the shoulder, z toward the tail)
type P2 = [number, number];
const rot = (d: P2, a: number): P2 => [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a)];
function bow(A: P2, B: P2, k: number, t: number): P2 {
  const dx = B[0] - A[0], dz = B[1] - A[1], cx = (A[0] + B[0]) / 2 + dz * k, cz = (A[1] + B[1]) / 2 - dx * k, s = 1 - t;
  return [s * s * A[0] + 2 * s * t * cx + t * t * B[0], s * s * A[1] + 2 * s * t * cz + t * t * B[1]];
}
/** a wing: where it roots, its size, how far its beat lags the front pair, its fingers (length, angle in the plane),
 *  and where its inner membrane meets the flank (relative to the shoulder) */
interface WingDef { shoulder: THREE.Vector3; scale: number; phase: number; fingers: Array<{ len: number; a: number }>; attach: P2 }
const LH = 0.1, LF = 0.14, AH0 = 0.3, AF0 = -0.6, HUM_BOW = 0.14, FORE_BOW = 0.22, FBOW = [0.2, 0.22, 0.24];
const FINGERS = [{ len: 0.27, a: 0.42 }, { len: 0.29, a: 0.82 }, { len: 0.25, a: 1.2 }];
const WINGS: WingDef[] = [
  { shoulder: V(0.03, 0.026, -0.045), scale: 1, phase: 0, fingers: FINGERS, attach: [-0.014, 0.17] },
];
const NU0 = 9, NV0 = 9, NU30 = 12, SAMPLES = 44, CYCLE = 5.6;

interface WingRig {
  side: number; def: WingDef; root: THREE.Group; hum: Tube; fore: Tube; fing: Tube[];
  elbow: THREE.Mesh; wrist: THREE.Mesh; knuck: THREE.Mesh[]; thumb: THREE.Mesh; tips: THREE.Mesh[]; spurs: THREE.Mesh[]; elbowSpur: THREE.Mesh;
  mem: THREE.Mesh; mat: THREE.MeshPhysicalMaterial; tears: THREE.Vector4[]; tearN: { value: number };
  torn: boolean; pos: THREE.Vector3; vel: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; rest: boolean;
  bufs?: THREE.Vector3[][];
}
/** shoulder elevation, tip elevation (the tips lag the shoulder), wrist fold, fore/aft sweep, finger spread, membrane billow */
interface WingPose { eS: number; eT: number; fold: number; sweep: number; spread: number; billow: number }
interface Leg { side: number; thigh: THREE.Mesh; shin: THREE.Mesh; toes: THREE.Mesh[] }
interface Spike { m: THREE.Mesh; s: number; tail: boolean; side?: number }

export class Glider implements Alien {
  readonly name = 'Shriekwing'; readonly flying = true;
  readonly centre = new THREE.Vector3(); readonly gibCentre = new THREE.Vector3();
  readonly glow = new THREE.PointLight(0x4aa0ff, 0.6, 1.4, 2);
  private body = new THREE.Group(); private bodyTube: Tube; private tailRoot = new THREE.Group(); private tailTube: Tube;
  private head = new THREE.Group(); private jaw = new THREE.Group(); private stinger = new THREE.Group();
  private spikes: Spike[] = []; private legs: Leg[] = [];
  private wings: WingRig[] = [];
  private ichor: Ichor;
  private dead = false; private deadT = 0; private lift = 0; private kills = 0; private onBack = false; private landed = false;
  private pos = new THREE.Vector3(); private vel = new THREE.Vector3(); private q = new THREE.Quaternion(); private spin = new THREE.Vector3();
  // hit springs: positional knock and a roll/pitch tumble; lightning lock and the drop it causes
  private kp = new THREE.Vector3(); private kv = new THREE.Vector3(); private roll = 0; private rollV = 0; private pitch = 0; private pitchV = 0;
  private tense = 0; private sink = 0; private sinkV = 0; private flash = 0; private flinch = 0;
  private all: THREE.Object3D[] = [];
  /** the tail cut free by a heavy hit, falling on its own */
  private tailOff = false; private tailP = new THREE.Vector3(); private tailV = new THREE.Vector3(); private tailQ = new THREE.Quaternion(); private tailW = new THREE.Vector3();
  private spasms = new Spasms(); private spasmR = rng(1); private jolt = 0;
  private flightVel = new THREE.Vector3(); private lastPos = new THREE.Vector3(); private seeded = false;
  private bodyPts: THREE.Vector3[] = []; private tailPts: THREE.Vector3[] = [];
  /** test page: hold this heading (radians, 0 = head toward −Z) instead of following the road */
  faceYaw: number | null = null;
  /** in a crowd at game zoom: while it simply flies, its tubes and wing membranes are reshaped every other frame
   *  (staggered by `crowdPhase`) and only carried along between; the flight path itself still moves every frame */
  crowd = false; crowdPhase = 0;

  /** samples along each wing bone (fewer at crowd detail) */
  private readonly S = seg(SAMPLES, 10);
  // membrane grid (per panel): fewer rows and columns at crowd detail
  private readonly NU = seg(NU0, 5); private readonly NV = seg(NV0, 5); private readonly NU3 = seg(NU30, 6);
  /** where along its path it is, set by the game each frame (world units); null: it walks on its own clock */
  drive: number | null = null;
  constructor(private env: AlienEnv, private sAt: number) {
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; p.add(o); return o; };
    env.scene.add(this.body, this.tailRoot); this.all.push(this.body, this.tailRoot);
    this.bodyTube = new Tube(seg(BODY_N, 14), 18, BODY); this.body.add(this.bodyTube.mesh);
    this.tailTube = new Tube(seg(TAIL_SEGS * 8, 44), 12, TAILM); this.tailRoot.add(this.tailTube.mesh);

    // ---- the glowing core inside the chest, caged by ribs open at the belly
    const rest = sampleCurve(BODY_CTRL, BODY_N);
    const core = mesh(new THREE.SphereGeometry(1, 24, 16), CORE, this.body, false); core.scale.set(0.03, 0.025, 0.07);
    core.position.copy(rest[Math.round(0.67 * BODY_N)]);
    for (let k = 0; k < 6; k++) {
      const s = 0.55 + k * 0.05, j = Math.round(s * BODY_N), p = rest[j], T = rest[j + 1].clone().sub(rest[j - 1]).normalize();
      const rib = mesh(new THREE.TorusGeometry(1, 0.1, 8, 36, Math.PI * 2 * 0.8), BODY, this.body);
      rib.scale.set(outerRx(s) * 0.98, outerRy(s) * 0.98, outerRx(s)); rib.position.copy(p);
      rib.quaternion.setFromUnitVectors(V(0, 0, 1), T); rib.rotateZ(-Math.PI * 0.3);
    }

    // ---- head: skull, hinged jaw over a lit maw, teeth, compound eyes, forward cheek spines and barbs
    this.body.add(this.head); this.head.scale.setScalar(1.3);
    mesh(skullGeo(), HEAD, this.head);
    this.jaw.position.set(0, -0.006, -0.004); this.head.add(this.jaw); mesh(jawGeo(), HEAD, this.jaw);
    const maw = mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), MAW, this.head, false); maw.scale.set(0.022, 1, 0.07); maw.position.set(0, -0.0075, -0.045);
    for (let k = 0; k < 3; k++) { const b = mesh(talonGeo(0.014 - k * 0.003, 0.0025, 0.5), CLAW, this.head); orient(b, V(0, skullH(0.2 + k * 0.15) + 0.002, -0.015 - k * 0.014), V(0, 1, 0.8), V(0, 0, 1)); }
    for (const s of [-1, 1]) {
      for (let k = 0; k < 6; k++) { const t = 0.3 + k * 0.1, tooth = mesh(new THREE.ConeGeometry(0.0015, 0.006 - k * 0.0004, 5).rotateX(Math.PI), TOOTH, this.head, false); tooth.position.set(s * skullW(t) * 0.82, -0.0105, 0.004 - t * SKULL_L); }
      // big compound eyes set into the sides of the head
      const eye = mesh(new THREE.SphereGeometry(1, 28, 18), EYE, this.head, false); eye.scale.set(0.0085, 0.0075, 0.015); eye.position.set(s * 0.0165, 0.0075, -0.03);
      // spines thrust forward from the cheekbones, curving in like tusks, and a shorter pair above them
      const c1 = mesh(talonGeo(0.075, 0.0045, 0.7), CLAW, this.head); orient(c1, V(s * 0.022, -0.006, -0.036), V(s * 0.35, -0.12, -1), V(-s, 0, 0));
      const c2 = mesh(talonGeo(0.045, 0.0033, 0.6), CLAW, this.head); orient(c2, V(s * 0.02, 0.004, -0.044), V(s * 0.45, 0.25, -1), V(-s, 0, 0));
      // barbs swept back behind the eyes
      for (let k = 0; k < 2; k++) { const b = mesh(talonGeo(0.028 - k * 0.008, 0.0032, 0.5), CLAW, this.head); orient(b, V(s * 0.018, 0.012 - k * 0.012, -0.012), V(s * 0.6, 0.35 - k * 0.4, 1), V(0, -1, 0)); }
    }
    // ---- dorsal spines: neck and back on the body tube, the rest along the tail
    for (let i = 0; i < 12; i++) { const s = 0.04 + i * 0.075, big = s > 0.35 && s < 0.8; this.spikes.push({ m: mesh(talonGeo(big ? 0.036 : 0.024, big ? 0.0052 : 0.0038, 0.55), CLAW, this.body), s, tail: false }); }
    for (let i = 0; i < 17; i++) { const s = 0.02 + i * 0.05; this.spikes.push({ m: mesh(talonGeo(0.03 * (1 - s * 0.75), 0.0045 * (1 - s * 0.6), 0.5), CLAW, this.tailRoot), s, tail: true }); }
    // ---- barbs jutting out of the tail's flanks and hooking back, like the fingertip claws, shorter toward the tip
    for (let i = 0; i < 11; i++) for (const side of [-1, 1]) { const s = 0.08 + i * 0.075, k = (1 - s * 0.55) * (i % 2 ? 0.6 : 1); this.spikes.push({ m: mesh(talonGeo(0.062 * k, 0.0065 * k, 1.3), CLAW, this.tailRoot), s, tail: true, side }); }
    // ---- curved metal stinger with two pairs of recurved barbs at its root
    this.tailRoot.add(this.stinger);
    mesh(stingerGeo(), STING, this.stinger);
    for (const s of [-1, 1]) for (let k = 0; k < 2; k++) { const b = mesh(talonGeo(0.03 - k * 0.008, 0.0036, 0.9), STING, this.stinger); orient(b, V(s * 0.012, -0.002 - k * 0.004, 0.008 + k * 0.016), V(s * 0.8, 0.15, -0.55), V(0, 0, -1)); }
    // ---- hind legs, tucked back under the tail root
    for (const s of [-1, 1]) {
      const thigh = mesh(limbGeo(0.06, 0.012, 0.008, 0.004), LIMB, this.body), shin = mesh(limbGeo(0.055, 0.0075, 0.005), LIMB, this.body);
      const toes = [0, 1, 2, 3].map((k) => mesh(talonGeo(k === 3 ? 0.022 : 0.035, 0.0036, 1.2), CLAW, this.body));
      this.legs.push({ side: s, thigh, shin, toes });
    }
    // ---- wings: one pair, rooted along the flank from the shoulders back to the tail root
    const knobG = new THREE.SphereGeometry(1, 14, 10);
    for (const def of WINGS) for (const s of [-1, 1]) {
      const root = new THREE.Group(); env.scene.add(root); this.all.push(root);
      const memGeo = new THREE.BufferGeometry(), nVerts = 2 * (this.NU + 1) * (this.NV + 1) + (this.NU3 + 1) * (this.NV + 1);
      memGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nVerts * 3), 3));
      const uv: number[] = [], idx: number[] = [];
      const panel = (base: number, nu: number, u0: number, u1: number) => {
        for (let j = 0; j <= this.NV; j++) for (let i = 0; i <= nu; i++) uv.push(u0 + (u1 - u0) * (i / nu), j / this.NV);
        for (let j = 0; j < this.NV; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      };
      for (let p = 0; p < 2; p++) panel(p * (this.NU + 1) * (this.NV + 1), this.NU, BONE_U[p], BONE_U[p + 1]);
      panel(2 * (this.NU + 1) * (this.NV + 1), this.NU3, BONE_U[2], BONE_U[3]);
      memGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); memGeo.setIndex(idx);
      const tears = Array.from({ length: MAX_TEARS }, () => new THREE.Vector4()), tearN = { value: 0 }, mat = WING.clone();
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uTear: { value: tears }, uTearN: tearN });
        sh.fragmentShader = `uniform vec4 uTear[${MAX_TEARS}];\nuniform int uTearN;\n` + sh.fragmentShader
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  // w: heat, positive for the violet weapons (laser, railgun), negative for fire, 0 for a cold ragged round
  float tearRim = 0.0, tearHeat = 0.0;
  for (int i = 0; i < ${MAX_TEARS}; i++) {
    if (i >= uTearN) break;
    vec2 d = vMapUv - uTear[i].xy; float a = atan(d.y, d.x);
    float r = uTear[i].z * (1.0 + 0.22 * sin(a * 5.0 + uTear[i].x * 40.0) + 0.12 * sin(a * 11.0 + uTear[i].y * 70.0));
    float dist = length(d);
    if (dist < r) discard;
    float k = 1.0 - smoothstep(r, r * 1.45, dist); if (k > tearRim) { tearRim = k; tearHeat = uTear[i].w; }
  }`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  diffuseColor.rgb *= 1.0 - 0.75 * tearRim;
  float tearH = abs(tearHeat);
  vec3 tearHot = (tearHeat > 0.0 ? mix(vec3(0.95, 0.05, 0.57), vec3(2.6, 0.55, 1.78), smoothstep(0.55, 1.0, tearH)) : mix(vec3(1.1, 0.25, 0.04), vec3(3.2, 1.3, 0.3), smoothstep(0.55, 1.0, tearH))) * smoothstep(0.02, 0.45, tearH);
  totalEmissiveRadiance = mix(totalEmissiveRadiance * (1.0 - 0.6 * tearRim), tearHot * 1.4, smoothstep(0.5, 1.0, tearRim) * step(0.01, tearH));`);
      };
      mat.customProgramCacheKey = () => 'gliderwing4';
      const mem = new THREE.Mesh(memGeo, mat); mem.castShadow = true; mem.receiveShadow = true; mem.frustumCulled = false; mem.renderOrder = 1; root.add(mem);
      const tube = () => { const t = new Tube(this.S, 12, BONE); root.add(t.mesh); return t; };
      const k = def.scale, knob = (r: number) => { const o = mesh(knobG, BONE, root); o.scale.set(r * k, r * 0.85 * k, r * k); return o; };
      this.wings.push({
        side: s, def, root, hum: tube(), fore: tube(), fing: def.fingers.map(() => tube()),
        elbow: knob(0.014), wrist: knob(0.012), knuck: def.fingers.map(() => knob(0.0062)),
        thumb: mesh(talonGeo(0.075 * k, 0.0075 * k, 1.9), CLAW, root),
        spurs: [0, 1, 2, 3].map((i) => mesh(talonGeo((0.034 - i * 0.005) * k, 0.0038 * k, 1.2), CLAW, root)),
        elbowSpur: mesh(talonGeo(0.085 * k, 0.0075 * k, 0.6), CLAW, root),
        tips: def.fingers.map((_, i) => mesh(talonGeo((0.032 - i * 0.004) * k, 0.0032 * k, 0.7), CLAW, root)),
        mem, mat, tears, tearN, torn: false, pos: V(0, 0, 0), vel: V(0, 0, 0), q: new THREE.Quaternion(), spin: V(0, 0, 0), rest: false,
      });
    }
    this.ichor = new Ichor(env, new THREE.MeshStandardMaterial({ color: 0x143c9a, roughness: 0.2, emissive: 0x0a2c88 }), 0x0a1c5a);
    env.scene.add(this.glow);
  }
  get isGibbed() { return this.dead; }
  get partCount() { let n = 0; for (const o of this.all) o.traverse((c) => { if ((c as THREE.Mesh).isMesh) n++; }); return n; }

  /** rip a hole in a wing's membrane: rounds leave ragged dark holes; the laser and the railgun burn violet holes and
   *  fire orange ones (heat 0-1 fades to a cauterized edge). Holes live in membrane uv space, so they move with the wing */
  tear(R: () => number, kind: Weapon, n: number) {
    const heat = kind === 'rail' ? 1 : kind === 'laser' ? 0.85 : kind === 'fire' || kind === 'fireball' ? -0.6 : 0;
    for (let i = 0; i < n; i++) {
      const w = this.wings[Math.floor(R() * this.wings.length)], r = kind === 'kinetic' ? 0.035 + R() * 0.03 : 0.06 + R() * 0.04;
      if (w.tearN.value >= MAX_TEARS) w.tears.copyWithin(0, 1), w.tearN.value--;
      w.tears[w.tearN.value++].set(0.04 + R() * 0.92, 0.2 + R() * 0.7, r, heat);
    }
  }
  hit(from: THREE.Vector3, power = 1, kind: Weapon = 'kinetic') {
    if (this.dead) return;
    const R = rng(77 + this.kills * 5 + Math.floor(this.pos.x * 100)), dir = this.centre.clone().sub(from).normalize();
    if (kind !== 'lightning') this.tear(R, kind, kind === 'kinetic' ? 1 + Math.floor(R() * 2) : 1);
    if (kind === 'lightning') { this.tense = Math.min(1.3, this.tense + 1.1 * power); this.flash = 0.6; return; }
    // kinetic: knocked off its line and set rolling; the wings flinch
    this.kv.addScaledVector(dir, 1.1 * power).y += (R() - 0.3) * 0.6 * power;
    this.rollV += (R() < 0.5 ? -1 : 1) * (6 + R() * 4) * power; this.pitchV += (R() - 0.5) * 5 * power; this.flinch = 1;
    this.flash = 1; this.ichor.spray(this.centre, dir, 8, 1, 3);
  }
  gib(from: THREE.Vector3, kind: Weapon = 'kinetic', level = 1) {
    if (this.dead) return;
    const R = rng(311 + 41 * this.kills++), dir = this.centre.clone().sub(from).normalize(), style = gibStyle(kind);
    if (style !== 'intact') this.tear(R, kind, style === 'dramatic' ? 5 : 3);
    this.dead = true; this.deadT = 0; this.landed = false; this.gibCentre.copy(this.pos);
    const shove = kind === 'lightning' ? 0.3 : kind === 'laser' ? 0.4 : 1.0;
    this.vel.copy(this.flightVel).addScaledVector(dir, shove); this.vel.y += kind === 'lightning' ? 0 : 0.5 * shove;
    this.spin.set((R() - 0.5) * 6, (R() - 0.5) * 4, (R() - 0.5) * 9);
    if (kind === 'lightning') { // rigid, spirals down, and keeps jerking after it lands
      this.tense = 1 + 0.15 * level; this.spin.set(0, (R() < 0.5 ? -1 : 1) * 5, (R() - 0.5) * 2);
      this.spasmR = rng(911 + this.kills * 23); this.spasms.start(level, this.spasmR);
    }
    this.onBack = R() < 0.3;
    // electrocuted: it falls whole. Rounds usually tear a wing away. A heavy hit cuts off the wings and the tail
    const tear = style === 'intact' ? [] : style === 'dramatic' ? this.wings.filter(() => R() < 0.8) : R() < 0.7 ? [this.wings[Math.floor(R() * this.wings.length)]] : [];
    const fling = style === 'dramatic' ? (kind === 'laser' ? 0.9 : 1.4) : 1;
    for (const w of tear) {
      w.torn = true; w.rest = false;
      w.pos.copy(this.pos); w.q.copy(this.q); w.vel.copy(this.vel).addScaledVector(V(w.side, 0.4, 0).applyQuaternion(this.q), 0.6 * fling);
      w.spin.set((R() - 0.5) * 4, (R() - 0.5) * 3, w.side * (5 + R() * 5));
      this.ichor.spray(this.centre, V(w.side, 0, 0).applyQuaternion(this.q), 10, 0.9, 5);
    }
    if (style === 'dramatic') {
      this.tailOff = true; this.tailP.copy(this.tailRoot.position); this.tailQ.copy(this.tailRoot.quaternion);
      this.tailV.copy(this.vel).addScaledVector(V(0, 0.3, 1).applyQuaternion(this.q), 0.5 * fling);
      this.tailW.set((R() - 0.5) * 8, (R() - 0.5) * 5, (R() - 0.5) * 6);
      this.ichor.spray(V(0, 0, HIP.z).applyMatrix4(rigM(this.env, this.body.matrixWorld)), V(0, 0, 1).applyQuaternion(this.q), 10, 0.9, 17);
    }
    this.flash = 1.2; this.ichor.spray(this.centre, dir, style === 'intact' ? 5 : style === 'dramatic' ? 22 : 14, 1.1, 9);
  }
  rebuild() {
    this.dead = false; this.landed = false; this.lift = 0; this.tense = 0; this.sink = this.sinkV = 0; this.kp.set(0, 0, 0); this.kv.set(0, 0, 0);
    this.roll = this.rollV = this.pitch = this.pitchV = 0; this.seeded = false;
    for (const w of this.wings) { w.torn = false; w.tearN.value = 0; }
    this.tailOff = false; this.spasms.stop(); this.jolt = 0;
    this.ichor.clear();
  }

  step(dt: number) {
    this.kv.addScaledVector(this.kp, -30 * dt).multiplyScalar(Math.exp(-4 * dt)); this.kp.addScaledVector(this.kv, dt);
    this.rollV += -40 * this.roll * dt; this.rollV *= Math.exp(-3.5 * dt); this.roll += this.rollV * dt;
    this.pitchV += -40 * this.pitch * dt; this.pitchV *= Math.exp(-4 * dt); this.pitch += this.pitchV * dt;
    this.flash = Math.max(0, this.flash - dt * 4); this.flinch = Math.max(0, this.flinch - dt * 2.5);
    if (!this.dead) {
      if (this.tense > 0.15) this.sinkV -= 2.6 * dt; else this.sinkV += (-this.sink * 9 - this.sinkV * 4) * dt;
      this.sink = Math.max(-0.55, this.sink + this.sinkV * dt); if (this.sink <= -0.55) this.sinkV = 0;
    }
    for (const w of this.wings) for (let i = 0; i < w.tearN.value; i++) { const h = w.tears[i].w; w.tears[i].w = Math.sign(h) * Math.max(0, Math.abs(h) - dt * 0.17); }
    this.tense = Math.max(0, this.tense - dt * (this.dead ? 0.9 : 2.2)); this.jolt = Math.max(0, this.jolt - dt * 5);
    if (this.dead) {
      this.deadT += dt; if (!this.landed) this.gibCentre.copy(this.pos);
      this.lift = Math.max(0, this.lift - dt * 0.03);
      this.fall(dt, this.pos, this.vel, this.q, this.spin, 0.03 + this.lift, 1.2, (hard) => {
        if (!this.landed) { this.landed = true; this.gibCentre.copy(this.pos); this.ichor.spray(this.pos, V(0, 0, 0), hard ? 16 : 8, 0.7, 13); this.ichor.pool(this.pos, 0.3); }
      }, this.onBack);
      if (this.tailOff) this.fall(dt, this.tailP, this.tailV, this.tailQ, this.tailW, 0.012, 1.5, () => undefined, false);
      const j = this.spasms.step(dt), R = this.spasmR;
      if (j) { this.tense = Math.max(this.tense, 0.4 + j * 0.6); this.flash = Math.max(this.flash, 0.3 * j); this.jolt = j; this.spin.x += (R() - 0.5) * 5 * j; this.spin.z += (R() - 0.5) * 6 * j; if (this.landed) this.vel.y += 0.3 * j; }
      for (const w of this.wings) if (w.torn && !w.rest) this.fall(dt, w.pos, w.vel, w.q, w.spin, 0.012, 5, () => undefined, false, true);
      if (!this.landed && this.deadT % 0.08 < dt) this.ichor.spray(this.pos, V(0, -1, 0), 1, 0.3, Math.floor(this.deadT * 100));
    }
    this.ichor.step(dt);
  }
  private fall(dt: number, p: THREE.Vector3, v: THREE.Vector3, q: THREE.Quaternion, w: THREE.Vector3, rest: number, drag: number, onLand: (hard: boolean) => void, back: boolean, leaf = false) {
    const gy = this.env.ground(p.x, p.z) + rest, air = p.y > gy + 0.002;
    if (air) {
      v.y -= 6.5 * dt; v.multiplyScalar(Math.exp(-drag * dt));
      if (leaf) { v.x += Math.sin(this.deadT * 9 + p.z * 20) * 0.9 * dt; v.z += Math.cos(this.deadT * 7) * 0.9 * dt; v.y = Math.max(v.y, -0.55); }
    }
    p.addScaledVector(v, dt);
    if (p.y < gy) { const hard = v.y < -1.2; p.y = gy; if (v.y < 0) v.y = -v.y * 0.2; v.x *= 0.5; v.z *= 0.5; w.multiplyScalar(0.45); onLand(hard); }
    const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(w.x * dt, w.y * dt, w.z * dt)); q.multiply(dq).normalize();
    if (!air || p.y <= gy + 0.01) {
      const up = V(0, 1, 0).applyQuaternion(q), want = back ? V(0, -1, 0) : V(0, 1, 0);
      const corr = new THREE.Quaternion().setFromUnitVectors(up, want), target = corr.multiply(q);
      q.slerp(target, Math.min(1, dt * 5)); w.multiplyScalar(Math.exp(-6 * dt)); v.multiplyScalar(Math.exp(-5 * dt));
    }
  }

  // ---------- flight
  /** how hard it is beating (0 = gliding) and the warped beat phase: bursts of about five slow beats, then a glide */
  private beat(t: number) {
    const c = ((t % CYCLE) + CYCLE) % CYCLE, climb = Math.min(1, Math.max(0, -this.sink * 2.5));
    const b = Math.min(1, smooth(0, 0.6, c) * smooth(3.9, 3.2, c) + climb);
    const f = 1.35 + climb * 0.9, phi = t * f * Math.PI * 2;
    return { b, c, phi };
  }
  /** pose for a wing whose beat lags the front pair by `lag` radians */
  private wingPose(t: number, mode: string, lag: number): WingPose {
    if (mode === 'still') return { eS: 0.1, eT: 0.2, fold: 0, sweep: 0, spread: 1, billow: 0.012 };
    const { b, phi } = this.beat(t), p = phi - lag, psi = p + 0.3 * Math.sin(p); // the downstroke (ψ from π/2 to 3π/2) takes longer than the recovery
    const up = Math.max(0, Math.cos(psi)) ** 1.3; // cos ψ > 0 while the wing rises
    return {
      eS: 0.08 + b * (0.62 * Math.sin(psi) + 0.08 * Math.sin(2 * psi)) + (1 - b) * 0.02 * Math.sin(t * 1.3 - lag),
      eT: 0.16 + b * 0.75 * Math.sin(psi - 0.85) + (1 - b) * 0.03 * Math.sin(t * 1.3 - 0.6 - lag),
      fold: b * 0.6 * up, sweep: b * 0.16 * Math.cos(psi), spread: 1 - b * 0.4 * up,
      billow: b * -0.03 * Math.cos(psi) + (1 - b) * 0.016,
    };
  }
  private wingPoints(side: number, def: WingDef, P: WingPose) {
    const k = def.scale, a1 = AH0 + P.sweep * 0.5 + P.fold * 0.35, E: P2 = [Math.cos(a1) * LH * k, Math.sin(a1) * LH * k];
    const a2 = AF0 + P.sweep * 0.4 + P.fold * 1.15, W: P2 = [E[0] + Math.cos(a2) * LF * k, E[1] + Math.sin(a2) * LF * k];
    const mid = def.fingers[1].a - AF0;
    const F: P2[] = def.fingers.map((f) => { const a = a2 + mid + (f.a - AF0 - mid) * P.spread - P.fold * 0.75; return [W[0] + Math.cos(a) * f.len * k, W[1] + Math.sin(a) * f.len * k]; });
    const span = 0.55 * k, bend = P.eT - P.eS, sh = def.shoulder;
    // elevation rises along the span: the shoulder sets it and the tip lags behind (a wave travelling out the wing)
    const to3i = (x: number, z: number, extra: number, out: THREE.Vector3) => {
      const xx = Math.max(0, x), q = Math.min(1, xx / span), e = P.eS + bend * q * q * (3 - 2 * q), m = (P.eS + e) / 2;
      return out.set(side * (sh.x + xx * Math.cos(m) + Math.min(0, x)), sh.y + xx * Math.sin(m) + extra, sh.z + z);
    };
    const to3 = (x: number, z: number, extra = 0) => to3i(x, z, extra, new THREE.Vector3());
    /** to3 written straight into a position array (no Vector3 per membrane vertex) */
    const put3 = (arr: Float32Array, n: number, x: number, z: number, extra: number) => {
      const xx = Math.max(0, x), q = Math.min(1, xx / span), e = P.eS + bend * q * q * (3 - 2 * q), m = (P.eS + e) / 2;
      arr[n] = side * (sh.x + xx * Math.cos(m) + Math.min(0, x)); arr[n + 1] = sh.y + xx * Math.sin(m) + extra; arr[n + 2] = sh.z + z;
    };
    return { E, W, F, to3, to3i, put3 };
  }
  /** `twin`: the other wing of the pair, already posed this frame with the same pose: its bones and membrane are
   *  copied across the body's mid-plane instead of worked out again (the shapes are exact mirror images) */
  private poseWing(w: WingRig, P: WingPose, twin?: WingRig) {
    const def = w.def, k = def.scale, { E, W, F, to3, to3i, put3 } = this.wingPoints(w.side, def, P), S: P2 = [0, 0];
    const hum = (t: number) => bow(S, E, HUM_BOW, t), fore = (t: number) => bow(E, W, FORE_BOW, t);
    const fing = F.map((f, i) => (t: number) => bow(W, f, FBOW[i], t));
    const up = V(-w.side * Math.sin(P.eS), Math.cos(P.eS), 0);
    const NS = this.S, bufs = (w.bufs ??= Array.from({ length: 2 + def.fingers.length }, () => Array.from({ length: NS + 1 }, () => new THREE.Vector3())));
    // each bone's centreline into its own reused points (the tubes copy them out)
    const pts = (c: (t: number) => P2, lift: number, b: number) => { const out = bufs[b]; for (let j = 0; j <= NS; j++) { const p = c(j / NS); to3i(p[0], p[1], lift, out[j]); } return out; };
    const p3 = (p: P2, lift = 0.004) => to3(p[0], p[1], lift);
    const knuckle = (t: number, at: number, a: number) => a * Math.exp(-(((t - at) / 0.04) ** 2));
    // the bones are ribbed like a spine: a ridge every few millimetres, sharp on the side toward the tip
    const rib = (t: number, n: number) => { const f = (t * n) % 1; return 1 + 0.2 * f ** 3 * smooth(1, 0.85, f); };
    if (twin) { w.hum.mirror(twin.hum); w.fore.mirror(twin.fore); w.fing.forEach((f, i) => f.mirror(twin.fing[i])); }
    else {
    w.hum.set(pts(hum, 0.002, 0), (t) => (0.015 - t * 0.004 + 0.005 * Math.sin(Math.PI * Math.min(1, t * 1.6))) * k * rib(t, 7), (t) => (0.012 - t * 0.003) * k * rib(t, 7), up);
    w.fore.set(pts(fore, 0.004, 1), (t) => (0.0105 - t * 0.003 + knuckle(t, 0.05, 0.003)) * k * rib(t, 10), (t) => (0.0095 - t * 0.0025) * k * rib(t, 10), up);
    fing.forEach((c, i) => { const r = (t: number) => ((0.0062 - i * 0.0005) * (1 - t * 0.6) + knuckle(t, 0.38, 0.0016) + knuckle(t, 0.7, 0.001)) * k * rib(t, 16); w.fing[i].set(pts(c, 0.004, 2 + i), r, r, up); });
    }
    w.elbow.position.copy(p3(E, 0.003)); w.wrist.position.copy(p3(W, 0.005));
    fing.forEach((c, i) => w.knuck[i].position.copy(p3(c(0.38), 0.005)));
    const d3 = (p: P2, d: P2) => { const e = 0.01, a = to3(p[0], p[1]), b = to3(p[0] + d[0] * e, p[1] + d[1] * e); return b.sub(a).normalize(); };
    const tangent = (c: (t: number) => P2, t: number): P2 => { const a = c(t - 0.02), b = c(t); const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    // fingertip claws carry on along the finger and hook back; the thumb claw at the wrist points forward and hooks down
    fing.forEach((c, i) => { const d = tangent(c, 1), at = c(1); orient(w.tips[i], p3(at), d3(at, d), d3(at, rot(d, Math.PI / 2))); });
    const td = rot(tangent(fore, 1), -0.9);
    orient(w.thumb, p3(W, 0.008), d3(W, td).add(V(0, 0.25, 0)).normalize(), V(0, -1, 0));
    // hooks along the leading edge of the forearm, reaching forward and curling back toward the body
    w.spurs.forEach((sp, i) => { const t = 0.2 + i * 0.2, at = fore(t), d = tangent(fore, t); orient(sp, p3(at, 0.008), d3(at, rot(d, -1.2)).add(V(0, 0.3, 0)).normalize(), d3(at, d)); });
    // a long spike raking back and up off the elbow
    orient(w.elbowSpur, p3(E, 0.012), d3(E, [0.25, 1]).add(V(0, 0.9, 0)).normalize(), V(0, 0, -1));
    // membrane: Coons patches between the curved bones; two panels fan between the fingers, the third runs from the
    // arm back between the last finger and the flank
    const attr = w.mem.geometry.attributes.position as THREE.BufferAttribute, arr = attr.array as Float32Array;
    if (twin) { mirrorMembrane(twin.mem.geometry, w.mem.geometry); return; }
    let n = 0;
    const scallop = (A: P2, B: P2, toward: P2, depth: number, u: number): P2 => {
      const sc = Math.sin(Math.PI * u) ** 0.85 * depth, ex = A[0] + (B[0] - A[0]) * u, ez = A[1] + (B[1] - A[1]) * u;
      return [ex + (toward[0] - ex) * sc, ez + (toward[1] - ez) * sc];
    };
    const coons = (c0: (u: number) => P2, c1: (u: number) => P2, d0: (v: number) => P2, d1: (v: number) => P2, nu: number, lift: number) => {
      const p00 = c0(0), p10 = c0(1), p01 = c1(0), p11 = c1(1);
      // each edge curve once per column / row, not once per vertex
      const A = Array.from({ length: nu + 1 }, (_, i) => c0(i / nu)), B = Array.from({ length: nu + 1 }, (_, i) => c1(i / nu));
      const Lv = Array.from({ length: this.NV + 1 }, (_, j) => d0(j / this.NV)), Rv = Array.from({ length: this.NV + 1 }, (_, j) => d1(j / this.NV));
      for (let j = 0; j <= this.NV; j++) for (let i = 0; i <= nu; i++) {
        const u = i / nu, v = j / this.NV, a = A[i], b = B[i], l = Lv[j], r = Rv[j];
        const x = (1 - v) * a[0] + v * b[0] + (1 - u) * l[0] + u * r[0] - ((1 - u) * (1 - v) * p00[0] + u * (1 - v) * p10[0] + (1 - u) * v * p01[0] + u * v * p11[0]);
        const z = (1 - v) * a[1] + v * b[1] + (1 - u) * l[1] + u * r[1] - ((1 - u) * (1 - v) * p00[1] + u * (1 - v) * p10[1] + (1 - u) * v * p01[1] + u * v * p11[1]);
        put3(arr, n, x, z, P.billow * k * lift * Math.sin(Math.PI * u) * Math.sin(Math.PI * v)); n += 3;
      }
    };
    for (let f = 0; f < 2; f++) coons(() => W, (u) => scallop(F[f], F[f + 1], W, 0.24, u), fing[f], fing[f + 1], this.NU, 1);
    const at = def.attach, arm = (u: number): P2 => (u < 0.5 ? fore(1 - u * 2) : hum(1 - (u - 0.5) * 2));
    const flank = (v: number): P2 => [S[0] + (at[0] - S[0]) * v, S[1] + (at[1] - S[1]) * v];
    coons(arm, (u) => scallop(F[2], at, E, 0.3, u), fing[2], flank, this.NU3, 1.2);
    attr.needsUpdate = true; vertexNormals(w.mem.geometry);
  }

  update(t: number, mode: string) {
    const te = Math.min(1, this.tense);
    for (const [m, c] of BASE_EMISSIVE) m.emissive.copy(c).lerp(SHOCK, te * 0.7);
    const sh = te * (0.6 + 0.4 * Math.sin(t * 59) * Math.sin(t * 21)), life = this.dead ? 1 - 0.85 * smooth(0, 2.5, this.deadT) : 1;
    const pulse = 1 + 0.15 * Math.sin(t * 2.6);
    for (const m of SHELL_MATS) m.emissiveIntensity = 1.8 * pulse * (1 + this.flash * 1.5 + sh * 1.2) * life;
    BONE.emissiveIntensity = 2.2 * (1 + this.flash + sh) * life;
    WING.emissiveIntensity = (2.0 + sh * 1.5 + this.flash) * life;
    for (const w of this.wings) { w.mat.emissive.copy(WING.emissive); w.mat.emissiveIntensity = WING.emissiveIntensity; }
    CLAW.emissiveIntensity = (1.6 + this.flash * 2) * life; STING.emissiveIntensity = (1 + this.flash + sh) * life;
    EYE.emissiveIntensity = 2.4 * (0.1 + 0.9 * life); MAW.color.setRGB(0.03, 0.25, 1.1).multiplyScalar(life * (1 + this.flash));
    CORE.color.setRGB(0.15, 0.55, 2.4).multiplyScalar(pulse * (0.08 + 0.92 * life) * (1 + this.flash * 0.5 + sh * 0.5));
    const live = !this.dead && mode !== 'still';
    if (!this.dead) {
      // a smooth path: a slow drifting loop over its spot, or flying the road with a lazy weave. Heading and bank are
      // worked out analytically, so nothing jitters
      let P: THREE.Vector3, yaw: number, yawRate: number;
      if (mode === 'walk' || this.drive !== null) {
        const sp = 0.7, lo = 1, span = this.env.length - 2, s = this.drive ?? lo + ((((this.sAt + t * sp - lo) % span) + span) % span), p = this.env.path(s);
        const head = (q: { tx: number; tz: number }) => Math.atan2(-q.tx, -q.tz), d = 0.08, h1 = head(this.env.path(s - d)), h2 = head(this.env.path(s + d));
        const off = Math.sin(t * 0.7) * 0.2; P = V(p.x - p.tz * off, 0, p.z + p.tx * off);
        yaw = head(p) - Math.cos(t * 0.7) * 0.14; yawRate = (Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)) / (2 * d)) * sp + Math.sin(t * 0.7) * 0.1;
      } else {
        const p = this.env.path(this.sAt), idle = mode !== 'still' ? 1 : 0;
        P = V(p.x + Math.sin(t * 0.31) * 0.2 * idle, 0, p.z + Math.sin(t * 0.47 + 1) * 0.08 * idle);
        yaw = Math.atan2(-p.tx, -p.tz) + Math.sin(t * 0.31 - 0.5) * 0.3 * idle; yawRate = Math.cos(t * 0.31 - 0.5) * 0.093 * idle;
      }
      if (this.faceYaw !== null) { yaw = this.faceYaw; yawRate = 0; }
      const { b, c, phi } = this.beat(t), psi = phi + 0.3 * Math.sin(phi);
      const heave = live ? b * 0.024 * Math.sin(psi - 2.4) : 0;
      const glideSink = live ? -0.02 * smooth(3.4, 5.4, c) : 0;
      P.y = this.env.ground(P.x, P.z) + HOVER_Y + (live ? Math.sin(t * 0.5) * 0.03 : 0) + heave + glideSink + this.sink;
      P.add(this.kp);
      if (!this.seeded) { this.lastPos.copy(P); this.seeded = true; }
      this.flightVel.copy(P).sub(this.lastPos).multiplyScalar(60); this.lastPos.copy(P);
      const bank = THREE.MathUtils.clamp(-yawRate * 3.2, -0.5, 0.5), pitchBeat = live ? b * 0.05 * Math.sin(psi - 1.2) : 0;
      this.pos.copy(P);
      this.q.setFromEuler(new THREE.Euler(pitchBeat + this.pitch - te * 0.12, yaw, bank + this.roll + (te ? Math.sin(t * 71) * 0.04 * te : 0), 'YXZ'));
      const pose = (lag: number): WingPose => {
        const W = this.wingPose(t, mode, lag);
        return te > 0.05 ? { eS: 0.05 + Math.sin(t * 83 + lag) * 0.03 * te, eT: 0.05, fold: 0, sweep: 0, spread: 1, billow: 0 }
          : this.flinch > 0 ? { ...W, fold: Math.max(W.fold, this.flinch * 0.6), eS: W.eS + this.flinch * 0.5, eT: W.eT + this.flinch * 0.8 } : W;
      };
      this.pose(t, pose, mode, te, heave, live ? b : 0, psi, yawRate);
    } else {
      const upY = V(0, 1, 0).applyQuaternion(this.q).y;
      // grounded wings slope down just far enough to lie on the ground, not through it
      const droop = Math.atan2(Math.max(0, this.pos.y - this.env.ground(this.pos.x, this.pos.z) - 0.004), 0.3);
      const pose = (lag: number): WingPose => {
        const flap = this.landed ? 0 : Math.sin(this.deadT * 11 - lag) * 0.25;
        return te > 0.05 ? { eS: 0.05 + this.jolt * 0.5 * Math.sin(t * 47 + lag), eT: 0.05, fold: 0, sweep: 0, spread: 1, billow: 0 }
          : this.landed ? { eS: -droop * Math.sign(upY || 1), eT: -droop * 1.15 * Math.sign(upY || 1), fold: 0.15, sweep: 0.1, spread: 0.85, billow: -0.01 }
          : { eS: 0.35 + flap, eT: 0.6 + flap, fold: 0.35 + flap * 0.4, sweep: 0.2, spread: 0.6, billow: 0.03 };
      };
      this.pose(t, pose, 'dead', te, 0, 0, 0, 0);
      // once down, lift the carcass by however far its body, tail or head has sunk into the ground
      if (this.landed) { const pen = this.penetration(); if (pen > 0.0005) { this.pos.y += pen; this.lift += pen; this.vel.y = Math.max(0, this.vel.y); this.pose(t, pose, 'dead', te, 0, 0, 0, 0); } }
    }
    this.ichor.draw();
  }
  /** how far the lowest part of the body, tail or head is below the ground */
  private penetration() {
    let pen = 0; const w = V(0, 0, 0);
    const test = (pts: THREE.Vector3[], m: THREE.Matrix4, r: (s: number) => number) => pts.forEach((p, i) => {
      w.copy(p).applyMatrix4(m); pen = Math.max(pen, this.env.ground(w.x, w.z) - (w.y - r(i / (pts.length - 1)) * 0.8));
    });
    this.body.updateMatrixWorld(); test(this.bodyPts, rigM(this.env, this.body.matrixWorld), outerRy);
    if (!this.tailOff) { this.tailRoot.updateMatrixWorld(); test(this.tailPts, rigM(this.env, this.tailRoot.matrixWorld), tailBase); }
    this.head.getWorldPosition(w).multiplyScalar(1 / (this.env.unit ?? 1)); pen = Math.max(pen, this.env.ground(w.x, w.z) - (w.y - 0.02));
    return pen;
  }
  private pose(t: number, wingPose: (lag: number) => WingPose, mode: string, te: number, heave: number, b: number, psi: number, yawRate: number) {
    this.body.position.copy(this.pos); this.body.quaternion.copy(this.q); this.body.updateMatrixWorld();
    this.centre.copy(this.pos);
    const live = mode !== 'still' && mode !== 'dead', dead = mode === 'dead', down = dead && this.landed;
    if (this.crowd && live && te <= 0.05 && this.flinch <= 0 && !this.tailOff && (this.crowdPhase++ & 1)) {
      this.tailRoot.position.copy(this.pos); this.tailRoot.quaternion.copy(this.q);
      for (const w of this.wings) if (!w.torn) { w.root.position.copy(this.pos); w.root.quaternion.copy(this.q); }
      this.glow.position.copy(this.pos); return;
    }
    const rigid = te > 0.05 ? 1 - te * 0.85 : 1;
    // ---- neck and body: the head holds steady against the heave and looks about slowly; when dead the neck slumps
    const ctrl = BODY_CTRL.map((c) => c.clone());
    const look = live ? Math.sin(t * 0.43) * 0.03 : 0, nod = live ? Math.sin(t * 0.61 + 1) * 0.01 : 0;
    for (let i = 0; i < 3; i++) { const w = (3 - i) / 3; ctrl[i].y += (-heave * 0.8 + nod) * w * rigid; ctrl[i].x += (look + yawRate * 0.06) * w * rigid; }
    if (dead) { ctrl[0].y -= down ? 0.035 : 0.03; ctrl[0].x += 0.03; ctrl[1].y -= down ? 0.02 : 0.015; ctrl[1].x += 0.015; ctrl[0].z += 0.02; }
    this.bodyPts = sampleCurve(ctrl, this.bodyTube.n); // at the tube's own resolution: no resample
    this.bodyTube.set(this.bodyPts, bodyRx, bodyRy, V(0, 1, 0), true, false);
    // head on the end of the neck, facing along it; the jaw parts now and then
    const h0 = this.bodyPts[0], fwd = h0.clone().sub(this.bodyPts[Math.max(1, Math.round(this.bodyPts.length / 20))]).normalize();
    this.head.position.copy(h0).addScaledVector(fwd, -0.004);
    this.head.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(V(0, 0, 0), fwd, V(0, 1, 0)));
    this.head.rotateX(-0.12);
    this.jaw.rotation.x = live ? smooth(0.6, 0.9, Math.sin(t * 0.9) * 0.5 + 0.5) * 0.28 : dead ? 0.35 : te ? 0.4 : 0.05;
    // ---- tail: from the hips, in smooth lagging waves: up and down with the beat, slowly side to side, and swinging
    // out against turns
    const tc: THREE.Vector3[] = [V(0, -0.002, 0.08)];
    for (let i = 0; i < TAIL_CTRL_N; i++) {
      const s = i / (TAIL_CTRL_N - 1), z = 0.105 + s * TAIL_LEN, amp = s ** 1.4 * rigid;
      let x = 0, y = -0.004 - s * 0.03 + s * s * 0.02;
      if (live) {
        y += amp * (b * 0.045 * Math.sin(psi - 1.4 - 2.4 * s) + (1 - b) * 0.015 * Math.sin(t * 1.1 - 2 * s)) - heave * s * 0.8;
        x += amp * (0.05 * Math.sin(t * 0.8 - 2.6 * s) + 0.015 * Math.sin(t * 1.9 - 4 * s)) + yawRate * 0.35 * s * s;
      } else if (dead) { x = (down ? 0.1 : 0.05) * s * s + (this.landed ? 0 : Math.sin(this.deadT * 7 - 3 * s) * 0.04 * s); if (down) y = -0.005; }
      if (te > 0.05) y += Math.sin(t * 77 + s * 9) * 0.003 * te;
      tc.push(V(x, y, z));
    }
    if (this.tailOff) { this.tailRoot.position.copy(this.tailP); this.tailRoot.quaternion.copy(this.tailQ); }
    else { this.tailRoot.position.copy(this.pos); this.tailRoot.quaternion.copy(this.q); }
    this.tailPts = sampleCurve(tc, this.tailTube.n);
    this.tailTube.set(this.tailPts, tailR, (s) => tailR(s) * 0.86, V(0, 1, 0), true, true);
    // ---- dorsal spines ride the tubes, raking back
    for (const sp of this.spikes) {
      const pts = sp.tail ? this.tailPts : this.bodyPts, ry = sp.tail ? tailR(sp.s) * 0.86 : outerRy(sp.s);
      const n = pts.length - 1, j = Math.min(n - 1, Math.round(sp.s * n)), T = pts[j + 1].clone().sub(pts[Math.max(0, j - 1)]).normalize();
      const N = V(0, 1, 0).addScaledVector(T, -T.y).normalize();
      if (sp.side) {
        const L = new THREE.Vector3().crossVectors(N, T).normalize().multiplyScalar(-sp.side);
        orient(sp.m, pts[j].clone().addScaledVector(L, tailBase(sp.s) * 0.9), L.clone().addScaledVector(T, 1.1).addScaledVector(N, 0.25).normalize(), N.clone().negate());
        continue;
      }
      orient(sp.m, pts[j].clone().addScaledVector(N, ry * 0.85), N.clone().multiplyScalar(0.7).addScaledVector(T, 0.75).normalize(), T);
    }
    // stinger at the tip, along the tail
    const n = this.tailPts.length - 1, tip = this.tailPts[n], td = tip.clone().sub(this.tailPts[n - 2]).normalize();
    this.stinger.position.copy(tip).addScaledVector(td, -0.006);
    this.stinger.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(V(0, 0, 0), td.clone().negate(), V(0, 1, 0)));
    // ---- hind legs tucked back along the tail; they hang a little lower when hovering or dead
    const hang = dead ? 0.6 : live ? 0.15 + (1 - b) * 0.1 : 0.2;
    for (const L of this.legs) {
      const s = L.side, hip = V(s * HIP.x, HIP.y, HIP.z);
      const dTh = V(s * 0.35, -0.55 - hang * 0.3, 0.75 - hang * 0.5).normalize(), knee = hip.clone().addScaledVector(dTh, 0.06);
      const dSh = V(s * 0.05, -0.15 - hang * 0.6, 1).normalize(), ankle = knee.clone().addScaledVector(dSh, 0.055);
      orient(L.thigh, hip, dTh, V(0, 0, 1)); orient(L.shin, knee, dSh, V(0, -1, 0));
      L.toes.forEach((toe, k) => { const d = k === 3 ? V(-s * 0.3, 0.2, -1) : V(s * 0.25 + (k - 1) * 0.35, -0.35, 1); orient(toe, ankle, d.normalize(), V(0, -1, 0.2)); });
    }
    // ---- wings: attached at the shoulders, or flying free when torn. The two wings of a pair share a pose, so the
    // second is the first mirrored
    let prev: WingRig | undefined, prevP: WingPose | undefined;
    for (const w of this.wings) {
      if (w.torn) { w.root.position.copy(w.pos); w.root.quaternion.copy(w.q); this.poseWing(w, { eS: 0.1, eT: 0.2, fold: 0.3 + Math.sin(this.deadT * 11 + w.side) * 0.1 * (w.rest ? 0 : 1), sweep: 0.1, spread: 0.7, billow: 0.02 }); }
      else {
        w.root.position.copy(this.pos); w.root.quaternion.copy(this.q);
        const P = wingPose(w.def.phase), twin = prev && prev.def === w.def && samePose(prevP!, P) ? prev : undefined;
        this.poseWing(w, P, twin); prev = w; prevP = P;
      }
    }
    this.glow.position.copy(this.pos); this.glow.intensity = (this.dead ? 0.3 * (1 - smooth(0, 2, this.deadT)) : 0.6) + this.flash * 0.6 + te * 0.6;
  }
  roots() { return [this.head, this.bodyTube.mesh, this.tailTube.mesh]; }
  triangles() { return triCount(this.all); }
  setVisible(v: boolean) { for (const o of this.all) o.visible = v; this.glow.visible = v; this.ichor.visible = v; }
}

/** the two wings of a pair pose alike when their poses match exactly */
function samePose(a: WingPose, b: WingPose) { return a.eS === b.eS && a.eT === b.eT && a.fold === b.fold && a.sweep === b.sweep && a.spread === b.spread && a.billow === b.billow; }
/** a membrane mirrored across x = 0, as vertexNormals would leave it: positions (-x, y, z); a face normal's x part
 *  keeps its sign and y, z flip (cross products of mirrored edges), so normals are (nx, -ny, -nz), to the bit */
function mirrorMembrane(src: THREE.BufferGeometry, dst: THREE.BufferGeometry) {
  const sp = src.attributes.position.array as Float32Array, sn = src.attributes.normal.array as Float32Array;
  if (!dst.attributes.normal) dst.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(sn.length), 3));
  const dp = dst.attributes.position.array as Float32Array, dn = dst.attributes.normal.array as Float32Array;
  for (let i = 0; i < sp.length; i += 3) { dp[i] = -sp[i]; dp[i + 1] = sp[i + 1]; dp[i + 2] = sp[i + 2]; dn[i] = sn[i]; dn[i + 1] = -sn[i + 1]; dn[i + 2] = -sn[i + 2]; }
  dst.attributes.position.needsUpdate = true; dst.attributes.normal.needsUpdate = true;
}
