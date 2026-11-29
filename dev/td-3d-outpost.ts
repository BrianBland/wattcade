// The rider's outpost (the turret) for the 3D test page, after the 2D production kit (public/td/outpost): a round
// riveted deck with six cable bosses; a big hazard-striped flywheel on the hub, spun by the rider's crank; a belt from a
// pulley under the flywheel to the generator's geared pulley; the generator, a copper drum lying on the deck; the cab
// with the rider pedalling behind its window; and one of three swappable weapon heads on the hub:
//   Gatling: six barrels that roll about their axis while firing, an ammo drum and feed chute, muzzle flash.
//   Fireball launcher: a squat banded mortar with a glowing ember throat and fuel tanks; it recoils as it lobs.
//   Railgun: twin rails with violet field coils and three charge caps on the breech, lit muzzle to hub as it charges.
// Damage stages (cumulative): 1 scorches and dents the deck and shoots holes in it; 2 tears off a rim plate, cracks
// the cab window, and breaks a cable boss that hangs sparking.
import * as THREE from './td-3d-three';
import { RoundedBoxGeometry } from './td-3d-three';
import { M, chamferPoly, lathe, mesh } from './td-3d-tesla';
import { V, fbm, paint, rng } from './td-3d-util';
import { HAZARD } from './td-3d-levels';

export type Head = 'gatling' | 'fireball' | 'rail';
const R0 = 0.9; // deck radius
/** the 2D kit's 520 px frame, deck 440 px across, hub at (260, 260): to deck units (x right, z toward the camera) */
const px = (x: number, y: number) => V(((x - 260) / 220) * R0, 0, ((y - 260) / 220) * R0);
const HUB_Y = 0.25;

const HAZ = (() => { const t = HAZARD.clone(); t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1); t.needsUpdate = true; return t; })();
const hazardRim = new THREE.MeshStandardMaterial({ map: HAZ, roughness: 0.5, metalness: 0.35 });
const hazardGear = (() => { const t = HAZARD.clone(); t.wrapS = THREE.RepeatWrapping; t.repeat.set(5, 1); t.needsUpdate = true; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.35 }); })();
const BELT_TEX = paint(256, 16, (x, y) => { const k = (x % 16) < 5 ? 0.4 : 1, n = 0.8 + fbm(x / 5, y / 5, 71) * 0.3; return [26 * k * n, 24 * k * n, 22 * k * n]; });
BELT_TEX.wrapS = THREE.RepeatWrapping; BELT_TEX.repeat.set(10, 1);
const beltMat = new THREE.MeshStandardMaterial({ map: BELT_TEX, roughness: 0.85, side: THREE.DoubleSide });
const ember = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.2, 0.25) });
const emberGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.45, 0.08), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
const flashMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 0.9), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const coilMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 0.3, 2.2) });
const CAP_ON = new THREE.Color(1.5, 0.7, 4), CAP_OFF = new THREE.Color(0.06, 0.03, 0.12);
const capMats = [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: CAP_OFF.clone() }));
const windowGlass = new THREE.MeshPhysicalMaterial({ color: 0x6f94a8, roughness: 0.05, metalness: 0.2, clearcoat: 1, transparent: true, opacity: 0.38, depthWrite: false });
const CRACKS = paint(128, 128, (x, y) => {
  // a starburst of cracks from an impact near one corner
  const dx = x - 38, dy = y - 44, a = Math.atan2(dy, dx), d = Math.hypot(dx, dy);
  const ray = Math.abs(Math.sin(a * 7 + fbm(d / 9, a, 13) * 2)) < 0.05 + 6 / (d + 6) * 0.1 ? 1 : 0;
  const ringC = Math.abs(d - 14 - fbm(a * 3, 0, 14) * 6) < 0.9 ? 1 : 0, k = Math.max(ray, ringC) * (d < 70 ? 1 : 0);
  return [255 * k, 255 * k, 255 * k];
}, false);
const crackMat = new THREE.MeshBasicMaterial({ color: 0xdfeaf0, alphaMap: CRACKS, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const SCORCH = paint(128, 128, (x, y) => { const r = Math.hypot(x - 64, y - 64) / 64 + (fbm(x / 10, y / 10, 31) - 0.5) * 0.6; const a = Math.max(0, Math.min(1, (1 - r) * 1.6)) * 255; return [a, a, a]; }, false);
const scorchMat = new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 0.95, alphaMap: SCORCH, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const holeMat = new THREE.MeshBasicMaterial({ color: 0x050403 });
const sparkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 1.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const jersey = new THREE.MeshStandardMaterial({ color: 0xd8a020, roughness: 0.6 }), skin = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.5 });
const helmet = new THREE.MeshPhysicalMaterial({ color: 0xe8e4da, roughness: 0.3, clearcoat: 1 });

