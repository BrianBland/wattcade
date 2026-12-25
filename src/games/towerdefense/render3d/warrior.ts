// The Warrior (red brood brute), built in code as a full insect body plan:
//   head capsule (swept crest, glowing eye pits, horns, two-part bladed mandibles, mouth palps)
//   → neck membrane → pro/meso/metathorax (each carries a leg pair) → six shingled abdominal segments → stinger.
//   Legs: plated coxa, plated femur with a knee spur, and a scythe blade it walks on (no insect tarsi).
//   Alien rather than insect: no antennae or compound eyes, bladed fins instead of spines, seams that glow.
// Every piece is its own mesh in world space, posed each frame, so it can recoil on its own and fly off as a gib.
// Walking is a function of the distance travelled along the road (`s`): an alternating tripod gait with feet
// planted on the ground, two-stage IK per leg, and body segments that follow the road and move independently.
import * as THREE from './three';
import { V, fbm, hex, mix, paint, rng, smooth } from './util';
import { type Alien, bladeGeo, ik, limbGeo, orient, plateLimbGeo, podGeo, scytheLegGeo, spikeGeo, type AlienEnv, Ichor, Walker, rigM, gaitFoot } from './kit';

// ---------- materials ----------
const CHITIN = paint(512, 512, (x, y) => {
  const n = fbm(x / 26, y / 26, 21), m = fbm(x / 7, y / 7, 24), v = fbm(x / 9, y / 55, 22);
  const pit = smooth(0.62, 0.7, fbm(x / 3, y / 3, 25)) * 0.35;
  const c = mix(hex(0x0a0504), hex(0x1e0f08), smooth(0.3, 0.8, n) * 0.75 + (m - 0.5) * 0.25);
  const vein = smooth(0.02, 0, Math.abs(v - 0.5)) * 0.7;
  return mix(c, hex(0x050202), vein * 0.6 + pit);
});
const GLOW = paint(512, 512, (x, y) => {
  const v = fbm(x / 9, y / 55, 22), g = smooth(0.022, 0, Math.abs(v - 0.5)) * 255 * smooth(0.4, 0.7, fbm(x / 40, y / 40, 23));
  // soot-black shell with sparse molten cracks, deep orange: dark value against the dirt road, bright accents
  // that bloom (a wide, flat glow read as neon at full-map zoom)
  const c = smooth(0.022, 0, Math.abs(fbm(x / 22, y / 22, 26) - 0.5)) * smooth(0.38, 0.6, fbm(x / 60, y / 60, 27));
  const k = Math.min(1, g / 255 + c), w = k * k; // a little hotter at the core
  return [k * 255, k * 255 * (0.3 + 0.15 * w), k * 255 * (0.05 + 0.08 * w)];
});
const BUMP = paint(512, 512, (x, y) => { const k = (fbm(x / 7, y / 7, 24) * 0.6 + (1 - smooth(0.62, 0.7, fbm(x / 3, y / 3, 25))) * 0.4) * 255; return [k, k, k]; }, false);
const chitin = (tint: number, glow = 1) => new THREE.MeshPhysicalMaterial({
  map: CHITIN, emissiveMap: GLOW, emissive: new THREE.Color(0xffffff), emissiveIntensity: 1.25 * glow, bumpMap: BUMP, bumpScale: 0.6,
  color: new THREE.Color(tint, tint, tint), roughness: 0.72, metalness: 0.14, clearcoat: 0.18, clearcoatRoughness: 0.65,
  sheen: 0.78, sheenRoughness: 0.44, sheenColor: new THREE.Color(0xff9858), envMapIntensity: 1.35,
});
const M = {
  shell: chitin(1), leg: chitin(0.88, 0.6), plate: chitin(1.15, 1.3),
  membrane: new THREE.MeshStandardMaterial({ color: 0x2c130e, roughness: 0.5, metalness: 0, emissive: 0xa62200, emissiveIntensity: 0.3, emissiveMap: GLOW, bumpMap: BUMP, bumpScale: 0.4 }),
  eyeGlow: new THREE.MeshBasicMaterial({ color: 0xff9b5d }),
  blade: new THREE.MeshPhysicalMaterial({ color: 0x140806, roughness: 0.22, metalness: 0.35, clearcoat: 1, emissive: 0x480700, bumpMap: BUMP, bumpScale: 0.3 }),
  ichor: new THREE.MeshStandardMaterial({ color: 0x831400, roughness: 0.25, emissive: 0x6a1400 }),
};
const SHELL_MATS = [M.shell, M.leg, M.plate];
const HEAT = 2.4;
const BASE_EMISSIVE = new Map<THREE.MeshStandardMaterial, THREE.Color>([...SHELL_MATS, M.membrane].map((m) => [m, m.emissive.clone()]));
const SHOCK = new THREE.Color(0x58b8ff), EYE = new THREE.Color(0xff9b5d), EMBER = new THREE.Color(0xff8a2a);
const BASE_COLOR = new Map(SHELL_MATS.map((m) => [m, m.color.clone()]));

