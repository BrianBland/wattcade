// The Broodmother (purple brood carrier) for the 3D test page, built in code, and the Skitter brood she carries.
//   Broodmother: crowned head with a cluster of glowing eyes and pincer mandibles → heavy pro/mesothorax → a swollen
//   brood chest (a translucent sac full of squirming eggs, caged by armour ribs and six hinged petal plates) → two
//   abdominal plates → a posterior fan of blades. Three leg pairs with hooked claws walk a slow wave gait (five feet
//   always down), so she rolls and the sac sways and jiggles with each step.
//   Death: she buckles and drops; then the chest bursts: the petals swing open (or tear off, under a shell blast),
//   the sac splits, eggs and goo spill, and three Skitters pop out, land, right themselves and run off.
//   Alive she also gives birth (as in the sim): a vent under the abdomen drops a Skitter that runs ahead.
// Skitter: small eight-legged blue brood alien, curled while airborne, unfurling on landing, fast alternating gait.
import * as THREE from './three';
import { V, fbm, paint, rng, smooth } from './util';
import { type Alien, type AlienEnv, Ichor, type Weapon, Spasms, bladeGeo, gibStyle, broodMaterials, ik, orient, plateLimbGeo, podGeo, scytheLegGeo, spikeGeo, surface, triCount, rigM } from './kit';

// Rich royal-violet & luminous amethyst carapace (cohesive across Clutchbearer, Broodmother, and Slagback)
const M = broodMaterials({ dark: 0x240b38, light: 0x983ec2, vein: 0x0c0314, glow: [255, 118, 232], membrane: 0x381048, memGlow: 0xe64cc8, blade: 0x2e0e44, bladeGlow: 0x761e92, eye: 0xffc8f0, ichor: 0x9a1e7a, ichorGlow: 0x700e5c, veinW: 0.028, glowK: 1.3 }, 141);
const P = broodMaterials({ dark: 0x0a1430, light: 0x2a58aa, vein: 0x040714, glow: [70, 170, 255], membrane: 0x0e1c46, memGlow: 0x1c58d0, blade: 0x0c1636, bladeGlow: 0x0a1c48, eye: 0x8fe8ff, ichor: 0x143c9a, ichorGlow: 0x0a2c88 }, 171);
const SAC = new THREE.MeshPhysicalMaterial({ color: 0x621c70, emissive: 0xe24cc4, emissiveMap: M.tex.GL, emissiveIntensity: 1.45, roughness: 0.2, clearcoat: 1, transparent: true, opacity: 0.48, depthWrite: false, side: THREE.DoubleSide });
const EGG = new THREE.MeshPhysicalMaterial({ color: 0x3b1044, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.1, emissive: 0xe444b8, emissiveIntensity: 1.05, sheen: 0.7, sheenColor: new THREE.Color(0xffb8f0) });
// Sculpted 3D egg-sac cluster materials: translucent glossy bio-orbs with bright pearlescent pink cores nestled in a dark veined membrane cradle
const EGG_CORE_GLOW = paint(128, 128, (x, y) => {
  const v = y / 128;
  // smooth vertical embryonic core brightest through the upper-middle pole, cooling to deep violet at the seated base
  const core = smooth(0.05, 0.72, v) * (0.78 + 0.22 * fbm(x / 14, y / 14, 182));
  const vein = smooth(0.035, 0.0, Math.abs(fbm(x / 10, y / 22, 184) - 0.5)) * 0.35;
  const k = Math.min(1, core + vein), hot = k * k;
  return [255 * Math.min(1, k * 1.1), (85 + 145 * hot) * k, (205 + 50 * hot) * k];
});
const CLUTCH = new THREE.MeshPhysicalMaterial({
  color: 0x421252, emissive: new THREE.Color(1.35, 0.55, 1.15), emissiveMap: EGG_CORE_GLOW, emissiveIntensity: 1.35,
  roughness: 0.14, metalness: 0.04, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.8, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xffd0f8),
});
const CLUTCH_CRADLE = new THREE.MeshPhysicalMaterial({
  color: 0x260934, emissive: new THREE.Color(0.55, 0.12, 0.48), emissiveMap: M.tex.GL, emissiveIntensity: 0.9,
  roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.25,
});
const PETAL = M.plate.clone(); PETAL.side = THREE.DoubleSide;
const SHELL_MATS = [M.shell, M.leg, M.plate, PETAL];
const BASE_EMISSIVE = new Map<THREE.MeshStandardMaterial, THREE.Color>([...SHELL_MATS, M.membrane, SAC].map((m) => [m, m.emissive.clone()]));
const BASE_COLOR = new Map(SHELL_MATS.map((m) => [m, m.color.clone()]));
const SHOCK = new THREE.Color(0x9fd0ff), EMBER = new THREE.Color(0xff8a2a);

interface SegDef { name: string; L: number; W: number; Ht: number; Hb: number; lift: number; off: number }
const SEGS: SegDef[] = [
  { name: 'head', L: 0.17, W: 0.14, Ht: 0.1, Hb: 0.07, lift: 0.2, off: 0 },
  { name: 'prothorax', L: 0.18, W: 0.2, Ht: 0.13, Hb: 0.09, lift: 0.235, off: 0.15 },
  { name: 'mesothorax', L: 0.17, W: 0.24, Ht: 0.15, Hb: 0.1, lift: 0.255, off: 0.3 },
  { name: 'chest', L: 0.46, W: 0.3, Ht: 0.22, Hb: 0.21, lift: 0.27, off: 0.6 },
  { name: 'abdomen 1', L: 0.17, W: 0.21, Ht: 0.13, Hb: 0.1, lift: 0.24, off: 0.9 },
  { name: 'abdomen 2', L: 0.15, W: 0.16, Ht: 0.1, Hb: 0.08, lift: 0.23, off: 1.03 },
];
const CHEST = 3;
const LEG = { coxa: 0.09, femur: 0.3, claw: 0.44 };
// (lateral, forward: negative = ahead), and which segment carries each pair
const REST: Array<[number, number, number, number]> = [[0.46, -0.3, 1, -0.02], [0.54, 0.0, 2, 0], [0.5, 0.32, 3, -0.14]];
const STRIDE = 0.3, DUTY = 0.78, LIFT = 0.1, SPEED = 0.16;
/** wave gait: each side ripples rear → front, the sides half a cycle apart */
const PHASE = (pair: number, side: number) => ((2 - pair) / 3 + (side > 0 ? 0.5 : 0)) % 1;

