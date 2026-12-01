// The Tesla tower (levels 1-5) for the 3D test page, built in code, in Dynamo's Tesla colours (dark steel, copper, electric blue):
//   riveted tread-plate plinth with pipe stubs, glowing vents, feed cables, gauge, warning lamp and a live spark gap;
//   a flat spiral primary coil on comb insulators around a ceramic stack; a wound secondary with blue-lit bands;
//   a blue plasma globe with arcs crawling over it and a corona ring. L2 adds two capacitors with their own discharges,
//   L3 a spark pair at the back, L4 armour skirts, L5 "Storm Spire": gilded trim, the globe floating on arcs from three pylons.
// Lightning is a branching, tapered bolt with a white-hot core, a blue sheath, an afterimage and end flares.
import * as THREE from './td-3d-three';
import { RoundedBoxGeometry } from './td-3d-three';
import { V, fbm, h2, hex, paint } from './td-3d-util';
import { GOLD, Levels, armour, masterwork } from './td-3d-levels';

// ---------- materials ----------
export function metal(base: number, seed: number, rough: number, metalness: number, scratch = 0.4) {
  const B = hex(base);
  const map = paint(256, 256, (x, y) => {
    const n = fbm(x / 22, y / 22, seed), s = Math.abs(fbm(x / 2.5, y / 60, seed + 3, 2) - 0.5) < 0.01 ? scratch : 0;
    const grime = Math.max(0, fbm(x / 40, y / 40, seed + 9) - 0.55) * 1.2;
    const k = 0.78 + n * 0.4 + s * 0.4 - grime * 0.5 + (h2(x, y, seed) - 0.5) * 0.06;
    return [B[0] * k, B[1] * k, B[2] * k];
  });
  return new THREE.MeshStandardMaterial({ map, metalness, roughness: rough });
}
/** diamond tread plate: a bump map of raised lozenges in alternating directions */
const TREAD = paint(256, 256, (x, y) => {
  const cx = (x % 32) - 16, cy = (y % 32) - 16, flip = (Math.floor(x / 32) + Math.floor(y / 32)) % 2 ? 1 : -1;
  const a = (cx + cy * flip) / Math.SQRT2, b = (cx - cy * flip) / Math.SQRT2;
  const d = Math.max(0, 1 - (a * a) / 120 - (b * b) / 6), v = Math.min(1, d * 2.5) * 200 + 30;
  return [v, v, v];
}, false);
export const M = {
  plate: (() => { const m = metal(0x4a4842, 41, 0.5, 0.75); m.bumpMap = TREAD; m.bumpScale = 1.6; m.map!.repeat.set(1, 1); TREAD.repeat.set(5, 5); return m; })(),
  steel: metal(0x6e6a62, 42, 0.42, 0.8),
  dark: metal(0x2e2c2a, 43, 0.55, 0.7),
  brass: metal(0xb88c45, 44, 0.44, 0.9, 0.25),
  copper: metal(0xc46b3c, 45, 0.38, 0.92, 0.15),
  lacquer: new THREE.MeshPhysicalMaterial({ color: 0x1c1410, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.15 }),
  ceramic: new THREE.MeshPhysicalMaterial({ color: 0xe8dcc4, roughness: 0.25, clearcoat: 0.9 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.85 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: 0.05, roughness: 0.04, ior: 1.45, attenuationColor: new THREE.Color(0x7fb6ff), attenuationDistance: 0.6, clearcoat: 1, transparent: true }),
  jarGlass: new THREE.MeshPhysicalMaterial({ color: 0xbfd8ff, transmission: 0.9, thickness: 0.02, roughness: 0.08, ior: 1.4, transparent: true, opacity: 0.9 }),
  // HDR colours (>1) so the bloom pass picks them up
  plasma: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.6, 3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  plasmaCore: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.4, 3.6) }),
  ball: new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 3.6, 6) }),
  lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.3) }),
  blueLit: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.1, 2.6) }),
  vent: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.08, 0.45, 1.3) }),
  blueSteel: (() => { const m = metal(0x2a3346, 46, 0.3, 0.85, 0.2); return m; })(),
  // a thin tinted shell (not transmission, so the plasma inside still draws through it)
  globe: new THREE.MeshPhysicalMaterial({ color: 0x0c2a66, roughness: 0.04, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.38, depthWrite: false, envMapIntensity: 1.6 }),
  globeFill: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.0, 0.22, 0.75), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
  insul: new THREE.MeshPhysicalMaterial({ color: 0x1b1b1d, roughness: 0.3, clearcoat: 0.8 }),
};
export const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh => {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; p.add(o); return o;
};
/** lathe from (radius, height) pairs */
export const lathe = (pts: Array<[number, number]>, seg = 40) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
/** chamfered regular polygon slab (prism) of radius r, height h */
export function chamferPoly(n: number, r: number, h: number, bevel: number): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + Math.PI / n; const x = Math.cos(a) * (r - bevel), y = Math.sin(a) * (r - bevel); if (i) sh.lineTo(x, y); else sh.moveTo(x, y); }
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: h - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 1 });
  g.rotateX(-Math.PI / 2); g.translate(0, bevel, 0);
  // planar UVs from the top so the tread plate tiles evenly
  const p = g.attributes.position as THREE.BufferAttribute, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / (2 * r) + 0.5; uv[i * 2 + 1] = p.getZ(i) / (2 * r) + 0.5 + p.getY(i) * 0.5; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.computeVertexNormals();
  return g;
}
export function ring(parent: THREE.Object3D, inst: THREE.BufferGeometry, mat: THREE.Material, r: number, y: number, n: number, phase = 0) {
  const im = new THREE.InstancedMesh(inst, mat, n), m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + phase; m.makeTranslation(Math.cos(a) * r, y, Math.sin(a) * r); im.setMatrixAt(i, m); }
  im.castShadow = true; parent.add(im); return im;
}

