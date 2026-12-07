// The rest of the brood for the 3D test page, as specs for the shared insect rig (insect.ts), matched to the 2D
// cut-out sprites (public/td/aliens):
//   Ram (red charger): broad and low, head down behind a great ridged horn thrust off the snout and a bossed crest whose
//     ridge runs the length of its back; thick splayed legs on blunt claws; a thud gait, surging a step at a time.
//   Bulwark (purple tank): gunmetal armour plates (crown, flanks, skirts) over a molten purple core that glows through
//     every seam; a small armoured head and eight stubby legs in a slow ripple.
//   Stalker (prism): a naga: torso reared upright on a snake's body that slithers on its belly, a ribbed hood, and two
//     pairs of long scythed mantis arms that strike in turn; its colour shifts between the three broods.
//   Hive Tyrant (gold boss): towering, a broad deep body carried high on long legs planted beneath it, few plates,
//     armoured shoulders, a crown of spikes, huge scythe arms, mandibles and a short tail with a stinger.
//   Skitter (blue): the small eight-legged runner the Broodmother carries, here walking the road on its own.
import * as THREE from './three';
import { detail } from './three';
import { V, fbm, paint, rng, smooth, worley } from './util';
import { type AlienEnv, broodMaterials, podGeo, spikeGeo, surface } from './kit';
import { Insect, type Mats, type Mesher, type SegSpec, type Spec } from './insect';

/** a pair of glowing eye pits per side, `n` deep, on a head of half-width w */
function eyes(g: THREE.Object3D, mesh: Mesher, M: Mats, at: [number, number, number], r: number, n: number, step: [number, number, number]) {
  for (const s of [-1, 1]) for (let k = 0; k < n; k++) { const e = mesh(new THREE.SphereGeometry(r * (1 - k * 0.2), 12, 8), M.eyeGlow, g, s * (at[0] + k * step[0]), at[1] + k * step[1], at[2] + k * step[2]); e.castShadow = false; }
}
/** a big ridged horn along +Y from the origin, its tip curling toward +Z by `bend` of its length */
function hornGeo(r: number, l: number, bend: number, ridges: number) {
  const g = new THREE.ConeGeometry(r, l, 18, 28), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + l / 2) / l, k = 1 - 0.09 * Math.max(0, Math.sin(t * ridges * Math.PI * 2)) ** 2 * (1 - t) - 0.12 * (1 - t) ** 6;
    p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k + t * t * bend * l);
  }
  g.translate(0, l / 2, 0); g.computeVertexNormals(); return g;
}
const spike = (g: THREE.Object3D, mesh: Mesher, M: Mats, r: number, l: number, bend: number, flat: number, p: [number, number, number], rot: [number, number, number]) => { const o = mesh(spikeGeo(r, l, bend, flat), M.blade, g, ...p); o.rotation.set(...rot); return o; };

