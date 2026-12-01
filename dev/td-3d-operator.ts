// The turret's operator for the 3D test page: a rider in kit on the saddle behind the gun, hands on the grips, pedalling
// the crank that drives the core. Built from shaped lathe segments (a tapered, muscled limb or torso per bone) so it
// reads as a person at the turret's scale: aero helmet with vents and a tinted visor, a striped jersey with a race
// number on the back, bib shorts, gloves, socks and cleated shoes. The crank turns at the rider's real cadence (the
// Outpost passes its angle), the legs follow the pedals by two-bone IK, the hips rock with each stroke and the
// shoulders counter it, the arms reach the fixed grips by IK, and the head holds steady on the target.
// Coordinates are the turret's operator frame: +Z toward the gun, saddle top at y 0.145, crank centre (0, 0.06, 0.15).
import * as THREE from './td-3d-three';
import { V, paint } from './td-3d-util';
import { ik } from './td-3d-kit';
import { M } from './td-3d-tesla';

// ---------- materials ----------
const JERSEY = paint(128, 64, (x, y) => {
  // u round the body, v along it: brass-yellow with black side panels and a black band at the chest
  const side = Math.abs(((x / 128) * 4 + 1) % 2 - 1) > 0.8, band = y > 40 && y < 46;
  return side || band ? [24, 22, 22] : [216, 160, 32];
});
const NUMBER = paint(64, 48, (x, y) => {
  // a race number on a white panel: "07" in blocky strokes
  const inBox = (x0: number, y0: number, w: number, h: number) => x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;
  const zero = (inBox(12, 10, 16, 4) || inBox(12, 34, 16, 4) || inBox(12, 10, 4, 28) || inBox(24, 10, 4, 28)) && !inBox(16, 14, 8, 20);
  const seven = inBox(36, 10, 16, 4) || (y >= 14 && y < 38 && Math.abs(x - (50 - (y - 14) * 0.45)) < 2.5);
  return zero || seven ? [20, 20, 22] : [236, 232, 222];
});
const jersey = new THREE.MeshStandardMaterial({ map: JERSEY, roughness: 0.55 });
const lycra = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.45, metalness: 0.05 });
const skin = new THREE.MeshStandardMaterial({ color: 0xb98462, roughness: 0.62 });
const sock = new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.8 });
const glove = new THREE.MeshStandardMaterial({ color: 0x222224, roughness: 0.7 });
const shoeMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.35 });
const shoeTrim = new THREE.MeshStandardMaterial({ color: 0xd8a020, roughness: 0.4 });
const shell = new THREE.MeshPhysicalMaterial({ color: 0xf0ece2, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });
const visorMat = new THREE.MeshPhysicalMaterial({ color: 0x101820, roughness: 0.05, metalness: 0.6, clearcoat: 1, iridescence: 0.6, iridescenceIOR: 1.6 });
const numberMat = new THREE.MeshStandardMaterial({ map: NUMBER, roughness: 0.7 });

/** a body segment along +Y from 0 to len: radius r0 → r1 with a bulge (muscle) at `at`, rounded ends */
function bone(len: number, r0: number, r1: number, bulge = 0.12, at = 0.4, n = 14) {
  const pts: THREE.Vector2[] = [];
  const cap0 = r0 * 0.7, cap1 = r1 * 0.7;
  for (let i = 0; i <= 4; i++) { const a = (i / 4) * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r0, -Math.cos(a) * cap0 + 0)); }
  for (let i = 1; i < 10; i++) { const t = i / 10, r = (r0 + (r1 - r0) * t) * (1 + bulge * Math.exp(-(((t - at) / 0.25) ** 2))); pts.push(new THREE.Vector2(r, t * len)); }
  for (let i = 0; i <= 4; i++) { const a = (i / 4) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r1 + 1e-4, len + Math.sin(a) * cap1)); }
  return new THREE.LatheGeometry(pts, n);
}
const Y = V(0, 1, 0);
/** stand a +Y-built part between two points */
function span(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, twist?: THREE.Vector3) {
  o.position.copy(a); const d = b.clone().sub(a).normalize();
  if (!twist) { o.quaternion.setFromUnitVectors(Y, d); return; }
  const x = twist.clone().addScaledVector(d, -twist.dot(d)).normalize(), z = x.clone().cross(d);
  o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, d, z));
}
function part(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; parent.add(m); return m; }

