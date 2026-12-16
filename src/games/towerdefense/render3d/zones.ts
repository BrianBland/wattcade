// Environment kits for the 3D maps, one per campaign zone (TdLevel.style), after the 2D game's ground kits
// (public/td/kits/<style>): each zone's ground colours and pattern (td-3d.ts paints them) and the props scattered over
// it, built in code.
//   outpost: dark cracked rock, a dirt road, scrap and cogs (the first kit)
//   scrapyard: riveted steel plates and grates, a grey grit road, scrap heaps, cable drums, gears, pipe bundles, a generator
//   badlands: tan cracked earth, a pale sand road, sandstone boulders, ore carts, timber frames, horned skulls, fossil slabs
//   volcanic: black basalt with glowing lava in its cracks, an ash road, basalt columns, burnt stumps, obsidian, steam vents
//   overgrown: mossy flagstones, a packed dirt road, mossy boulders, a broken arch, toppled columns, urns, roots
//   blight: grey ash, a pale road, purple veins everywhere, dead roots, skulls and jaws, blight sacs
import * as THREE from 'three';
import { fbm, hex, paint, V, stoneTex } from './util';

export type ZoneId = 'outpost' | 'scrapyard' | 'badlands' | 'volcanic' | 'overgrown' | 'blight';
export interface ZoneLighting {
  /** Renderer clear colour and distant horizon haze */
  haze: number;
  /** Hemisphere ambient sky/ground bounce and intensity */
  hemiSky: number; hemiGround: number; hemiInt: number;
  /** Key directional sun colour, intensity, and world position */
  sunColor: number; sunInt: number; sunPos: [number, number, number];
  /** ACES toneMappingExposure and RoomEnvironment IBL intensity */
  exposure: number; envInt: number;
  /** Bloom pass strength and threshold */
  bloomStrength: number; bloomThreshold: number;
}
export interface Zone {
  id: ZoneId;
  /** the ground between the roads: two shades, its cracks, and an accent (moss, lava, veins) */
  rockA: number; rockB: number; crack: number; accent: number; accentAmt: number;
  /** the pattern the ground is laid in */
  pattern: 'cracked' | 'plates' | 'earth' | 'basalt' | 'flags' | 'ash';
  /** the road: two dirt shades, its ruts and its gravel shoulders */
  dirtA: number; dirtB: number; rut: number; gravel: number;
  /** the cut edge's strata and the loose stones */
  strataA: number; strataB: number; stone: number;
  /** cave-side blight reaching further over the whole map (0..1) */
  blight: number;
  /** biome-specific sun, ambient bounce, haze, exposure and bloom */
  lighting: ZoneLighting;
}
const Z: Record<ZoneId, Zone> = {
  outpost: {
    id: 'outpost', rockA: 0x1b1a19, rockB: 0x46413b, crack: 0x0e0d0c, accent: 0x3a2b44, accentAmt: 0.55, pattern: 'cracked',
    dirtA: 0x6e5136, dirtB: 0xa98659, rut: 0x4f3a27, gravel: 0x7a7168, strataA: 0x3a332d, strataB: 0x6a5a48, stone: 0x4f4841, blight: 0,
    lighting: { haze: 0x10131c, hemiSky: 0x7286b4, hemiGround: 0x2e231a, hemiInt: 0.64, sunColor: 0xffbc82, sunInt: 2.35, sunPos: [-9, 9.5, -3.5], exposure: 0.96, envInt: 0.25, bloomStrength: 0.52, bloomThreshold: 1.25 },
  },
  scrapyard: {
    id: 'scrapyard', rockA: 0x2c2724, rockB: 0x5a4e44, crack: 0x100e0d, accent: 0x7a4a2c, accentAmt: 0.6, pattern: 'plates',
    dirtA: 0x4a4744, dirtB: 0x6f6a63, rut: 0x302d2a, gravel: 0x85796b, strataA: 0x33302c, strataB: 0x5c544b, stone: 0x5a534b, blight: 0,
    lighting: { haze: 0x1a1410, hemiSky: 0x9c8870, hemiGround: 0x30241b, hemiInt: 0.7, sunColor: 0xffc98c, sunInt: 2.45, sunPos: [-8, 10, -4], exposure: 0.98, envInt: 0.35, bloomStrength: 0.48, bloomThreshold: 1.3 },
  },
  badlands: {
    id: 'badlands', rockA: 0x8a6436, rockB: 0xc99b5e, crack: 0x4a3018, accent: 0xd9b27a, accentAmt: 0.4, pattern: 'earth',
    dirtA: 0xb59a74, dirtB: 0xe0caa0, rut: 0x8f7652, gravel: 0xa88d68, strataA: 0x7a5530, strataB: 0xc08a50, stone: 0x9c7a52, blight: 0,
    lighting: { haze: 0x2c1d13, hemiSky: 0xbcd0e4, hemiGround: 0x6e4928, hemiInt: 0.78, sunColor: 0xffe2b0, sunInt: 2.7, sunPos: [-7, 11.5, -3], exposure: 1.0, envInt: 0.28, bloomStrength: 0.42, bloomThreshold: 1.5 },
  },
  volcanic: {
    id: 'volcanic', rockA: 0x0d0d0e, rockB: 0x262524, crack: 0x050505, accent: 0xff6a18, accentAmt: 1, pattern: 'basalt',
    dirtA: 0x3e3c3a, dirtB: 0x6a6662, rut: 0x262422, gravel: 0x4d4844, strataA: 0x1e1c1b, strataB: 0x3d3632, stone: 0x2a2826, blight: 0,
    lighting: { haze: 0x180b08, hemiSky: 0x625066, hemiGround: 0x64240b, hemiInt: 0.7, sunColor: 0xff9858, sunInt: 2.2, sunPos: [-10, 9.2, -4], exposure: 0.96, envInt: 0.23, bloomStrength: 0.58, bloomThreshold: 1.2 },
  },
  overgrown: {
    id: 'overgrown', rockA: 0x4a4a42, rockB: 0x7a796c, crack: 0x1d2214, accent: 0x4d6b23, accentAmt: 0.8, pattern: 'flags',
    dirtA: 0x7d6a4a, dirtB: 0xb39e74, rut: 0x5a4a33, gravel: 0x7f7a66, strataA: 0x3f3a2c, strataB: 0x6a6450, stone: 0x6c6a5c, blight: 0,
    lighting: { haze: 0x111c17, hemiSky: 0x8bb8a8, hemiGround: 0x2f3a20, hemiInt: 0.76, sunColor: 0xffe8b4, sunInt: 2.55, sunPos: [-8, 11, -3.5], exposure: 0.98, envInt: 0.26, bloomStrength: 0.46, bloomThreshold: 1.35 },
  },
  blight: {
    id: 'blight', rockA: 0x3e3c3d, rockB: 0x6c696a, crack: 0x1b181c, accent: 0xb05ce8, accentAmt: 0.6, pattern: 'ash',
    dirtA: 0x8e8a86, dirtB: 0xc4bfb8, rut: 0x6a6662, gravel: 0x8a8584, strataA: 0x2f2a30, strataB: 0x5a5058, stone: 0x5a5658, blight: 0.55,
    lighting: { haze: 0x150e1d, hemiSky: 0x846ea4, hemiGround: 0x2c1932, hemiInt: 0.68, sunColor: 0xdec9ee, sunInt: 2.25, sunPos: [-9, 10, -4], exposure: 0.98, envInt: 0.25, bloomStrength: 0.54, bloomThreshold: 1.25 },
  },
};
export const zoneOf = (style: string | undefined): Zone => Z[(style as ZoneId)] ?? Z.outpost;