// ---------- lightning ----------
/** soft round glow for sprite flares where an arc lands or leaves */
const FLARE = paint(64, 64, (x, y) => { const d = Math.hypot(x - 31.5, y - 31.5) / 32, a = Math.max(0, 1 - d) ** 2.4 * 255; return [a, a, a]; }, false);
const _t = new THREE.Vector3(), _n = new THREE.Vector3(), _b = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);
const RINGS = new Map<number, Float32Array>(); // cos/sin per radial count
const ringTab = (radial: number) => { let r = RINGS.get(radial); if (!r) { r = new Float32Array(radial * 2); for (let k = 0; k < radial; k++) { const a = (k / radial) * Math.PI * 2; r[k * 2] = Math.cos(a); r[k * 2 + 1] = Math.sin(a); } RINGS.set(radial, r); } return r; };
/** a tapered tube along pts (radius w0 → w1), written into P at vertex v and I at index n; returns the next [v, n] */
function taperTube(pts: THREE.Vector3[], w0: number, w1: number, radial: number, P: Float32Array, I: Uint32Array, v: number, n: number): [number, number] {
  const base = v, np = pts.length, cs = ringTab(radial);
  for (let i = 0; i < np; i++) {
    _t.copy(pts[Math.min(np - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
    _n.crossVectors(_t, Math.abs(_t.y) > 0.9 ? RIGHT : UP).normalize(); _b.crossVectors(_t, _n);
    const w = w0 + (w1 - w0) * (i / (np - 1)), p = pts[i];
    for (let k = 0; k < radial; k++) {
      const c = cs[k * 2] * w, sn = cs[k * 2 + 1] * w, o = v++ * 3;
      P[o] = p.x + _n.x * c + _b.x * sn; P[o + 1] = p.y + _n.y * c + _b.y * sn; P[o + 2] = p.z + _n.z * c + _b.z * sn;
    }
  }
  for (let i = 0; i < np - 1; i++) for (let k = 0; k < radial; k++) {
    const a0 = base + i * radial + k, a1 = base + i * radial + ((k + 1) % radial), b0 = a0 + radial, b1 = a1 + radial;
    I[n++] = a0; I[n++] = b0; I[n++] = a1; I[n++] = a1; I[n++] = b0; I[n++] = b1;
  }
  return [v, n];
}
/** jagged path a→b by midpoint displacement: big kinks first, finer jitter at each level */
function jagged(a: THREE.Vector3, b: THREE.Vector3, R: () => number, amp: number, depth: number, arch = 0): THREE.Vector3[] {
  let pts = [a.clone(), b.clone()];
  const dir = b.clone().sub(a), len = dir.length(); dir.normalize();
  let k = amp;
  for (let d = 0; d < depth; d++) {
    const next: THREE.Vector3[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const m = pts[i].clone().lerp(pts[i + 1], 0.5 + (R() - 0.5) * 0.2);
      const off = V(R() - 0.5, R() - 0.5, R() - 0.5); off.addScaledVector(dir, -off.dot(dir)); m.addScaledVector(off, k * 2);
      next.push(m, pts[i + 1]);
    }
    pts = next; k *= 0.55;
  }
  if (arch) pts.forEach((p, i) => { p.y += Math.sin((i / (pts.length - 1)) * Math.PI) * arch; });
  void len; return pts;
}
const boltMat = (r: number, g: number, b: number, opacity: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: true });

/** a branching lightning bolt: a white-hot core, a saturated blue sheath, a fading afterimage of the last strike, and flares at both ends */
/** gauge cover glass: thin enough that plain transparency reads the same as refraction, and it keeps the Tesla out of
 *  the renderer's extra transmission pass (a second full-scene render for a 3 cm lens) */
const GAUGE_GLASS = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, clearcoat: 1, transparent: true, opacity: 0.12, depthWrite: false });
type Strike = { p: Float32Array; i: Uint32Array };
const EMPTY: Strike = { p: new Float32Array(0), i: new Uint32Array(0) };

/** every bolt of one tower drawn as three meshes (cores, sheaths, afterimages) instead of three per bolt: each bolt
 *  keeps its last strike as plain arrays and `flush()` packs the shown ones into shared buffers. Additive blending makes
 *  a vertex colour the same as an opacity, so each strike keeps its own brightness */
export class BoltSet {
  private bolts: Bolt[] = [];
  private layers: Array<{ mesh: THREE.Mesh; cap: number; icap: number }>;
  constructor(private root: THREE.Object3D) {
    this.layers = ([[0.1, 0.6, 2.0], [0.02, 0.38, 1.9], [0.75, 2.3, 4.6]] as const).map(([r, g, b]) => {
      const mat = boltMat(r, g, b, 1); mat.vertexColors = true;
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat); mesh.frustumCulled = false; mesh.renderOrder = 2; root.add(mesh);
      return { mesh, cap: 0, icap: 0 };
    });
  }
  add(b: Bolt) { this.bolts.push(b); }
  /** repack after the bolts were re-struck or shown/hidden */
  flush() {
    const shown = this.bolts.filter((b) => { for (let o: THREE.Object3D | null = b.group; o && o !== this.root; o = o.parent) if (!o.visible) return false; return true; });
    this.layers.forEach((L, li) => {
      const pick = (b: Bolt) => (li === 0 ? b.ghost : li === 1 ? b.halo : b.core), shade = (b: Bolt) => (li === 0 ? 0.35 : li === 1 ? 0.45 * b.k + 0.1 : b.k);
      let nv = 0, ni = 0; for (const b of shown) { const s = pick(b); nv += s.p.length / 3; ni += s.i.length; }
      const g = L.mesh.geometry;
      if (!g.index || nv > L.cap || ni > L.icap) { // grow (rarely, once the tower has shown its busiest strikes)
        L.cap = Math.ceil(nv * 1.5) + 64; L.icap = Math.ceil(ni * 1.5) + 192;
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(L.cap * 3), 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(L.cap * 3), 3).setUsage(THREE.DynamicDrawUsage));
        g.setIndex(new THREE.BufferAttribute(new Uint32Array(L.icap), 1).setUsage(THREE.DynamicDrawUsage));
      }
      const P = g.attributes.position.array as Float32Array, C = g.attributes.color.array as Float32Array, I = g.index!.array as Uint32Array;
      let v = 0, n = 0;
      for (const b of shown) {
        const s = pick(b), c = shade(b), base = v;
        P.set(s.p, v * 3); C.fill(c, v * 3, v * 3 + s.p.length); v += s.p.length / 3;
        for (let k = 0; k < s.i.length; k++) I[n++] = s.i[k] + base;
      }
      g.setDrawRange(0, n); L.mesh.visible = n > 0;
      g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.index!.needsUpdate = true;
    });
  }
}

