// The map's terrain, built in code: the painted ground (its colour, bump and glow maps from the zone kit, zones.ts),
// the slab's cut edge, rocks, scrap and the zone's props, the hive's cave, bridges, build pads and loose gravel.
// Shared by the game (world.ts) and the 3D test page (dev/td-3d.ts). Reads the map env.ts holds (setMap/useLevel).
import * as THREE from 'three';
import { V, clamp, smooth, rng, h2, vnoise, fbm, worley, hex, mix, paint, painted, textureCanvas, stoneTex, type RGB } from './util';
import { zoneOf, zoneProps, type Zone } from './zones';
import { CUT_WALL, INSET, ROAD_HALF, roadDist, groundHeight, gridGround, TOWER_AT, PADS, EXTENT, MAP, BRIDGES, CAVE, caveFrame, spanHalf, type Grid } from './env';
import { buildBridge } from './bridge';
import { buildHive } from './hive';

// ---------- ground ----------
let GW = 0, GD = 0, GX = 0, GZ = 0;
/** ground mesh vertices a unit (and texture texels a unit) */
const GRID_N = 15; let TEX_N = 114;
/** the map's environment kit (td-3d-zones.ts): its ground, stones and props; the diorama is the outpost */
let ZONE: Zone = zoneOf(undefined);
let GRID: Grid | null = null;
/** the ground between the roads for a zone with its own pattern (the outpost's is the cracked rock above): its colour,
 *  its height for the bump map, and how much it glows. `plateFade` (0..1) eases Scrapyard deck plates into slag past the map edge. */
function zoneGround(x: number, z: number, px: number, py: number, n: number, n2: number, rock: RGB, rockH: number, edgeW: number, crack: number, plateFade = 1, lavaFade = 1) {
  const A = hex(ZONE.rockA), B = hex(ZONE.rockB), C = hex(ZONE.crack), ACC = hex(ZONE.accent);
  let lava = 0;
  switch (ZONE.pattern) {
    case 'plates': { // riveted deck plates and grates, rust bleeding across them
      const S = 0.85, u = x / S, v = z / S, iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, id = h2(iu, iv, 71);
      const seam = Math.min(fu, 1 - fu, fv, 1 - fv), rivet = [[0.08, 0.08], [0.92, 0.08], [0.08, 0.92], [0.92, 0.92], [0.5, 0.08], [0.5, 0.92]].some(([a, b]) => Math.hypot(fu - a, fv - b) < 0.035);
      const plate = smooth(0.42, 0.5, fbm(x * 0.35 + 9, z * 0.35, 83)) * plateFade; // patches of deck plate over packed grit and slag
      rock = mix(A, B, 0.2 + id * 0.5 + (n2 - 0.5) * 0.3);
      if (id > 0.82) { const gx = (fu * 9) % 1, gy = (fv * 9) % 1; if (gx < 0.3 || gy < 0.3) rock = mix(rock, B, 0.5); else rock = mix(rock, C, 0.85); } // a grate
      rock = mix(rock, ACC, smooth(0.55, 0.8, fbm(x * 0.9, z * 0.9, 72) + (n2 - 0.5) * 0.4) * 0.5);
      rock = mix(rock, C, smooth(0.03, 0.01, seam) * 0.75);
      if (rivet) rock = mix(rock, hex(0x8a8074), 0.6);
      const grit = mix(mix(hex(0x2a2622), hex(0x4a4038), n2), hex(0x6a3a22), smooth(0.6, 0.8, fbm(x * 1.3, z * 1.3, 84)) * 0.5);
      rock = mix(mix(grit, C, crack * 0.6), rock, plate);
      rockH = (0.6 - smooth(0.03, 0.0, seam) * 0.4 + (rivet ? 0.3 : 0) + n2 * 0.05) * plate + (0.45 + n2 * 0.2) * (1 - plate);
      break;
    }
    case 'earth': { // sun-baked earth: fine polygon cracks, pale dust drifts
      const Wf = worley(x * 3.4, z * 3.4, 73), e = Wf.f2 - Wf.f1, ck = smooth(0.05, 0.012, e);
      rock = mix(A, B, 0.35 + Wf.id * 0.3 + (n - 0.5) * 0.6);
      rock = mix(rock, ACC, smooth(0.55, 0.8, fbm(x * 0.5, z * 0.5, 74)) * 0.5);
      rock = mix(rock, C, ck * 0.75 + crack * 0.2);
      rockH = 0.55 + Wf.id * 0.1 - ck * 0.4 + n2 * 0.1;
      break;
    }
    case 'basalt': { // black basalt plates, lava in the wider cracks
      rock = mix(rock, C, crack * 0.4);
      const flow = smooth(0.58, 0.7, fbm(x * 0.4 + 3, z * 0.4, 75));
      lava = smooth(0.03, 0.006, edgeW) * flow * lavaFade;
      rock = mix(rock, mix(hex(0x5a1a06), ACC, lava), lava * 0.9);
      break;
    }
    case 'flags': { // old flagstones, moss in the joints and over the stones in patches
      const Wf = worley(x * 1.9, z * 1.9, 76), e = Wf.f2 - Wf.f1, joint = smooth(0.09, 0.04, e);
      rock = mix(A, B, 0.25 + Wf.id * 0.6 + (n2 - 0.5) * 0.3);
      rock = mix(rock, ACC, Math.max(joint * 0.85, smooth(0.55, 0.75, fbm(x * 0.7, z * 0.7, 77) + (n2 - 0.5) * 0.3) * 0.7));
      rock = mix(rock, C, smooth(0.04, 0.0, e) * 0.6);
      rockH = 0.6 + Wf.id * 0.1 - joint * 0.45 + n2 * 0.1;
      break;
    }
    case 'ash': { // grey ash crust, blight veins running through it
      const Wv = worley(x * 1.4 + (fbm(x, z, 78) - 0.5) * 1.5, z * 1.4 + (fbm(x, z, 79) - 0.5) * 1.5, 80);
      lava = smooth(0.03, 0.0, Wv.f2 - Wv.f1) * smooth(0.45, 0.7, fbm(x * 0.6, z * 0.6, 81)) * ZONE.blight * lavaFade;
      rock = mix(rock, hex(0x2a1d30), smooth(0.5, 0.75, fbm(x * 0.5, z * 0.5, 82)) * 0.5);
      rock = mix(rock, ACC, lava * 0.8);
      break;
    }
  }
  void px; void py;
  return { rock, rockH, lava };
}
/** Shared biome surface evaluation used by both the playable ground and outer ring so map edges stay seamless. */
function zoneRockAt(x: number, z: number, px: number, py: number, n: number, n2: number, ROCK_A: RGB, ROCK_B: RGB, CRACK: RGB, MOSS: RGB, plateFade = 1, lavaFade = 1) {
  const wx = x * 1.5 + (fbm(x * 2, z * 2, 40) - 0.5) * 0.5, wz = z * 1.5 + (fbm(x * 2, z * 2, 41) - 0.5) * 0.5;
  const W = worley(wx, wz, 50), edgeW = W.f2 - W.f1;
  const crack = smooth(0.07, 0.015, edgeW);
  const fine = smooth(0.025, 0.0, Math.abs(fbm(x * 3.2, z * 3.2, 8) - 0.5)) * 0.6;
  let rock = mix(ROCK_A, ROCK_B, 0.25 + W.id * 0.55 + (n2 - 0.5) * 0.35);
  rock = mix(rock, mix(rock, ROCK_A, 0.6), smooth(0.25, 0.07, edgeW));
  if (ZONE.id === 'outpost') rock = mix(rock, MOSS, smooth(0.55, 0.8, fbm(x * 0.35 + 7, z * 0.35, 4)) * 0.55 * smooth(2, 7, x));
  rock = mix(rock, CRACK, clamp(crack * 0.95 + fine, 0, 0.95));
  let rockH = 0.55 + W.id * 0.15 + smooth(0.0, 0.25, edgeW) * 0.25 - crack * 0.5 - fine * 0.3 + n2 * 0.1, lava = 0;
  if (ZONE.pattern !== 'cracked') ({ rock, rockH, lava } = zoneGround(x, z, px, py, n, n2, rock, rockH, edgeW, crack, plateFade, lavaFade));
  return { rock, rockH, lava };
}
/** Shared hive cave blight (purple-black crust + glowing veins) applied on both inner ground and outer terrain so the map edge never clips it. */
function caveBlightAt(x: number, z: number, n2: number, c: RGB, hgt: number, fade = 1): { c: RGB; hgt: number } {
  const f = caveFrame(x, z), dm = Math.hypot(f.back < 0 ? f.back * 0.75 : f.back * 0.25, f.side * 0.85) + (fbm(x * 0.9, z * 0.9, 63) - 0.5) * 1.6;
  const cr = smooth(3.6, 1.2, dm) * fade;
  if (cr <= 0) return { c, hgt };
  const Wv = worley(x * 2.2 + (fbm(x * 1.3, z * 1.3, 64) - 0.5) * 2.5, z * 2.2 + (fbm(x * 1.3, z * 1.3, 66) - 0.5) * 2.5, 65);
  const vein = smooth(0.03 + 0.05 * cr, 0.0, Wv.f2 - Wv.f1) * smooth(0.25, 0.8, cr) * smooth(0.35, 0.6, fbm(x * 1.6, z * 1.6, 67) + cr * 0.3);
  c = mix(c, mix(hex(0x1c0f22), hex(0x3a1c44), Wv.id * 0.6 + n2 * 0.3), cr * 0.85);
  c = mix(c, hex(0xb05ce8), vein * 0.85);
  hgt = hgt * (1 - cr) + (0.35 + (1 - Wv.f1) * 0.3 + vein * 0.2) * cr;
  return { c, hgt };
}
export interface GroundPixels {
  heights: Float32Array;
  color: ImageData;
  bump: ImageData;
  glow?: ImageData;
}