// ---------- materials (one set per zone, shared by its props) ----------
const tex = (base: number, seed: number, grain = 0.45) => {
  const B = hex(base);
  return paint(128, 128, (x, y) => { const k = 0.72 + fbm(x / 18, y / 18, seed) * grain + (fbm(x / 4, y / 4, seed + 1) - 0.5) * 0.15; return [B[0] * k, B[1] * k, B[2] * k]; });
};
const std = (base: number, seed: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o, map: o.map ?? tex(base, seed) });
let MATS: ReturnType<typeof makeMats> | null = null;
function makeMats() {
  return {
    rust: std(0x7a4a2c, 201, { metalness: 0.4, roughness: 0.75 }),
    steel: std(0x5f5b55, 202, { metalness: 0.75, roughness: 0.5 }),
    paint: std(0x5b6a3a, 203, { metalness: 0.3, roughness: 0.6 }),
    copper: std(0xb06a3e, 204, { metalness: 0.85, roughness: 0.35 }),
    wood: std(0x6e4e30, 205),
    darkWood: std(0x3a2a1c, 206),
    sandstone: std(0xb48a58, 207, { map: stoneTex(0xb48a58, 207, 4, 128), flatShading: true, roughness: 0.95 }),
    bone: std(0xd9ccb0, 208, { roughness: 0.6 }),
    ore: std(0x6a5a4a, 209, { map: stoneTex(0x6a5a4a, 209, 4, 128), flatShading: true }),
    basalt: std(0x262423, 210, { map: stoneTex(0x262423, 210, 4, 128), flatShading: true, roughness: 0.9 }),
    char: std(0x1a1512, 211, { roughness: 0.95 }),
    obsidian: new THREE.MeshPhysicalMaterial({ color: 0x0c0a12, roughness: 0.08, metalness: 0.1, clearcoat: 1, flatShading: true }),
    ember: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.1, 0.25) }),
    vent: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 0.38, 0.06) }),
    steam: new THREE.MeshBasicMaterial({ color: 0x8a8480, transparent: true, opacity: 0.09, depthWrite: false }),
    mossRock: std(0x5e6350, 212, { flatShading: true, roughness: 0.95 }),
    moss: std(0x4d6b23, 213, { roughness: 1 }),
    marble: std(0x8f8c80, 214, { roughness: 0.8 }),
    terracotta: std(0x8e5a3c, 215),
    root: std(0x4a3a2a, 216),
    deadWood: std(0x7a7168, 217),
    flesh: new THREE.MeshStandardMaterial({ color: 0x24102a, roughness: 0.28, metalness: 0.05, emissive: new THREE.Color(0x5b1d8c), emissiveIntensity: 0.22 }),
    vein: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.6, 3.6) }),
    grass: std(0x5a7030, 218, { side: THREE.DoubleSide, roughness: 1 }),
  };
}

