// The Glider (blue brood flyer) for the 3D test page, built in code after the original roster concept art
// (td-alien-roster.png on the concept-art branches; anatomy notes in dynamo/art-direction/glider-anatomy.md).
//   Head: a big ridged pyramid of overlapping bronze plates, one pair of large rimmed blue eyes with clusters of small
//   glowing eye-dots around them and dot rows running back, and a jointed hooked mandible on each side.
//   Thorax: stacked chevron shield plates with a bright blue spine line and two rows of glowing dots each side.
//   Wings: bat-like on curved bones: a short humerus to a glowing ball elbow, a long bowed forearm to the wrist (three
//   hooked wrist claws and a huge scythe talon), three bowed jointed fingers fanning back with long bronze-to-blue
//   talons, and a strut from the elbow across to the outer finger. The bronze webbing (fibrous, translucent, blue
//   veins) is rebuilt every frame between the curved bones with deep scallops between the talons. It starts whole:
//   hits tear holes (ragged for rounds, burning for the laser, railgun and fire), and a torn wing can come off.
//   Two pairs of hanging legs (bronze sheaths over segmented blue cores) end in long inward-curving talons.
//   Tail: about 22 vertebrae on a glowing purple-blue core, each with a pair of swept-back ribs like a fish skeleton,
//   three pairs of glowing barbs, and a broad barbed arrowhead.
// Flight: flap bursts and glides, banking into turns, bobbing against each beat. Kinetic hits knock it off line;
// lightning locks the wings rigid so it drops until it can beat again. Death: it falls out of the sky, bounces, and
// lies broken with its wings draped on the ground.
import * as THREE from 'three';
import { V, fbm, hex, mix, paint, rng, smooth, worley } from './td-3d-util';
import { type Alien, type AlienEnv, Ichor, type Weapon, Spasms, broodMaterials, gibStyle, orient, surface, triCount } from './td-3d-kit';

const M = broodMaterials({ dark: 0x120c0a, light: 0x8a6448, vein: 0x050304, glow: [70, 150, 255], membrane: 0x1a1430, memGlow: 0x2a50d0, blade: 0x1a1210, bladeGlow: 0x101a48, eye: 0x8fe8ff, ichor: 0x143c9a, ichorGlow: 0x0a2c88 }, 61);

