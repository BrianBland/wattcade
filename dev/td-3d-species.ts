// The rest of the brood for the 3D test page, as specs for the shared insect rig (td-3d-insect.ts), matched to the 2D
// cut-out sprites (public/td/aliens):
//   Ram (red charger): broad and low, head down behind a bossed battering crest whose ridge runs the length of its back;
//     thick splayed legs on blunt claws; a thud gait, surging a step at a time and planting with a jolt.
//   Bulwark (purple tank): a domed shell of five overlapping plates, each set with a pair of glowing eye-spots, a tail
//     plate, a small armoured head, and eight stubby legs in a slow ripple.
//   Stalker (prism): a lean mantis: a raised neck and prothorax with folded scythe claws that strike, four long walking
//     legs, two dorsal tubes and a long whip tail; its colour shifts between the three broods.
//   Hive Tyrant (gold boss): twice a Warrior's size, a crown of spikes, huge scythe arms, mandibles, three leg pairs
//     and a nine-segment spined tail ending in a stinger.
//   Skitter (blue): the small eight-legged runner the Broodmother carries, here walking the road on its own.
import * as THREE from './td-3d-three';
import { V } from './td-3d-util';
import { type AlienEnv, broodMaterials, podGeo, spikeGeo } from './td-3d-kit';
import { Insect, type Mats, type Mesher, type SegSpec, type Spec } from './td-3d-insect';

/** a pair of glowing eye pits per side, `n` deep, on a head of half-width w */
function eyes(g: THREE.Object3D, mesh: Mesher, M: Mats, at: [number, number, number], r: number, n: number, step: [number, number, number]) {
  for (const s of [-1, 1]) for (let k = 0; k < n; k++) { const e = mesh(new THREE.SphereGeometry(r * (1 - k * 0.2), 12, 8), M.eyeGlow, g, s * (at[0] + k * step[0]), at[1] + k * step[1], at[2] + k * step[2]); e.castShadow = false; }
}
const spike = (g: THREE.Object3D, mesh: Mesher, M: Mats, r: number, l: number, bend: number, flat: number, p: [number, number, number], rot: [number, number, number]) => { const o = mesh(spikeGeo(r, l, bend, flat), M.blade, g, ...p); o.rotation.set(...rot); return o; };