interface LegRig { pair: number; side: number; seg: number; coxa: THREE.Mesh; femur: THREE.Mesh; claw: THREE.Mesh }
interface Spring { p: THREE.Vector3; v: THREE.Vector3 }
interface Flier { obj: THREE.Object3D; vel: THREE.Vector3; ang: THREE.Vector3; r: number }

export class Broodmother implements Alien {
  readonly name = 'Clutchbearer'; readonly flying = false;
  readonly centre = new THREE.Vector3(); readonly gibCentre = new THREE.Vector3();
  readonly glow = new THREE.PointLight(0xff61c8, 0.6, 2, 2);
  private segs: THREE.Group[] = []; private springs: Spring[] = []; private legs: LegRig[] = [];
  private petals: Array<{ g: THREE.Group; side: number; open: number }> = []; private eggs: Array<{ m: THREE.Mesh; base: THREE.Vector3; ph: number }> = [];
  private ribs: Array<{ m: THREE.Mesh; base: THREE.Vector3; scale: THREE.Vector3 }> = []; private sacTorn!: THREE.Mesh;
  private clutch!: THREE.Group;
  private sac: THREE.Mesh; private shreds: THREE.Group; private goo: THREE.Mesh; private fan: THREE.Group[] = [];
  private mandibles: Array<{ side: number; m: THREE.Mesh }> = [];
  private sacJ = { p: 0, v: 0 };
  private ichor: Ichor; private pups: Skitter[] = []; private fliers: Flier[] = [];
  private dead = false; private deadT = 0; private burstAt = 0; private burst = false; private kills = 0; private deathKind: Weapon = 'kinetic'; private deathS = 0; private side = 1;
  private tense = 0; private stall = 0; private daze = 0; private burn = 0; private char = 0; private flash = 0; private birthT = 0; private births = 0;
  private s = 0; private all: THREE.Object3D[] = [];
  /** legs (femur + claw) and fan blades torn off by a heavy hit */
  private legOff = new Set<LegRig>(); private fanOff = new Set<THREE.Group>();
  private spasms = new Spasms(); private spasmR = rng(1); private jolt = 0;

