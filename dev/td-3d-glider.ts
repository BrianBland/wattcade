// The Glider (blue brood flyer) for the 3D test page, built in code.
//   After the 2D puppet: a slender bronze-black body (narrow pointed head with glowing eye pits and swept horn blades
//   → two ridged thorax plates → abdomen) and a long whipping tail of nine vertebrae with a barbed tip; two hooked
//   claws hang under the thorax. Thin in 2D, the silhouette reads in 3D because the bright wings carry it.
//   Wings: bat-like, vivid blue, on real bones (humerus, forearm, three fingers ending in hooked claws and a big
//   thumb hook at the wrist); the membrane is rebuilt every
//   frame between the bones with scalloped trailing edges, so it folds on the upstroke, spreads on the downstroke,
//   billows, and can tear off as its own piece.
// Flight: flap bursts and glides, banking into turns, bobbing against each beat. Kinetic hits knock it off line;
// lightning locks the wings rigid so it drops until it can beat again. Death: it falls out of the sky (a wing may
// tear away and flutter down on its own), bounces, and lies broken with its wings draped on the ground.
import * as THREE from 'three';
import { V, fbm, hex, mix, paint, rng, smooth, worley } from './td-3d-util';
import { type Alien, type AlienEnv, Ichor, type Weapon, Spasms, broodMaterials, gibStyle, limbGeo, orient, podGeo, scytheLegGeo, spikeGeo, triCount } from './td-3d-kit';

const M = broodMaterials({ dark: 0x0e0b0c, light: 0x5c4a3e, vein: 0x050304, glow: [70, 150, 255], membrane: 0x1a1430, memGlow: 0x2a50d0, blade: 0x1a1210, bladeGlow: 0x101a48, eye: 0x8fe8ff, ichor: 0x143c9a, ichorGlow: 0x0a2c88 }, 61);
// wing membrane, after the original roster Glider: smoky grey-blue translucent skin, tattered with holes that grow
// toward the trailing edge, and glowing blue veins (u runs along the trailing edge, v from the root outward)
const veinAt = (x: number, y: number) => { const f = ((x / 256) * 9 + (fbm(x / 40, y / 40, 72) - 0.5) * 0.5) % 1; return Math.min(f, 1 - f); };
const crossAt = (x: number, y: number) => { const f = ((y / 256) * 4 + (fbm(x / 30, y / 30, 74) - 0.5) * 0.6) % 1; return Math.min(f, 1 - f); };
const SKIN = paint(256, 256, (x, y) => {
  const n = fbm(x / 14, y / 14, 71), v = y / 256, smudge = fbm(x / 40, y / 40, 75);
  const c = mix(hex(0x2e3848), hex(0x8496b0), smooth(0.2, 0.85, n) * 0.8 + (1 - v) * 0.1);
  const o = mix(c, hex(0x14181f), smooth(0.55, 0.8, smudge) * 0.55 + smooth(0.9, 1, v) * 0.4);
  const vein = smooth(0.05, 0, veinAt(x, y)) * 0.7 + smooth(0.02, 0, crossAt(x, y)) * 0.12;
  return mix(o, hex(0x2a5ab8), vein);
});
const SKIN_GLOW = paint(256, 256, (x, y) => {
  const g = (smooth(0.035, 0, veinAt(x, y)) * (0.5 + 0.5 * smooth(0.25, 0.6, fbm(x / 25, y / 25, 73))) ) * 255;
  return [g * 0.15, g * 0.5, g];
});
// tatter: worley holes, none near the bones at the root, bigger and more of them toward the trailing edge
const SKIN_A = paint(256, 256, (x, y) => {
  const v = y / 256, w = worley(x / 22, y / 22, 76), edge = smooth(0.15, 0.95, v) * (0.55 + 0.45 * fbm(x / 30, y / 30, 77));
  const hole = w.id < 0.7 && w.f1 < 0.1 + 0.38 * edge && veinAt(x, y) > 0.045;
  return hole ? [0, 0, 0] : [255, 255, 255];
}, false);
const WING = new THREE.MeshStandardMaterial({ map: SKIN, emissiveMap: SKIN_GLOW, emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide, transparent: true, opacity: 0.9, alphaMap: SKIN_A, alphaTest: 0.5, depthWrite: true });
// wing bones carry the bright blue glow lines; claws, thumb hooks and the tail's arrowhead glow electric blue
const BONE = M.leg.clone(); BONE.emissiveMap = null; BONE.emissive = new THREE.Color(0x0c3cb0); BONE.emissiveIntensity = 1.2;
const CLAW = M.blade.clone(); CLAW.emissive = new THREE.Color(0x1c70ff); CLAW.emissiveIntensity = 1.6;
const SHELL_MATS = [M.shell, M.leg, M.plate, BONE];
const BASE_EMISSIVE = new Map<THREE.MeshStandardMaterial, THREE.Color>([...SHELL_MATS, M.membrane, WING, CLAW].map((m) => [m, m.emissive.clone()]));
const SHOCK = new THREE.Color(0xbfe8ff);