// ---------- Ram ----------
const RAM_M = broodMaterials({ dark: 0x2a0c08, light: 0x7e3424, vein: 0x140504, glow: [255, 70, 24], membrane: 0x2a100c, memGlow: 0x9a1c08, blade: 0x2c0e0a, bladeGlow: 0x3a0806, eye: 0xff7a3a, ichor: 0x6a0d08, ichorGlow: 0x5a0a02 }, 211);
const RAM: Spec = {
  name: 'Ram', seed: 211, M: RAM_M, glow: 0xff3010, eye: 0xff7a3a, light: 0xff3418, splat: 0x3a0604, size: 0.16,
  segs: [
    { name: 'head', kind: 'head', L: 0.15, W: 0.12, Ht: 0.075, Hb: 0.06, lift: 0.13, pitch: -0.22 },
    { name: 'prothorax', kind: 'thorax', L: 0.17, W: 0.19, Ht: 0.12, Hb: 0.07, lift: 0.165, pitch: -0.12, pod: { keel: 0.03, flare: 0.02 } },
    { name: 'mesothorax', kind: 'thorax', L: 0.14, W: 0.2, Ht: 0.12, Hb: 0.075, lift: 0.17, pod: { keel: 0.03, flare: 0.02 } },
    { name: 'metathorax', kind: 'thorax', L: 0.13, W: 0.19, Ht: 0.115, Hb: 0.075, lift: 0.17, pod: { keel: 0.03, flare: 0.015 } },
    { name: 'abdomen 1', kind: 'abdomen', L: 0.13, W: 0.17, Ht: 0.1, Hb: 0.07, lift: 0.165, pod: { keel: 0.025 } },
    { name: 'abdomen 2', kind: 'abdomen', L: 0.11, W: 0.13, Ht: 0.085, Hb: 0.06, lift: 0.16, pod: { keel: 0.02 } },
    { name: 'abdomen 3', kind: 'abdomen', L: 0.09, W: 0.085, Ht: 0.065, Hb: 0.05, lift: 0.16, pitch: -0.15, pod: { keel: 0.015, tail: 0.6 } },
  ],
  legs: [{ seg: 1, fwd: -0.2 }, { seg: 2, fwd: 0.0 }, { seg: 3, fwd: 0.21 }],
  leg: { coxa: 0.07, femur: 0.17, foot: 0.2, w: 0.034, foot3: 'claw', pole: [1, 0.7], spur: 0.04, reach: 0.62 },
  gait: { kind: 'thud', stride: 0.24, duty: 0.6, lift: 0.07, speed: 0.24 },
  mandibles: { len: 0.07, w: 0.014, at: [0.04, -0.035, -0.07] },
  wave: 0.4,
  head(g, mesh, M) {
    // the battering crest: a bossed wedge over the brow, sloping down in front of the face, ridged down its middle
    const crest = mesh(podGeo({ L: 0.26, W: 0.085, Ht: 0.07, Hb: 0.02, keel: 0.035, seed: 221, k: 2.2, kBack: 3, nose: 0.55, tail: 0.6, sq: 0.85, rim: 0.08 }, 60, 28), M.plate, g, 0, 0.045, -0.03);
    crest.rotation.x = 0.32;
    for (const s of [-1, 1]) { // brow bosses and short horns curling forward and down, the striking face
      const boss = mesh(new THREE.SphereGeometry(0.03, 16, 12), M.plate, g, s * 0.055, 0.03, -0.075); boss.scale.set(1, 0.8, 1.2);
      spike(g, mesh, M, 0.02, 0.09, -0.7, 0.6, [s * 0.07, 0.02, -0.06], [-1.9, 0, -s * 0.35]);
    }
    eyes(g, mesh, M, [0.05, 0.005, -0.06], 0.006, 2, [0.014, -0.004, 0.02]);
  },
  decorate(i, d, g, mesh, M) {
    if (d.kind === 'head') return;
    // the crest's ridge runs on down the back: a raised blade on each plate, tallest over the shoulders
    const h = d.Ht * (i <= 2 ? 0.55 : 0.4), fin = mesh(podGeo({ L: d.L * 1.05, W: 0.012, Ht: h, Hb: 0.004, keel: 0.01, seed: 230 + i, k: 2, kBack: 3, nose: 0.5, tail: 0.8, sq: 0.95 }, 32, 14), M.blade, g, 0, d.Ht * 0.82, 0.005);
    fin.rotation.x = -0.05;
    if (d.kind === 'thorax') for (const s of [-1, 1]) spike(g, mesh, M, d.W * 0.1, d.W * 0.3, 0.9, 0.35, [s * d.W * 0.8, d.Ht * 0.2, d.L * 0.2], [-0.6, 0, -s * 1.25]);
  },
};

