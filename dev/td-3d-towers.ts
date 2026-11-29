// The Flamethrower, Prism Lens and Mortar towers (L3) for the 3D test page, built in code to sit beside the Tesla:
// the same riveted tread-plate plinth, each in its own colour and with its own weapon on top.
//   Flamethrower (red): an aiming head carrying two upright copper fuel tanks with gauges and spiked caps, a firebox
//     glowing through its grate, copper feed pipes, and a finned barrel ending in a wide flat duckbill nozzle with a
//     pilot flame in its mouth. It fires a roaring jet of flame (particles from the shared Lobber).
//   Prism Lens (purple): a tall faceted violet crystal with a glowing heart, held up by four curved brass claws, two
//     brass focusing rings turning round it, and two smaller L3 crystals on lit conduits. It charges, then fires its
//     beam from the crystal's centre.
//   Mortar (hazard yellow): a turret ring wrapped in yellow and black chevrons, two trunnion cheeks holding a stubby
//     banded barrel up at about 50 degrees with recoil pistons beneath, an ember glow deep in the bore, and a rack of
//     ready shells. It kicks back on each shot and settles again.
import * as THREE from 'three';
import { ParametricGeometry } from 'three/examples/jsm/geometries/ParametricGeometry.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { M, chamferPoly, lathe, mesh, metal, ring } from './td-3d-tesla';
import { V, fbm, paint, smooth } from './td-3d-util';

const hdr = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });
const add = (r: number, g: number, b: number, o = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
const gaugeFace = paint(64, 64, (x, y) => { const dx = x - 32, dy = y - 32, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx); const tick = d > 22 && d < 28 && Math.abs(((a / (Math.PI / 8)) % 1 + 1) % 1 - 0.5) > 0.42 ? 1 : 0; const red = d > 22 && d < 28 && a > 0.3 && a < 1.2 ? 1 : 0; return red ? [200, 40, 30] : tick ? [40, 34, 28] : [236, 226, 204]; });
/** a small round gauge facing +Z, with a needle the caller can turn */
function gauge(parent: THREE.Object3D, r: number): THREE.Object3D {
  const g = new THREE.Group(); parent.add(g);
  mesh(new THREE.CylinderGeometry(r, r, r * 0.5, 24), M.brass, g).rotation.x = Math.PI / 2;
  const f = mesh(new THREE.CircleGeometry(r * 0.82, 24), new THREE.MeshStandardMaterial({ map: gaugeFace, roughness: 0.4 }), g, 0, 0, r * 0.26); f.castShadow = false;
  const needle = new THREE.Group(); needle.position.z = r * 0.3; g.add(needle);
  mesh(new THREE.BoxGeometry(r * 0.08, r * 0.7, r * 0.05), new THREE.MeshBasicMaterial({ color: 0x8a1a10 }), needle, 0, r * 0.3, 0);
  g.userData.needle = needle; return g;
}
/** the shared base: dark footing, tread-plate octagon, brass band and rivets, vents lit in the tower's colour, pipe stubs */
function plinth(r: THREE.Object3D, vent: THREE.Material) {
  mesh(chamferPoly(8, 0.52, 0.06, 0.012), M.dark, r);
  mesh(chamferPoly(8, 0.48, 0.08, 0.014), M.plate, r, 0, 0.05, 0);
  mesh(new THREE.TorusGeometry(0.46, 0.008, 6, 8), M.brass, r, 0, 0.125, 0).rotation.set(Math.PI / 2, 0, Math.PI / 8);
  ring(r, new THREE.SphereGeometry(0.011, 8, 6), M.brass, 0.445, 0.13, 32, Math.PI / 32);
  const slit = new THREE.BoxGeometry(0.05, 0.007, 0.006);
  for (let i = 0; i < 8; i++) {
    if (i % 4 === 0) continue;
    const a = (i / 8) * Math.PI * 2, ap = 0.48 * Math.cos(Math.PI / 8) - 0.012;
    for (let k = 0; k < 3; k++) { const v = mesh(slit, vent, r, Math.cos(a) * ap, 0.072 + k * 0.016, Math.sin(a) * ap); v.rotation.y = -a - Math.PI / 2; v.castShadow = false; }
  }
  for (const s of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(s * 0.47, 0.08, 0); r.add(g);
    mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 18), M.copper, g).rotation.z = Math.PI / 2;
    for (const x of [-0.04, 0.05]) mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.014, 18), M.brass, g, x * s, 0, 0).rotation.z = Math.PI / 2;
  }
}
const tube = (pts: THREE.Vector3[], r: number, m: THREE.Material, parent: THREE.Object3D, seg = 24) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 10), m, parent);
/** yaw a head group so its +Z points at a world target */
function aimYaw(head: THREE.Object3D, target: THREE.Vector3, k: number) {
  head.parent!.updateWorldMatrix(true, false);
  const p = head.parent!.worldToLocal(target.clone()), want = Math.atan2(p.x, p.z);
  let d = want - head.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); head.rotation.y += d * k;
}