  /** where along its path it is, set by the game each frame (world units); null: it walks on its own clock */
  drive: number | null = null;
  constructor(private env: AlienEnv, private s0: number) {
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    const R = rng(23);
    SEGS.forEach((d, i) => {
      const g = new THREE.Group(); g.name = d.name; env.scene.add(g); this.segs.push(g); this.all.push(g);
      this.springs.push({ p: V(0, 0, 0), v: V(0, 0, 0) });
      if (i === CHEST) return this.buildChest(g, d, mesh);
      mesh(podGeo({ L: d.L * 1.25, W: d.W, Ht: d.Ht, Hb: d.Hb, keel: 0.018, rim: i ? 0.06 : 0, flare: 0.012, seed: 140 + i * 3, k: 2.3, kBack: i ? 8 : 2.4, nose: i ? 0.65 : 0.8, tail: 0.95 }), i ? M.shell : M.plate, g);
      if (i) { const mem = mesh(podGeo({ L: d.L * 0.45, W: d.W * 0.82, Ht: d.Ht * 0.78, Hb: d.Hb * 0.78, seed: 160 + i, k: 2 }, 40, 12), M.membrane, g); mem.position.z = -d.L * 0.45; }
      if (i === 4) {
        // Sculpted 3D egg-sac cluster nestled into a dark veined membrane cradle with curved carapace guard ribs
        const cl = this.clutch = new THREE.Group();
        cl.position.set(0, d.Ht * 0.68, 0.04); g.add(cl);
        mesh(podGeo({ L: 0.28, W: 0.195, Ht: 0.068, Hb: 0.025, seed: 183, k: 2.2, kBack: 2.3, nose: 0.78, tail: 0.78, sq: 0.9 }, 36, 16), CLUTCH_CRADLE, cl);
        const eggGeo = new THREE.SphereGeometry(1, 14, 10);
        const spots: Array<[number, number, number, number]> = [
          [0, 0.072, -0.02, 0.056], [-0.075, 0.055, -0.055, 0.046], [0.075, 0.055, -0.055, 0.046],
          [-0.088, 0.048, 0.028, 0.048], [0.088, 0.048, 0.028, 0.048], [0, 0.064, 0.068, 0.05],
          [-0.045, 0.042, 0.105, 0.038], [0.045, 0.042, 0.105, 0.038], [-0.042, 0.05, -0.098, 0.038], [0.042, 0.05, -0.098, 0.038],
        ];
        for (const [ex, ey, ez, er] of spots) {
          const eg = mesh(eggGeo, CLUTCH, cl);
          eg.position.set(ex, ey, ez); eg.scale.set(er, er * 0.92, er * 1.15); eg.castShadow = false;
        }
        for (const s of [-1, 1]) {
          const clasp = mesh(spikeGeo(0.02, 0.15, 1.3, 0.35), M.plate, cl);
          clasp.position.set(s * 0.18, 0.02, 0.01); clasp.rotation.set(-0.35, 0, s * 0.65);
        }
      }
      // paired dorsal blades along the back (not over the egg sac)
      if (i && i !== 4) for (const s of [-1, 1]) { const b = mesh(spikeGeo(0.02, 0.07 + R() * 0.02, 1.1, 0.3), M.blade, g); b.position.set(s * d.W * 0.45, d.Ht * 0.85, d.L * 0.1); b.rotation.set(-0.6, 0, -s * 0.5); }
    });
    // head: crown of five blades, an eye cluster, pincer mandibles
    const head = this.segs[0];
    for (let k = 0; k < 5; k++) { const a = (k - 2) * 0.32, c = mesh(spikeGeo(0.018, 0.13 - Math.abs(k - 2) * 0.02, 1.4, 0.3), M.blade, head); c.position.set(Math.sin(a) * 0.06, 0.07, 0.02); c.rotation.set(-1.9, a * 0.8, -a * 0.6); }
    for (let k = 0; k < 8; k++) { const s = k % 2 ? 1 : -1, j = k >> 1, e = mesh(new THREE.SphereGeometry(0.011 - j * 0.0015, 12, 8), M.eyeGlow, head); e.castShadow = false; e.position.set(s * (0.03 + j * 0.016), 0.05 - j * 0.008, -0.07 + j * 0.018); }
    for (const s of [-1, 1]) { const m = mesh(bladeGeo(0.12, 0.024, 0.4, 5), M.blade, head); this.mandibles.push({ side: s, m }); }
    // posterior fan: seven plated blades behind the last plate
    const tail = this.segs[5];
    for (let k = 0; k < 7; k++) { const g = new THREE.Group(); g.position.set(0, 0.03, SEGS[5].L * 0.55); tail.add(g); const b = mesh(spikeGeo(0.026, 0.2 - Math.abs(k - 3) * 0.02, 0.6, 0.28), M.blade, g); b.rotation.x = Math.PI / 2 - 0.35; this.fan.push(g); }
    // legs
    const coxaG = plateLimbGeo(LEG.coxa, 0.05, 0.042, 0.046, 2, 0, 151), femurG = plateLimbGeo(LEG.femur, 0.042, 0.03, 0.034, 5, 0.08, 152), clawG = scytheLegGeo(LEG.claw, 0.05, 0.22, 153);
    for (let pair = 0; pair < 3; pair++) for (const side of [-1, 1]) {
      const rig = { pair, side, seg: REST[pair][2], coxa: mesh(coxaG, M.plate, env.scene), femur: mesh(femurG, M.leg, env.scene), claw: mesh(clawG, M.blade, env.scene) };
      this.legs.push(rig); this.all.push(rig.coxa, rig.femur, rig.claw);
    }
    this.ichor = new Ichor(env, M.ichor, 0x430a2d, 160);
    this.sac = this.segs[CHEST].children.find((c) => (c as THREE.Mesh).material === SAC) as THREE.Mesh;
    this.shreds = new THREE.Group(); this.segs[CHEST].add(this.shreds); this.shreds.visible = false;
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2, sh = mesh(spikeGeo(0.03, 0.08 + R() * 0.05, 0.8, 0.2), SAC, this.shreds); sh.position.set(Math.cos(a) * 0.2, 0.02, Math.sin(a) * 0.17); sh.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); }
    this.goo = mesh(new THREE.CircleGeometry(0.2, 32).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x320624, emissive: 0x6b0a4c, emissiveIntensity: 0.5, roughness: 0.08, clearcoat: 1 }), this.segs[CHEST]);
    this.goo.scale.set(1.42, 1, 1.08); this.goo.position.y = 0.012; this.goo.visible = false;
    for (let i = 0; i < 4; i++) { const p = new Skitter(env, 300 + i); p.hide(); this.pups.push(p); }
    env.scene.add(this.glow);
    this.s = s0;
  }
  private buildChest(g: THREE.Group, d: SegDef, mesh: (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => THREE.Mesh) {
    const R = rng(29);
    // eggs first (opaque), so the sac's membrane draws over them
    for (let i = 0; i < 16; i++) {
      const base = V((R() - 0.5) * d.W * 1.1, (R() - 0.35) * d.Ht * 1.1, (R() - 0.5) * d.L * 0.75);
      const e = mesh(new THREE.SphereGeometry(0.045, 16, 12), EGG, g); e.scale.set(1, 0.85, 1.25); e.position.copy(base); this.eggs.push({ m: e, base, ph: R() * 6.3 });
    }
    const sacGeo = podGeo({ L: d.L, W: d.W, Ht: d.Ht, Hb: d.Hb, seed: 177, k: 2.1, sq: 0.85 }, 64, 30);
    const sac = mesh(sacGeo, SAC, g); sac.castShadow = true;
    // the split sac: the lower bowl stays, the top half collapses into a ragged rim
    const torn = sacGeo.clone(), tp = torn.attributes.position as THREE.BufferAttribute, ix = torn.index!.array, keep: number[] = [];
    // drop the upper half, with a ragged torn edge
    const cut = (i: number) => tp.getY(i) > d.Ht * (0.05 + 0.35 * Math.max(0, Math.sin(tp.getX(i) * 40 + tp.getZ(i) * 31)) ** 3);
    for (let i = 0; i < ix.length; i += 3) if (!cut(ix[i]) && !cut(ix[i + 1]) && !cut(ix[i + 2])) keep.push(ix[i], ix[i + 1], ix[i + 2]);
    torn.setIndex(keep); torn.computeVertexNormals(); this.sacTorn = mesh(torn, SAC, g); this.sacTorn.visible = false;
    // armour ribs arcing over the sac, with a spine plate along the top
    for (let k = 0; k < 5; k++) {
      const z = (k / 4 - 0.5) * d.L * 0.82, sc = Math.sqrt(1 - ((k / 4 - 0.5) * 1.6) ** 2) * 0.97 + 0.1;
      const rib = mesh(new THREE.TorusGeometry(1, 0.06, 8, 40, Math.PI), M.leg, g); rib.scale.set(d.W * sc * 1.03, d.Ht * sc * 1.03, 0.25); rib.position.z = z; this.ribs.push({ m: rib, base: rib.position.clone(), scale: rib.scale.clone() });
      const keel = mesh(spikeGeo(0.022, 0.06, 1, 0.3), M.blade, g); keel.position.set(0, d.Ht * sc * 1.05, z); keel.rotation.x = -0.6;
    }
    // six hinged petal plates (three a side) over the upper sac: they swing open when the chest bursts
    for (const side of [-1, 1]) for (let k = 0; k < 3; k++) {
      const zc = (k - 1) * d.L * 0.3, len = d.L * 0.3, hinge = new THREE.Group(); hinge.position.set(side * d.W * 1.04, -0.01, zc); g.add(hinge);
      const geo = surface(14, 10, (u, v, out) => {
        const th = u * Math.PI * 0.47, z = (v - 0.5) * len, taper = 1 - 0.25 * Math.abs(v - 0.5) * 2 * u;
        const bulge = Math.sqrt(1 - Math.min(1, (z / (d.L * 0.55)) ** 2));
        out.set(side * (d.W * 1.06 * Math.cos(th) * bulge * taper - d.W * 1.04), d.Ht * 1.08 * Math.sin(th) * bulge, z * (0.96 - 0.08 * u));
      });
      const plate = mesh(geo, PETAL, hinge); plate.castShadow = true;
      const rim = mesh(spikeGeo(0.014, 0.05, 0.8, 0.3), M.blade, hinge); rim.position.set(side * -d.W * 0.5, d.Ht * 1.0, 0); rim.rotation.set(-0.5, 0, side * 0.4);
      this.petals.push({ g: hinge, side, open: 0 });
    }
  }
  get isGibbed() { return this.dead; }
  get partCount() { let n = 0; for (const o of this.all) o.traverse((c) => { if ((c as THREE.Mesh).isMesh) n++; }); for (const p of this.pups) n += p.parts; return n; }

  hit(from: THREE.Vector3, power = 1, kind: Weapon = 'kinetic') {
    if (this.dead) return;
    const R = rng(Math.floor(this.s * 1000) + this.kills * 17), dir = this.centre.clone().sub(from).setY(0).normalize();
    if (kind === 'lightning') { this.tense = Math.min(1.25, this.tense + power); this.flash = 0.5; this.sacJ.v += 3; return; }
    if (kind === 'fire') { this.burn = Math.max(this.burn, 2.6 * power); this.flash = 0.5; this.sacJ.v += 2; return; }
    const shell = kind === 'blast' || kind === 'fireball', heavy = shell ? 1.4 : kind === 'laser' ? 0.8 : 0.5; // she's heavy: rounds barely shove her, a shell staggers her
    if (kind === 'fireball') this.burn = Math.max(this.burn, 2 * power);
    if (shell) this.daze = Math.min(1, this.daze + power);
    this.springs.forEach((sp, i) => { const w = (shell ? 1 : Math.exp(-(((i - 1 - R() * 4) / 1.5) ** 2))) * power * heavy; sp.v.addScaledVector(dir, 0.8 * w).y += 0.4 * w; });
    this.sacJ.v += 5 * power * heavy; this.flash = 1;
    this.ichor.spray(this.segs[CHEST].position.clone().add(V(0, 0.1, 0)), dir, 10, 1.1, 51);
  }
  gib(from: THREE.Vector3, kind: Weapon = 'kinetic', level = 1) {
    if (this.dead) return;
    const R = rng(613 + 29 * this.kills++);
    this.dead = true; this.deadT = 0; this.deathKind = kind; this.deathS = this.s; this.side = R() < 0.5 ? -1 : 1; this.burst = false;
    this.burstAt = kind === 'blast' || kind === 'fireball' ? 0.08 : kind === 'laser' ? 0.15 : kind === 'lightning' ? 0.75 : 0.5; this.gibCentre.copy(this.centre);
    if (kind === 'lightning') { this.tense = 1 + 0.15 * level; this.spasmR = rng(977 + this.kills * 31); this.spasms.start(level, this.spasmR); }
    if (kind === 'fire' || kind === 'fireball') this.burn = Math.max(this.burn, 4);
    this.flash = 1.2;
    this.fromDir.copy(this.centre).sub(from).setY(0).normalize();
  }
  private fromDir = new THREE.Vector3();
  /** the chest bursts and the brood pops out whatever killed her. Lightning and fire only split the sac and swing
   *  the petals open; rounds crack the ribs out and throw a few eggs; heavy hits tear her apart: petals, ribs, eggs,
   *  two legs and some fan blades fly */
  private doBurst() {
    this.burst = true;
    const R = rng(733 + this.kills * 7), chest = this.segs[CHEST], c = chest.position.clone(), style = gibStyle(this.deathKind);
    const big = style === 'dramatic', laser = this.deathKind === 'laser', fling = big ? (laser ? 1 : 1.8) : 1, dir = this.fromDir;
    const fly = (obj: THREE.Object3D, vel: THREE.Vector3, spin: number, r: number) => { this.env.scene.attach(obj); this.fliers.push({ obj, vel, ang: V((R() - 0.5) * spin, (R() - 0.5) * spin, (R() - 0.5) * spin), r }); };
    this.sac.visible = false; this.sacTorn.visible = true; this.shreds.visible = true; this.goo.visible = true; this.clutch.visible = false;
    // the middle ribs crack and spring away (all of them in a heavy hit)
    if (style !== 'intact') this.ribs.forEach((r, i) => { if (!big && (i === 0 || i === 4)) return; fly(r.m, V((R() - 0.5) * 0.8 * fling, 0.9 + R() * 0.8 * fling, (R() - 0.5) * 0.8 * fling).addScaledVector(dir, 0.4 * fling), 9, 0.06); });
    for (const p of this.petals) {
      if (big && R() < (laser ? 0.6 : 1)) fly(p.g, V(p.side, 0, 0).applyQuaternion(chest.quaternion).multiplyScalar((0.6 + R() * 0.6) * fling).add(V(0, (1.2 + R() * 0.8) * Math.sqrt(fling), 0)), 10, 0.05);
      else p.open = 2.3 + R() * 0.45;
    }
    // eggs thrown out whole
    if (style !== 'intact') for (const e of this.eggs) if (R() < (big ? 0.65 : 0.3)) fly(e.m, V((R() - 0.5) * 1.2 * fling, 0.8 + R() * 1.1 * Math.sqrt(fling), (R() - 0.5) * 1.2 * fling), 8, 0.035);
    if (big) {
      // two legs torn off at the hip (femur and claw together), and a few fan blades
      const legs = [...this.legs].sort(() => R() - 0.5).slice(0, 2);
      for (const L of legs) {
        this.legOff.add(L); L.femur.attach(L.claw);
        const out = L.femur.position.clone().sub(c).setY(0).normalize();
        fly(L.femur, out.multiplyScalar((0.5 + R() * 0.4) * fling).addScaledVector(dir, 0.3 * fling).setY((0.7 + R() * 0.5) * Math.sqrt(fling)), 7, 0.08);
        this.ichor.spray(L.coxa.position, out, 10, 0.9, 71 + L.pair);
      }
      for (const g of this.fan) if (R() < 0.45) { this.fanOff.add(g); const w = new THREE.Vector3(); g.getWorldPosition(w).multiplyScalar(1 / (this.env.unit ?? 1)); fly(g, w.clone().sub(c).setY(0).normalize().multiplyScalar((0.4 + R() * 0.5) * fling).setY((0.8 + R() * 0.6) * Math.sqrt(fling)), 10, 0.05); }
    }
    this.ichor.spray(c.clone().add(V(0, 0.15, 0)), V(0, 1, 0), style === 'intact' ? 30 : big ? 80 : 60, big && !laser ? 1.8 : 1.4, 61); this.ichor.pool(c, big ? 0.95 : 0.75);
    // the brood: three Skitters burst out, staggered, then run for it
    const fwd = this.frameAt(this.deathS - SEGS[CHEST].off).f;
    for (let i = 0; i < 3; i++) {
      const a = (i - 1) * 0.9 + (R() - 0.5) * 0.4, out = V(Math.sin(a), 0, Math.cos(a));
      const dir = fwd.clone().multiplyScalar(-out.z).add(V(-fwd.z, 0, fwd.x).multiplyScalar(out.x)).normalize();
      this.pups[i].pop(c.clone().add(V(0, 0.12, 0)), dir.multiplyScalar(0.7 + R() * 0.5).setY(1.4 + R() * 0.6), i * 0.12, this.deathS + 0.3 + i * 0.25 + R() * 0.2, (i - 1) * 0.3);
    }
    this.flash = 1.5; this.sacJ.v += 8;
  }
  /** a live birth (the sim drops a Skitter every 6 s): a vent under the abdomen drops one that runs ahead */
  birth() {
    if (this.dead) return;
    const pup = this.pups[3]; this.births++;
    const at = this.segs[4].position.clone().add(V(0, -0.08, 0)), f = this.frameAt(this.s - SEGS[4].off).f;
    pup.pop(at, f.clone().multiplyScalar(-0.2).add(V(0, 0.4, 0)), 0, this.s + 0.6, (this.births % 2 ? 1 : -1) * 0.22);
    this.sacJ.v += 4; this.birthT = 0.4;
  }
  rebuild() {
    this.dead = false; this.burst = false; this.tense = this.daze = this.burn = this.char = 0; this.spasms.stop(); this.jolt = 0;
    const loose = new Set<THREE.Object3D>();
    for (const L of this.legOff) { this.env.scene.attach(L.claw); loose.add(L.femur); } this.legOff.clear();
    for (const g of this.fanOff) { this.segs[5].add(g); g.position.set(0, 0.03, SEGS[5].L * 0.55); g.quaternion.identity(); loose.add(g); } this.fanOff.clear();
    this.fliers = this.fliers.filter((f) => !loose.has(f.obj));
    this.sac.visible = true; this.sacTorn.visible = false; this.shreds.visible = false; this.goo.visible = false; this.clutch.visible = true;
    for (const f of this.fliers) { if (f.obj.parent === this.env.scene) { const p = this.petals.find((q) => q.g === f.obj); if (p) this.segs[CHEST].attach(p.g); else this.segs[CHEST].attach(f.obj); } }
    this.fliers.length = 0;
    for (const r of this.ribs) { if (r.m.parent !== this.segs[CHEST]) this.segs[CHEST].attach(r.m); r.m.position.copy(r.base); r.m.quaternion.identity(); r.m.scale.copy(r.scale); }
    // re-seat petals and eggs in the chest's local frame
    const d = SEGS[CHEST];
    this.petals.forEach((p, i) => { p.open = 0; p.g.position.set(p.side * d.W * 1.04, -0.01, ((i % 3) - 1) * d.L * 0.3); p.g.quaternion.identity(); });
    for (const e of this.eggs) { e.m.position.copy(e.base); e.m.quaternion.identity(); }
    for (const p of this.pups) p.hide();
    this.ichor.clear(); for (const sp of this.springs) { sp.p.set(0, 0, 0); sp.v.set(0, 0, 0); }
  }

  step(dt: number) {
    for (const sp of this.springs) { sp.v.addScaledVector(sp.p, -90 * dt).multiplyScalar(Math.exp(-9 * dt)); sp.p.addScaledVector(sp.v, dt); }
    this.sacJ.v += (-120 * this.sacJ.p - 6 * this.sacJ.v) * dt; this.sacJ.p += this.sacJ.v * dt;
    this.flash = Math.max(0, this.flash - dt * 3); this.daze = Math.max(0, this.daze - dt * 1.2); this.burn = Math.max(0, this.burn - dt); this.birthT = Math.max(0, this.birthT - dt);
    if (this.tense > 0) { if (!this.dead) this.stall += dt * Math.min(1, this.tense * 1.6); this.tense = Math.max(0, this.tense - dt * (this.dead ? 1.5 : 2.2)); }
    if (this.dead && (this.deathKind === 'fire' || this.deathKind === 'fireball')) this.char = Math.min(1, this.char + dt * 0.6); else if (this.burn > 0) this.char = Math.min(0.35, this.char + dt * 0.08);
    if (this.dead) { this.deadT += dt; if (!this.burst && this.deadT >= this.burstAt) this.doBurst(); }
    const j = this.dead ? this.spasms.step(dt) : 0, JR = this.spasmR;
    if (j) { // a jolt: she clenches again, the body bucks, the sac quivers and the legs kick out
      this.tense = Math.max(this.tense, 0.35 + j * 0.6); this.flash = Math.max(this.flash, 0.3 * j); this.jolt = j; this.sacJ.v += 4 * j;
      this.springs.forEach((sp) => { sp.v.y += j * (0.35 + JR() * 0.3); sp.v.x += (JR() - 0.5) * j * 0.4; sp.v.z += (JR() - 0.5) * j * 0.4; });
    }
    this.jolt = Math.max(0, this.jolt - dt * 5);
    for (const f of this.fliers) {
      f.vel.y -= 6.5 * dt; f.obj.position.addScaledVector(f.vel, dt);
      f.obj.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(f.ang.x * dt, f.ang.y * dt, f.ang.z * dt)));
      const g = this.env.ground(f.obj.position.x, f.obj.position.z) + f.r * 0.4;
      if (f.obj.position.y < g) { f.obj.position.y = g; f.vel.y = Math.abs(f.vel.y) * 0.25; f.vel.x *= 0.5; f.vel.z *= 0.5; f.ang.multiplyScalar(0.4); }
    }
    for (const p of this.pups) p.step(dt);
    this.ichor.step(dt);
  }
  private frameAt(s: number) { const p = this.env.path(s); return { x: p.x, z: p.z, f: V(p.tx, 0, p.tz), right: V(-p.tz, 0, p.tx) }; }
  private foothold(L: LegRig, sBody: number) {
    const [lat, fwd, seg] = REST[L.pair], fr = this.frameAt(sBody - SEGS[seg].off);
    const x = fr.x + fr.right.x * lat * L.side - fr.f.x * fwd, z = fr.z + fr.right.z * lat * L.side - fr.f.z * fwd;
    return V(x, this.env.ground(x, z), z);
  }
  private foot(L: LegRig, s: number, out: THREE.Vector3) {
    const g = PHASE(L.pair, L.side), ph = s / STRIDE + g, k = Math.floor(ph), f = ph - k;
    const plant = (c: number) => this.foothold(L, (c + (1 - DUTY) + DUTY / 2 - g) * STRIDE);
    if (f >= 1 - DUTY) return out.copy(plant(k));
    const t = f / (1 - DUTY), e = t * t * (3 - 2 * t); out.copy(plant(k - 1)).lerp(plant(k), e);
    out.y = this.env.ground(out.x, out.z) + Math.sin(t * Math.PI) * LIFT; return out;
  }

  update(t: number, mode: string) {
    const dead = this.dead, te = Math.min(1, this.tense), dz = Math.min(1, this.daze);
    const kc = dead ? smooth(this.deathKind === 'lightning' ? 0.35 : 0.05, (this.deathKind === 'lightning' ? 0.35 : 0.05) + 0.6, this.deadT) : 0;
    const life = dead ? 1 - 0.75 * smooth(0.5, 3, this.deadT) : 1;
    const bu = Math.min(1, this.burn) * (0.6 + 0.4 * Math.sin(t * 31) * Math.sin(t * 13));
    for (const [m, c] of BASE_EMISSIVE) m.emissive.copy(c).lerp(EMBER, bu * 0.7).lerp(SHOCK, te * 0.8);
    for (const m of SHELL_MATS) { m.color.copy(BASE_COLOR.get(m)!).multiplyScalar(1 - this.char * 0.8); m.emissiveIntensity = (m === M.leg ? 0.45 : 0.85) * (1 + this.flash * 2.5 + te * 1.2) * life; }
    SAC.emissiveIntensity = (1.3 + 0.35 * Math.sin(t * 2.2) + this.flash * 1.5) * life;
    const beat = Math.max(0, Math.sin(t * 2.6 + this.s0)) ** 3; // the clutch's heartbeat
    CLUTCH.emissiveIntensity = (1.1 + 2.2 * beat + this.flash * 1.5) * life; this.clutch.scale.setScalar(1 + 0.04 * beat); M.membrane.emissiveIntensity = (1 + 0.3 * Math.sin(t * 2.7)) * life;
    M.eyeGlow.color.setHex(0xffb5dc).lerp(SHOCK, te * 0.6).multiplyScalar(life);
    const walk = mode === 'walk', idle = mode !== 'still';
    const act = (1 - Math.min(1, kc * 1.5)) * (1 - te) * (1 - dz * 0.6);
    const lo = SEGS[SEGS.length - 1].off + 0.8, span = this.env.length - 0.8 - lo;
    this.s = dead ? this.deathS : this.drive !== null ? this.drive : walk ? lo + ((((this.s0 + (t - this.stall) * SPEED - lo) % span) + span) % span) : this.s0;
    const s = this.s, gaitPh = (s / STRIDE) * Math.PI * 2;
    const jit = (i: number, f: number) => Math.sin(t * f + i * 1.7) * Math.sin(t * f * 0.37 + i);
    // ---- body: heavy roll with the wave gait, the sac sways and jiggles, sagging on death
    SEGS.forEach((d, i) => {
      const fr = this.frameAt(s - d.off), g = this.segs[i], sp = this.springs[i];
      let y = this.env.ground(fr.x, fr.z) + d.lift, yaw = Math.atan2(-fr.f.x, -fr.f.z), pitch = 0, roll = 0;
      roll += walk ? Math.sin(gaitPh * 0.5 + i * 0.2) * 0.035 * act : 0;
      y += walk ? -Math.abs(Math.sin(gaitPh)) * 0.012 * act : 0;
      if (i === 0) { yaw += idle ? (Math.sin(t * 0.6) * 0.14) * act : 0; pitch = idle ? Math.sin(t * 0.9) * 0.05 * act : 0; }
      if (i >= 4) { yaw += idle ? Math.sin(t * 1.1 - i) * 0.06 * act : 0; pitch = -0.08 * (i - 3); }
      y += te * 0.03 + jit(i, 81) * 0.004 * te - dz * 0.04;
      yaw += jit(i, 67) * 0.03 * te;
      // death: belly down, a slow roll to one side, head and fan slump
      y += (this.env.ground(fr.x, fr.z) + d.Hb * 0.85 - y) * kc;
      roll += this.side * 0.18 * kc; if (i === 0) pitch += 0.35 * kc; if (i >= 4) pitch += 0.12 * kc;
      g.position.set(fr.x + sp.p.x, y + sp.p.y, fr.z + sp.p.z); g.rotation.set(pitch, yaw, roll, 'YXZ');
      if (i === CHEST && !this.burst) { const j = this.sacJ.p * 0.05, br = idle ? Math.sin(t * 2.2) * 0.025 : 0; g.scale.set(1 + br + j, 1 + br * 1.2 - j, 1 + br * 0.5 + j * 0.5); } else g.scale.set(1, 1, 1);
      g.updateMatrixWorld();
    });
    this.centre.copy(this.segs[2].position);
    // eggs squirm inside the sac
    if (!this.burst) for (const e of this.eggs) { e.m.position.copy(e.base).add(V(Math.sin(t * 1.7 + e.ph) * 0.008, Math.sin(t * 2.3 + e.ph * 2) * 0.006, Math.cos(t * 1.3 + e.ph) * 0.01)); e.m.rotation.y = Math.sin(t + e.ph) * 0.4; }
    // petals: closed (a slight breathing lift), swinging open with a little overshoot once burst
    for (const p of this.petals) { if (p.g.parent !== this.segs[CHEST]) continue; const o = this.burst ? p.open * Math.min(1.08, smooth(0, 0.25, this.deadT - this.burstAt) * 1.08) : (idle ? 0.015 + 0.015 * Math.sin(t * 2.2) : 0) + te * 0.05; p.g.rotation.z = -p.side * o; }
    // fan: spreads and folds with her breathing, flares under lightning, droops dead
    this.fan.forEach((g, k) => { if (this.fanOff.has(g)) return; const a = (k - 3) * (0.28 + (idle ? 0.04 * Math.sin(t * 1.6) : 0) + te * 0.1) * (1 - kc * 0.3); g.rotation.set(-0.2 * kc + te * -0.2, a, 0); });
    // mandible pincers
    const hm = this.segs[0].matrixWorld, hq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(hm));
    const open = (idle ? 0.3 + 0.2 * Math.sin(t * 1.4) : 0.3) * act + te * 0.8 + kc * 0.2;
    for (const m of this.mandibles) { m.m.position.set(m.side * 0.05, -0.03, -0.09); m.m.quaternion.setFromUnitVectors(V(0, 1, 0), V(m.side * Math.sin(open), -0.2, -Math.cos(open)).normalize()); m.m.rotateY(m.side > 0 ? Math.PI : 0); }
    void hq;
    // ---- legs: two-bone IK onto feet from the wave gait; buckle outward on death
    const F = new THREE.Vector3(), knee = new THREE.Vector3(), up = V(0, 1, 0);
    for (const L of this.legs) {
      const seg = this.segs[L.seg], d = SEGS[L.seg];
      const hip = V(L.side * d.W * 0.82, -d.Hb * 0.4, REST[L.pair][3]).applyMatrix4(rigM(this.env, seg.matrixWorld));
      this.foot(L, s, F);
      const out = F.clone().sub(this.centre).setY(0).normalize();
      F.addScaledVector(out, te * 0.04 + dz * 0.07 + kc * 0.14);
      if (dead) F.y = this.env.ground(F.x, F.z) + this.jolt * (0.03 + 0.03 * Math.sin(L.pair * 2.1 + L.side + this.kills));
      const toFoot = F.clone().sub(hip).setY(0).normalize(), C = hip.clone().addScaledVector(toFoot, LEG.coxa * 0.85).addScaledVector(up, -LEG.coxa * 0.4);
      orient(L.coxa, hip, C.clone().sub(hip), up);
      if (this.legOff.has(L)) continue;
      const back = this.frameAt(s - d.off).f.negate();
      ik(C, F, LEG.femur, LEG.claw, up.clone().addScaledVector(out, 0.6), knee);
      orient(L.femur, C, knee.clone().sub(C), back);
      orient(L.claw, knee, F.clone().sub(knee), out.clone().multiplyScalar(0.8).addScaledVector(back, 0.6));
    }
    this.glow.position.copy(this.segs[CHEST].position).add(V(0, -0.1, 0)); this.glow.intensity = (0.6 + 0.2 * Math.sin(t * 2.2) + this.flash + te) * (this.burst ? 0.3 : 1) * life;
    for (const p of this.pups) p.update(t);
    this.ichor.draw();
  }
  roots() { return this.segs; }
  triangles() { return triCount(this.all) + this.pups.reduce((a, p) => a + p.tris, 0); }
  setVisible(v: boolean) { for (const o of this.all) o.visible = v; for (const f of this.fliers) f.obj.visible = v; this.glow.visible = v; this.ichor.visible = v; for (const p of this.pups) p.setVisible(v); }
}