// ---------- Ram ----------
// the orange brood is volatile. The Gorehorn is armoured like the Slagback: near-black forged plates with the
// molten core glowing only along the horn and crest (the Warrior stays cracked chitin, so the two differ)
const RAM_B = broodMaterials({ dark: 0x0a0504, light: 0x1e0f08, vein: 0x050202, glow: [255, 92, 16], membrane: 0x34140a, memGlow: 0xba2c00, blade: 0x140806, bladeGlow: 0x490b01, eye: 0xffa969, ichor: 0x831400, ichorGlow: 0x6a1400 }, 211);
const RAM_M: Mats = { ...RAM_B };
let RAM_HORN: THREE.MeshStandardMaterial;
{
  // magma: bright veins in a cooler crust, so the seams show texture rather than a flat glow
  const MAG = paint(256, 256, (x, y) => {
    const n = fbm(x / 18, y / 18, 215), v = 1 - Math.abs(fbm(x / 11, y / 30, 216) - 0.5) * 2, k = 0.35 + 0.65 * smooth(0.55, 0.95, v) + (n - 0.5) * 0.3;
    return [255 * Math.min(1, k * 1.05), 105 * k, 18 * k];
  });
  // forged plate: brushed near-black metal, a faint ember edge only where a plate's seam cracks open
  const FORGE = paint(256, 256, (x, y) => { const k = 0.75 + (fbm(x / 3, y / 30, 217) - 0.5) * 0.5; return [30 * k, 25 * k, 22 * k]; });
  const metal = (c: number, r: number) => new THREE.MeshStandardMaterial({ color: c, map: FORGE, metalness: 0.8, roughness: r, emissive: new THREE.Color(1.6, 0.45, 0.06), emissiveMap: RAM_B.tex.GL });
  RAM_M.shell = metal(0xffffff, 0.42); RAM_M.plate = metal(0xffffff, 0.36); RAM_M.leg = metal(0xd8d8d8, 0.5);
  // the joints only smoulder (the open one behind the head read as a glowing neck ring)
  RAM_M.membrane = new THREE.MeshStandardMaterial({ color: 0x1a0804, roughness: 0.55, emissive: new THREE.Color(0.35, 0.09, 0.012), emissiveMap: MAG });
  // the battering horn and crest carry the heat: magma glowing in the grooves between the ridge rings, hottest at
  // the root and fading toward the tip (v runs root to tip on the horn)
  const HORN_GLOW = paint(64, 256, (x, y) => {
    const v = 1 - y / 255, f = (v * 6) % 1, groove = Math.exp(-(((f - 0.5) / 0.11) ** 2)), k = groove * (1 - 0.75 * v) * (0.7 + 0.6 * fbm(x / 5, y / 9, 218));
    return [255 * Math.min(1, k), 92 * k, 14 * k];
  });
  RAM_HORN = new THREE.MeshStandardMaterial({ color: 0xffffff, map: FORGE, metalness: 0.8, roughness: 0.36, emissive: new THREE.Color(2.6, 0.7, 0.1), emissiveMap: HORN_GLOW });
}
const RAM: Spec = {
  // the heat shows on the horn and crest (Brian: there, not a neck ring), so the joints stay closed
  name: 'Gorehorn', seed: 211, M: RAM_M, glow: 0xff6739, eye: 0xffa969, light: 0xff6c42, splat: 0x470a00, size: 0.16,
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
  leg: { coxa: 0.08, femur: 0.17, foot: 0.2, w: 0.05, foot3: 'claw', footW: 1.05, pole: [1, 0.7], spur: 0.05, reach: 0.62 },
  gait: { kind: 'thud', stride: 0.24, duty: 0.6, lift: 0.07, speed: 0.24 },
  mandibles: { len: 0.07, w: 0.014, at: [0.04, -0.035, -0.07] },
  wave: 0.4,
  head(g, mesh, M) {
    // the battering crest: a bossed wedge over the brow, sloping down in front of the face, ridged down its middle
    const crest = mesh(podGeo({ L: 0.26, W: 0.085, Ht: 0.07, Hb: 0.02, keel: 0.035, seed: 221, k: 2.2, kBack: 3, nose: 0.55, tail: 0.6, sq: 0.85, rim: 0.08 }, 60, 28), RAM_HORN, g, 0, 0.045, -0.03);
    crest.rotation.x = 0.32;
    // the great horn: thrust forward off the snout from a bossed collar, ridged, its tip sweeping up
    const collar = mesh(new THREE.SphereGeometry(0.058, 20, 14), M.plate, g, 0, 0.04, -0.075); collar.scale.set(1, 0.75, 1.1);
    const horn = mesh(hornGeo(0.06, 0.4, 0.38, 6), RAM_HORN, g, 0, 0.05, -0.085); horn.rotation.x = -1.1;
    for (const s of [-1, 1]) { // brow bosses and short side horns curling forward and down
      const boss = mesh(new THREE.SphereGeometry(0.03, 16, 12), M.plate, g, s * 0.055, 0.03, -0.06); boss.scale.set(1, 0.8, 1.2);
      spike(g, mesh, M, 0.016, 0.07, -0.7, 0.6, [s * 0.07, 0.02, -0.05], [-1.9, 0, -s * 0.45]);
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
// armour over a molten core: dark gunmetal plates (a crown plate and two flank plates on each segment, a skirt below)
// with the core's purple magma glowing up through every seam between them
const BUL_B = broodMaterials({ dark: 0x280a20, light: 0x803269, vein: 0x0c030a, glow: [255, 107, 195], membrane: 0x3d1131, memGlow: 0xd338a9, blade: 0x300f26, bladeGlow: 0x2c0822, eye: 0xffb5e3, ichor: 0x911b65, ichorGlow: 0x6b0a4c }, 241);
const BUL_M: Mats = { ...BUL_B };
{
  // magma: bright veins in a cooler crust, so the seams show texture rather than a flat glow
  const MAG = paint(256, 256, (x, y) => {
    const n = fbm(x / 18, y / 18, 245), v = 1 - Math.abs(fbm(x / 11, y / 30, 246) - 0.5) * 2, k = 0.35 + 0.65 * smooth(0.55, 0.95, v) + (n - 0.5) * 0.3;
    return [255 * Math.min(1, k * 0.85), 120 * k, 255 * Math.min(1, k * 1.1)];
  });
  const metal = (c: number, r: number) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.82, roughness: r, emissive: 0x000000 });
  // (the core draws its outer face now that pods wind outward: a dimmer glow keeps the purple to the seams)
  BUL_M.shell = new THREE.MeshStandardMaterial({ color: 0x2a081e, roughness: 0.55, emissive: new THREE.Color(1.1, 0.24, 0.88), emissiveMap: MAG });
  BUL_M.membrane = new THREE.MeshStandardMaterial({ color: 0x2a081e, roughness: 0.55, emissive: new THREE.Color(1, 0.22, 0.79), emissiveMap: MAG });
  // near-black forged scales: brushed grain along each scale, and the magma glowing through along the outline and
  // up into the pointed tip (u runs round the scale's section, so its rims are u = 0, ½, 1; v runs base to tip)
  const SCALE_MAP = paint(64, 128, (x, y) => { const k = 0.75 + (fbm(x / 3, y / 24, 251) - 0.5) * 0.5; return [24 * k, 21 * k, 30 * k]; });
  const SCALE_GLOW = paint(64, 128, (x, y) => {
    const u = x / 63, v = 1 - y / 127, du = Math.min(Math.abs(u), Math.abs(u - 0.5), Math.abs(1 - u));
    const rim = Math.exp(-((du / 0.045) ** 2)) * smooth(0.25, 0.75, v), tip = smooth(0.8, 1, v), k = Math.max(rim, tip) * (0.75 + 0.5 * fbm(x / 6, y / 6, 252));
    return [200 * k, 70 * k, 255 * Math.min(1, k * 1.1)];
  });
  BUL_M.plate = new THREE.MeshStandardMaterial({ color: 0xffffff, map: SCALE_MAP, metalness: 0.75, roughness: 0.45, emissive: new THREE.Color(3.6, 1.02, 2.83), emissiveMap: SCALE_GLOW });
  // thick pebbled hide for the legs, a lizard's or an elephant's
  const HIDE = paint(128, 128, (x, y) => { const c = worley(x / 7, y / 7, 247), k = 0.55 + 0.45 * smooth(0, 0.35, c.f2 - c.f1) + (fbm(x / 20, y / 20, 248) - 0.5) * 0.3; return [40 * k, 34 * k, 50 * k]; });
  HIDE.wrapS = HIDE.wrapT = THREE.RepeatWrapping; HIDE.repeat.set(3, 2);
  BUL_M.leg = new THREE.MeshStandardMaterial({ map: HIDE, bumpMap: HIDE, bumpScale: 0.8, roughness: 0.75, emissive: 0x000000 });
}
/** one pangolin scale: a broad shield with a rounded base (z = 0) narrowing to a blunt point at z = l, curved across
 *  and drooping toward its tip, a faint ridge down the middle; shared per size */
const SCALES = new Map<string, THREE.BufferGeometry>();
function scaleGeo(w: number, l: number, t: number) {
  const key = [w, l, t, detail()].map((x) => x.toFixed(4)).join();
  let g = SCALES.get(key);
  if (!g) SCALES.set(key, (g = surface(16, 10, (u, v, out) => {
    const th = u * Math.PI * 2, hw = w * Math.pow(Math.sin(Math.PI * Math.min(1, 0.32 + 0.68 * v)), 0.7) + 0.0008, x = Math.cos(th) * hw, top = Math.sin(th) > 0;
    const ridge = top ? 0.3 * t * Math.exp(-((x / hw) ** 2) * 8) * (1 - v) : 0;
    out.set(x, Math.sin(th) * t * (1 - 0.6 * v) + ridge - (x * x) / w * 0.4 - v * v * l * 0.2, v * l);
  })));
  return g;
}
const _sx = new THREE.Vector3(), _sy = new THREE.Vector3(), _sz = new THREE.Vector3(0, 0, 1), _sm = new THREE.Matrix4();
/** rows of overlapping scales round a segment's dome, each row's tips lapping over the next row's bases and staggered
 *  half a scale, the magma core showing in the gaps; `rows` along the segment, `n` across the top */
function scaleRows(g: THREE.Object3D, mesh: Mesher, M: Mats, d: SegSpec, rows: number, n: number, spread = 1.95) {
  const l = (d.L / rows) * 1.55, step = (2 * spread) / (n - 1);
  for (let r = 0; r < rows; r++) {
    const z = -d.L * 0.62 + (r / rows) * d.L * 1.05, m = n - (r % 2);
    for (let k = 0; k < m; k++) {
      const th = -spread + (k + (r % 2) * 0.5) * step, W = d.W * 1.04, H = (Math.cos(th) > 0 ? d.Ht : d.Hb) * 1.04;
      const w = Math.hypot(W * Math.cos(th), H * Math.sin(th)) * step * 0.62;
      const o = mesh(scaleGeo(w, l, Math.min(w, l) * 0.16), M.plate, g, Math.sin(th) * W, Math.cos(th) * H, z);
      _sy.set(Math.sin(th) / W, Math.cos(th) / H, 0).normalize(); _sx.crossVectors(_sy, _sz).normalize();
      o.quaternion.setFromRotationMatrix(_sm.makeBasis(_sx, _sy, _sz)); o.rotateX(0.12); // tips lift a touch off the body
    }
  }
}
// the core sits just inside the scales (an ellipse section, slightly smaller), so only the seams between them show it
const core = (L: number, W: number, Ht: number, lift: number, name: string, kind: SegSpec['kind']): SegSpec => ({ name, kind, L, W, Ht, Hb: Ht * 0.45, lift, pod: { W: W * 0.84, Ht: Ht * 0.84, Hb: Ht * 0.45 * 0.84, keel: 0, rim: 0, flare: 0, k: 2.4, kBack: 2.4, sq: 1, nose: 0.9, lumps: 0.3 } });
const BULWARK: Spec = {
  name: 'Slagback', seed: 241, M: BUL_M, glow: 0xff50ca, eye: 0xffb5e3, light: 0xff50d0, splat: 0x470830, size: 0.2, gap: 0.92,
  segs: [
    { name: 'head', kind: 'head', L: 0.11, W: 0.1, Ht: 0.06, Hb: 0.04, lift: 0.12, pitch: -0.25, pod: { keel: 0.02 } },
    core(0.19, 0.2, 0.09, 0.15, 'carapace 1', 'thorax'),
    core(0.21, 0.28, 0.14, 0.165, 'carapace 2', 'thorax'),
    core(0.22, 0.31, 0.165, 0.17, 'carapace 3', 'thorax'),
    core(0.21, 0.28, 0.14, 0.165, 'carapace 4', 'abdomen'),
    core(0.18, 0.2, 0.09, 0.15, 'carapace 5', 'abdomen'),
    { name: 'tail plate', kind: 'abdomen', L: 0.1, W: 0.11, Ht: 0.06, Hb: 0.035, lift: 0.12, pitch: -0.2, pod: { keel: 0.0, rim: 0.0, nose: 0.9, tail: 0.5, sq: 0.8 } },
  ],
  legs: [{ seg: 1, fwd: -0.08 }, { seg: 2, fwd: -0.02 }, { seg: 3, fwd: 0.04 }, { seg: 4, fwd: 0.1 }],
  leg: { coxa: 0.03, femur: 0.1, foot: 0.11, w: 0.075, foot3: 'pad', footW: 1.1, skin: true, pole: [1, 0.6], reach: 0.45 },
  gait: { kind: 'wave', stride: 0.16, duty: 0.75, lift: 0.045, speed: 0.19 },
  wave: 0.15,
  head(g, mesh, M) {
    scaleRows(g, mesh, M, { name: 'head', kind: 'head', L: 0.1, W: 0.085, Ht: 0.055, Hb: 0.04, lift: 0 }, 2, 5, 1.5);
    eyes(g, mesh, M, [0.03, 0.02, -0.05], 0.007, 2, [0.014, 0, 0.018]);
    for (const s of [-1, 1]) spike(g, mesh, M, 0.01, 0.045, -0.8, 0.5, [s * 0.025, -0.03, -0.055], [-1.5, 0, s * 0.25]); // short pincers
  },
  decorate(i, d, g, mesh, M) {
    if (!d.name.startsWith('carapace') && d.name !== 'tail plate') return;
    // a pangolin's armour: overlapping metal scales in staggered rows, molten core glowing between them
    if (d.name === 'tail plate') scaleRows(g, mesh, M, d, 2, 5, 1.7);
    else scaleRows(g, mesh, M, d, 2, d.W > 0.25 ? 9 : 7);
  },
};

// ---------- Stalker ----------
// built grey and white-glowing, then tinted every frame: red, blue and purple broods in turn
const STK_M = broodMaterials({ dark: 0x3c3c3c, light: 0xb4b4b4, vein: 0x141414, glow: [255, 255, 255], membrane: 0x303030, memGlow: 0xffffff, blade: 0x2a2a2a, bladeGlow: 0x202020, eye: 0xffffff, ichor: 0x6f1b5e, ichorGlow: 0x540a41 }, 261);
const BROODS = [
  { col: new THREE.Color(1.15, 0.68, 0.56), glow: new THREE.Color(1, 0.41, 0.22), eye: new THREE.Color(1, 0.64, 0.38), blade: new THREE.Color(0.97, 0.48, 0.39) },
  { col: new THREE.Color(0.34, 0.58, 1.2), glow: new THREE.Color(0.2, 0.55, 1), eye: new THREE.Color(0.55, 0.9, 1), blade: new THREE.Color(0.32, 0.5, 1) },
  { col: new THREE.Color(1.15, 0.53, 0.96), glow: new THREE.Color(1, 0.37, 0.76), eye: new THREE.Color(1, 0.7, 0.86), blade: new THREE.Color(0.96, 0.46, 0.82) },
];
const _c = new THREE.Color(), _g = new THREE.Color(), _e = new THREE.Color(), _b = new THREE.Color();
const STALKER: Spec = {
  name: 'Reaper', seed: 261, M: STK_M, glow: 0xffffff, eye: 0xffffff, light: 0xff72c6, splat: 0x3d082a, size: 0.17,
  // a naga: the torso reared nearly upright on a snake's body that slithers along the road on its belly
  segs: [
    { name: 'head', kind: 'head', L: 0.1, W: 0.065, Ht: 0.05, Hb: 0.04, lift: 0.56, pitch: -0.3, pod: { nose: 0.55 } },
    { name: 'neck', kind: 'neck', L: 0.05, W: 0.035, Ht: 0.03, Hb: 0.03, lift: 0.53, step: 0.04 },
    { name: 'prothorax', kind: 'thorax', L: 0.14, W: 0.07, Ht: 0.05, Hb: 0.045, lift: 0.46, pitch: 1.25, step: 0.035, pod: { keel: 0.012 } },
    { name: 'mesothorax', kind: 'thorax', L: 0.14, W: 0.08, Ht: 0.06, Hb: 0.05, lift: 0.34, pitch: 1.15, step: 0.04, dorsal: true },
    { name: 'metathorax', kind: 'thorax', L: 0.13, W: 0.085, Ht: 0.065, Hb: 0.055, lift: 0.22, pitch: 0.95, step: 0.06 },
    { name: 'abdomen', kind: 'abdomen', L: 0.15, W: 0.09, Ht: 0.06, Hb: 0.05, lift: 0.1, pitch: 0.5, step: 0.1, pod: { keel: 0.01, rim: 0.04 } },
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i): SegSpec => { const W = 0.085 - i * 0.0062, Hb = 0.042 - i * 0.003; return { name: `tail ${i + 1}`, kind: 'tail', L: 0.1 - i * 0.004, W, Ht: 0.045 - i * 0.0032, Hb, lift: Hb * 0.92, spines: i % 3 === 0 && i < 7 ? 1 : 0, pod: { keel: 0.008, rim: 0.06, sq: 0.8 } }; }),
    { name: 'tail tip', kind: 'tail', L: 0.1, W: 0.016, Ht: 0.014, Hb: 0.012, lift: 0.013, pod: { nose: 0.8, tail: 0.1 } },
  ],
  gap: 0.9,
  legs: [],
  leg: { coxa: 0.04, femur: 0.1, foot: 0.1, w: 0.02, foot3: 'scythe' },
  gait: { kind: 'tripod', stride: 0.3, duty: 0.55, lift: 0, speed: 0.26 },
  slither: { from: 5, amp: 0.07, len: 0.75, ramp: 4 },
  // two pairs of long scythed mantis arms: the upper pair high on the chest, the lower pair below, striking in turn
  arms: [
    { seg: 2, at: [0.04, 0.0, -0.03], upper: 0.2, blade: 0.3, w: 0.02, period: 2.3 },
    { seg: 3, at: [0.05, 0.0, -0.02], upper: 0.18, blade: 0.27, w: 0.019, period: 2.3, lag: 0.6 },
  ],
  wave: 0.25,
  head(g, mesh, M) {
    // a narrow wedge head with swept-back blades and three glowing pits a side
    for (const s of [-1, 1]) spike(g, mesh, M, 0.01, 0.1, 1.4, 0.3, [s * 0.03, 0.035, 0.0], [-1.95, 0, -s * 0.35]);
    eyes(g, mesh, M, [0.026, 0.02, -0.045], 0.005, 3, [0.009, -0.004, 0.014]);
    for (const s of [-1, 1]) spike(g, mesh, M, 0.006, 0.04, -0.8, 0.5, [s * 0.014, -0.025, -0.05], [-1.4, 0, s * 0.3]);
  },
  decorate(i, d, g, mesh, M) {
    if (d.name !== 'prothorax') return;
    // a hood flaring behind the head, ribbed, as a cobra's
    for (const s of [-1, 1]) { const h = mesh(podGeo({ L: 0.15, W: 0.05, Ht: 0.008, Hb: 0.006, keel: 0, rim: 0.1, seed: 271 + s, nose: 0.6, tail: 0.7, sq: 0.9 }, 36, 14), M.membrane, g, s * 0.055, 0.02, -0.01); h.rotation.set(0, 0, -s * 0.35); }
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
const TYR_M = broodMaterials({ dark: 0x431334, light: 0xc464aa, vein: 0x140411, glow: [255, 128, 202], membrane: 0x431132, memGlow: 0xe24cac, blade: 0x320d27, bladeGlow: 0x470b32, eye: 0xffc6e8, ichor: 0xa82c7e, ichorGlow: 0x860a5c }, 281);
const TYRANT: Spec = {
  name: 'Broodmother', seed: 281, M: TYR_M, glow: 0xff61c8, eye: 0xffc6e8, light: 0xff50ca, splat: 0x470830, size: 0.42,
  // towering: a broad, deep body carried high on long legs planted close in beneath it, few plates, a short tail
  segs: [
    { name: 'head', kind: 'head', L: 0.3, W: 0.25, Ht: 0.17, Hb: 0.13, lift: 0.98, pitch: -0.18 },
    { name: 'neck', kind: 'neck', L: 0.12, W: 0.17, Ht: 0.12, Hb: 0.1, lift: 0.97 },
    { name: 'prothorax', kind: 'thorax', L: 0.32, W: 0.42, Ht: 0.25, Hb: 0.19, lift: 0.94, pitch: 0.14, spines: 1, dorsal: true },
    { name: 'thorax', kind: 'thorax', L: 0.36, W: 0.5, Ht: 0.3, Hb: 0.22, lift: 0.9, spines: 1, dorsal: true },
    { name: 'abdomen', kind: 'abdomen', L: 0.44, W: 0.46, Ht: 0.3, Hb: 0.25, lift: 0.86, pitch: -0.12, dorsal: true, pod: { rim: 0.06, keel: 0.03 } },
    { name: 'tail', kind: 'tail', L: 0.2, W: 0.2, Ht: 0.13, Hb: 0.11, lift: 0.72, pitch: -0.45, spines: 1, pod: { keel: 0.02, rim: 0.08 } },
    { name: 'stinger', kind: 'tail', L: 0.18, W: 0.06, Ht: 0.05, Hb: 0.04, lift: 0.6, pitch: -0.7, pod: { nose: 0.7, tail: 0.08 } },
  ],
  gap: 0.78,
  legs: [{ seg: 2, fwd: -0.12, lat: 0.34 }, { seg: 3, fwd: 0.0, lat: 0.38 }, { seg: 4, fwd: 0.1, lat: 0.36 }],
  leg: { coxa: 0.1, femur: 0.42, foot: 0.5, w: 0.09, foot3: 'claw', footW: 0.85, pole: [1, 0.15], spur: 0.1 },
  gait: { kind: 'tripod', stride: 0.42, duty: 0.62, lift: 0.14, speed: 0.13 },
  arms: { seg: 2, at: [0.27, 0.04, -0.08], upper: 0.52, blade: 0.82, w: 0.06, period: 2.8 },
  mandibles: { len: 0.24, w: 0.034, at: [0.085, -0.07, -0.16] },
  wave: 0.5,
  head(g0, mesh, M) {
    const g = new THREE.Group(); g.scale.setScalar(1.2); g0.add(g);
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
  decorate(i, d, g, mesh, M) {
    if (d.name !== 'thorax' && d.name !== 'abdomen') return;
    // heavy shoulder and flank plates, so the broad body reads as armour rather than more segments
    for (const s of [-1, 1]) {
      const p = mesh(podGeo({ L: d.L * 0.8, W: d.W * 0.3, Ht: d.Ht * 0.3, Hb: d.Ht * 0.1, keel: 0.01, rim: 0.12, seed: 297 + i * 2 + s, sq: 0.8, nose: 0.8 }, 40, 16), M.plate, g, s * d.W * 0.78, d.Ht * 0.45, 0);
      p.rotation.z = -s * 0.55;
      for (let k = 0; k < 2; k++) spike(g, mesh, M, d.W * 0.05, d.W * 0.24, 1, 0.3, [s * d.W * 0.95, d.Ht * 0.6, (k - 0.5) * d.L * 0.4], [-0.5, 0, -s * 0.9]);
    }
  },
};

// ---------- Stormcrown (blue): the Gliders' queen ----------
// the Hive Tyrant's towering body in the Gliders' gunmetal and blue light, with two great bat wings it never flies on:
// they stay mantled over its back like a cloak, flexing and half-flaring in threat. It walks the road like any
// ground alien (so every tower can hit it); the wings are look and menace, not flight
const STO_B = broodMaterials({ dark: 0x0c1626, light: 0x46628a, vein: 0x04070e, glow: [80, 170, 255], membrane: 0x0a1630, memGlow: 0x2a7aff, blade: 0x0a1222, bladeGlow: 0x08203e, eye: 0x9fe8ff, ichor: 0x1a4aa0, ichorGlow: 0x0a2c88 }, 351);
const STO_M: Mats = { ...STO_B };
const STORM_WING = (() => {
  const VEIN = paint(256, 256, (x, y) => { const c = worley(x / 26, y / 26, 352), k = smooth(0.035, 0.0, c.f2 - c.f1) * (0.4 + fbm(x / 8, y / 8, 353) * 0.6); return [40 * k, 130 * k, 255 * Math.min(1, k * 1.2)]; }); // fine veins
  VEIN.wrapS = VEIN.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshStandardMaterial({ color: 0x0c1424, roughness: 0.55, metalness: 0.2, emissive: new THREE.Color(0.35, 0.7, 1.6), emissiveMap: VEIN, side: THREE.DoubleSide });
})();
const _ra = new THREE.Vector3(), _rq = new THREE.Quaternion();
/** a tapered bone from a to b */
function rod(g: THREE.Object3D, mesh: Mesher, m: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) {
  const o = mesh(new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), 10), m, g, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  o.quaternion.copy(_rq.setFromUnitVectors(V(0, 1, 0), _ra.subVectors(b, a).normalize())); return o;
}
/** wing membrane: a fan from the wrist through the finger tips to the body, each trailing edge scalloped between tips */
function membraneGeo(wr: THREE.Vector3, tips: THREE.Vector3[]): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], put = (p: THREE.Vector3) => { pos.push(p.x, p.y, p.z); uv.push(p.z * 2, p.y * 2); };
  for (let i = 0; i + 1 < tips.length; i++) {
    const a = tips[i], b = tips[i + 1], m = a.clone().lerp(b, 0.5).lerp(wr, 0.28);
    for (const [p, q] of [[a, m], [m, b]]) { put(wr); put(p); put(q); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
}
const STORM: Spec = {
  ...TYRANT, name: 'Stormcrown', seed: 351, M: STO_M, glow: 0x3a90ff, eye: 0x9fe8ff, light: 0x3a8cff, splat: 0x0a1c48,
  decorate(i, d, g, mesh, M) {
    TYRANT.decorate!(i, d, g, mesh, M);
    if (d.name !== 'prothorax') return;
    for (const s of [-1, 1]) {
      // pivot at the shoulder; the arm rises high over the back, the forearm folds down and back, and four long fingers
      // sweep back along the flank to the tail with the membrane furled between them
      const w = new THREE.Group(); w.name = 'wing'; w.userData.side = s; w.position.set(s * d.W * 0.42, d.Ht * 0.7, d.L * 0.1); g.add(w);
      const S = V(0, 0, 0), E = V(s * 0.1, 0.62, 0.02), W = V(s * 0.18, 0.46, 0.46);
      const tips = [V(s * 0.03, 0.34, 0.6), V(s * 0.12, 0.5, 1.25), V(s * 0.3, 0.3, 1.5), V(s * 0.44, 0.0, 1.35), V(s * 0.46, -0.24, 0.95)];
      rod(w, mesh, M.plate, S, E, 0.05, 0.036); rod(w, mesh, M.plate, E, W, 0.036, 0.026);
      mesh(new THREE.SphereGeometry(0.04, 12, 10), M.plate, w, E.x, E.y, E.z);
      spike(w, mesh, M, 0.02, 0.16, 1.4, 0.3, [E.x, E.y + 0.02, E.z], [-0.4, 0, -s * 0.3]); // the thumb claw on the elbow, high over the back
      for (let k = 1; k < tips.length; k++) rod(w, mesh, M.blade, W, tips[k], 0.02, 0.006);
      const mem = mesh(membraneGeo(W, tips), STORM_WING, w); mem.castShadow = true;
      // a second, inner sheet from the shoulder to the wrist and the first finger (the propatagium)
      mesh(membraneGeo(E, [S, W, tips[0]]), STORM_WING, w);
    }
  },
  fx({ segs }) {
    const wings: THREE.Object3D[] = []; for (const g of segs) g.traverse((o) => { if (o.name === 'wing') wings.push(o); });
    return { update(t, _dt, life) {
      // breathing, and every few seconds a half-flare: the wings lift and swing out, then settle back into the cloak
      const c = (t % 5.5) / 5.5, flare = c < 0.15 ? Math.sin((c / 0.15) * Math.PI * 0.5) : c < 0.4 ? 1 - smooth(0.15, 0.4, c) : 0, br = 0.04 * Math.sin(t * 1.7);
      for (const w of wings) { const s = w.userData.side as number; w.rotation.set((-0.15 * flare + br) * life, s * 0.35 * flare * life, s * (-0.55 * flare - br) * life); }
    } };
  },
};

// ---------- Emberglut (red): a giant slug of cooling lava ----------
// one long, heavy body (its segments overlap deeply, so it reads as a single hull) under big basalt plates, split by a
// few deep fissures that glow and pulse while the rest of the seams have cooled dark; a hood over the head, ember-tipped
// eye stalks, a glowing mouth slit, and a molten foot of lava floes spreading where it meets the ground. A slow
// peristaltic wave rolls back along it as it glides, and it drips ooze that pools and cools behind it.
const MOL_B = broodMaterials({ dark: 0x1a0a06, light: 0x4a2418, vein: 0x0a0402, glow: [255, 110, 30], membrane: 0x3a1006, memGlow: 0xff5a10, blade: 0x120806, bladeGlow: 0x2a0802, eye: 0xffc060, ichor: 0xff6a18, ichorGlow: 0xff4a08 }, 311);
const MOL_M: Mats = { ...MOL_B };
/** Voronoi plates for the crust, laid out on a pod's (around, along) UVs: about 8 plates round the body and 4 along a
 *  segment, so on the hull they come out roughly square. `hot` marks the few fissures that glow (the rest cooled). */
const crustCell = (x: number, y: number) => {
  const wx = x + (fbm(x / 40, y / 40, 317) - 0.5) * 28, wy = y + (fbm(x / 40 + 7, y / 40, 318) - 0.5) * 28; // warped: no two plates alike
  const c = worley(wx / 60, wy / 66, 312), e = c.f2 - c.f1, hot = smooth(0.48, 0.7, fbm(x / 150, y / 110, 315));
  return { c, e, hot };
};
{
  const W = 512, H = 256, sx = 1, sy = 1;
  const CRUST = paint(W, H, (px, py) => {
    const x = px * sx, y = py * sy, { c, e, hot } = crustCell(x, y), n = fbm(x / 12, y / 12, 313);
    // dark basalt, each plate its own shade, paler and ashen toward its cooled edges, reddened beside a hot fissure
    let r = 50 + c.id * 18, g = 38 + c.id * 12, b = 34 + c.id * 10; const k = 0.7 + n * 0.5, ash = smooth(0.22, 0.04, e) * (1 - hot) * 0.5;
    r = (r + ash * 40) * k; g = (g + ash * 34) * k; b = (b + ash * 30) * k;
    const heat = smooth(0.2, 0.02, e) * hot; r += heat * 70; g += heat * 10;
    const groove = smooth(0.03, 0, e) * (1 - hot); return [r * (1 - groove * 0.7), g * (1 - groove * 0.7), b * (1 - groove * 0.7)];
  });
  const CRACK = paint(W, H, (px, py) => {
    const x = px * sx, y = py * sy, { e, hot } = crustCell(x, y), f = fbm(x / 6, y / 6, 314);
    // a thin white-hot core in the hot fissures, a wider red halo bleeding into the plates beside them
    const core = smooth(0.045, 0.0, e) * hot * (0.7 + f * 0.6), halo = smooth(0.16, 0.0, e) * hot * 0.35;
    return [255 * Math.min(1, core * 1.3 + halo), 255 * Math.min(1, core * 0.55 + halo * 0.25), 255 * core * 0.12];
  });
  const BUMP = paint(W, H, (px, py) => { const { e } = crustCell(px * sx, py * sy), k = smooth(0, 0.14, e) * 0.8 + fbm(px * sx / 5, py * sy / 5, 316) * 0.2; return [255 * k, 255 * k, 255 * k]; }, false);
  MOL_M.shell = new THREE.MeshStandardMaterial({ map: CRUST, emissiveMap: CRACK, emissive: new THREE.Color(1.6, 0.55, 0.12), roughness: 0.9, bumpMap: BUMP, bumpScale: 3 });
  MOL_M.plate = new THREE.MeshStandardMaterial({ map: CRUST, emissiveMap: CRACK, emissive: new THREE.Color(1.2, 0.4, 0.08), roughness: 0.92, bumpMap: BUMP, bumpScale: 3 });
  // the folds between plates (hidden inside the hull now) and the feelers: crust too
  MOL_M.membrane = new THREE.MeshStandardMaterial({ map: CRUST, emissiveMap: CRACK, emissive: new THREE.Color(1.0, 0.3, 0.05), roughness: 0.85 });
  MOL_M.leg = MOL_M.membrane;
}
/** the molten stuff itself: vents, mouth and the drips */
const MOLTEN_GLOW = new THREE.MeshStandardMaterial({ color: 0x401002, emissive: new THREE.Color(0.85, 0.17, 0.015), roughness: 0.2 });
/** the molten foot: dark floes of crust drifting on bright lava, the lava showing more toward the rim */
const LAVA_FOOT = (() => {
  const W = 256, s = 1;
  const F = (x: number, y: number) => { const c = worley(x / 18, y / 26, 318); return smooth(0.02, 0.12, c.f2 - c.f1) * (0.55 + c.id * 0.45); };
  const col = paint(W, W, (px, py) => { const k = F(px * s, py * s); return [60 - k * 40, 18 - k * 12, 6 - k * 4]; });
  const em = paint(W, W, (px, py) => { const x = px * s, y = py * s, k = 1 - F(x, y), f = 0.6 + fbm(x / 10, y / 10, 319) * 0.6; return [255 * Math.min(1, k * f), 120 * k * f, 20 * k * f]; });
  return new THREE.MeshStandardMaterial({ map: col, emissiveMap: em, emissive: new THREE.Color(1.0, 0.42, 0.1), roughness: 0.35 });
})();
/** the ember eyes: small, hot, with a dark collar under each */
const EMBER_EYE = new THREE.MeshStandardMaterial({ color: 0x2a0a02, emissive: new THREE.Color(0.95, 0.22, 0.02), roughness: 0.3 });
/** the blowholes on the hump: a deep red glow, not a bright spot */
const VENT = new THREE.MeshStandardMaterial({ color: 0x200500, emissive: new THREE.Color(0.5, 0.08, 0.0), roughness: 0.4 });
const MOLTEN: Spec = {
  name: 'Emberglut', seed: 311, M: MOL_M, glow: 0xff6010, eye: 0xffc060, light: 0xff5010, splat: 0x3a0a02, size: 0.42, gap: 0.6,
  // every segment's hull is a long ellipsoid about twice its length, so neighbours overlap deeply and the hull's
  // outline barely dips between them: the plates read as one body; the cross-sections step down gently from the mantle hump to the tail
  segs: [
    { name: 'head', kind: 'head', L: 0.405, W: 0.3, Ht: 0.19, Hb: 0.095, lift: 0.101, pitch: 0.04, pod: { L: 0.62, nose: 0.75, k: 2.2, kBack: 2, keel: 0, rim: 0, sq: 0.82 } },
    { name: 'mantle', kind: 'thorax', L: 0.567, W: 0.45, Ht: 0.43, Hb: 0.108, lift: 0.108, pod: { L: 1.1, k: 2, kBack: 2, nose: 1, tail: 1, keel: 0, rim: 0, flare: 0.02, sq: 0.8 } },
    { name: 'body 1', kind: 'abdomen', L: 0.54, W: 0.46, Ht: 0.38, Hb: 0.108, lift: 0.108, pod: { L: 1.08, k: 2, kBack: 2, nose: 1, tail: 1, keel: 0, rim: 0, sq: 0.8 } },
    { name: 'body 2', kind: 'abdomen', L: 0.486, W: 0.41, Ht: 0.3, Hb: 0.101, lift: 0.101, pod: { L: 0.98, k: 2, kBack: 2, nose: 1, tail: 1, keel: 0, rim: 0, sq: 0.8 } },
    { name: 'body 3', kind: 'abdomen', L: 0.432, W: 0.34, Ht: 0.22, Hb: 0.088, lift: 0.088, pod: { L: 0.88, k: 3, kBack: 1.8, nose: 1, tail: 0.8, keel: 0, rim: 0, sq: 0.82 } },
    { name: 'tail', kind: 'tail', L: 0.432, W: 0.24, Ht: 0.13, Hb: 0.068, lift: 0.068, pod: { L: 0.8, k: 2, nose: 1, tail: 0.2, keel: 0, rim: 0, sq: 0.85 } },
  ],
  legs: [],
  leg: { coxa: 0.04, femur: 0.1, foot: 0.1, w: 0.02, foot3: 'stub' },
  gait: { kind: 'wave', stride: 0.3, duty: 0.5, lift: 0, speed: 0.08 },
  wave: 0.2,
  head(g0, mesh, M) {
    const g = new THREE.Group(); g.scale.setScalar(1.35); g0.add(g);
    // the hood: a broad crust shield over the brow, flaring past the head's sides like a slug's mantle
    mesh(podGeo({ L: 0.3, W: 0.25, Ht: 0.085, Hb: 0.015, seed: 341, k: 2.2, kBack: 3, nose: 0.8, sq: 0.8, rim: 0.06 }, 48, 16), M.plate, g, 0, 0.075, 0.03);
    // two eye stalks rising through the hood's front, ember bulbs on dark collars, and short feelers at the mouth
    for (const s of [-1, 1]) {
      const c = new THREE.CatmullRomCurve3([V(s * 0.06, 0.1, -0.07), V(s * 0.085, 0.19, -0.11), V(s * 0.1, 0.27, -0.1)]);
      mesh(new THREE.TubeGeometry(c, 16, 0.014, 8), M.plate, g);
      mesh(new THREE.TorusGeometry(0.019, 0.007, 8, 16), M.plate, g, s * 0.1, 0.27, -0.1).rotation.x = Math.PI / 2;
      const bulb = mesh(new THREE.SphereGeometry(0.019, 14, 10), EMBER_EYE, g, s * 0.1, 0.283, -0.1); bulb.castShadow = false;
      mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(s * 0.07, -0.02, -0.15), V(s * 0.12, -0.02, -0.21), V(s * 0.14, -0.05, -0.25)]), 12, 0.011, 8), M.plate, g);
    }
    // the mouth: a wide glowing slit under the nose, between two heavy crust lips
    const mouth = mesh(new THREE.SphereGeometry(1, 20, 10), MOLTEN_GLOW, g, 0, -0.045, -0.17); mouth.scale.set(0.09, 0.012, 0.035); mouth.castShadow = false;
    for (const s of [-1, 1]) { const lip = mesh(new THREE.SphereGeometry(1, 16, 8), M.plate, g, 0, -0.045 + s * 0.018, -0.165); lip.scale.set(0.1, 0.014, 0.04); }
  },
  decorate(i, d, g, mesh, M) {
    if (d.kind === 'head') return;
    // the molten foot: a low sheet of lava floes under the whole hull, showing as a glowing rim past its sides
    const L = (d.pod?.L ?? d.L * 1.3) * 1.02;
    const foot = mesh(podGeo({ L, W: d.W * 1.12, Ht: 0.022, Hb: 0.01, seed: 320 + i, k: 3, kBack: 3, nose: 1, tail: d.kind === 'tail' ? 0.3 : 1, sq: 0.9, lumps: 0.4 }, 40, 10), LAVA_FOOT, g, 0, -d.Hb * 0.75, 0); foot.castShadow = false;
    // a glowing blowhole on the hump
    if (i === 1 || i === 2) { const v = mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.035, 16), VENT, g, 0, d.Ht * 0.97, d.L * 0.05); v.castShadow = false; }
  },
  fx({ segs, env, M }) {
    // molten ooze: drops swell on the flanks, stretch, fall and spread into puddles that cool and shrink away
    const root = new THREE.Group(), geo = new THREE.SphereGeometry(1, 12, 8), N = 22, R = rng(317);
    const drops = Array.from({ length: N }, (_, k) => { const m = new THREE.Mesh(geo, MOLTEN_GLOW); m.castShadow = false; root.add(m); return { m, st: 0, t: -k * 0.35, seg: 1, at: V(0, 0, 0), p: V(0, 0, 0), vy: 0, r: 0.02 }; });
    const SEG = [1, 2, 3, 4];
    return { root, update(t, dt, life, walk) {
      // peristalsis: a slow swell rolling back along the hull (absolute scale, so nothing compounds), and the fissures
      // breathing brighter as it passes (the rig set their base glow this frame)
      const w = (walk ? 1 : 0.4) * life;
      segs.forEach((g, i) => { if (i === 0) return; const q = Math.sin(t * 2.2 - i * 0.95) * w; g.scale.set(1 + 0.035 * q, 1 + 0.07 * q, 1 - 0.02 * q); });
      const pulse = 0.8 + 0.35 * Math.max(0, Math.sin(t * 2.2 - 1.9));
      for (const m of [M.shell, M.plate]) m.emissiveIntensity *= pulse;
      for (const d of drops) {
        d.t += dt;
        if (d.st === 0) { // pick a spot low on a flank
          if (d.t < 0) { d.m.visible = false; continue; }
          d.seg = SEG[Math.floor(R() * SEG.length)]; const sp = MOLTEN.segs[d.seg], s = R() < 0.5 ? -1 : 1, z = (R() - 0.5) * sp.L * 0.8;
          d.at.set(s * sp.W * (0.85 + R() * 0.15), -sp.Hb * 0.2 + R() * sp.Ht * 0.3, z); d.r = 0.03 + R() * 0.025; d.st = 1; d.t = 0;
        }
        if (d.st === 1) { // swelling and stretching where it hangs
          const k = Math.min(1, d.t / 0.9); d.p.copy(d.at); segs[d.seg].localToWorld(d.p).multiplyScalar(1 / (env.unit ?? 1)); d.p.y -= d.r * k * 1.2;
          d.m.position.copy(d.p); d.m.scale.set(d.r * (0.4 + 0.6 * k), d.r * (0.6 + 1.4 * k), d.r * (0.4 + 0.6 * k)); d.m.visible = life > 0.05;
          if (k >= 1) { d.st = 2; d.vy = 0; d.t = 0; }
        } else if (d.st === 2) { // falling
          d.vy -= 6.5 * dt; d.p.y += d.vy * dt; d.m.position.copy(d.p); d.m.scale.set(d.r * 0.8, d.r * 2, d.r * 0.8);
          const gy = env.ground(d.p.x, d.p.z); if (d.p.y <= gy) { d.p.y = gy + 0.004; d.st = 3; d.t = 0; }
        } else if (d.st === 3) { // a puddle: spreads, then cools and shrinks
          const k = d.t / 2.2, w = d.r * (1.5 + 1.5 * Math.min(1, d.t * 4)) * (1 - smooth(0.5, 1, k)); d.m.position.copy(d.p); d.m.scale.set(w, d.r * 0.25, w);
          if (k >= 1) { d.st = 0; d.t = -R() * 0.6; d.m.visible = false; }
        }
      }
    } };
  },
};