function pixelTexture(pixels: ImageData, color: boolean) {
  const t = new THREE.DataTexture(pixels.data, pixels.width, pixels.height);
  t.flipY = true; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

function groundMaterial(map: THREE.Texture, bumpMap: THREE.Texture, glow?: THREE.Texture) {
  const plates = ZONE.pattern === 'plates';
  const mat = new THREE.MeshStandardMaterial({ map, bumpMap, bumpScale: 3, roughness: plates ? 0.7 : 0.95, metalness: plates ? 0.3 : 0 });
  if (glow) {
    mat.emissiveMap = glow; mat.emissive.set(0xffffff);
    mat.emissiveIntensity = ZONE.pattern === 'basalt' ? 1.8 : 1.6;
  }
  return mat;
}

function buildGround(prepared?: GroundPixels): THREE.Mesh {
  const sx = Math.round(GW * GRID_N), sz = Math.round(GD * GRID_N);
  const geo = new THREE.PlaneGeometry(GW, GD, sx, sz); geo.rotateX(-Math.PI / 2); geo.translate(GX, 0, GZ);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, prepared ? prepared.heights[i] : groundHeight(pos.getX(i), pos.getZ(i)));
  GRID = { y: prepared?.heights ?? Float32Array.from({ length: pos.count }, (_, i) => pos.getY(i)), x0: pos.getX(0), z0: pos.getZ(0), dx: pos.getX(1) - pos.getX(0), dz: pos.getZ(sx + 1) - pos.getZ(0), nx: sx + 1, nz: sz + 1 };
  geo.computeVertexNormals();
  if (prepared) {
    const map = pixelTexture(prepared.color, true);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    const mesh = new THREE.Mesh(geo, groundMaterial(map, pixelTexture(prepared.bump, false), prepared.glow && pixelTexture(prepared.glow, true)));
    mesh.receiveShadow = true;
    return mesh;
  }
  const TW = MAP ? Math.min(4096, Math.round(GW * TEX_N)) : 2048, TH = MAP ? Math.min(4096, Math.round(GD * TEX_N)) : 1366, kx = GW / TW, kz = GD / TH, X0 = EXTENT.x0, Z0 = EXTENT.z0;
  const ROCK_A = hex(ZONE.rockA), ROCK_B = hex(ZONE.rockB), CRACK = hex(ZONE.crack), MOSS = hex(ZONE.accent);
  const DIRT_A = hex(ZONE.dirtA), DIRT_B = hex(ZONE.dirtB), RUT = hex(ZONE.rut), GRAVEL = hex(ZONE.gravel);
  // glowing ground (lava, blight veins) goes in an emissive map, painted alongside
  const GLOW = ZONE.pattern === 'basalt' || ZONE.blight > 0, glow = GLOW ? new Uint8Array(TW * TH * 3) : null;
  // a coarse distance grid keeps painting fast
  const GS = 6, gw = Math.ceil(TW / GS) + 1, gh = Math.ceil(TH / GS) + 1, dist = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) dist[j * gw + i] = roadDist(i * GS * kx + X0, j * GS * kz + Z0).d;
  const D = (x: number, y: number) => {
    const fx = x / GS, fy = y / GS, i = Math.min(gw - 2, fx | 0), j = Math.min(gh - 2, fy | 0), u = fx - i, v = fy - j;
    const a = dist[j * gw + i], b = dist[j * gw + i + 1], c = dist[(j + 1) * gw + i], d = dist[(j + 1) * gw + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  // colour and a matching height map (for bump) are painted in one pass
  const bc = textureCanvas(TW, TH);
  const bctx = bc.getContext('2d')!, bimg = bctx.createImageData(TW, TH);
  // a map's relief, read off the mesh: hollows gather dark grit and crests weather pale (cavity, like baked AO), and
  // steep faces show bare banded rock
  const H = (x: number, z: number) => gridGround(GRID!, clamp(x, EXTENT.x0 + 0.01, EXTENT.x1 - 0.01), clamp(z, EXTENT.z0 + 0.01, EXTENT.z1 - 0.01), () => 0);
  const aprons = [...PADS, TOWER_AT];
  const tex = paint(TW, TH, (px, py) => {
    const x = px * kx + X0, z = py * kz + Z0, d = D(px, py), ad = Math.abs(d);
    const n = fbm(x * 1.6, z * 1.6, 1), n2 = fbm(x * 6, z * 6, 2);
    let { rock, rockH, lava } = zoneRockAt(x, z, px, py, n, n2, ROCK_A, ROCK_B, CRACK, MOSS);
    // road: packed dirt, wheel ruts, scattered grit and small stones
    const P = worley(x * 9, z * 9, 60), stone = smooth(0.26, 0.14, P.f1) * (P.id > 0.8 ? 1 : 0);
    let dirt = mix(DIRT_A, DIRT_B, smooth(0.25, 0.8, fbm(x * 2.2, z * 2.2, 11)) * 0.7 + n2 * 0.3);
    const rut = Math.exp(-((ad - 0.33) ** 2) / 0.006) * (0.55 + 0.45 * fbm(x * 4, z * 4, 12));
    dirt = mix(dirt, RUT, rut * 0.75);
    dirt = mix(dirt, mix(hex(0x4a4038), hex(0x7a6c5c), (P.id - 0.8) * 5), stone * 0.7 * (1 - rut * 0.6));
    const shoulder = smooth(ROAD_HALF - 0.25, ROAD_HALF + 0.05, ad) * (1 - smooth(ROAD_HALF + 0.05, ROAD_HALF + 0.4, ad));
    let g = mix(dirt, GRAVEL, shoulder * smooth(0.45, 0.65, n2 + h2(px, py, 3) * 0.3));
    let dirtH = 0.4 + n2 * 0.15 - rut * 0.2 + stone * 0.3;
    let edge = smooth(ROAD_HALF - 0.05 + (n - 0.5) * 0.3, ROAD_HALF + 0.25 + (n - 0.5) * 0.3, ad);
    if (INSET > 0) {
      // a carved road (env.ts mapHeight): worn flagstones cut into the bed with grit in their joints, the wheel ruts
      // worn through them, shade gathering under the walls; the walls are bare rock and their lip is chiselled pale
      const ac = ad + (fbm(x * 1.3, z * 1.3, 7) - 0.5) * 0.09 + (fbm(x * 7, z * 7, 13) - 0.5) * 0.02;
      const F = worley(x * 2.4 + (fbm(x * 3, z * 3, 14) - 0.5) * 0.4, z * 2.4 + (fbm(x * 3, z * 3, 16) - 0.5) * 0.4, 15);
      const gap = smooth(0.07, 0.025, F.f2 - F.f1), worn = smooth(0.35, 0.75, fbm(x * 1.1, z * 1.1, 17));
      let flag = mix(mix(DIRT_A, DIRT_B, F.id * 0.8 + n2 * 0.2), hex(0x6b6258), 0.3 - worn * 0.2);
      flag = mix(flag, mix(flag, hex(0x8a7e70), 0.5), smooth(0.25, 0.05, F.f1) * 0.25); // each stone pale toward its middle
      g = mix(mix(flag, mix(RUT, CRACK, 0.5), gap * 0.9), RUT, rut * 0.55);
      g = mix(g, mix(hex(0x4a4038), hex(0x7a6c5c), (P.id - 0.8) * 5), stone * 0.5 * gap);
      const ao = smooth(ROAD_HALF - 0.35, ROAD_HALF, ac); g = mix(g, CRACK, ao * 0.5);
      dirtH = 0.55 + smooth(0.0, 0.3, F.f2 - F.f1) * 0.2 - gap * 0.4 - rut * 0.25 + n2 * 0.05;
      edge = smooth(ROAD_HALF - 0.01, ROAD_HALF + CUT_WALL + 0.02, ac);
      const lipK = Math.exp(-((ac - ROAD_HALF - CUT_WALL - 0.05) ** 2) / 0.002);
      rock = mix(rock, mix(rock, hex(0x9a8e80), 0.6), lipK * 0.55); rockH += lipK * 0.15;
    }
    if (MAP) {
      const h0 = H(x, z), r = 0.45, around = (H(x + r, z) + H(x - r, z) + H(x, z + r) + H(x, z - r)) / 4, cav = clamp((h0 - around) * 9, -1, 1);
      const sx = (H(x + 0.08, z) - H(x - 0.08, z)) / 0.16, sz = (H(x, z + 0.08) - H(x, z - 0.08)) / 0.16, steep = smooth(0.55, 1.2, Math.hypot(sx, sz));
      rock = mix(rock, cav < 0 ? mix(rock, CRACK, 0.5) : mix(rock, hex(0x6d655c), 0.55), Math.abs(cav) * 0.8);
      const band = 0.5 + 0.5 * Math.sin(h0 * 16 + (fbm(x * 0.8, z * 0.8, 77) - 0.5) * 9);
      rock = mix(rock, mix(hex(0x342e29), hex(0x4f463e), band), steep * 0.6); rockH = rockH * (1 - steep) + band * steep;
    }
    let c = mix(g, rock, edge), hgt = dirtH + (rockH - dirtH) * edge;
    if (MAP && CAVE) ({ c, hgt } = caveBlightAt(x, z, n2, c, hgt));
    // build-pad aprons are swept flat and keep glowing cracks clear of the foundation socket
    let padClear = 1;
    for (const p of aprons) {
      if (Math.abs(x - p.x) >= 0.82 || Math.abs(z - p.z) >= 0.82) continue;
      const r = Math.hypot(x - p.x, z - p.z), k = (1 - smooth(0.56, 0.8, r)) * 0.92;
      c = mix(c, mix(hex(0x3b3630), hex(0x57504a), n2), k); hgt += (0.5 - hgt) * k;
      padClear = Math.min(padClear, smooth(0.58, 0.8, r));
    }
    if (glow) { const k = lava * edge * padClear, i3 = (py * TW + px) * 3; glow[i3] = 255 * k; glow[i3 + 1] = (ZONE.pattern === 'basalt' ? 90 : 60) * k; glow[i3 + 2] = (ZONE.pattern === 'basalt' ? 15 : 255) * k; }
    const grit = (h2(px, py, 1) - 0.5) * 12, i4 = (py * TW + px) * 4, hv = clamp(hgt + (h2(px, py, 4) - 0.5) * 0.06, 0, 1) * 255;
    bimg.data[i4] = bimg.data[i4 + 1] = bimg.data[i4 + 2] = hv; bimg.data[i4 + 3] = 255;
    return [c[0] + grit, c[1] + grit, c[2] + grit];
  });
  bctx.putImageData(bimg, 0, 0);
  const bump = new THREE.CanvasTexture(bc); bump.anisotropy = 4;
  let emissive: THREE.Texture | undefined;
  if (glow) {
    const ec = textureCanvas(TW, TH); const eg = ec.getContext('2d')!, ei = eg.createImageData(TW, TH);
    for (let i = 0, j = 0; i < glow.length; i += 3, j += 4) { ei.data[j] = glow[i]; ei.data[j + 1] = glow[i + 1]; ei.data[j + 2] = glow[i + 2]; ei.data[j + 3] = 255; }
    eg.putImageData(ei, 0, 0); const et = new THREE.CanvasTexture(ec); et.colorSpace = THREE.SRGBColorSpace;
    emissive = et;
  }
  const m = new THREE.Mesh(geo, groundMaterial(tex, bump, emissive)); m.receiveShadow = true;
  return m;
}

/** the slab's cut edge: rock strata under the battlefield, so it reads as a diorama from tilted cameras */
function buildSkirt(): THREE.Mesh {
  const strata = paint(512, 128, (x, y) => {
    const w = y / 128 + (fbm(x / 40, 0, 70) - 0.5) * 0.15, band = Math.floor(w * 7);
    const base = mix(hex(ZONE.strataA), hex(ZONE.strataB), h2(band, 0, 71)), k = 0.75 + fbm(x / 9, y / 3, 72) * 0.45;
    return [base[0] * k, base[1] * k, base[2] * k];
  });
  const DEPTH = 1.6, N = 240, pos: number[] = [], uv: number[] = [];
  const edge = (x0: number, z0: number, x1: number, z1: number, u0: number) => {
    for (let i = 0; i < N; i++) {
      const a = i / N, b = (i + 1) / N, xa = x0 + (x1 - x0) * a, za = z0 + (z1 - z0) * a, xb = x0 + (x1 - x0) * b, zb = z0 + (z1 - z0) * b;
      const ya = groundHeight(xa, za), yb = groundHeight(xb, zb), ua = u0 + a * 4, ub = u0 + b * 4;
      pos.push(xa, ya, za, xa, -DEPTH, za, xb, yb, zb, xb, yb, zb, xa, -DEPTH, za, xb, -DEPTH, zb);
      uv.push(ua, 1, ua, 0, ub, 1, ub, 1, ua, 0, ub, 0);
    }
  };
  const { x0, x1, z0, z1 } = EXTENT;
  edge(x0, z1, x1, z1, 0); edge(x1, z1, x1, z0, 4); edge(x1, z0, x0, z0, 8); edge(x0, z0, x0, z1, 12);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: strata, roughness: 1, side: THREE.DoubleSide })); m.receiveShadow = true;
  return m;
}

