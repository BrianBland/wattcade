// Tower levels 1-5, after the 2D upgrade art: each tower carries its upgrade parts from build,
// in groups shown from their level. Shared pieces: L2 pressure bottles, L4 riveted armour skirts on the plinth's
// diagonal faces, and the L5 "masterwork" trim (a gilded plinth band, gold corner caps and a glowing inlay ring in the
// tower's colour) that marks the unlock-only final level before the tower's own crowning piece.
import * as THREE from './three';
import { RoundedBoxGeometry } from './three';
import { lathe, mesh, metal } from './tesla';
import { V, fbm, paint } from './util';

const MAX_LEVEL = 5;
/** level-gated groups: each is shown while min <= level <= max */
export class Levels {
  level = 3; readonly top = MAX_LEVEL; private parts: Array<[THREE.Object3D, number, number]> = [];
  /** still parts of several levels baked together (merge.ts mergeLevels): the shape each shows at levels 1, 2, … */
  private joined: Array<[THREE.Mesh, Array<THREE.BufferGeometry | null>]> = [];
  at(parent: THREE.Object3D, min: number, max = MAX_LEVEL): THREE.Group { const g = new THREE.Group(); parent.add(g); this.parts.push([g, min, max]); return g; }
  range(o: THREE.Object3D): readonly [number, number] | undefined { for (const [g, a, b] of this.parts) if (g === o) return [a, b]; return undefined; }
  shows([a, b]: readonly [number, number]) { return this.level >= a && this.level <= b; }
  join(m: THREE.Mesh, at: Array<THREE.BufferGeometry | null>) { this.joined.push([m, at]); }
  set(l: number) {
    this.level = l; for (const [g, a, b] of this.parts) g.visible = l >= a && l <= b;
    // (a shadow stand-in is only ever visible inside the shadow pass: shadow.ts)
    for (const [m, at] of this.joined) { const g = at[l - 1]; if (g) m.geometry = g; if (m.castShadow) m.userData.on = !!g; else m.visible = !!g; }
  }
}

export const HAZARD = paint(256, 32, (x, y) => { const s = ((x + y) % 32) < 16; const n = 0.85 + fbm(x / 6, y / 6, 61) * 0.3; return s ? [232 * n, 190 * n, 30 * n] : [26 * n, 24 * n, 20 * n]; });
HAZARD.wrapS = THREE.RepeatWrapping; HAZARD.repeat.set(4, 1);
const hazardMat = new THREE.MeshStandardMaterial({ map: HAZARD, roughness: 0.6, metalness: 0.3 });
/** polished gold for the L5 trim: brighter and smoother than the working brass */
export const GOLD = new THREE.MeshPhysicalMaterial({ color: 0xf0c060, metalness: 1, roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.1, envMapIntensity: 1.4 });
const ARMOUR = metal(0x5c5952, 70, 0.42, 0.82, 0.5);
const BOTTLE = metal(0x8d8f90, 71, 0.3, 0.9, 0.2);

/** plinth face centres: faces sit at multiples of 45 degrees (0 and 180 carry the pipe stubs) */
const APO = 0.48 * Math.cos(Math.PI / 8);
const faceYaw = (a: number) => Math.PI / 2 - a;

