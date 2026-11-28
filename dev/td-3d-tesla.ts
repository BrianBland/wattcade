// The Tesla tower (L3) for the 3D test page, built in code. Reads as a working machine at close range:
//   chamfered tread-plate plinth, corner buttresses, rubber feed cables, a pressure gauge and a warning lamp;
//   a ceramic insulator stack; a lacquered former wound with a real copper helix between brass flanges and straps;
//   a corona ring with electrodes; a glass orb with plasma tendrils inside; two Leyden-jar capacitors (L3) with
//   copper foil, brass terminals and glowing balls; and arcs drawn as glowing ribbons that branch and flicker.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { V, fbm, h2, hex, paint } from './td-3d-util';

// ---------- materials ----------
function metal(base: number, seed: number, rough: number, metalness: number, scratch = 0.4) {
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
const M = {
  plate: (() => { const m = metal(0x4a4842, 41, 0.5, 0.75); m.bumpMap = TREAD; m.bumpScale = 1.6; m.map!.repeat.set(1, 1); TREAD.repeat.set(5, 5); return m; })(),
  steel: metal(0x6e6a62, 42, 0.42, 0.8),
  dark: metal(0x2e2c2a, 43, 0.55, 0.7),
  brass: metal(0xb88c45, 44, 0.3, 0.92, 0.25),
  copper: metal(0xc46b3c, 45, 0.28, 0.95, 0.15),
  lacquer: new THREE.MeshPhysicalMaterial({ color: 0x1c1410, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.15 }),
  ceramic: new THREE.MeshPhysicalMaterial({ color: 0xe8dcc4, roughness: 0.25, clearcoat: 0.9 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.85 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: 0.05, roughness: 0.04, ior: 1.45, attenuationColor: new THREE.Color(0x7fb6ff), attenuationDistance: 0.6, clearcoat: 1, transparent: true }),
  jarGlass: new THREE.MeshPhysicalMaterial({ color: 0xbfd8ff, transmission: 0.9, thickness: 0.02, roughness: 0.08, ior: 1.4, transparent: true, opacity: 0.9 }),
  // HDR colours (>1) so the bloom pass picks them up
  plasma: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.6, 3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  plasmaCore: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 2.6, 3.6) }),
  ball: new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 3.6, 6) }),
  lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.3) }),
};
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; p.add(o); return o;
};
/** lathe from (radius, height) pairs */
const lathe = (pts: Array<[number, number]>, seg = 40) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
/** chamfered regular polygon slab (prism) of radius r, height h */
function chamferPoly(n: number, r: number, h: number, bevel: number): THREE.BufferGeometry {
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
function ring(parent: THREE.Object3D, inst: THREE.BufferGeometry, mat: THREE.Material, r: number, y: number, n: number, phase = 0) {
  const im = new THREE.InstancedMesh(inst, mat, n), m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + phase; m.makeTranslation(Math.cos(a) * r, y, Math.sin(a) * r); im.setMatrixAt(i, m); }
  im.castShadow = true; parent.add(im); return im;
}

// ---------- glowing ribbon bolts ----------
/** a lightning bolt drawn as two additive tubes (hot core + wide glow) along a jagged polyline */
export class Bolt {
  readonly group = new THREE.Group();
  private core = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 2.3, 3.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  private halo = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.45, 1.1), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  constructor(private width = 0.006) { this.group.add(this.halo, this.core); this.core.frustumCulled = this.halo.frustumCulled = false; }
  /** a bolt from a to b with `kinks` jagged joints and up to `forks` short branches */
  set(a: THREE.Vector3, b: THREE.Vector3, R: () => number, kinks = 9, amp = 0.05, forks = 2, arch = 0) {
    const pts: THREE.Vector3[] = [a.clone()];
    for (let i = 1; i < kinks; i++) {
      const t = i / kinks, q = a.clone().lerp(b, t);
      q.add(V((R() - 0.5) * amp, (R() - 0.5) * amp + Math.sin(t * Math.PI) * arch, (R() - 0.5) * amp)); pts.push(q);
    }
    pts.push(b.clone());
    const paths = [pts];
    for (let f = 0; f < forks; f++) {
      const i = 1 + Math.floor(R() * (pts.length - 2)), s = pts[i], dir = b.clone().sub(a).normalize();
      const end = s.clone().addScaledVector(dir, amp * 2).add(V((R() - 0.5) * amp * 3, (R() - 0.2) * amp * 3, (R() - 0.5) * amp * 3));
      paths.push([s.clone(), s.clone().lerp(end, 0.5).add(V((R() - 0.5) * amp, (R() - 0.5) * amp, (R() - 0.5) * amp)), end]);
    }
    const tubes = (w: number) => {
      const gs = paths.map((p, k) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p, false, 'catmullrom', 0.05), p.length * 3, w * (k ? 0.6 : 1), 5));
      const merged = mergeTubes(gs); gs.forEach((g) => g.dispose()); return merged;
    };
    this.core.geometry.dispose(); this.halo.geometry.dispose();
    this.core.geometry = tubes(this.width); this.halo.geometry = tubes(this.width * 3.2);
  }
  set visible(v: boolean) { this.group.visible = v; }
}
function mergeTubes(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0; for (const g of gs) n += g.index!.count;
  const pos: number[] = [], idx: number[] = []; let base = 0;
  for (const g of gs) {
    const p = g.attributes.position.array; for (let i = 0; i < p.length; i++) pos.push(p[i]);
    const ix = g.index!.array; for (let i = 0; i < ix.length; i++) idx.push(ix[i] + base);
    base += g.attributes.position.count;
  }
  void n;
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setIndex(idx); return out;
}