// ---------- materials
// wing webbing, after the concept: translucent bronze-grey skin with fibres running out from the wrist, a fine web of
// darker bronze cords, blue veins beside the bones, and a dark cord along the scalloped trailing edge. u runs across
// the three panels (bone lines at u = 0, 0.3, 0.6), v from the wrist/arm (0) to the trailing edge (1)
const BONE_U = [0, 0.3, 0.6, 1];
const nearBone = (u: number) => Math.min(...BONE_U.map((b) => Math.abs(u - b)));
const veinAt = (x: number, y: number) => {
  const u = x / 256, v = y / 256, w = (fbm(y / 70, x / 90, 72) - 0.5) * 0.04;
  // a vein running beside each bone, and one down the middle of each panel that forks toward the trailing edge
  const side = Math.abs(nearBone(u + w) - 0.03), panel = BONE_U.findIndex((b, i) => u >= b && u < BONE_U[i + 1]), lo = BONE_U[Math.max(0, panel)], hi = BONE_U[Math.max(0, panel) + 1];
  const midU = (lo + hi) / 2 + w, spread = smooth(0.45, 1, v) * (hi - lo) * 0.18;
  const mid = Math.min(Math.abs(u - midU - spread), Math.abs(u - midU + spread)) + smooth(0.3, 0, v) * 0.03;
  return Math.min(side, mid);
};
const WEB_MAP = paint(256, 256, (x, y) => {
  const u = x / 256, v = y / 256, n = fbm(x / 18, y / 18, 71);
  const fibre = fbm(x / 1.6, y / 30, 74), cell = worley(x / 20, y / 26, 77), web = smooth(0.06, 0.0, cell.f2 - cell.f1);
  let c = mix(hex(0x75706c), hex(0xd6d0c8), smooth(0.25, 0.8, n) * 0.7 + (fibre - 0.5) * 0.35);
  c = mix(c, hex(0x24160e), web * 0.55);
  c = mix(c, hex(0xb07c52), smooth(0.66, 0.8, fibre) * 0.35); // shiny bronze fibres
  c = mix(c, hex(0x1c120c), smooth(0.04, 0, nearBone(u)) * 0.6 + smooth(0.9, 0.99, v) * 0.75); // darker along bones and the trailing cord
  return mix(c, hex(0x2c6cf0), smooth(0.008, 0, veinAt(x, y)) * 0.75);
});
const WEB_GLOW = paint(256, 256, (x, y) => {
  const g = smooth(0.008, 0, veinAt(x, y)) * (0.45 + 0.55 * smooth(0.25, 0.65, fbm(x / 60, y / 60, 73))) * 255;
  return [g * 0.12, g * 0.5, g];
});
const WING = new THREE.MeshStandardMaterial({ map: WEB_MAP, emissiveMap: WEB_GLOW, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
const MAX_TEARS = 10;
// bones: bronze with a bright blue line along the top (tube u = 0 faces up)
const BONE_GLOW = paint(64, 8, (x) => { const u = x / 64, g = smooth(0.07, 0.0, Math.min(u, 1 - u)) * 255; return [g * 0.05, g * 0.35, g]; });
const BONE = M.leg.clone(); BONE.emissiveMap = BONE_GLOW; BONE.emissive = new THREE.Color(0xffffff); BONE.emissiveIntensity = 1.1; BONE.metalness = 0.15;
// talons: polished bronze running into glowing electric blue toward the point (v along the talon)
const TALON_MAP = paint(8, 128, (_x, y) => mix(hex(0x4a2c1c), hex(0x1048e0), smooth(0.35, 0.85, 1 - y / 128)));
const TALON_GLOW = paint(8, 128, (_x, y) => { const g = smooth(0.35, 1, 1 - y / 128) * 255; return [g * 0.05, g * 0.35, g]; });
const TALON = new THREE.MeshPhysicalMaterial({ map: TALON_MAP, emissiveMap: TALON_GLOW, emissive: 0xffffff, emissiveIntensity: 1.3, roughness: 0.3, metalness: 0.3, clearcoat: 0.8 });
// mandibles and leg talons stay mostly bronze, blue only at the very tip
const HOOK_MAP = paint(8, 128, (_x, y) => mix(hex(0x5a3626), hex(0x2050d0), smooth(0.8, 0.98, 1 - y / 128)));
const HOOK_GLOW = paint(8, 128, (_x, y) => { const g = smooth(0.8, 1, 1 - y / 128) * 255; return [g * 0.05, g * 0.35, g]; });
const HOOK = new THREE.MeshPhysicalMaterial({ map: HOOK_MAP, emissiveMap: HOOK_GLOW, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.3, metalness: 0.3, clearcoat: 0.8 });
// hanging legs: bronze sheath bands with blue light between them (v along the limb)
const SEG_MAP = paint(8, 128, (_x, y) => { const f = (y / 128 * 4) % 1; return mix(hex(0x6a4630), hex(0x1a50e0), smooth(0.78, 0.9, f)); });
const SEG_GLOW = paint(8, 128, (_x, y) => { const f = (y / 128 * 4) % 1, g = (0.25 + 0.75 * smooth(0.6, 0.85, f)) * 255; return [g * 0.1, g * 0.45, g]; });
const SEGLEG = new THREE.MeshPhysicalMaterial({ map: SEG_MAP, emissiveMap: SEG_GLOW, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.35, metalness: 0.2, clearcoat: 0.6 });
// tail vertebrae: bronze-rose bone with a purple-blue glow along the top
const TAILV_GLOW = paint(32, 8, (x) => { const g = smooth(0.2, 0, Math.abs(x / 32 - 0.75)) * 255; return [g * 0.3, g * 0.3, g]; });
const TAILV = M.leg.clone(); TAILV.emissiveMap = TAILV_GLOW; TAILV.emissive = new THREE.Color(0xffffff); TAILV.emissiveIntensity = 1.2; TAILV.color.setRGB(1.0, 0.7, 0.55);
const RIB_MAP = paint(8, 64, (_x, y) => mix(hex(0x4a2c20), hex(0x9a6a58), smooth(0, 1, 1 - y / 64)));
const RIB = new THREE.MeshPhysicalMaterial({ map: RIB_MAP, emissive: new THREE.Color(0.04, 0.03, 0.14), roughness: 0.35, metalness: 0.25, clearcoat: 0.7 });
const ARROW = new THREE.MeshPhysicalMaterial({ color: 0x0a2470, emissive: new THREE.Color(0.02, 0.18, 0.85), emissiveIntensity: 1, roughness: 0.25, metalness: 0.2, clearcoat: 1 });
// light: spine and seam lines, eye dots, the elbow balls, the tail core
const GLOWLINE = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.32, 1.25) });
const DOT = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.03, 0.24, 1.0) });
const CORE = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.22, 0.2, 1.1) });
const SHELL_MATS = [M.shell, M.leg, M.plate, BONE, TAILV];
for (const m of SHELL_MATS as THREE.MeshPhysicalMaterial[]) { m.roughness = 0.4; m.clearcoat = 0.55; m.clearcoatRoughness = 0.3; m.envMapIntensity = 0.35; }
for (const m of [M.shell, M.leg, M.plate, BONE] as THREE.MeshPhysicalMaterial[]) m.color.multiply(new THREE.Color(1.3, 0.85, 0.6)); // warm bronze
const BASE_EMISSIVE = new Map<THREE.MeshStandardMaterial, THREE.Color>([...SHELL_MATS, M.membrane, WING, TALON, HOOK, SEGLEG].map((m) => [m, m.emissive.clone()]));
const SHOCK = new THREE.Color(0xbfe8ff);

// ---------- geometry
/** a long curved talon along +Y curling toward +X by `curl` radians, tapering to a point (outward winding) */
function talonGeo(len: number, r0: number, curl: number, flat = 0.75): THREE.BufferGeometry {
  const g = surface(10, 36, (u, v, out) => {
    const a = curl * v, k = Math.abs(curl) < 1e-3 ? 1e-3 : curl, cx = (len * (1 - Math.cos(a))) / k, cy = (len * Math.sin(a)) / k;
    const th = -u * Math.PI * 2, r = r0 * Math.pow(1 - v, 0.75) * (v < 0.06 ? 0.6 + 0.4 * Math.sqrt(v / 0.06) : 1) + 0.0004, c = Math.cos(th) * r;
    out.set(cx + Math.cos(a) * c, cy - Math.sin(a) * c, Math.sin(th) * r * flat);
  });
  g.computeVertexNormals(); return g;
}
interface ShellOpts { L: number; W: number; Ht: number; Hb: number; front: number; back: number; chev?: number; ridge?: number; nose?: number }
/** a ridged shell plate centred on the origin along Z (front at −Z): flat-faced top rising to a central ridge, rounded
 *  belly; `front`/`back` are the taper lengths (fractions), `nose` sharpens the front to a point, `chev` sweeps the
 *  sides back so the plate is a forward-pointing chevron */