/** L4: riveted armour skirts bolted over the plinth's four diagonal faces, leaning in, with brass clamps */
export function armour(parent: THREE.Object3D, opts: { hazard?: boolean; plate?: THREE.Material; trim: THREE.Material; lit?: THREE.Material }) {
  const riv = new THREE.SphereGeometry(0.0065, 8, 6), plate = new RoundedBoxGeometry(0.3, 0.12, 0.022, 2, 0.006);
  for (const i of [1, 3, 5, 7]) {
    const a = (i / 8) * Math.PI * 2, g = new THREE.Group(); g.position.set(Math.cos(a) * (APO + 0.016), 0.072, Math.sin(a) * (APO + 0.016)); g.rotation.y = faceYaw(a); parent.add(g);
    const p = new THREE.Group(); p.rotation.x = -0.1; g.add(p);
    mesh(plate, opts.plate ?? ARMOUR, p);
    for (const y of [-0.045, 0.045]) for (let k = 0; k < 6; k++) mesh(riv, opts.trim, p, -0.125 + k * 0.05, y, 0.012).castShadow = false;
    if (opts.hazard) mesh(new THREE.PlaneGeometry(0.26, 0.032), hazardMat, p, 0, 0.012, 0.0115).castShadow = false;
    if (opts.lit) for (const x of [-0.06, 0, 0.06]) mesh(new THREE.BoxGeometry(0.03, 0.006, 0.004), opts.lit, p, x, -0.018, 0.012).castShadow = false;
    for (const s of [-1, 1]) mesh(new RoundedBoxGeometry(0.018, 0.14, 0.03, 2, 0.005), opts.trim, p, s * 0.155, 0, 0.004);
    // and a heavy cap plate over the rim, so the armour reads from above: riveted, striped or lit, with a bolt boss
    const cap = new THREE.Group(); cap.position.set(Math.cos(a) * (APO - 0.03), 0.13, Math.sin(a) * (APO - 0.03)); cap.rotation.y = faceYaw(a); parent.add(cap);
    mesh(new RoundedBoxGeometry(0.3, 0.03, 0.085, 2, 0.008), opts.plate ?? ARMOUR, cap, 0, 0.015, 0.01);
    if (opts.hazard) mesh(new THREE.PlaneGeometry(0.24, 0.03).rotateX(-Math.PI / 2), hazardMat, cap, 0, 0.0305, 0.012).castShadow = false;
    if (opts.lit) mesh(new THREE.BoxGeometry(0.2, 0.004, 0.008), opts.lit, cap, 0, 0.031, 0.03).castShadow = false;
    for (const x of [-0.13, 0.13]) for (const z of [-0.02, 0.04]) mesh(riv, opts.trim, cap, x, 0.031, z).castShadow = false;
    mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.016, 6), opts.trim, cap, 0, 0.038, -0.012);
  }
}

/** L2: a pair of steel pressure bottles standing on the plinth's flanks, valve wheels on top, strapped, with rubber
 *  hoses into the turret */
export function bottles(parent: THREE.Object3D, trim: THREE.Material, hoseTo: number) {
  const rubber = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.8 });
  for (const s of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(s * 0.37, 0.13, -0.05); parent.add(g);
    mesh(new THREE.CylinderGeometry(0.06, 0.064, 0.02, 24), ARMOUR, g, 0, 0.01, 0);
    mesh(lathe([[0, 0], [0.046, 0], [0.048, 0.01], [0.048, 0.17], [0.04, 0.2], [0.018, 0.215], [0, 0.216]], 28), BOTTLE, g, 0, 0.02, 0);
    for (const y of [0.06, 0.15]) mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 28, 1, true), new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide }), g, 0, y, 0);
    mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.03, 12), trim, g, 0, 0.245, 0);
    mesh(new THREE.TorusGeometry(0.022, 0.004, 6, 20), new THREE.MeshStandardMaterial({ color: 0xa01c14, roughness: 0.5, metalness: 0.3 }), g, 0, 0.262, 0).rotation.x = Math.PI / 2;
    const hose = new THREE.CatmullRomCurve3([V(s * 0.37, 0.37, -0.05), V(s * 0.37, 0.4, 0.02), V(s * 0.31, 0.34, 0.06), V(s * hoseTo, 0.25, 0.05)]);
    mesh(new THREE.TubeGeometry(hose, 20, 0.009, 8), rubber, parent);
    mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 10), trim, parent, s * hoseTo, 0.25, 0.05).rotation.z = Math.PI / 2;
  }
}

/** L5: gilded plinth band with gold corner caps, and an inlay ring glowing in the tower's colour; returns the inlay
 *  material so the tower can pulse it */
export function masterwork(parent: THREE.Object3D, inlay: THREE.Color): THREE.MeshBasicMaterial {
  mesh(new THREE.TorusGeometry(0.462, 0.013, 10, 8), GOLD, parent, 0, 0.126, 0).rotation.set(Math.PI / 2, 0, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8, r = 0.5;
    mesh(lathe([[0, 0], [0.03, 0], [0.034, 0.02], [0.022, 0.04], [0.008, 0.055], [0, 0.058]], 16), GOLD, parent, Math.cos(a) * r * 0.94, 0.12, Math.sin(a) * r * 0.94);
  }
  const m = new THREE.MeshBasicMaterial({ color: inlay.clone() });
  mesh(new THREE.TorusGeometry(0.405, 0.005, 6, 8), m, parent, 0, 0.131, 0).rotation.set(Math.PI / 2, 0, Math.PI / 8);
  mesh(new THREE.TorusGeometry(0.385, 0.0025, 6, 8), m, parent, 0, 0.131, 0).rotation.set(Math.PI / 2, 0, Math.PI / 8);
  return m;
}