export class Bolt {
  readonly group = new THREE.Group();
  private coreM?: THREE.Mesh; private haloM?: THREE.Mesh; private ghostM?: THREE.Mesh;
  private flares: THREE.Sprite[] = [];
  /** the last strike (drawn by a BoltSet): core, sheath, the strike before as an afterimage, and its brightness */
  core = EMPTY; halo = EMPTY; ghost = EMPTY; k = 1;
  /** optional per-point warp (e.g. press a crawl arc onto a sphere) */
  warp: ((p: THREE.Vector3) => void) | null = null;
  /** `set`: draw through a tower's BoltSet; without one the bolt draws its own three meshes */
  constructor(private width = 0.006, private flare = 0, private sink?: BoltSet) {
    if (sink) sink.add(this);
    else {
      this.coreM = new THREE.Mesh(new THREE.BufferGeometry(), boltMat(0.75, 2.3, 4.6, 1));
      this.haloM = new THREE.Mesh(new THREE.BufferGeometry(), boltMat(0.02, 0.38, 1.9, 0.6));
      this.ghostM = new THREE.Mesh(new THREE.BufferGeometry(), boltMat(0.1, 0.6, 2.0, 0.35));
      this.group.add(this.ghostM, this.haloM, this.coreM);
      for (const m of [this.coreM, this.haloM, this.ghostM]) { m.frustumCulled = false; m.renderOrder = 2; }
    }
    if (flare) for (let i = 0; i < 2; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: FLARE, color: new THREE.Color(0.35, 1.1, 2.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      sp.renderOrder = 3; this.flares.push(sp); this.group.add(sp);
    }
  }
  /** a bolt from a to b: `kinks` sets the detail, `amp` the wander, `forks` the number of side branches, `arch` a sag upward */
  set(a: THREE.Vector3, b: THREE.Vector3, R: () => number, kinks = 9, amp = 0.05, forks = 2, arch = 0) {
    const depth = Math.max(2, Math.ceil(Math.log2(kinks)) + 1), len = a.distanceTo(b), w = this.width;
    const main = jagged(a, b, R, amp, depth, arch);
    const paths: Array<[THREE.Vector3[], number, number]> = [[main, w, w * 0.55]];
    const dir = b.clone().sub(a).normalize();
    for (let f = 0; f < forks; f++) {
      const i = Math.floor((0.1 + R() * 0.65) * (main.length - 1)), s = main[i], fl = len * (0.12 + R() * 0.28) * (1 - i / main.length);
      const bd = dir.clone().add(V((R() - 0.5) * 1.6, (R() - 0.3) * 1.2, (R() - 0.5) * 1.6)).normalize();
      const br = jagged(s, s.clone().addScaledVector(bd, fl), R, amp * 0.6, Math.max(2, depth - 1));
      const bw = w * (0.55 - 0.3 * (i / main.length));
      paths.push([br, bw, bw * 0.15]);
      if (R() < 0.5 && br.length > 3) { // a twig off the branch
        const j = 1 + Math.floor(R() * (br.length - 2)), s2 = br[j];
        const tw = jagged(s2, s2.clone().addScaledVector(bd.clone().add(V((R() - 0.5) * 1.5, (R() - 0.5), (R() - 0.5) * 1.5)).normalize(), fl * 0.5), R, amp * 0.35, 2);
        paths.push([tw, bw * 0.5, bw * 0.08]);
      }
    }
    if (this.warp) for (const [p] of paths) p.forEach(this.warp);
    const build = (mul: number, radial: number) => {
      let nv = 0, ni = 0; for (const [p] of paths) { nv += p.length * radial; ni += (p.length - 1) * radial * 6; }
      const s: Strike = { p: new Float32Array(nv * 3), i: new Uint32Array(ni) };
      let v = 0, n = 0; for (const [p, w0, w1] of paths) [v, n] = taperTube(p, w0 * mul, w1 * mul, radial, s.p, s.i, v, n);
      return s;
    };
    this.ghost = this.halo; // last strike lingers as an afterimage
    this.core = build(1, 4); this.halo = build(3.6, 6);
    this.k = 0.75 + R() * 0.35;
    if (this.coreM && this.haloM && this.ghostM) {
      const geo = (s: Strike) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(s.p, 3)); g.setIndex(new THREE.BufferAttribute(s.i, 1)); return g; };
      this.ghostM.geometry.dispose(); this.ghostM.geometry = this.haloM.geometry;
      this.coreM.geometry.dispose(); this.coreM.geometry = geo(this.core); this.haloM.geometry = geo(this.halo);
      (this.coreM.material as THREE.MeshBasicMaterial).opacity = this.k; (this.haloM.material as THREE.MeshBasicMaterial).opacity = 0.45 * this.k + 0.1;
    }
    if (this.flare) this.flares.forEach((sp, i) => { sp.position.copy(i ? b : a); const sc = this.flare * (i ? 1 : 0.7) * (0.8 + R() * 0.4); sp.scale.set(sc, sc, 1); });
  }
  set visible(v: boolean) { this.group.visible = v; }
}