// bones (2D wing plane: x outward from the shoulder, z toward the tail)
const LH = 0.12, LF = 0.16, LFING = [0.21, 0.23, 0.19], TAIL_N = 9; // span per side about half the body + tail, as in the puppet
const SHOULDER = V(0.04, 0.03, -0.09), BODY_ATTACH = { x: 0.01, y: 0.16 }, HOVER_Y = 0.78;
const NU = 8, NV = 6, NU3 = 11;

interface Seg { g: THREE.Group; z: number }
interface WingRig { side: number; root: THREE.Group; hum: THREE.Mesh; fore: THREE.Mesh; fingers: THREE.Mesh[]; tips: THREE.Mesh[]; thumb: THREE.Mesh; mem: THREE.Mesh; torn: boolean; pos: THREE.Vector3; vel: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; rest: boolean }
interface WingPose { elev: number; fold: number; spread: number; lag: number; billow: number }

export class Glider implements Alien {
  readonly name = 'Glider'; readonly flying = true;
  readonly centre = new THREE.Vector3(); readonly gibCentre = new THREE.Vector3();
  readonly glow = new THREE.PointLight(0x4aa0ff, 0.4, 1.2, 2);
  private body = new THREE.Group(); private segs: Seg[] = []; private tail: THREE.Group[] = []; private claws: Array<{ side: number; socket: THREE.Mesh; claw: THREE.Mesh }> = [];
  private wings: WingRig[] = [];
  private ichor: Ichor;
  private dead = false; private deadT = 0; private kills = 0; private onBack = false; private landed = false; private flutter = 0;
  private pos = new THREE.Vector3(); private vel = new THREE.Vector3(); private q = new THREE.Quaternion(); private spin = new THREE.Vector3();
  // hit springs: positional knock and a roll/pitch tumble; lightning lock and the drop it causes
  private kp = new THREE.Vector3(); private kv = new THREE.Vector3(); private roll = 0; private rollV = 0; private pitch = 0; private pitchV = 0;
  private tense = 0; private sink = 0; private sinkV = 0; private flash = 0;
  private lastPos = new THREE.Vector3(); private lastYaw = 0; private bank = 0; private seeded = false;
  private all: THREE.Object3D[] = [];
  /** the tail cut free by a heavy hit, falling on its own */
  private tailOff = false; private tailP = new THREE.Vector3(); private tailV = new THREE.Vector3(); private tailQ = new THREE.Quaternion(); private tailW = new THREE.Vector3();
  private spasms = new Spasms(); private spasmR = rng(1); private jolt = 0;