const THIGH = 0.11, SHIN = 0.1, UPPER = 0.074, FORE = 0.07;
const CRANK = V(0, 0.06, 0.15), CRANK_R = 0.03;
const HIP = (s: number) => V(s * 0.03, 0.165, 0.0);
const GRIP = (s: number) => V(s * 0.09, 0.163, 0.18);

export class Operator {
  readonly root = new THREE.Group();
  private torso = new THREE.Group(); private head = new THREE.Group();
  private legs: Array<{ s: number; thigh: THREE.Mesh; knee: THREE.Mesh; shin: THREE.Mesh; sock: THREE.Mesh; shoe: THREE.Group }> = [];
  private arms: Array<{ s: number; upper: THREE.Mesh; fore: THREE.Mesh; hand: THREE.Group }> = [];
  constructor(parent: THREE.Object3D) {
    parent.add(this.root);
    const r = this.root;
    // ---- pelvis on the saddle (bib shorts), the torso leaning forward to the grips
    const pelvis = part(new THREE.SphereGeometry(0.03, 18, 12), lycra, r); pelvis.position.set(0, 0.168, 0.0); pelvis.scale.set(1.2, 0.75, 1.0);
    this.torso.position.set(0, 0.175, 0.0); r.add(this.torso);
    // torso: built along +Y then laid forward ~55 degrees; wider than deep
    const lean = new THREE.Group(); lean.rotation.x = 0.95; this.torso.add(lean);
    const chest = part(bone(0.13, 0.033, 0.036, 0.3, 0.62, 20), jersey, lean); chest.scale.set(1.25, 1, 0.82);
    part(bone(0.035, 0.014, 0.012, 0, 0.5, 10), skin, lean).position.y = 0.135; // neck
    for (const s of [-1, 1]) { const sh = part(new THREE.SphereGeometry(0.02, 12, 10), jersey, lean); sh.position.set(s * 0.042, 0.118, 0); } // shoulder caps
    const num = part(new THREE.PlaneGeometry(0.04, 0.03), numberMat, lean); num.position.set(0, 0.075, -0.0395); num.rotation.y = Math.PI; num.castShadow = false;
    // ---- head and helmet: kept level whatever the torso does
    this.head.position.set(0, 0.165, 0.0); lean.add(this.head); this.head.rotation.x = -0.95;
    part(new THREE.SphereGeometry(0.026, 18, 14), skin, this.head).position.set(0, 0.02, 0.006);
    const dome = part(new THREE.SphereGeometry(0.033, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), shell, this.head); dome.position.set(0, 0.024, -0.004); dome.scale.set(1, 0.95, 1.25);
    const tail = part(new THREE.ConeGeometry(0.018, 0.04, 14), shell, this.head); tail.position.set(0, 0.036, -0.045); tail.rotation.x = -1.75; // aero tail
    for (let k = -2; k <= 2; k++) { const v = part(new THREE.BoxGeometry(0.004, 0.003, 0.03), lycra, this.head); v.position.set(k * 0.009, 0.056 - Math.abs(k) * 0.004, -0.002); v.rotation.z = k * 0.2; } // vents
    const visor = part(new THREE.SphereGeometry(0.034, 24, 10, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.4, Math.PI * 0.2), visorMat, this.head); visor.position.set(0, 0.022, 0.0); visor.scale.set(1, 1, 1.12); visor.castShadow = false;
    for (const s of [-1, 1]) { const st = part(new THREE.CylinderGeometry(0.0015, 0.0015, 0.03, 4), lycra, this.head); st.position.set(s * 0.022, 0.0, 0.01); st.rotation.x = 0.4; } // chin straps
    // ---- arms and gloves
    const upperG = bone(UPPER, 0.0135, 0.011, 0.18, 0.35), foreG = bone(FORE, 0.0115, 0.0085, 0.14, 0.3);
    for (const s of [-1, 1]) {
      const upper = part(upperG, jersey, r), fore = part(foreG, skin, r), hand = new THREE.Group(); r.add(hand);
      const palm = part(new THREE.SphereGeometry(0.012, 12, 10), glove, hand); palm.scale.set(0.9, 1, 1.3);
      for (let f = 0; f < 4; f++) { const fi = part(new THREE.CapsuleGeometry(0.0032, 0.012, 3, 6), glove, hand); fi.position.set(s * (-0.006 + f * 0.004), -0.008, 0.008); fi.rotation.x = 1.2; }
      this.arms.push({ s, upper, fore, hand });
    }
    // ---- legs: bib-short thighs, bare calves, socks, cleated shoes
    const thighG = bone(THIGH, 0.021, 0.015, 0.14, 0.35), shinG = bone(SHIN, 0.0135, 0.009, 0.32, 0.3), sockG = bone(0.03, 0.0098, 0.0092, 0, 0.5, 12);
    for (const s of [-1, 1]) {
      const thigh = part(thighG, lycra, r), knee = part(new THREE.SphereGeometry(0.0145, 12, 10), skin, r), shin = part(shinG, skin, r), so = part(sockG, sock, r);
      const shoe = new THREE.Group(); r.add(shoe);
      const sole = part(new THREE.CapsuleGeometry(0.012, 0.045, 4, 10), shoeMat, shoe); sole.rotation.x = Math.PI / 2; sole.scale.set(1.15, 1, 0.75);
      const strap = part(new THREE.BoxGeometry(0.026, 0.004, 0.012), shoeTrim, shoe); strap.position.set(0, 0.008, 0.005);
      const cleat = part(new THREE.BoxGeometry(0.016, 0.004, 0.02), M.steel, shoe); cleat.position.set(0, -0.011, 0.012);
      this.legs.push({ s, thigh, knee, shin, sock: so, shoe });
    }
    this.pose(0);
  }
  /** `crankA`: the crank's angle (radians, the same one the crank arms show) */
  pose(crankA: number) {
    // hips rock with each stroke, shoulders counter it
    const rock = Math.sin(crankA) * 0.035;
    this.root.rotation.set(0, 0, 0);
    this.torso.rotation.set(0, 0, -rock * 0.6);
    const knee = V(0, 0, 0), elbow = V(0, 0, 0);
    for (const L of this.legs) {
      const a = -crankA + (L.s > 0 ? 0 : Math.PI), pedal = V(L.s * 0.045, CRANK.y + Math.sin(a) * CRANK_R, CRANK.z + Math.cos(a) * CRANK_R);
      const hip = HIP(L.s).add(V(0, rock * L.s * 0.15, 0));
      const ankle = pedal.clone().add(V(0, 0.016, -0.012));
      ik(hip, ankle, THIGH, SHIN, V(L.s * 0.15, 0.5, 1), knee);
      span(L.thigh, hip, knee, V(1, 0, 0)); L.knee.position.copy(knee);
      span(L.shin, knee, ankle, V(1, 0, 0));
      const d = ankle.clone().sub(knee).normalize(); L.sock.position.copy(knee).addScaledVector(d, SHIN - 0.028); span(L.sock, L.sock.position.clone(), ankle);
      // the foot stays level on the pedal with the toe a little down at the bottom of the stroke
      L.shoe.position.copy(pedal).add(V(0, 0.006, 0.006)); L.shoe.rotation.set(0.15 + 0.12 * Math.sin(a + 0.6), 0, 0);
    }
    // arms from the (rocking) shoulders to the fixed grips
    this.torso.updateMatrix(); this.root.updateMatrix();
    for (const A of this.arms) {
      const sh = V(A.s * 0.042, 0.118, 0).applyEuler(new THREE.Euler(0.95, 0, 0)).applyEuler(this.torso.rotation).add(this.torso.position);
      const grip = GRIP(A.s);
      ik(sh, grip, UPPER, FORE, V(A.s, -0.7, -0.2), elbow);
      span(A.upper, sh, elbow, V(A.s, 0, 0)); span(A.fore, elbow, grip, V(A.s, 0, 0));
      A.hand.position.copy(grip); A.hand.rotation.set(0, 0, A.s * -0.3);
    }
  }
}