function shellGeo(o: ShellOpts, nu = 40, nv = 28): THREE.BufferGeometry {
  const g = surface(nu, nv, (u, t, out) => {
    const th = -u * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
    const env = Math.min(1, Math.pow(t / o.front, o.nose ?? 0.55)) * Math.min(1, Math.pow((1 - t) / o.back, 0.5));
    const w = o.W * env, y = s > 0 ? o.Ht * Math.pow(env, 0.6) * Math.pow(1 - Math.abs(c), o.ridge ?? 0.8) : -o.Hb * Math.pow(env, 0.6) * Math.sqrt(Math.max(0, 1 - c * c));
    out.set(w * c, y, -o.L / 2 + t * o.L + (o.chev ?? 0) * o.L * Math.abs(c) * (s > 0 ? 1 : 0.6));
  });
  g.computeVertexNormals(); return g;
}
/** the ridge height of a shellGeo at fraction x of its half-width, mid-plate */
const ridgeY = (o: ShellOpts, x: number) => o.Ht * Math.pow(1 - Math.abs(x), o.ridge ?? 0.8);
/** a vertebra: a spool with flared ends and a pinched waist (along +Z from 0 to L) */
function spoolGeo(L: number, r: number): THREE.BufferGeometry {
  const g = surface(16, 10, (u, t, out) => {
    const th = -u * Math.PI * 2, rr = r * (0.42 + 0.58 * Math.pow(Math.abs(2 * t - 1), 1.6)) * (t < 0.05 || t > 0.95 ? 0.8 : 1);
    out.set(Math.cos(th) * rr, Math.sin(th) * rr * 0.85, t * L);
  });
  g.computeVertexNormals(); return g;
}
/** the tail's broad barbed arrowhead, flat in XZ, pointing +Z (back) with its barbs hooking forward */
function arrowGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape(), P: Array<[number, number]> = [[0.006, -0.004], [0.014, 0.012], [0.034, -0.014], [0.038, 0.006], [0.0, 0.08]];
  s.moveTo(0, -0.004); for (const [x, y] of P) s.lineTo(x, y); for (const [x, y] of [...P].reverse().slice(1)) s.lineTo(-x, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.002, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.0025, bevelSegments: 2, curveSegments: 1 });
  g.translate(0, 0, -0.001); g.rotateX(Math.PI / 2); g.computeVertexNormals(); return g;
}
/** a tube rebuilt every frame along a sampled curve (bones that bow and bend with the membrane) */
class Tube {
  readonly mesh: THREE.Mesh; private pos: THREE.BufferAttribute;
  constructor(private n: number, private m: number, mat: THREE.Material) {
    const g = new THREE.BufferGeometry(), uv: number[] = [], idx: number[] = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= m; i++) uv.push(i / m, j / n);
    for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) { const a = j * (m + 1) + i, b = a + 1, c = a + m + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    this.pos = new THREE.BufferAttribute(new Float32Array((n + 1) * (m + 1) * 3), 3);
    g.setAttribute('position', this.pos); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true;
  }
  private T = V(0, 0, 0); private N = V(0, 0, 0); private B = V(0, 0, 0);
  set(pts: THREE.Vector3[], r: (t: number) => number, up: THREE.Vector3) {
    const a = this.pos.array as Float32Array, { n, m, T, N, B } = this; let k = 0;
    for (let j = 0; j <= n; j++) {
      T.copy(pts[Math.min(n, j + 1)]).sub(pts[Math.max(0, j - 1)]).normalize();
      N.copy(up).addScaledVector(T, -up.dot(T)).normalize(); B.crossVectors(T, N);
      const t = j / n, rr = r(t) * (j === 0 || j === n ? 0.3 : 1), p = pts[j];
      for (let i = 0; i <= m; i++) {
        const th = (i / m) * Math.PI * 2, c = Math.cos(th) * rr, s = Math.sin(th) * rr * 0.85;
        a[k++] = p.x + N.x * c + B.x * s; a[k++] = p.y + N.y * c + B.y * s; a[k++] = p.z + N.z * c + B.z * s;
      }
    }
    this.pos.needsUpdate = true; this.mesh.geometry.computeVertexNormals(); this.mesh.geometry.computeBoundingSphere();
  }
}

// ---------- the wing in its own plane (x outward from the shoulder, z toward the tail), read off the concept at rest
type P2 = [number, number];
const rot = (d: P2, a: number): P2 => [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a)];
const ang = (d: P2) => Math.atan2(d[1], d[0]);
/** a bowed bone from A to B: a quadratic curve pushed sideways by bow·length (positive bows to the left of travel's
 *  mirror, i.e. forward for the arm bones and outward for the fingers) */
function bow(A: P2, B: P2, k: number, t: number): P2 {
  const dx = B[0] - A[0], dz = B[1] - A[1], cx = (A[0] + B[0]) / 2 + dz * k, cz = (A[1] + B[1]) / 2 - dx * k, s = 1 - t;
  return [s * s * A[0] + 2 * s * t * cx + t * t * B[0], s * s * A[1] + 2 * s * t * cz + t * t * B[1]];
}
const REST = { E: [0.09, 0.019] as P2, W: [0.2835, -0.113] as P2, F: [[0.3525, 0.17], [0.2385, 0.349], [0.096, 0.187]] as P2[], B: [-0.0075, 0.176] as P2 };
const LH = Math.hypot(...REST.E), LF = Math.hypot(REST.W[0] - REST.E[0], REST.W[1] - REST.E[1]);
const AH0 = ang(REST.E), AF0 = ang([REST.W[0] - REST.E[0], REST.W[1] - REST.E[1]]);
const FING = REST.F.map((f) => { const d: P2 = [f[0] - REST.W[0], f[1] - REST.W[1]]; return { len: Math.hypot(...d), off: ang(d) - AF0 }; });
const BOWS = { hum: 0.12, fore: 0.16, fing: [0.11, 0.09, 0.12], strut: -0.08 };
// talons at the fingertips: (length, base radius, curl inward, angle off the finger's end tangent)
const TIPS = [{ len: 0.2, r: 0.009, curl: 0.55, off: -0.05 }, { len: 0.17, r: 0.0085, curl: 0.7, off: 0.12 }, { len: 0.085, r: 0.006, curl: 0.9, off: 0.1 }];
const SCYTHE = { len: 0.3, r: 0.012, curl: 1.55 };
const TAIL_N = 21, TAIL_Z = 0.165;
const SHOULDER = V(0.0585, 0.012, 0.004), HOVER_Y = 0.85;
const NU = 10, NV = 9, NU3 = 16, SAMPLES = 14;