  constructor(private env: AlienEnv, private sAt: number) {
    const add = <T extends THREE.Object3D>(o: T, parent: THREE.Object3D): T => { o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } }); parent.add(o); return o; };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => add(new THREE.Mesh(g, m), p);
    env.scene.add(this.body); this.all.push(this.body);
    // ---- body segments along −Z (front)
    const defs = [
      { z: -0.18, o: { L: 0.11, W: 0.034, Ht: 0.028, Hb: 0.024, keel: 0.008, seed: 3, nose: 0.42, tail: 0.85 }, m: M.plate },
      { z: -0.1, o: { L: 0.09, W: 0.05, Ht: 0.042, Hb: 0.036, keel: 0.01, rim: 0.07, seed: 5, kBack: 6 }, m: M.shell },
      { z: -0.03, o: { L: 0.08, W: 0.046, Ht: 0.04, Hb: 0.034, keel: 0.009, rim: 0.07, seed: 7, kBack: 6 }, m: M.shell },
      { z: 0.045, o: { L: 0.1, W: 0.034, Ht: 0.03, Hb: 0.028, keel: 0.007, rim: 0.06, seed: 9, kBack: 5, tail: 0.7 }, m: M.shell },
    ];
    for (const d of defs) {
      const g = new THREE.Group(); g.position.z = d.z; this.body.add(g);
      mesh(podGeo(d.o, 48, 22), d.m, g);
      if (d.o.seed !== 3) { const mem = mesh(podGeo({ L: d.o.L * 0.4, W: d.o.W * 0.8, Ht: d.o.Ht * 0.75, Hb: d.o.Hb * 0.75, seed: d.o.seed + 20, k: 2 }, 28, 10), M.membrane, g); mem.position.z = -d.o.L * 0.45; }
      // the puppet's ridged back: a short row of dorsal spines on each body plate
      if (d.o.seed !== 3) for (let k = 0; k < 3; k++) { const sp = mesh(spikeGeo(0.005, 0.02 + k * 0.004, 0.8, 0.4), M.blade, g); sp.position.set(0, d.o.Ht * 0.9, (k - 1) * d.o.L * 0.3); sp.rotation.set(-1.0, 0, 0); }
      this.segs.push({ g, z: d.z });
    }
    // head: eye pits, swept horn blades, hooked mandibles
    const head = this.segs[0].g;
    for (const s of [-1, 1]) {
      { const e = mesh(new THREE.SphereGeometry(0.0085, 12, 10), M.eyeGlow, head); e.castShadow = false; e.scale.set(0.8, 0.7, 1.3); e.position.set(s * 0.015, 0.017, -0.005); }
      const horn = mesh(spikeGeo(0.009, 0.09, 1.3, 0.35), M.blade, head); horn.position.set(s * 0.022, 0.028, 0.01); horn.rotation.set(-1.95, 0, -s * 0.35);
      const md = mesh(spikeGeo(0.006, 0.04, -0.9, 0.5), M.blade, head); md.position.set(s * 0.016, -0.018, -0.035); md.rotation.set(-1.2, 0, s * 0.35);
    }
    // dorsal fins on the thorax
    for (const i of [1, 2]) { const f = mesh(spikeGeo(0.01, 0.04, 1.2, 0.25), M.blade, this.segs[i].g); f.position.set(0, 0.04, 0.01); f.rotation.x = -0.6; }
    // tail: nine tapering vertebrae (each with a pair of side barbs) and a barbed tip, each its own group so it whips
    let parent: THREE.Object3D = this.body; let z = 0.095;
    for (let i = 0; i < TAIL_N + 1; i++) {
      const L = 0.05 - i * 0.0022, g = new THREE.Group(); g.position.z = i ? 0.05 - (i - 1) * 0.0022 : z; parent.add(g);
      if (i < TAIL_N) {
        const w = 0.02 - i * 0.0013;
        mesh(podGeo({ L: L * 1.05, W: w, Ht: w * 0.8, Hb: w * 0.75, rim: 0.1, seed: 30 + i, kBack: 4, tail: 0.75 }, 24, 12), M.shell, g).position.z = L * 0.5;
        for (const s of [-1, 1]) { const b = mesh(spikeGeo(0.0035, 0.012 + w * 0.4, 0.7, 0.4), M.blade, g); b.position.set(s * w * 0.8, w * 0.2, L * 0.75); b.rotation.set(Math.PI / 2 + 0.3, 0, -s * 1.1); }
      } else { const tip = mesh(spikeGeo(0.011, 0.07, 0.1, 0.35), CLAW, g); tip.rotation.x = Math.PI / 2; for (const s of [-1, 1]) { const b = mesh(spikeGeo(0.006, 0.035, 0.6, 0.3), CLAW, g); b.position.set(s * 0.006, 0, 0.015); b.rotation.set(Math.PI / 2 + 0.2, 0, s * 0.7); } }
      this.tail.push(g); parent = g; z = 0;
    }
    // hanging claws: a socket under the rear thorax and a hooked blade that swings below
    for (const s of [-1, 1]) {
      const socket = mesh(new THREE.SphereGeometry(0.016, 12, 10), M.plate, this.body); socket.scale.set(1, 0.8, 1.3); socket.position.set(s * 0.032, -0.04, -0.03);
      const claw = mesh(scytheLegGeo(0.13, 0.016, 0.22, 40 + s), M.blade, this.body);
      this.claws.push({ side: s, socket, claw });
    }
    // ---- wings
    const humG = limbGeo(LH, (t) => 0.011 * (1 - t * 0.35), { seed: 81 }), foreG = limbGeo(LF, (t) => 0.009 * (1 - t * 0.4), { seed: 82 });
    const fingG = LFING.map((l, i) => limbGeo(l, (t) => 0.005 * (1 - t * 0.75) + 0.0008, { seed: 83 + i, flat: 0.7 }));
    for (const s of [-1, 1]) {
      const root = new THREE.Group(); env.scene.add(root); this.all.push(root);
      const memGeo = new THREE.BufferGeometry();
      const nVerts = 2 * (NU + 1) * (NV + 1) + (NU3 + 1) * (NV + 1);
      memGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nVerts * 3), 3));
      const uv: number[] = [], idx: number[] = [];
      const panel = (base: number, nu: number, u0: number, u1: number) => {
        for (let j = 0; j <= NV; j++) for (let i = 0; i <= nu; i++) uv.push(u0 + (u1 - u0) * (i / nu), j / NV);
        for (let j = 0; j < NV; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      };
      panel(0, NU, 0, 0.3); panel((NU + 1) * (NV + 1), NU, 0.3, 0.6); panel(2 * (NU + 1) * (NV + 1), NU3, 0.6, 1);
      memGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); memGeo.setIndex(idx);
      const mem = new THREE.Mesh(memGeo, WING); mem.castShadow = true; mem.receiveShadow = true; mem.frustumCulled = false; root.add(mem);
      const thumb = mesh(spikeGeo(0.009, 0.06, -1.1, 0.5), CLAW, root);
      const tips = LFING.map(() => mesh(spikeGeo(0.005, 0.04, 1.3, 0.5), CLAW, root));
      this.wings.push({ side: s, root, hum: mesh(humG, BONE, root), fore: mesh(foreG, BONE, root), fingers: fingG.map((g) => mesh(g, BONE, root)), tips, thumb, mem, torn: false, pos: V(0, 0, 0), vel: V(0, 0, 0), q: new THREE.Quaternion(), spin: V(0, 0, 0), rest: false });
    }
    this.ichor = new Ichor(env, M.ichor, 0x0a1c5a);
    env.scene.add(this.glow);
  }
  get isGibbed() { return this.dead; }
  get partCount() { let n = 0; for (const o of this.all) o.traverse((c) => { if ((c as THREE.Mesh).isMesh) n++; }); return n; }

  hit(from: THREE.Vector3, power = 1, kind: Weapon = 'kinetic') {
    if (this.dead) return;
    const R = rng(77 + this.kills * 5 + Math.floor(this.pos.x * 100)), dir = this.centre.clone().sub(from).normalize();
    if (kind === 'lightning') { this.tense = Math.min(1.3, this.tense + 1.1 * power); this.flash = 0.6; return; }
    // kinetic: knocked off its line and set tumbling; the wings flinch
    this.kv.addScaledVector(dir, 1.4 * power).y += (R() - 0.3) * 0.8 * power;
    this.rollV += (R() < 0.5 ? -1 : 1) * (9 + R() * 6) * power; this.pitchV += (R() - 0.5) * 8 * power; this.flinch = 1;
    this.flash = 1; this.ichor.spray(this.centre, dir, 8, 1, 3);
  }
  private flinch = 0;

  gib(from: THREE.Vector3, kind: Weapon = 'kinetic', level = 1) {
    if (this.dead) return;
    const R = rng(311 + 41 * this.kills++), dir = this.centre.clone().sub(from).normalize(), style = gibStyle(kind);
    this.dead = true; this.deadT = 0; this.landed = false; this.flutter = 0; this.gibCentre.copy(this.pos);
    // the body becomes a falling rigid body, starting from its current flight state
    const shove = kind === 'lightning' ? 0.3 : kind === 'laser' ? 0.4 : 1.0;
    this.vel.copy(this.flightVel).addScaledVector(dir, shove); this.vel.y += kind === 'lightning' ? 0 : 0.6 * shove;
    this.spin.set((R() - 0.5) * 10, (R() - 0.5) * 6, (R() - 0.5) * 14);
    if (kind === 'lightning') { // rigid, spirals down, and keeps jerking after it lands
      this.tense = 1 + 0.15 * level; this.spin.set(0, (R() < 0.5 ? -1 : 1) * 7, (R() - 0.5) * 3);
      this.spasmR = rng(911 + this.kills * 23); this.spasms.start(level, this.spasmR);
    }
    this.onBack = R() < 0.4;
    // electrocuted: it falls whole. Rounds usually tear one wing away. A heavy hit cuts off both wings and the tail
    const tear = style === 'intact' ? [] : style === 'dramatic' ? this.wings : R() < 0.6 ? [this.wings[R() < 0.5 ? 0 : 1]] : [];
    const fling = style === 'dramatic' ? (kind === 'laser' ? 0.9 : 1.4) : 1;
    for (const w of tear) {
      w.torn = true; w.rest = false;
      w.pos.copy(this.pos); w.q.copy(this.q); w.vel.copy(this.vel).addScaledVector(V(w.side, 0.4, 0).applyQuaternion(this.q), 0.6 * fling);
      w.spin.set((R() - 0.5) * 4, (R() - 0.5) * 3, w.side * (6 + R() * 6));
      this.ichor.spray(this.centre, V(w.side, 0, 0).applyQuaternion(this.q), 10, 0.9, 5);
    }
    if (style === 'dramatic') {
      const t0 = this.tail[0]; this.env.scene.attach(t0); this.tailOff = true;
      t0.getWorldPosition(this.tailP); t0.getWorldQuaternion(this.tailQ);
      this.tailV.copy(this.vel).addScaledVector(V(0, 0.3, 1).applyQuaternion(this.q), 0.5 * fling);
      this.tailW.set((R() - 0.5) * 12, (R() - 0.5) * 6, (R() - 0.5) * 8);
      this.ichor.spray(this.tailP, V(0, 0, 1).applyQuaternion(this.q), 10, 0.9, 17);
    }
    this.flash = 1.2; this.ichor.spray(this.centre, dir, style === 'intact' ? 5 : style === 'dramatic' ? 22 : 14, 1.1, 9);
  }
  rebuild() {
    this.dead = false; this.landed = false; this.tense = 0; this.sink = this.sinkV = 0; this.kp.set(0, 0, 0); this.kv.set(0, 0, 0);
    this.roll = this.rollV = this.pitch = this.pitchV = 0; this.seeded = false;
    for (const w of this.wings) w.torn = false;
    if (this.tailOff) { const t0 = this.tail[0]; this.body.add(t0); t0.position.set(0, 0, 0.125); t0.quaternion.identity(); this.tailOff = false; }
    this.spasms.stop(); this.jolt = 0;
    this.ichor.clear();
  }

  private flightVel = new THREE.Vector3();
  step(dt: number) {
    // hit springs
    this.kv.addScaledVector(this.kp, -40 * dt).multiplyScalar(Math.exp(-5 * dt)); this.kp.addScaledVector(this.kv, dt);
    this.rollV += -60 * this.roll * dt; this.rollV *= Math.exp(-4 * dt); this.roll += this.rollV * dt;
    this.pitchV += -60 * this.pitch * dt; this.pitchV *= Math.exp(-5 * dt); this.pitch += this.pitchV * dt;
    this.flash = Math.max(0, this.flash - dt * 4); this.flinch = Math.max(0, this.flinch - dt * 3);
    // locked wings can't hold it up: it drops, then beats hard to climb back
    if (!this.dead) {
      if (this.tense > 0.15) this.sinkV -= 2.6 * dt; else this.sinkV += (-this.sink * 9 - this.sinkV * 4) * dt;
      this.sink = Math.max(-0.55, this.sink + this.sinkV * dt); if (this.sink <= -0.55) this.sinkV = 0;
    }
    this.tense = Math.max(0, this.tense - dt * (this.dead ? 0.9 : 2.2)); this.jolt = Math.max(0, this.jolt - dt * 5);
    if (this.dead) {
      this.deadT += dt; if (!this.landed) this.gibCentre.copy(this.pos);
      this.fall(dt, this.pos, this.vel, this.q, this.spin, 0.04, 1.2, (hard) => {
        if (!this.landed) { this.landed = true; this.gibCentre.copy(this.pos); this.ichor.spray(this.pos, V(0, 0, 0), hard ? 16 : 8, 0.7, 13); this.ichor.pool(this.pos, 0.28); }
      }, this.onBack);
      if (this.tailOff) this.fall(dt, this.tailP, this.tailV, this.tailQ, this.tailW, 0.015, 1.5, () => undefined, false);
      const j = this.spasms.step(dt), R = this.spasmR;
      if (j) { // a jolt: the wings snap rigid again; in the air it lurches, on the ground it bucks
        this.tense = Math.max(this.tense, 0.4 + j * 0.6); this.flash = Math.max(this.flash, 0.3 * j); this.jolt = j;
        this.spin.x += (R() - 0.5) * 6 * j; this.spin.z += (R() - 0.5) * 8 * j;
        if (this.landed) this.vel.y += 0.35 * j;
      }
      for (const w of this.wings) if (w.torn && !w.rest) this.fall(dt, w.pos, w.vel, w.q, w.spin, 0.012, 5, () => undefined, false, true);
      if (!this.landed && this.deadT % 0.08 < dt) this.ichor.spray(this.pos, V(0, -1, 0), 1, 0.3, Math.floor(this.deadT * 100)); // drips on the way down
    }
    this.ichor.step(dt);
  }
  /** rigid fall with drag, a tumble that damps on landing, and a settle into lying flat (on its back if `back`) */
  private fall(dt: number, p: THREE.Vector3, v: THREE.Vector3, q: THREE.Quaternion, w: THREE.Vector3, rest: number, drag: number, onLand: (hard: boolean) => void, back: boolean, leaf = false) {
    const gy = this.env.ground(p.x, p.z) + rest, air = p.y > gy + 0.002;
    if (air) {
      v.y -= 6.5 * dt; v.multiplyScalar(Math.exp(-drag * dt));
      if (leaf) { v.x += Math.sin(this.deadT * 9 + p.z * 20) * 0.9 * dt; v.z += Math.cos(this.deadT * 7) * 0.9 * dt; v.y = Math.max(v.y, -0.55); }
    }
    p.addScaledVector(v, dt);
    if (p.y < gy) {
      const hard = v.y < -1.2; p.y = gy; if (v.y < 0) v.y = -v.y * 0.22; v.x *= 0.5; v.z *= 0.5; w.multiplyScalar(0.45); onLand(hard);
    }
    const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(w.x * dt, w.y * dt, w.z * dt)); q.multiply(dq).normalize();
    if (!air || p.y <= gy + 0.01) { // settle flat on the ground, keeping its heading
      const up = V(0, 1, 0).applyQuaternion(q), want = back ? V(0, -1, 0) : V(0, 1, 0);
      const corr = new THREE.Quaternion().setFromUnitVectors(up, want), target = corr.multiply(q);
      q.slerp(target, Math.min(1, dt * 5)); w.multiplyScalar(Math.exp(-6 * dt)); v.multiplyScalar(Math.exp(-5 * dt));
    }
  }

  /** wing pose at flap phase φ; returns the shape for both wings */
  private wingPose(t: number, mode: string): WingPose {
    if (mode === 'still') return { elev: 0.12, fold: 0.05, spread: 1, lag: 0, billow: 0.01 };
    // flap bursts and glides: 1.7 s of beating, then 1.3 s gliding on spread wings
    const cyc = (t % 3) / 3, beating = smooth(0.62, 0.55, cyc) + smooth(0.95, 1, cyc), climb = Math.min(1, Math.max(0, -this.sink * 2.5));
    const b = Math.min(1, beating + climb), freq = 3.4 + climb * 2.2, ph = t * freq * Math.PI * 2;
    const flap = Math.sin(ph), up = Math.max(0, Math.cos(ph)); // cos > 0 on the upstroke
    return {
      elev: b * (0.75 * flap + 0.05) + (1 - b) * (0.16 + 0.03 * Math.sin(t * 6)),
      fold: b * (0.15 + 0.55 * up * up) + (1 - b) * 0.04,
      spread: b * (1 - 0.55 * up) + (1 - b),
      lag: b * Math.cos(ph) * 0.09, billow: b * -0.022 * Math.cos(ph) + (1 - b) * 0.012,
    };
  }
  /** wing points in body-local space for one side */
  private wingPoints(side: number, P: WingPose) {
    const a1 = 0.15 + P.fold * 0.55, E2 = [Math.cos(a1) * LH, Math.sin(a1) * LH];
    const a2 = a1 - 1.0 + P.fold * 1.9, W2 = [E2[0] + Math.cos(a2) * LF, E2[1] + Math.sin(a2) * LF];
    const sp = 0.3 + 0.7 * P.spread;
    const F2 = LFING.map((l, i) => { const a = a2 + [0.95, 1.5, 2.05][i] * sp + P.fold * 0.5 * i; return [W2[0] + Math.cos(a) * l * (1 - P.fold * 0.25), W2[1] + Math.sin(a) * l * (1 - P.fold * 0.25)]; });
    const span = LH + LF + LFING[0];
    const to3 = (x: number, z: number, extra = 0) => {
      const ce = Math.cos(P.elev), se = Math.sin(P.elev), lag = -P.lag * (x / span) ** 2;
      return V(side * (SHOULDER.x + x * ce), SHOULDER.y + x * se + lag + extra, SHOULDER.z + z);
    };
    return { to3, S: to3(0, 0), E: to3(E2[0], E2[1]), W: to3(W2[0], W2[1]), F: F2.map(([x, z]) => to3(x, z)), F2, W2, E2 };
  }
  private poseWing(w: WingRig, P: WingPose) {
    const pts = this.wingPoints(w.side, P), out = V(w.side, 0, 0), up = V(0, 1, 0);
    orient(w.hum, pts.S, pts.E.clone().sub(pts.S), up);
    orient(w.fore, pts.E, pts.W.clone().sub(pts.E), up);
    pts.F.forEach((f, i) => { const d = f.clone().sub(pts.W); orient(w.fingers[i], pts.W, d, up); orient(w.tips[i], f, d, d.clone().cross(V(0, -1, 0))); }); // hooked claws curl down at the fingertips (spike bend is +Z)
    orient(w.thumb, pts.W, V(w.side * 0.3, 0.4, -1), out);
    // membrane: two finger panels rooted at the wrist, and the big panel between the last finger, the body and the arm
    const pos = (w.mem.geometry.attributes.position as THREE.BufferAttribute), arr = pos.array as Float32Array;
    let k = 0;
    const put = (p: THREE.Vector3) => { arr[k++] = p.x; arr[k++] = p.y; arr[k++] = p.z; };
    const [Wx, Wz] = pts.W2;
    for (let f = 0; f < 2; f++) {
      const [ax, az] = pts.F2[f], [bx, bz] = pts.F2[f + 1];
      for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
        const u = i / NU, v = j / NV, sc = Math.sin(Math.PI * u) ** 0.7 * 0.36; // deep scallops between the claws
        const ex = ax + (bx - ax) * u, ez = az + (bz - az) * u, tx = ex + (Wx - ex) * sc, tz = ez + (Wz - ez) * sc;
        put(pts.to3(Wx + (tx - Wx) * v, Wz + (tz - Wz) * v, P.billow * Math.sin(Math.PI * u) * Math.sin(Math.PI * v)));
      }
    }
    const [cx, cz] = pts.F2[2], [Bx, Bz] = [BODY_ATTACH.x, BODY_ATTACH.y], arm = [[Wx, Wz], pts.E2, [0, 0]] as const;
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU3; i++) {
      const u = i / NU3, v = j / NV, sc = Math.sin(Math.PI * u) ** 0.7 * 0.28;
      const a = u < 0.5 ? 0 : 1, lu = u < 0.5 ? u * 2 : u * 2 - 1, rx = arm[a][0] + (arm[a + 1][0] - arm[a][0]) * lu, rz = arm[a][1] + (arm[a + 1][1] - arm[a][1]) * lu;
      const ex = cx + (Bx - cx) * u, ez = cz + (Bz - cz) * u, tx = ex + (rx - ex) * sc, tz = ez + (rz - ez) * sc;
      put(pts.to3(rx + (tx - rx) * v, rz + (tz - rz) * v, P.billow * 1.4 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v)));
    }
    pos.needsUpdate = true; w.mem.geometry.computeVertexNormals(); w.mem.geometry.computeBoundingSphere();
  }

  update(t: number, mode: string) {
    const te = Math.min(1, this.tense);
    for (const [m, c] of BASE_EMISSIVE) m.emissive.copy(c).lerp(SHOCK, te * 0.7);
    const sh = te * (0.6 + 0.4 * Math.sin(t * 59) * Math.sin(t * 21)), life = this.dead ? 1 - 0.85 * smooth(0, 2.5, this.deadT) : 1;
    for (const m of SHELL_MATS) m.emissiveIntensity = (m === BONE ? 1.2 : 1.2) * (1 + this.flash * 2 + sh * 1.2) * life; CLAW.emissiveIntensity = (1.6 + this.flash * 2) * life;
    M.membrane.emissiveIntensity = (1 + 0.3 * Math.sin(t * 3.3) + this.flash * 2) * life; WING.emissiveIntensity = (1.4 + sh * 1.5 + this.flash) * life;
    M.eyeGlow.color.setHex(0x5ac8ff).multiplyScalar(2 * life);
    if (!this.dead) {
      // flight path: hover with a drifting figure-eight, or fly the road at speed
      const walk = mode === 'walk', idle = mode !== 'still';
      let P: THREE.Vector3, yawT: number;
      if (walk) {
        const lo = 1, span = this.env.length - 2, s = lo + ((((this.sAt + t * 0.75 - lo) % span) + span) % span), p = this.env.path(s);
        const off = Math.sin(t * 0.9) * 0.25; P = V(p.x - p.tz * off, 0, p.z + p.tx * off); yawT = Math.atan2(-p.tx, -p.tz) - Math.cos(t * 0.9) * 0.22;
      } else {
        const p = this.env.path(this.sAt), a = idle ? t * 0.55 : 0;
        P = V(p.x + Math.sin(a) * 0.18 * (idle ? 1 : 0), 0, p.z + Math.sin(a * 2) * 0.09); yawT = Math.atan2(-p.tx, -p.tz) + (idle ? Math.cos(a) * 0.35 : 0);
      }
      const W = this.wingPose(t, mode), bob = -W.elev * 0.04;
      P.y = this.env.ground(P.x, P.z) + HOVER_Y + (idle ? Math.sin(t * 1.3) * 0.05 : 0) + bob + this.sink;
      P.add(this.kp);
      if (!this.seeded) { this.lastPos.copy(P); this.lastYaw = yawT; this.seeded = true; }
      this.flightVel.copy(P).sub(this.lastPos).multiplyScalar(60); this.lastPos.copy(P);
      let dy = yawT - this.lastYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.lastYaw = yawT;
      this.bank += (THREE.MathUtils.clamp(-dy * 25, -0.6, 0.6) - this.bank) * 0.1;
      const climbPitch = THREE.MathUtils.clamp(this.flightVel.y * 0.4, -0.4, 0.4);
      this.pos.copy(P);
      this.q.setFromEuler(new THREE.Euler(climbPitch + this.pitch + W.elev * 0.06 + te * -0.15, yawT, this.bank + this.roll + (te ? Math.sin(t * 71) * 0.05 * te : 0), 'YXZ'));
      // tetany: wings locked flat and rigid; flinch: wings snap in
      const L: WingPose = te > 0.05 ? { elev: 0.05 + Math.sin(t * 83) * 0.03 * te, fold: 0, spread: 1, lag: 0, billow: 0 } : this.flinch > 0 ? { ...W, fold: Math.max(W.fold, this.flinch * 0.8), elev: W.elev + this.flinch * 0.6 } : W;
      this.pose(t, L, mode, te);
    } else {
      // limp in the air (a dead flutter), splayed flat once down
      const flap = this.landed ? 0 : Math.sin(this.deadT * 13) * 0.25;
      const upY = V(0, 1, 0).applyQuaternion(this.q).y;
      const L: WingPose = te > 0.05 ? { elev: 0.05 + this.jolt * 0.5 * Math.sin(t * 47), fold: 0, spread: 1, lag: 0, billow: 0 } : this.landed ? { elev: -0.25 * Math.sign(upY || 1), fold: 0.12, spread: 0.85, lag: 0, billow: -0.01 } : { elev: 0.3 + flap, fold: 0.35 + flap * 0.4, spread: 0.6, lag: 0.05, billow: 0.03 };
      this.pose(t, L, 'dead', te);
    }
    this.ichor.draw();
  }
  private pose(t: number, W: WingPose, mode: string, te: number) {
    this.body.position.copy(this.pos); this.body.quaternion.copy(this.q); this.body.updateMatrixWorld();
    this.centre.copy(this.pos);
    const live = mode !== 'still' && mode !== 'dead';
    // body segments flex a little against each other with the beat; the tail whips in a lagging wave
    this.segs[0].g.rotation.set(live ? Math.sin(t * 2.1) * 0.08 : 0, live ? Math.sin(t * 0.9) * 0.15 : 0, 0);
    this.segs[3].g.rotation.x = -W.elev * 0.12;
    this.tail.forEach((g, i) => {
      if (i === 0 && this.tailOff) { g.position.copy(this.tailP); g.quaternion.copy(this.tailQ); return; }
      const amp = (mode === 'dead' ? (this.landed ? 0 : 0.2) : live ? 0.22 : 0.05) * 0.5, ph = t * (mode === 'dead' ? 9 : 4.2) - i * 0.5; // nine vertebrae share the whip
      g.rotation.set((te ? -0.12 : 0.035 + Math.sin(ph * 0.7) * amp * 0.6) + (mode === 'dead' && this.landed ? 0.05 : 0), Math.sin(ph) * amp, 0);
    });
    // claws dangle and trail behind
    for (const c of this.claws) {
      const sw = live ? Math.sin(t * 3.4 + c.side) * 0.25 : mode === 'dead' ? 0.6 : 0;
      const hip = c.socket.position.clone(), dir = V(c.side * 0.15, -1, 0.35 + sw + (te ? -0.4 : 0)).normalize();
      orient(c.claw, hip, dir, V(0, 0, 1));
    }
    // wings: attached to the body, or flying free when torn
    for (const w of this.wings) {
      if (w.torn) { w.root.position.copy(w.pos); w.root.quaternion.copy(w.q); this.poseWing(w, { elev: 0.1, fold: 0.25 + Math.sin(this.deadT * 11 + w.side) * 0.1 * (w.rest ? 0 : 1), spread: 0.7, lag: 0, billow: 0.02 }); }
      else { w.root.position.copy(this.pos); w.root.quaternion.copy(this.q); this.poseWing(w, W); }
    }
    this.glow.position.copy(this.pos).add(V(0, -0.08, 0)); this.glow.intensity = (this.dead ? 0.2 * (1 - smooth(0, 2, this.deadT)) : 0.4) + this.flash * 0.6 + te * 0.6;
  }
  roots() { return this.segs.map((s) => s.g); }
  triangles() { return triCount(this.all); }
  setVisible(v: boolean) { for (const o of this.all) o.visible = v; this.tail[0].visible = v; this.glow.visible = v; this.ichor.visible = v; }
}