/** the dusk haze the land past the play area fades into (also the renderer's clear colour, so the horizon is seamless) */
export const HAZE = 0x0c0e14;
/** how far past the play area the land carries on (world units): to the sides, behind and in front */
const OUTER = 26, BACK = 30, FRONT = 34;
/** the rocky rims behind and to the left of the map: their height (base + varying) and terrace step (world units) */
const RIM_H = 2.8, RIM_VAR = 2.6, RIM_STEP = 1.0;
/**
 * The land past the play area, as Cinderwatch frames its board: the map's own ground carried on, rising behind it (and
 * beside the turret) into rocky rims made of the same rock: their foot wanders, their height varies, and they climb in a
 * few big terrace steps (near-vertical risers, level shelves), their faces the field's cracked rock projected onto them.
 * Faceted boulders gather at their foot and on the shelves. In front (world +z, the camera's side) low ground runs on
 * well past the bottom of the view; everything fades into the haze far off.
 */
function rimHeight(x: number, z: number) {
  const { x0: ex0, z0: ez0, z1: ez1 } = EXTENT, back = ez0 - z, left = ex0 - x;
  const db = back + (fbm(x * 0.12 + 1.7, z * 0.05, 93) - 0.5) * 3.2;
  let c = smooth(0.3, 6.5, db) * (RIM_H + RIM_VAR * fbm(x * 0.09, z * 0.09, 94));
  const dl = left + (fbm(z * 0.12 + 5.1, x * 0.05, 96) - 0.5) * 2.8;
  const c2 = smooth(0.4, 6, dl) * (RIM_H * 0.8 + RIM_VAR * fbm(x * 0.1 + 9, z * 0.1, 97)) * smooth(ez1 + 6, ez1 - 2, z);
  c = Math.max(c, c2) + 1.4 * smooth(9, 1, Math.hypot(Math.max(0, left), Math.max(0, back))) * smooth(-1, 2, Math.min(left, back));
  c += smooth(6, 26, back) * 2.2 * fbm(x * 0.06, z * 0.06, 98); // high ground climbing on behind
  if (c > 0.02) { const v = c / RIM_STEP, f = Math.floor(v); c = (f + smooth(0.45, 0.9, v - f)) * RIM_STEP; }
  return c;
}
function buildOuter(): THREE.Group {
  const { x0: ex0, x1: ex1, z0: ez0, z1: ez1 } = EXTENT, STEP = 0.3;
  const w = ex1 - ex0 + OUTER * 2, d = ez1 - ez0 + BACK + FRONT, cx = (ex0 + ex1) / 2, cz = (ez0 - BACK + ez1 + FRONT) / 2;
  const geo = new THREE.PlaneGeometry(w, d, Math.round(w / STEP), Math.round(d / STEP)); geo.rotateX(-Math.PI / 2); geo.translate(cx, 0, cz);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const outerY = (x: number, z: number) => {
    const qx = clamp(x, ex0, ex1), qz = clamp(z, ez0, ez1), out = Math.hypot(x - qx, z - qz);
    if (out <= 0) return groundAt(x, z) - 0.06;
    // its edge height easing into rolling ground, and the rims
    return groundAt(qx, qz) * (1 - smooth(0, 6, out)) + (fbm(x * 0.11, z * 0.11, 90) - 0.4) * 1.6 * smooth(1, 12, out) * (z > ez1 ? 0.45 : 1) + rimHeight(x, z);
  };
  for (let i = 0; i < pos.count; i++) pos.setY(i, outerY(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const ROCK_A = hex(ZONE.rockA), ROCK_B = hex(ZONE.rockB), CRACK = hex(ZONE.crack), MOSS = hex(ZONE.accent);
  const GLOW = ZONE.pattern === 'basalt' || ZONE.blight > 0;
  // one texture over the whole ring, world-placed in the exact same biome pattern as the playable field so the edge disappears
  const scale = MAP && TEX_N < 40 ? 7 : 15;
  const TX = Math.min(2048, Math.round(w * scale)), TZ = Math.min(2048, Math.round(d * scale));
  const glow = GLOW ? new Uint8Array(TX * TZ * 3) : null;
  const tile = paint(TX, TZ, (px, py) => {
    const x = cx - w / 2 + px / TX * w, z = cz - d / 2 + py / TZ * d;
    const qx = clamp(x, ex0, ex1), qz = clamp(z, ez0, ez1), out = Math.hypot(x - qx, z - qz);
    const n = fbm(x * 1.6, z * 1.6, 1), n2 = fbm(x * 6, z * 6, 2);
    const hRim = rimHeight(x, z);
    const { rock, lava } = zoneRockAt(x, z, px, py, n, n2, ROCK_A, ROCK_B, CRACK, MOSS, smooth(8, 1.2, out), smooth(10, 0.5, out) * smooth(0.45, 0.05, hRim));
    let col = rock;
    // Continue the hive's blight organically past EXTENT onto the outer terrain (2x2 supersampled so thin glowing veins stay smooth)
    if (MAP && CAVE && Math.abs(x - CAVE.x) < 16 && Math.abs(z - CAVE.z) < 16) {
      const blightFade = smooth(2.4, 0.3, hRim);
      if (blightFade > 0) {
        const dx = (w / TX) * 0.25, dz = (d / TZ) * 0.25;
        let r0 = 0, g0 = 0, b0 = 0;
        for (const ox of [-dx, dx]) for (const oz of [-dz, dz]) {
          const s = caveBlightAt(x + ox, z + oz, n2, rock, 0.5, blightFade).c;
          r0 += s[0]; g0 += s[1]; b0 += s[2];
        }
        col = [r0 * 0.25, g0 * 0.25, b0 * 0.25];
      }
    }
    if (glow) {
      const k = lava, i3 = (py * TX + px) * 3;
      glow[i3] = 255 * k; glow[i3 + 1] = (ZONE.pattern === 'basalt' ? 90 : 60) * k; glow[i3 + 2] = (ZONE.pattern === 'basalt' ? 15 : 255) * k;
    }
    return col;
  });
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.anisotropy = 4;
  let outerEmissive: THREE.Texture | undefined;
  if (glow) {
    const ec = textureCanvas(TX, TZ), eg = ec.getContext('2d')!, ei = eg.createImageData(TX, TZ);
    for (let i = 0, j = 0; i < glow.length; i += 3, j += 4) { ei.data[j] = glow[i]; ei.data[j + 1] = glow[i + 1]; ei.data[j + 2] = glow[i + 2]; ei.data[j + 3] = 255; }
    eg.putImageData(ei, 0, 0);
    outerEmissive = new THREE.CanvasTexture(ec); outerEmissive.colorSpace = THREE.SRGBColorSpace;
  }
  const hazeColor = new THREE.Color(ZONE.lighting.haze);
  const outerC = new THREE.Vector2((ex0 + ex1) / 2, (ez0 + ez1) / 2), outerH = new THREE.Vector2((ex1 - ex0) / 2, (ez1 - ez0) / 2), outerR = OUTER * 0.85;
  const mat = new THREE.MeshStandardMaterial({
    map: tile, roughness: ZONE.pattern === 'plates' ? 0.8 : 0.96, metalness: ZONE.pattern === 'plates' ? 0.18 : 0,
    ...(outerEmissive ? { emissiveMap: outerEmissive, emissive: new THREE.Color(0xffffff), emissiveIntensity: ZONE.pattern === 'basalt' ? 1.65 : 1.4 } : {}),
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uC = { value: outerC }; sh.uniforms.uH = { value: outerH };
    sh.uniforms.uHaze = { value: hazeColor }; sh.uniforms.uR = { value: outerR };
    sh.uniforms.uO = { value: new THREE.Vector2(cx - w / 2, cz - d / 2) }; sh.uniforms.uS = { value: new THREE.Vector2(w, d) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN; uniform vec2 uC; uniform vec2 uH; uniform vec3 uHaze; uniform float uR; uniform vec2 uO; uniform vec2 uS;')
      // steep faces: the biome's rock projected from the side with gentle horizontal strata banding
      .replace('#include <map_fragment>', `#include <map_fragment>
{ float steep = 1.0 - smoothstep(0.5, 0.85, vWN.y);
  if (steep > 0.0) {
    vec2 uvx = vec2((vW.x - uO.x) / uS.x, (vW.y * 1.3 - uO.y) / uS.y), uvz = vec2((vW.z - uO.y) / uS.y, (vW.y * 1.3 - uO.x) / uS.x + 0.37);
    float ax = abs(vWN.z) / (abs(vWN.x) + abs(vWN.z) + 1e-4);
    float band = 0.86 + 0.24 * sin(vW.y * 9.0 + sin(vW.x * 0.7 + vW.z * 0.7) * 1.8);
    vec3 side = mix(texture2D(map, uvz).rgb, texture2D(map, uvx).rgb, ax) * band;
    diffuseColor.rgb = mix(diffuseColor.rgb, side * 0.86, steep);
  } }`)
      // soft ambient bounce on camera-facing risers so cliffs read with sculpted depth instead of crushing to black
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.14 * (1.0 - smoothstep(0.5, 0.85, vWN.y)) * smoothstep(0.15, 0.9, vW.y);')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n{ vec2 e = max(vec2(0.0), abs(vW.xz - uC) - uH); float o = vW.z > uC.y ? length(vec2(e.x, e.y * 0.45)) : length(vec2(e.x, e.y * 0.25));\n  vec3 c = gl_FragColor.rgb * mix(1.0, 0.84, smoothstep(0.4, 4.5, length(e)));\n  gl_FragColor.rgb = mix(c, uHaze, smoothstep(2.5, uR, o) * 0.92); }');
  };
  const m = new THREE.Mesh(geo, mat); m.receiveShadow = true;
  const root = new THREE.Group(); root.add(m);
  // attach the same horizon haze fade to the rim outcrops so distant ridges melt seamlessly into the sky colour
  MAT.crag.onBeforeCompile = (sh) => {
    sh.uniforms.uC = { value: outerC }; sh.uniforms.uH = { value: outerH };
    sh.uniforms.uHaze = { value: hazeColor }; sh.uniforms.uR = { value: outerR };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCragW;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCragW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCragW; uniform vec2 uC; uniform vec2 uH; uniform vec3 uHaze; uniform float uR;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n{ vec2 e = max(vec2(0.0), abs(vCragW.xz - uC) - uH); float o = vCragW.z > uC.y ? length(vec2(e.x, e.y * 0.45)) : length(vec2(e.x, e.y * 0.25));\n  float hFade = smoothstep(2.2, uR * 0.95, o) * 0.92;\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, hFade); }');
  };
  MAT.crag.customProgramCacheKey = () => 'td-crag-haze';
  // boulders: sculpted rocks gathered at the rims' foot and resting on their shelves, a few large ones among many small
  const R = rng(77), N = 260, rk = new THREE.InstancedMesh(rockGeo(12, 1), MAT.rock, N), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler();
  let n = 0;
  for (let i = 0; i < 6000 && n < N; i++) {
    const x = ex0 - 14 + R() * (ex1 - ex0 + 26), z = ez0 - 16 + R() * (ez1 - ez0 + 14);
    if (x > ex0 - 0.3 && z > ez0 - 0.3) continue; // off the map itself
    const h = rimHeight(x, z), dx = rimHeight(x + 0.4, z) - rimHeight(x - 0.4, z), dz = rimHeight(x, z + 0.4) - rimHeight(x, z - 0.4);
    const slope = Math.hypot(dx, dz), shelf = slope < 0.08 && h > 0.3, foot = slope < 0.15 && h < 0.4 && rimHeight(x - 0.8 * Math.sign(x - ex0), z - 0.8) > 0.6;
    if (!(shelf && R() < 0.25) && !(foot || (slope > 0.15 && slope < 0.5 && R() < 0.15))) continue;
    const r = R() < 0.15 ? 0.42 + R() * 0.5 : 0.12 + R() ** 2 * 0.28;
    m4.compose(V(x, outerY(x, z) + r * 0.12, z), q.setFromEuler(eu.set(R() * 0.4, R() * 6.3, R() * 0.4)), V(r * (0.85 + R() * 0.5), r * (0.55 + R() * 0.32), r * (0.85 + R() * 0.5)));
    rk.setMatrixAt(n++, m4);
  }
  rk.count = n; rk.castShadow = rk.receiveShadow = true; root.add(rk);
  // outcrops: stratified rock ledges rooted along the rims' ridges so the backdrop reads as natural canyon stone
  const OUT_N = 90, crops = [31, 32, 33].map((sd) => new THREE.InstancedMesh(cragGeo(sd, 1), MAT.crag, OUT_N)), cn = [0, 0, 0];
  const R2 = rng(78);
  const place = (x: number, z: number, r: number) => {
    const k = Math.floor(R2() * 3); if (cn[k] >= OUT_N) return;
    m4.compose(V(x, outerY(x, z) - r * 0.3, z), q.setFromEuler(eu.set((R2() - 0.5) * 0.22, R2() * 6.3, (R2() - 0.5) * 0.22)),
      V(r * (1.05 + R2() * 0.55), r * (0.95 + R2() * 0.65), r * (0.9 + R2() * 0.45)));
    crops[k].setMatrixAt(cn[k]++, m4);
  };
  // along the back: a crest row on the riser and a second row higher up, gaps here and there
  for (let x = ex0 - 16; x < ex1 + 14; x += 1.2 + R2() * 1.3) {
    if (R2() < 0.12) continue;
    const z = ez0 - 1.8 - R2() * 2.6; place(x, z, 0.85 + R2() * 1.15);
    if (R2() < 0.6) place(x + R2() * 1.2, z - 3 - R2() * 3, 0.95 + R2() * 1.45);
  }
  // along the left, fading out toward the front
  for (let z = ez0 - 4; z < ez1 + 2; z += 1.2 + R2() * 1.3) {
    if (R2() < 0.15) continue;
    const x = ex0 - 1.8 - R2() * 2.4; place(x, z, (0.75 + R2() * 1.05) * smooth(ez1 + 3, ez1 - 3, z) + 0.28);
    if (R2() < 0.5) place(x - 3 - R2() * 3, z + R2(), 0.85 + R2() * 1.3);
  }
  crops.forEach((c, i) => { c.count = cn[i]; c.castShadow = c.receiveShadow = true; root.add(c); });
  return root;
}

// ---------- shared materials ----------
function metalTex(base: number, seed: number, scratch = 0.5) {
  const B = hex(base);
  return paint(256, 256, (x, y) => {
    const n = fbm(x / 22, y / 22, seed), s = Math.abs(vnoise(x / 2.5, y / 60, seed + 3) - 0.5) < 0.012 ? scratch : 0;
    const k = 0.75 + n * 0.45 + s * 0.4 + (h2(x, y, seed) - 0.5) * 0.08;
    return [B[0] * k, B[1] * k, B[2] * k];
  });
}
const makeMat = () => ({
  steel: new THREE.MeshStandardMaterial({ map: metalTex(0x6b6862, 1), metalness: 0.75, roughness: 0.48 }),
  darkSteel: new THREE.MeshStandardMaterial({ map: metalTex(0x3a3835, 2), metalness: 0.7, roughness: 0.55 }),
  brass: new THREE.MeshStandardMaterial({ map: metalTex(0xb58a45, 3, 0.3), metalness: 0.9, roughness: 0.35 }),
  copper: new THREE.MeshStandardMaterial({ map: metalTex(0xc0683a, 4, 0.2), metalness: 0.9, roughness: 0.3 }),
  rust: new THREE.MeshStandardMaterial({ map: metalTex(0x7a4a2c, 5, 0.1), metalness: 0.4, roughness: 0.75 }),
  rock: new THREE.MeshStandardMaterial({ map: stoneTex(ZONE.stone, 9), roughness: 0.95, flatShading: true }),
  // the rims' outcrops: stratified stone with bump relief and natural sky/ground bounce (no flat self-lit grey wash)
  crag: (() => {
    const t = stoneTex(ZONE.stone, 10, 6);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
    const b = paint(128, 128, (x, y) => { const s = 0.5 + 0.35 * Math.sin(y / 6 + fbm(x / 16, y / 16, 19) * 3) + (fbm(x / 8, y / 8, 20) - 0.5) * 0.35; const v = clamp(s, 0, 1) * 255; return [v, v, v]; }, false);
    b.wrapS = b.wrapT = THREE.RepeatWrapping; b.repeat.set(2, 2);
    return new THREE.MeshStandardMaterial({ map: t, bumpMap: b, bumpScale: 1.4, roughness: 0.96, metalness: 0.02 });
  })(),
  wood: new THREE.MeshStandardMaterial({ map: paint(128, 128, (x, y) => { const k = 0.75 + fbm(x / 40, y / 3, 6) * 0.5 - (y % 32 < 2 ? 0.35 : 0); return [120 * k, 84 * k, 52 * k]; }), roughness: 0.85 }),
});
let MAT: ReturnType<typeof makeMat>;
function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  parent?.add(m); return m;
}

// ---------- props ----------
function rockGeo(seed: number, r: number) {
  const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position as THREE.BufferAttribute, R = rng(seed);
  const jit = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!jit.has(k)) jit.set(k, 0.75 + R() * 0.5);
    const j = jit.get(k)!; p.setXYZ(i, p.getX(i) * j, p.getY(i) * j * 0.6, p.getZ(i) * j);
  }
  g.computeVertexNormals(); return g;
}
/** Higher-detail stratified cliff outcrop: flat-rooted base, stepped strata shelves, sculpted facets (no blocky low-poly triangles). */
function cragGeo(seed: number, r: number) {
  const g = new THREE.IcosahedronGeometry(r, 2), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const ang = Math.atan2(vz, vx), ny = vy / r;
    // broad sculptural lobes + horizontal sedimentary ledge steps + subtle surface cragginess
    const lobe = 0.82 + 0.34 * fbm(Math.cos(ang) * 1.4 + seed, Math.sin(ang) * 1.4 + ny * 1.2, seed);
    const strata = 1 + 0.08 * Math.sin(ny * 10 + fbm(vx * 2, vz * 2, seed + 5) * 2.5);
    const baseFlare = ny < 0 ? 1 + (-ny) * 0.38 : 1 - Math.max(0, ny - 0.45) * 0.42;
    const flatTop = ny > 0.55 ? 0.55 + (ny - 0.55) * 0.35 : ny;
    const rad = lobe * strata * baseFlare;
    p.setXYZ(i, vx * rad, flatTop * r * 0.78, vz * rad);
  }
  g.computeVertexNormals(); return g;
}
/** scrap lying on the ground: a length of pipe (some with an elbow or a flange), a bent plate, a girder stub or a few
 *  nuts, each settled to the slope and part sunk in */