// ---------- Maw Wyrm (Hive Tyrant, prism brood): the giant stalker ----------
// a vast worm reared high, its body tapering smoothly up the neck into the head, which is simply the body's open end:
// five armoured jaw petals that flower open round a round maw lined with needle teeth in counter-rotating rings,
// like a lamprey's; its colours shift between the broods as the Stalker's do
const HYD_M = broodMaterials({ dark: 0x3c3c3c, light: 0xb4b4b4, vein: 0x141414, glow: [255, 255, 255], membrane: 0x303030, memGlow: 0xffffff, blade: 0x2a2a2a, bladeGlow: 0x202020, eye: 0xffffff, ichor: 0x6f1b5e, ichorGlow: 0x540a41 }, 331);
/** a round maw facing −Z at the body's open end: a deep glowing throat, two rings of needle teeth pointing inward
 *  (spinning against each other, see fx), and `n` jaw petals hinged round the rim that open and close */
function maw(g: THREE.Object3D, mesh: Mesher, M: Mats, r: number, z: number, n = 5) {
  const m = new THREE.Group(); m.name = 'maw'; m.position.z = z; g.add(m);
  const throat = mesh(new THREE.CylinderGeometry(r * 1.02, r * 0.3, r * 1.0, 28, 1, true), M.membrane, m, 0, 0, r * 0.5); throat.rotation.x = Math.PI / 2; throat.castShadow = false;
  const core = mesh(new THREE.CircleGeometry(r * 0.32, 20), M.eyeGlow, m, 0, 0, r * 0.95); core.castShadow = false;
  // gum ring: a thin fleshy collar the petals hinge from, flush with the body
  mesh(new THREE.TorusGeometry(r * 1.02, r * 0.1, 10, 36), M.membrane, m);
  ([[r * 0.9, 16, 0.42, 'teethA', 0], [r * 0.66, 13, 0.36, 'teethB', r * 0.3], [r * 0.45, 10, 0.3, 'teethA2', r * 0.6]] as const).forEach(([rr, k, len, name, dz]) => {
    const ring = new THREE.Group(); ring.name = name; ring.position.z = dz; m.add(ring);
    const tooth = new THREE.ConeGeometry(r * 0.055, r * len, 6);
    for (let q = 0; q < k; q++) { const a = (q / k) * Math.PI * 2, o = mesh(tooth, M.blade, ring, Math.cos(a) * rr, Math.sin(a) * rr, 0); o.rotation.set(0, 0, a + Math.PI / 2); o.rotateX(-0.6); }
  });
  for (let q = 0; q < n; q++) {
    const a = (q / n) * Math.PI * 2 + Math.PI / 2, outer = new THREE.Group(); outer.position.set(Math.cos(a) * r * 1.0, Math.sin(a) * r * 1.0, 0); outer.rotation.z = a - Math.PI / 2; m.add(outer);
    const hinge = new THREE.Group(); hinge.name = 'petal'; outer.add(hinge);
    const w = r * 0.72, l = r * 1.25;
    const p = mesh(scaleGeo(w, l, w * 0.22), M.plate, hinge); p.rotation.y = Math.PI; // runs forward (−Z), dorsal side outward
    const inner = mesh(scaleGeo(w * 0.86, l * 0.92, w * 0.08), M.membrane, hinge, 0, -r * 0.03, 0); inner.rotation.set(0, Math.PI, Math.PI); // fleshy lining
    for (let t = 0; t < 3; t++) { const c = mesh(new THREE.ConeGeometry(r * 0.04, r * 0.22, 6), M.blade, hinge, (t - 1) * w * 0.45, -r * 0.05, -l * (0.45 + 0.15 * (t % 2))); c.rotation.x = Math.PI; } // hooks lining each petal
  }
  return m;
}
const HYDRA: Spec = {
  name: 'Maw Wyrm', seed: 331, M: HYD_M, glow: 0xffffff, eye: 0xffffff, light: 0xff72c6, splat: 0x3d082a, size: 0.45,
  segs: [
    // the head continues the neck's taper (no bulb): the maw is the body's open front end
    { name: 'head', kind: 'head', L: 0.24, W: 0.21, Ht: 0.2, Hb: 0.2, lift: 1.02, pitch: 0.25, pod: { nose: 1, tail: 0.6, sq: 0.95, keel: 0.015 } },
    { name: 'neck', kind: 'neck', L: 0.22, W: 0.2, Ht: 0.19, Hb: 0.19, lift: 0.9, pitch: 0.55, step: 0.14, pod: { keel: 0.015, rim: 0.04 } },
    { name: 'throat', kind: 'thorax', L: 0.28, W: 0.22, Ht: 0.2, Hb: 0.19, lift: 0.74, pitch: 0.85, step: 0.12, pod: { keel: 0.02, rim: 0.05 } },
    { name: 'chest', kind: 'thorax', L: 0.32, W: 0.26, Ht: 0.21, Hb: 0.2, lift: 0.54, pitch: 0.85, step: 0.13, dorsal: true, pod: { keel: 0.03, rim: 0.06 } },
    { name: 'torso', kind: 'thorax', L: 0.36, W: 0.3, Ht: 0.22, Hb: 0.2, lift: 0.32, pitch: 0.55, step: 0.2, spines: 1, pod: { keel: 0.03, rim: 0.06 } },
    { name: 'coil', kind: 'abdomen', L: 0.36, W: 0.32, Ht: 0.2, Hb: 0.17, lift: 0.17, pitch: 0.2, step: 0.28, pod: { keel: 0.02, rim: 0.05 } },
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i): SegSpec => { const W = 0.3 - i * 0.027, Hb = 0.155 - i * 0.013; return { name: `tail ${i + 1}`, kind: 'tail', L: 0.3 - i * 0.014, W, Ht: Hb * 1.2, Hb, lift: Hb * 0.92, spines: i % 3 === 0 ? 1 : 0, pod: { keel: 0.012, rim: 0.015, sq: 0.9, kBack: 3 } }; }),
    { name: 'tail tip', kind: 'tail', L: 0.26, W: 0.05, Ht: 0.04, Hb: 0.035, lift: 0.035, pod: { nose: 0.8, tail: 0.1 } },
  ],
  gap: 0.72,
  legs: [],
  leg: { coxa: 0.04, femur: 0.1, foot: 0.1, w: 0.02, foot3: 'scythe' },
  gait: { kind: 'tripod', stride: 0.6, duty: 0.55, lift: 0, speed: 0.14 },
  slither: { from: 6, amp: 0.2, len: 2.4, ramp: 4 },
  wave: 0.25,
  head(g, mesh, M) {
    maw(g, mesh, M, 0.12, -0.095);
    // a ring of glowing pits behind the jaws (it hunts by heat), small swept spines down the nape
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + 0.3, e = mesh(new THREE.SphereGeometry(0.009, 10, 8), M.eyeGlow, g, Math.cos(a) * 0.104, Math.sin(a) * 0.1, -0.06); e.castShadow = false; }
    for (let k = 0; k < 3; k++) spike(g, mesh, M, 0.012, 0.07 - k * 0.012, 1.2, 0.35, [0, 0.1, -0.02 + k * 0.07], [-2.3, 0, 0]);
  },
  tint: (t, M) => STALKER.tint!(t * 0.8 + 3, M),
  fx({ segs }) {
    // the tooth rings spin against each other; the jaw petals flower open and snap shut
    const maws: THREE.Object3D[] = [], petals: THREE.Object3D[] = [];
    for (const g of segs) g.traverse((o) => { if (o.name === 'maw') maws.push(o); if (o.name === 'petal') petals.push(o); });
    return { update(t, dt, life) {
      for (const m of maws) m.children.forEach((c) => { if (c.name === 'teethA' || c.name === 'teethA2') c.rotation.z += dt * 5 * life; if (c.name === 'teethB') c.rotation.z -= dt * 8 * life; });
      const c = (t % 3.2) / 3.2, open = c < 0.55 ? 0.15 + 0.75 * Math.sin((c / 0.55) * Math.PI * 0.5) : c < 0.62 ? 0.9 - ((c - 0.55) / 0.07) * 0.8 : 0.1 + 0.05 * (c - 0.62);
      petals.forEach((p, i) => { p.rotation.x = (open + 0.04 * Math.sin(t * 6 + i)) * life; });
    } };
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

export const SPECIES = { ram: RAM, bulwark: BULWARK, stalker: STALKER, tyrant: TYRANT, molten: MOLTEN, hydra: HYDRA, storm: STORM, skitter: SKITTER };
export type SpeciesId = keyof typeof SPECIES;
export const makeSpecies = (id: SpeciesId, env: AlienEnv, s: number) => new Insect(env, s, SPECIES[id]);
