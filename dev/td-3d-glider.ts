// The Glider (blue brood flyer) for the 3D test page, built in code after the original roster concept art
// (docs/towerdefense/concept/codex/glider-parts/comparison.png on the concept-art branches).
//   Body: slender warm-bronze plates with a ridged back and a blue seam down the spine; a narrow pointed head with one
//   big pair of blue eyes and curled mandible talons; sixteen tail vertebrae (plated centrum, swept neural spine, two
//   transverse barbs, a glowing joint ring) ending in a glowing barbed arrowhead; two pairs of hanging talons.
//   Wings: bat-like on real bones (humerus, forearm, three fingers) with blue light lines along the bones, long
//   bronze-to-blue talons at the fingertips and a big hooked wrist talon; pale smoky membrane with glowing blue veins,
//   rebuilt every frame between the bones with scalloped trailing edges. The membrane starts whole: hits tear holes
//   (ragged for rounds, burning purple-to-orange for the laser and railgun), and a torn wing can come off.
// Flight: flap bursts and glides, banking into turns, bobbing against each beat. Kinetic hits knock it off line;
// lightning locks the wings rigid so it drops until it can beat again. Death: it falls out of the sky, bounces, and
// lies broken with its wings draped on the ground.
import * as THREE from 'three';
import { V, fbm, hex, mix, paint, rng, smooth } from './td-3d-util';
import { type Alien, type AlienEnv, Ichor, type Weapon, Spasms, broodMaterials, gibStyle, limbGeo, orient, podGeo, spikeGeo, surface, triCount } from './td-3d-kit';

const M = broodMaterials({ dark: 0x120c0a, light: 0x8a6448, vein: 0x050304, glow: [70, 150, 255], membrane: 0x1a1430, memGlow: 0x2a50d0, blade: 0x1a1210, bladeGlow: 0x101a48, eye: 0x8fe8ff, ichor: 0x143c9a, ichorGlow: 0x0a2c88 }, 61);
// wing membrane, after the original roster Glider: pale smoky grey skin, darker toward the edges, with bright blue
// veins (u runs along the trailing edge, v from the root outward). It starts whole: weapons tear the holes (see tear())
const veinAt = (x: number, y: number) => { const f = ((x / 256) * 9 + (fbm(x / 40, y / 40, 72) - 0.5) * 0.5) % 1; return Math.min(f, 1 - f); };
const SKIN = paint(256, 256, (x, y) => {
  const n = fbm(x / 14, y / 14, 71), v = y / 256, smudge = fbm(x / 40, y / 40, 75);
  const c = mix(hex(0x2c3644), hex(0xa4b8d4), smooth(0.2, 0.85, n) * 0.75 + (1 - v) * 0.2);
  const o = mix(c, hex(0x10141c), smooth(0.6, 0.85, smudge) * 0.45 + smooth(0.8, 1, v) * 0.55);
  return mix(o, hex(0x2a64e0), smooth(0.05, 0, veinAt(x, y)) * 0.85);
});
const SKIN_GLOW = paint(256, 256, (x, y) => {
  const g = smooth(0.04, 0, veinAt(x, y)) * (0.55 + 0.45 * smooth(0.25, 0.6, fbm(x / 25, y / 25, 73))) * 255;
  return [g * 0.15, g * 0.55, g];
});
const WING = new THREE.MeshStandardMaterial({ map: SKIN, emissiveMap: SKIN_GLOW, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide, transparent: true, opacity: 0.93 });
const MAX_TEARS = 10;
// wing bones: bronze with a bright blue line along the top (limb u = 0 faces the `side` axis, i.e. up)
const BONE_GLOW = paint(64, 8, (x) => { const u = x / 64, g = smooth(0.09, 0.0, Math.min(u, 1 - u)) * 255; return [g * 0.2, g * 0.55, g]; });
const BONE = M.leg.clone(); BONE.emissiveMap = BONE_GLOW; BONE.emissive = new THREE.Color(0xffffff); BONE.emissiveIntensity = 1.1; BONE.metalness = 0.05; BONE.color.setRGB(0.85, 0.6, 0.42);
// talons: polished bronze running into glowing electric blue toward the point (v along the talon)
const TALON_MAP = paint(8, 128, (_x, y) => mix(hex(0x3a2216), hex(0x1048e0), smooth(0.3, 0.85, 1 - y / 128)));
const TALON_GLOW = paint(8, 128, (_x, y) => { const g = smooth(0.3, 1, 1 - y / 128) * 255; return [g * 0.05, g * 0.35, g]; });
const TALON = new THREE.MeshPhysicalMaterial({ map: TALON_MAP, emissiveMap: TALON_GLOW, emissive: 0xffffff, emissiveIntensity: 1.3, roughness: 0.35, metalness: 0.2, clearcoat: 0.6, side: THREE.DoubleSide });
// blue light lines: dorsal seams, segment rings, vertebra joints
const GLOWLINE = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.12, 0.45, 1.7) });
/** a long curved talon along +Y curling toward +X by `curl` radians, tapering to a point */
function talonGeo(len: number, r0: number, curl: number): THREE.BufferGeometry {
  return surface(10, 36, (u, v, out) => {
    const a = curl * v, cx = (len * (1 - Math.cos(a))) / curl, cy = (len * Math.sin(a)) / curl;
    const th = u * Math.PI * 2, r = r0 * Math.pow(1 - v, 0.75) + 0.0005, c = Math.cos(th) * r;
    out.set(cx + Math.cos(a) * c, cy - Math.sin(a) * c, Math.sin(th) * r * 0.75);
  });
}
const SHELL_MATS = [M.shell, M.leg, M.plate, BONE];
for (const m of [M.shell, M.leg, M.plate, BONE] as THREE.MeshPhysicalMaterial[]) { m.roughness = 0.42; m.clearcoat = 0.5; m.clearcoatRoughness = 0.35; m.envMapIntensity = 0.3; m.color.multiply(new THREE.Color(1.25, 0.85, 0.6)); } // warm bronze, not mirror-steel
const BASE_EMISSIVE = new Map<THREE.MeshStandardMaterial, THREE.Color>([...SHELL_MATS, M.membrane, WING, TALON].map((m) => [m, m.emissive.clone()]));
const SHOCK = new THREE.Color(0xbfe8ff);