// ---------- Bulwark ----------
const BUL_M = broodMaterials({ dark: 0x170a26, light: 0x55307a, vein: 0x07030c, glow: [190, 90, 255], membrane: 0x24103a, memGlow: 0x7a2ed0, blade: 0x1e0e2e, bladeGlow: 0x18082a, eye: 0xd7a0ff, ichor: 0x5a1a8a, ichorGlow: 0x3a0a66 }, 241);
const OCELLUS = new THREE.MeshPhysicalMaterial({ color: 0x07040c, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x2a0c50, emissiveIntensity: 0.6 });
const plate = (L: number, W: number, Ht: number, lift: number, name: string, kind: SegSpec['kind']): SegSpec => ({ name, kind, L, W, Ht, Hb: 0.035, lift, pod: { keel: 0.006, rim: 0.04, flare: 0.012, k: 2.4, kBack: 6, sq: 0.55, nose: 0.9 } });
const BULWARK: Spec = {
  name: 'Bulwark', seed: 241, M: BUL_M, glow: 0xa040ff, eye: 0xd7a0ff, light: 0x9a40ff, splat: 0x2a0844, size: 0.2, gap: 0.46,
  segs: [
    { name: 'head', kind: 'head', L: 0.11, W: 0.1, Ht: 0.06, Hb: 0.04, lift: 0.1, pitch: -0.1, pod: { keel: 0.02 } },
    plate(0.26, 0.26, 0.11, 0.1, 'carapace 1', 'thorax'),
    plate(0.27, 0.31, 0.13, 0.108, 'carapace 2', 'thorax'),
    plate(0.27, 0.32, 0.135, 0.11, 'carapace 3', 'thorax'),
    plate(0.26, 0.29, 0.12, 0.106, 'carapace 4', 'abdomen'),
    plate(0.22, 0.23, 0.1, 0.1, 'carapace 5', 'abdomen'),
    { name: 'tail plate', kind: 'abdomen', L: 0.1, W: 0.11, Ht: 0.06, Hb: 0.035, lift: 0.11, pitch: 0.1, pod: { keel: 0.02, rim: 0.1, nose: 0.9, tail: 0.4, sq: 0.7 } },
  ],
  legs: [{ seg: 1, fwd: -0.12 }, { seg: 2, fwd: -0.03 }, { seg: 3, fwd: 0.05 }, { seg: 4, fwd: 0.13 }],
  leg: { coxa: 0.05, femur: 0.08, foot: 0.1, w: 0.04, foot3: 'stub', pole: [0.6, 1.4], reach: 0.6 },
  gait: { kind: 'wave', stride: 0.16, duty: 0.75, lift: 0.045, speed: 0.19 },
  wave: 0.15,
  head(g, mesh, M) {
    const brow = mesh(podGeo({ L: 0.1, W: 0.085, Ht: 0.04, Hb: 0.01, keel: 0.02, rim: 0.1, seed: 251, nose: 0.7 }, 40, 16), M.plate, g, 0, 0.035, 0.0);
    brow.rotation.x = 0.15;
    spike(g, mesh, M, 0.014, 0.05, -0.4, 0.5, [0, 0.055, -0.05], [-1.3, 0, 0]);
    eyes(g, mesh, M, [0.03, 0.02, -0.05], 0.007, 2, [0.014, 0, 0.018]);
    for (const s of [-1, 1]) spike(g, mesh, M, 0.01, 0.045, -0.8, 0.5, [s * 0.025, -0.03, -0.055], [-1.5, 0, s * 0.25]); // short pincers
  },
  decorate(i, d, g, mesh, M) {
    if (!d.name.startsWith('carapace')) return;
    // the eye-spots: a black glassy lens in a raised glowing rim, one on each side of every plate
    for (const s of [-1, 1]) {
      const n = V(s * 0.5, 0.87, 0).normalize(), at = V(s * d.W * 0.42, d.Ht * 0.86 + 0.003, -d.L * 0.04);
      const o = new THREE.Group(); o.position.copy(at); o.quaternion.setFromUnitVectors(V(0, 1, 0), n); g.add(o);
      const lens = mesh(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), OCELLUS, o); lens.scale.set(d.L * 0.26, d.L * 0.08, d.L * 0.32);
      const rim = mesh(new THREE.TorusGeometry(1, 0.07, 8, 28), M.membrane, o); rim.rotation.x = Math.PI / 2; rim.scale.set(d.L * 0.27, d.L * 0.33, d.L * 0.3); rim.castShadow = false;
      const iris = mesh(new THREE.TorusGeometry(1, 0.05, 6, 24), M.eyeGlow, o, 0, d.L * 0.045, 0); iris.rotation.x = Math.PI / 2; iris.scale.set(d.L * 0.12, d.L * 0.15, d.L * 0.12); iris.castShadow = false;
    }
    // a seam of studs along the dome's crown
    for (let k = -1; k <= 1; k++) mesh(new THREE.SphereGeometry(0.008, 8, 6), M.blade, g, 0, d.Ht + 0.01, k * d.L * 0.25);
    if (i === 1) for (const s of [-1, 1]) spike(g, mesh, M, 0.014, 0.05, 0.6, 0.35, [s * d.W * 0.75, d.Ht * 0.25, -d.L * 0.4], [-1.2, 0, -s * 0.9]);
  },
};