/** a mesh in `parent`, casting and taking shadows */
function part(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}
/** a lumpy stone of radius r, flattened by `flat` */
function lump(r: number, R: () => number, flat = 0.65, detail = 1) {
  const g = new THREE.IcosahedronGeometry(r, detail), p = g.attributes.position as THREE.BufferAttribute, seen = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; if (!seen.has(k)) seen.set(k, 0.78 + R() * 0.44);
    const j = seen.get(k)!; p.setXYZ(i, p.getX(i) * j, p.getY(i) * j * flat, p.getZ(i) * j);
  }
  g.computeVertexNormals(); return g;
}
/** a prop group settled on the ground at (x, z), tilted to the slope, turned at random */
function settle(parent: THREE.Object3D, x: number, z: number, ground: (x: number, z: number) => number, R: () => number, tilt = 1) {
  const g = new THREE.Group(), d = 0.15, nx = ground(x - d, z) - ground(x + d, z), nz = ground(x, z - d) - ground(x, z + d);
  g.position.set(x, ground(x, z), z); g.quaternion.setFromUnitVectors(V(0, 1, 0), V(nx * tilt, 2 * d, nz * tilt).normalize()); parent.add(g);
  const yaw = new THREE.Group(); yaw.rotation.y = R() * Math.PI * 2; yaw.scale.setScalar(1.4); g.add(yaw); return yaw; // (a size that still reads from the whole-map view)
}
/** a horned skull (badlands) or a beast's skull (blight), lying on the ground */
function skull(p: THREE.Object3D, M: NonNullable<typeof MATS>, horns: boolean, s = 1) {
  const head = part(p, new THREE.SphereGeometry(0.09 * s, 10, 8), M.bone, 0, 0.05 * s, 0); head.scale.set(1, 0.7, 1.3);
  const snout = part(p, new THREE.CylinderGeometry(0.035 * s, 0.05 * s, 0.16 * s, 8), M.bone, 0, 0.035 * s, 0.13 * s); snout.rotation.x = Math.PI / 2 + 0.15;
  for (const sx of [-1, 1]) part(p, new THREE.SphereGeometry(0.025 * s, 6, 5), M.char, sx * 0.045 * s, 0.07 * s, 0.07 * s); // eye pits
  if (horns) for (const sx of [-1, 1]) {
    const c = new THREE.CatmullRomCurve3([V(sx * 0.07, 0.07, -0.02), V(sx * 0.2, 0.1, -0.06), V(sx * 0.3, 0.16, 0.02), V(sx * 0.32, 0.25, 0.08)].map((v) => v.multiplyScalar(s)));
    part(p, new THREE.TubeGeometry(c, 10, 0.018 * s, 6), M.bone);
  } else { const jaw = part(p, new THREE.BoxGeometry(0.1 * s, 0.025 * s, 0.17 * s), M.bone, 0.05 * s, 0.012 * s, 0.17 * s); jaw.rotation.y = 0.5; }
}