class Helix extends THREE.Curve<THREE.Vector3> {
  constructor(private turns: number, private r: number, private y0: number, private h: number) { super(); }
  getPoint(t: number, out = new THREE.Vector3()) { const a = t * this.turns * Math.PI * 2; return out.set(Math.cos(a) * this.r, this.y0 + t * this.h, Math.sin(a) * this.r); }
}

// ---------- the tower ----------
export class TeslaTower {
  readonly root = new THREE.Group();
  readonly light = new THREE.PointLight(0x5ab0ff, 2.5, 4.5, 1.6);
  /** world-space orb centre (where shots leave from) */
  readonly orbAt: THREE.Vector3;
  private tendrils: Bolt[] = []; private arcs: Bolt[] = []; private podArcs: Bolt[] = [];
  private needle: THREE.Object3D; private lamp: THREE.Mesh; private balls: THREE.Mesh[] = []; private core: THREE.Mesh;
  private electrodes: THREE.Vector3[] = []; private podTops: THREE.Vector3[] = [];
  private static ORB = V(0, 0.9, 0); private static ORB_R = 0.16;

  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r);
    // ---- plinth: chamfered tread-plate octagon on a dark footing, brass edge band, rivets
    mesh(chamferPoly(8, 0.52, 0.06, 0.012), M.dark, r);
    mesh(chamferPoly(8, 0.48, 0.08, 0.014), M.plate, r, 0, 0.05, 0);
    mesh(new THREE.TorusGeometry(0.46, 0.008, 6, 8), M.brass, r, 0, 0.125, 0).rotation.set(Math.PI / 2, 0, Math.PI / 8);
    ring(r, new THREE.SphereGeometry(0.011, 8, 6), M.brass, 0.445, 0.13, 32, Math.PI / 32);
    // corner buttresses (rounded) with bolt heads, between the cardinal points
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, g = new THREE.Group(); g.position.set(Math.cos(a) * 0.36, 0.13, Math.sin(a) * 0.36); g.rotation.y = -a; r.add(g);
      const b = mesh(new RoundedBoxGeometry(0.13, 0.09, 0.07, 3, 0.012), M.steel, g, 0, 0.04, 0); b.rotation.z = 0.35;
      for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.012, 6), M.brass, g, 0.02 + s * 0.035, 0.065 - s * 0.012, 0.037).rotation.x = Math.PI / 2;
    }
    // second tier: dark steel octagon carrying the insulator stack
    mesh(chamferPoly(8, 0.3, 0.07, 0.012), M.steel, r, 0, 0.13, 0);
    ring(r, new THREE.CylinderGeometry(0.012, 0.012, 0.012, 6), M.brass, 0.265, 0.205, 16);
    // rubber feed cables coming in from the pad edge, with brass ferrules
    for (const s of [-1, 1]) {
      const c = new THREE.CatmullRomCurve3([V(s * 0.12, 0.02, 0.55), V(s * 0.12, 0.05, 0.44), V(s * 0.1, 0.12, 0.36), V(s * 0.08, 0.17, 0.27)]);
      mesh(new THREE.TubeGeometry(c, 24, 0.022, 10), M.rubber, r);
      mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 14), M.brass, r, s * 0.08, 0.175, 0.265).rotation.x = 1.1;
    }
    // pressure gauge on the front of the tier, and an amber warning lamp beside it
    const gauge = new THREE.Group(); gauge.position.set(0.0, 0.17, 0.3); gauge.rotation.x = -0.25; r.add(gauge);
    mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 24), M.brass, gauge).rotation.x = Math.PI / 2;
    const face = paint(64, 64, (x, y) => { const dx = x - 32, dy = y - 32, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx); const tick = d > 22 && d < 28 && Math.abs(((a / (Math.PI / 8)) % 1 + 1) % 1 - 0.5) > 0.42 ? 1 : 0; const red = d > 22 && d < 28 && a > 0.3 && a < 1.2 ? 1 : 0; return red ? [200, 40, 30] : tick ? [40, 34, 28] : [236, 226, 204]; });
    const fm = mesh(new THREE.CircleGeometry(0.037, 24), new THREE.MeshStandardMaterial({ map: face, roughness: 0.4 }), gauge, 0, 0, 0.011);
    fm.castShadow = false;
    this.needle = new THREE.Group(); this.needle.position.z = 0.013; gauge.add(this.needle);
    mesh(new THREE.BoxGeometry(0.003, 0.03, 0.002), new THREE.MeshBasicMaterial({ color: 0x8a1a10 }), this.needle, 0, 0.013, 0);
    mesh(new THREE.SphereGeometry(0.035, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 0.95, roughness: 0.02, thickness: 0.005, transparent: true }), gauge, 0, 0, 0.011).rotation.x = Math.PI / 2;
    this.lamp = mesh(new THREE.SphereGeometry(0.016, 14, 10), M.lamp, r, 0.09, 0.2, 0.25); this.lamp.castShadow = false;
    mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.015, 12), M.brass, r, 0.09, 0.19, 0.25);
    // ---- insulator stack: ceramic sheds
    for (let i = 0; i < 3; i++) mesh(lathe([[0, 0], [0.11, 0], [0.13, 0.012], [0.09, 0.03], [0.1, 0.042], [0, 0.042]], 36), M.ceramic, r, 0, 0.2 + i * 0.035, 0);
    // ---- secondary coil: lacquered former, brass flanges, a real copper helix, vertical brass straps
    const y0 = 0.31, y1 = 0.66;
    mesh(lathe([[0, 0], [0.15, 0], [0.155, 0.012], [0.13, 0.03], [0, 0.03]], 40), M.brass, r, 0, y0 - 0.02, 0);
    mesh(new THREE.CylinderGeometry(0.1, 0.1, y1 - y0, 32), M.lacquer, r, 0, (y0 + y1) / 2, 0);
    const turns = 30;
    mesh(new THREE.TubeGeometry(new Helix(turns, 0.106, y0 + 0.015, y1 - y0 - 0.03), turns * 24, 0.0065, 6), M.copper, r);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, x = Math.cos(a) * 0.118, z = Math.sin(a) * 0.118;
      const st = mesh(new THREE.BoxGeometry(0.018, y1 - y0 + 0.02, 0.006), M.brass, r, x, (y0 + y1) / 2, z); st.rotation.y = -a + Math.PI / 2;
      for (const yy of [y0 + 0.01, (y0 + y1) / 2, y1 - 0.01]) mesh(new THREE.SphereGeometry(0.006, 8, 6), M.steel, r, Math.cos(a) * 0.123, yy, Math.sin(a) * 0.123);
    }
    mesh(lathe([[0, 0], [0.13, 0], [0.15, 0.015], [0.15, 0.025], [0.11, 0.04], [0.07, 0.06], [0, 0.06]], 40), M.brass, r, 0, y1 - 0.005, 0);
    // ---- corona ring with electrodes around the orb's waist
    const ry = 0.76;
    mesh(new THREE.TorusGeometry(0.19, 0.016, 12, 48), M.brass, r, 0, ry, 0).rotation.x = Math.PI / 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
      const e = mesh(new THREE.ConeGeometry(0.008, 0.07, 8), M.steel, r, x * 0.23, ry, z * 0.23); e.rotation.z = -Math.PI / 2; e.rotation.y = -a; e.quaternion.setFromUnitVectors(V(0, 1, 0), V(x, 0.25, z).normalize());
      this.electrodes.push(V(x * 0.27, ry + 0.012, z * 0.27));
    }
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.3; const s = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 8), M.brass, r, Math.cos(a) * 0.12, ry - 0.03, Math.sin(a) * 0.12); s.quaternion.setFromUnitVectors(V(0, 1, 0), V(Math.cos(a) * 0.7, 1, Math.sin(a) * 0.7).normalize()); }
    // ---- glass orb with a plasma core and tendrils
    const O = TeslaTower.ORB, OR = TeslaTower.ORB_R;
    mesh(lathe([[0, 0], [0.07, 0], [0.08, 0.02], [0.06, 0.04], [0, 0.04]], 32), M.brass, r, 0, O.y - OR - 0.02, 0);
    const glass = mesh(new THREE.SphereGeometry(OR, 48, 32), M.glass, r, O.x, O.y, O.z); glass.castShadow = false;
    this.core = mesh(new THREE.SphereGeometry(0.03, 20, 14), M.plasmaCore, r, O.x, O.y, O.z); this.core.castShadow = false;
    for (let i = 0; i < 7; i++) { const b = new Bolt(0.0035); this.tendrils.push(b); r.add(b.group); }
    // ---- L3: two Leyden-jar capacitors on ceramic feet, linked to the coil base by brass bars
    for (const s of [-1, 1]) {
      const px = s * 0.33, pz = 0.08, jar = new THREE.Group(); jar.position.set(px, 0.13, pz); r.add(jar);
      mesh(lathe([[0, 0], [0.07, 0], [0.08, 0.012], [0.06, 0.025], [0.065, 0.035], [0, 0.035]], 28), M.ceramic, jar);
      mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.12, 28), M.copper, jar, 0, 0.1, 0); // foil
      const jg = mesh(new THREE.CylinderGeometry(0.06, 0.058, 0.18, 32, 1, true), M.jarGlass, jar, 0, 0.125, 0); jg.castShadow = false;
      mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.016, 28), M.brass, jar, 0, 0.222, 0);
      mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 8), M.brass, jar, 0, 0.27, 0);
      const ball = mesh(new THREE.SphereGeometry(0.022, 18, 14), M.ball, jar, 0, 0.32, 0); ball.castShadow = false; this.balls.push(ball);
      this.podTops.push(V(px, 0.13 + 0.32, pz));
      const bar = new THREE.CatmullRomCurve3([V(s * 0.12, 0.33, 0.02), V(s * 0.22, 0.36, 0.06), V(px, 0.355, pz)]);
      mesh(new THREE.TubeGeometry(bar, 16, 0.009, 8), M.brass, r);
      const pb = new Bolt(0.004); this.podArcs.push(pb); r.add(pb.group);
    }
    for (let i = 0; i < 3; i++) { const b = new Bolt(0.0055); this.arcs.push(b); r.add(b.group); }
    this.light.position.set(0, 1.25, 0); r.add(this.light);
    this.orbAt = r.localToWorld(O.clone());
  }

  /** re-roll the arcs and tendrils (call ~14×/s), and animate the gauge and lamp */
  update(t: number, R: () => number, firing: boolean) {
    const O = TeslaTower.ORB, OR = TeslaTower.ORB_R;
    this.tendrils.forEach((b, i) => {
      const a = i * 0.9 + t * 0.7 + R() * 0.4, e = Math.sin(i * 1.7 + t * 0.9) * 0.9;
      const end = O.clone().add(V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).multiplyScalar(OR * 0.94));
      b.set(O.clone(), end, R, 6, 0.035, 1);
    });
    this.arcs.forEach((b, i) => {
      const live = firing || R() < 0.7; b.visible = live; if (!live) return;
      if (i === 0 || R() < 0.5) { // orb to an electrode
        const e = this.electrodes[Math.floor(R() * this.electrodes.length)];
        b.set(O.clone().add(e.clone().sub(O).setY(0).normalize().multiplyScalar(OR)), e, R, 7, 0.04, 1, 0.03);
      } else { // a corona discharge into the air
        const a = R() * Math.PI * 2, from = this.electrodes[Math.floor(R() * this.electrodes.length)];
        b.set(from, from.clone().add(V(Math.cos(a) * 0.16, 0.05 + R() * 0.18, Math.sin(a) * 0.16)), R, 6, 0.05, 2);
      }
    });
    this.podArcs.forEach((b, i) => {
      const live = R() < 0.55; b.visible = live; if (!live) return;
      const p = this.podTops[i]; b.set(p, p.clone().add(V((R() - 0.5) * 0.12, 0.08 + R() * 0.1, (R() - 0.5) * 0.12)), R, 5, 0.03, 1);
    });
    this.needle.rotation.z = -0.9 + Math.sin(t * 0.6) * 0.15 + (R() - 0.5) * 0.06 + (firing ? 0.8 : 0);
    const blink = Math.sin(t * 5) > 0.2 ? 1 : 0.15; (this.lamp.material as THREE.MeshBasicMaterial).color.setRGB(3 * blink, 1.6 * blink, 0.3 * blink);
    const k = 0.85 + 0.25 * R(); (this.core.material as THREE.MeshBasicMaterial).color.setRGB(1.8 * k, 2.6 * k, 3.6 * k);
    for (const b of this.balls) (b.material as THREE.MeshBasicMaterial).color.setRGB(1.1 * k, 1.9 * k, 3 * k);
  }
}