// ---------- anatomy ----------
interface SegDef { name: string; L: number; W: number; Ht: number; Hb: number; lift: number; spines: number; legs?: number; kind: 'head' | 'neck' | 'thorax' | 'abdomen' | 'tail' }
const SEGS: SegDef[] = [
  { name: 'head', kind: 'head', L: 0.17, W: 0.11, Ht: 0.085, Hb: 0.06, lift: 0.215, spines: 0 },
  { name: 'neck', kind: 'neck', L: 0.06, W: 0.06, Ht: 0.05, Hb: 0.045, lift: 0.21, spines: 0 },
  { name: 'prothorax', kind: 'thorax', L: 0.15, W: 0.15, Ht: 0.105, Hb: 0.075, lift: 0.215, spines: 2, legs: 0 },
  { name: 'mesothorax', kind: 'thorax', L: 0.125, W: 0.16, Ht: 0.11, Hb: 0.08, lift: 0.22, spines: 2, legs: 1 },
  { name: 'metathorax', kind: 'thorax', L: 0.12, W: 0.16, Ht: 0.105, Hb: 0.08, lift: 0.215, spines: 2, legs: 2 },
  ...[0, 1, 2, 3, 4, 5].map((i): SegDef => ({ name: `abdomen ${i + 1}`, kind: 'abdomen', L: 0.1 - i * 0.004, W: 0.155 - i * 0.017, Ht: 0.1 - i * 0.01, Hb: 0.075 - i * 0.008, lift: 0.205 - i * 0.006 + Math.max(0, i - 3) * 0.012, spines: i < 5 ? 2 : 0 })),
  { name: 'stinger', kind: 'tail', L: 0.16, W: 0.04, Ht: 0.035, Hb: 0.03, lift: 0.22, spines: 0 },
];
// distance of each segment centre behind the head centre (segments overlap like shingles)
const OFFS: number[] = []; { let acc = 0; SEGS.forEach((d, i) => { if (i) acc += (SEGS[i - 1].L + d.L) * 0.5 * (d.kind === 'neck' || SEGS[i - 1].kind === 'neck' ? 0.75 : 0.82); OFFS.push(acc); }); }

const LEG = { coxa: 0.07, femur: 0.24, scythe: 0.38 };
// rest footholds in the body frame (lateral, forward) per thorax pair, and the hip on each thorax segment
const REST: Array<[number, number]> = [[0.31, -0.2], [0.37, 0.0], [0.33, 0.21]];
const STRIDE = 0.26, GAIT = { stride: STRIDE, duty: 0.56, lift: 0.085 }, SPEED = 0.3;
// alternating tripods: (front L, middle R, rear L) and (front R, middle L, rear R)
const GROUP = (pair: number, side: number) => ((pair % 2 === 0) === (side < 0) ? 0 : 0.5);

interface LegRig { pair: number; side: number; seg: number; coxa: THREE.Mesh; femur: THREE.Mesh; scythe: THREE.Mesh }