// ---------- Stalker ----------
// built grey and white-glowing, then tinted every frame: red, blue and purple broods in turn
const STK_M = broodMaterials({ dark: 0x3c3c3c, light: 0xb4b4b4, vein: 0x141414, glow: [255, 255, 255], membrane: 0x303030, memGlow: 0xffffff, blade: 0x2a2a2a, bladeGlow: 0x202020, eye: 0xffffff, ichor: 0x3a1a6a, ichorGlow: 0x2a0a50 }, 261);
const BROODS = [
  { col: new THREE.Color(1.15, 0.42, 0.34), glow: new THREE.Color(1, 0.2, 0.06), eye: new THREE.Color(1, 0.45, 0.2), blade: new THREE.Color(0.9, 0.32, 0.28) },
  { col: new THREE.Color(0.34, 0.58, 1.2), glow: new THREE.Color(0.2, 0.55, 1), eye: new THREE.Color(0.55, 0.9, 1), blade: new THREE.Color(0.32, 0.5, 1) },
  { col: new THREE.Color(0.8, 0.45, 1.15), glow: new THREE.Color(0.7, 0.3, 1), eye: new THREE.Color(0.88, 0.62, 1), blade: new THREE.Color(0.66, 0.4, 0.95) },
];
const _c = new THREE.Color(), _g = new THREE.Color(), _e = new THREE.Color(), _b = new THREE.Color();
const STALKER: Spec = {
  name: 'Stalker', seed: 261, M: STK_M, glow: 0xffffff, eye: 0xffffff, light: 0xc060ff, splat: 0x24083a, size: 0.15,
  segs: [
    { name: 'head', kind: 'head', L: 0.1, W: 0.065, Ht: 0.05, Hb: 0.04, lift: 0.36, pitch: -0.25, pod: { nose: 0.55 } },
    { name: 'neck', kind: 'neck', L: 0.05, W: 0.035, Ht: 0.03, Hb: 0.03, lift: 0.34 },
    { name: 'prothorax', kind: 'thorax', L: 0.2, W: 0.055, Ht: 0.045, Hb: 0.04, lift: 0.29, pitch: 0.55, pod: { keel: 0.012 } },
    { name: 'mesothorax', kind: 'thorax', L: 0.12, W: 0.085, Ht: 0.07, Hb: 0.055, lift: 0.225, pitch: 0.12 },
    { name: 'metathorax', kind: 'thorax', L: 0.11, W: 0.085, Ht: 0.065, Hb: 0.055, lift: 0.215 },
    { name: 'abdomen', kind: 'abdomen', L: 0.2, W: 0.09, Ht: 0.07, Hb: 0.06, lift: 0.21, pod: { keel: 0.012, rim: 0.04 }, dorsal: true },
    ...[0, 1, 2, 3, 4, 5, 6].map((i): SegSpec => ({ name: `tail ${i + 1}`, kind: 'tail', L: 0.085 - i * 0.004, W: 0.048 - i * 0.0045, Ht: 0.04 - i * 0.004, Hb: 0.034 - i * 0.003, lift: 0.205 - i * 0.01 + Math.max(0, i - 4) * 0.02, spines: i % 2 ? 0 : 1, pod: { keel: 0.008, rim: 0.08 } })),
    { name: 'tail tip', kind: 'tail', L: 0.11, W: 0.016, Ht: 0.014, Hb: 0.012, lift: 0.2, pitch: -0.2, pod: { nose: 0.8, tail: 0.1 } },
  ],
  gap: 0.86,
  legs: [{ seg: 3, fwd: -0.08 }, { seg: 4, fwd: 0.24 }],
  leg: { coxa: 0.045, femur: 0.24, foot: 0.32, w: 0.017, foot3: 'scythe', pole: [1, 0.5], reach: 0.5 },
  gait: { kind: 'tripod', stride: 0.24, duty: 0.55, lift: 0.07, speed: 0.26 },
  arms: { seg: 2, at: [0.03, 0.0, -0.08], upper: 0.21, blade: 0.27, w: 0.021, period: 2.3 },
  wave: 2.2,
  head(g, mesh, M) {
    // a narrow wedge head with swept-back blades and three glowing pits a side
    for (const s of [-1, 1]) spike(g, mesh, M, 0.01, 0.1, 1.4, 0.3, [s * 0.03, 0.035, 0.0], [-1.95, 0, -s * 0.35]);
    eyes(g, mesh, M, [0.026, 0.02, -0.045], 0.005, 3, [0.009, -0.004, 0.014]);
    for (const s of [-1, 1]) spike(g, mesh, M, 0.006, 0.04, -0.8, 0.5, [s * 0.014, -0.025, -0.05], [-1.4, 0, s * 0.3]);
  },
  decorate(i, d, g, mesh, M) {
    if (d.name !== 'mesothorax') return;
    // two dorsal tubes raking back, glowing at the mouth
    for (const s of [-1, 1]) {
      const t = new THREE.Group(); t.position.set(s * 0.03, d.Ht * 0.7, 0.02); t.rotation.set(0.9, 0, -s * 0.25); g.add(t);
      mesh(new THREE.CylinderGeometry(0.011, 0.016, 0.03, 12), M.plate, t, 0, 0.015, 0);
      mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.11, 12), M.leg, t, 0, 0.08, 0);
      for (let k = 0; k < 3; k++) mesh(new THREE.TorusGeometry(0.011, 0.0025, 6, 16), M.blade, t, 0, 0.05 + k * 0.03, 0).rotation.x = Math.PI / 2;
      const mouth = mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.004, 12), M.eyeGlow, t, 0, 0.137, 0); mouth.castShadow = false;
    }
  },
  tint(t, M) {
    // hold each brood's colours for a while, then flow into the next (one full turn every ~9 s)
    const x = (t / 3) % 3, i = Math.floor(x), f = Math.min(1, Math.max(0, (x - i - 0.55) / 0.45)), e = f * f * (3 - 2 * f);
    const A = BROODS[i], B = BROODS[(i + 1) % 3];
    _c.copy(A.col).lerp(B.col, e); _g.copy(A.glow).lerp(B.glow, e); _e.copy(A.eye).lerp(B.eye, e); _b.copy(A.blade).lerp(B.blade, e);
    M.shell.color.copy(_c); M.plate.color.copy(_c).multiplyScalar(1.12); M.leg.color.copy(_c).multiplyScalar(0.9); M.blade.color.copy(_b).multiplyScalar(0.22);
    M.shell.emissive.copy(_g); M.plate.emissive.copy(_g); M.leg.emissive.copy(_g); M.membrane.emissive.copy(_g).multiplyScalar(0.6); M.membrane.color.copy(_c).multiplyScalar(0.3);
    M.blade.emissive.copy(_g).multiplyScalar(0.08); M.eyeGlow.color.copy(_e).multiplyScalar(1.3);
  },
};