export class Outpost {
  readonly root = new THREE.Group();
  readonly light = new THREE.PointLight(0xffb050, 0.6, 3.5, 1.8);
  head: Head = 'gatling';
  private flywheel = new THREE.Group(); private hubPulley!: THREE.Mesh; private genPulley = new THREE.Group();
  private heads: Record<Head, THREE.Group>; private aim = new THREE.Group();
  private barrels = new THREE.Group(); private flash!: THREE.Mesh; private fbBarrel = new THREE.Group(); private fbThroat!: THREE.Mesh;
  private railFlash!: THREE.Mesh;
  private dmg: THREE.Group[] = []; private spark!: THREE.Mesh; private looseBoss = new THREE.Group(); private torn!: THREE.Object3D;
  private crank = new THREE.Group(); private legs: Array<{ thigh: THREE.Mesh; shin: THREE.Mesh; side: number }> = [];
  private wheelA = 0; private roll = 0; private rollV = 0; private fireT = 0; private recoil = 0; private charge = 3; private railT = 0; private damage = 0;
  private R = rng(3);
  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r);
    // ---- deck: a heavy footing, a riveted tread-plate disc, an armoured rim of twelve plates with bolt heads
    mesh(chamferPoly(24, R0 + 0.03, 0.05, 0.012), M.dark, r);
    mesh(chamferPoly(24, R0, 0.07, 0.014), M.plate, r, 0, 0.04, 0);
    const rimPlate = new RoundedBoxGeometry(0.42, 0.06, 0.12, 2, 0.012), bolt = new THREE.CylinderGeometry(0.018, 0.022, 0.016, 8);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.PI / 12, g = new THREE.Group(); g.position.set(Math.cos(a) * (R0 - 0.04), 0.11, Math.sin(a) * (R0 - 0.04)); g.rotation.y = -a + Math.PI / 2; r.add(g);
      const p = mesh(rimPlate, M.steel, g); p.rotation.x = -0.12;
      for (const s of [-1, 1]) mesh(bolt, M.brass, g, s * 0.15, 0.035, 0);
      if (i === 4) this.torn = g; // stage 2 tears this one off
    }
    // the flywheel well: a dark recess with a brass lip
    mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.02, 64), M.dark, r, 0, 0.115, 0);
    mesh(new THREE.TorusGeometry(0.565, 0.014, 8, 72), M.brass, r, 0, 0.125, 0).rotation.x = Math.PI / 2;
    // six cable bosses round the rim: a copper stub through a brass collar, where the power cables plug in
    const anchors = [[380.03, 94.34], [457.69, 256.61], [381.73, 417.18], [143.64, 416.62], [62.01, 257.75], [143.07, 94.34]];
    anchors.forEach(([x, y], i) => {
      const p = px(x, y), a = Math.atan2(p.z, p.x), g = new THREE.Group(); g.position.set(p.x, 0.12, p.z); g.rotation.y = -a; (i === 2 ? this.looseBoss : r).add(g);
      mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.05, 20), M.brass, g, 0, 0.0, 0);
      mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.14, 16), M.copper, g, 0.05, 0.02, 0).rotation.z = Math.PI / 2;
      mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 16), M.brass, g, 0.11, 0.02, 0).rotation.z = Math.PI / 2;
      mesh(new THREE.SphereGeometry(0.03, 12, 8), M.steel, g, 0, 0.035, 0);
    });
    r.add(this.looseBoss);
    // ---- flywheel: hazard-striped rim, brass spokes and hub
    this.flywheel.position.y = 0.17; r.add(this.flywheel);
    const FW = 0.5;
    mesh(new THREE.CylinderGeometry(FW, FW, 0.06, 96, 1, true), hazardRim, this.flywheel);
    mesh(lathe([[FW, 0], [FW - 0.09, 0]], 96), hazardRim, this.flywheel, 0, 0.03, 0); // u runs round the rim: bold blocks, as in the 2D art
    mesh(new THREE.TorusGeometry(FW - 0.09, 0.012, 8, 96), M.brass, this.flywheel, 0, 0.03, 0).rotation.x = Math.PI / 2;
    mesh(new THREE.TorusGeometry(FW, 0.01, 8, 96), M.brass, this.flywheel, 0, 0.03, 0).rotation.x = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(FW - 0.09, FW - 0.09, 0.05, 96, 1, true), M.dark, this.flywheel);
    const spoke = new RoundedBoxGeometry(FW - 0.12, 0.03, 0.045, 2, 0.01);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, s = mesh(spoke, M.brass, this.flywheel, Math.cos(a) * (FW - 0.09) / 2, 0.01, Math.sin(a) * (FW - 0.09) / 2); s.rotation.y = -a; }
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; mesh(new THREE.SphereGeometry(0.012, 8, 6), M.steel, this.flywheel, Math.cos(a) * (FW - 0.045), 0.035, Math.sin(a) * (FW - 0.045)); }
    mesh(lathe([[0, 0], [0.14, 0], [0.15, 0.02], [0.12, 0.05], [0, 0.05]], 40), M.brass, this.flywheel, 0, -0.01, 0);
    // ---- belt: from a pulley under the flywheel to the generator's geared pulley
    const gA = V(0.7, 0.13, 0.3);
    this.hubPulley = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 32), M.steel, r, 0, 0.13, 0);
    this.genPulley.position.copy(gA); r.add(this.genPulley);
    mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 40), hazardGear, this.genPulley);
    for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2, tooth = mesh(new THREE.BoxGeometry(0.03, 0.05, 0.02), M.brass, this.genPulley, Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12); tooth.rotation.y = -a; }
    mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.07, 16), M.brass, this.genPulley, 0, 0.01, 0);
    r.add(belt(V(0, 0.13, 0), 0.1, gA, 0.11, 0.03));
    // ---- generator: a copper drum on cradles, lying along the deck toward the pulley, brass end caps and bands
    const gen = new THREE.Group(); gen.position.set(0.7, 0.2, 0.0); r.add(gen);
    mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.34, 32), M.copper, gen).rotation.x = Math.PI / 2;
    for (const z of [-0.17, 0.17]) mesh(lathe([[0, 0], [0.095, 0], [0.1, 0.015], [0.07, 0.03], [0, 0.03]], 32), M.brass, gen, 0, 0, z).rotation.x = z > 0 ? Math.PI / 2 : -Math.PI / 2;
    for (const z of [-0.08, 0, 0.08]) mesh(new THREE.TorusGeometry(0.087, 0.006, 6, 32), M.brass, gen, 0, 0, z);
    for (const z of [-0.12, 0.12]) mesh(new RoundedBoxGeometry(0.2, 0.07, 0.04, 2, 0.01), M.dark, gen, 0, -0.07, z);
    // ---- the cab: a steel housing with a slanted window and the rider pedalling inside
    // (the 2D cab overlaps the flywheel; here it stands on the deck just outside the wheel, toward the front)
    const cab = new THREE.Group(); cab.position.set(0.24, 0.11, 0.65); cab.rotation.y = 0.3; r.add(cab);
    const CW = 0.32, CD = 0.22, CH = 0.2;
    mesh(new RoundedBoxGeometry(CW, 0.03, CD, 2, 0.01), M.dark, cab, 0, 0.015, 0);
    for (const s of [-1, 1]) mesh(new RoundedBoxGeometry(0.025, CH, CD, 2, 0.008), M.steel, cab, s * (CW / 2 - 0.012), CH / 2, 0);
    mesh(new RoundedBoxGeometry(CW, CH, 0.025, 2, 0.008), M.steel, cab, 0, CH / 2, -CD / 2 + 0.012);
    mesh(new RoundedBoxGeometry(CW, 0.05, 0.025, 2, 0.008), M.steel, cab, 0, 0.025, CD / 2 - 0.012);
    const roof = mesh(new RoundedBoxGeometry(CW + 0.02, 0.025, CD * 0.45, 2, 0.008), M.steel, cab, 0, CH, -CD * 0.3); void roof;
    for (const s of [-1, 1]) for (const z of [-1, 1]) mesh(new THREE.SphereGeometry(0.01, 8, 6), M.brass, cab, s * (CW / 2 - 0.012), CH + 0.01, z * CD * 0.2 - CD * 0.3);
    // the window: a pane slanting down from the roof to the front sill, in a brass frame
    const win = new THREE.Group(); win.position.set(0, CH * 0.55 + 0.025, CD * 0.2); win.rotation.x = -0.75; cab.add(win);
    const pane = mesh(new THREE.PlaneGeometry(CW - 0.05, 0.19), windowGlass, win); pane.castShadow = false; pane.rotation.x = -Math.PI / 2;
    for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(CW - 0.04, 0.012, 0.014), M.brass, win, 0, 0.004, s * 0.095);
    const crack = mesh(new THREE.PlaneGeometry(CW - 0.05, 0.19), crackMat, win, 0, 0.002, 0); crack.rotation.x = -Math.PI / 2; crack.castShadow = false;
    // the rider: a crouched figure on a trainer, cranks turning with the flywheel
    const rider = new THREE.Group(); rider.position.set(0, 0.03, 0.0); cab.add(rider);
    mesh(new RoundedBoxGeometry(0.03, 0.05, 0.16, 2, 0.01), M.dark, rider, 0, 0.025, 0.0); // trainer frame
    const torso = mesh(new THREE.CapsuleGeometry(0.028, 0.08, 4, 10), jersey, rider, 0, 0.12, -0.01); torso.rotation.x = -1.0;
    mesh(new THREE.SphereGeometry(0.026, 14, 10), helmet, rider, 0, 0.15, -0.065);
    for (const s of [-1, 1]) { const arm = mesh(new THREE.CapsuleGeometry(0.01, 0.06, 4, 8), jersey, rider, s * 0.035, 0.12, -0.07); arm.rotation.x = -0.5; }
    mesh(new THREE.BoxGeometry(0.1, 0.008, 0.01), M.steel, rider, 0, 0.1, -0.1); // bars
    this.crank.position.set(0, 0.05, 0.02); rider.add(this.crank);
    for (const s of [-1, 1]) {
      const thigh = mesh(new THREE.CapsuleGeometry(0.013, 0.06, 4, 8), skin, rider), shin = mesh(new THREE.CapsuleGeometry(0.011, 0.055, 4, 8), skin, rider);
      this.legs.push({ thigh, shin, side: s });
    }
    // ---- weapon heads on a turntable at the hub; +Z points at the target
    this.aim.position.y = HUB_Y; r.add(this.aim);
    mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.05, 40), M.dark, this.aim, 0, -0.03, 0);
    mesh(new THREE.TorusGeometry(0.16, 0.01, 8, 40), M.brass, this.aim, 0, -0.005, 0).rotation.x = Math.PI / 2;
    this.heads = { gatling: this.gatling(), fireball: this.fireball(), rail: this.railgun() };
    // ---- damage
    const d1 = new THREE.Group(), d2 = new THREE.Group(); r.add(d1, d2); this.dmg = [d1, d2];
    const decal = (g: THREE.Object3D, x: number, z: number, s: number, m: THREE.Material) => { const o = mesh(new THREE.PlaneGeometry(1, 1), m, g, x, 0.078, z); o.rotation.x = -Math.PI / 2; o.rotation.z = x * 9; o.scale.setScalar(s); o.castShadow = false; return o; };
    const p1 = px(150, 330), p2 = px(330, 160);
    decal(d1, p1.x, p1.z, 0.36, scorchMat); decal(d1, -0.68, -0.1, 0.22, scorchMat);
    for (let i = 0; i < 7; i++) { const a = this.R() * 6.28, rr = 0.7 + this.R() * 0.12; decal(d1, Math.cos(a) * rr, Math.sin(a) * rr, 0.018 + this.R() * 0.01, holeMat); }
    const dent = mesh(new RoundedBoxGeometry(0.2, 0.02, 0.14, 2, 0.006), M.steel, d1, p1.x + 0.06, 0.09, p1.z - 0.04); dent.rotation.set(0.25, 0.6, -0.18);
    decal(d2, p2.x, p2.z, 0.42, scorchMat); decal(d2, 0.35, 0.2, 0.25, scorchMat);
    this.spark = mesh(new THREE.SphereGeometry(0.02, 8, 6), sparkMat, d2); this.spark.castShadow = false;
    // the torn-off rim plate leaves a jagged stub; the broken boss hangs off its cable
    const tornAt = this.torn.position, stub = mesh(new THREE.ConeGeometry(0.06, 0.12, 4), M.steel, d2, tornAt.x * 0.97, 0.1, tornAt.z * 0.97); stub.rotation.set(1.2, 0.4, 0.3);
    d2.userData.crack = crack;
    this.setHead('gatling'); this.setDamage(0);
    this.light.position.set(0, 0.9, 0.2); r.add(this.light);
  }

  private gatling(): THREE.Group {
    const g = new THREE.Group(); this.aim.add(g);
    mesh(new RoundedBoxGeometry(0.16, 0.12, 0.22, 3, 0.02), M.steel, g, 0, 0.04, -0.04);
    mesh(new RoundedBoxGeometry(0.12, 0.05, 0.16, 2, 0.015), M.dark, g, 0, 0.11, -0.05);
    for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 16), M.brass, g, s * 0.09, 0.04, -0.02).rotation.z = Math.PI / 2;
    // ammo drum on the left, a feed chute into the receiver
    mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.07, 28), M.blueSteel, g, -0.16, 0.05, -0.08).rotation.z = Math.PI / 2;
    mesh(new THREE.TorusGeometry(0.07, 0.006, 6, 28), M.brass, g, -0.16, 0.05, -0.08).rotation.y = Math.PI / 2;
    const chute = mesh(new THREE.BoxGeometry(0.05, 0.03, 0.08), M.dark, g, -0.1, 0.08, -0.04); chute.rotation.z = -0.4;
    // the barrel cluster rolls about +Z
    this.barrels.position.set(0, 0.06, 0.07); g.add(this.barrels);
    const barrel = new THREE.CylinderGeometry(0.014, 0.016, 0.42, 14);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, b = mesh(barrel, M.dark, this.barrels, Math.cos(a) * 0.036, Math.sin(a) * 0.036, 0.21); b.rotation.x = Math.PI / 2; }
    for (const z of [0.04, 0.2, 0.38]) mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 24), z > 0.3 ? M.brass : M.steel, this.barrels, 0, 0, z).rotation.x = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.44, 8), M.steel, this.barrels, 0, 0, 0.2).rotation.x = Math.PI / 2;
    this.flash = mesh(new THREE.ConeGeometry(0.07, 0.16, 12, 1, true), flashMat, g, 0, 0.06, 0.56); this.flash.rotation.x = Math.PI / 2; this.flash.castShadow = false; this.flash.visible = false;
    return g;
  }
  private fireball(): THREE.Group {
    const g = new THREE.Group(); this.aim.add(g);
    mesh(lathe([[0, 0], [0.13, 0], [0.15, 0.04], [0.14, 0.1], [0.1, 0.14], [0, 0.15]], 40), M.steel, g, 0, -0.02, -0.02);
    // fuel tanks either side, piped into the breech
    for (const s of [-1, 1]) {
      const tk = mesh(new THREE.CapsuleGeometry(0.035, 0.12, 6, 16), M.copper, g, s * 0.15, 0.04, -0.06); tk.rotation.x = Math.PI / 2;
      mesh(new THREE.TorusGeometry(0.036, 0.005, 6, 20), M.brass, g, s * 0.15, 0.04, -0.06);
    }
    // the short fat barrel on trunnions, its throat glowing
    this.fbBarrel.position.set(0, 0.09, 0.02); this.fbBarrel.rotation.x = -0.35; g.add(this.fbBarrel);
    mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.3, 32, 1, true), M.dark, this.fbBarrel, 0, 0, 0.12).rotation.x = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 32, 1, true), M.lacquer, this.fbBarrel, 0, 0, 0.12).rotation.x = Math.PI / 2;
    for (const z of [0.0, 0.12, 0.26]) mesh(new THREE.TorusGeometry(0.083, 0.012, 8, 32), M.copper, this.fbBarrel, 0, 0, z);
    mesh(new THREE.TorusGeometry(0.072, 0.012, 8, 32), M.brass, this.fbBarrel, 0, 0, 0.27);
    for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.05, 14), M.brass, this.fbBarrel, s * 0.1, 0, 0.0).rotation.z = Math.PI / 2;
    this.fbThroat = mesh(new THREE.CircleGeometry(0.058, 24), ember, this.fbBarrel, 0, 0, 0.2); this.fbThroat.castShadow = false;
    const glow = mesh(new THREE.CylinderGeometry(0.058, 0.04, 0.08, 24, 1, true), emberGlow, this.fbBarrel, 0, 0, 0.23); glow.rotation.x = Math.PI / 2; glow.castShadow = false;
    return g;
  }
  private railgun(): THREE.Group {
    const g = new THREE.Group(); this.aim.add(g);
    mesh(new RoundedBoxGeometry(0.16, 0.1, 0.2, 3, 0.02), M.blueSteel, g, 0, 0.04, -0.06);
    // twin rails with a dark slot between, braced by violet field coils
    for (const s of [-1, 1]) mesh(new RoundedBoxGeometry(0.03, 0.06, 0.62, 2, 0.008), M.steel, g, s * 0.035, 0.06, 0.25);
    mesh(new THREE.BoxGeometry(0.04, 0.03, 0.6), M.dark, g, 0, 0.045, 0.26);
    for (let i = 0; i < 5; i++) {
      const z = 0.08 + i * 0.11;
      mesh(new RoundedBoxGeometry(0.13, 0.09, 0.025, 2, 0.008), M.blueSteel, g, 0, 0.06, z);
      const c = mesh(new THREE.TorusGeometry(0.05, 0.007, 6, 24), coilMat, g, 0, 0.06, z + 0.016); c.castShadow = false;
    }
    // three charge caps on the breech, lit from the muzzle end back toward the hub as it charges
    [0, 1, 2].forEach((i) => {
      const z = 0.0 - i * 0.065;
      mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.07, 18), M.ceramic, g, 0.0, 0.12, z);
      mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 18), M.brass, g, 0.0, 0.16, z);
      const cap = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 18), capMats[i], g, 0.0, 0.17, z); cap.castShadow = false;
    });
    this.railFlash = mesh(new THREE.BoxGeometry(0.03, 0.02, 0.62), flashMat, g, 0, 0.065, 0.25); this.railFlash.visible = false; this.railFlash.castShadow = false;
    return g;
  }

  setHead(h: Head) { this.head = h; for (const [k, g] of Object.entries(this.heads)) g.visible = k === h; }
  setDamage(n: number) {
    this.damage = n; this.dmg.forEach((g, i) => { g.visible = n > i; });
    this.torn.visible = n < 2;
    (this.dmg[1].userData.crack as THREE.Mesh).visible = n >= 2;
    this.looseBoss.rotation.set(0, 0, 0); this.looseBoss.position.set(0, 0, 0);
  }
  /** fire the current head: the Gatling spins up and flashes, the launcher recoils, the railgun dumps its caps */
  fire() { this.fireT = this.head === 'gatling' ? 0.6 : 0.25; if (this.head === 'fireball') this.recoil = 1; if (this.head === 'rail') { this.charge = 0; this.railT = 0.12; } }
  /** muzzle point and direction in world space */
  muzzle(): { p: THREE.Vector3; d: THREE.Vector3 } {
    this.root.updateMatrixWorld(true);
    const local = this.head === 'gatling' ? V(0, 0.06, 0.5) : this.head === 'rail' ? V(0, 0.06, 0.58) : V(0, 0.09 + Math.sin(0.35) * 0.27, 0.02 + Math.cos(0.35) * 0.27);
    const p = local.applyMatrix4(this.aim.matrixWorld), d = V(0, 0, 1).transformDirection(this.aim.matrixWorld);
    return { p, d };
  }
  /** `crank`: the rider's cadence in revolutions per second (the flywheel is geared 1:1 here) */
  update(t: number, dt: number, target: THREE.Vector3 | null, crank = 1.4) {
    // flywheel and belt
    const w = crank * Math.PI * 2 * 0.33;
    this.wheelA += w * dt; this.flywheel.rotation.y = -this.wheelA; this.hubPulley.rotation.y = -this.wheelA;
    this.genPulley.rotation.y = -this.wheelA * (0.1 / 0.11); BELT_TEX.offset.x = (this.wheelA * 0.1 * 10) / (2 * Math.PI) % 1;
    // the rider's cranks follow the flywheel
    const ca = this.wheelA * 3;
    this.legs.forEach((L) => {
      const a = ca + (L.side > 0 ? 0 : Math.PI), pedal = V(L.side * 0.03, 0.05 + Math.sin(a) * 0.035, 0.02 + Math.cos(a) * 0.035), hip = V(L.side * 0.025, 0.13, 0.02);
      // simple two-bone leg, knee forward
      const d = pedal.clone().sub(hip), len = d.length(), l1 = 0.075, l2 = 0.07, along = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
      const knee = hip.clone().addScaledVector(d.clone().normalize(), along).addScaledVector(V(0, 0.3, -1).normalize(), h);
      place(L.thigh, hip, knee); place(L.shin, knee, pedal);
    });
    if (target) { this.aim.parent!.updateWorldMatrix(true, false); const p = this.aim.parent!.worldToLocal(target.clone()), want = Math.atan2(p.x, p.z); let d = want - this.aim.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); this.aim.rotation.y += d * Math.min(1, dt * 6); }
    this.fireT = Math.max(0, this.fireT - dt);
    // gatling: barrels roll up to speed while firing and coast down after
    this.rollV += ((this.fireT > 0 && this.head === 'gatling' ? 40 : 0) - this.rollV) * Math.min(1, dt * (this.fireT > 0 ? 8 : 1.5));
    this.roll += this.rollV * dt; this.barrels.rotation.z = this.roll;
    this.flash.visible = this.head === 'gatling' && this.fireT > 0 && Math.sin(t * 90) > 0;
    if (this.flash.visible) { this.flash.scale.setScalar(0.8 + this.R() * 0.5); this.flash.rotation.y = this.R() * 6; }
    // fireball: recoil back then ease home; the throat flares as it launches
    this.recoil = Math.max(0, this.recoil - dt * 3);
    this.fbBarrel.position.z = 0.02 - Math.sin(Math.min(1, this.recoil) * Math.PI * 0.5) * 0.06 * this.recoil;
    const fl = 0.85 + 0.15 * Math.sin(t * 9) * Math.sin(t * 3.7) + this.recoil * 1.5;
    ember.color.setRGB(3.2 * fl, 1.2 * fl, 0.25 * fl); emberGlow.opacity = Math.min(1, 0.6 * fl);
    // railgun: caps recharge one by one (muzzle end first); the rails flash on a shot
    this.charge = Math.min(3, this.charge + dt / 0.8); this.railT = Math.max(0, this.railT - dt);
    capMats.forEach((m, i) => m.color.copy(CAP_OFF).lerp(CAP_ON, Math.min(1, Math.max(0, this.charge - i)) * (0.85 + 0.15 * Math.sin(t * 7 + i))));
    coilMat.color.setRGB(0.7 + this.charge * 0.2, 0.3 + this.charge * 0.08, 2.2 + this.charge * 0.4);
    this.railFlash.visible = this.railT > 0;
    // damage: the broken boss swings on its cable and spits sparks
    if (this.damage >= 2) {
      const p = px(381.73, 417.18); this.looseBoss.position.set(p.x * 0.06, -0.05, p.z * 0.06); this.looseBoss.rotation.set(0.35 + Math.sin(t * 2.1) * 0.05, 0, 0.2);
      const on = Math.sin(t * 23) * Math.sin(t * 7.3) > 0.55; this.spark.visible = on; this.spark.position.set(p.x * 0.97, 0.12, p.z * 0.97); this.spark.scale.setScalar(0.5 + this.R());
    }
    this.light.intensity = 0.6 + (this.fireT > 0 ? 1.5 : 0) + this.recoil;
  }
}

