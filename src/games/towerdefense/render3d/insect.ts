// A configurable walking alien for the 3D test page: the Warrior's body plan and behaviour (segments that each follow
// the road, IK legs with planted feet, springs that take hits, lightning tetany, burning, concussion, weapon-specific
// gibs) driven by a species spec, so the Ram, Bulwark, Stalker, Hive Tyrant and the standalone Skitter share one
// tested rig and differ in anatomy, gait and decoration (species.ts).
//   Gaits: tripod (alternating), wave (ripples rear to front, most feet down) and thud (the Ram: each step the body
//   surges while one set of legs swings, then plants with a jolt).
//   Arms: an optional raptorial pair (socket, upper arm, scythe) held folded and striking forward every few seconds.
import * as THREE from './three';
import { V, rng, smooth } from './util';
import { type Alien, type AlienEnv, type PodOpts, type Weapon, Ichor, Spasms, bladeGeo, gibStyle, ik, fleshLimbGeo, orient, plateLimbGeo, podGeo, scytheLegGeo, spikeGeo, rigM } from './kit';

export interface Mats {
  /** how hot the seams burn (shell glow multiplier; the orange brood runs hot) */
  heat?: number;
  shell: THREE.MeshStandardMaterial; leg: THREE.MeshStandardMaterial; plate: THREE.MeshStandardMaterial; membrane: THREE.MeshStandardMaterial;
  blade: THREE.MeshStandardMaterial; eyeGlow: THREE.MeshBasicMaterial; ichor: THREE.MeshStandardMaterial;
}
export type Mesher = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x?: number, y?: number, z?: number) => THREE.Mesh;
export interface SegSpec {
  name: string; kind: 'head' | 'neck' | 'thorax' | 'abdomen' | 'tail'; L: number; W: number; Ht: number; Hb: number; lift: number;
  /** lateral spines (pairs) and a dorsal spike */ spines?: number; dorsal?: boolean;
  /** overrides for the shell segment */ pod?: Partial<PodOpts>; mat?: 'shell' | 'plate';
  /** resting pitch (+ raises the front) */ pitch?: number;
  /** distance along the road from the segment in front (default: from the two lengths and the spec's gap); a raised
   *  torso stacks its segments nearly on top of each other */ step?: number;
}
export interface ArmSpec { seg: number; at: [number, number, number]; upper: number; blade: number; w: number; period: number; /** cycle offset (s) */ lag?: number }
export interface Spec {
  name: string; seed: number; M: Mats;
  /** emissive colour of the seams at rest, the eye colour and the ground-glow light colour */ glow: number; eye: number; light: number; splat: number;
  segs: SegSpec[];
  /** centre spacing as a share of the two segments' mean length */ gap?: number;
  legs: Array<{ seg: number; lat?: number; fwd: number }>;
  leg: { coxa: number; femur: number; foot: number; w: number; foot3: 'scythe' | 'claw' | 'stub' | 'pad'; /** fleshy limbs (skin, not plates) */ skin?: boolean; pole?: [number, number]; spur?: number; /** foot width as a share of w (default: claw 1.6, else 1.1) */ footW?: number; /** share of femur + foot spanned out from the hip */ reach?: number };
  gait: { kind: 'tripod' | 'wave' | 'thud'; stride: number; duty: number; lift: number; speed: number };
  /** raptorial arm pairs */ arms?: ArmSpec | ArmSpec[];
  /** a snake's lateral undulation from segment `from` back: the body follows one S-shaped track laid on the road,
   *  amplitude `amp` (ramping in over `ramp` segments), wavelength `len` */ slither?: { from: number; amp: number; len: number; ramp?: number };
  mandibles?: { len: number; w: number; at: [number, number, number] };
  /** lateral swing of the tail and abdomen */ wave?: number;
  head?(g: THREE.Group, mesh: Mesher, M: Mats): void;
  decorate?(i: number, d: SegSpec, g: THREE.Group, mesh: Mesher, M: Mats): void;
  /** per-frame colour (the Stalker shifts between the broods) */ tint?(t: number, M: Mats): void;
  /** species extras that animate on their own (a slug's dripping ooze, a hydra's spinning maws): built once per alien,
   *  `root` (world space) shown and hidden with it, `update` run after the body is posed (`life` 1 alive, 0 dead) */
  fx?(o: { segs: THREE.Group[]; env: AlienEnv; M: Mats }): { root?: THREE.Object3D; update(t: number, dt: number, life: number, walk: boolean): void };
  /** foot hit radius for the ground glow, and the camera's framing size */ size: number;
}

interface Part { obj: THREE.Object3D; r: number; vel: THREE.Vector3; ang: THREE.Vector3; rest: boolean }
interface Spring { p: THREE.Vector3; v: THREE.Vector3; yaw: number; yv: number; pitch: number; pv: number }
interface LegRig { i: number; pair: number; side: number; seg: number; coxa: THREE.Mesh; femur: THREE.Mesh; foot: THREE.Mesh }
interface ArmRig { side: number; A: ArmSpec; socket: THREE.Mesh; upper: THREE.Mesh; blade: THREE.Mesh }

const SHOCK = new THREE.Color(0x9fd0ff), EMBER = new THREE.Color(0xff8a2a);
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));
const THUD_BURST = 0.42;
/** each species' materials as built: emissive and colour bases the per-frame effects lerp from */
const BASES = new WeakMap<Mats, { em: Map<THREE.MeshStandardMaterial, THREE.Color>; col: Map<THREE.MeshStandardMaterial, THREE.Color>; eye: THREE.Color }>();