// ---------- Hive Tyrant ----------
const TYR_M = broodMaterials({ dark: 0x1e1408, light: 0x6e4c22, vein: 0x0a0603, glow: [255, 196, 70], membrane: 0x2a1a08, memGlow: 0xc08018, blade: 0x2a1c0c, bladeGlow: 0x3a2406, eye: 0xffd870, ichor: 0x8a6a10, ichorGlow: 0x5a3c04 }, 281);
const TYRANT: Spec = {
  name: 'Hive Tyrant', seed: 281, M: TYR_M, glow: 0xffb030, eye: 0xffd870, light: 0xffa020, splat: 0x3a2804, size: 0.32,
  segs: [
    { name: 'head', kind: 'head', L: 0.26, W: 0.2, Ht: 0.14, Hb: 0.1, lift: 0.5, pitch: -0.12 },
    { name: 'neck', kind: 'neck', L: 0.1, W: 0.12, Ht: 0.09, Hb: 0.08, lift: 0.48 },
    { name: 'prothorax', kind: 'thorax', L: 0.26, W: 0.28, Ht: 0.18, Hb: 0.13, lift: 0.47, pitch: 0.12, spines: 1, dorsal: true },
    { name: 'mesothorax', kind: 'thorax', L: 0.22, W: 0.32, Ht: 0.2, Hb: 0.14, lift: 0.45, spines: 1, dorsal: true },
    { name: 'metathorax', kind: 'thorax', L: 0.21, W: 0.31, Ht: 0.19, Hb: 0.14, lift: 0.44, spines: 1, dorsal: true },
    { name: 'abdomen 1', kind: 'abdomen', L: 0.22, W: 0.28, Ht: 0.17, Hb: 0.13, lift: 0.42, spines: 1, dorsal: true },
    { name: 'abdomen 2', kind: 'abdomen', L: 0.19, W: 0.22, Ht: 0.14, Hb: 0.11, lift: 0.4, spines: 1, dorsal: true },
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i): SegSpec => ({ name: `tail ${i + 1}`, kind: 'tail', L: 0.14 - i * 0.006, W: 0.15 - i * 0.012, Ht: 0.1 - i * 0.008, Hb: 0.085 - i * 0.007, lift: 0.37 - i * 0.022 + Math.max(0, i - 6) * 0.03, spines: 1, dorsal: i % 2 === 0, pod: { keel: 0.02, rim: 0.08 } })),
    { name: 'stinger', kind: 'tail', L: 0.18, W: 0.035, Ht: 0.03, Hb: 0.025, lift: 0.24, pitch: -0.3, pod: { nose: 0.7, tail: 0.08 } },
  ],
  legs: [{ seg: 3, fwd: -0.34 }, { seg: 4, fwd: 0.04 }, { seg: 5, fwd: 0.44 }],
  leg: { coxa: 0.12, femur: 0.4, foot: 0.58, w: 0.058, foot3: 'scythe', spur: 0.1, reach: 0.5 },
  gait: { kind: 'tripod', stride: 0.46, duty: 0.6, lift: 0.14, speed: 0.14 },
  arms: { seg: 2, at: [0.2, 0.02, -0.06], upper: 0.46, blade: 0.72, w: 0.05, period: 2.6 },
  mandibles: { len: 0.2, w: 0.03, at: [0.07, -0.06, -0.14] },
  wave: 0.9,
  head(g, mesh, M) {
    // the crown: a tall swept crest plate behind the brow, ringed with a fan of spikes
    const crest = mesh(podGeo({ L: 0.32, W: 0.06, Ht: 0.09, Hb: 0.015, keel: 0.06, seed: 291, k: 2.2, kBack: 2.2, nose: 0.85, tail: 0.35, sq: 0.9 }, 60, 30), M.plate, g, 0, 0.12, 0.1);
    crest.rotation.x = -0.6;
    for (let k = 0; k < 7; k++) {
      const a = (k / 6 - 0.5) * 2.4, s = Math.sign(a) || 1;
      spike(g, mesh, M, 0.02, 0.15 + 0.06 * Math.cos(a), 1.2, 0.4, [Math.sin(a) * 0.12, 0.09 + Math.cos(a) * 0.03, 0.08], [-1.2 - Math.cos(a) * 0.5, 0, -a * 0.75 - s * 0.05]);
    }
    for (const s of [-1, 1]) {
      spike(g, mesh, M, 0.028, 0.22, 1.5, 0.35, [s * 0.11, 0.06, 0.02], [-1.9, 0, -s * 0.55]); // swept horns
      spike(g, mesh, M, 0.02, 0.1, 0.8, 0.3, [s * 0.16, -0.01, -0.03], [-1.4, 0, -s * 1.2]);
    }
    eyes(g, mesh, M, [0.07, 0.06, -0.1], 0.013, 3, [0.03, -0.01, 0.035]);
    mesh(podGeo({ L: 0.08, W: 0.08, Ht: 0.03, Hb: 0.02, seed: 293 }, 30, 12), M.plate, g, 0, -0.02, -0.13);
  },
};