function scrap(parent: THREE.Object3D, x: number, z: number, R: () => number, kind = Math.floor(R() * 6)) {
  const g = new THREE.Group(), y0 = groundHeight(x, z), d = 0.12;
  // sit on the slope: tilt to the ground's normal there
  const nx = groundHeight(x - d, z) - groundHeight(x + d, z), nz = groundHeight(x, z - d) - groundHeight(x, z + d);
  g.position.set(x, y0, z); g.quaternion.setFromUnitVectors(V(0, 1, 0), V(nx, 2 * d, nz).normalize()); parent.add(g);
  const yaw = new THREE.Group(); yaw.rotation.y = R() * Math.PI * 2; g.add(yaw);
  const metal = [MAT.copper, MAT.rust, MAT.rust, MAT.rust, MAT.darkSteel, MAT.darkSteel][Math.floor(R() * 6)]; // mostly rusted through
  if (kind <= 1) { // pipe: lying along x, a third sunk in
    const r = 0.055 + R() * 0.045, len = 0.4 + R() * 0.5;
    const p = mesh(new THREE.CylinderGeometry(r, r, len, 14, 1, kind === 1), metal, 0, r * 0.6, 0, yaw); p.rotation.z = Math.PI / 2; p.rotation.x = (R() - 0.5) * 0.3;
    if (R() < 0.5) mesh(new THREE.CylinderGeometry(r * 1.45, r * 1.45, 0.035, 14), MAT.brass, len / 2, r * 0.6, 0, yaw).rotation.z = Math.PI / 2; // flange
    if (kind === 0) { const e = mesh(new THREE.TorusGeometry(r * 2, r, 10, 14, Math.PI / 2), metal, -len / 2, r * 0.6, r * 2, yaw); e.rotation.set(Math.PI / 2, 0, Math.PI); }
  } else if (kind === 2) { // a bent plate, one half flat, the other lifted
    const w = 0.22 + R() * 0.2, t = 0.018;
    mesh(new THREE.BoxGeometry(w, t, w * 0.8), metal, 0, t / 2, 0, yaw);
    const up = mesh(new THREE.BoxGeometry(w * 0.6, t, w * 0.8), metal, w / 2 + w * 0.25, 0.06, 0, yaw); up.rotation.z = 0.45 + R() * 0.4;
    for (const [a, b] of [[-0.4, -0.3], [-0.4, 0.3], [0.3, -0.3], [0.3, 0.3]]) mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.012, 6), MAT.darkSteel, a * w, t + 0.004, b * w * 0.8, yaw);
  } else if (kind === 3) { // a girder stub: an I-beam, one end propped up
    const len = 0.45 + R() * 0.4, h = 0.08, beam = new THREE.Group(); beam.position.set(0, 0.03, 0); beam.rotation.z = 0.08 + R() * 0.12; yaw.add(beam);
    for (const sy of [-1, 1]) mesh(new THREE.BoxGeometry(len, 0.015, h * 0.8), MAT.rust, 0, sy * h / 2 + h / 2, 0, beam);
    mesh(new THREE.BoxGeometry(len, h, 0.014), MAT.rust, 0, h / 2, 0, beam);
  } else if (kind === 5) { // a dented drum on its side, its end plate off
    const r = 0.12 + R() * 0.06, len = r * 2.2, dr = mesh(new THREE.CylinderGeometry(r, r, len, 18), metal, 0, r * 0.8, 0, yaw);
    dr.rotation.z = Math.PI / 2; dr.scale.set(1, 1, 0.8);
    for (const sx of [-0.3, 0.3]) { const hoop = mesh(new THREE.TorusGeometry(r * 1.01, 0.012, 6, 18), MAT.darkSteel, sx * len, r * 0.8, 0, yaw); hoop.rotation.y = Math.PI / 2; hoop.scale.set(0.8, 1, 1); }
    const lid = mesh(new THREE.CylinderGeometry(r, r, 0.015, 18), metal, len * 0.75, 0.01, r * 0.5, yaw); lid.rotation.x = 0.1;
  } else { // nuts and bolts
    for (let i = 0; i < 4 + R() * 4; i++) mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 6), R() < 0.5 ? MAT.brass : MAT.darkSteel, (R() - 0.5) * 0.25, 0.008, (R() - 0.5) * 0.25, yaw).rotation.set((R() - 0.5) * 0.6, R() * 3, (R() - 0.5) * 0.6);
  }
  g.position.y -= 0.01; return g;
}
function cog(parent: THREE.Object3D, x: number, z: number, r: number, tilt: number) {
  const g = new THREE.Group(); g.position.set(x, groundHeight(x, z) - r * 0.35, z); g.rotation.set(tilt, 0.4, 0.2); parent.add(g);
  mesh(new THREE.CylinderGeometry(r, r, 0.12, 28), MAT.rust, 0, 0, 0, g);
  mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.3, 0.16, 16), MAT.darkSteel, 0, 0, 0, g);
  const N = 14; for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2, t = mesh(new THREE.BoxGeometry(0.14, 0.12, 0.16), MAT.rust, Math.cos(a) * (r + 0.05), 0, Math.sin(a) * (r + 0.05), g); t.rotation.y = -a; }
}
function crate(parent: THREE.Object3D, x: number, z: number, yaw: number) {
  const c = mesh(new THREE.BoxGeometry(0.5, 0.42, 0.5), MAT.wood, x, groundHeight(x, z) + 0.19, z, parent); c.rotation.y = yaw;
  for (const s of [-1, 1]) { const b = mesh(new THREE.BoxGeometry(0.52, 0.06, 0.06), MAT.darkSteel, 0, s * 0.15, 0.25, c); b.rotation.x = 0; mesh(new THREE.BoxGeometry(0.52, 0.06, 0.06), MAT.darkSteel, 0, s * 0.15, -0.25, c); }
}
function hexPad(parent: THREE.Object3D, p: THREE.Vector3) {
  const g = new THREE.Group(); g.position.set(p.x, MAP ? groundHeight(p.x, p.z) + 0.02 : 0.02, p.z); parent.add(g);
  // Opaque grounded foundation footing so terrain/lava never bleeds through an empty pad
  mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.06, 6), MAT.darkSteel, 0, -0.01, 0, g).castShadow = false;
  mesh(new THREE.CylinderGeometry(0.46, 0.49, 0.055, 6), MAT.steel, 0, 0.015, 0, g).castShadow = false;
  // Recessed central dynamo conduit well + chamfered brass socket collar + cross-bars + clamping lugs
  mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.018, 6), MAT.darkSteel, 0, 0.041, 0, g).castShadow = false;
  mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.022, 12), MAT.darkSteel, 0, 0.042, 0, g).castShadow = false;
  const collar = mesh(new THREE.TorusGeometry(0.18, 0.014, 6, 12), MAT.brass, 0, 0.052, 0, g);
  collar.rotation.x = Math.PI / 2; collar.castShadow = false;
  mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.03, 8), MAT.brass, 0, 0.046, 0, g).castShadow = false;
  for (const rot of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
    const bar = mesh(new THREE.BoxGeometry(0.36, 0.014, 0.028), MAT.darkSteel, 0, 0.048, 0, g);
    bar.rotation.y = rot; bar.castShadow = false;
  }
  // Brass bezel ring + 6 corner anchor bolts & radial clamp lugs
  const ring = mesh(new THREE.TorusGeometry(0.485, 0.028, 6, 6), MAT.brass, 0, 0.045, 0, g);
  ring.rotation.x = Math.PI / 2; ring.rotation.z = Math.PI / 6; ring.castShadow = false;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.026, 6), MAT.brass, Math.cos(a) * 0.47, 0.049, Math.sin(a) * 0.47, g).castShadow = false;
    const lug = mesh(new THREE.BoxGeometry(0.11, 0.016, 0.042), MAT.darkSteel, Math.cos(a) * 0.34, 0.046, Math.sin(a) * 0.34, g);
    lug.rotation.y = -a; lug.castShadow = false;
  }
  return g;
}