interface Seg { g: THREE.Group; z: number }
interface WingRig {
  side: number; root: THREE.Group; tubes: { hum: Tube; fore: Tube; fing: Tube[]; strut: Tube };
  knobs: { sh: THREE.Mesh; el: THREE.Mesh; elRing: THREE.Mesh; wr: THREE.Mesh; kn: THREE.Mesh[]; ends: THREE.Mesh[] };
  tips: THREE.Mesh[]; scythe: THREE.Mesh; claws: THREE.Mesh[];
  mem: THREE.Mesh; mat: THREE.MeshStandardMaterial; tears: THREE.Vector4[]; tearN: { value: number };
  torn: boolean; pos: THREE.Vector3; vel: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; rest: boolean;
}
interface WingPose { elev: number; fold: number; spread: number; lag: number; billow: number }
interface Leg { side: number; hip: THREE.Vector3; a: THREE.Mesh; b: THREE.Mesh; knee: THREE.Mesh; talon: THREE.Mesh; front: boolean }

export class Glider implements Alien {
  readonly name = 'Glider'; readonly flying = true;
  readonly centre = new THREE.Vector3(); readonly gibCentre = new THREE.Vector3();
  readonly glow = new THREE.PointLight(0x4aa0ff, 0.4, 1.4, 2);
  private body = new THREE.Group(); private segs: Seg[] = []; private tail: THREE.Group[] = []; private legs: Leg[] = [];
  private mandibles: THREE.Group[] = [];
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
  /** test page: hold this heading (radians, 0 = head toward −Z) instead of following the road */
  faceYaw: number | null = null;