// ---------- Skitter ----------
const SKI_M = broodMaterials({ dark: 0x0a1430, light: 0x2a58aa, vein: 0x040714, glow: [70, 170, 255], membrane: 0x0e1c46, memGlow: 0x1c58d0, blade: 0x0c1636, bladeGlow: 0x0a1c48, eye: 0x8fe8ff, ichor: 0x143c9a, ichorGlow: 0x0a2c88 }, 301);
const SKITTER: Spec = {
  name: 'Skitter', seed: 301, M: SKI_M, glow: 0x2a8aff, eye: 0x8fe8ff, light: 0x3a8cff, splat: 0x0a1c48, size: 0.07,
  segs: [
    { name: 'head', kind: 'head', L: 0.07, W: 0.055, Ht: 0.035, Hb: 0.028, lift: 0.07, pod: { nose: 0.6 } },
    ...[0, 1, 2, 3].map((i): SegSpec => ({ name: `thorax ${i + 1}`, kind: 'thorax', L: 0.05, W: 0.07 - Math.abs(i - 1.5) * 0.006, Ht: 0.04, Hb: 0.03, lift: 0.075, pod: { keel: 0.006, rim: 0.08 } })),
    ...[0, 1, 2, 3].map((i): SegSpec => ({ name: `tail ${i + 1}`, kind: 'tail', L: 0.04, W: 0.04 - i * 0.007, Ht: 0.028 - i * 0.004, Hb: 0.022 - i * 0.003, lift: 0.072 + i * 0.004, pod: { keel: 0.005, rim: 0.08 } })),
    { name: 'tail tip', kind: 'tail', L: 0.05, W: 0.01, Ht: 0.009, Hb: 0.008, lift: 0.082, pitch: -0.25, pod: { nose: 0.8, tail: 0.1 } },
  ],
  legs: [{ seg: 1, fwd: -0.07 }, { seg: 2, fwd: -0.02 }, { seg: 3, fwd: 0.03 }, { seg: 4, fwd: 0.08 }],
  leg: { coxa: 0.022, femur: 0.08, foot: 0.11, w: 0.011, foot3: 'scythe' },
  gait: { kind: 'tripod', stride: 0.11, duty: 0.55, lift: 0.035, speed: 0.39 },
  mandibles: { len: 0.035, w: 0.006, at: [0.016, -0.012, -0.03] },
  wave: 0.8,
  head(g, mesh, M) { eyes(g, mesh, M, [0.016, 0.018, -0.03], 0.005, 2, [0.01, 0, 0.012]); },
  decorate(i, d, g, mesh, M) { if (i === 2 || i === 4) for (const s of [-1, 1]) spike(g, mesh, M, 0.006, 0.026, 1, 0.3, [s * 0.025, d.Ht * 0.8, 0.0], [-0.7, 0, -s * 0.4]); },
};

export const SPECIES = { ram: RAM, bulwark: BULWARK, stalker: STALKER, tyrant: TYRANT, skitter: SKITTER };
export type SpeciesId = keyof typeof SPECIES;
export const makeSpecies = (id: SpeciesId, env: AlienEnv, s: number) => new Insect(env, s, SPECIES[id]);