export interface Tower { readonly root: THREE.Group; readonly light: THREE.PointLight; setVisible(v: boolean): void }

// ---------- Flamethrower ----------
const GRATE = paint(64, 64, (x, y) => { const bar = (x % 12) < 4 ? 1 : 0, n = fbm(x / 6, y / 6, 31); const hot = 0.55 + n * 0.6; return bar ? [30, 22, 18] : [255 * hot, 110 * hot * hot, 20 * hot]; });
/** the duckbill: a round throat flattening and flaring into a wide flat mouth, along +Z */
function duckbillGeo(len: number, r0: number, w1: number, h1: number): THREE.BufferGeometry {
  return new ParametricGeometry((u: number, v: number, out: THREE.Vector3) => {
    const a = u * Math.PI * 2, f = v ** 1.2, w = r0 + (w1 - r0) * f, h = r0 + (h1 - r0) * Math.min(1, v * 1.8), lip = v > 0.94 ? (v - 0.94) * 0.4 : 0;
    out.set(Math.cos(a) * (w + lip), Math.sin(a) * (h + lip * 0.5), v * len);
  }, 32, 12);
}
export class Flamethrower implements Tower {
  readonly root = new THREE.Group(); readonly light = new THREE.PointLight(0xff7a2a, 0, 3.5, 1.6);
  private head = new THREE.Group(); private grate: THREE.MeshBasicMaterial; private pilot: THREE.Mesh; private mouth: THREE.MeshBasicMaterial;
  private needles: THREE.Object3D[] = []; private heat = 0; private muzzleLocal = V(0, 0, 0);
  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r);
    plinth(r, hdr(2.2, 0.6, 0.1));
    // turntable
    mesh(chamferPoly(8, 0.3, 0.06, 0.012), M.dark, r, 0, 0.13, 0);
    mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.04, 40), M.steel, r, 0, 0.2, 0);
    ring(r, new THREE.CylinderGeometry(0.01, 0.01, 0.012, 6), M.brass, 0.23, 0.205, 16);
    const h = this.head; h.position.y = 0.22; r.add(h);
    mesh(new RoundedBoxGeometry(0.4, 0.05, 0.3, 3, 0.015), M.dark, h, 0, 0.02, -0.03);
    // two upright fuel tanks at the back corners: copper with brass bands, domed tops and spiked caps
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.15, 0.045, -0.1); h.add(g);
      mesh(lathe([[0, 0], [0.065, 0], [0.072, 0.02], [0.072, 0.22], [0.06, 0.27], [0.03, 0.295], [0, 0.3]], 32), M.copper, g);
      for (const y of [0.05, 0.13, 0.21]) mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.014, 32), M.brass, g, 0, y, 0);
      ring(g, new THREE.SphereGeometry(0.004, 6, 4), M.steel, 0.076, 0.13, 14);
      mesh(lathe([[0, 0], [0.016, 0], [0.012, 0.02], [0.004, 0.07], [0, 0.085]], 12), M.brass, g, 0, 0.295, 0);
      const gg = gauge(g, 0.03); gg.position.set(-s * 0.03, 0.2, 0.072); gg.rotation.y = -s * 0.35; this.needles.push(gg.userData.needle);
      // feed pipe from the tank foot round into the firebox
      tube([V(s * 0.15, 0.08, -0.04), V(s * 0.15, 0.06, 0.02), V(s * 0.09, 0.07, 0.04), V(s * 0.05, 0.1, 0.03)], 0.012, M.copper, h);
      mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 14), M.brass, h, s * 0.15, 0.08, -0.04);
    }
    // firebox between the tanks, glowing through a front grate
    mesh(new RoundedBoxGeometry(0.14, 0.17, 0.14, 3, 0.012), M.blueSteel, h, 0, 0.13, -0.01);
    this.grate = new THREE.MeshBasicMaterial({ map: GRATE, color: new THREE.Color(1.6, 1.6, 1.6) });
    mesh(new THREE.PlaneGeometry(0.09, 0.09), this.grate, h, 0, 0.13, 0.061).castShadow = false;
    for (const y of [0.045, 0.215]) mesh(new THREE.BoxGeometry(0.15, 0.012, 0.15), M.brass, h, 0, y, -0.01);
    mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.08, 14), M.dark, h, 0, 0.25, -0.04); // flue
    // barrel: from the firebox forward, cooling fins, brass collars, then the duckbill
    const bz = 0.06, by = 0.09;
    mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.22, 20).rotateX(Math.PI / 2), M.steel, h, 0, by, bz + 0.11);
    for (let i = 0; i < 6; i++) mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.006, 20).rotateX(Math.PI / 2), M.dark, h, 0, by, bz + 0.05 + i * 0.024);
    for (const z of [bz + 0.02, bz + 0.2]) mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.02, 20).rotateX(Math.PI / 2), M.brass, h, 0, by, z);
    tube([V(0, 0.07, 0.05), V(0, 0.04, 0.12), V(0, 0.05, 0.2), V(0, 0.075, 0.24)], 0.008, M.copper, h, 16); // pilot line
    const bill = mesh(duckbillGeo(0.13, 0.034, 0.11, 0.012), metal(0x5a524a, 47, 0.4, 0.85), h, 0, by, bz + 0.21);
    (bill.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    this.mouth = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.8, 0.12) });
    const m = mesh(new THREE.CircleGeometry(1, 24), this.mouth, h, 0, by, bz + 0.335); m.scale.set(0.1, 0.009, 1); m.castShadow = false;
    this.muzzleLocal.set(0, by, bz + 0.345);
    this.pilot = mesh(new THREE.ConeGeometry(0.012, 0.05, 10).rotateX(Math.PI / 2).translate(0, 0, 0.025), add(2.5, 0.9, 0.2, 0.8), h, 0, by, bz + 0.34);
    this.pilot.castShadow = false;
    this.light.position.set(0, 0.5, 0.2); h.add(this.light);
  }
  /** the nozzle mouth and the way it points, in world space */
  muzzle() { const p = this.head.localToWorld(this.muzzleLocal.clone()), d = V(0, 0, 1).transformDirection(this.head.matrixWorld); return { p, d }; }
  update(t: number, dt: number, target: THREE.Vector3 | null, firing: boolean) {
    if (target) aimYaw(this.head, target, Math.min(1, dt * 6)); this.root.updateMatrixWorld();
    this.heat += ((firing ? 1 : 0) - this.heat) * Math.min(1, dt * (firing ? 8 : 2));
    const f = 0.8 + 0.2 * Math.sin(t * 31) * Math.sin(t * 13);
    this.grate.color.setScalar((1.2 + this.heat * 1.4) * f);
    this.mouth.color.setRGB((2.2 + this.heat * 2) * f, (0.7 + this.heat * 0.8) * f, 0.12);
    this.pilot.scale.set(1, 1, (0.8 + 0.4 * Math.sin(t * 40) * Math.sin(t * 17)) * (1 - this.heat * 0.7));
    this.needles.forEach((n, i) => { n.rotation.z = -0.6 + 0.12 * Math.sin(t * 0.7 + i) - this.heat * 0.9; });
    this.light.intensity = (0.25 + this.heat * 1.4) * f;
  }
  setVisible(v: boolean) { this.root.visible = v; }
}