export class Insect implements Alien {
  readonly name: string; readonly flying = false;
  readonly parts: Part[] = [];
  readonly centre = new THREE.Vector3(); readonly gibCentre = new THREE.Vector3();
  readonly glow: THREE.PointLight;
  private segs: THREE.Group[] = []; private springs: Spring[] = []; private legs: LegRig[] = []; private arms: ArmRig[] = [];
  private mandibles: Array<{ base: THREE.Mesh; blade: THREE.Mesh; side: number }> = [];
  private OFFS: number[] = []; private firstAbd: number; private thorax: number;
  private gibbed = false; private gibT = 0; private flash = 0;
  private detached = new Set<THREE.Object3D>(); private airborne: Part[] = [];
  private kills = 0; private deathSide = 1; private deathDelay = 0; private deathS = 0; private deathKind: Weapon = 'kinetic';
  private tense = 0; private stall = 0; private spasms = new Spasms(); private jolt = 0; private spasmR = rng(1);
  private daze = 0; private burn = 0; private char = 0;
  private ichor: Ichor;
  /** where along its path it is, set by the game each frame (world units); null: it walks on its own clock */
  drive: number | null = null;
  private s = 0; readonly s0: number; private extra: ReturnType<NonNullable<Spec['fx']>> | null = null; private lastT = 0;
  /** each pair's foothold out from the body's centre line */ private lat: number[];
  constructor(private env: AlienEnv, sAt: number, private sp: Spec) {
    this.name = sp.name;
    const M = sp.M;
    if (!BASES.has(M)) {
      const all = [M.shell, M.leg, M.plate, M.membrane, M.blade];
      BASES.set(M, { em: new Map(all.map((m) => [m, m.emissive.clone()])), col: new Map(all.map((m) => [m, m.color.clone()])), eye: M.eyeGlow.color.clone() });
    }
    // footholds: out past the hip by most of the leg's reach, so the knee rides a little above the body, not high over it
    const Lg = sp.leg; this.lat = sp.legs.map((l) => l.lat ?? sp.segs[l.seg].W * 0.8 + Lg.coxa * 0.85 + (Lg.reach ?? 0.55) * (Lg.femur + Lg.foot));
    this.glow = new THREE.PointLight(sp.light, 0.5, sp.size * 9, 2);
    const S = sp.segs, gap = sp.gap ?? 0.82;
    { let acc = 0; S.forEach((d, i) => { if (i) acc += d.step ?? (S[i - 1].L + d.L) * 0.5 * (d.kind === 'neck' || S[i - 1].kind === 'neck' ? 0.75 : gap); this.OFFS.push(acc); }); }
    this.firstAbd = S.findIndex((d) => d.kind === 'abdomen' || d.kind === 'tail'); if (this.firstAbd < 0) this.firstAbd = S.length;
    this.thorax = Math.max(0, S.findIndex((d) => d.kind === 'thorax'));
    // start mid-stance so a standing alien has its feet down
    this.s0 = (Math.floor(sAt / sp.gait.stride) + 0.97) * sp.gait.stride;
    const R = rng(sp.seed);
    const mesh: Mesher = (g, m, parent, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.position.set(x, y, z); parent.add(o); return o; };
    const add = <T extends THREE.Object3D>(o: T, r: number): T => { o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } }); env.scene.add(o); this.parts.push({ obj: o, r, vel: V(0, 0, 0), ang: V(0, 0, 0), rest: false }); return o; };
    S.forEach((d, i) => {
      const g = new THREE.Group(); g.name = d.name;
      if (d.kind === 'neck') mesh(podGeo({ L: d.L * 1.3, W: d.W, Ht: d.Ht, Hb: d.Hb, seed: sp.seed + 90 + i, k: 2 }, 40, 16), M.membrane, g);
      else {
        const head = d.kind === 'head', tail = d.kind === 'tail';
        mesh(podGeo({ L: d.L * (head ? 1.25 : tail ? 1.3 : 1.3), W: d.W, Ht: d.Ht, Hb: d.Hb, keel: head ? 0.01 : 0.016 * d.W / 0.15, rim: head ? 0 : 0.05, flare: d.kind === 'thorax' ? 0.01 : 0.005, seed: sp.seed + 40 + i * 3, k: head ? 2.4 : 2.2, kBack: head ? 2.4 : 9, nose: head ? 0.75 : 0.62, tail: head ? 0.9 : 1, ...d.pod }), d.mat === 'plate' || head ? M.plate : M.shell, g);
        // intersegmental membrane tucked under the front edge
        if (!head) mesh(podGeo({ L: d.L * 0.45, W: d.W * 0.8, Ht: d.Ht * 0.76, Hb: d.Hb * 0.76, seed: sp.seed + 60 + i, k: 2 }, 40, 12), M.membrane, g, 0, 0, -d.L * 0.45);
        for (let k = 0; k < (d.spines ?? 0) * 2; k++) { const s = k % 2 ? 1 : -1, s2 = mesh(spikeGeo(d.W * 0.1, d.W * (0.34 + R() * 0.1), 0.9, 0.3), M.blade, g, s * d.W * 0.72, d.Ht * 0.45, d.L * 0.15); s2.rotation.set(-0.5, 0, -s * 1.1); }
        if (d.dorsal) mesh(spikeGeo(d.W * 0.15, d.W * 0.4, 1.3, 0.25), M.blade, g, 0, d.Ht * 1.05, d.L * 0.2).rotation.x = -0.4;
        if (d.kind === 'thorax') mesh(podGeo({ L: d.L * 0.8, W: d.W * 0.55, Ht: 0.01, Hb: 0.02 * d.W / 0.15, seed: sp.seed + 95 + i }, 32, 12), M.plate, g, 0, -d.Hb * 0.8, 0);
      }
      if (d.kind === 'head') sp.head?.(g, mesh, M);
      sp.decorate?.(i, d, g, mesh, M);
      this.segs.push(add(g, Math.max(d.W, d.L) * 0.6));
      this.springs.push({ p: V(0, 0, 0), v: V(0, 0, 0), yaw: 0, yv: 0, pitch: 0, pv: 0 });
    });
    // legs: each piece its own part
    const L = sp.leg, w = L.w;
    const coxaG = L.skin ? fleshLimbGeo(L.coxa, w * 0.75, w * 0.62, sp.seed + 7) : plateLimbGeo(L.coxa, w * 1.25, w, w * 1.1, 2, 0, sp.seed + 7);
    const femurG = L.skin ? fleshLimbGeo(L.femur, w * 0.62, w * 0.5, sp.seed + 5) : plateLimbGeo(L.femur, w, w * 0.75, w * 0.8, 4, L.spur ?? 0, sp.seed + 5);
    const fw = w * (L.footW ?? (L.foot3 === 'claw' ? 1.6 : 1.1));
    const footG = L.foot3 === 'scythe' ? scytheLegGeo(L.foot, fw, 0.16, sp.seed + 6)
      : L.foot3 === 'claw' ? scytheLegGeo(L.foot, fw, 0.09, sp.seed + 6)
        : L.foot3 === 'pad' ? fleshLimbGeo(L.foot, w * 0.5, w * 0.42, sp.seed + 6, fw * 0.55)
        : plateLimbGeo(L.foot, fw, w * 0.85, w * 1.05, 1, 0, sp.seed + 6);
    sp.legs.forEach((lg, pair) => { for (const side of [-1, 1]) {
      const rig: LegRig = { i: this.legs.length, pair, side, seg: lg.seg, coxa: new THREE.Mesh(coxaG, L.skin ? M.leg : M.plate), femur: new THREE.Mesh(femurG, M.leg), foot: new THREE.Mesh(footG, L.foot3 === 'stub' ? M.plate : L.foot3 === 'pad' ? M.leg : M.blade) };
      add(rig.coxa, L.coxa * 0.6); add(rig.femur, L.femur * 0.45); add(rig.foot, L.foot * 0.35);
      this.legs.push(rig);
    } });
    for (const A of this.armSpecs) {
      const sockG = plateLimbGeo(A.upper * 0.3, A.w * 1.3, A.w * 1.1, A.w * 1.2, 2, 0, sp.seed + 11), upG = plateLimbGeo(A.upper, A.w, A.w * 0.8, A.w * 0.85, 5, A.w * 1.6, sp.seed + 12);
      const bladeG = bladeGeo(A.blade, A.w * 1.1, 0.42, 9);
      for (const side of [-1, 1]) {
        const arm: ArmRig = { side, A, socket: new THREE.Mesh(sockG, M.plate), upper: new THREE.Mesh(upG, M.leg), blade: new THREE.Mesh(bladeG, M.blade) };
        add(arm.socket, A.upper * 0.2); add(arm.upper, A.upper * 0.45); add(arm.blade, A.blade * 0.4);
        this.arms.push(arm);
      }
    }
    if (sp.mandibles) {
      const D = sp.mandibles, baseG = plateLimbGeo(D.len * 0.4, D.w, D.w * 0.8, D.w * 0.8, 2, 0, sp.seed + 13), bladeG = bladeGeo(D.len, D.w * 1.2, 0.35, 5);
      for (const side of [-1, 1]) { const m = { side, base: new THREE.Mesh(baseG, M.plate), blade: new THREE.Mesh(bladeG, M.blade) }; add(m.base, D.len * 0.25); add(m.blade, D.len * 0.4); this.mandibles.push(m); }
    }
    this.ichor = new Ichor(env, M.ichor, sp.splat);
    env.scene.add(this.glow);
    this.extra = sp.fx?.({ segs: this.segs, env, M }) ?? null; if (this.extra?.root) env.scene.add(this.extra.root);
    this.s = this.s0;
  }
  private get armSpecs(): ArmSpec[] { const a = this.sp.arms; return !a ? [] : Array.isArray(a) ? a : [a]; }
  get partCount() { return this.parts.length; }
  get isGibbed() { return this.gibbed; }
  /** walking speed along the road (units a second) */
  get speed() { return this.sp.gait.speed; }
  roots() { return this.segs; }
  triangles(): number {
    let n = 0; for (const p of this.parts) p.obj.traverse((c) => { const g = (c as THREE.Mesh).geometry; if (g) n += (g.index ? g.index.count : g.attributes.position.count) / 3; });
    return Math.round(n);
  }
  setVisible(v: boolean) { for (const p of this.parts) p.obj.visible = v; this.ichor.visible = v; this.glow.visible = v; if (this.extra?.root) this.extra.root.visible = v; }

  private frame(s: number) { const p = this.env.path(s); return { x: p.x, z: p.z, f: V(p.tx, 0, p.tz), right: V(-p.tz, 0, p.tx) }; }
  private phase(leg: LegRig) {
    const n = this.sp.legs.length;
    if (this.sp.gait.kind === 'wave') return ((n - 1 - leg.pair) / n + (leg.side > 0 ? 0.5 : 0)) % 1;
    return (leg.pair % 2 === 0) === (leg.side < 0) ? 0 : 0.5;
  }
  private foothold(leg: LegRig, sBody: number) {
    const fr = this.frame(sBody - this.OFFS[leg.seg]), { fwd } = this.sp.legs[leg.pair], lat = this.lat[leg.pair];
    const x = fr.x + fr.right.x * lat * leg.side + fr.f.x * -fwd, z = fr.z + fr.right.z * lat * leg.side + fr.f.z * -fwd;
    return V(x, this.env.ground(x, z), z);
  }
  private foot(leg: LegRig, s: number, out: THREE.Vector3) {
    const G = this.sp.gait, g = this.phase(leg), ph = s / G.stride + g, k = Math.floor(ph), f = ph - k;
    const plant = (c: number) => this.foothold(leg, (c + (1 - G.duty) + G.duty / 2 - g) * G.stride);
    if (f >= 1 - G.duty) return out.copy(plant(k));
    const t = f / (1 - G.duty), e = t * t * (3 - 2 * t), a = plant(k - 1), b = plant(k);
    out.copy(a).lerp(b, e); out.y = this.env.ground(out.x, out.z) + Math.sin(t * Math.PI) * G.lift;
    return out;
  }
  private spray(at: THREE.Vector3, dir: THREE.Vector3, n: number, power: number) { this.ichor.spray(at.clone().add(V(0, 0.05, 0)), dir, n, power * Math.sqrt(this.sp.size / 0.16), this.kills * 7 + n); }

  hit(from: THREE.Vector3, power = 1, kind: Weapon = 'kinetic') {
    if (this.gibbed) return;
    const R = rng(Math.floor(this.s * 1000) + 7 + this.kills * 13), k = Math.floor(R() * this.segs.length);
    const dir = this.centre.clone().sub(from).setY(0).normalize(), heft = Math.min(1, 0.16 / this.sp.size); // big bodies shrug more off
    if (kind === 'lightning') { this.tense = Math.min(1.25, this.tense + 1.05 * power); this.flash = 0.5; return; }
    if (kind === 'fire') { this.burn = Math.max(this.burn, 2.4 * power); this.flash = 0.6; this.springs.forEach((s) => { s.v.addScaledVector(dir, 0.35 * power * heft); s.pv += -2 * power * heft; }); return; }
    if (kind === 'fireball') this.burn = Math.max(this.burn, 2.4 * power);
    if (kind === 'laser') this.burn = Math.max(this.burn, 0.8 * power);
    if (kind === 'blast' || kind === 'fireball') {
      this.daze = Math.min(1.2, this.daze + power * heft);
      this.springs.forEach((s, i) => { s.v.addScaledVector(dir, 1.6 * power * heft).y += (1.3 - i * 0.04) * power * heft; s.yv += (R() - 0.5) * 6 * power * heft; s.pv += (R() - 0.5) * 8 * power * heft; });
      this.flash = 1; this.spray(this.centre, dir, 14, 1.4); return;
    }
    this.springs.forEach((s, i) => { const w = Math.exp(-(((i - k) / 1.8) ** 2)) * power * heft; s.v.addScaledVector(dir, 1.1 * w).y += 0.5 * w; s.yv += (R() - 0.5) * 9 * w; s.pv += -5 * w; });
    this.flash = 1; this.spray(this.segs[k].position, dir, 10, 1.3);
  }
  /** death by weapon: lightning and fire leave it whole, rounds chip a piece or two off, heavy hits tear it apart */
  gib(from: THREE.Vector3, kind: Weapon = 'kinetic', level = 1) {
    if (this.gibbed) return;
    this.gibbed = true; this.gibT = 0; this.deathS = this.s; this.gibCentre.copy(this.centre);
    const R = rng(this.sp.seed * 3 + 91 + 37 * this.kills++), c = this.centre.clone(), dir = c.clone().sub(from).setY(0).normalize();
    const style = gibStyle(kind), heavy = kind === 'blast' || kind === 'fireball', big = style === 'dramatic';
    this.deathSide = R() < 0.5 ? -1 : 1; this.deathKind = kind;
    this.deathDelay = kind === 'lightning' ? 0.38 : heavy ? 0.22 : kind === 'fire' ? 0.15 : 0.06;
    if (kind === 'lightning') { this.tense = 1 + 0.15 * level; this.spasmR = rng(311 + this.kills * 19); this.spasms.start(level, this.spasmR); }
    if (kind === 'fire' || kind === 'fireball') this.burn = Math.max(this.burn, 3.5);
    if (kind === 'laser') this.burn = Math.max(this.burn, 1.2);
    const heft = Math.min(1, 0.16 / this.sp.size);
    if (heavy) this.springs.forEach((s, i) => { s.v.addScaledVector(dir, 1.8 * heft).y += (1.6 - i * 0.04) * heft; s.yv += (R() - 0.5) * 8 * heft; });
    const roll = R(), n = style === 'intact' ? 0 : big ? 4 + Math.floor(roll * 3) : roll < 0.1 ? 0 : roll < 0.55 ? 1 : roll < 0.87 ? 2 : 3;
    const fling = (heavy ? 2.2 : 1) * Math.sqrt(this.sp.size / 0.16), segN = this.segs.length;
    // rounds take small pieces (feet, scythe blades, mandibles, the tail tip); heavy hits favour whole legs and arms,
    // the head, and the body split at a random segment behind the thorax
    const chains: Array<[THREE.Object3D[], number]> = [
      ...this.legs.map((L): [THREE.Object3D[], number] => [[L.foot], big ? 1 : 3]),
      ...this.legs.map((L): [THREE.Object3D[], number] => [[L.femur, L.foot], big ? 3 : 1]),
      ...this.arms.map((a): [THREE.Object3D[], number] => [[a.blade], big ? 1 : 3]),
      ...this.arms.map((a): [THREE.Object3D[], number] => [[a.upper, a.blade], big ? 3 : 1]),
      ...this.mandibles.map((m): [THREE.Object3D[], number] => [[m.blade], big ? 0.5 : 2]),
      [[this.segs[segN - 1]], 1],
    ];
    if (big) {
      chains.push([[this.segs[0], ...this.mandibles.flatMap((m) => [m.base, m.blade])], 2.5]);
      for (let j = Math.max(this.firstAbd, 1); j < segN - 1; j++) chains.push([this.segs.slice(j), 4 / (segN - this.firstAbd)]);
    }
    for (let i = 0; i < n; i++) {
      const free = chains.filter(([ch]) => !ch.some((o) => this.detached.has(o)));
      const tot = free.reduce((a, [, w]) => a + w, 0); let x = R() * tot;
      const pick = free.find(([, w]) => (x -= w) < 0); if (!pick) break;
      const [ch] = pick, lead = this.parts.find((p) => p.obj === ch[0])!;
      for (const o of ch) { this.detached.add(o); if (o !== ch[0]) ch[0].attach(o); }
      lead.r = Math.max(lead.r, ...ch.map((o) => this.parts.find((p) => p.obj === o)!.r));
      const out = lead.obj.position.clone().sub(c).setY(0); if (out.lengthSq() < 1e-6) out.set(R() - 0.5, 0, R() - 0.5); out.normalize();
      const mass = ch.length > 3 ? 0.6 : 1;
      lead.vel.copy(out).multiplyScalar((0.25 + R() * 0.35) * fling * mass).addScaledVector(dir, (0.2 + R() * 0.3) * fling * mass); lead.vel.y = (0.55 + R() * 0.6) * Math.sqrt(fling) * mass;
      lead.ang.set((R() - 0.5) * 9 * mass, (R() - 0.5) * 9 * mass, (R() - 0.5) * 9 * mass); lead.rest = false;
      this.airborne.push(lead);
      this.spray(lead.obj.position, out, big ? 10 : 7, big ? 1 : 0.7);
    }
    this.flash = kind === 'lightning' ? 0.8 : 1.2;
    this.spray(c, dir, style === 'intact' ? 5 : big ? 34 : 16, heavy ? 1.5 : 0.9);
    this.ichor.pool(V(c.x + dir.x * 0.05, 0, c.z + dir.z * 0.05), this.sp.size * 3.2);
  }
  rebuild() {
    for (const o of this.detached) if (o.parent !== this.env.scene) this.env.scene.attach(o);
    this.detached.clear(); this.airborne.length = 0; this.tense = 0; this.daze = 0; this.burn = 0; this.char = 0; this.deathKind = 'kinetic'; this.spasms.stop();
    this.gibbed = false; this.ichor.clear();
    for (const s of this.springs) { s.p.set(0, 0, 0); s.v.set(0, 0, 0); s.yaw = s.yv = s.pitch = s.pv = 0; }
  }

  step(dt: number) {
    for (const s of this.springs) {
      s.v.addScaledVector(s.p, -140 * dt).multiplyScalar(Math.exp(-11 * dt)); s.p.addScaledVector(s.v, dt);
      s.yv += -140 * s.yaw * dt; s.yv *= Math.exp(-11 * dt); s.yaw += s.yv * dt;
      s.pv += -140 * s.pitch * dt; s.pv *= Math.exp(-11 * dt); s.pitch += s.pv * dt;
    }
    this.flash = Math.max(0, this.flash - dt * 4);
    this.daze = Math.max(0, this.daze - dt * 1.4); this.burn = Math.max(0, this.burn - dt);
    if (this.gibbed && (this.deathKind === 'fire' || this.deathKind === 'fireball')) this.char = Math.min(1, this.char + dt * 0.7); else if (this.burn > 0) this.char = Math.min(0.35, this.char + dt * 0.08);
    if (this.tense > 0) { if (!this.gibbed) this.stall += dt * Math.min(1, this.tense * 1.6); this.tense = Math.max(0, this.tense - dt * (this.gibbed ? 1.6 : 2.3)); }
    if (this.gibbed) {
      this.gibT += dt;
      const j = this.spasms.step(dt), R = this.spasmR;
      if (j) {
        this.tense = Math.max(this.tense, 0.35 + j * 0.6); this.flash = Math.max(this.flash, 0.25 * j); this.jolt = j;
        this.springs.forEach((s, i) => { s.v.y += j * (0.5 + R() * 0.4); s.v.x += (R() - 0.5) * j * 0.6; s.v.z += (R() - 0.5) * j * 0.6; s.yv += (R() - 0.5) * 10 * j; s.pv += (R() - 0.5) * 10 * j * (i > 4 ? 1.6 : 1); });
      }
      this.jolt = Math.max(0, this.jolt - dt * 5);
      for (const p of this.airborne) {
        if (p.rest) continue;
        p.vel.y -= 6.5 * dt; p.obj.position.addScaledVector(p.vel, dt);
        p.obj.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(p.ang.x * dt, p.ang.y * dt, p.ang.z * dt)));
        const gy = this.env.ground(p.obj.position.x, p.obj.position.z) + p.r * 0.35;
        if (p.obj.position.y < gy) { p.obj.position.y = gy; p.vel.y = Math.abs(p.vel.y) * 0.28; p.vel.x *= 0.55; p.vel.z *= 0.55; p.ang.multiplyScalar(0.5); if (p.vel.lengthSq() < 0.004) p.rest = true; }
      }
    }
    this.ichor.step(dt);
  }

  /** pose everything for time t; mode: still | idle | walk */
  update(t: number, mode: string) {
    const sp = this.sp, M = sp.M, S = sp.segs, G = sp.gait, dead = this.gibbed, te = Math.min(1, this.tense), det = this.detached;
    const kc = dead ? smooth(this.deathDelay, this.deathDelay + 0.5, this.gibT) : 0, k = Math.min(1.04, kc * (1 + 0.06 * Math.sin(kc * Math.PI)));
    const life = dead ? 1 - 0.8 * smooth(this.deathDelay, this.deathDelay + 2.5, this.gibT) : 1;
    // ---- materials: burning seams flare orange, lightning turns them blue-white, char darkens the shell
    sp.tint?.(t, M);
    const B = BASES.get(M)!, bu = Math.min(1, this.burn) * (0.6 + 0.4 * Math.sin(t * 31) * Math.sin(t * 13));
    const shock = te * (0.6 + 0.4 * Math.sin(t * 61) * Math.sin(t * 23));
    for (const [m, c] of B.em) { if (!sp.tint) m.emissive.copy(c); m.emissive.lerp(EMBER, bu * 0.8).lerp(SHOCK, te * 0.85); }
    for (const [m, c] of B.col) if (m !== M.membrane && m !== M.blade) { if (!sp.tint) m.color.copy(c); m.color.multiplyScalar(1 - this.char * 0.8); }
    if (!sp.tint) M.eyeGlow.color.copy(B.eye); M.eyeGlow.color.lerp(SHOCK, te * 0.7).multiplyScalar(life);
    M.membrane.emissiveIntensity = (0.9 + 0.4 * Math.sin(t * 3.1) + this.flash * 2 + shock * 1.1) * life;
    const heat = (M.heat ?? 1) > 1 ? (M.heat ?? 1) * (0.85 + 0.15 * Math.sin(t * 1.7 + this.s0 * 5)) : 1; // a hot brood smoulders
    for (const m of [M.shell, M.leg, M.plate]) m.emissiveIntensity = ((m === M.plate ? 0.8 : m === M.leg ? 0.4 : 0.7) * heat * (1 + this.flash * 3 + shock * 0.9) + (mode !== 'still' ? 0.1 * Math.sin(t * 4.3) : 0)) * life;
    this.ichor.draw();
    const walk = mode === 'walk', idle = mode !== 'still';
    const dz = Math.min(1, this.daze), act = (1 - Math.min(1, kc * 1.5)) * (1 - te) * (1 - dz * 0.7);
    const curl = dead && this.deathKind === 'fire' ? k : 0;
    // ---- where it is along the road. The Ram's thud: each step the body surges, then holds while the feet plant
    const lo = this.OFFS[this.OFFS.length - 1] + 0.8 * sp.size / 0.16, span = this.env.length - 0.8 - lo, wrap = (x: number) => lo + (((x - lo) % span) + span) % span;
    let impact = 0, lunge = 0;
    if (dead) this.s = this.deathS;
    else if (this.drive !== null) this.s = this.drive;
    else if (!walk) this.s = this.s0;
    else if (G.kind === 'thud') {
      const steps = ((t - this.stall) * G.speed) / (G.stride / 2), n = Math.floor(steps), u = steps - n;
      const w = u < THUD_BURST ? ease(u / THUD_BURST) : 1;
      impact = u >= THUD_BURST ? Math.exp(-(u - THUD_BURST) * 5.6) : 0; lunge = u < THUD_BURST ? Math.sin((Math.PI * u) / THUD_BURST) : 0;
      this.s = wrap(this.s0 + (n + w) * G.stride / 2);
    } else this.s = wrap(this.s0 + (t - this.stall) * G.speed);
    const s = this.s, gaitPh = (s / G.stride) * Math.PI * 2, wv = sp.wave ?? 1;
    const jit = (i: number, f: number) => Math.sin(t * f + i * 1.7) * Math.sin(t * f * 0.37 + i);
    const nA = S.length - this.firstAbd;
    // ---- body segments: each follows the road at its own offset and moves on its own
    S.forEach((d, i) => {
      const g = this.segs[i], fr = this.frame(s - this.OFFS[i]);
      let yaw = Math.atan2(-fr.f.x, -fr.f.z), pitch = d.pitch ?? 0, roll = 0;
      if (sp.slither && i >= sp.slither.from) { // lateral offset of the track at this segment's spot on the road, and its slope
        const Sl = sp.slither, q = Math.min(1, (i - Sl.from + 1) / (Sl.ramp ?? 3)) * Sl.amp * act, ph = ((s - this.OFFS[i]) / Sl.len) * Math.PI * 2;
        const off = Math.sin(ph) * q; fr.x += fr.right.x * off; fr.z += fr.right.z * off;
        yaw -= Math.atan(Math.cos(ph) * q * (Math.PI * 2) / Sl.len);
      }
      const gy = this.env.ground(fr.x, fr.z); let y = gy + d.lift;
      const j = i - this.firstAbd;
      if (d.kind === 'thorax') {
        yaw += walk ? Math.sin(gaitPh) * 0.05 * (i % 2 ? -1 : 1) * act : 0; roll = walk ? Math.sin(gaitPh) * 0.04 * act : 0;
        y += walk ? -Math.abs(Math.sin(gaitPh)) * 0.008 * act * sp.size / 0.16 : 0;
      }
      if (j >= 0) { // abdomen and tail: a lagging lateral wave that grows toward the tip, breathing, and slumping in death
        const q = j / Math.max(1, nA - 1), amp = (0.04 + q * 0.09) * wv * (walk ? 1 : 0.5) * act;
        yaw += idle ? Math.sin((walk ? gaitPh : t * 1.7) - j * 0.75) * amp : 0;
        pitch += idle ? Math.sin(t * 2.4 - j * 0.4) * 0.025 * act : 0;
        pitch -= te * 0.07 * (q * 4 + 1); pitch += k * (0.05 + q * 0.2); yaw += this.deathSide * k * 0.07 * (q * 5 + 1);
      }
      if (d.kind === 'head') {
        yaw += idle ? (Math.sin(t * 0.7) * 0.18 + Math.sin(t * 2.3) * 0.04) * act * (G.kind === 'thud' ? 0.4 : 1) : 0;
        pitch += idle ? (Math.sin(t * 1.1) * 0.06 + (walk ? Math.sin(gaitPh * 2) * 0.03 : 0)) * act : 0;
        pitch -= te * 0.22; pitch += k * 0.3; yaw -= this.deathSide * k * 0.25;
      }
      if (d.kind === 'neck') yaw += idle ? Math.sin(t * 0.7) * 0.09 * act : 0;
      // the Ram: the front rears a little as it surges, then slams down and the whole body squats on the plant
      if (G.kind === 'thud' && walk) { const front = Math.max(0, 1 - i / Math.max(1, this.firstAbd)); pitch += (-0.05 * lunge + 0.08 * impact) * front * act; y += (0.012 * lunge - 0.018 * impact) * act; roll += Math.sin(Math.floor(((t - this.stall) * G.speed) / (G.stride / 2))) * 0.03 * lunge * act; }
      y += (-dz * 0.035 + te * 0.03 + jit(i, 83) * 0.004 * te) * sp.size / 0.16; yaw += jit(i, 71) * 0.035 * te; roll += jit(i, 97) * 0.03 * te;
      y += (gy + d.Hb * 0.9 + (d.kind === 'thorax' ? 0.012 : 0) - y) * k;
      if (d.kind !== 'head') roll += this.deathSide * 0.28 * k;
      if (det.has(g)) return;
      const sg = this.springs[i];
      g.position.set(fr.x + sg.p.x, y + sg.p.y, fr.z + sg.p.z); g.rotation.set(pitch + sg.pitch, yaw + sg.yaw, roll, 'YXZ');
      if (d.kind === 'abdomen' && idle) { const b = act; g.scale.set(1 + Math.sin(t * 2.4 - j * 0.4) * 0.02 * b, 1 + Math.sin(t * 2.4 - j * 0.4) * 0.03 * b, 1); }
      g.updateMatrixWorld();
    });
    const mid = this.segs[Math.min(this.segs.length - 1, this.thorax + 1)];
    this.centre.copy(mid.position);
    this.glow.position.set(this.centre.x, this.env.ground(this.centre.x, this.centre.z) + 0.05, this.centre.z);
    (sp.tint ? this.glow.color.copy(sp.M.shell.emissive) : this.glow.color.setHex(sp.light)).lerp(SHOCK, te);
    this.glow.intensity = (0.35 + (idle ? 0.1 * Math.sin(t * 4.3) * act : 0) + this.flash + shock * 0.8) * life;
    // ---- legs: coxa toward the foot, then two-bone IK: femur to a high knee, the foot piece down to the ground
    const F = V(0, 0, 0), knee = V(0, 0, 0), up = V(0, 1, 0), Lg = sp.leg, [pu, po] = Lg.pole ?? [1, 0.55];
    for (const L of this.legs) {
      const seg = this.segs[L.seg], d = S[L.seg];
      const hip = V(L.side * d.W * 0.8, -d.Hb * 0.45, 0).applyMatrix4(rigM(this.env, seg.matrixWorld));
      this.foot(L, s, F);
      const out = F.clone().sub(this.centre).setY(0).normalize();
      F.addScaledVector(out, (te * 0.035 + dz * 0.06 + k * (1 - curl) * (0.12 + 0.05 * Math.sin(L.i * 2.3 + this.kills))) * sp.size / 0.16);
      if (curl) F.lerp(hip.clone().addScaledVector(out, 0.1 * sp.size / 0.16).setY(this.env.ground(hip.x, hip.z) + 0.12 * sp.size / 0.16), curl * 0.85);
      if (dead && !curl) { F.y = this.env.ground(F.x, F.z); F.y += (Math.max(0, Math.sin(this.gibT * (5 + L.i) + L.i)) ** 12 * 0.05 * Math.exp(-this.gibT * 0.7) * smooth(0, 1, kc) + this.jolt * (0.03 + 0.03 * Math.sin(L.i * 3.1 + this.kills))) * sp.size / 0.16; }
      F.y += jit(L.i + 20, 89) * 0.004 * te;
      const toFoot = F.clone().sub(hip).setY(0).normalize();
      const C = hip.clone().addScaledVector(toFoot, Lg.coxa * 0.85).addScaledVector(up, -Lg.coxa * 0.45);
      if (!det.has(L.coxa)) orient(L.coxa, hip, C.clone().sub(hip), up);
      if (det.has(L.femur)) continue;
      const back = this.frame(s - this.OFFS[L.seg]).f.negate();
      ik(C, F, Lg.femur, Lg.foot, up.clone().multiplyScalar(pu).addScaledVector(out, po), knee);
      orient(L.femur, C, knee.clone().sub(C), back);
      if (!det.has(L.foot)) orient(L.foot, knee, F.clone().sub(knee), out.clone().multiplyScalar(0.8).addScaledVector(back, 0.6));
    }
    // ---- raptorial arms: held folded high; every few seconds one strikes forward and down, then refolds
    {
      for (const a of this.arms) {
        // directions in the body's heading frame (x right, y up, z back), so a raised prothorax doesn't tip the arms back
        const A = a.A, m = rigM(this.env, this.segs[A.seg].matrixWorld).clone(), fr = this.frame(s - this.OFFS[A.seg]);
        const H = (x: number, y: number, z: number) => fr.right.clone().multiplyScalar(x).add(V(0, y, 0)).addScaledVector(fr.f, -z);
        if (det.has(a.upper) && det.has(a.socket)) continue;
        const sh = V(a.side * A.at[0], A.at[1], A.at[2]).applyMatrix4(m);
        const c = ((t + (A.lag ?? 0) + (a.side > 0 ? A.period * 0.5 : 0)) % A.period) / A.period;
        const strike = idle && !dead ? (c < 0.06 ? ease(c / 0.06) : c < 0.2 ? 1 - ease((c - 0.06) / 0.14) : 0) * act : 0;
        const raise = idle ? 0.1 * Math.sin(t * 1.3 + a.side) * act : 0, slump = k, lock = te;
        const s0 = H(a.side * 0.5, -0.2, -0.6).normalize(), sockEnd = sh.clone().addScaledVector(s0, A.upper * 0.3);
        if (!det.has(a.socket)) orient(a.socket, sh, s0, H(a.side, 0, 0));
        // folded (a praying mantis): the upper arm reaches forward and up, the scythe folds back down along it with the
        // edge inward; striking, the arm drops level and the scythe snaps out forward and down
        const uDir = H(a.side * (0.18 + 0.15 * lock), 0.55 + raise - 0.5 * strike - 0.9 * slump + 0.3 * lock, -0.8 - 0.3 * strike + 0.5 * slump).normalize();
        const elbow = sockEnd.clone().addScaledVector(uDir, A.upper);
        if (!det.has(a.upper)) orient(a.upper, sockEnd, uDir, H(a.side, 0, 0));
        const bDir = H(a.side * 0.06, -0.62 - 0.1 * strike + 0.3 * lock, 0.78 - 1.75 * strike - 0.6 * lock + 0.2 * slump).normalize();
        if (!det.has(a.blade) && !det.has(a.upper)) orient(a.blade, elbow, bDir, uDir.clone().negate().addScaledVector(bDir, -0.2));
      }
    }
    // ---- mandibles open and snap; locked wide under lightning, slack in death
    if (sp.mandibles && !det.has(this.segs[0])) {
      const D = sp.mandibles, hm = this.segs[0].matrixWorld, hq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(hm));
      const H = (x: number, y: number, z: number) => V(x, y, z).applyQuaternion(hq);
      const snap = idle ? Math.max(0, Math.sin(t * 2.6)) ** 8 * act : 0;
      let open = 0.35 + (idle ? 0.25 * Math.sin(t * 1.3) * act : 0.1) - snap * 0.55;
      open += (0.95 + jit(3, 79) * 0.05 - open) * te; open += (0.22 - open) * k;
      for (const mm of this.mandibles) {
        const a = V(mm.side * D.at[0], D.at[1], D.at[2]).applyMatrix4(hm), dirB = H(mm.side * Math.sin(open), -0.15, -Math.cos(open));
        orient(mm.base, a, dirB, H(mm.side, 0, 0)); const b = a.clone().addScaledVector(dirB.normalize(), D.len * 0.4);
        if (!det.has(mm.blade)) orient(mm.blade, b, H(mm.side * Math.sin(open - 0.7), -0.1, -Math.cos(open - 0.7)), H(-mm.side, 0, 0));
      }
    }
    if (this.extra) { const dt = Math.min(0.05, Math.max(0, t - this.lastT)); this.extra.update(t, dt, life * act, walk); }
    this.lastT = t;
  }
}