export class Warrior extends Walker implements Alien {
  readonly name = 'Warrior'; readonly flying = false;
  private legs: LegRig[] = [];
  private mandibles: Array<{ base: THREE.Mesh; blade: THREE.Mesh; side: number }> = [];
  private palps: Array<{ side: number; segs: THREE.Mesh[] }> = [];
  readonly glow = new THREE.PointLight(0xff6842, 0.5, 1.4, 2);
  /** where along its path it is, set by the game each frame (world units); null: it walks on its own clock */
  drive: number | null = null;
  readonly s0: number;
  constructor(env: AlienEnv, sAt: number) {
    super(env, 0.16, 0, [2, 7]);
    // start mid-stance for both tripods so a standing alien has every foot down
    this.s0 = (Math.floor(sAt / STRIDE) + 0.97) * STRIDE;
    const add = <T extends THREE.Object3D>(o: T, r: number): T => { o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } }); env.scene.add(o); this.parts.push({ obj: o, r, vel: new THREE.Vector3(), ang: new THREE.Vector3(), rest: false }); return o; };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent?: THREE.Object3D) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; parent?.add(o); return o; };
    const R = rng(17);
    SEGS.forEach((d, i) => {
      const g = new THREE.Group(); g.name = d.name;
      if (d.kind === 'neck') {
        mesh(podGeo({ L: d.L * 1.3, W: d.W, Ht: d.Ht, Hb: d.Hb, seed: 90 + i, k: 2 }, 40, 16), M.membrane, g);
        // cervical sclerites: two small plates on the neck
        for (const s of [-1, 1]) { const pl = mesh(podGeo({ L: 0.04, W: 0.025, Ht: 0.012, Hb: 0.006, seed: 70 + s }, 24, 10), M.plate, g); pl.position.set(s * 0.035, 0.02, 0); pl.rotation.z = s * 0.6; }
      } else if (d.kind === 'tail') {
        const st = mesh(spikeGeo(0.035, 0.2, -0.5), M.blade, g); st.rotation.x = Math.PI / 2 - 0.25; st.position.z = -0.05;
        mesh(podGeo({ L: 0.07, W: 0.045, Ht: 0.04, Hb: 0.035, seed: 80, rim: 0.1 }, 36, 14), M.shell, g).position.z = -0.05;
        for (const s of [-1, 1]) { const c = mesh(spikeGeo(0.01, 0.07, 0.6), M.blade, g); c.position.set(s * 0.03, 0, -0.03); c.rotation.set(Math.PI / 2 + 0.3, 0, s * 0.5); } // cerci
      } else {
        const sternite = d.kind !== 'head';
        mesh(podGeo({ L: d.L * (d.kind === 'abdomen' ? 1.35 : 1.25), W: d.W, Ht: d.Ht, Hb: d.Hb, keel: d.kind === 'head' ? 0.01 : 0.016, rim: d.kind === 'head' ? 0 : 0.05, flare: d.kind === 'thorax' ? 0.01 : 0.005, seed: 40 + i * 3, k: d.kind === 'head' ? 2.4 : 2.2, kBack: d.kind === 'head' ? 2.4 : 9, nose: d.kind === 'head' ? 0.75 : 0.62, tail: d.kind === 'head' ? 0.9 : 1 }), d.kind === 'head' ? M.plate : M.shell, g);
        // intersegmental membrane tucked under the front edge
        if (sternite) { const mem = mesh(podGeo({ L: d.L * 0.45, W: d.W * 0.8, Ht: d.Ht * 0.76, Hb: d.Hb * 0.76, seed: 60 + i, k: 2 }, 40, 12), M.membrane, g); mem.position.z = -d.L * 0.45; }
        // dorsal and lateral spines curving back
        for (let k = 0; k < d.spines; k++) { const s = k ? 1 : -1, sp = mesh(spikeGeo(0.016, 0.05 + R() * 0.015, 0.9, 0.3), M.blade, g); sp.position.set(s * d.W * 0.72, d.Ht * 0.45, d.L * 0.15); sp.rotation.set(-0.5, 0, -s * 1.1); }
        if (d.kind !== 'head') { const dsp = mesh(spikeGeo(0.024, 0.06, 1.3, 0.25), M.blade, g); dsp.position.set(0, d.Ht * 1.05, d.L * 0.2); dsp.rotation.x = -0.4; }
        // spiracles along the abdomen's sides
        if (d.kind === 'abdomen') for (const s of [-1, 1]) { const sp = mesh(new THREE.SphereGeometry(0.011, 10, 6), M.membrane, g); sp.scale.set(0.5, 1, 1.4); sp.position.set(s * d.W * 0.95, -d.Hb * 0.1, 0); }
        // ventral plates (sternites) under the thorax, where the legs attach
        if (d.kind === 'thorax') { const st = mesh(podGeo({ L: d.L * 0.8, W: d.W * 0.55, Ht: 0.01, Hb: 0.02, seed: 95 + i }, 32, 12), M.plate, g); st.position.y = -d.Hb * 0.8; }
      }
      if (d.kind === 'head') this.buildHead(g, mesh);
      this.segs.push(add(g, Math.max(d.W, d.L) * 0.6));
      this.springs.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), yaw: 0, yv: 0, pitch: 0, pv: 0 });
    });
    // legs: one rig per (pair, side), each piece a separate part
    const femurG = plateLimbGeo(LEG.femur, 0.03, 0.022, 0.024, 4, 0.06, 5);
    const coxaG = plateLimbGeo(LEG.coxa, 0.038, 0.03, 0.034, 2, 0, 7);
    const scytheG = scytheLegGeo(LEG.scythe, 0.034, 0.16, 6);
    for (let pair = 0; pair < 3; pair++) for (const side of [-1, 1]) {
      const rig: LegRig = { pair, side, seg: 2 + pair, coxa: mesh(coxaG, M.plate), femur: mesh(femurG, M.leg), scythe: mesh(scytheG, M.blade) };
      add(rig.coxa, 0.04); add(rig.femur, 0.1); add(rig.scythe, 0.12);
      this.legs.push(rig);
    }
    this.ichor = new Ichor(env, M.ichor, 0x470a00, 90);
    env.scene.add(this.glow);
    this.registerSmallParts();
    this.s = this.s0;
  }

  private buildHead(g: THREE.Group, mesh: (g: THREE.BufferGeometry, m: THREE.Material, p?: THREE.Object3D) => THREE.Mesh) {
    // swept crest: a long dome running back over the neck
    const crest = mesh(podGeo({ L: 0.2, W: 0.04, Ht: 0.045, Hb: 0.012, keel: 0.03, seed: 31, k: 2.2, kBack: 2.2, nose: 0.85, tail: 0.4, sq: 0.9 }, 60, 30), M.plate, g);
    crest.position.set(0, 0.07, 0.07); crest.rotation.x = -0.42;
    // eye pits: three glowing pairs set into the front of the capsule
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) { const e = mesh(new THREE.SphereGeometry(0.008 - k * 0.0015, 12, 8), M.eyeGlow, g); e.castShadow = false; e.position.set(s * (0.045 + k * 0.018), 0.045 - k * 0.006, -0.07 + k * 0.022); }
      const brow = mesh(spikeGeo(0.016, 0.12, 1.5, 0.35), M.blade, g); brow.position.set(s * 0.06, 0.06, 0.0); brow.rotation.set(-1.85, 0, -s * 0.5); // swept horns
      const cheek = mesh(spikeGeo(0.014, 0.07, 0.8, 0.3), M.blade, g); cheek.position.set(s * 0.09, -0.01, -0.02); cheek.rotation.set(-1.4, 0, -s * 1.2);
    }
    // clypeus / labrum plate over the mouth
    const lab = mesh(podGeo({ L: 0.05, W: 0.05, Ht: 0.02, Hb: 0.012, seed: 33 }, 30, 12), M.plate, g); lab.position.set(0, -0.01, -0.085);
    const baseG = limbGeo(0.05, (t) => 0.02 * (1 - t * 0.3), 11), bladeG = bladeGeo(0.13, 0.026, 0.35, 6);
    for (const s of [-1, 1]) {
      const base = mesh(baseG, M.plate), blade = mesh(bladeG, M.blade);
      this.mandibles.push({ base, blade, side: s });
      const pal = { side: s, segs: [0.035, 0.03, 0.025].map((l) => mesh(limbGeo(l, (t) => 0.007 * (1 - t * 0.3), 12), M.leg)) };
      this.palps.push(pal);
    }
  }
  /** mandibles and palps are posed from the head but are parts of their own */
  private registerSmallParts() {
    for (const m of this.mandibles) for (const o of [m.base, m.blade]) this.reg(o, 0.03);
    for (const p of this.palps) for (const o of p.segs) this.reg(o, 0.015);
  }
  private reg(o: THREE.Object3D, r: number) { this.env.scene.add(o); this.parts.push({ obj: o, r, vel: new THREE.Vector3(), ang: new THREE.Vector3(), rest: false }); }

  /** a foot's planted position: its rest foothold measured from where the body stands mid-stance */
  private foothold(leg: LegRig, sBody: number) {
    const fr = this.frame(sBody - OFFS[leg.seg]), [lat, fwd] = REST[leg.pair];
    const x = fr.x + fr.right.x * lat * leg.side + fr.f.x * -fwd, z = fr.z + fr.right.z * lat * leg.side + fr.f.z * -fwd;
    return V(x, this.env.ground(x, z), z);
  }
  private foot(leg: LegRig, s: number, out: THREE.Vector3) { return gaitFoot(this.env, GAIT, GROUP(leg.pair, leg.side), s, (q) => this.foothold(leg, q), out); }

  protected chains(big: boolean) {
    const segN = this.segs.length, chains: Array<[THREE.Object3D[], number]> = [
      ...this.legs.map((L): [THREE.Object3D[], number] => [[L.scythe], big ? 1 : 3]),
      ...this.mandibles.map((m): [THREE.Object3D[], number] => [[m.blade], big ? 0.5 : 3]),
      ...this.palps.map((p): [THREE.Object3D[], number] => [p.segs, big ? 0.5 : 2]),
      ...this.legs.map((L): [THREE.Object3D[], number] => [[L.femur, L.scythe], big ? 3 : 1]),
      [[this.segs[segN - 1]], 1],
    ];
    if (big) {
      chains.push([[this.segs[0], ...this.mandibles.flatMap((m) => [m.base, m.blade]), ...this.palps.flatMap((p) => p.segs)], 2.5]);
      for (let j = 6; j <= 9; j++) chains.push([this.segs.slice(j), 1]);
    }
    return chains;
  }

  /** pose everything for time t; mode: still | idle | walk */
  update(t: number, mode: string) {
    const dead = this.gibbed, te = Math.min(1, this.tense), det = this.detached;
    // collapse progress, a little overshoot as the body drops onto its belly
    const kc = dead ? smooth(this.deathDelay, this.deathDelay + 0.5, this.gibT) : 0, k = Math.min(1.04, kc * (1 + 0.06 * Math.sin(kc * Math.PI)));
    const life = dead ? 1 - 0.8 * smooth(this.deathDelay, this.deathDelay + 2.5, this.gibT) : 1;
    // lightning turns the seams blue-white while it's locked
    const bu = Math.min(1, this.burn) * (0.6 + 0.4 * Math.sin(t * 31) * Math.sin(t * 13));
    for (const [m, c] of BASE_EMISSIVE) m.emissive.copy(c).lerp(EMBER, bu * 0.8).lerp(SHOCK, te * 0.85);
    for (const m of SHELL_MATS) m.color.copy(BASE_COLOR.get(m)!).multiplyScalar(1 - this.char * 0.8);
    M.eyeGlow.color.copy(EYE).lerp(SHOCK, te * 0.7).multiplyScalar(life);
    const shock = te * (0.6 + 0.4 * Math.sin(t * 61) * Math.sin(t * 23));
    M.membrane.emissiveIntensity = (0.9 + 0.4 * Math.sin(t * 3.1) + this.flash * 2 + shock * 1.1) * life;
    const heat = HEAT * (0.85 + 0.15 * Math.sin(t * 1.7)); // the volatile brood smoulders: hot seams in a soot-black shell
    for (const m of SHELL_MATS) m.emissiveIntensity = ((m === M.plate ? 0.8 : m === M.leg ? 0.4 : 0.7) * heat * (1 + this.flash * 3 + shock * 0.9) + (mode !== 'still' ? 0.1 * Math.sin(t * 4.3) : 0)) * life;
    this.ichor.draw();
    const walk = mode === 'walk', idle = mode !== 'still';
    // living motion fades as it locks up or dies
    const dz = Math.min(1, this.daze), act = (1 - Math.min(1, kc * 1.5)) * (1 - te) * (1 - dz * 0.7);
    const curl = dead && this.deathKind === 'fire' ? k : 0;
    const lo = OFFS[OFFS.length - 1] + 0.8, span = this.env.length - 0.8 - lo;
    this.s = dead ? this.deathS : this.drive !== null ? this.drive : walk ? lo + ((((this.s0 + (t - this.stall) * SPEED - lo) % span) + span) % span) : this.s0;
    const s = this.s, gaitPh = (s / STRIDE) * Math.PI * 2;
    const jit = (i: number, f: number) => Math.sin(t * f + i * 1.7) * Math.sin(t * f * 0.37 + i);
    // ---- body segments: each follows the road at its own offset and moves on its own
    const segPose: Array<{ p: THREE.Vector3; yaw: number; pitch: number; roll: number }> = [];
    SEGS.forEach((d, i) => {
      const fr = this.frame(s - OFFS[i]);
      let yaw = Math.atan2(-fr.f.x, -fr.f.z), pitch = 0, roll = 0;
      const gy = this.env.ground(fr.x, fr.z);
      let y = gy + d.lift;
      const j = i - 5;
      if (d.kind === 'thorax') { // the thorax rocks with the alternating tripods
        yaw += walk ? Math.sin(gaitPh) * 0.05 * (d.legs === 1 ? -1 : 1) * act : 0; roll = walk ? Math.sin(gaitPh) * 0.04 * act : 0;
        y += walk ? -Math.abs(Math.sin(gaitPh)) * 0.008 * act : 0;
      }
      if (d.kind === 'abdomen' || d.kind === 'tail') { // abdomen: lagging lateral wave, breathing pump, raised tip
        const amp = (0.04 + j * 0.012) * (walk ? 1 : 0.5) * act;
        yaw += idle ? Math.sin((walk ? gaitPh : t * 1.7) - j * 0.75) * amp : 0;
        pitch = -0.05 - Math.max(0, j - 3) * 0.12 + (idle ? Math.sin(t * 2.4 - j * 0.4) * 0.025 * act : 0);
        pitch -= te * 0.07 * (j + 1); // tetany curls the abdomen up hard
        pitch += k * (0.05 + Math.max(0, j - 3) * 0.1); // death: the raised tip slumps
        yaw += this.deathSide * k * 0.07 * (j + 1); // and the abdomen curls to one side
      }
      if (d.kind === 'head') {
        yaw += idle ? (Math.sin(t * 0.7) * 0.18 + Math.sin(t * 2.3) * 0.04) * act : 0; pitch = idle ? (Math.sin(t * 1.1) * 0.06 + (walk ? Math.sin(gaitPh * 2) * 0.03 : 0)) * act : 0;
        pitch -= te * 0.22; pitch += k * 0.3; yaw -= this.deathSide * k * 0.25;
      }
      if (d.kind === 'neck') yaw += idle ? Math.sin(t * 0.7) * 0.09 * act : 0;
      // tetany: legs lock straight so the body rides up, and everything trembles
      y += -dz * 0.035 + te * 0.03 + jit(i, 83) * 0.004 * te; yaw += jit(i, 71) * 0.035 * te; roll += jit(i, 97) * 0.03 * te;
      // death: belly to the ground, rolled onto one side
      y += (gy + d.Hb * 0.9 + (d.kind === 'thorax' ? 0.012 : 0) - y) * k;
      if (d.kind !== 'head') roll += this.deathSide * 0.28 * k;
      const sp = this.springs[i];
      segPose.push({ p: V(fr.x + sp.p.x, y + sp.p.y, fr.z + sp.p.z), yaw: yaw + sp.yaw, pitch: pitch + sp.pitch, roll });
    });
    SEGS.forEach((d, i) => {
      const g = this.segs[i], q = segPose[i];
      if (det.has(g)) return;
      g.position.copy(q.p); g.rotation.set(q.pitch, q.yaw, q.roll, 'YXZ');
      if (d.kind === 'abdomen' && idle) { const j = i - 5, b = act; g.scale.set(1 + Math.sin(t * 2.4 - j * 0.4) * 0.02 * b, 1 + Math.sin(t * 2.4 - j * 0.4) * 0.03 * b, 1); }
      g.updateMatrixWorld();
    });
    this.centre.copy(this.segs[3].position);
    this.glow.position.set(this.centre.x, this.env.ground(this.centre.x, this.centre.z) + 0.05, this.centre.z);
    this.glow.color.setHex(0xff6842).lerp(SHOCK, te);
    this.glow.intensity = (0.35 + (idle ? 0.1 * Math.sin(t * 4.3) * act : 0) + this.flash + shock * 0.8) * life;
    // ---- legs: coxa swings toward the foot, then two-bone IK: femur to the knee, scythe from the knee to its point
    const F = new THREE.Vector3(), knee = new THREE.Vector3();
    for (const L of this.legs) {
      const seg = this.segs[L.seg], d = SEGS[L.seg];
      const hip = V(L.side * d.W * 0.8, -d.Hb * 0.45, 0).applyMatrix4(rigM(this.env, seg.matrixWorld));
      this.foot(L, s, F);
      const up = V(0, 1, 0), body = this.centre, out = F.clone().sub(body).setY(0).normalize();
      // tetany splays the points outward; death lets the feet skate out flat, then the odd twitch
      const li = L.pair * 2 + (L.side > 0 ? 1 : 0);
      F.addScaledVector(out, te * 0.035 + dz * 0.06 + k * (1 - curl) * (0.12 + 0.05 * Math.sin(li * 2.3 + this.kills)));
      if (curl) F.lerp(hip.clone().addScaledVector(out, 0.1).setY(this.env.ground(hip.x, hip.z) + 0.12), curl * 0.85); // burnt: legs curl in
      if (dead && !curl) { F.y = this.env.ground(F.x, F.z); F.y += Math.max(0, Math.sin(this.gibT * (5 + li) + li)) ** 12 * 0.05 * Math.exp(-this.gibT * 0.7) * smooth(0, 1, kc) + this.jolt * (0.03 + 0.03 * Math.sin(li * 3.1 + this.kills)); }
      F.y += jit(li + 20, 89) * 0.004 * te;
      const toFoot = F.clone().sub(hip).setY(0).normalize();
      const C = hip.clone().addScaledVector(toFoot, LEG.coxa * 0.85).addScaledVector(up, -LEG.coxa * 0.45);
      orient(L.coxa, hip, C.clone().sub(hip), up);
      if (det.has(L.femur)) continue;
      // femur up and out to a high knee; the scythe comes down from the knee and walks on its point
      const fwd = this.frame(s - OFFS[L.seg]).f, back = fwd.clone().negate();
      ik(C, F, LEG.femur, LEG.scythe, up.clone().addScaledVector(out, 0.55), knee);
      orient(L.femur, C, knee.clone().sub(C), back);
      if (!det.has(L.scythe)) orient(L.scythe, knee, F.clone().sub(knee), out.clone().multiplyScalar(0.8).addScaledVector(back, 0.6));
    }
    // ---- head appendages: mandibles open and snap, palps tap; locked wide open under lightning, slack in death
    const head = this.segs[0], hm = rigM(this.env, head.matrixWorld).clone(), toW = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(hm);
    const hq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(hm));
    const H = (x: number, y: number, z: number) => V(x, y, z).applyQuaternion(hq);
    const snap = idle ? Math.max(0, Math.sin(t * 2.6)) ** 8 * act : 0;
    let open = 0.35 + (idle ? 0.25 * Math.sin(t * 1.3) * act : 0.1) - snap * 0.55;
    open += (0.95 + jit(3, 79) * 0.05 - open) * te; open += (0.22 - open) * k;
    if (!det.has(head)) for (const m of this.mandibles) {
      const a = toW(m.side * 0.04, -0.025, -0.08), dirB = H(m.side * Math.sin(open), -0.15, -Math.cos(open));
      orient(m.base, a, dirB, H(m.side, 0, 0)); const b = a.clone().addScaledVector(dirB.normalize(), 0.05);
      const dirBl = H(m.side * Math.sin(open - 0.7), -0.1, -Math.cos(open - 0.7));
      if (!det.has(m.blade)) orient(m.blade, b, dirBl, H(-m.side, 0, 0));
    }
    if (!det.has(head)) for (const p of this.palps) {
      if (det.has(p.segs[0])) continue;
      let a = toW(p.side * 0.055, -0.04, -0.06); const tap = idle ? Math.max(0, Math.sin(t * 3.7 + p.side)) ** 4 * 0.5 * act : 0;
      const stiff = te * 0.5, droop = k * 0.5;
      const dirs = [H(p.side * (0.6 + stiff), -0.2 - droop, -0.8), H(p.side * (0.3 + stiff), -0.6 - tap - droop, -0.6 + stiff), H(0, -0.9, -0.4 + tap + stiff)];
      p.segs.forEach((o, i) => { orient(o, a, dirs[i], H(p.side, 0, 0)); a = a.clone().addScaledVector(dirs[i].normalize(), [0.035, 0.03, 0.025][i]); });
    }
  }
  setVisible(v: boolean) { for (const p of this.parts) p.obj.visible = v; this.ichor.visible = v; this.glow.visible = v; }
}
