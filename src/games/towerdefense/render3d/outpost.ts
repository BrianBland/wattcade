// The rider's outpost (the turret) for the 3D test page, after the 2D production kit (public/td/outpost): a round
// riveted deck with six cable bosses; a big hazard-striped flywheel round the hub; a belt from a pulley under the
// flywheel to the generator's geared pulley; the generator, a copper drum lying on the deck; an armoured core rising
// through the flywheel with glowing vents; and on top of it a turret ring carrying the operator, who sits on a saddle
// behind the gun pedalling a crank (its chain runs down into the core), hands on the grips, and one of three weapon
// heads hung on an elevation pivot between yoke cheeks:
//   Gatling: six barrels that roll about their axis while firing, an ammo drum and feed chute, a blue muzzle flash and
//     blue tracers streaking to the target.
//   Fireball launcher: a fat banded barrel pitched to the arc of each lob, a glowing ember throat, fuel tanks.
//   Railgun: twin rails braced by field coils; as it charges the slot fills with light from breech to muzzle and the
//     coils light in turn, with three charge caps on the breech; the rails flash on a shot.
// Damage stages (cumulative): 1 scorches and dents the deck and shoots holes in it; 2 tears off a rim plate and breaks a cable boss that hangs sparking.
import * as THREE from './three';
import { RoundedBoxGeometry } from './three';
import { M, chamferPoly, lathe, mesh } from './tesla';
import { V, fbm, paint, rng } from './util';
import { HAZARD } from './levels';
import { lobPitch } from './lob';
import { Operator } from './operator';

export type Head = 'gatling' | 'fireball' | 'rail';
const R0 = 0.9; // deck radius
/** the 2D kit's 520 px frame, deck 440 px across, hub at (260, 260): to deck units (x right, z toward the camera) */
const px = (x: number, y: number) => V(((x - 260) / 220) * R0, 0, ((y - 260) / 220) * R0);
const HUB_Y = 0.5; // top of the core, where the turret ring turns
const RAIL_COILS = 7;

const HAZ = (() => { const t = HAZARD.clone(); t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1); t.needsUpdate = true; return t; })();
const hazardRim = new THREE.MeshStandardMaterial({ map: HAZ, roughness: 0.5, metalness: 0.35 });
const hazardGear = (() => { const t = HAZARD.clone(); t.wrapS = THREE.RepeatWrapping; t.repeat.set(5, 1); t.needsUpdate = true; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.35 }); })();
const BELT_TEX = paint(256, 16, (x, y) => { const k = (x % 16) < 5 ? 0.4 : 1, n = 0.8 + fbm(x / 5, y / 5, 71) * 0.3; return [26 * k * n, 24 * k * n, 22 * k * n]; });
BELT_TEX.wrapS = THREE.RepeatWrapping; BELT_TEX.repeat.set(10, 1);
const beltMat = new THREE.MeshStandardMaterial({ map: BELT_TEX, roughness: 0.85, side: THREE.DoubleSide });
const ember = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.2, 0.25) });
const emberGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.45, 0.08), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
const flashMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 0.9), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const COIL_ON = new THREE.Color(3.6, 0.76, 3.56), COIL_OFF = new THREE.Color(0.26, 0.05, 0.25);
const coilMats = Array.from({ length: RAIL_COILS }, () => new THREE.MeshBasicMaterial({ color: COIL_OFF.clone() }));
const railFillMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.94, 3.96), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
// the Gatling fires blue: an electric-blue muzzle flash, tracers, and cool cyan receiver status strip
const gatFlash = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 1.8, 4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const gatLedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 1.65, 3.4) });
const tracerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 1.6, 4.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
// barrel tips glow from dull steel to bright molten cherry as the Gatling keeps firing
const HEAT_OFF = new THREE.Color(0.05, 0.045, 0.04), HEAT_ON = new THREE.Color(3.2, 0.95, 0.2);
const heatMat = new THREE.MeshBasicMaterial({ color: HEAT_OFF.clone() });
const gaugeFace = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 0.8, 0.65) });
const pilotMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.2, 3.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const CAP_ON = new THREE.Color(4, 0.94, 3.87), CAP_OFF = new THREE.Color(0.13, 0.03, 0.11);
const capMats = [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: CAP_OFF.clone() }));
const SCORCH = paint(128, 128, (x, y) => { const r = Math.hypot(x - 64, y - 64) / 64 + (fbm(x / 10, y / 10, 31) - 0.5) * 0.6; const a = Math.max(0, Math.min(1, (1 - r) * 1.6)) * 255; return [a, a, a]; }, false);
const scorchMat = new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 0.95, alphaMap: SCORCH, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const holeMat = new THREE.MeshBasicMaterial({ color: 0x050403 });
const sparkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 1.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });

export class Outpost {
  readonly root = new THREE.Group();
  readonly light = new THREE.PointLight(0xffb050, 0.6, 3.5, 1.8);
  head: Head = 'gatling';
  private flywheel = new THREE.Group(); private hubPulley!: THREE.Mesh; private genPulley = new THREE.Group();
  private heads: Record<Head, THREE.Group>; private aim = new THREE.Group();
  private elev: Partial<Record<Head, THREE.Group>> = {}; private muzzles: Partial<Record<Head, THREE.Object3D>> = {};
  private railFill!: THREE.Mesh; private tracers: Array<{ m: THREE.Mesh; v: THREE.Vector3; life: number }> = []; private shotT = 0; private range = 2;
  private barrels = new THREE.Group(); private flash!: THREE.Mesh; private fbBarrel = new THREE.Group(); private fbThroat!: THREE.Mesh;
  private railFlash!: THREE.Mesh; private heat = 0; private needle = new THREE.Group(); private pilot!: THREE.Mesh;
  private tornAt = V(0, 0, 0); private dmg: THREE.Group[] = []; private spark!: THREE.Mesh; private looseBoss = new THREE.Group(); private torn!: THREE.Object3D;
  private crank = new THREE.Group(); private operator!: Operator;
  private wheelA = 0; private roll = 0; private rollV = 0; private fireT = 0; private recoil = 0; private lurchDir = 0; private lurchAge = 9; private charge = 3; private railSynced = false; private railT = 0; private damage = 0;
  private R = rng(3);
  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r);
    // ---- deck: a heavy footing, a riveted tread-plate disc, an armoured rim of twelve plates with bolt heads
    mesh(chamferPoly(24, R0 + 0.03, 0.05, 0.012), M.dark, r);
    mesh(chamferPoly(24, R0, 0.07, 0.014), M.plate, r, 0, 0.04, 0);
    // the rim: twelve sloped armour segments (a low parapet), bevelled, with a seam between each and bolts along the top
    const armour = new THREE.LatheGeometry([[R0 - 0.11, 0], [R0 + 0.015, 0], [R0 + 0.02, 0.035], [R0 - 0.02, 0.095], [R0 - 0.08, 0.105], [R0 - 0.11, 0.09]].map(([x, y]) => new THREE.Vector2(x, y)), 10, 0, Math.PI * 2 / 12 - 0.025);
    const bolt = new THREE.CylinderGeometry(0.012, 0.015, 0.012, 8);
    for (let i = 0; i < 12; i++) {
      const a0 = (i / 12) * Math.PI * 2, g = new THREE.Group(); r.add(g);
      mesh(armour, M.blueSteel, g, 0, 0.075, 0).rotation.y = a0 + 0.0125;
      for (let k = 0; k < 3; k++) { const a = a0 + ((k + 0.5) / 3) * (Math.PI * 2 / 12); mesh(bolt, M.brass, g, Math.sin(a) * (R0 - 0.05), 0.177, Math.cos(a) * (R0 - 0.05)); }
      const am = a0 + Math.PI / 12; // a brass hazard chevron plate on the slope of every other segment
      if (i % 2 === 0) { const c = mesh(new THREE.BoxGeometry(0.12, 0.004, 0.035), hazardGear, g, Math.sin(am) * (R0 - 0.005), 0.14, Math.cos(am) * (R0 - 0.005)); c.rotation.set(0, am, 0); c.rotateX(0.9); }
      if (i === 4) { this.torn = g; this.tornAt.set(Math.sin(am) * (R0 - 0.04), 0.11, Math.cos(am) * (R0 - 0.04)); } // stage 2 tears this one off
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
    mesh(lathe([[FW - 0.09, -0.03], [FW - 0.075, -0.03], [FW - 0.075, 0.03], [FW - 0.09, 0.03]], 96), M.dark, this.flywheel); // I-section web
    // eight tapered spokes, each with a brass web and a rib along its top, and counterweights between them on the rim
    const spokeG = new THREE.CylinderGeometry(0.014, 0.026, FW - 0.12, 6); spokeG.rotateZ(Math.PI / 2); spokeG.scale(1, 0.8, 1.5);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, s = mesh(spokeG, M.brass, this.flywheel, Math.cos(a) * (FW - 0.06) / 2, 0.005, Math.sin(a) * (FW - 0.06) / 2); s.rotation.y = -a;
      const rib = mesh(new THREE.BoxGeometry(FW - 0.16, 0.012, 0.008), M.steel, this.flywheel, Math.cos(a) * (FW - 0.06) / 2, 0.026, Math.sin(a) * (FW - 0.06) / 2); rib.rotation.y = -a;
      const b = a + Math.PI / 8, w = mesh(new RoundedBoxGeometry(0.07, 0.045, 0.05, 2, 0.01), M.dark, this.flywheel, Math.cos(b) * (FW - 0.11), 0.0, Math.sin(b) * (FW - 0.11)); w.rotation.y = -b;
      mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 10), M.brass, this.flywheel, Math.cos(b) * (FW - 0.11), 0.004, Math.sin(b) * (FW - 0.11));
    }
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
    // ---- the core: an armoured drum rising from the hub through the flywheel, banded in brass, amber vents glowing;
    // the weapon turns on a ring at its top
    const core = new THREE.Group(); r.add(core);
    mesh(lathe([[0, 0], [0.26, 0], [0.26, 0.03], [0.22, 0.06], [0.21, 0.3], [0.235, 0.33], [0.235, 0.36], [0, 0.36]], 48), M.steel, core, 0, 0.14, 0);
    for (const y of [0.2, 0.32]) mesh(new THREE.TorusGeometry(0.215, 0.012, 8, 48), M.brass, core, 0, y, 0).rotation.x = Math.PI / 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2, g = new THREE.Group(); g.position.set(Math.cos(a) * 0.212, 0.36, Math.sin(a) * 0.212); g.rotation.y = -a + Math.PI / 2; core.add(g);
      mesh(new RoundedBoxGeometry(0.07, 0.07, 0.012, 2, 0.004), M.dark, g); // a louvred vent, lit from inside
      for (let k = 0; k < 3; k++) { const v = mesh(new THREE.BoxGeometry(0.05, 0.007, 0.004), M.lamp, g, 0, -0.02 + k * 0.02, 0.006); v.castShadow = false; }
      mesh(new THREE.SphereGeometry(0.008, 8, 6), M.brass, core, Math.cos(a + 0.39) * 0.23, 0.48, Math.sin(a + 0.39) * 0.23);
    }
    // ---- the turret: a ring plate on the core that turns to aim (+Z at the target), the gun on a yoke at the front, and
    // the operator on a saddle behind it, pedalling a crank whose chain drives down into the core
    this.aim.position.y = HUB_Y; r.add(this.aim);
    mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.04, 48), M.dark, this.aim, 0, 0.0, 0);
    mesh(new THREE.TorusGeometry(0.25, 0.012, 8, 48), M.brass, this.aim, 0, 0.012, 0).rotation.x = Math.PI / 2;
    mesh(new RoundedBoxGeometry(0.16, 0.03, 0.3, 2, 0.01), M.plate, this.aim, 0, 0.02, -0.3); // tail plate under the saddle
    for (const s of [-1, 1]) { // the yoke cheeks the gun hangs between
      mesh(new RoundedBoxGeometry(0.03, 0.15, 0.14, 2, 0.01), M.steel, this.aim, s * 0.13, 0.09, 0.02);
      mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 18), M.brass, this.aim, s * 0.15, 0.12, 0.02).rotation.z = Math.PI / 2;
    }
    // operator: saddle on a post, crank and chain ring, control grips on posts either side
    const op = new THREE.Group(); op.position.set(0, 0.03, -0.38); op.scale.setScalar(1.25); this.aim.add(op);
    mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.13, 10), M.steel, op, 0, 0.065, 0);
    mesh(new RoundedBoxGeometry(0.06, 0.018, 0.09, 2, 0.008), M.rubber, op, 0, 0.135, 0);
    this.crank.position.set(0, 0.06, 0.15); op.add(this.crank);
    mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.008, 24), M.brass, this.crank).rotation.z = Math.PI / 2; // chain ring
    for (const s of [-1, 1]) { const arm = mesh(new THREE.BoxGeometry(0.008, 0.06, 0.012), M.steel, this.crank, s * 0.03, s * 0.02, 0); arm.rotation.x = 0; }
    mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 12), M.dark, op, 0, 0.06, 0.15).rotation.z = Math.PI / 2; // bottom bracket housing
    // chain from the crank down into the core: a dark loop through a slot in the ring plate
    mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 0.095, 0.15), V(0, 0.07, 0.25), V(0, 0.0, 0.31), V(0, 0.02, 0.2), V(0, 0.025, 0.15)], true), 40, 0.005, 5, true), M.dark, op, 0.04, 0, 0);
    for (const s of [-1, 1]) {
      mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.15, 8), M.steel, op, s * 0.09, 0.08, 0.18);
      mesh(new THREE.CapsuleGeometry(0.009, 0.035, 4, 8), M.rubber, op, s * 0.09, 0.16, 0.18).rotation.z = Math.PI / 2;
    }
    // the operator (operator.ts): legs follow the crank, hands on the grips
    this.operator = new Operator(op);
    this.heads = { gatling: this.gatling(), fireball: this.fireball(), rail: this.railgun() };
    // Gatling tracers: blue rounds streaking to the target
    for (let i = 0; i < 18; i++) { const m = mesh(new THREE.BoxGeometry(0.012, 0.012, 0.16), tracerMat, r); m.castShadow = false; m.visible = false; this.tracers.push({ m, v: V(0, 0, 0), life: 0 }); }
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
    const tornAt = this.tornAt, stub = mesh(new THREE.ConeGeometry(0.06, 0.12, 4), M.steel, d2, tornAt.x * 0.97, 0.1, tornAt.z * 0.97); stub.rotation.set(1.2, 0.4, 0.3);
    this.setHead('gatling'); this.setDamage(0);
    this.light.position.set(0, 0.9, 0.2); r.add(this.light);
  }

  /** a head: hung between the yoke cheeks on an elevation pivot; `muzzleAt` is where its shots leave */
  private headGroup(h: Head, muzzleZ: number, muzzleY = 0): { g: THREE.Group; elev: THREE.Group } {
    const g = new THREE.Group(); this.aim.add(g);
    const elev = new THREE.Group(); elev.position.set(0, 0.12, 0.02); g.add(elev); this.elev[h] = elev;
    const m = new THREE.Object3D(); m.position.set(0, muzzleY, muzzleZ); elev.add(m); this.muzzles[h] = m;
    for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.04, 16), M.brass, elev, s * 0.11, 0, 0).rotation.z = Math.PI / 2; // trunnions
    return { g, elev };
  }
  private gatling(): THREE.Group {
    const { g, elev } = this.headGroup('gatling', 0.74);
    // receiver with a brass-capped breech, a cocking housing on top, and glowing blue status rails so Gatling reads cleanly from above
    mesh(new RoundedBoxGeometry(0.19, 0.16, 0.28, 3, 0.025), M.steel, elev, 0, 0, -0.02);
    mesh(new RoundedBoxGeometry(0.14, 0.05, 0.2, 2, 0.015), M.dark, elev, 0, 0.1, -0.04);
    for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.012, 0.01, 0.16), gatLedMat, elev, s * 0.056, 0.128, -0.04).castShadow = false;
    mesh(lathe([[0, 0], [0.07, 0], [0.08, 0.02], [0.06, 0.04], [0, 0.04]], 28), M.brass, elev, 0, 0, -0.16).rotation.x = -Math.PI / 2;
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.008, 8, 6), M.brass, elev, s * 0.097, -0.05 + (i % 2) * 0.1, -0.1 + (i >> 1) * 0.15);
    // ammo drum on the left feeding a belt chute into the receiver
    const drum = new THREE.Group(); drum.position.set(-0.2, -0.02, -0.06); elev.add(drum);
    mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.11, 36), M.blueSteel, drum).rotation.z = Math.PI / 2;
    for (const x of [-0.05, 0.05]) mesh(new THREE.TorusGeometry(0.1, 0.008, 6, 36), M.brass, drum, x, 0, 0).rotation.y = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 16), M.brass, drum).rotation.z = Math.PI / 2;
    // a linked belt of brass rounds runs from the drum mouth up over the receiver's flank into the feed
    const feed = new THREE.CatmullRomCurve3([V(-0.2, 0.09, -0.05), V(-0.17, 0.13, -0.01), V(-0.11, 0.1, 0.02), V(-0.09, 0.05, 0.03)]);
    const round = new THREE.CylinderGeometry(0.008, 0.008, 0.05, 8), tip = new THREE.ConeGeometry(0.008, 0.016, 8), link = new THREE.BoxGeometry(0.056, 0.006, 0.012);
    for (let i = 0; i < 9; i++) {
      const u = i / 8, p = feed.getPointAt(u), tn = feed.getTangentAt(u), r = new THREE.Group(); r.position.copy(p); elev.add(r);
      r.quaternion.setFromUnitVectors(V(0, 0, 1), tn);
      mesh(round, M.brass, r).rotation.z = Math.PI / 2; mesh(tip, M.copper, r, 0.033, 0, 0).rotation.z = -Math.PI / 2; mesh(link, M.dark, r, 0, -0.008, 0);
    }
    // cooling slots along the receiver flanks, a ring sight on a post
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) mesh(new THREE.BoxGeometry(0.004, 0.012, 0.05), M.dark, elev, s * 0.096, 0.035 - i * 0.02, 0.04);
    mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.06, 6), M.steel, elev, 0, 0.15, 0.06);
    mesh(new THREE.TorusGeometry(0.022, 0.004, 6, 20), M.brass, elev, 0, 0.19, 0.06);
    // the barrel cluster rolls about +Z: six barrels, three clamps, a brass muzzle shroud
    this.barrels.position.set(0, 0, 0.12); elev.add(this.barrels);
    const barrel = new THREE.CylinderGeometry(0.016, 0.018, 0.58, 14);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, b = mesh(barrel, M.dark, this.barrels, Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0.29); b.rotation.x = Math.PI / 2; }
    for (const z of [0.03, 0.26]) mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.025, 28), M.steel, this.barrels, 0, 0, z).rotation.x = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.07, 28, 1, true), M.brass, this.barrels, 0, 0, 0.56).rotation.x = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.6, 8), M.steel, this.barrels, 0, 0, 0.29).rotation.x = Math.PI / 2;
    // heat bands on each barrel's last few centimetres, and a perforated cooling jacket between the clamps
    const tipG = new THREE.CylinderGeometry(0.0175, 0.0175, 0.06, 14);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; mesh(tipG, heatMat, this.barrels, Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0.55).rotation.x = Math.PI / 2; }
    mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.16, 28, 1, true), M.blueSteel, this.barrels, 0, 0, 0.145).rotation.x = Math.PI / 2;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; for (const z of [0.1, 0.145, 0.19]) mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.004, 8), M.dark, this.barrels, Math.cos(a) * 0.075, Math.sin(a) * 0.075, z).rotation.set(0, 0, a + Math.PI / 2); }
    this.flash = mesh(new THREE.ConeGeometry(0.09, 0.22, 12, 1, true), gatFlash, elev, 0, 0, 0.85); this.flash.rotation.x = Math.PI / 2; this.flash.castShadow = false; this.flash.visible = false;
    return g;
  }
  private fireball(): THREE.Group {
    const { g, elev } = this.headGroup('fireball', 0.42);
    // a domed breech housing on the ring, fuel tanks either side piped into it
    mesh(lathe([[0, 0], [0.19, 0], [0.21, 0.05], [0.19, 0.13], [0.13, 0.19], [0, 0.2]], 40), M.steel, g, 0, 0.0, -0.04);
    for (const s of [-1, 1]) {
      const tk = mesh(new THREE.CapsuleGeometry(0.05, 0.17, 6, 16), M.copper, g, s * 0.2, 0.07, -0.1); tk.rotation.x = Math.PI / 2;
      // glowing molten fuel sight-glass along the upper face of each copper tank so Fireball's orange heat reads from above
      mesh(new THREE.BoxGeometry(0.018, 0.014, 0.14), ember, g, s * 0.2, 0.12, -0.1).castShadow = false;
      for (const z of [-0.16, -0.04]) mesh(new THREE.TorusGeometry(0.051, 0.006, 6, 20), M.brass, g, s * 0.2, 0.07, z);
      mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(s * 0.2, 0.12, -0.08), V(s * 0.15, 0.17, -0.06), V(s * 0.06, 0.16, -0.02)]), 10, 0.01, 6), M.brass, g);
    }
    // a pressure gauge on the housing, its needle swinging with the fuel pressure; rivets round the dome's waist
    const gauge = new THREE.Group(); gauge.position.set(0.11, 0.17, 0.08); gauge.rotation.set(-0.6, 0.5, 0); g.add(gauge);
    mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.018, 24), M.brass, gauge).rotation.x = Math.PI / 2;
    mesh(new THREE.CircleGeometry(0.028, 24), gaugeFace, gauge, 0, 0, 0.0095);
    for (let i = 0; i < 3; i++) { const a = 2.4 - i * 0.6; mesh(new THREE.BoxGeometry(0.003, 0.008, 0.001), i === 2 ? ember : M.dark, gauge, Math.sin(a) * 0.021, Math.cos(a) * 0.021, 0.01).rotation.z = -a; }
    this.needle.position.z = 0.011; gauge.add(this.needle); mesh(new THREE.BoxGeometry(0.003, 0.022, 0.002), M.dark, this.needle, 0, 0.009, 0);
    for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; mesh(new THREE.SphereGeometry(0.007, 6, 4), M.brass, g, Math.cos(a) * 0.205, 0.05, -0.04 + Math.sin(a) * 0.205); }
    // the fat banded barrel on its trunnions, pitched to the arc of each lob; its throat glows
    this.fbBarrel.position.set(0, 0, 0); elev.add(this.fbBarrel);
    mesh(new THREE.CylinderGeometry(0.1, 0.115, 0.44, 36, 1, true), M.dark, this.fbBarrel, 0, 0, 0.18).rotation.x = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.44, 36, 1, true), M.lacquer, this.fbBarrel, 0, 0, 0.18).rotation.x = Math.PI / 2;
    mesh(new THREE.SphereGeometry(0.115, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.dark, this.fbBarrel, 0, 0, -0.04).rotation.x = -Math.PI / 2;
    for (const z of [0.02, 0.18, 0.36]) mesh(new THREE.TorusGeometry(0.11, 0.015, 8, 36), M.copper, this.fbBarrel, 0, 0, z);
    mesh(new THREE.TorusGeometry(0.095, 0.016, 8, 36), M.brass, this.fbBarrel, 0, 0, 0.4);
    // cooling fins round the chamber, and a pilot light: a blue igniter flame on a little arm under the lip
    for (let i = 0; i < 5; i++) mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.008, 36, 1, true), M.steel, this.fbBarrel, 0, 0, 0.05 + i * 0.022).rotation.x = Math.PI / 2;
    for (let i = 0; i < 5; i++) mesh(new THREE.RingGeometry(0.115, 0.15, 36), M.steel, this.fbBarrel, 0, 0, 0.05 + i * 0.022);
    mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, -0.11, 0.25), V(0, -0.14, 0.33), V(0, -0.115, 0.43)]), 8, 0.007, 6), M.brass, this.fbBarrel);
    this.pilot = mesh(new THREE.ConeGeometry(0.012, 0.04, 10), pilotMat, this.fbBarrel, 0, -0.105, 0.45); this.pilot.rotation.x = -0.3; this.pilot.castShadow = false;
    this.fbThroat = mesh(new THREE.CircleGeometry(0.078, 24), ember, this.fbBarrel, 0, 0, 0.3); this.fbThroat.castShadow = false;
    const glow = mesh(new THREE.CylinderGeometry(0.078, 0.05, 0.1, 24, 1, true), emberGlow, this.fbBarrel, 0, 0, 0.34); glow.rotation.x = Math.PI / 2; glow.castShadow = false;
    return g;
  }
  private railgun(): THREE.Group {
    const { g, elev } = this.headGroup('rail', 0.86, 0.01);
    mesh(new RoundedBoxGeometry(0.2, 0.14, 0.26, 3, 0.025), M.blueSteel, elev, 0, 0, -0.06);
    // twin rails with a slot between; the slot fills with light from the breech to the muzzle as it charges
    for (const s of [-1, 1]) mesh(new RoundedBoxGeometry(0.035, 0.075, 0.82, 2, 0.01), M.steel, elev, s * 0.042, 0.01, 0.42);
    mesh(new THREE.BoxGeometry(0.05, 0.03, 0.8), M.dark, elev, 0, -0.012, 0.43);
    this.railFill = mesh(new THREE.BoxGeometry(0.03, 0.02, 1), railFillMat, elev, 0, 0.012, 0.04); this.railFill.castShadow = false;
    // field coils down the barrel, each one lighting in turn as the charge climbs past it
    for (let i = 0; i < RAIL_COILS; i++) {
      const z = 0.1 + i * 0.1;
      mesh(new RoundedBoxGeometry(0.16, 0.11, 0.025, 2, 0.008), M.blueSteel, elev, 0, 0.01, z);
      const c = mesh(new THREE.TorusGeometry(0.062, 0.009, 6, 28), coilMats[i], elev, 0, 0.01, z + 0.017); c.castShadow = false;
    }
    // three charge caps on the breech
    [0, 1, 2].forEach((i) => {
      const z = -0.02 - i * 0.075;
      mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 18), M.ceramic, elev, 0.0, 0.1, z);
      mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.014, 18), M.brass, elev, 0.0, 0.145, z);
      const cap = mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 18), capMats[i], elev, 0.0, 0.156, z); cap.castShadow = false;
    });
    // a slotted muzzle brake, heat-sink fins on the breech flanks, braided cables from each cap down to the rails
    mesh(new RoundedBoxGeometry(0.13, 0.09, 0.08, 2, 0.012), M.steel, elev, 0, 0.01, 0.84);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) mesh(new THREE.BoxGeometry(0.01, 0.05, 0.014), M.dark, elev, s * 0.064, 0.01, 0.815 + i * 0.024);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) mesh(new THREE.BoxGeometry(0.03, 0.1, 0.006), M.steel, elev, s * 0.115, 0, -0.16 + i * 0.04);
    [0, 1, 2].forEach((i) => {
      const z = -0.02 - i * 0.075, s = i === 1 ? 0 : i === 0 ? 1 : -1;
      mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.03, 0.12, z), V(0.07 + s * 0.01, 0.12, z + 0.06), V(0.07, 0.05, 0.12 + i * 0.02)]), 10, 0.007, 6), i === 1 ? M.copper : M.dark, elev);
    });
    this.railFlash = mesh(new THREE.BoxGeometry(0.035, 0.025, 0.82), flashMat, elev, 0, 0.012, 0.42); this.railFlash.visible = false; this.railFlash.castShadow = false;
    return g;
  }

  setHead(h: Head) { this.head = h; for (const [k, g] of Object.entries(this.heads)) g.visible = k === h; }
  /** Sync diegetic Railgun charge (0..3) directly from the sim so caps & barrel coils show real charge state. */
  setRailCharge(charges: number) { this.railSynced = true; this.charge = Math.max(0, Math.min(3, charges)); }
  setDamage(n: number) {
    this.damage = n; this.dmg.forEach((g, i) => { g.visible = n > i; });
    this.torn.visible = n < 2;
    this.looseBoss.rotation.set(0, 0, 0); this.looseBoss.position.set(0, 0, 0);
  }
  /** fire the current head: the Gatling spins up and flashes, the launcher recoils, the railgun dumps its caps */
  fire() {
    if (this.head === 'gatling') { // the burst's first rounds are already on their way down the line
      const m = this.muzzle(), p = this.root.worldToLocal(m.p.clone());
      this.tracers.slice(0, 4).forEach((tr, i) => { const k = (i + 0.5) / 4; tr.m.position.copy(p).addScaledVector(m.d, 0.08 + k * this.range); tr.v.copy(m.d).multiplyScalar(14); tr.life = (1 - k) * this.range / 14; tr.m.quaternion.setFromUnitVectors(V(0, 0, 1), m.d); tr.m.visible = true; });
    }
    this.fireT = this.head === 'gatling' ? 0.6 : 0.25; if (this.head === 'fireball') this.recoil = 1; if (this.head === 'rail') { this.charge = 0; this.railT = 0.12; } }
  /** the rider shifted a tier (dir +1 up, -1 down): the head clunks over and rocks back, like a gearbox taking up */
  shift(dir: number) { this.lurchDir = Math.sign(dir) || 1; this.lurchAge = 0; }
  /** immediately snap yaw and elevation onto `target` (used on instant railgun shots so the slug leaves the bore dead-straight) */
  snapAim(target: THREE.Vector3) {
    this.aim.parent!.updateWorldMatrix(true, false);
    const p = this.aim.parent!.worldToLocal(target.clone());
    this.aim.rotation.y = Math.atan2(p.x, p.z);
    const piv = V(0, HUB_Y + 0.12, 0), dist = Math.hypot(p.x, p.z);
    this.range = Math.max(0.3, Math.hypot(dist, p.y - piv.y));
    const pitch = this.head === 'fireball' ? lobPitch(piv, p) : Math.atan2(p.y - piv.y, Math.max(0.2, dist));
    const e = this.elev[this.head];
    if (e) e.rotation.x = -Math.min(1.25, Math.max(-0.4, pitch));
    this.root.updateMatrixWorld(true);
  }
  /** muzzle point and direction in world space */
  muzzle(): { p: THREE.Vector3; d: THREE.Vector3 } {
    this.root.updateMatrixWorld(true);
    const m = this.muzzles[this.head]!, p = m.getWorldPosition(V(0, 0, 0)), d = V(0, 0, 1).transformDirection(m.matrixWorld);
    return { p, d };
  }
  /** `crank`: the rider's cadence in revolutions per second (the flywheel is geared 1:1 here) */
  update(t: number, dt: number, target: THREE.Vector3 | null, crank = 1.4) {
    // flywheel and belt
    const w = crank * Math.PI * 2 * 0.33;
    this.wheelA += w * dt; this.flywheel.rotation.y = -this.wheelA; this.hubPulley.rotation.y = -this.wheelA;
    this.genPulley.rotation.y = -this.wheelA * (0.1 / 0.11); BELT_TEX.offset.x = (this.wheelA * 0.1 * 10) / (2 * Math.PI) % 1;
    // the operator's crank turns with the flywheel (geared 3:1 up to it); legs follow the pedals, knees forward
    const ca = this.wheelA * 3; this.crank.rotation.x = -ca;
    this.operator.pose(ca);
    // turn to the target; the gun's elevation follows it (the launcher pitches to the lob's arc, the others aim straight)
    if (target) {
      this.aim.parent!.updateWorldMatrix(true, false); const p = this.aim.parent!.worldToLocal(target.clone()), want = Math.atan2(p.x, p.z);
      let d = want - this.aim.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); this.aim.rotation.y += d * Math.min(1, dt * 6);
      const piv = V(0, HUB_Y + 0.12, 0), dist = Math.hypot(p.x, p.z); this.range = Math.max(0.3, Math.hypot(dist, p.y - piv.y));
      for (const h of ['gatling', 'fireball', 'rail'] as Head[]) {
        const pitch = h === 'fireball' ? lobPitch(piv, p) : Math.atan2(p.y - piv.y, Math.max(0.2, dist)), e = this.elev[h]!;
        e.rotation.x += (-Math.min(1.25, Math.max(-0.4, pitch)) - e.rotation.x) * Math.min(1, dt * 6);
      }
    }
    this.fireT = Math.max(0, this.fireT - dt);
    // a shift's clunk: a damped rock of the head about its forward axis
    this.lurchAge += dt; this.aim.rotation.z = this.lurchAge < 1 ? this.lurchDir * 0.14 * Math.exp(-this.lurchAge * 5) * Math.cos(this.lurchAge * 26) : 0;
    // gatling: barrels roll up to speed while firing and coast down after; blue flash and tracers while the burst lasts
    const gat = this.fireT > 0 && this.head === 'gatling';
    this.rollV += ((gat ? 40 : 0) - this.rollV) * Math.min(1, dt * (this.fireT > 0 ? 8 : 1.5));
    this.roll += this.rollV * dt; this.barrels.rotation.z = this.roll;
    this.heat = Math.min(1, Math.max(0, this.heat + (gat ? dt / 1.2 : -dt / 3))); heatMat.color.copy(HEAT_OFF).lerp(HEAT_ON, this.heat * this.heat);
    this.flash.visible = gat && Math.sin(t * 90) > 0;
    if (this.flash.visible) { this.flash.scale.setScalar(0.8 + this.R() * 0.5); this.flash.rotation.y = this.R() * 6; }
    if (gat && dt > 0 && (this.shotT -= dt) <= 0) {
      this.shotT = 1 / 22; const tr = this.tracers.find((x) => x.life <= 0);
      if (tr) {
        const m = this.muzzle(), p = this.root.worldToLocal(m.p.clone()), dir = m.d.clone().add(V((this.R() - 0.5) * 0.03, (this.R() - 0.5) * 0.03, (this.R() - 0.5) * 0.03)).normalize();
        tr.m.position.copy(p).addScaledVector(dir, 0.08); tr.v.copy(dir).multiplyScalar(14); tr.life = this.range / 14; tr.m.quaternion.setFromUnitVectors(V(0, 0, 1), dir); tr.m.visible = true;
      }
    }
    for (const tr of this.tracers) { if (tr.life <= 0) continue; tr.life -= dt; tr.m.position.addScaledVector(tr.v, dt); if (tr.life <= 0) tr.m.visible = false; }
    // fireball: recoil back then ease home; the throat flares as it launches
    this.recoil = Math.max(0, this.recoil - dt * 3);
    this.fbBarrel.position.z = -Math.sin(Math.min(1, this.recoil) * Math.PI * 0.5) * 0.08 * this.recoil;
    const fl = 0.85 + 0.15 * Math.sin(t * 9) * Math.sin(t * 3.7) + this.recoil * 1.5;
    ember.color.setRGB(3.2 * fl, 1.2 * fl, 0.25 * fl); this.needle.rotation.z = 0.9 - this.recoil * 1.6 + Math.sin(t * 5.3) * 0.05;
    this.pilot.scale.set(1, 0.85 + 0.25 * Math.sin(t * 31) * Math.sin(t * 13), 1); emberGlow.opacity = Math.min(1, 0.6 * fl);
    // railgun: caps recharge one by one (synced from sim when live, else self-cycling for dev workbench);
    // the slot fills with light from breech to muzzle and each field coil lights in turn; the rails flash on a shot
    if (!this.railSynced) this.charge = Math.min(3, this.charge + dt / 0.8);
    this.railT = Math.max(0, this.railT - dt);
    const f = this.charge / 3, full = this.charge >= 1 ? 0.88 + 0.18 * Math.sin(t * 10) : 1;
    capMats.forEach((m, i) => m.color.copy(CAP_OFF).lerp(CAP_ON, Math.min(1, Math.max(0, this.charge - i)) * (0.85 + 0.15 * Math.sin(t * 7 + i))));
    coilMats.forEach((m, i) => m.color.copy(COIL_OFF).lerp(COIL_ON, Math.min(1, Math.max(0, f * RAIL_COILS - i)) * full));
    this.railFill.scale.z = Math.max(0.001, f * 0.8); this.railFill.position.z = 0.04 + f * 0.4; this.railFill.visible = f > 0.01;
    this.railFlash.visible = this.railT > 0;
    // damage: the broken boss swings on its cable and spits sparks
    if (this.damage >= 2) {
      const p = px(381.73, 417.18); this.looseBoss.position.set(p.x * 0.06, -0.05, p.z * 0.06); this.looseBoss.rotation.set(0.35 + Math.sin(t * 2.1) * 0.05, 0, 0.2);
      const on = Math.sin(t * 23) * Math.sin(t * 7.3) > 0.55; this.spark.visible = on; this.spark.position.set(p.x * 0.97, 0.12, p.z * 0.97); this.spark.scale.setScalar(0.5 + this.R());
    }
    this.light.color.setHex(gat ? 0x5aa0ff : this.head === 'rail' ? 0xff82ee : 0xffb050); this.light.intensity = 0.6 + (this.fireT > 0 ? 1.5 : 0) + this.recoil;
  }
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