export interface Terrain {
  disposeMaterials(): void;
  ground: THREE.Mesh; skirt: THREE.Mesh; props: THREE.Group;
  /** the ground without its bump map (what reflection cube cameras see: see PrismLens.reflect) */
  groundFlat: THREE.MeshStandardMaterial; groundMat: THREE.MeshStandardMaterial;
  pebbles: THREE.InstancedMesh | null;
  /** the land past the play area (the game draws it in place of the skirt) */
  outer: THREE.Group;
  /** the ground mesh's heights, and the height under (x, z) read off them */
  grid: Grid; groundAt(x: number, z: number): number;
  zone: Zone;
}
/** the ground's height read off its own mesh (what the feet stand on, and far cheaper than the noise per call) */
export function groundAt(x: number, z: number): number { return GRID ? gridGround(GRID, x, z, groundHeight) : groundHeight(x, z); }
function setupGround(texelsPerUnit?: number) {
  GW = EXTENT.x1 - EXTENT.x0; GD = EXTENT.z1 - EXTENT.z0; GX = (EXTENT.x0 + EXTENT.x1) / 2; GZ = (EXTENT.z0 + EXTENT.z1) / 2;
  TEX_N = texelsPerUnit ?? (MAP ? 92 : 114); ZONE = zoneOf(MAP?.level.style); GRID = null;
}