/**
 * One cluster of the zone's props around (x, z). Outpost and the scrapyard's scrap heaps come from td-3d.ts's own
 * scrap(); this builds everything else.
 */
export function zoneProps(zone: Zone, parent: THREE.Object3D, x: number, z: number, R: () => number, ground: (x: number, z: number) => number) {
  const M = (MATS ??= makeMats());
  const pick = R();
  switch (zone.id) {
    case 'scrapyard': {
      const p = settle(parent, x, z, ground, R);
      if (pick < 0.3) { // a cable drum on its side
        const d = new THREE.Group(); d.rotation.z = Math.PI / 2; d.position.y = 0.2; p.add(d);
        for (const sy of [-0.12, 0.12]) part(d, new THREE.CylinderGeometry(0.22, 0.22, 0.03, 20), M.wood, 0, sy, 0);
        part(d, new THREE.CylinderGeometry(0.13, 0.13, 0.24, 16), M.copper);
        part(d, new THREE.CylinderGeometry(0.05, 0.05, 0.3, 10), M.steel);
      } else if (pick < 0.5) { // a gear half sunk, on edge
        const gr = new THREE.Group(); gr.rotation.set(Math.PI / 2 - 0.2, 0, 0); gr.position.y = 0.12; p.add(gr);
        part(gr, new THREE.CylinderGeometry(0.22, 0.22, 0.06, 22), M.rust);
        for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, t = part(gr, new THREE.BoxGeometry(0.07, 0.06, 0.07), M.rust, Math.cos(a) * 0.25, 0, Math.sin(a) * 0.25); t.rotation.y = -a; }
        part(gr, new THREE.CylinderGeometry(0.07, 0.07, 0.08, 10), M.steel);
      } else if (pick < 0.75) { // a bundle of pipes strapped together
        for (let i = 0; i < 4; i++) { const c = part(p, new THREE.CylinderGeometry(0.05, 0.05, 0.9, 10), i % 2 ? M.rust : M.steel, 0, 0.05 + (i > 2 ? 0.08 : 0), (i % 3 - 1) * 0.1); c.rotation.z = Math.PI / 2; }
        for (const sx of [-0.3, 0.3]) part(p, new THREE.BoxGeometry(0.03, 0.2, 0.34), M.steel, sx, 0.07, 0);
      } else { // a dead generator: a cabinet, a tank and vents
        part(p, new THREE.BoxGeometry(0.42, 0.26, 0.3), M.paint, 0, 0.13, 0);
        const t = part(p, new THREE.CylinderGeometry(0.07, 0.07, 0.36, 12), M.rust, 0, 0.3, 0.05); t.rotation.z = Math.PI / 2;
        for (let i = 0; i < 4; i++) part(p, new THREE.BoxGeometry(0.2, 0.012, 0.01), M.steel, -0.05, 0.08 + i * 0.04, 0.152);
      }
      return;
    }
    case 'badlands': {
      const p = settle(parent, x, z, ground, R);
      if (pick < 0.4) { // sandstone boulders, wind-cut flat
        for (let i = 0, n = 1 + Math.floor(R() * 3); i < n; i++) { const r = 0.14 + R() * 0.22, b = part(p, lump(r, R, 0.55), M.sandstone, (R() - 0.5) * 0.5, r * 0.3, (R() - 0.5) * 0.5); b.rotation.y = R() * 6; }
      } else if (pick < 0.55) { // an ore cart
        part(p, new THREE.BoxGeometry(0.38, 0.2, 0.26), M.darkWood, 0, 0.17, 0);
        for (let i = 0; i < 6; i++) part(p, lump(0.05, R, 0.8, 0), M.ore, (R() - 0.5) * 0.28, 0.28, (R() - 0.5) * 0.16);
        for (const sx of [-0.13, 0.13]) for (const sz of [-0.14, 0.14]) { const w = part(p, new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12), M.steel, sx, 0.06, sz); w.rotation.x = Math.PI / 2; }
      } else if (pick < 0.75) { // a timber frame, fallen
        for (const [a, b, c, d] of [[-0.3, -0.25, 0.3, -0.25], [-0.3, 0.25, 0.3, 0.25], [-0.25, -0.3, -0.25, 0.3], [-0.3, -0.25, 0.3, 0.25]]) {
          const len = Math.hypot(c - a, d - b), t = part(p, new THREE.BoxGeometry(len, 0.05, 0.05), M.wood, (a + c) / 2, 0.025, (b + d) / 2); t.rotation.y = -Math.atan2(d - b, c - a);
        }
      } else if (pick < 0.9) skull(p, M, true, 1.3);
      else { const s = part(p, lump(0.3, R, 0.3), M.sandstone, 0, 0.03, 0); s.scale.set(1, 1, 0.8); // a fossil slab: a spiral cut in it
        const c = new THREE.CatmullRomCurve3(Array.from({ length: 14 }, (_, i) => { const a = i * 0.7, r = 0.02 + i * 0.012; return V(Math.cos(a) * r, 0.1, Math.sin(a) * r); }));
        part(p, new THREE.TubeGeometry(c, 40, 0.008, 4), M.ore); }
      return;
    }
    case 'volcanic': {
      const p = settle(parent, x, z, ground, R, 0.5);
      if (pick < 0.35) { // basalt columns, hexagonal, stepped
        for (let i = 0, n = 4 + Math.floor(R() * 5); i < n; i++) { const a = R() * 6.28, r = R() * 0.25, h = 0.1 + R() * 0.45; part(p, new THREE.CylinderGeometry(0.09, 0.1, h, 6), M.basalt, Math.cos(a) * r, h / 2 - 0.03, Math.sin(a) * r).rotation.y = R(); }
      } else if (pick < 0.55) { // a burnt stump with an ember in its heart
        part(p, new THREE.CylinderGeometry(0.1, 0.16, 0.28, 9), M.char, 0, 0.12, 0);
        for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28, s = part(p, new THREE.ConeGeometry(0.03, 0.18 + R() * 0.12, 5), M.char, Math.cos(a) * 0.08, 0.3, Math.sin(a) * 0.08); s.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4); }
        part(p, new THREE.SphereGeometry(0.05, 8, 6), M.ember, 0, 0.27, 0).castShadow = false;
      } else if (pick < 0.8) { // obsidian shards
        for (let i = 0, n = 3 + Math.floor(R() * 4); i < n; i++) { const h = 0.15 + R() * 0.3, s = part(p, new THREE.ConeGeometry(0.05 + R() * 0.04, h, 4), M.obsidian, (R() - 0.5) * 0.25, h * 0.4, (R() - 0.5) * 0.25); s.rotation.set((R() - 0.5) * 0.7, R() * 3, (R() - 0.5) * 0.7); }
      } else { // a steam vent: a cinder cone with a glowing throat and a wisp
        part(p, new THREE.CylinderGeometry(0.08, 0.26, 0.14, 10, 1, true), M.basalt, 0, 0.07, 0);
        part(p, new THREE.CircleGeometry(0.05, 10).rotateX(-Math.PI / 2), M.vent, 0, 0.1, 0).castShadow = false;
        for (let i = 0; i < 2; i++) { const w = part(p, new THREE.SphereGeometry(0.06 + i * 0.04, 8, 6), M.steam, (R() - 0.5) * 0.06, 0.25 + i * 0.16, 0); w.castShadow = false; w.receiveShadow = false; }
      }
      return;
    }
    case 'overgrown': {
      const p = settle(parent, x, z, ground, R);
      if (pick < 0.35) { // mossy boulders, a cap of moss on each
        for (let i = 0, n = 1 + Math.floor(R() * 2); i < n; i++) { const r = 0.16 + R() * 0.2, ox = (R() - 0.5) * 0.4, oz = (R() - 0.5) * 0.4; part(p, lump(r, R, 0.7), M.mossRock, ox, r * 0.35, oz); const m = part(p, lump(r * 0.85, R, 0.35), M.moss, ox, r * 0.62, oz); m.castShadow = false; }
      } else if (pick < 0.5) { // a broken arch: two stumps of pier and a fallen voussoir run
        for (const sx of [-0.28, 0.28]) part(p, new THREE.BoxGeometry(0.14, 0.3 + R() * 0.2, 0.14), M.marble, sx, 0.15, 0);
        const c = new THREE.TorusGeometry(0.28, 0.06, 6, 10, Math.PI * 0.55), a = part(p, c, M.marble, 0.05, 0.05, 0.3); a.rotation.set(-Math.PI / 2 + 0.1, 0, R());
      } else if (pick < 0.7) { // a toppled column, fluted, ivy on it
        // in drums, the way a column falls apart
        for (let i = 0; i < 3; i++) { const col = part(p, new THREE.CylinderGeometry(0.14, 0.14, 0.26, 14), M.marble, -0.3 + i * 0.29 + (R() - 0.5) * 0.04, 0.13, (R() - 0.5) * 0.06); col.rotation.set(0, (R() - 0.5) * 0.3, Math.PI / 2); }
        const cap = part(p, new THREE.BoxGeometry(0.34, 0.12, 0.34), M.marble, 0.6, 0.06, 0.1); cap.rotation.y = 0.4;
        const iv = part(p, new THREE.TorusGeometry(0.15, 0.025, 5, 10, Math.PI * 1.4), M.moss, 0, 0.13, 0); iv.rotation.y = Math.PI / 2;
      } else if (pick < 0.85) { // an urn, tipped over
        const u = part(p, new THREE.LatheGeometry([0, 0.07, 0.11, 0.12, 0.09, 0.06, 0.08].map((r, i) => new THREE.Vector2(r, i * 0.05)), 12), M.terracotta, 0, 0.1, 0); u.rotation.z = Math.PI / 2 - 0.15;
      } else { // roots and a tuft of grass
        for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.28 + R(), c = new THREE.CatmullRomCurve3([V(0, 0.06, 0), V(Math.cos(a) * 0.15, 0.04, Math.sin(a) * 0.15), V(Math.cos(a + 0.4) * 0.32, 0.0, Math.sin(a + 0.4) * 0.32)]); part(p, new THREE.TubeGeometry(c, 8, 0.02, 5), M.root); }
      }
      // grass tufts around every cluster
      for (let i = 0, n = 2 + Math.floor(R() * 3); i < n; i++) { const tx = (R() - 0.5) * 0.8, tz = (R() - 0.5) * 0.8; for (let b = 0; b < 7; b++) { const t = part(p, new THREE.ConeGeometry(0.012, 0.13 + R() * 0.08, 3), M.grass, tx + (R() - 0.5) * 0.08, 0.06, tz + (R() - 0.5) * 0.08); t.rotation.set((R() - 0.5) * 0.8, R() * 3, (R() - 0.5) * 0.8); t.castShadow = false; } }
      return;
    }
    case 'blight': {
      const p = settle(parent, x, z, ground, R);
      if (pick < 0.35) { // dead roots clawing out of the ash
        for (let i = 0, n = 4 + Math.floor(R() * 3); i < n; i++) { const a = (i / n) * 6.28 + R() * 0.5, c = new THREE.CatmullRomCurve3([V(0, 0.12, 0), V(Math.cos(a) * 0.12, 0.08, Math.sin(a) * 0.12), V(Math.cos(a + 0.3) * 0.3, 0.02, Math.sin(a + 0.3) * 0.3), V(Math.cos(a + 0.1) * 0.42, 0.0, Math.sin(a + 0.1) * 0.42)]); part(p, new THREE.TubeGeometry(c, 10, 0.025, 5), M.deadWood); }
        part(p, new THREE.ConeGeometry(0.08, 0.22, 6), M.deadWood, 0, 0.1, 0);
      } else if (pick < 0.6) skull(p, M, R() < 0.5, 1.2 + R() * 0.5);
      else if (pick < 0.75) { // a jawbone and ribs
        for (let i = 0; i < 5; i++) { const r = part(p, new THREE.TorusGeometry(0.14 - i * 0.012, 0.012, 4, 10, Math.PI), M.bone, -0.2 + i * 0.09, 0, 0); r.rotation.y = Math.PI / 2; }
        part(p, new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6), M.bone, 0, 0.012, 0).rotation.z = Math.PI / 2;
      } else { // blight sacs with a glowing pustule
        for (let i = 0, n = 2 + Math.floor(R() * 3); i < n; i++) { const s = 0.07 + R() * 0.09, o = part(p, new THREE.SphereGeometry(1, 12, 9), M.flesh, (R() - 0.5) * 0.3, s * 0.6, (R() - 0.5) * 0.3); o.scale.set(s, s * 0.8, s * 1.1); if (R() < 0.6) part(p, new THREE.SphereGeometry(s * 0.22, 6, 5), M.vein, o.position.x + s * 0.4, o.position.y + s * 0.5, o.position.z).castShadow = false; }
      }
      return;
    }
    default: return;
  }
}