/** a capsule between two points (the rider's legs) */
function place(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  o.position.copy(a).add(b).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
}
/** a flat belt loop round two pulleys in the XZ plane (open-belt tangents), `h` tall */
function belt(a: THREE.Vector3, ra: number, b: THREE.Vector3, rb: number, h: number): THREE.Mesh {
  const d = b.clone().sub(a), L = d.length(), ang = Math.atan2(d.z, d.x), phi = Math.acos((ra - rb) / L), pts: THREE.Vector3[] = [];
  const arc = (c: THREE.Vector3, r: number, a0: number, a1: number) => { for (let i = 0; i <= 16; i++) { const t = a0 + (a1 - a0) * (i / 16); pts.push(V(c.x + Math.cos(t) * r, 0, c.z + Math.sin(t) * r)); } };
  arc(a, ra + 0.004, ang + phi, ang + 2 * Math.PI - phi); arc(b, rb + 0.004, ang - phi, ang + phi);
  pts.push(pts[0].clone());
  let s = 0; const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  pts.forEach((p, i) => { if (i) s += p.distanceTo(pts[i - 1]); pos.push(p.x, a.y - h / 2, p.z, p.x, a.y + h / 2, p.z); uv.push(s, 0, s, 1); if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.map((u, i) => (i % 2 ? u : u / s)), 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, beltMat); m.castShadow = m.receiveShadow = true; return m;
}