  constructor(private env: AlienEnv, private sAt: number) {
    const add = <T extends THREE.Object3D>(o: T, parent: THREE.Object3D): T => { o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } }); parent.add(o); return o; };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => add(new THREE.Mesh(g, m), p);
    const light = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => { const o = mesh(g, m, p); o.castShadow = false; return o; };
    const dotG = new THREE.SphereGeometry(1, 10, 8);
    const dot = (p: THREE.Object3D, x: number, y: number, z: number, r: number) => { const d = light(dotG, DOT, p); d.position.set(x, y, z); d.scale.set(r, r * 0.6, r * 1.15); return d; };
    env.scene.add(this.body); this.all.push(this.body);

    // ---- head (segment 0): pivots at the neck, reaches forward to a sharp point
    const head = new THREE.Group(); head.position.z = -0.045; head.scale.set(1.3, 1.15, 1.15); this.body.add(head); this.segs.push({ g: head, z: -0.045 });
    const HO: ShellOpts = { L: 0.2, W: 0.068, Ht: 0.046, Hb: 0.026, front: 0.72, back: 0.12, nose: 0.85, ridge: 0.85 };
    mesh(shellGeo(HO, 48, 32), M.plate, head).position.z = -0.1;
    // overlapping plates across the back of the head, each lapping over the next
    for (const [z, s] of [[-0.058, 0.96], [-0.03, 0.84], [-0.004, 0.74]] as Array<[number, number]>) {
      const o: ShellOpts = { L: 0.04, W: HO.W * s, Ht: HO.Ht * s * 1.02, Hb: HO.Hb * s, front: 0.45, back: 0.4, chev: 0.5, ridge: 0.8 };
      mesh(shellGeo(o, 40, 10), M.shell, head).position.set(0, 0.002, z);
      light(new THREE.CylinderGeometry(0.0022, 0.0022, 0.03, 6).rotateX(Math.PI / 2), GLOWLINE, head).position.set(0, o.Ht * 1.0 + 0.002, z + 0.004);
    }
    // the big eyes: raised bronze rims around glowing ovals, set into the sloping faces
    for (const s of [-1, 1]) {
      const slope = Math.atan2(HO.Ht, HO.W) * 0.9, ex = s * 0.032, ey = ridgeY(HO, 0.032 / HO.W) + 0.004, ez = -0.105;
      const pod = new THREE.Group(); pod.position.set(ex, ey, ez); pod.rotation.set(0, 0, -s * slope); head.add(pod);
      const eye = light(new THREE.SphereGeometry(1, 20, 14), M.eyeGlow, pod); eye.scale.set(0.017, 0.009, 0.022);
      const pupil = light(new THREE.SphereGeometry(1, 14, 10), DOT, pod); pupil.scale.set(0.008, 0.008, 0.011); pupil.position.y = 0.004;
      const rim = mesh(new THREE.TorusGeometry(1, 0.17, 8, 28).rotateX(Math.PI / 2), M.plate, pod); rim.scale.set(0.021, 0.022, 0.027);
      // a cluster of small eye-dots around the outer side of each big eye, and a row toward the point
      for (let k = 0; k < 6; k++) { const a = -1.4 + k * 0.62; dot(pod, Math.cos(a) * 0.028 * s + s * 0.004, 0.001, Math.sin(a) * 0.032, 0.0045 - Math.abs(k - 2.5) * 0.0004); }
      for (let k = 0; k < 4; k++) { const z = -0.135 - k * 0.018, x = 0.013 + k * -0.002; dot(head, s * x, ridgeY({ ...HO, Ht: HO.Ht * (1 - k * 0.17) }, x / (HO.W * (1 - k * 0.2))) + 0.002, z, 0.0034 - k * 0.0004); }
      // dot rows running back over the head plates
      for (let k = 0; k < 4; k++) for (const x of [0.022, 0.045]) dot(head, s * x, ridgeY(HO, x / (HO.W * 1.06)) + 0.006, -0.07 + k * 0.022, 0.0038);
      // jointed mandible: a short bronze arm out from under the head to a glowing knuckle, then a long hook curving
      // back and in
      const md = new THREE.Group(); md.position.set(s * 0.058, -0.004, -0.075); head.add(md); this.mandibles.push(md);
      const arm = mesh(new THREE.CylinderGeometry(0.0075, 0.0095, 0.03, 10).translate(0, 0.015, 0), M.leg, md); orient(arm, V(0, 0, 0), V(s, -0.15, 0.35), V(0, 1, 0));
      const kn = light(new THREE.SphereGeometry(0.0085, 12, 10), DOT, md); kn.position.set(s * 0.027, -0.0045, 0.01);
      const kc = mesh(new THREE.TorusGeometry(0.0085, 0.0028, 6, 16), M.plate, md); kc.position.copy(kn.position); kc.rotation.y = Math.PI / 2;
      const hook = mesh(talonGeo(0.085, 0.0085, 1.25), HOOK, md); orient(hook, V(s * 0.029, -0.005, 0.012), V(s * 0.6, -0.3, 1), V(-s, 0, 0));
    }

    // ---- thorax and abdomen: chevron shield plates, a blue spine line and dot rows (segments 1..)
    const core = mesh(new THREE.SphereGeometry(1, 24, 16), M.leg, this.body); core.scale.set(0.07, 0.032, 0.13); core.position.set(0, -0.004, 0.06);
    const plates = 6;
    for (let i = 0; i < plates; i++) {
      const f = i / (plates - 1), z = -0.032 + i * 0.04, g = new THREE.Group(); g.position.z = z; this.body.add(g);
      const o: ShellOpts = { L: 0.062, W: 0.125 - f * 0.08 - (i === 0 ? 0.015 : 0), Ht: 0.044 - f * 0.018, Hb: 0.032 - f * 0.014, front: 0.45, back: 0.45, chev: 0.7, ridge: 0.7 };
      mesh(shellGeo(o, 40, 16), i < 3 ? M.plate : M.shell, g);
      light(new THREE.CylinderGeometry(0.0028, 0.0028, o.L * 0.9, 6).rotateX(Math.PI / 2), GLOWLINE, g).position.y = o.Ht + 0.0015;
      for (const s of [-1, 1]) dot(g, s * 0.34 * o.W, ridgeY(o, 0.34) + 0.002, 0.34 * o.L * 0.7 - 0.004, 0.0048 - f * 0.0012);
      this.segs.push({ g, z });
    }

    // ---- hanging legs: two pairs under the thorax, trailing back; segmented blue cores in bronze sheaths
    const segG = (len: number, r: number) => { const g = surface(12, 24, (u, t, out) => { const th = -u * Math.PI * 2, band = (t * 4) % 1, rr = r * (1 - t * 0.35) * (0.82 + 0.18 * smooth(0.0, 0.25, band) * smooth(0.95, 0.75, band)); out.set(Math.cos(th) * rr, t * len, Math.sin(th) * rr); }); g.computeVertexNormals(); return g; };
    for (const [z, front] of [[0.03, true], [0.09, false]] as Array<[number, boolean]>) for (const s of [-1, 1]) {
      const hip = V(s * 0.042, -0.014, z);
      mesh(new THREE.SphereGeometry(0.011, 12, 10), M.plate, this.body).position.copy(hip);
      const a = mesh(segG(0.085, 0.0135), SEGLEG, this.body), b = mesh(segG(0.08, 0.011), SEGLEG, this.body);
      const knee = mesh(new THREE.SphereGeometry(0.0075, 10, 8), M.plate, this.body);
      const talon = mesh(talonGeo(front ? 0.11 : 0.1, 0.0095, 1.0), HOOK, this.body);
      this.legs.push({ side: s, hip, a, b, knee, talon, front });
    }

    // ---- tail: vertebrae on a glowing core with swept-back ribs, barbs, and the arrowhead; each its own group so the
    // chain can whip
    let parent: THREE.Object3D = this.body, prevL = 0;
    const N = TAIL_N + 3;
    for (let i = 0; i <= N; i++) {
      const f = i / TAIL_N, L = 0.0145 - Math.min(f, 1) * 0.0035, g = new THREE.Group(); g.position.z = i ? prevL : TAIL_Z; parent.add(g); prevL = L;
      if (i < TAIL_N) {
        const r = 0.0095 * (1 - f * 0.55);
        mesh(spoolGeo(L, r), TAILV, g);
        light(new THREE.CylinderGeometry(r * 0.5, r * 0.5, L, 8).rotateX(Math.PI / 2).translate(0, 0, L / 2), CORE, g);
        const rl = 0.046 * (1 - f * 0.55);
        for (const s of [-1, 1]) { const rib = mesh(talonGeo(rl, 0.0055, 0.55), RIB, g); orient(rib, V(s * r * 0.8, r * 0.1, L * 0.45), V(s * 0.9, -0.1, 0.42), V(0, 0, 1)); }
      } else if (i < N) {
        // barbed section: glowing blue hooks in pairs
        mesh(spoolGeo(L, 0.0048), TAILV, g); light(new THREE.CylinderGeometry(0.0026, 0.0026, L, 8).rotateX(Math.PI / 2).translate(0, 0, L / 2), CORE, g);
        for (const s of [-1, 1]) { const b = mesh(talonGeo(0.02 + (i - TAIL_N) * 0.002, 0.0028, 0.6), TALON, g); orient(b, V(s * 0.004, 0, L * 0.4), V(s * 0.7, 0, 0.7), V(0, 0, 1)); }
      } else {
        mesh(arrowGeo(), ARROW, g);
        light(new THREE.CylinderGeometry(0.0016, 0.0016, 0.07, 6).rotateX(Math.PI / 2).translate(0, 0.0045, 0.035), GLOWLINE, g);
      }
      this.tail.push(g); parent = g;
    }

    // ---- wings
    const knobG = new THREE.SphereGeometry(1, 14, 10);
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
      panel(0, NU, BONE_U[0], BONE_U[1]); panel((NU + 1) * (NV + 1), NU, BONE_U[1], BONE_U[2]); panel(2 * (NU + 1) * (NV + 1), NU3, BONE_U[2], BONE_U[3]);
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
  vec3 tearHot = (tearHeat > 0.0 ? mix(vec3(0.5, 0.1, 1.1), vec3(2.2, 1.1, 4.2), smoothstep(0.55, 1.0, tearH)) : mix(vec3(1.1, 0.25, 0.04), vec3(3.2, 1.3, 0.3), smoothstep(0.55, 1.0, tearH))) * smoothstep(0.02, 0.45, tearH);
  totalEmissiveRadiance = mix(totalEmissiveRadiance * (1.0 - 0.6 * tearRim), tearHot * 1.4, smoothstep(0.5, 1.0, tearRim) * step(0.01, tearH));`);
      };
      mat.customProgramCacheKey = () => 'gliderwing2';
      const mem = new THREE.Mesh(memGeo, mat); mem.castShadow = true; mem.receiveShadow = true; mem.frustumCulled = false; mem.renderOrder = 1; root.add(mem);
      const tube = (mat: THREE.Material) => { const t = new Tube(SAMPLES, 10, mat); root.add(t.mesh); return t; };
      const knob = (m: THREE.Material, r: number) => { const k = mesh(knobG, m, root); k.scale.setScalar(r); return k; };
      const elRing = mesh(new THREE.TorusGeometry(1, 0.28, 8, 20), M.plate, root); elRing.scale.setScalar(0.0115);
      this.wings.push({
        side: s, root,
        tubes: { hum: tube(BONE), fore: tube(BONE), fing: [tube(BONE), tube(BONE), tube(BONE)], strut: tube(BONE) },
        knobs: { sh: knob(M.plate, 0.016), el: knob(DOT, 0.0105), elRing, wr: knob(M.plate, 0.0135), kn: [0, 1, 2].map(() => knob(M.plate, 0.0085)), ends: [0, 1, 2].map(() => knob(M.plate, 0.0078)) },
        tips: TIPS.map((t) => mesh(talonGeo(t.len, t.r, t.curl), TALON, root)),
        scythe: mesh(talonGeo(SCYTHE.len, SCYTHE.r, SCYTHE.curl), TALON, root),
        claws: [0.055, 0.07, 0.05].map((l) => mesh(talonGeo(l, 0.0062, 1.9), HOOK, root)),
        mem, mat, tears, tearN, torn: false, pos: V(0, 0, 0), vel: V(0, 0, 0), q: new THREE.Quaternion(), spin: V(0, 0, 0), rest: false,
      });
          }
    this.ichor = new Ichor(env, M.ichor, 0x0a1c5a);
    env.scene.add(this.glow);
  }
  get isGibbed() { return this.dead; }
  get partCount() { let n = 0; for (const o of this.all) o.traverse((c) => { if ((c as THREE.Mesh).isMesh) n++; }); return n; }

  /** rip a hole in a wing's membrane: rounds leave ragged dark holes; the laser and the railgun burn violet holes and
   *  fire orange ones (heat 0-1 fades to a cauterized edge). Holes live in membrane uv space, so they move with the wing */
  tear(R: () => number, kind: Weapon, n: number) {
    const heat = kind === 'rail' ? 1 : kind === 'laser' ? 0.85 : kind === 'fire' || kind === 'fireball' ? -0.6 : 0;
    for (let i = 0; i < n; i++) {
      const w = this.wings[R() < 0.5 ? 0 : 1], r = kind === 'kinetic' ? 0.035 + R() * 0.03 : 0.06 + R() * 0.04;
      if (w.tearN.value >= MAX_TEARS) w.tears.copyWithin(0, 1), w.tearN.value--;
      w.tears[w.tearN.value++].set(0.04 + R() * 0.92, 0.2 + R() * 0.7, r, heat);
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
    for (const w of this.wings) for (let i = 0; i < w.tearN.value; i++) { const h = w.tears[i].w; w.tears[i].w = Math.sign(h) * Math.max(0, Math.abs(h) - dt * 0.17); }
    this.tense = Math.max(0, this.tense - dt * (this.dead ? 0.9 : 2.2)); this.jolt = Math.max(0, this.jolt - dt * 5);
    if (this.dead) {
      this.deadT += dt; if (!this.landed) this.gibCentre.copy(this.pos);
      this.fall(dt, this.pos, this.vel, this.q, this.spin, 0.045, 1.2, (hard) => {
        if (!this.landed) { this.landed = true; this.gibCentre.copy(this.pos); this.ichor.spray(this.pos, V(0, 0, 0), hard ? 16 : 8, 0.7, 13); this.ichor.pool(this.pos, 0.3); }
      }, this.onBack);
      if (this.tailOff) this.fall(dt, this.tailP, this.tailV, this.tailQ, this.tailW, 0.012, 1.5, () => undefined, false);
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
    if (mode === 'still') return { elev: 0.1, fold: 0, spread: 1, lag: 0, billow: 0.012 };
    // flap bursts and glides: 1.7 s of beating, then 1.3 s gliding on spread wings
    const cyc = (t % 3) / 3, beating = smooth(0.62, 0.55, cyc) + smooth(0.95, 1, cyc), climb = Math.min(1, Math.max(0, -this.sink * 2.5));
    const b = Math.min(1, beating + climb), freq = 3.0 + climb * 2.2, ph = t * freq * Math.PI * 2;
    const flap = Math.sin(ph), up = Math.max(0, Math.cos(ph)); // cos > 0 on the upstroke
    return {
      elev: b * (0.7 * flap + 0.05) + (1 - b) * (0.12 + 0.03 * Math.sin(t * 6)),
      fold: b * (0.1 + 0.5 * up * up) + (1 - b) * 0.02,
      spread: b * (1 - 0.45 * up) + (1 - b),
      lag: b * Math.cos(ph) * 0.1, billow: b * -0.03 * Math.cos(ph) + (1 - b) * 0.014,
    };
  }
  /** the wing's skeleton in its plane for a pose, plus the map into body-local 3D for one side */
  private wingPoints(side: number, P: WingPose) {
    const a1 = AH0 + P.fold * 0.6, E: P2 = [Math.cos(a1) * LH, Math.sin(a1) * LH];
    const a2 = AF0 + P.fold * 1.25, W: P2 = [E[0] + Math.cos(a2) * LF, E[1] + Math.sin(a2) * LF];
    const sp = 0.35 + 0.65 * P.spread, mid = FING[1].off;
    const F: P2[] = FING.map((f) => { const a = a2 + mid + (f.off - mid) * sp - P.fold * 0.85; return [W[0] + Math.cos(a) * f.len, W[1] + Math.sin(a) * f.len]; });
    const B: P2 = [REST.B[0], REST.B[1] - P.fold * 0.03];
    const span = 0.36;
    const to3 = (x: number, z: number, extra = 0) => {
      const ce = Math.cos(P.elev), se = Math.sin(P.elev), lag = -P.lag * (Math.max(0, x) / span) ** 2;
      // a little static camber: the wing arches up between the arm and the trailing edge
      return V(side * (SHOULDER.x + x * ce), SHOULDER.y + x * se + lag + extra, SHOULDER.z + z);
    };
    return { E, W, F, B, to3 };
  }
  private poseWing(w: WingRig, P: WingPose) {
    const { E, W, F, B, to3 } = this.wingPoints(w.side, P), S: P2 = [0, 0];
    const hum = (t: number) => bow(S, E, BOWS.hum, t), fore = (t: number) => bow(E, W, BOWS.fore, t);
    const fing = F.map((f, i) => (t: number) => bow(W, f, BOWS.fing[i], t));
    const strutEnd = fing[0](0.55), strut = (t: number) => bow(E, strutEnd, BOWS.strut, t);
    const up = V(0, Math.cos(P.elev), -0).add(V(-w.side * Math.sin(P.elev), 0, 0));
    const pts = (c: (t: number) => P2, lift = 0.003) => Array.from({ length: SAMPLES + 1 }, (_, j) => { const p = c(j / SAMPLES); return to3(p[0], p[1], lift); });
    const p3 = (p: P2, lift = 0.003) => to3(p[0], p[1], lift);
    const knuckle = (t: number, at: number, k: number) => k * Math.exp(-(((t - at) / 0.035) ** 2));
    w.tubes.hum.set(pts(hum), (t) => 0.0145 - t * 0.004 + knuckle(t, 0.12, 0.004), up);
    w.tubes.fore.set(pts(fore), (t) => 0.012 - t * 0.0035 + knuckle(t, 0.1, 0.003), up);
    fing.forEach((c, i) => w.tubes.fing[i].set(pts(c), (t) => (0.0085 - i * 0.0006) * (1 - t * 0.45) + knuckle(t, 0.5, 0.003), up));
    w.tubes.strut.set(pts(strut, 0.001), (t) => 0.0034 - t * 0.001, up);
    // joints
    w.knobs.sh.position.copy(p3(S, 0)); w.knobs.wr.position.copy(p3(W));
    w.knobs.el.position.copy(p3(E, 0.004)); w.knobs.elRing.position.copy(w.knobs.el.position); w.knobs.elRing.quaternion.setFromUnitVectors(V(0, 0, 1), up);
    fing.forEach((c, i) => { w.knobs.kn[i].position.copy(p3(c(0.5))); w.knobs.ends[i].position.copy(p3(c(1))); });
    // a direction in the wing plane, mapped into 3D
    const d3 = (p: P2, d: P2) => { const e = 0.01, a = to3(p[0], p[1]), b = to3(p[0] + d[0] * e, p[1] + d[1] * e); return b.sub(a).normalize(); };
    const tangent = (c: (t: number) => P2, t: number): P2 => { const a = c(t - 0.02), b = c(t); const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    // fingertip talons, curling in toward the body
    fing.forEach((c, i) => {
      const d = rot(tangent(c, 1), TIPS[i].off), inward = rot(d, Math.PI / 2), at = c(1);
      orient(w.tips[i], p3(at), d3(at, d), d3(at, inward));
    });
    // the scythe sweeps out from the wrist then hooks back; the three small claws hook forward over it
    const ft = tangent(fore, 1), sd = rot(ft, 0.25), back = rot(sd, Math.PI / 2);
    orient(w.scythe, p3(W), d3(W, sd).add(V(0, 0.15, 0)).normalize(), d3(W, back));
    w.claws.forEach((cl, k) => { const d = rot(ft, -0.55 + k * 0.32), side = rot(d, -Math.PI / 2); orient(cl, p3(W, 0.008), d3(W, d).add(V(0, 0.35, 0)).normalize(), d3(W, side)); });
    // membrane: Coons patches between the curved bones. Panels 1 and 2 fan from the wrist between the fingers; panel 3
    // runs from the arm (wrist, elbow, shoulder) back to the body, between the inner finger and the flank
    const pos = (w.mem.geometry.attributes.position as THREE.BufferAttribute), arr = pos.array as Float32Array;
    let k = 0;
    const put = (p: THREE.Vector3) => { arr[k++] = p.x; arr[k++] = p.y; arr[k++] = p.z; };
    const scallop = (A: P2, Bp: P2, toward: P2, depth: number, u: number): P2 => {
      const sc = Math.sin(Math.PI * u) ** 0.8 * depth, ex = A[0] + (Bp[0] - A[0]) * u, ez = A[1] + (Bp[1] - A[1]) * u;
      return [ex + (toward[0] - ex) * sc, ez + (toward[1] - ez) * sc];
    };
    const coons = (c0: (u: number) => P2, c1: (u: number) => P2, d0: (v: number) => P2, d1: (v: number) => P2, nu: number, lift: number) => {
      const p00 = c0(0), p10 = c0(1), p01 = c1(0), p11 = c1(1);
      for (let j = 0; j <= NV; j++) for (let i = 0; i <= nu; i++) {
        const u = i / nu, v = j / NV, a = c0(u), b = c1(u), l = d0(v), r = d1(v);
        const x = (1 - v) * a[0] + v * b[0] + (1 - u) * l[0] + u * r[0] - ((1 - u) * (1 - v) * p00[0] + u * (1 - v) * p10[0] + (1 - u) * v * p01[0] + u * v * p11[0]);
        const z = (1 - v) * a[1] + v * b[1] + (1 - u) * l[1] + u * r[1] - ((1 - u) * (1 - v) * p00[1] + u * (1 - v) * p10[1] + (1 - u) * v * p01[1] + u * v * p11[1]);
        put(to3(x, z, P.billow * lift * Math.sin(Math.PI * u) * Math.sin(Math.PI * v)));
      }
    };
    const wr = () => W;
    for (let f = 0; f < 2; f++) coons(wr, (u) => scallop(F[f], F[f + 1], W, f ? 0.3 : 0.36, u), fing[f], fing[f + 1], NU, 1);
    const arm = (u: number): P2 => (u < 0.5 ? fore(1 - u * 2) : hum(1 - (u - 0.5) * 2));
    const flank = (v: number): P2 => [S[0] + (B[0] - S[0]) * v - 0.006 * Math.sin(Math.PI * v), S[1] + (B[1] - S[1]) * v];
    coons(arm, (u) => scallop(F[2], B, E, 0.32, u), fing[2], flank, NU3, 1.5);
    pos.needsUpdate = true; w.mem.geometry.computeVertexNormals(); w.mem.geometry.computeBoundingSphere();
  }

  update(t: number, mode: string) {
    const te = Math.min(1, this.tense);
    for (const [m, c] of BASE_EMISSIVE) m.emissive.copy(c).lerp(SHOCK, te * 0.7);
    const sh = te * (0.6 + 0.4 * Math.sin(t * 59) * Math.sin(t * 21)), life = this.dead ? 1 - 0.85 * smooth(0, 2.5, this.deadT) : 1;
    for (const m of SHELL_MATS) m.emissiveIntensity = 1.2 * (1 + this.flash * 2 + sh * 1.2) * life;
    M.membrane.emissiveIntensity = (1 + 0.3 * Math.sin(t * 3.3) + this.flash * 2) * life; WING.emissiveIntensity = (0.9 + sh * 1.5 + this.flash) * life;
    for (const w of this.wings) { w.mat.emissive.copy(WING.emissive); w.mat.emissiveIntensity = WING.emissiveIntensity; }
    BONE.emissiveIntensity = 1.2 * (1 + this.flash + sh) * life; TALON.emissiveIntensity = (1.3 + this.flash * 2) * life; HOOK.emissiveIntensity = (1.2 + this.flash * 2) * life;
    SEGLEG.emissiveIntensity = (1.6 + this.flash * 2 + sh) * life; ARROW.emissiveIntensity = (1 + this.flash + sh) * life;
    M.eyeGlow.color.setRGB(0.01, 0.09, 0.45).multiplyScalar(life);
    DOT.color.setRGB(0.03, 0.24, 1.0).multiplyScalar((1 + this.flash * 0.6 + sh * 0.5) * life);
    GLOWLINE.color.setRGB(0.05, 0.32, 1.25).multiplyScalar((1 + this.flash * 0.6 + sh * 0.5) * life); CORE.color.setRGB(0.22, 0.2, 1.1).multiplyScalar(life);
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
      if (this.faceYaw !== null) yawT = this.faceYaw;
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
      const L: WingPose = te > 0.05 ? { elev: 0.05 + Math.sin(t * 83) * 0.03 * te, fold: 0, spread: 1, lag: 0, billow: 0 } : this.flinch > 0 ? { ...W, fold: Math.max(W.fold, this.flinch * 0.7), elev: W.elev + this.flinch * 0.6 } : W;
      this.pose(t, L, mode, te);
    } else {
      // limp in the air (a dead flutter), splayed flat once down
      const flap = this.landed ? 0 : Math.sin(this.deadT * 13) * 0.25;
      const upY = V(0, 1, 0).applyQuaternion(this.q).y;
      const L: WingPose = te > 0.05 ? { elev: 0.05 + this.jolt * 0.5 * Math.sin(t * 47), fold: 0, spread: 1, lag: 0, billow: 0 } : this.landed ? { elev: -0.22 * Math.sign(upY || 1), fold: 0.12, spread: 0.85, lag: 0, billow: -0.01 } : { elev: 0.3 + flap, fold: 0.35 + flap * 0.4, spread: 0.6, lag: 0.05, billow: 0.03 };
      this.pose(t, L, 'dead', te);
    }
    this.ichor.draw();
  }
  private pose(t: number, W: WingPose, mode: string, te: number) {
    this.body.position.copy(this.pos); this.body.quaternion.copy(this.q); this.body.updateMatrixWorld();
    this.centre.copy(this.pos);
    const live = mode !== 'still' && mode !== 'dead';
    // the head looks about; the abdomen flexes with the beat; the tail whips in a lagging wave
    this.segs[0].g.rotation.set(live ? Math.sin(t * 2.1) * 0.06 : 0, live ? Math.sin(t * 0.9) * 0.12 : 0, 0);
    this.segs[this.segs.length - 1].g.rotation.x = -W.elev * 0.1;
    this.mandibles.forEach((m, i) => { m.rotation.y = (i ? -1 : 1) * (live ? 0.12 + Math.sin(t * 3.1 + i) * 0.1 : te ? -0.15 : 0.05); });
    this.tail.forEach((g, i) => {
      if (i === 0 && this.tailOff) { g.position.copy(this.tailP); g.quaternion.copy(this.tailQ); return; }
      const amp = (mode === 'dead' ? (this.landed ? 0 : 0.2) : live ? 0.22 : 0.05) * 0.24, ph = t * (mode === 'dead' ? 9 : 4.2) - i * 0.26;
      g.rotation.set((te ? -0.05 : 0.015 + Math.sin(ph * 0.7) * amp * 0.6) + (mode === 'dead' && this.landed ? 0.02 : 0), Math.sin(ph) * amp, 0);
    });
    // hanging legs dangle and trail behind, talons curling in
    for (const L of this.legs) {
      const sw = live ? Math.sin(t * 3.4 + L.side + (L.front ? 0 : 1.3)) * 0.18 : mode === 'dead' ? 0.5 : 0, s = L.side;
      const da = V(s * (L.front ? 0.75 : 0.5), -0.6, 0.5 + sw + (te ? -0.3 : 0)).normalize(), knee = L.hip.clone().addScaledVector(da, 0.085);
      const db = V(s * 0.05, -0.25, 1 + sw * 0.5).normalize(), ankle = knee.clone().addScaledVector(db, 0.08);
      orient(L.a, L.hip, da, V(0, 0, 1)); orient(L.b, knee, db, V(0, 0, 1)); L.knee.position.copy(knee);
      orient(L.talon, ankle, V(s * 0.25, -0.35, 1).normalize(), V(-s, 0, 0));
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