export class Helix extends THREE.Curve<THREE.Vector3> {
  constructor(private turns: number, private r: number, private y0: number, private h: number) { super(); }
  getPoint(t: number, out = new THREE.Vector3()) { const a = t * this.turns * Math.PI * 2; return out.set(Math.cos(a) * this.r, this.y0 + t * this.h, Math.sin(a) * this.r); }
}


/** flat Archimedean spiral in the XZ plane at height y */
class Spiral extends THREE.Curve<THREE.Vector3> {
  constructor(private turns: number, private r0: number, private r1: number, private y: number) { super(); }
  getPoint(t: number, out = new THREE.Vector3()) { const a = t * this.turns * Math.PI * 2, r = this.r0 + (this.r1 - this.r0) * t; return out.set(Math.cos(a) * r, this.y, Math.sin(a) * r); }
}

// ---------- the tower ----------
export class TeslaTower {
  readonly root = new THREE.Group();
  private bolts = new BoltSet(this.root);
  readonly light = new THREE.PointLight(0x3a9cff, 2.5, 4.5, 1.6);
  /** world-space orb centre (where shots leave from) */
  /** world-space orb centre now (it rises off the coil at L5) */
  get orbAt() { this.root.updateMatrixWorld(true); return this.root.localToWorld(this.orbC.clone()); }
  private orbC = V(0, 0.9, 0); private globeG = new THREE.Group();
  private tendrils: Bolt[] = []; private crawl: Bolt[] = []; private arcs: Bolt[] = []; private podArcs: Bolt[] = []; private gapArc: Bolt;
  private needle: THREE.Object3D; private lamp: THREE.Mesh; private balls: THREE.Mesh[] = []; private core: THREE.Mesh;
  private electrodes: THREE.Vector3[] = []; private podTops: THREE.Vector3[] = []; private gap: [THREE.Vector3, THREE.Vector3];
  private static ORB = V(0, 0.9, 0); private static ORB_R = 0.16;
  private lv = new Levels(); private gapArc3!: Bolt; private gap3: [THREE.Vector3, THREE.Vector3] = [V(0, 0, 0), V(0, 0, 0)];
  private rodTops: THREE.Vector3[] = []; private orS = 1; private pylonTips: THREE.Vector3[] = []; private tethers: Bolt[] = []; private column!: Bolt; private static LIFT = 0.24; private inlay!: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r);
    // ---- plinth: chamfered tread-plate octagon on a dark footing, brass edge band, rivets
    mesh(chamferPoly(8, 0.52, 0.06, 0.012), M.dark, r);
    mesh(chamferPoly(8, 0.48, 0.08, 0.014), M.plate, r, 0, 0.05, 0);
    mesh(new THREE.TorusGeometry(0.46, 0.008, 6, 8), M.brass, r, 0, 0.125, 0).rotation.set(Math.PI / 2, 0, Math.PI / 8);
    ring(r, new THREE.SphereGeometry(0.011, 8, 6), M.brass, 0.445, 0.13, 32, Math.PI / 32);
    // glowing vent slits on each face of the plinth, three per face
    const slit = new THREE.BoxGeometry(0.05, 0.007, 0.006);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, ap = 0.48 * Math.cos(Math.PI / 8) - 0.012;
      if (i % 4 === 0) continue; // the pipe stubs sit on the side faces
      for (let k = 0; k < 3; k++) { const v = mesh(slit, M.vent, r, Math.cos(a) * ap, 0.072 + k * 0.016, Math.sin(a) * ap); v.rotation.y = -a - Math.PI / 2; v.castShadow = false; }
    }
    // pipe stubs on the sides, as on the 2D pad
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.47, 0.08, 0); r.add(g);
      mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 18), M.copper, g).rotation.z = Math.PI / 2;
      for (const x of [-0.04, 0.05]) mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.014, 18), M.brass, g, x * s, 0, 0).rotation.z = Math.PI / 2;
      ring(g, new THREE.SphereGeometry(0.005, 6, 4), M.steel, 0.036, 0, 6).rotation.z = Math.PI / 2;
    }
    // back buttresses with bolt heads
    for (const a of [Math.PI * 1.25, Math.PI * 1.75]) {
      const g = new THREE.Group(); g.position.set(Math.cos(a) * 0.36, 0.13, Math.sin(a) * 0.36); g.rotation.y = -a; r.add(g);
      const b = mesh(new RoundedBoxGeometry(0.13, 0.09, 0.07, 3, 0.012), M.steel, g, 0, 0.04, 0); b.rotation.z = 0.35;
      for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.012, 6), M.brass, g, 0.02 + s * 0.035, 0.065 - s * 0.012, 0.037).rotation.x = Math.PI / 2;
    }
    // second tier: dark steel octagon carrying the insulator stack
    mesh(chamferPoly(8, 0.3, 0.07, 0.012), M.blueSteel, r, 0, 0.13, 0);
    ring(r, new THREE.CylinderGeometry(0.012, 0.012, 0.012, 6), M.brass, 0.265, 0.205, 16);
    // rubber feed cables coming in from the pad edge, with brass ferrules
    for (const s of [-1, 1]) {
      const c = new THREE.CatmullRomCurve3([V(s * 0.12, 0.02, 0.55), V(s * 0.12, 0.05, 0.44), V(s * 0.1, 0.12, 0.36), V(s * 0.08, 0.17, 0.27)]);
      mesh(new THREE.TubeGeometry(c, 24, 0.022, 10), M.rubber, r);
      mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 14), M.brass, r, s * 0.08, 0.175, 0.265).rotation.x = 1.1;
    }
    // pressure gauge on the front of the tier
    const gauge = new THREE.Group(); gauge.position.set(0.0, 0.165, 0.3); gauge.rotation.x = -0.25; r.add(gauge);
    mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.02, 24), M.brass, gauge).rotation.x = Math.PI / 2;
    const face = paint(64, 64, (x, y) => { const dx = x - 32, dy = y - 32, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx); const tick = d > 22 && d < 28 && Math.abs(((a / (Math.PI / 8)) % 1 + 1) % 1 - 0.5) > 0.42 ? 1 : 0; const red = d > 22 && d < 28 && a > 0.3 && a < 1.2 ? 1 : 0; return red ? [200, 40, 30] : tick ? [40, 34, 28] : [236, 226, 204]; });
    const fm = mesh(new THREE.CircleGeometry(0.033, 24), new THREE.MeshStandardMaterial({ map: face, roughness: 0.4 }), gauge, 0, 0, 0.011); fm.castShadow = false;
    this.needle = new THREE.Group(); this.needle.position.z = 0.013; gauge.add(this.needle);
    mesh(new THREE.BoxGeometry(0.003, 0.027, 0.002), new THREE.MeshBasicMaterial({ color: 0x8a1a10 }), this.needle, 0, 0.012, 0);
    mesh(new THREE.SphereGeometry(0.031, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), GAUGE_GLASS, gauge, 0, 0, 0.011).rotation.x = Math.PI / 2;
    // front corners: an amber warning lamp in a cage, and a spark gap between two brass balls
    const lampAt = V(Math.cos(Math.PI / 4) * 0.37, 0.13, Math.sin(Math.PI / 4) * 0.37);
    mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.025, 16), M.dark, r, lampAt.x, lampAt.y + 0.012, lampAt.z);
    this.lamp = mesh(new THREE.SphereGeometry(0.02, 16, 12), M.lamp, r, lampAt.x, lampAt.y + 0.045, lampAt.z); this.lamp.castShadow = false;
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; const bar = mesh(new THREE.TorusGeometry(0.024, 0.0025, 4, 12, Math.PI), M.steel, r, lampAt.x, lampAt.y + 0.035, lampAt.z); bar.rotation.y = a; }
    const gapC = V(Math.cos(Math.PI * 0.75) * 0.37, 0.13, Math.sin(Math.PI * 0.75) * 0.37), tang = V(-Math.sin(Math.PI * 0.75), 0, Math.cos(Math.PI * 0.75));
    mesh(new RoundedBoxGeometry(0.12, 0.016, 0.05, 2, 0.005), M.insul, r, gapC.x, gapC.y + 0.008, gapC.z).rotation.y = -Math.PI * 0.75 - Math.PI / 2;
    const gapEnds: THREE.Vector3[] = [];
    for (const s of [-1, 1]) {
      const p = gapC.clone().addScaledVector(tang, s * 0.042);
      for (let k = 0; k < 3; k++) mesh(lathe([[0, 0], [0.012, 0], [0.016, 0.006], [0.01, 0.012], [0, 0.012]], 16), M.ceramic, r, p.x, p.y + 0.016 + k * 0.012, p.z);
      mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 8), M.brass, r, p.x, p.y + 0.065, p.z);
      mesh(new THREE.SphereGeometry(0.016, 18, 12), M.brass, r, p.x - tang.x * s * 0.004, p.y + 0.085, p.z - tang.z * s * 0.004);
      gapEnds.push(p.clone().addScaledVector(tang, -s * 0.02).setY(p.y + 0.085));
    }
    this.gap = [gapEnds[0], gapEnds[1]];
    this.gapArc = new Bolt(0.0035, 0.06, this.bolts); r.add(this.gapArc.group);
    // ---- primary: a flat copper spiral on black comb insulators around the base of the secondary
    const turnsP = 3.2, rp0 = 0.15, rp1 = 0.255, yp = 0.222;
    const spiral = new Spiral(turnsP, rp0, rp1, yp);
    const strap = new THREE.TubeGeometry(spiral, 260, 0.0075, 4);
    mesh(strap, M.copper, r);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25, c = mesh(new RoundedBoxGeometry(0.13, 0.022, 0.018, 2, 0.004), M.insul, r, Math.cos(a) * 0.205, 0.208, Math.sin(a) * 0.205);
      c.rotation.y = -a;
    }
    // ---- insulator stack: ceramic sheds
    for (let i = 0; i < 3; i++) mesh(lathe([[0, 0], [0.11, 0], [0.13, 0.012], [0.09, 0.03], [0.1, 0.042], [0, 0.042]], 36), M.ceramic, r, 0, 0.2 + i * 0.035, 0);
    // ---- secondary coil: lacquered former, brass flanges, a real copper helix, steel straps, blue-lit bands
    const y0 = 0.31, y1 = 0.66;
    mesh(lathe([[0, 0], [0.15, 0], [0.155, 0.012], [0.13, 0.03], [0, 0.03]], 40), M.blueSteel, r, 0, y0 - 0.02, 0);
    mesh(new THREE.CylinderGeometry(0.1, 0.1, y1 - y0, 32), M.lacquer, r, 0, (y0 + y1) / 2, 0);
    const turns = 34;
    mesh(new THREE.TubeGeometry(new Helix(turns, 0.106, y0 + 0.015, y1 - y0 - 0.03), turns * 24, 0.0058, 6), M.copper, r);
    for (const yb of [y0 + (y1 - y0) * 0.36, y0 + (y1 - y0) * 0.7]) {
      mesh(new THREE.CylinderGeometry(0.116, 0.116, 0.022, 36), M.blueSteel, r, 0, yb, 0);
      mesh(new THREE.TorusGeometry(0.117, 0.0028, 6, 48), M.blueLit, r, 0, yb, 0).rotation.x = Math.PI / 2;
      ring(r, new THREE.SphereGeometry(0.004, 6, 4), M.brass, 0.117, yb + 0.008, 12);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, x = Math.cos(a) * 0.12, z = Math.sin(a) * 0.12;
      const st = mesh(new THREE.BoxGeometry(0.016, y1 - y0 + 0.02, 0.006), M.blueSteel, r, x, (y0 + y1) / 2, z); st.rotation.y = -a + Math.PI / 2;
      for (const yy of [y0 + 0.01, y1 - 0.01]) mesh(new THREE.SphereGeometry(0.006, 8, 6), M.brass, r, Math.cos(a) * 0.125, yy, Math.sin(a) * 0.125);
    }
    mesh(lathe([[0, 0], [0.13, 0], [0.15, 0.015], [0.15, 0.025], [0.11, 0.04], [0.07, 0.06], [0, 0.06]], 40), M.blueSteel, r, 0, y1 - 0.005, 0);
    mesh(new THREE.TorusGeometry(0.148, 0.004, 6, 48), M.brass, r, 0, y1 + 0.01, 0).rotation.x = Math.PI / 2;
    // ---- corona ring with electrodes around the orb's waist
    // (from L3; the globe grows with each level, L1 0.72x to L4 full size)
    const ry = 0.76, cor = this.lv.at(r, 3);
    mesh(new THREE.TorusGeometry(0.2, 0.012, 12, 56), M.brass, cor, 0, ry, 0).rotation.x = Math.PI / 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
      const e = mesh(new THREE.ConeGeometry(0.007, 0.06, 8), M.steel, cor, x * 0.235, ry + 0.005, z * 0.235); e.quaternion.setFromUnitVectors(V(0, 1, 0), V(x, 0.3, z).normalize());
      mesh(new THREE.SphereGeometry(0.009, 10, 8), M.brass, cor, x * 0.205, ry, z * 0.205);
      this.electrodes.push(V(x * 0.262, ry + 0.014, z * 0.262));
    }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; const s = mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.13, 8), M.blueSteel, cor, Math.cos(a) * 0.14, ry - 0.045, Math.sin(a) * 0.14); s.quaternion.setFromUnitVectors(V(0, 1, 0), V(Math.cos(a) * 0.9, 1, Math.sin(a) * 0.9).normalize()); }
    // L4 only: four tall lightning rods rising from the corona ring, each tipped with a lit ball
    const rods = this.lv.at(r, 4, 4);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, c = V(Math.cos(a), 0, Math.sin(a)), base = V(c.x * 0.2, ry, c.z * 0.2), top = V(c.x * 0.3, ry + 0.36, c.z * 0.3);
      const rod = mesh(new THREE.CylinderGeometry(0.005, 0.008, 1, 8).translate(0, 0.5, 0), M.brass, rods, base.x, base.y, base.z); rod.quaternion.setFromUnitVectors(V(0, 1, 0), top.clone().sub(base).normalize()); rod.scale.y = top.distanceTo(base);
      for (let k = 1; k <= 3; k++) { const q = base.clone().lerp(top, k / 4); mesh(lathe([[0, 0], [0.012, 0], [0.016, 0.005], [0.01, 0.01], [0, 0.01]], 12), M.ceramic, rods, q.x, q.y, q.z); }
      const ball = mesh(new THREE.SphereGeometry(0.018, 14, 10), M.ball, rods, top.x, top.y, top.z); ball.castShadow = false; this.balls.push(ball); this.rodTops.push(top);
    }
    // ---- blue plasma globe: tinted glass, a blue fill, a hot core with tendrils, and arcs crawling over the outside
    const O = TeslaTower.ORB, OR = TeslaTower.ORB_R;
    mesh(lathe([[0, 0], [0.075, 0], [0.085, 0.015], [0.07, 0.03], [0.06, 0.045], [0, 0.045]], 32), M.blueSteel, r, 0, O.y - OR - 0.025, 0);
    r.add(this.globeG); this.globeG.position.copy(O);
    const fill = mesh(new THREE.SphereGeometry(OR * 0.93, 32, 20), M.globeFill, this.globeG); fill.castShadow = false; fill.renderOrder = 1;
    const glass = mesh(new THREE.SphereGeometry(OR, 48, 32), M.globe, this.globeG); glass.castShadow = false; glass.renderOrder = 4;
    this.core = mesh(new THREE.SphereGeometry(0.026, 20, 14), M.plasmaCore, this.globeG); this.core.castShadow = false;
    for (let i = 0; i < 10; i++) { const b = new Bolt(0.0028, i < 6 ? 0.05 : 0, this.bolts); this.tendrils.push(b); r.add(b.group); }
    for (let i = 0; i < 3; i++) {
      const b = new Bolt(0.003, 0.05, this.bolts); this.crawl.push(b); r.add(b.group);
    }
    const L2 = this.lv.at(r, 2);
    // ---- L2: two capacitors (dark steel caps, copper winding, blue-lit band), linked to the coil base by brass bars
    for (const s of [-1, 1]) {
      const px = s * 0.33, pz = 0.08, jar = new THREE.Group(); jar.position.set(px, 0.13, pz); L2.add(jar);
      mesh(lathe([[0, 0], [0.07, 0], [0.08, 0.012], [0.06, 0.025], [0.065, 0.035], [0, 0.035]], 28), M.ceramic, jar);
      mesh(new THREE.CylinderGeometry(0.058, 0.06, 0.03, 28), M.blueSteel, jar, 0, 0.05, 0);
      mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.14, 24), M.dark, jar, 0, 0.135, 0);
      mesh(new THREE.TubeGeometry(new Helix(16, 0.047, 0.07, 0.13), 16 * 18, 0.0042, 5), M.copper, jar);
      mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.014, 24), M.blueSteel, jar, 0, 0.135, 0);
      mesh(new THREE.TorusGeometry(0.051, 0.0022, 6, 32), M.blueLit, jar, 0, 0.135, 0).rotation.x = Math.PI / 2;
      mesh(new THREE.CylinderGeometry(0.058, 0.056, 0.03, 28), M.blueSteel, jar, 0, 0.215, 0);
      ring(jar, new THREE.SphereGeometry(0.005, 6, 4), M.brass, 0.05, 0.232, 8);
      for (const k of [-1, 1]) mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.17, 6), M.steel, jar, k * 0.062, 0.135, 0);
      mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.08, 8), M.brass, jar, 0, 0.27, 0);
      const ball = mesh(new THREE.SphereGeometry(0.02, 18, 14), M.ball, jar, 0, 0.315, 0); ball.castShadow = false; this.balls.push(ball);
      this.podTops.push(V(px, 0.13 + 0.315, pz));
      const bar = new THREE.CatmullRomCurve3([V(s * 0.12, 0.33, 0.02), V(s * 0.22, 0.37, 0.06), V(px, 0.36, pz)]);
      mesh(new THREE.TubeGeometry(bar, 16, 0.008, 8), M.brass, L2);
      const pb = new Bolt(0.0035, 0.05, this.bolts); this.podArcs.push(pb); L2.add(pb.group);
    }
    // ---- L3: a spark pair at the back: black ribbed insulator posts, small copper coils, brass balls with an arc between
    const L3 = this.lv.at(r, 3);
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.1, 0.13, -0.34); L3.add(g);
      mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.02, 16), M.blueSteel, g, 0, 0.01, 0);
      for (let k = 0; k < 5; k++) mesh(lathe([[0, 0], [0.016, 0], [0.026, 0.008], [0.016, 0.018], [0, 0.018]], 18), M.insul, g, 0, 0.02 + k * 0.018, 0);
      mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.05, 14), M.dark, g, 0, 0.135, 0);
      mesh(new THREE.TubeGeometry(new Helix(8, 0.016, 0.112, 0.046), 8 * 14, 0.0026, 4), M.copper, g);
      mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.04, 6), M.brass, g, 0, 0.18, 0);
      mesh(new THREE.SphereGeometry(0.016, 16, 12), M.brass, g, -s * 0.004, 0.2, 0);
    }
    this.gap3 = [V(-0.08, 0.33, -0.34), V(0.08, 0.33, -0.34)];
    this.gapArc3 = new Bolt(0.0035, 0.06, this.bolts); L3.add(this.gapArc3.group);
    // ---- L4: riveted armour skirts with blue-lit slits
    armour(this.lv.at(r, 4), { plate: M.blueSteel, trim: M.brass, lit: M.blueLit });
    // ---- L5 (unlock-only) "Storm Spire": gilded trim; the globe rises off the coil and hangs in the air, held there by
    // a plasma column from the coil and by arcs from three tall coil pylons that lean in round it; every pylon arcs into
    // the globe when it fires
    const L5 = this.lv.at(r, 5);
    this.inlay = masterwork(L5, new THREE.Color(0.3, 1.2, 3));
    const top = TeslaTower.ORB.y + TeslaTower.LIFT;
    for (const a of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) {
      const c = V(Math.cos(a), 0, Math.sin(a)), g = new THREE.Group(); g.position.set(c.x * 0.38, 0.13, c.z * 0.38); L5.add(g);
      mesh(lathe([[0, 0], [0.058, 0], [0.062, 0.012], [0.046, 0.03], [0, 0.03]], 24), M.blueSteel, g);
      for (let k = 0; k < 4; k++) mesh(lathe([[0, 0], [0.026, 0], [0.04, 0.01], [0.026, 0.022], [0, 0.022]], 20), M.ceramic, g, 0, 0.03 + k * 0.022, 0);
      mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.34, 20), M.lacquer, g, 0, 0.29, 0);
      mesh(new THREE.TubeGeometry(new Helix(34, 0.031, 0.13, 0.32), 34 * 16, 0.0028, 4), M.copper, g);
      for (const y of [0.13, 0.45]) mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.016, 20), GOLD, g, 0, y, 0);
      mesh(new THREE.TorusGeometry(0.036, 0.003, 6, 24), M.blueLit, g, 0, 0.29, 0).rotation.x = Math.PI / 2;
      mesh(new THREE.TorusGeometry(0.045, 0.016, 10, 28), GOLD, g, 0, 0.48, 0).rotation.x = Math.PI / 2;
      // an electrode arm curling in toward the globe, ending in a ball
      const tipL = V(-c.x * 0.13, 0.66, -c.z * 0.13), arm = new THREE.CatmullRomCurve3([V(0, 0.48, 0), V(0, 0.58, 0), V(-c.x * 0.04, 0.65, -c.z * 0.04), tipL]);
      mesh(new THREE.TubeGeometry(arm, 20, 0.006, 8), M.brass, g);
      const ball = mesh(new THREE.SphereGeometry(0.02, 16, 12), M.ball, g, tipL.x, tipL.y, tipL.z); ball.castShadow = false; this.balls.push(ball);
      this.pylonTips.push(V(c.x * 0.38 + tipL.x, 0.13 + tipL.y, c.z * 0.38 + tipL.z));
      for (let k = 0; k < 2; k++) { const b = new Bolt(0.0035, 0.06, this.bolts); this.tethers.push(b); L5.add(b.group); }
    }
    this.column = new Bolt(0.005, 0.07, this.bolts); L5.add(this.column.group); void top;
    this.lv.set(3);
    for (let i = 0; i < 4; i++) { const b = new Bolt(0.0045, 0.07, this.bolts); this.arcs.push(b); r.add(b.group); }
    this.light.position.set(0, 1.2, 0); r.add(this.light);
  }

  get level() { return this.lv.level; }
  setLevel(l: number) {
    this.lv.set(l); this.orS = [0.72, 0.82, 0.92, 1, 1.05][l - 1];
    this.bolts.flush();
    // smaller globes sit lower on the coil; at L5 it rises off it
    const y = l >= 5 ? TeslaTower.ORB.y + TeslaTower.LIFT : TeslaTower.ORB.y - TeslaTower.ORB_R * (1 - this.orS) * 1.05;
    this.globeG.position.y = y; this.globeG.scale.setScalar(this.orS); this.orbC.copy(TeslaTower.ORB).setY(y);
  }
  /** re-roll the arcs and tendrils (call ~14×/s), and animate the gauge and lamp */
  update(t: number, R: () => number, firing: boolean) {
    const L = this.lv.level;
    const O = this.orbC, OR = TeslaTower.ORB_R * this.orS;
    const onSphere = (az: number, el: number, rad: number) => O.clone().add(V(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).multiplyScalar(rad));
    this.tendrils.forEach((b, i) => {
      const a = i * 0.63 + t * 0.6 + R() * 0.35, e = Math.sin(i * 1.7 + t * 0.8) * 1.0;
      b.set(O.clone(), onSphere(a, e, OR * 0.93), R, 8, 0.03, 1);
    });
    // arcs crawling over the outside of the globe: a jagged path between two surface points, pressed onto the sphere
    this.crawl.forEach((b, i) => {
      const live = firing || R() < 0.75; b.visible = live; if (!live) return;
      const a = R() * Math.PI * 2, e = (R() - 0.3) * 1.2, d = 0.5 + R() * 0.7, h = R() * Math.PI * 2;
      const p0 = onSphere(a, e, OR * 1.01), p1 = onSphere(a + Math.cos(h) * d, e + Math.sin(h) * d * 0.7, OR * 1.01);
      b.warp = (p) => { p.sub(O).setLength(OR * (1.01 + 0.01 * R())).add(O); };
      b.set(p0, p1, R, 10, 0.04, 2); void i;
    });
    this.arcs.forEach((b, i) => {
      const live = firing || R() < 0.6; b.visible = live; if (!live) return;
      if (L < 3) { // no corona ring yet: discharges leap off the globe into the air
        const a = R() * Math.PI * 2, e = (R() - 0.2) * 1.2, from = O.clone().add(V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).multiplyScalar(OR));
        b.set(from, from.clone().add(V(Math.cos(a) * 0.1, 0.04 + R() * 0.1, Math.sin(a) * 0.1)), R, 8, 0.03, 1);
      } else if (L === 4 && i === 3 && R() < 0.6) { // a rod top crackles
        const p = this.rodTops[Math.floor(R() * 4)]; b.set(p, p.clone().add(V((R() - 0.5) * 0.12, 0.05 + R() * 0.1, (R() - 0.5) * 0.12)), R, 8, 0.03, 1);
      } else if (i < 2 || R() < 0.5) { // globe to an electrode
        const e = this.electrodes[Math.floor(R() * this.electrodes.length)];
        b.set(O.clone().add(e.clone().sub(O).setY(-0.15).normalize().multiplyScalar(OR)), e, R, 9, 0.035, 1, 0.02);
      } else { // a corona discharge into the air
        const a = R() * Math.PI * 2, from = this.electrodes[Math.floor(R() * this.electrodes.length)];
        b.set(from, from.clone().add(V(Math.cos(a) * 0.15, 0.06 + R() * 0.16, Math.sin(a) * 0.15)), R, 9, 0.05, 2);
      }
    });
    this.podArcs.forEach((b, i) => {
      const live = L >= 2 && (firing || R() < 0.5); b.visible = live; if (!live) return;
      const p = this.podTops[i];
      if (L >= 3 && R() < 0.35) b.set(p, this.electrodes[Math.floor(R() * this.electrodes.length)].clone().multiplyScalar(1), R, 10, 0.05, 2, 0.04); // jump to the ring
      else b.set(p, p.clone().add(V((R() - 0.5) * 0.12, 0.08 + R() * 0.1, (R() - 0.5) * 0.12)), R, 8, 0.03, 1);
    });
    const g3 = L >= 3 && (firing || R() < 0.8); this.gapArc3.visible = g3; if (g3) this.gapArc3.set(this.gap3[0], this.gap3[1], R, 7, 0.02, 1, 0.03);
    if (L >= 5) {
      // the globe bobs on its column; tethers from the pylons lick at it, and all of them lock on when it fires
      this.globeG.position.y = TeslaTower.ORB.y + TeslaTower.LIFT + Math.sin(t * 1.7) * 0.008; O.y = this.globeG.position.y;
      this.tethers.forEach((b, i) => {
        const p = this.pylonTips[i >> 1], main = i % 2 === 0, live = firing || (main ? R() < 0.7 : R() < 0.3); b.visible = live; if (!live) return;
        const q = main ? O.clone().add(p.clone().sub(O).normalize().multiplyScalar(OR)) : p.clone().add(V((R() - 0.5) * 0.14, 0.05 + R() * 0.12, (R() - 0.5) * 0.14));
        b.set(p, q, R, 10, main ? 0.035 : 0.03, main ? 2 : 1, main ? 0.03 : 0);
      });
      this.column.visible = true; this.column.set(V(0, 0.73, 0), O.clone().setY(O.y - OR * 0.95), R, 8, 0.02, firing ? 3 : 1);
    }
    const gapLive = firing || R() < 0.85; this.gapArc.visible = gapLive; if (gapLive) this.gapArc.set(this.gap[0], this.gap[1], R, 5, 0.012, 0, 0.006);
    this.needle.rotation.z = -0.9 + Math.sin(t * 0.6) * 0.15 + (R() - 0.5) * 0.06 + (firing ? 0.8 : 0);
    const blink = Math.sin(t * 5) > 0.2 ? 1 : 0.15; (this.lamp.material as THREE.MeshBasicMaterial).color.setRGB(3 * blink, 1.6 * blink, 0.3 * blink);
    const k = (0.85 + 0.25 * R()) * (firing ? 1.4 : 1); (this.core.material as THREE.MeshBasicMaterial).color.setRGB(1.2 * k, 2.4 * k, 3.6 * k);
    M.globeFill.opacity = 0.45 + 0.2 * R() + (firing ? 0.3 : 0);
    M.vent.color.setRGB(0.08 * k, 0.45 * k, 1.3 * k);
    for (const b of this.balls) (b.material as THREE.MeshBasicMaterial).color.setRGB(0.7 * k, 1.8 * k, 3 * k);
    if (this.inlay) this.inlay.color.setRGB(0.25 * k, 1.0 * k, 2.6 * k);
    this.bolts.flush();
  }
}