// bones (2D wing plane: x outward from the shoulder, z toward the tail)
const LH = 0.12, LF = 0.16, LFING = [0.21, 0.23, 0.19], TAIL_N = 16, TAIL_Z = 0.095; // span per side about half the body + tail, as in the concept
const SHOULDER = V(0.04, 0.03, -0.09), BODY_ATTACH = { x: 0.01, y: 0.16 }, HOVER_Y = 0.78;
const NU = 8, NV = 6, NU3 = 11;

interface Seg { g: THREE.Group; z: number }
interface WingRig { side: number; root: THREE.Group; hum: THREE.Mesh; fore: THREE.Mesh; fingers: THREE.Mesh[]; tips: THREE.Mesh[]; thumb: THREE.Mesh; mem: THREE.Mesh; mat: THREE.MeshStandardMaterial; tears: THREE.Vector4[]; tearN: { value: number }; torn: boolean; pos: THREE.Vector3; vel: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; rest: boolean }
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
      // the concept's ridged back: a row of dorsal spines and a blue seam down the spine
      if (d.o.seed !== 3) for (let k = 0; k < 3; k++) { const sp = mesh(spikeGeo(0.005, 0.02 + k * 0.004, 0.8, 0.4), M.blade, g); sp.position.set(0, d.o.Ht * 0.9, (k - 1) * d.o.L * 0.3); sp.rotation.set(-1.0, 0, 0); }
      const seam = mesh(new THREE.CylinderGeometry(0.0018, 0.0018, d.o.L * 0.85, 6).rotateX(Math.PI / 2), GLOWLINE, g); seam.position.y = d.o.Ht * 0.97; seam.castShadow = false;
      this.segs.push({ g, z: d.z });
    }
    // head: eye pits, swept horn blades, hooked mandibles
    const head = this.segs[0].g;
    for (const s of [-1, 1]) {
      { const e = mesh(new THREE.SphereGeometry(0.0085, 12, 10), M.eyeGlow, head); e.castShadow = false; e.scale.set(0.8, 0.7, 1.3); e.position.set(s * 0.015, 0.017, -0.005); }
      const horn = mesh(spikeGeo(0.007, 0.06, 1.3, 0.35), M.blade, head); horn.position.set(s * 0.02, 0.024, 0.02); horn.rotation.set(-1.95, 0, -s * 0.35);
      // side mandible hooks, curling in toward the snout
      const md = mesh(talonGeo(0.05, 0.0055, 1.9), TALON, head); orient(md, V(s * 0.02, -0.01, -0.02), V(s * 0.55, -0.15, -1), V(-s, 0, 0));
    }
    // dorsal fins on the thorax
    for (const i of [1, 2]) { const f = mesh(spikeGeo(0.01, 0.04, 1.2, 0.25), M.blade, this.segs[i].g); f.position.set(0, 0.04, 0.01); f.rotation.x = -0.6; }
    // tail: sixteen vertebrae, each a plated centrum with a swept neural spine, two transverse barbs and a glowing joint
    // ring, ending in a glowing barbed arrowhead; each its own group so the chain can whip
    let parent: THREE.Object3D = this.body, prevL = 0;
    for (let i = 0; i <= TAIL_N; i++) {
      const L = 0.03 - i * 0.0007, g = new THREE.Group(); g.position.z = i ? prevL : TAIL_Z; parent.add(g); prevL = L;
      if (i < TAIL_N) {
        const w = 0.017 - i * 0.00068;
        mesh(podGeo({ L: L * 1.12, W: w, Ht: w * 0.85, Hb: w * 0.7, rim: 0.14, flare: 0.004, seed: 30 + i, k: 2.6, kBack: 3, tail: 0.8 }, 24, 14), M.shell, g).position.z = L * 0.5;
        const ns = mesh(spikeGeo(0.0035, 0.009 + w * 0.55, 1.1, 0.35), M.blade, g); ns.position.set(0, w * 0.75, L * 0.45); ns.rotation.set(-1.15, 0, 0);
        for (const sd of [-1, 1]) { const b = mesh(spikeGeo(0.0028, 0.006 + w * 0.45, 0.8, 0.4), M.blade, g); b.position.set(sd * w * 0.85, 0, L * 0.55); b.rotation.set(Math.PI / 2 + 0.5, 0, -sd * 1.25); }
        const ring = mesh(new THREE.TorusGeometry(w * 0.8, 0.0011, 5, 24), GLOWLINE, g); ring.scale.y = 0.8; ring.castShadow = false;
      } else {
        const tip = mesh(spikeGeo(0.014, 0.065, 0, 0.22), TALON, g); tip.rotation.x = Math.PI / 2;
        for (const sd of [-1, 1]) { const b = mesh(talonGeo(0.04, 0.0045, -1.2 * sd), TALON, g); orient(b, V(sd * 0.008, 0, 0.012), V(sd * 0.5, 0, -1), V(1, 0, 0)); }
      }
      this.tail.push(g); parent = g;
    }
    // hanging claws: two pairs of long talons under the thorax that swing with the flight
    for (const zc of [-0.1, -0.035]) for (const sd of [-1, 1]) {
      const socket = mesh(new THREE.SphereGeometry(0.012, 12, 10), M.plate, this.body); socket.scale.set(1, 0.8, 1.3); socket.position.set(sd * 0.026, -0.032, zc);
      const claw = mesh(talonGeo(zc < -0.05 ? 0.065 : 0.08, 0.007, 1.4), TALON, this.body);
      this.claws.push({ side: sd, socket, claw });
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
      const tears = Array.from({ length: MAX_TEARS }, () => new THREE.Vector4()), tearN = { value: 0 }, mat = WING.clone();
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uTear: { value: tears }, uTearN: tearN });
        sh.fragmentShader = `uniform vec4 uTear[${MAX_TEARS}];\nuniform int uTearN;\n` + sh.fragmentShader
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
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
  vec3 tearHot = mix(vec3(2.6, 0.75, 0.1), vec3(1.7, 0.45, 3.8), smoothstep(0.6, 0.9, tearHeat)) * smoothstep(0.04, 0.5, tearHeat);
  totalEmissiveRadiance = mix(totalEmissiveRadiance * (1.0 - 0.6 * tearRim), tearHot * 1.4, smoothstep(0.5, 1.0, tearRim) * step(0.01, tearHeat));`);
      };
      mat.customProgramCacheKey = () => 'gliderwing';
      const mem = new THREE.Mesh(memGeo, mat); mem.castShadow = true; mem.receiveShadow = true; mem.frustumCulled = false; root.add(mem);
      const thumb = mesh(talonGeo(0.09, 0.0085, 1.7), TALON, root);
      const tips = LFING.map((_, i) => mesh(talonGeo(0.075 - i * 0.008, 0.0055, 1.5), TALON, root));
      this.wings.push({ side: s, root, hum: mesh(humG, BONE, root), fore: mesh(foreG, BONE, root), fingers: fingG.map((g) => mesh(g, BONE, root)), tips, thumb, mem, mat, tears, tearN, torn: false, pos: V(0, 0, 0), vel: V(0, 0, 0), q: new THREE.Quaternion(), spin: V(0, 0, 0), rest: false });
    }
    this.ichor = new Ichor(env, M.ichor, 0x0a1c5a);
    env.scene.add(this.glow);
  }
  get isGibbed() { return this.dead; }
  get partCount() { let n = 0; for (const o of this.all) o.traverse((c) => { if ((c as THREE.Mesh).isMesh) n++; }); return n; }

  /** rip a hole in a wing's membrane: rounds leave ragged dark holes, the laser and the railgun burn theirs (heat 0-1
   *  runs purple, orange, then cauterized). Holes live in membrane uv space, so they fold and billow with the wing */
  tear(R: () => number, kind: Weapon, n: number) {
    const heat = kind === 'rail' ? 1 : kind === 'laser' ? 0.8 : kind === 'fire' || kind === 'fireball' ? 0.45 : 0;
    for (let i = 0; i < n; i++) {
      const w = this.wings[R() < 0.5 ? 0 : 1], r = kind === 'kinetic' ? 0.05 + R() * 0.04 : 0.09 + R() * 0.05;
      if (w.tearN.value >= MAX_TEARS) w.tears.copyWithin(0, 1), w.tearN.value--;
      w.tears[w.tearN.value++].set(0.05 + R() * 0.9, 0.25 + R() * 0.65, r, heat);
    }
  }
  hit(from: THREE.Vector3, power = 1, kind: Weapon = 'kinetic') {
    if (this.dead) return;
    const R = rng(77 + this.kills * 5 + Math.floor(this.pos.x * 100)), dir = this.centre.clone().sub(from).normalize();
    if (kind !== 'lightning') this.tear(R, kind, kind === 'kinetic' ? 1 + Math.floor(R() * 2) : 1);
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
    if (style !== 'intact') this.tear(R, kind, style === 'dramatic' ? 4 : 2);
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
    for (const w of this.wings) { w.torn = false; w.tearN.value = 0; }
    if (this.tailOff) { const t0 = this.tail[0]; this.body.add(t0); t0.position.set(0, 0, TAIL_Z); t0.quaternion.identity(); this.tailOff = false; }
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
    for (const w of this.wings) for (let i = 0; i < w.tearN.value; i++) w.tears[i].w = Math.max(0, w.tears[i].w - dt * 0.17);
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
    pts.F.forEach((f, i) => { const d = f.clone().sub(pts.W); orient(w.fingers[i], pts.W, d, up); orient(w.tips[i], f, d, V(0, -1, 0)); }); // long talons at the fingertips, curling down
    orient(w.thumb, pts.W, V(w.side * 0.35, 0.55, -1), V(-w.side, 0.2, 0)); // the big wrist talon hooks in over the head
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
    for (const m of SHELL_MATS) m.emissiveIntensity = 1.2 * (1 + this.flash * 2 + sh * 1.2) * life;
    M.membrane.emissiveIntensity = (1 + 0.3 * Math.sin(t * 3.3) + this.flash * 2) * life; WING.emissiveIntensity = (1.6 + sh * 1.5 + this.flash) * life;
    for (const w of this.wings) { w.mat.emissive.copy(WING.emissive); w.mat.emissiveIntensity = WING.emissiveIntensity; }
    BONE.emissiveIntensity = 1.1 * (1 + this.flash + sh) * life; TALON.emissiveIntensity = (1.3 + this.flash * 2) * life;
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
      const amp = (mode === 'dead' ? (this.landed ? 0 : 0.2) : live ? 0.22 : 0.05) * 0.3, ph = t * (mode === 'dead' ? 9 : 4.2) - i * 0.3; // sixteen vertebrae share the whip
      g.rotation.set((te ? -0.07 : 0.02 + Math.sin(ph * 0.7) * amp * 0.6) + (mode === 'dead' && this.landed ? 0.03 : 0), Math.sin(ph) * amp, 0);
    });
    // claws dangle and trail behind
    for (const c of this.claws) {
      const sw = live ? Math.sin(t * 3.4 + c.side) * 0.25 : mode === 'dead' ? 0.6 : 0;
      const hip = c.socket.position.clone(), dir = V(c.side * 0.15, -1, 0.35 + sw + (te ? -0.4 : 0)).normalize();
      orient(c.claw, hip, dir, V(0, 0, -1)); // the talon curls forward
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