// ---------- Prism Lens ----------
const crystalGeo = (r: number, below: number, mid: number, top: number) => {
  const g = lathe([[0, -below], [r * 0.7, -below * 0.55], [r, 0], [r * 0.92, mid], [0, top]], 6); g.computeVertexNormals(); return g;
};
export class PrismLens implements Tower {
  readonly root = new THREE.Group(); readonly light = new THREE.PointLight(0xb060ff, 1, 3.5, 1.6);
  private heart: THREE.MeshBasicMaterial; private rings: THREE.Object3D[] = []; private conduit: THREE.MeshBasicMaterial; private glowShell: THREE.MeshBasicMaterial;
  private smallHearts: THREE.MeshBasicMaterial[] = []; private crystal = new THREE.Group(); private charge = 0;
  static CENTRE = V(0, 0.62, 0);
  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r);
    const vent = hdr(1.4, 0.25, 2.4); plinth(r, vent);
    const violetSteel = metal(0x2e2638, 48, 0.32, 0.85, 0.2);
    mesh(chamferPoly(8, 0.3, 0.07, 0.012), violetSteel, r, 0, 0.13, 0);
    ring(r, new THREE.CylinderGeometry(0.012, 0.012, 0.012, 6), M.brass, 0.265, 0.205, 16);
    // pedestal: stacked brass and dark collars up to a cup
    mesh(lathe([[0, 0], [0.16, 0], [0.17, 0.02], [0.12, 0.05], [0.08, 0.12], [0.075, 0.24], [0.1, 0.27], [0.11, 0.3], [0, 0.3]], 40), violetSteel, r, 0, 0.2, 0);
    for (const y of [0.27, 0.36, 0.46]) mesh(new THREE.TorusGeometry(0.08, 0.008, 8, 40), M.brass, r, 0, y, 0).rotation.x = Math.PI / 2;
    this.conduit = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.25, 2.4) });
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 8), this.conduit, r, Math.cos(a) * 0.082, 0.36, Math.sin(a) * 0.082).castShadow = false; }
    // four curved brass claws rising out of the cup to grip the crystal's waist
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      tube([V(c * 0.1, 0.48, s * 0.1), V(c * 0.15, 0.53, s * 0.15), V(c * 0.13, 0.62, s * 0.13), V(c * 0.085, 0.68, s * 0.085)], 0.011, M.brass, r, 20);
      const tip = mesh(new THREE.ConeGeometry(0.01, 0.04, 8), M.brass, r, c * 0.075, 0.7, s * 0.075); tip.quaternion.setFromUnitVectors(V(0, 1, 0), V(-c, 0.6, -s).normalize());
      mesh(new THREE.SphereGeometry(0.016, 12, 10), M.brass, r, c * 0.15, 0.53, s * 0.15);
    }
    // the crystal: faceted violet glass round a glowing heart
    const C = PrismLens.CENTRE; this.crystal.position.copy(C); r.add(this.crystal);
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x9a30ff, roughness: 0.06, metalness: 0, transmission: 0.4, thickness: 0.2, ior: 1.6, iridescence: 0.5, clearcoat: 1, emissive: 0x6a12d0, emissiveIntensity: 0.9, flatShading: true, transparent: true, opacity: 0.92, attenuationColor: new THREE.Color(0x8a20ff), attenuationDistance: 0.3 });
    const cg = crystalGeo(0.085, 0.16, 0.2, 0.42);
    const cm = mesh(cg, glass, this.crystal); cm.renderOrder = 3;
    this.heart = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.4, 3) });
    mesh(crystalGeo(0.035, 0.08, 0.1, 0.24), this.heart, this.crystal).castShadow = false;
    this.glowShell = add(0.5, 0.1, 1, 0.35);
    const sh = mesh(crystalGeo(0.1, 0.18, 0.22, 0.46), this.glowShell, this.crystal); sh.castShadow = false; sh.renderOrder = 4;
    // focusing rings that turn round the crystal, studded with small brass knobs
    for (const [y, rad] of [[0.55, 0.15], [0.84, 0.11]]) {
      const g = new THREE.Group(); g.position.y = y; r.add(g); this.rings.push(g);
      mesh(new THREE.TorusGeometry(rad, 0.009, 8, 48), M.brass, g).rotation.x = Math.PI / 2;
      ring(g, new THREE.OctahedronGeometry(0.012), glass, rad, 0, 6);
      for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; mesh(new THREE.BoxGeometry(0.03, 0.012, 0.012), M.dark, g, Math.cos(a) * (rad + 0.012), 0, Math.sin(a) * (rad + 0.012)).rotation.y = -a; }
    }
    // L3: two smaller crystals in brass sockets, fed by lit conduits from the pedestal
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.3, 0.13, 0.06); r.add(g);
      mesh(lathe([[0, 0], [0.07, 0], [0.075, 0.03], [0.05, 0.08], [0.045, 0.16], [0.06, 0.18], [0, 0.18]], 24), violetSteel, g);
      mesh(new THREE.TorusGeometry(0.05, 0.006, 6, 24), M.brass, g, 0, 0.17, 0).rotation.x = Math.PI / 2;
      const sc = mesh(crystalGeo(0.04, 0.05, 0.09, 0.2), glass, g, 0, 0.24, 0); sc.renderOrder = 3; sc.rotation.z = -s * 0.12;
      const hm = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.3, 2.4) }); this.smallHearts.push(hm);
      mesh(crystalGeo(0.016, 0.025, 0.045, 0.11), hm, g, 0, 0.24, 0).rotation.z = -s * 0.12;
      tube([V(s * 0.25, 0.3, 0.06), V(s * 0.18, 0.36, 0.04), V(s * 0.1, 0.36, 0.01)], 0.007, this.conduit, r, 14);
    }
    this.light.position.copy(C).add(V(0, 0.2, 0)); r.add(this.light);
  }
  /** where the beam leaves: the crystal's centre */
  get beamAt() { return this.root.localToWorld(PrismLens.CENTRE.clone().add(V(0, 0.06, 0))); }
  /** charging: 0..1 ramps up before a shot; firing: the beam is on */
  update(t: number, dt: number, charging: boolean, firing: boolean) {
    this.charge = firing ? 1 : charging ? Math.min(1, this.charge + dt * 2.5) : Math.max(0, this.charge - dt * 1.5);
    const p = 0.85 + 0.15 * Math.sin(t * 2.2), k = p + this.charge * 1.6 + (firing ? 0.8 * Math.sin(t * 90) ** 2 : 0);
    this.heart.color.setRGB(1.6 * k, 0.4 * k, 3 * k); this.glowShell.opacity = 0.2 + 0.3 * this.charge;
    this.conduit.color.setRGB(1.2 * k, 0.25 * k, 2.4 * k); for (const m of this.smallHearts) m.color.setRGB(1.2 * k, 0.3 * k, 2.4 * k);
    this.rings[0].rotation.y = t * (0.4 + this.charge * 3); this.rings[1].rotation.y = -t * (0.6 + this.charge * 4);
    this.crystal.rotation.y = t * 0.15; this.crystal.position.y = PrismLens.CENTRE.y + Math.sin(t * 1.3) * 0.006;
    this.light.intensity = 0.6 + this.charge * 2.5;
  }
  setVisible(v: boolean) { this.root.visible = v; }
}