// ---------- the brood: a Skitter ----------
const SK = { femur: 0.1, tibia: 0.14 };
const SK_REST: Array<[number, number]> = [[0.13, -0.11], [0.16, -0.035], [0.16, 0.04], [0.13, 0.11]];
class Skitter {
  private root = new THREE.Group(); private body: THREE.Group; private abd: THREE.Mesh;
  private legs: Array<{ pair: number; side: number; femur: THREE.Mesh; tibia: THREE.Mesh }> = [];
  private state: 'hidden' | 'wait' | 'air' | 'land' | 'run' = 'hidden'; private t = 0; private delay = 0;
  private pos = V(0, 0, 0); private vel = V(0, 0, 0); private q = new THREE.Quaternion(); private spin = V(0, 0, 0);
  private s = 0; private lane = 0; private scale = 0.6; private runT = 0; private R: () => number;
  readonly parts: number; readonly tris: number;
  constructor(private env: AlienEnv, seed: number) {
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    this.R = rng(seed * 7); env.scene.add(this.root); this.body = new THREE.Group(); this.root.add(this.body);
    mesh(podGeo({ L: 0.1, W: 0.065, Ht: 0.045, Hb: 0.035, keel: 0.008, rim: 0.05, seed, k: 2.3, kBack: 5, nose: 0.7 }, 40, 18), P.plate, this.body).position.z = -0.03;
    this.abd = mesh(podGeo({ L: 0.12, W: 0.075, Ht: 0.06, Hb: 0.05, keel: 0.01, rim: 0.06, seed: seed + 1, k: 2.2, kBack: 3, tail: 0.6 }, 40, 18), P.shell, this.body); this.abd.position.set(0, 0.012, 0.07);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 2; k++) { const e = mesh(new THREE.SphereGeometry(0.006 - k * 0.0015, 10, 8), P.eyeGlow, this.body); e.castShadow = false; e.position.set(s * (0.016 + k * 0.01), 0.025, -0.07 + k * 0.012); }
      const fang = mesh(spikeGeo(0.006, 0.035, -0.8, 0.5), P.blade, this.body); fang.position.set(s * 0.014, -0.012, -0.075); fang.rotation.set(-1.3, 0, s * 0.3);
      const sp = mesh(spikeGeo(0.008, 0.03, 1, 0.3), P.blade, this.body); sp.position.set(s * 0.025, 0.065, 0.06); sp.rotation.set(-0.7, 0, -s * 0.4);
    }
    const fG = plateLimbGeo(SK.femur, 0.012, 0.009, 0.01, 3, 0.02, seed + 2), tG = scytheLegGeo(SK.tibia, 0.012, 0.12, seed + 3);
    for (let pair = 0; pair < 4; pair++) for (const side of [-1, 1]) this.legs.push({ pair, side, femur: mesh(fG, P.leg, this.root), tibia: mesh(tG, P.blade, this.root) });
    let n = 0; this.root.traverse((c) => { if ((c as THREE.Mesh).isMesh) n++; }); this.parts = n; this.tris = triCount([this.root]);
  }
  hide() { this.state = 'hidden'; this.root.visible = false; }
  setVisible(v: boolean) { this.root.visible = v && this.state !== 'hidden' && this.state !== 'wait'; }
  /** burst out at `at` with velocity v after `delay` s; then run down the road from arc length s */
  pop(at: THREE.Vector3, v: THREE.Vector3, delay: number, s: number, lane: number) {
    this.pos.copy(at); this.vel.copy(v); this.delay = delay; this.t = 0; this.state = delay > 0 ? 'wait' : 'air'; this.root.visible = this.state === 'air';
    this.spin.set((this.R() - 0.5) * 12, (this.R() - 0.5) * 6, (this.R() - 0.5) * 12); this.q.identity(); this.s = s; this.lane = lane; this.scale = 0.55; this.runT = 0;
  }
  step(dt: number) {
    if (this.state === 'hidden') return;
    this.t += dt;
    if (this.state === 'wait') { if (this.t >= this.delay) { this.state = 'air'; this.t = 0; this.root.visible = true; } return; }
    this.scale = Math.min(1, this.scale + dt * 0.9);
    if (this.state === 'air') {
      this.vel.y -= 6.5 * dt; this.pos.addScaledVector(this.vel, dt);
      this.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.spin.x * dt, this.spin.y * dt, this.spin.z * dt)));
      const g = this.env.ground(this.pos.x, this.pos.z) + 0.03;
      if (this.pos.y < g && this.vel.y < 0) { this.pos.y = g; this.state = 'land'; this.t = 0; this.vel.set(0, 0, 0); }
    } else if (this.state === 'land') {
      // right itself and turn down the road, legs unfurling
      const p = this.env.path(this.s), want = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(-p.tx, -p.tz), 0));
      this.q.slerp(want, Math.min(1, dt * 9));
      const tgt = V(p.x - p.tz * this.lane, 0, p.z + p.tx * this.lane); this.pos.lerp(tgt.setY(this.pos.y), Math.min(1, dt * 1.5));
      if (this.t > 0.45) { this.state = 'run'; this.t = 0; this.s = this.nearestS(); }
    } else if (this.state === 'run') {
      this.runT += dt; const speed = 0.55 * smooth(0, 0.3, this.runT) * (1 - smooth(3.5, 4.5, this.runT) * 0.85);
      this.s = Math.min(this.env.length - 0.5, this.s + speed * dt);
    }
  }
  private nearestS() { return this.s; }
  update(t: number) {
    if (this.state === 'hidden' || this.state === 'wait') return;
    const curl = this.state === 'air' ? 1 : this.state === 'land' ? 1 - smooth(0, 0.4, this.t) : 0;
    if (this.state === 'run') {
      const p = this.env.path(this.s), x = p.x - p.tz * this.lane, z = p.z + p.tx * this.lane;
      this.pos.set(x, this.env.ground(x, z) + 0.075 + Math.abs(Math.sin(this.s * 40)) * 0.006, z);
      this.q.setFromEuler(new THREE.Euler(0.04, Math.atan2(-p.tx, -p.tz) + Math.sin(this.s * 20) * 0.06, 0));
    } else if (this.state === 'land') this.pos.y += (this.env.ground(this.pos.x, this.pos.z) + 0.075 - this.pos.y) * 0.15;
    this.root.position.set(0, 0, 0); this.root.quaternion.identity(); this.root.scale.setScalar(1);
    this.body.position.copy(this.pos); this.body.quaternion.copy(this.q); this.body.scale.setScalar(this.scale); this.body.updateMatrixWorld();
    this.abd.rotation.x = Math.sin(t * 5) * 0.06;
    const up = V(0, 1, 0).applyQuaternion(this.q), F = new THREE.Vector3(), knee = new THREE.Vector3();
    for (const L of this.legs) {
      const [lat, fwd] = SK_REST[L.pair];
      const bm = rigM(this.env, this.body.matrixWorld).clone(), hip = V(L.side * 0.03, -0.01, fwd * 0.45 - 0.01).applyMatrix4(bm);
      // a fast alternating tetrapod; curled tight under the body while airborne
      const ph = this.s / 0.05 * Math.PI + (L.pair % 2 === (L.side > 0 ? 1 : 0) ? Math.PI : 0), run = this.state === 'run' ? 1 : 0;
      const foot = V(L.side * lat, -0.075, fwd + run * Math.cos(ph) * 0.03).applyMatrix4(bm);
      if (run) foot.y = this.env.ground(foot.x, foot.z) + Math.max(0, Math.sin(ph)) * 0.025;
      F.copy(foot).lerp(V(L.side * 0.04, -0.04, fwd * 0.3).applyMatrix4(bm), curl);
      const s = this.scale;
      ik(hip, F, SK.femur * s, SK.tibia * s, up.clone().addScaledVector(V(L.side, 0, 0).applyQuaternion(this.q), 0.4), knee);
      orient(L.femur, hip, knee.clone().sub(hip), up); L.femur.scale.setScalar(s);
      orient(L.tibia, knee, F.clone().sub(knee), V(L.side, 0, 0).applyQuaternion(this.q)); L.tibia.scale.setScalar(s);
    }
  }
}