/** The CPU-heavy heightfield and paint, transferred once from a level worker. */
export function bakeGroundPixels(): GroundPixels {
  setupGround();
  const ground = buildGround(), mat = ground.material as THREE.MeshStandardMaterial;
  const pixels = (texture: THREE.Texture) => {
    painted(texture);
    const canvas = texture.image as OffscreenCanvas;
    return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  };
  return { heights: GRID!.y, color: pixels(mat.map!), bump: pixels(mat.bumpMap!), glow: mat.emissiveMap ? pixels(mat.emissiveMap) : undefined };
}

/** Build the scenery for the current map. A prepared surface skips painting it on the UI thread. */
export function buildTerrain(opts: { pads?: boolean; texelsPerUnit?: number; prepared?: GroundPixels } = {}): Terrain {
  setupGround(opts.texelsPerUnit); MAT = makeMat();
  const ground = buildGround(opts.prepared), skirt = buildSkirt();
// the ground's bump map takes screen derivatives, which go to zero (and the normal to NaN) where the Prism's cube camera
// sees the plane edge-on: it captures the reflections with a bump-free copy
  const groundMat = ground.material as THREE.MeshStandardMaterial, groundFlat = groundMat.clone(); groundFlat.bumpMap = null;
  const props = new THREE.Group(); let pebbles: THREE.InstancedMesh | null = null;
{
  const R = rng(7), geos = [1, 2, 3, 4, 5, 6].map((s) => rockGeo(s, 1)), area = (GW * GD) / 216;
  let placed = 0;
  for (let i = 0; i < 400 * area && placed < 70 * area; i++) {
    const x = GX + (R() - 0.5) * (GW - 1), z = GZ + (R() - 0.5) * (GD - 1);
    if (Math.abs(roadDist(x, z).d) < 1.05) continue;
    if ([...PADS, TOWER_AT].some((p) => Math.hypot(p.x - x, p.z - z) < 0.95)) continue;
    const r = 0.06 + R() ** 2.5 * 0.34, m = mesh(geos[placed % 6], MAT.rock, x, groundHeight(x, z) + r * 0.15, z, props);
    m.scale.setScalar(r); m.rotation.y = R() * 6; placed++;
  }
  if (!MAP) {
    // scrap piles where the pipes used to stand
    const SR = rng(31); for (const [x, z] of [[-3.2, -2.3], [3.2, -3.4], [0.3, 2.6], [-5.8, 1.4], [5.9, 2.4]]) for (let k = 0; k < 3; k++) scrap(props, x + (SR() - 0.5) * 0.6, z + (SR() - 0.5) * 0.6, SR, k === 0 ? Math.floor(SR() * 2) : undefined);
    cog(props, -0.6, -3.3, 0.45, 1.25); cog(props, 6.2, -2.4, 0.38, 1.1); cog(props, -6.4, -2.8, 0.5, 0.95);
    crate(props, 2.9, 1.9, 0.3); crate(props, -3.3, 3.9, -0.4); crate(props, -2.7, -3.6, 0.9);
  } else { // the zone's props in clusters across the map, off the road and pads (the outpost's and the scrapyard's: scrap piles)
    const SR = rng(32), scrapPiles = ZONE.id === 'outpost' || ZONE.id === 'scrapyard', want = Math.round((ZONE.id === 'outpost' ? 8 : 14) * area); let piles = 0;
    for (let i = 0; i < 900 && piles < want; i++) {
      const x = GX + (SR() - 0.5) * (GW - 1), z = GZ + (SR() - 0.5) * (GD - 1);
      if (Math.abs(roadDist(x, z).d) < ROAD_HALF + 0.5 || PADS.some((p) => Math.hypot(p.x - x, p.z - z) < 1.2) || Math.hypot(x - MAP.base.x, z - MAP.base.z) < MAP.baseR + 0.5 || (CAVE && Math.hypot(x - CAVE.x, z - CAVE.z) < 3.8)) continue;
      if (scrapPiles && (ZONE.id === 'outpost' || SR() < 0.5)) {
        for (let k = 0, n = 3 + Math.floor(SR() * 4); k < n; k++) scrap(props, x + (SR() - 0.5) * 0.8, z + (SR() - 0.5) * 0.8, SR);
        if (SR() < 0.25) cog(props, x + 0.4, z - 0.3, 0.25 + SR() * 0.2, 1 + SR() * 0.3);
      } else for (let k = 0, n = 1 + Math.floor(SR() * 2); k < n; k++) zoneProps(ZONE, props, x + (SR() - 0.5) * 0.9, z + (SR() - 0.5) * 0.9, SR, groundHeight);
      piles++;
    }
  }
  if (opts.pads !== false) for (const p of PADS) hexPad(props, p);
  if (MAP && CAVE) { // the hive's cave, its vault run back to the slab's edge
    const tx = -CAVE.tx, tz = -CAVE.tz, lim = (v: number, lo: number, hi: number, d: number) => (d > 1e-3 ? (hi - v) / d : d < -1e-3 ? (lo - v) / d : 99);
    props.add(buildHive(groundHeight, Math.min(4, lim(CAVE.x, EXTENT.x0, EXTENT.x1, tx), lim(CAVE.z, EXTENT.z0, EXTENT.z1, tz))));
  }
  for (const b of BRIDGES) props.add(buildBridge(V(b.x, b.top, b.z), b.tx, b.tz, spanHalf() * 2, ROAD_HALF, groundHeight));
  // loose gravel: one instanced mesh, thick on the road shoulders and scattered across the rock
  const N = Math.round(1400 * area), peb = new THREE.InstancedMesh(rockGeo(11, 1), MAT.rock, N), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let n = 0;
  for (let i = 0; i < 9000 * area && n < N; i++) {
    const x = GX + (R() - 0.5) * GW, z = GZ + (R() - 0.5) * GD, ad = Math.abs(roadDist(x, z).d);
    // (a carved road gathers its rubble at the foot of its walls, none on the walls themselves)
    const want = INSET > 0 ? (ad < ROAD_HALF - 0.22 ? 0.08 : ad < ROAD_HALF - 0.01 ? 0.9 : ad < ROAD_HALF + CUT_WALL + 0.03 ? 0 : 0.25)
      : ad < ROAD_HALF - 0.25 ? 0.12 : ad < ROAD_HALF + 0.25 ? 0.9 : 0.25;
    if (R() > want || [...PADS, TOWER_AT].some((p) => Math.hypot(p.x - x, p.z - z) < 0.6)) continue;
    const r = 0.015 + R() ** 3 * 0.05;
    m4.compose(V(x, groundHeight(x, z) + r * 0.2, z), q.setFromEuler(e.set(R() * 3, R() * 6, R() * 3)), V(r, r, r));
    peb.setMatrixAt(n++, m4);
  }
  pebbles = peb; peb.count = n; peb.castShadow = true; peb.receiveShadow = true; props.add(peb);
}
  const outer = buildOuter();
  const materials = new Set([groundMat, groundFlat, skirt.material as THREE.MeshStandardMaterial,
    (outer.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial, ...Object.values(MAT)]);
  function disposeMaterials() {
    const textures = new Set<THREE.Texture>();
    for (const mat of materials) {
      for (const value of [mat.map, mat.bumpMap, mat.emissiveMap]) if (value) textures.add(value);
      mat.dispose();
    }
    for (const texture of textures) texture.dispose();
  }
  return { ground, skirt, outer, disposeMaterials, props, groundFlat, groundMat, pebbles, grid: GRID!, groundAt, zone: ZONE };
}