// ---------- Mortar ----------
const HAZARD = paint(256, 32, (x, y) => { const s = ((x + y) % 32) < 16; const n = 0.85 + fbm(x / 6, y / 6, 61) * 0.3; return s ? [232 * n, 190 * n, 30 * n] : [26 * n, 24 * n, 20 * n]; });
HAZARD.wrapS = THREE.RepeatWrapping; HAZARD.repeat.set(4, 1);
export class Mortar implements Tower {
  readonly root = new THREE.Group(); readonly light = new THREE.PointLight(0xffb040, 0, 3, 1.6);
  private head = new THREE.Group(); private pivot = new THREE.Group(); private barrel = new THREE.Group(); private ember: THREE.MeshBasicMaterial; private lamp: THREE.MeshBasicMaterial;
  private kick = 0; private kickV = 0; private flash = 0; static ELEV = 0.9;
  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r);
    plinth(r, hdr(2.4, 1.5, 0.15));
    // turret ring wrapped in hazard chevrons
    mesh(chamferPoly(8, 0.32, 0.08, 0.012), M.dark, r, 0, 0.13, 0);
    const band = mesh(new THREE.CylinderGeometry(0.315, 0.315, 0.045, 8, 1, true), new THREE.MeshStandardMaterial({ map: HAZARD, roughness: 0.6, metalness: 0.3 }), r, 0, 0.17, 0); band.rotation.y = Math.PI / 8;
    const h = this.head; h.position.y = 0.21; r.add(h);
    mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.05, 8), M.steel, h, 0, 0.025, 0).rotation.y = Math.PI / 8;
    ring(h, new THREE.CylinderGeometry(0.011, 0.011, 0.012, 6), M.brass, 0.225, 0.055, 16);
    // two trunnion cheeks holding the barrel's pivot
    for (const s of [-1, 1]) {
      mesh(new RoundedBoxGeometry(0.05, 0.18, 0.2, 3, 0.012), M.blueSteel, h, s * 0.12, 0.13, 0);
      mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 20).rotateZ(Math.PI / 2), M.brass, h, s * 0.12, 0.17, 0);
    }
    this.pivot.position.set(0, 0.17, 0); h.add(this.pivot); this.pivot.rotation.x = -Mortar.ELEV;
    this.pivot.add(this.barrel);
    // the barrel along +Z from the pivot: breech cap, banded tube, muzzle ring, a dark bore with embers deep inside
    mesh(new THREE.SphereGeometry(0.085, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2), M.dark, this.barrel, 0, 0, -0.06);
    const outer = lathe([[0.085, -0.06], [0.085, 0.0], [0.078, 0.06], [0.072, 0.26], [0.086, 0.27], [0.088, 0.31], [0.064, 0.315], [0.06, 0.1]], 32);
    outer.rotateX(Math.PI / 2); mesh(outer, metal(0x3d3b36, 49, 0.45, 0.8), this.barrel);
    for (const z of [0.02, 0.1, 0.18]) mesh(new THREE.CylinderGeometry(0.084, 0.084, 0.018, 32, 1, true).rotateX(Math.PI / 2), M.brass, this.barrel, 0, 0, z);
    mesh(new THREE.CylinderGeometry(0.0855, 0.0855, 0.012, 32, 1, true).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: HAZARD, roughness: 0.6, side: THREE.DoubleSide }), this.barrel, 0, 0, 0.245);
    this.ember = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.3, 0.05) });
    mesh(new THREE.CircleGeometry(0.06, 24), this.ember, this.barrel, 0, 0, 0.04).castShadow = false;
    // recoil pistons under the barrel
    for (const s of [-1, 1]) {
      mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 12).rotateX(Math.PI / 2), M.steel, this.barrel, s * 0.05, -0.075, 0.08);
    }
    // ready rack: three shells standing at the back, yellow-banded like the one in flight
    const shell = lathe([[0, -0.07], [0.018, -0.065], [0.024, -0.04], [0.026, 0.0], [0.024, 0.03], [0.016, 0.055], [0.006, 0.07], [0, 0.072]], 18);
    const shellM = metal(0x3b3f33, 50, 0.5, 0.6), yel = new THREE.MeshStandardMaterial({ color: 0xe8c22a, roughness: 0.45, metalness: 0.3 });
    mesh(new RoundedBoxGeometry(0.2, 0.03, 0.07, 2, 0.008), M.dark, h, 0, 0.065, -0.17);
    for (let i = 0; i < 3; i++) { const x = (i - 1) * 0.06; mesh(shell, shellM, h, x, 0.15, -0.17); mesh(new THREE.CylinderGeometry(0.0262, 0.0262, 0.014, 18), yel, h, x, 0.162, -0.17); }
    mesh(new THREE.BoxGeometry(0.2, 0.012, 0.012), M.brass, h, 0, 0.13, -0.135);
    // amber warning lamp on the ring
    this.lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.2) });
    mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.02, 14), M.dark, r, 0.24, 0.2, 0.17);
    mesh(new THREE.SphereGeometry(0.017, 14, 10), this.lamp, r, 0.24, 0.225, 0.17).castShadow = false;
    this.light.position.set(0, 0.6, 0.2); h.add(this.light);
  }
  /** the muzzle mouth, world space */
  muzzle() { this.root.updateMatrixWorld(true); return this.barrel.localToWorld(V(0, 0, 0.33)); }
  fire() { this.kickV = -2.6; this.flash = 1; }
  update(t: number, dt: number, target: THREE.Vector3 | null, aimDt = dt) {
    if (target) aimYaw(this.head, target, Math.min(1, aimDt * 4));
    // recoil: the barrel slams back along its axis and springs home
    this.kickV += (-this.kick * 260 - this.kickV * 18) * dt; this.kick += this.kickV * dt; this.kick = Math.max(-0.06, this.kick);
    this.barrel.position.z = this.kick; this.pivot.rotation.x = -Mortar.ELEV + this.kick * 0.8;
    this.flash = Math.max(0, this.flash - dt * 2.5);
    const e = 0.9 + 0.1 * Math.sin(t * 7) + this.flash * 4; this.ember.color.setRGB(0.7 * e, 0.12 * e, 0.02 * e);
    const blink = Math.sin(t * 4) > 0 ? 1 : 0.12; this.lamp.color.setRGB(3 * blink, 1.6 * blink, 0.2 * blink);
    this.light.intensity = this.flash * 6; void smooth;
  }
  setVisible(v: boolean) { this.root.visible = v; }
}
