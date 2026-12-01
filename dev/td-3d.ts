// Dynamo Defense 3D test (dev only): one Warrior alien and one Tesla tower (L3), built in code with three.js,
// on a small code-built patch of ground. Answers "would 3D look better than our cut-out puppets?" without
// touching the game. URL: ?cam=top|tilt|iso&zoom=game|close&light=day|dusk&px=1|2&anim=still|idle|walk&spin=1
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import { V, clamp, smooth, rng, h2, vnoise, fbm, worley, hex, mix, paint, type RGB } from '../src/games/towerdefense/render3d/util';
import { Warrior } from '../src/games/towerdefense/render3d/warrior';
import { Glider } from '../src/games/towerdefense/render3d/glider';
import { Broodmother } from '../src/games/towerdefense/render3d/brood';
import { SPECIES, makeSpecies, type SpeciesId } from '../src/games/towerdefense/render3d/species';
import { Outpost, type Head } from '../src/games/towerdefense/render3d/outpost';
import { Lobber, type Munition } from '../src/games/towerdefense/render3d/lob';
import { Flamethrower, Mortar, PRISM_CHARGE, PrismLens } from '../src/games/towerdefense/render3d/towers';
import { hookShadowOnly } from '../src/games/towerdefense/render3d/shadow';
import { buildCables, type Cables } from '../src/games/towerdefense/render3d/cables';
import { zoneOf, zoneProps } from '../src/games/towerdefense/render3d/zones';
import type { PowerKind } from '../src/games/towerdefense/render/cableArt';
import type { Alien, AlienEnv } from '../src/games/towerdefense/render3d/kit';
import { Bolt, TeslaTower } from '../src/games/towerdefense/render3d/tesla';
import { RailHoles, RailTrace } from '../src/games/towerdefense/render3d/rail';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { mergeStatic } from '../src/games/towerdefense/render3d/merge';
import { Wave } from '../src/games/towerdefense/render3d/wave';
import { AnimLayout } from '../src/games/towerdefense/render3d/anim';
import { ROAD, ROAD_S, ROAD_HALF, roadAt, roadDist, groundHeight, gridGround, TOWER_AT, PADS, EXTENT, MAP, BRIDGES, CAVE, caveFrame, spanHalf, setMap, setInset, setHills, type Grid } from '../src/games/towerdefense/render3d/env';
import { buildBridge } from '../src/games/towerdefense/render3d/bridge';
import { buildHive } from '../src/games/towerdefense/render3d/hive';

// ---------- params ----------
const Q = new URLSearchParams(location.search);
// a campaign map (?map=Outpost I) instead of the hero diorama; ?inset= sinks its road (world units)
if (Q.has('inset')) setInset(Number(Q.get('inset'))); if (Q.has('hills')) setHills(Number(Q.get('hills')));
setMap(Q.get('map'));
// the crowd's animation in a worker (?worker=0 poses it on the page): see startAnim
const ANIM_WORKER = Q.get('worker') !== '0' && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
const ANIM = { worker: null as Worker | null, layout: null as AnimLayout | null, linked: false, queue: [] as Array<{ p: Float64Array; bones: Float32Array | null }>, back: [] as ArrayBuffer[], backBones: [] as ArrayBuffer[], state: 'idle' as 'idle' | 'waiting' | 'ready', skipTick: false, ms: 0, msg: '' };
const S = { // (a campaign map opens zoomed out to all of it)
  cam: Q.get('cam') ?? 'tilt', zoom: Q.get('zoom') ?? (MAP ? 'game' : 'close'), light: Q.get('light') ?? 'dusk', power: Q.get('power') ?? 'ok',
  px: Number(Q.get('px') ?? 1), anim: Q.get('anim') ?? 'idle', spin: Q.get('spin') === '1', bloom: Q.get('bloom') ?? 'on', wave: Q.get('wave') ?? '0', res: Q.get('res') ?? 'full', enemy: Q.get('enemy') ?? 'warrior', level: Q.get('level') ?? '3', tower: Q.get('tower') ?? 'tesla', head: Q.get('head') ?? 'gatling', damage: Q.get('damage') ?? '0',
};

// ---------- renderer / scene ----------
const canvas = document.getElementById('gl') as HTMLCanvasElement;
// no MSAA on the canvas: every frame goes through the composer, whose targets carry the image; the canvas only gets
// the final full-screen copy
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('shot') });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
// shadows render once per frame (the loop flags them), not again for every cube-map face the Prism captures
renderer.shadowMap.autoUpdate = false; hookShadowOnly(renderer); // the crowd's depth-only shadow skins
// the refraction behind glass is blurred by its roughness anyway: half-resolution costs nothing visible
renderer.transmissionResolutionScale = 0.5;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.matrixWorldAutoUpdate = false; // frameBody updates world matrices once, before every render pass
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);

const hemi = new THREE.HemisphereLight(0xbfd0e6, 0x3a3026, 1);
const sun = new THREE.DirectionalLight(0xffe6c4, 2.4);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 60 }); sun.shadow.camera.updateProjectionMatrix();
scene.add(hemi, sun, sun.target);
/** the sun's shadow map covers only what the view can see (plus whatever can cast into it from the sun's side), at the
 *  same texel density as the old fixed 22-unit square at 2048 (~93 texels a unit), so it looks the same while drawing
 *  a much smaller map. Snapped to whole texels so it doesn't shimmer; refitted only when the view or the sun moves */
const SHADOW_DENSITY = 2048 / 22, CASTER_H = 2.2;
let shadowKey = '', shadowTick = 0;
/** bench: a smaller cap on the shadow map (0: none) */
let shadowCap = 0;
/** a map's power cables (td-3d-cables.ts) */
let CABLES: Cables | null = null;
const _sc = [new THREE.Vector3(), new THREE.Vector3()], _lm = new THREE.Matrix4(), _lp = new THREE.Vector3();
function fitShadow() {
  const key = camera.matrixWorld.elements.join() + camera.projectionMatrix.elements.join() + sun.position.toArray().join();
  if (key === shadowKey) return; shadowKey = key;
  _lm.lookAt(sun.position, sun.target.position, V(0, 1, 0)).setPosition(sun.position).invert(); // world to light view
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const dir = sun.position.clone().sub(sun.target.position).normalize();
  for (const nx of [-1, 1]) for (const ny of [-1, 1]) {
    _sc[0].set(nx, ny, -1).unproject(camera); _sc[1].set(nx, ny, 1).unproject(camera);
    const d = _sc[1].clone().sub(_sc[0]);
    for (const y of [0, CASTER_H]) {
      const k = Math.abs(d.y) < 1e-6 ? 0 : (y - _sc[0].y) / d.y, p = _sc[0].clone().addScaledVector(d, k);
      // the ground under the view, and the tops of anything standing up to CASTER_H toward the sun that shades it
      for (const q of [p, p.clone().addScaledVector(dir, y > 0 ? CASTER_H / Math.max(0.2, dir.y) : 0)]) {
        _lp.copy(q).applyMatrix4(_lm); x0 = Math.min(x0, _lp.x); x1 = Math.max(x1, _lp.x); y0 = Math.min(y0, _lp.y); y1 = Math.max(y1, _lp.y);
      }
    }
  }
  // a whole map in view: a 2048 map spread over it (still more texels a unit than the screen has pixels)
  const ext = Math.max(x1 - x0, y1 - y0) + 0.5, cap = shadowCap || (MAP ? 2048 : 4096), size = Math.min(cap, 2 ** Math.ceil(Math.log2(Math.max(256, ext * SHADOW_DENSITY))));
  const density = Math.min(SHADOW_DENSITY, size / ext), half = size / density / 2, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, texel = 1 / density;
  const sx = Math.round(cx / texel) * texel, sy = Math.round(cy / texel) * texel, cam = sun.shadow.camera;
  Object.assign(cam, { left: sx - half, right: sx + half, bottom: sy - half, top: sy + half }); cam.updateProjectionMatrix();
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
}

// ---------- road ----------
// ---------- ground ----------
const GW = EXTENT.x1 - EXTENT.x0, GD = EXTENT.z1 - EXTENT.z0, GX = (EXTENT.x0 + EXTENT.x1) / 2, GZ = (EXTENT.z0 + EXTENT.z1) / 2;
/** ground mesh vertices a unit (and texture texels a unit) */
const GRID_N = 15, TEX_N = MAP ? 92 : 114;
/** the map's environment kit (td-3d-zones.ts): its ground, stones and props; the diorama is the outpost */
const ZONE = zoneOf(MAP?.level.style);
const ALIEN_AT = MAP ? (() => { const p = roadAt(ROAD_S[ROAD_S.length - 1] * 0.5); return V(p.x, 0, p.z); })() : V(1.25, 0, -0.08);
/** the ground's height read off its own mesh (what the feet stand on, and far cheaper than the noise per call) */
let GRID: Grid | null = null;
function groundAt(x: number, z: number): number { return GRID ? gridGround(GRID, x, z, groundHeight) : groundHeight(x, z); }
/** the ground between the roads for a zone with its own pattern (the outpost's is the cracked rock above): its colour,
 *  its height for the bump map, and how much it glows */
function zoneGround(x: number, z: number, px: number, py: number, n: number, n2: number, rock: RGB, rockH: number, edgeW: number, crack: number) {
  const A = hex(ZONE.rockA), B = hex(ZONE.rockB), C = hex(ZONE.crack), ACC = hex(ZONE.accent);
  let lava = 0;
  switch (ZONE.pattern) {
    case 'plates': { // riveted deck plates and grates, rust bleeding across them
      const S = 0.85, u = x / S, v = z / S, iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, id = h2(iu, iv, 71);
      const seam = Math.min(fu, 1 - fu, fv, 1 - fv), rivet = [[0.08, 0.08], [0.92, 0.08], [0.08, 0.92], [0.92, 0.92], [0.5, 0.08], [0.5, 0.92]].some(([a, b]) => Math.hypot(fu - a, fv - b) < 0.035);
      const plate = smooth(0.42, 0.5, fbm(x * 0.35 + 9, z * 0.35, 83)); // patches of deck plate over packed grit and slag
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
      lava = smooth(0.03, 0.006, edgeW) * flow;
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
      lava = smooth(0.03, 0.0, Wv.f2 - Wv.f1) * smooth(0.45, 0.7, fbm(x * 0.6, z * 0.6, 81)) * ZONE.blight;
      rock = mix(rock, hex(0x2a1d30), smooth(0.5, 0.75, fbm(x * 0.5, z * 0.5, 82)) * 0.5);
      rock = mix(rock, ACC, lava * 0.8);
      break;
    }
  }
  void px; void py;
  return { rock, rockH, lava };
}
function buildGround(): THREE.Mesh {
  const sx = Math.round(GW * GRID_N), sz = Math.round(GD * GRID_N);
  const geo = new THREE.PlaneGeometry(GW, GD, sx, sz); geo.rotateX(-Math.PI / 2); geo.translate(GX, 0, GZ);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, groundHeight(pos.getX(i), pos.getZ(i)));
  GRID = { y: Float32Array.from({ length: pos.count }, (_, i) => pos.getY(i)), x0: pos.getX(0), z0: pos.getZ(0), dx: pos.getX(1) - pos.getX(0), dz: pos.getZ(sx + 1) - pos.getZ(0), nx: sx + 1, nz: sz + 1 };
  geo.computeVertexNormals();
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
  const bc = document.createElement('canvas'); bc.width = TW; bc.height = TH;
  const bctx = bc.getContext('2d')!, bimg = bctx.createImageData(TW, TH);
  // a map's relief, read off the mesh: hollows gather dark grit and crests weather pale (cavity, like baked AO), and
  // steep faces show bare banded rock
  const H = (x: number, z: number) => gridGround(GRID!, clamp(x, EXTENT.x0 + 0.01, EXTENT.x1 - 0.01), clamp(z, EXTENT.z0 + 0.01, EXTENT.z1 - 0.01), () => 0);
  const tex = paint(TW, TH, (px, py) => {
    const x = px * kx + X0, z = py * kz + Z0, d = D(px, py), ad = Math.abs(d);
    const n = fbm(x * 1.6, z * 1.6, 1), n2 = fbm(x * 6, z * 6, 2);
    // rock: cracked plates (cellular), each plate its own shade, worn toward its edges, fine cracks inside
    const wx = x * 1.5 + (fbm(x * 2, z * 2, 40) - 0.5) * 0.5, wz = z * 1.5 + (fbm(x * 2, z * 2, 41) - 0.5) * 0.5;
    const W = worley(wx, wz, 50), edgeW = W.f2 - W.f1;
    const crack = smooth(0.07, 0.015, edgeW);
    const fine = smooth(0.025, 0.0, Math.abs(fbm(x * 3.2, z * 3.2, 8) - 0.5)) * 0.6;
    let rock = mix(ROCK_A, ROCK_B, 0.25 + W.id * 0.55 + (n2 - 0.5) * 0.35);
    rock = mix(rock, mix(rock, ROCK_A, 0.6), smooth(0.25, 0.07, edgeW));
    if (ZONE.id === 'outpost') rock = mix(rock, MOSS, smooth(0.55, 0.8, fbm(x * 0.35 + 7, z * 0.35, 4)) * 0.55 * smooth(2, 7, x));
    rock = mix(rock, CRACK, clamp(crack * 0.95 + fine, 0, 0.95));
    let rockH = 0.55 + W.id * 0.15 + smooth(0.0, 0.25, edgeW) * 0.25 - crack * 0.5 - fine * 0.3 + n2 * 0.1, lava = 0;
    if (ZONE.pattern !== 'cracked') ({ rock, rockH, lava } = zoneGround(x, z, px, py, n, n2, rock, rockH, edgeW, crack));
    // road: packed dirt, wheel ruts, scattered grit and small stones
    const P = worley(x * 9, z * 9, 60), stone = smooth(0.26, 0.14, P.f1) * (P.id > 0.8 ? 1 : 0);
    let dirt = mix(DIRT_A, DIRT_B, smooth(0.25, 0.8, fbm(x * 2.2, z * 2.2, 11)) * 0.7 + n2 * 0.3);
    const rut = Math.exp(-((ad - 0.33) ** 2) / 0.006) * (0.55 + 0.45 * fbm(x * 4, z * 4, 12));
    dirt = mix(dirt, RUT, rut * 0.75);
    dirt = mix(dirt, mix(hex(0x4a4038), hex(0x7a6c5c), (P.id - 0.8) * 5), stone * 0.7 * (1 - rut * 0.6));
    const shoulder = smooth(ROAD_HALF - 0.25, ROAD_HALF + 0.05, ad) * (1 - smooth(ROAD_HALF + 0.05, ROAD_HALF + 0.4, ad));
    const g = mix(dirt, GRAVEL, shoulder * smooth(0.45, 0.65, n2 + h2(px, py, 3) * 0.3));
    const dirtH = 0.4 + n2 * 0.15 - rut * 0.2 + stone * 0.3;
    const edge = smooth(ROAD_HALF - 0.05 + (n - 0.5) * 0.3, ROAD_HALF + 0.25 + (n - 0.5) * 0.3, ad);
    if (MAP) {
      const h0 = H(x, z), r = 0.45, around = (H(x + r, z) + H(x - r, z) + H(x, z + r) + H(x, z - r)) / 4, cav = clamp((h0 - around) * 9, -1, 1);
      const sx = (H(x + 0.08, z) - H(x - 0.08, z)) / 0.16, sz = (H(x, z + 0.08) - H(x, z - 0.08)) / 0.16, steep = smooth(0.55, 1.2, Math.hypot(sx, sz));
      rock = mix(rock, cav < 0 ? mix(rock, CRACK, 0.5) : mix(rock, hex(0x6d655c), 0.55), Math.abs(cav) * 0.8);
      const band = 0.5 + 0.5 * Math.sin(h0 * 16 + (fbm(x * 0.8, z * 0.8, 77) - 0.5) * 9);
      rock = mix(rock, mix(hex(0x342e29), hex(0x4f463e), band), steep * 0.6); rockH = rockH * (1 - steep) + band * steep;
    }
    let c = mix(g, rock, edge), hgt = dirtH + (rockH - dirtH) * edge;
    if (MAP && CAVE) { // the hive's blight creeping out of the cave: purple-black crust with glowing veins
      const f = caveFrame(x, z), dm = Math.hypot(f.back < 0 ? f.back * 0.75 : f.back * 0.25, f.side * 0.85) + (fbm(x * 0.9, z * 0.9, 63) - 0.5) * 1.6;
      const cr = smooth(3.6, 1.2, dm);
      if (cr > 0) {
        // veins: a warped cell network, thick near the mouth, broken up and thinning outward
        const Wv = worley(x * 2.2 + (fbm(x * 1.3, z * 1.3, 64) - 0.5) * 2.5, z * 2.2 + (fbm(x * 1.3, z * 1.3, 66) - 0.5) * 2.5, 65);
        const vein = smooth(0.03 + 0.05 * cr, 0.0, Wv.f2 - Wv.f1) * smooth(0.25, 0.8, cr) * smooth(0.35, 0.6, fbm(x * 1.6, z * 1.6, 67) + cr * 0.3);
        c = mix(c, mix(hex(0x1c0f22), hex(0x3a1c44), Wv.id * 0.6 + n2 * 0.3), cr * 0.85); c = mix(c, hex(0xb05ce8), vein * 0.85);
        hgt = hgt * (1 - cr) + (0.35 + (1 - Wv.f1) * 0.3 + vein * 0.2) * cr;
      }
    }
    // build-pad aprons are swept flat
    for (const p of [...PADS, TOWER_AT]) {
      const r = Math.hypot(x - p.x, z - p.z), k = (1 - smooth(0.55, 0.75, r)) * 0.9;
      c = mix(c, mix(hex(0x3b3630), hex(0x57504a), n2), k); hgt += (0.5 - hgt) * k;
    }
    if (glow) { const k = lava * edge, i3 = (py * TW + px) * 3; glow[i3] = 255 * k; glow[i3 + 1] = (ZONE.pattern === 'basalt' ? 90 : 60) * k; glow[i3 + 2] = (ZONE.pattern === 'basalt' ? 15 : 255) * k; }
    const grit = (h2(px, py, 1) - 0.5) * 12, i4 = (py * TW + px) * 4, hv = clamp(hgt + (h2(px, py, 4) - 0.5) * 0.06, 0, 1) * 255;
    bimg.data[i4] = bimg.data[i4 + 1] = bimg.data[i4 + 2] = hv; bimg.data[i4 + 3] = 255;
    return [c[0] + grit, c[1] + grit, c[2] + grit];
  });
  bctx.putImageData(bimg, 0, 0);
  const bump = new THREE.CanvasTexture(bc); bump.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, bumpMap: bump, bumpScale: 3, roughness: ZONE.pattern === 'plates' ? 0.7 : 0.95, metalness: ZONE.pattern === 'plates' ? 0.3 : 0 });
  if (glow) {
    const ec = document.createElement('canvas'); ec.width = TW; ec.height = TH; const eg = ec.getContext('2d')!, ei = eg.createImageData(TW, TH);
    for (let i = 0, j = 0; i < glow.length; i += 3, j += 4) { ei.data[j] = glow[i]; ei.data[j + 1] = glow[i + 1]; ei.data[j + 2] = glow[i + 2]; ei.data[j + 3] = 255; }
    eg.putImageData(ei, 0, 0); const et = new THREE.CanvasTexture(ec); et.colorSpace = THREE.SRGBColorSpace;
    mat.emissiveMap = et; mat.emissive.set(0xffffff); mat.emissiveIntensity = ZONE.pattern === 'basalt' ? 1.8 : 1.6;
  }
  const m = new THREE.Mesh(geo, mat); m.receiveShadow = true;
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

// ---------- shared materials ----------
function metalTex(base: number, seed: number, scratch = 0.5) {
  const B = hex(base);
  return paint(256, 256, (x, y) => {
    const n = fbm(x / 22, y / 22, seed), s = Math.abs(vnoise(x / 2.5, y / 60, seed + 3) - 0.5) < 0.012 ? scratch : 0;
    const k = 0.75 + n * 0.45 + s * 0.4 + (h2(x, y, seed) - 0.5) * 0.08;
    return [B[0] * k, B[1] * k, B[2] * k];
  });
}
const MAT = {
  steel: new THREE.MeshStandardMaterial({ map: metalTex(0x6b6862, 1), metalness: 0.75, roughness: 0.48 }),
  darkSteel: new THREE.MeshStandardMaterial({ map: metalTex(0x3a3835, 2), metalness: 0.7, roughness: 0.55 }),
  brass: new THREE.MeshStandardMaterial({ map: metalTex(0xb58a45, 3, 0.3), metalness: 0.9, roughness: 0.35 }),
  copper: new THREE.MeshStandardMaterial({ map: metalTex(0xc0683a, 4, 0.2), metalness: 0.9, roughness: 0.3 }),
  rust: new THREE.MeshStandardMaterial({ map: metalTex(0x7a4a2c, 5, 0.1), metalness: 0.4, roughness: 0.75 }),
  rock: new THREE.MeshStandardMaterial({ map: metalTex(ZONE.stone, 9, 0), roughness: 0.95, flatShading: true }),
  wood: new THREE.MeshStandardMaterial({ map: paint(128, 128, (x, y) => { const k = 0.75 + fbm(x / 40, y / 3, 6) * 0.5 - (y % 32 < 2 ? 0.35 : 0); return [120 * k, 84 * k, 52 * k]; }), roughness: 0.85 }),
};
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
  const plate = mesh(new THREE.CylinderGeometry(0.5, 0.52, 0.05, 6), new THREE.MeshStandardMaterial({ color: 0x8a6a3a, metalness: 0.5, roughness: 0.6, transparent: true, opacity: 0.45 }), 0, 0, 0, g);
  plate.castShadow = false;
  const ring = mesh(new THREE.TorusGeometry(0.5, 0.025, 6, 6), MAT.brass, 0, 0.03, 0, g); ring.rotation.x = Math.PI / 2; ring.rotation.z = Math.PI / 6;
  return g;
}

// ---------- assemble ----------
let PEBBLES: THREE.InstancedMesh | null = null; // the bench switches them off
const ground = buildGround(); scene.add(ground, buildSkirt());
// the ground's bump map takes screen derivatives, which go to zero (and the normal to NaN) where the Prism's cube camera
// sees the plane edge-on: it captures the reflections with a bump-free copy
const groundMat = ground.material as THREE.MeshStandardMaterial, groundFlat = groundMat.clone(), groundBump = groundMat.bumpMap; groundFlat.bumpMap = null;
const props = new THREE.Group(); scene.add(props);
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
  for (const p of PADS) hexPad(props, p);
  if (MAP && CAVE) { // the hive's cave, its vault run back to the slab's edge
    const tx = -CAVE.tx, tz = -CAVE.tz, lim = (v: number, lo: number, hi: number, d: number) => (d > 1e-3 ? (hi - v) / d : d < -1e-3 ? (lo - v) / d : 99);
    props.add(buildHive(groundHeight, Math.min(4, lim(CAVE.x, EXTENT.x0, EXTENT.x1, tx), lim(CAVE.z, EXTENT.z0, EXTENT.z1, tz))));
  }
  if (MAP) { CABLES = buildCables(MAP.level, new Set(PADS.map((_, i) => i)), groundHeight); props.add(CABLES.root); } // every pad has a tower in the full wave
  for (const b of BRIDGES) props.add(buildBridge(V(b.x, b.top, b.z), b.tx, b.tz, spanHalf() * 2, ROAD_HALF, groundHeight));
  // loose gravel: one instanced mesh, thick on the road shoulders and scattered across the rock
  const N = Math.round(1400 * area), peb = new THREE.InstancedMesh(rockGeo(11, 1), MAT.rock, N), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let n = 0;
  for (let i = 0; i < 9000 * area && n < N; i++) {
    const x = GX + (R() - 0.5) * GW, z = GZ + (R() - 0.5) * GD, ad = Math.abs(roadDist(x, z).d);
    const want = ad < ROAD_HALF - 0.25 ? 0.12 : ad < ROAD_HALF + 0.25 ? 0.9 : 0.25;
    if (R() > want || [...PADS, TOWER_AT].some((p) => Math.hypot(p.x - x, p.z - z) < 0.6)) continue;
    const r = 0.015 + R() ** 3 * 0.05;
    m4.compose(V(x, groundHeight(x, z) + r * 0.2, z), q.setFromEuler(e.set(R() * 3, R() * 6, R() * 3)), V(r, r, r));
    peb.setMatrixAt(n++, m4);
  }
  PEBBLES = peb; peb.count = n; peb.castShadow = true; peb.receiveShadow = true; props.add(peb);
}
const tesla = new TeslaTower(scene, TOWER_AT);
const flamer = new Flamethrower(scene, TOWER_AT), prism = new PrismLens(scene, TOWER_AT), mortar = new Mortar(scene, TOWER_AT);
const outpost = new Outpost(scene, TOWER_AT); outpost.setHead(S.head as Head); outpost.setDamage(Number(S.damage));
const TOWERS: Record<string, { root: THREE.Object3D }> = { tesla, flamer, prism, mortar, outpost };
const TOWER_NAME: Record<string, string> = { tesla: 'Tesla', flamer: 'Flamethrower', prism: 'Prism Lens', mortar: 'Mortar', outpost: 'Outpost' };
/** show one tower on the pad; the weapon buttons switch to the tower that fires them */
function pickTower(k = S.tower) { S.tower = k; for (const [n, tw] of Object.entries(TOWERS)) tw.root.visible = n === k; for (const tw of [tesla, flamer, prism, mortar]) tw.setLevel(Number(S.level)); }
function useTower(k: string) { if (S.tower !== k) { pickTower(k); buildBar(); } }
/** the turret, wearing the head that fires this weapon */
function useHead(h: Head) { useTower('outpost'); if (outpost.head !== h) { S.head = h; outpost.setHead(h); buildBar(); } outpost.update(0, 0, alien.centre); }
// merge each tower's static parts (and the props) into a few draws; each tower is first run through every level and
// its full firing cycle so anything that ever moves stays a separate mesh
{
  const R = rng(5), aims = [V(1.2, 0.1, 0), V(-0.5, 0.1, 1.4), V(0.3, 0.6, -1.6), V(-1.6, 0.1, -0.4)].map((p) => p.add(TOWER_AT));
  const sweep = (setLevel: (l: number) => void, step: (t: number, i: number) => void) => (check: () => void) => {
    for (let l = 1; l <= 5; l++) { setLevel(l); check(); for (let i = 0; i < 480; i++) { step(i / 120, i); if (i % 8 === 0) check(); } }
  };
  const stats: string[] = [];
  const run = (name: string, root: THREE.Object3D, ex: (check: () => void) => void) => { if (Q.get('merge') === 'off') return; const r = mergeStatic(root, ex, (o) => !!o.userData.live); stats.push(`${name} ${r.before}→${r.after} ${JSON.stringify(r.reasons)}`); };
  run('tesla', tesla.root, sweep((l) => tesla.setLevel(l), (t, i) => tesla.update(t, R, i % 120 < 60)));
  run('flamer', flamer.root, sweep((l) => flamer.setLevel(l), (t, i) => flamer.update(t, 1 / 120, aims[(i / 120) | 0], i % 120 < 70, 1.2)));
  run('prism', prism.root, sweep((l) => prism.setLevel(l), (t, i) => { if (i === 0) prism.fire(() => aims[0], () => {}); prism.update(t, 1 / 120, camera); }));
  run('mortar', mortar.root, sweep((l) => mortar.setLevel(l), (t, i) => { mortar.update(t, 1 / 120, aims[(i / 120) | 0]); if (i % 240 === 10) mortar.fire(); }));
  run('outpost', outpost.root, (check) => { for (const h of ['gatling', 'fireball', 'rail'] as Head[]) for (let d = 0; d <= 2; d++) { outpost.setHead(h); outpost.setDamage(d); check(); for (let i = 0; i < 360; i++) { outpost.update(i / 120, 1 / 120, aims[(i / 90) | 0]); if (i % 120 === 5) outpost.fire(); if (i % 8 === 0) check(); } } outpost.setHead(S.head as Head); outpost.setDamage(Number(S.damage)); });
  run('props', props, () => {});
  (window as unknown as Record<string, unknown>).__merge = stats;
}
pickTower();
// the road as arc length → point/tangent, for the alien's walk
const ENV: AlienEnv = { scene, ground: groundAt, path: roadAt, length: ROAD_S[ROAD_S.length - 1] }, S_AT = roadDist(ALIEN_AT.x, ALIEN_AT.z).s;
const warrior = new Warrior(ENV, S_AT);
const glider = new Glider(ENV, S_AT); if (Q.has('yaw')) glider.faceYaw = THREE.MathUtils.degToRad(Number(Q.get('yaw')));
const ALIENS: Record<string, Alien> = { warrior, glider, brood: new Broodmother(ENV, S_AT), ...Object.fromEntries((Object.keys(SPECIES) as SpeciesId[]).map((k) => [k, makeSpecies(k, ENV, S_AT)])) };
let alien: Alien = ALIENS[S.enemy] ?? warrior;
// full-wave stress scene: built on demand (?wave=1, or the Wave button), the hero tower and alien hidden meanwhile
let wave: Wave | null = null;
function setWave(on: boolean) {
  S.wave = on ? '1' : '0';
  if (on && !wave) {
    const opts = { detail: Number(Q.get('detail') ?? 0.3), batch: Q.get('batch') !== '0', skin: Q.get('skin') !== '0' };
    if (ANIM_WORKER) startAnim(opts); // the worker builds its copy alongside the page's
    wave = new Wave(ENV, scene, camera, { ...opts, map: MAP ? { pads: PADS, base: MAP.base } : undefined });
  }
  wave?.setVisible(on);
  for (const tw of Object.values(TOWERS)) tw.root.visible = !on && tw === TOWERS[S.tower];
  for (const a of Object.values(ALIENS)) a.setVisible(!on && a === alien);
  // the hero weapons' flash lights are always in the shaders' light loops, lit or not: off while the wave shows
  zapLight.visible = !on; lob.setLights(!on);
  if (on) S.zoom = 'game';
}
function pickAlien() { alien = ALIENS[S.enemy] ?? warrior; for (const a of Object.values(ALIENS)) { a.setVisible(a === alien); a.rebuild(); } lob.clear(); holes.clear(); }
const lob = new Lobber(scene, groundHeight);
// launch points: the Fireball turret off the near edge, a Mortar off the far side
const LAUNCH: Record<Munition, THREE.Vector3> = { fire: V(-2.3, 0.3, 1.5), mortar: V(2.2, 0.2, -1.7) }; // fire now leaves from the turret's launcher
const FLIGHT: Record<Munition, number> = { fire: 0.8, mortar: 1.5 };
const SIZE: Record<string, number> = { Warrior: 0.16, Glider: 0.08, Broodmother: 0.24, ...Object.fromEntries(Object.values(SPECIES).map((sp) => [sp.name, sp.size])) };
const lead = new THREE.Vector3(), prevC = new THREE.Vector3(); let leadReady = false;
function lobAt(kind: Munition, kill: boolean) {
  if (alien.isGibbed) return;
  if (alien.flying) { info2 = `${kind === 'fire' ? 'Fireball' : 'Mortar'} is ground only: it can't hit a Glider`; return; }
  const target = alien.centre.clone().addScaledVector(lead, FLIGHT[kind]); target.y = groundHeight(target.x, target.z);
  const me = alien;
  let from = LAUNCH[kind];
  if (kind === 'mortar') { useTower('mortar'); mortar.update(0, 1, target); from = mortar.muzzle(); mortar.fire(); }
  else { useHead('fireball'); outpost.update(0, 1, target); from = outpost.muzzle().p; outpost.fire(); }
  lob.launch(kind, from, target, FLIGHT[kind], (p) => {
    if (me !== alien || me.isGibbed) return;
    const d = Math.hypot(me.centre.x - p.x, me.centre.z - p.z), reach = kind === 'mortar' ? 0.7 : 0.5;
    if (d > reach) return;
    const from = p.clone(), w = kind === 'mortar' ? 'blast' : kill ? 'fireball' : 'fire', r = SIZE[me.name] ?? 0.15;
    if (kill) me.gib(from, w); else me.hit(from, 1 - d / reach * 0.5, w);
    if (kind === 'fire') lob.ignite(() => (me === alien ? me.centre.clone().add(V(0, -r * 0.3, 0)) : null), r * 0.55, kill ? 4.5 : 2.4, true);
  });
}
let info2 = '';
const zapBolt = new Bolt(0.011, 0.2); scene.add(zapBolt.group); zapBolt.visible = false;
const zapLight = new THREE.PointLight(0x4aa8ff, 0, 3, 1.5); scene.add(zapLight);
let zapT = 0, zapReT = 0;
function drawZap(R: () => number) {
  const end = alien.centre.clone().add(V(0, alien.flying ? 0 : 0.06, 0));
  zapBolt.visible = zapT > 0; zapLight.intensity = zapT > 0 ? 2.6 * (0.7 + 0.3 * R()) : 0; zapLight.position.copy(end);
  // re-strike about 20 times a second; the bolt keeps an afterimage of the last one
  if (zapT > 0 && (zapReT -= 1 / 60) <= 0) { zapBolt.set(tesla.orbAt, end, R, 16, 0.13, 4, 0.16); zapReT = 0.05; }
}
function zap(kill: boolean) { if (alien.isGibbed) return; useTower('tesla'); const lvl = Math.round(1 + (Number(S.level) - 1) / 2); /* spasm tiers 1-3 across levels 1-5 */ zapT = kill ? 0.45 : 0.3; if (kill) alien.gib(TOWER_AT, 'lightning', lvl); else alien.hit(TOWER_AT, 1, 'lightning'); }
// ---------- Prism laser: a heavy beam from the Prism Lens crystal; a core and a soft halo, both additive
function laser(kill: boolean) {
  if (alien.isGibbed || prism.busy) return; useTower('prism'); const me = alien;
  prism.fire(() => me.centre.clone().add(V(0, me.flying ? 0 : 0.05, 0)), () => { if (me !== alien || me.isGibbed) return; const at = prism.beamAt; if (kill) me.gib(at, 'laser'); else me.hit(at, 1, 'laser'); });
}
// ---------- Railgun: the turret's slug goes straight through, punching a hole in every part on its line
const holes = new RailHoles(), trace = new RailTrace(); scene.add(trace.group);
function rail(kill: boolean) {
  if (alien.isGibbed) return;
  // from the turret's rails, across the road
  const aim = alien.centre.clone().add(V(0, alien.flying ? 0 : 0.01, 0));
  useHead('rail'); outpost.update(0, 1, aim); const from = outpost.muzzle().p; outpost.fire();
  const dir = aim.clone().sub(from).normalize(), r = (SIZE[alien.name] ?? 0.15) * (kill ? 0.3 : 0.2);
  holes.punch(alien.roots(), from, dir, r);
  trace.fire(from, aim.clone().addScaledVector(dir, 3));
  if (kill) alien.gib(from, 'rail'); else alien.hit(from, 1, 'rail');
}
let flameT = 0;
/** the flamethrower's jet, one physics step at a time */
function flameReach() { return Math.min(4, flamer.muzzle().p.distanceTo(alien.centre) * 1.4); }
function stepFlame(dt: number) {
  if (flameT <= 0) return; flameT -= dt;
  const m = flamer.muzzle(), to = alien.centre.clone().sub(m.p), reach = Math.min(3.2, to.length());
  lob.jet(m.p, m.d.clone().setY(to.normalize().y), reach, 0.45 * flamer.spread);
}
/** burning: the Flamethrower's jet (no impact), sets it alight */
function burn(kill: boolean) {
  if (alien.isGibbed || alien.flying) { if (alien.flying) info2 = "Burn is ground only: it can't reach a Glider"; return; }
  const me = alien, r = SIZE[me.name] ?? 0.15;
  useTower('flamer'); flameT = 1.1; flamer.update(0, 1, alien.centre, true);
  const from = flamer.muzzle().p;
  if (kill) me.gib(from, 'fire'); else me.hit(from, 1, 'fire');
  lob.ignite(() => (me === alien ? me.centre.clone().add(V(0, -r * 0.3, 0)) : null), r * 0.55, kill ? 4.5 : 2.4);
}
/** a kinetic round from the tower's side, to compare against the lightning reaction */
function shoot(kill: boolean) { if (alien.isGibbed) return; useHead('gatling'); outpost.fire(); const from = outpost.muzzle().p; if (kill) alien.gib(from, 'kinetic'); else alien.hit(from, 1, 'kinetic'); }

// ---------- light moods ----------
function applyLight() {
  const dusk = S.light === 'dusk';
  hemi.color.set(dusk ? 0x5a6a94 : 0xcfdcef); hemi.groundColor.set(dusk ? 0x1e1712 : 0x3a3026); hemi.intensity = dusk ? 0.42 : 0.7;
  sun.color.set(dusk ? 0xffb37a : 0xfff0da); sun.intensity = dusk ? 2.2 : 3.4;
  sun.position.set(dusk ? -10 : -8, dusk ? 6.5 : 10, dusk ? -4 : -6); sun.target.position.set(0, 0, 0);
  renderer.toneMappingExposure = dusk ? 0.9 : 1.0;
  scene.environmentIntensity = dusk ? 0.18 : 0.35;
  tesla.light.intensity = dusk ? 3 : 1.2; warrior.glow.distance = dusk ? 1.8 : 1.2;
}

// ---------- camera ----------
/** degrees the map view is turned to fill the screen (see applyCamera) */
let mapYaw = 0;
function applyCamera(spinA = 0) {
  const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight, aspect = w / h;
  const close = S.zoom === 'close';
  // "game" ≈ the real field scale: a tower pad covers ~68 css px, as in the game today
  const macro = S.zoom === 'macro', towerZ = S.zoom === 'tower';
  let viewH = macro || towerZ ? (aspect < 1 ? 1.6 : 1.05) * (towerZ ? (S.tower === 'outpost' ? 1.9 : 1.15) : ({ Glider: 1.2, Broodmother: 1.5, Bulwark: 1.2, 'Hive Tyrant': 2.8, 'Molten Tyrant': 2.4, 'Maw Wyrm': 3, 'Storm Tyrant': 3, Stalker: 1.2, Skitter: 0.7 } as Record<string, number>)[alien.name] ?? 1) : close ? (aspect < 1 ? Math.max(5.2, 3.9 / aspect) : 3.4) : h / 68; // portrait: fit the tower and the alien across
  const follow = (close && (S.anim === 'walk' || alien.flying) && !alien.isGibbed) || macro;
  if (MAP && S.zoom === 'game') { // the whole slab (as the game shows a map), fitted to the screen
    const e0 = THREE.MathUtils.degToRad(S.cam === 'top' ? 89.9 : S.cam === 'iso' ? 35.26 : 55);
    // turned a quarter when the map's long side fits the screen's long side better (a wide map on a phone held upright)
    const fit = (across: number, deep: number) => Math.max(deep * Math.sin(e0) + 0.8 * Math.cos(e0), across / aspect) * 1.02;
    const flat = fit(GW, GD), turned = fit(GD, GW);
    mapYaw = turned < flat * 0.98 ? -90 : 0; viewH = Math.min(flat, turned); // turned: the hive at the top, the turret at the bottom
  } else mapYaw = 0;
  const tgt = MAP && S.zoom === 'game' ? V(GX, 0, GZ) : towerZ ? TOWER_AT.clone().add(V(0, 0.45, 0)) : follow ? (macro && alien.isGibbed ? alien.gibCentre.clone().add(V(0, 0.08, 0)) : alien.centre.clone().add(V(0, -0.05, 0))) : close ? V(-0.1, 0.25, -0.5) : V(0, 0, 0);
  if (Q.has('at')) { const [ax, az] = Q.get('at')!.split(',').map(Number); tgt.set(ax, groundHeight(ax, az), az); } // dev: look at a spot (x,z)
  if (Q.has('vz')) { viewH *= Number(Q.get('vz')); tgt.y += Number(Q.get('vy') ?? 0); } // dev: zoom in on a detail (e.g. a head)
  camera.left = (-viewH * aspect) / 2; camera.right = (viewH * aspect) / 2; camera.top = viewH / 2; camera.bottom = -viewH / 2;
  const elev = S.cam === 'top' ? 89.9 : S.cam === 'iso' ? 35.26 : S.cam === 'side' ? 12 : 55, yaw = (S.cam === 'iso' ? 45 : S.cam === 'side' ? 70 : 0) + mapYaw + spinA + Number(Q.get('cyaw') ?? 0); // side: a low dev view for checking silhouettes
  const e = THREE.MathUtils.degToRad(elev), y = THREE.MathUtils.degToRad(yaw);
  camera.position.copy(tgt).add(V(Math.sin(y) * Math.cos(e), Math.sin(e), Math.cos(y) * Math.cos(e)).multiplyScalar(60));
  camera.up.set(0, 1, 0); if (S.cam === 'top') camera.up.set(-Math.sin(y), 0, -Math.cos(y));
  camera.lookAt(tgt); camera.updateProjectionMatrix();
}
/** render scale: the device's pixel ratio (capped at 2), lowered in steps only while frames run long (see adapt) */
const DPR_MAX = Q.has('dpr') ? Number(Q.get('dpr')) : Math.min(devicePixelRatio, 2); let dpr = DPR_MAX;
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(dpr / S.px);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(dpr / S.px); composer.setSize(w, h);
  canvas.style.imageRendering = S.px > 1 ? 'pixelated' : 'auto';
  applyCamera();
}
addEventListener('resize', resize);
// bloom: only HDR-bright pixels (arcs, plasma, eye pits, glowing seams) spill light
// the scene renders into a 4x multisampled target, so edges are anti-aliased even though the canvas itself isn't
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.35, 1.25);
// the bright-pass drops any NaN pixel (the transmission + dispersion shader can emit one at a glancing facet), so the
// blur can't spread it into a black frame; done here rather than in a separate full-screen pass
{
  const hp = (bloom as unknown as { materialHighPassFilter: THREE.ShaderMaterial }).materialHighPassFilter;
  hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.0);');
  // the glow is soft: start its blur chain at a quarter of the screen instead of half
  const ss = bloom.setSize.bind(bloom); bloom.setSize = (w: number, h: number) => ss(w / 2, h / 2);
}
// the glow is added in the output pass instead of blended back into the scene's target: drawing into a texture the
// bright-pass is still reading made the phone's GPU (Apple, via Metal) wait for it, ~5 ms a frame. Same sum: the
// blend was additive (one, one: premultiplied) into the half-float target, then tone-mapped
const output = new OutputPass();
{
  const bp = bloom as unknown as { renderTargetsHorizontal: THREE.WebGLRenderTarget[]; blendMaterial: THREE.ShaderMaterial; _fsQuad: { material: THREE.Material; render(r: THREE.WebGLRenderer): void } };
  // run the pass up to its composite, then skip its final draw (the blend into readBuffer)
  const quad = bp._fsQuad, draw = quad.render.bind(quad);
  quad.render = (r) => { if (quad.material !== bp.blendMaterial) draw(r); };
  output.uniforms.tBloom = { value: bp.renderTargetsHorizontal[0].texture }; output.uniforms.bloomOn = { value: 0 };
  output.material.fragmentShader = output.material.fragmentShader
    .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\nuniform sampler2D tBloom;\nuniform float bloomOn;')
    .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = texture2D( tDiffuse, vUv );\n\t\t\tif ( bloomOn > 0.5 ) { gl_FragColor.rgb += texture2D( tBloom, vUv ).rgb; }');
  const or = output.render.bind(output);
  output.render = (...a: Parameters<typeof or>) => { output.uniforms.bloomOn.value = bloom.enabled ? 1 : 0; or(...a); };
}
composer.addPass(bloom); composer.addPass(output);
// bench stages: the main view's draws, the glow and the output pass are timed apart (see seg)
for (const [pass, name] of [[composer.passes[0], 'draw'], [bloom, 'glow']] as const) {
  const base = pass.render.bind(pass);
  pass.render = (...a: Parameters<typeof base>) => { base(...a); seg(name); };
}
{ // the shadow map, when it is redrawn, apart from the setup three does before it (culling, sorting, hooks)
  const sm = renderer.shadowMap, base = sm.render.bind(sm);
  sm.render = (lights, sc, cam) => { const on = sm.enabled && (sm.autoUpdate || sm.needsUpdate); if (on) seg('draw setup'); base(lights, sc, cam); if (on) { seg('shadows'); if (BENCH.shadowWait && !probing) syncGpu(); else if (BENCH.shadowFlush) renderer.getContext().flush(); } };
  // the frame waits for the GPU to finish the shadow map before it sends the view: on an iPhone (2026-11-30 bench) a
  // shadow frame took 16 ms without the wait and 8.6 ms with it (the view's draws, queued behind the depth pass,
  // seem to stall on it); a flush alone didn't help. Both stay as bench rows
}

// ---------- finishing: soft vignette and a little grain (CSS, costs nothing on the GPU) ----------
{
  const fx = document.getElementById('fx')!;
  const n = document.createElement('canvas'); n.width = n.height = 128; const g = n.getContext('2d')!, img = g.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) { const v = h2(i, i * 7, 99) * 255; img.data.set([v, v, v, 13], i * 4); }
  g.putImageData(img, 0, 0);
  fx.style.background = `radial-gradient(ellipse at 50% 45%, transparent 55%, rgba(0,0,0,.45) 100%), url(${n.toDataURL()})`;
  fx.style.mixBlendMode = 'normal';
}

// ---------- controls ----------
const OPTS: Array<[keyof typeof S, string, Array<[string, string]>]> = [
  ['cam', 'Camera', [['top', 'Top-down'], ['tilt', 'Tilted'], ['iso', 'Isometric']]],
  ['zoom', 'Zoom', [['game', 'Game size'], ['close', 'Close-up'], ['macro', 'Alien'], ['tower', 'Tower']]],
  ['light', 'Light', [['day', 'Day'], ['dusk', 'Dusk']]],
  ['power', 'Power (map cables)', [['ok', 'OK'], ['low', 'Low'], ['off', 'Stalled'], ['over', 'Overclocked'], ['overdrive', 'Overdrive']]],
  ['enemy', 'Enemy', [['warrior', 'Warrior'], ['glider', 'Glider'], ['brood', 'Broodmother'], ['ram', 'Ram'], ['bulwark', 'Bulwark'], ['stalker', 'Stalker'], ['tyrant', 'Hive Tyrant'], ['molten', 'Molten Tyrant'], ['hydra', 'Maw Wyrm'], ['storm', 'Storm Tyrant'], ['skitter', 'Skitter']]],
  ['tower', 'Tower', [['tesla', 'Tesla'], ['flamer', 'Flamethrower'], ['prism', 'Prism Lens'], ['mortar', 'Mortar'], ['outpost', 'Outpost (turret)']]],
  ['head', 'Turret head', [['gatling', 'Gatling'], ['fireball', 'Fireball'], ['rail', 'Railgun']]],
  ['damage', 'Turret damage', [['0', 'None'], ['1', 'Stage 1'], ['2', 'Stage 2']]],
  ['level', 'Level', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']]],
  ['anim', 'Alien', [['still', 'Still'], ['idle', 'Idle'], ['walk', 'Walk / fly the road']]],
  ['px', 'Pixels', [['1', 'Sharp'], ['2', 'Chunky']]],
  ['wave', 'Scene', [['0', 'One of each'], ['1', 'Full wave (13 towers, turret, 66 aliens)']]],
  ['res', 'Resolution', [['full', 'Full'], ['auto', 'Auto (drops when slow)']]],
  ['bloom', 'Glow', [['on', 'Bloom'], ['off', 'Off']]],
];
/** the weapon the Hit / Kill buttons fire */
const WEAPONS: Array<[string, (kill: boolean) => void, boolean]> = [
  ['Zap', zap, false], ['Gatling', shoot, false], ['Laser', laser, false], ['Railgun', rail, false],
  ['Flamethrower', burn, true], ['Fireball', (k) => lobAt('fire', k), true], ['Mortar', (k) => lobAt('mortar', k), true],
];
/** campaign maps to look at: one plain, and ones with one and two bridges */
const MAP_PICKS: Array<[string, string]> = [['', 'Diorama'], ['Outpost I', 'Outpost I'], ['Outpost III', 'Outpost III (bridge)'], ['Scrapyard V', 'Scrapyard V (2 bridges)'], ['Blight I', 'Blight I (2 bridges)']];
let weapon = 'Zap', optsOpen = (() => { try { return localStorage.getItem('td3d.opts') === '1'; } catch { return false; } })();
const btn = (name: string, fn: () => void, cls = '') => { const b = document.createElement('button'); b.textContent = name; b.onclick = fn; if (cls) b.className = cls; return b; };
/** bottom bar: an always-visible action row (weapon strip, Hit, Kill, Rebuild, Options) and, above it, the option
 *  groups, collapsed by default so the scene stays visible */
function buildBar() {
  const bar = document.getElementById('bar')!; bar.innerHTML = '';
  if (Q.has('shot')) { bar.style.display = 'none'; return; }
  const opts = document.createElement('div'); opts.id = 'opts'; opts.hidden = !optsOpen;
  for (const [k, label, vals] of OPTS) {
    const g = document.createElement('div'); g.className = 'g'; g.innerHTML = `<span>${label}</span>`;
    for (const [v, name] of vals) g.appendChild(btn(name, () => { (S as Record<string, unknown>)[k] = k === 'px' ? Number(v) : v; if (k === 'enemy') pickAlien(); if (k === 'tower' || k === 'level') pickTower(); if (k === 'head' || k === 'damage') { outpost.setHead(S.head as Head); outpost.setDamage(Number(S.damage)); useTower('outpost'); } if (k === 'wave') setWave(v === '1'); applyLight(); resize(); buildBar(); }, String(S[k]) === v ? 'on' : ''));
    opts.appendChild(g);
  { // the ground: the diorama or a campaign map (the page reloads with ?map=, which the animation worker needs too)
    const mg = document.createElement('div'); mg.className = 'g'; mg.innerHTML = '<span>Map</span>';
    for (const [k, name] of MAP_PICKS) mg.appendChild(btn(name, () => { const q = new URLSearchParams(location.search); if (k) q.set('map', k); else q.delete('map'); q.delete('zoom'); location.search = q.toString(); }, (MAP?.level.name ?? '') === k ? 'on' : ''));
    opts.appendChild(mg);
  }
  }
  const g = document.createElement('div'); g.className = 'g'; g.innerHTML = '<span>View</span>';
  g.appendChild(btn(S.spin ? 'Stop turning' : 'Turn table', () => { S.spin = !S.spin; spinA = 0; applyCamera(); buildBar(); }, S.spin ? 'on' : ''));
  opts.appendChild(g);
  bar.appendChild(opts);
  const act = document.createElement('div'); act.id = 'act';
  const strip = document.createElement('div'); strip.className = 'strip';
  const ground = !alien.flying;
  if (!ground && WEAPONS.find(([n]) => n === weapon)![2]) weapon = 'Zap';
  for (const [name, , groundOnly] of WEAPONS) {
    const b = btn(name, () => { weapon = name; buildBar(); }, name === weapon ? 'on' : '');
    if (groundOnly && !ground) { b.disabled = true; b.title = 'ground only'; }
    strip.appendChild(b);
  }
  act.appendChild(strip);
  const fire = (kill: boolean) => WEAPONS.find(([n]) => n === weapon)![1](kill);
  act.appendChild(btn('Hit', () => fire(false), 'go'));
  act.appendChild(btn('Kill', () => fire(true), 'go kill'));
  if (alien instanceof Broodmother) act.appendChild(btn('Birth', () => (alien as Broodmother).birth()));
  act.appendChild(btn('↺', () => { alien.rebuild(); lob.clear(); holes.clear(); }, 'icon')).title = 'Rebuild the alien';
  act.appendChild(btn('⚙', () => { optsOpen = !optsOpen; try { localStorage.setItem('td3d.opts', optsOpen ? '1' : '0'); } catch { /* private mode */ } buildBar(); }, 'icon' + (optsOpen ? ' on' : ''))).title = 'Options';
  bar.appendChild(act);
  // keep the selected weapon in view on narrow screens
  strip.querySelector<HTMLElement>('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}

// ---------- loop ----------
applyLight(); resize(); buildBar();
// compile every tower's and alien's shaders up front, so switching later doesn't stall on a shader build
{
  const shown = [...Object.values(TOWERS).map((tw) => tw.root)], was = shown.map((o) => o.visible);
  shown.forEach((o) => { o.visible = true; }); for (const a of Object.values(ALIENS)) a.setVisible(true);
  renderer.compile(scene, camera);
  shown.forEach((o, i) => { o.visible = was[i]; }); for (const a of Object.values(ALIENS)) a.setVisible(a === alien);
}
if (S.wave === '1') { setWave(true); buildBar(); }
// three updates every node's world matrix every frame, shown or not: the hidden hero aliens and towers alone are
// ~4,400 nodes. Skip hidden subtrees; one shown again is brought up to date with its whole subtree that frame
{
  const base = THREE.Object3D.prototype.updateMatrixWorld;
  const skip = function (this: THREE.Object3D, force?: boolean) {
    if (!this.visible) { this.userData.stale = true; return; }
    if (this.userData.stale) { this.userData.stale = false; force = true; }
    base.call(this, force);
  };
  for (const o of scene.children) o.traverse((c) => { if (c.updateMatrixWorld === base) c.updateMatrixWorld = skip; });
}
const info = document.getElementById('info')!; if (Q.has('shot')) info.style.display = 'none';
const arcR = rng(3); let last = performance.now(), arcT = 0, spinA = 0, fpsT = 0, frames = 0;
const fixedT = Q.has('t') ? Number(Q.get('t')) : null;
// screenshot events: ev=zap|shot|laser|rail|burn|fire|mortar|birth, kill=1, at=seconds after the event
const shotEvent: [string, boolean, number] | null = Q.has('ev') ? [Q.get('ev')!, Q.get('kill') === '1', Number(Q.get('at') ?? 0.3)] : null;
function fire(ev: string, kill: boolean) { if (ev === 'zap') zap(kill); else if (ev === 'shot') shoot(kill); else if (ev === 'laser') laser(kill); else if (ev === 'rail') rail(kill); else if (ev === 'burn') burn(kill); else if (ev === 'fire' || ev === 'mortar') lobAt(ev, kill); else if (ev === 'birth' && alien instanceof Broodmother) alien.birth(); }
let shotDone = false, physAcc = 0;
/** adaptive render scale (Resolution: Auto): when frames average over ~22 ms for a second, drop the pixel ratio a
 *  step (never below 1.5);
 *  when they come in under ~13 ms, step back up toward the device's own. A fast device never leaves full resolution */
let adaptT = 0, adaptN = 0, adaptMs = 0;
function adapt(dt: number) {
  if (BENCH.running) return;
  if (S.res !== 'auto') { if (dpr !== DPR_MAX) { dpr = DPR_MAX; resize(); } return; }
  if (fixedT !== null || Q.has('dpr')) return;
  adaptT += dt; adaptN++; adaptMs += dt * 1000;
  if (adaptT < 1) return;
  const avg = adaptMs / adaptN; adaptT = adaptN = adaptMs = 0;
  const next = avg > 22 ? Math.max(Math.min(1.5, DPR_MAX), dpr - 0.25) : avg < 13 ? Math.min(DPR_MAX, dpr + 0.25) : dpr;
  if (next !== dpr) { dpr = next; resize(); }
}
/** the readout's real frame rate: wall time between frames (dt is capped at 50 ms for the physics, so counting dt
 *  would never show below 20 fps), the worst frame, and the script time spent in a frame */
const perf = { n: 0, wall: 0, cpu: 0, worst: 0 };
const MULTI = !!renderer.extensions.get('WEBGL_multi_draw');
// ---------- the crowd's animation in a worker (td-3d-anim.ts): the page draws, the worker poses ----------
function startAnim(opts: { detail: number; skin: boolean }) {
  const w = new Worker(new URL('../src/games/towerdefense/render3d/anim.worker.ts', import.meta.url), { type: 'module' }); ANIM.worker = w;
  w.onmessage = (e: MessageEvent) => {
    const m = e.data as { type: 'ready'; sig: string; buildMs: number } | { type: 'pose'; buf: ArrayBuffer; bones: ArrayBuffer | null; ms: number };
    if (m.type === 'ready') {
      if (!wave) return;
      const layout = new AnimLayout(wave.aliens, wave.tops, wave.skin);
      if (layout.signature() !== m.sig) { ANIM.msg = 'worker crowd differs: posing here'; console.warn(ANIM.msg); w.terminate(); ANIM.worker = null; return; }
      ANIM.layout = layout; ANIM.linked = true; wave.posedElsewhere = true; ANIM.msg = `crowd posed in a worker (built in ${Math.round(m.buildMs)} ms)`; console.info(ANIM.msg);
      for (const objs of wave.tops) for (const o of objs) o.userData.still = true; // the page never updates their matrices
      return;
    }
    ANIM.queue.push({ p: new Float64Array(m.buf), bones: m.bones ? new Float32Array(m.bones) : null }); ANIM.ms = m.ms; if (ANIM.state === 'waiting') ANIM.state = 'ready';
  };
  w.postMessage({ type: 'init', grid: { ...GRID!, y: GRID!.y.slice() }, detail: opts.detail, skin: opts.skin, map: Q.get('map'), inset: Q.get('inset'), hills: Q.get('hills') });
}
/** bench: pose the crowd here again (false) or hand it back to the worker (true) */
function animUse(on: boolean) {
  if (!ANIM.layout || !wave || ANIM.linked === on) return;
  ANIM.linked = on; wave.posedElsewhere = on; ANIM.queue.length = 0;
  for (const objs of wave.tops) for (const o of objs) o.userData.still = on; // (posing here sets them per frame)
}
function animTick(t: number, dt: number) {
  if (ANIM.skipTick) { ANIM.skipTick = false; return; }
  ANIM.worker!.postMessage({ type: 'tick', t, dt, back: ANIM.back, backBones: ANIM.backBones }, [...ANIM.back, ...ANIM.backBones]); ANIM.back = []; ANIM.backBones = [];
}
/** every packet that has arrived, in order (a reshaped wing in a skipped packet would be lost otherwise) */
function animApply() {
  for (const { p, bones } of ANIM.queue) {
    wave!.frame = ANIM.layout!.apply(p); ANIM.back.push(p.buffer as ArrayBuffer);
    if (bones) { const old = ANIM.layout!.applyBones(bones); if (old && old.buffer.byteLength === bones.buffer.byteLength) ANIM.backBones.push(old.buffer as ArrayBuffer); }
  }
  ANIM.queue.length = 0;
}
/** stills: each frame waits for its own pose from the worker, so a shot is the same picture every time */
function animGate(): boolean {
  if (!ANIM_WORKER || fixedT === null || S.wave !== '1') return false;
  if (!ANIM.linked) return !!ANIM.worker;
  if (ANIM.state === 'idle') { animTick(t0Wave(performance.now()), 0); ANIM.state = 'waiting'; return true; }
  if (ANIM.state === 'waiting') return true;
  ANIM.state = 'idle'; ANIM.skipTick = true; return false;
}
function frame(now: number) {
  if (animGate()) { requestAnimationFrame(frame); return; }
  if ((window as unknown as { __pause?: boolean }).__pause) { requestAnimationFrame(frame); return; } // dev: hold the loop while profiling
  // stills step nothing in the loop: the wall-clock gap between their two frames would make the picture vary run to run
  const gap = now - last, dt = fixedT !== null ? 0 : Math.max(0, Math.min(0.05, gap / 1000)); last = now;
  if (gap > 0 && gap < 5000) { perf.n++; perf.wall += gap; perf.worst = Math.max(perf.worst, gap); }
  // bench: every 6th frame waits for the GPU (a 1-pixel read) so the whole frame's cost, CPU and GPU, can be timed
  // apart from the display's 60 Hz steps; the frame before it is flushed first so only this frame's work is counted
  // the shadow map redraws every other frame, so each kind of probe lands on both kinds of frame (12 frames a cycle)
  const probe = BENCH.running && BENCH.probing && (BENCH.n % 12 === 5 || BENCH.n % 12 === 10);
  // a second probe, 3 frames later, times the frame stage by stage instead (it isn't counted in 'script' or 'frame')
  const staged = BENCH.running && BENCH.probing && (BENCH.n % 12 === 2 || BENCH.n % 12 === 7);
  if (probe || staged) syncGpu();
  const c0 = performance.now(); probing = staged; segT = c0; frameBody(now, dt); const ms = performance.now() - c0;
  const sh = renderer.shadowMap.needsUpdate || shadowDrawn ? 1 : 0; shadowDrawn = false;
  if (staged) { seg('other'); probing = false; BENCH.segN[sh]++; const d = BENCH.seg[sh]; for (const k in SEG) d[k] = (d[k] ?? 0) + SEG[k]; } else perf.cpu += ms;
  for (const k in SEG) delete SEG[k];
  if (probe) { syncGpu(); BENCH.full[sh] += performance.now() - c0; BENCH.probes[sh]++; }
  if (BENCH.running && gap > 0 && gap < 5000) { BENCH.n++; BENCH.wall += gap; if (!staged) { BENCH.cpu += ms; BENCH.cpuN++; } BENCH.worst = Math.max(BENCH.worst, gap); }
  if (fixedT === null || !(window as unknown as { __done?: boolean }).__done) requestAnimationFrame(frame);
  if (fixedT !== null) (window as unknown as { __done?: boolean }).__done = true;
}
const PX = new Uint8Array(4);
/** bench probe frames also wait for the GPU between the frame's stages, so each stage's whole cost (its JS plus the
 *  GPU work it queued) is timed on its own; the stages add up to more than a normal frame, which overlaps them */
let probing = false, segT = 0;
const SEG: Record<string, number> = {};
/** whether this frame drew the shadow map (three clears needsUpdate once it has) */
let shadowDrawn = false;
function seg(name: string) { if (!probing) return; syncGpu(); const n = performance.now(); SEG[name] = (SEG[name] ?? 0) + n - segT; segT = n; }
function syncGpu() {
  // three caches the bound framebuffer: put it back, or a mid-frame probe sends the rest of the frame to the canvas
  const gl = renderer.getContext() as WebGL2RenderingContext, draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
  // read a pixel of a tiny target of its own, not the screen: reading the screen mid-frame makes it resolve and copy
  // the whole canvas, which is a cost the real frame doesn't have
  if (!SYNC_FB) {
    const was = gl.getParameter(gl.TEXTURE_BINDING_2D), tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    SYNC_FB = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, SYNC_FB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindTexture(gl.TEXTURE_2D, was); // three caches its texture bindings too
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, SYNC_FB); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, PX);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
}
let SYNC_FB: WebGLFramebuffer | null = null;
const t0Wave = (now: number) => fixedT ?? now / 1000;
const CADENCE = Q.has('cad') ? Number(Q.get('cad')) / 60 : null;
function frameBody(now: number, dt: number) {
  const t = fixedT ?? now / 1000;
  // fixed-step physics (springs, gibs, ichor)
  if (wave && S.wave === '1' && BENCH.sim) { if (ANIM.linked) animTick(t0Wave(now), dt); wave.update(t0Wave(now), dt, camera, arcR); }
  seg('animation');
  const hero = S.wave !== '1'; // the full wave hides the hero alien: don't animate it either
  if (fixedT === null) { physAcc += dt; while (physAcc >= 1 / 120) { if (hero) alien.step(1 / 120); stepFlame(1 / 120); lob.step(1 / 120); holes.update(1 / 120, camera); trace.step(1 / 120); physAcc -= 1 / 120; } }
  if (hero) alien.update(t, S.anim);
  if (dt > 0) { if (leadReady) lead.copy(alien.centre).sub(prevC).divideScalar(dt).setY(0); prevC.copy(alien.centre); leadReady = true; }
  if (fixedT !== null && shotEvent && !shotDone) { // screenshot mode: fire the event, then run its physics forward
    shotDone = true;
    // settle the flight state first so a flyer has a heading and speed
    for (let i = 0; i < 30; i++) { alien.update(t - 0.25 + i / 120, S.anim); }
    lead.set(0, 0, 0); fire(shotEvent[0], shotEvent[1]);
    const T = shotEvent[2] + (shotEvent[0] === 'fire' || shotEvent[0] === 'mortar' ? FLIGHT[shotEvent[0] as Munition] : shotEvent[0] === 'laser' ? PRISM_CHARGE : 0);
    for (let i = 0; i < T * 120; i++) { alien.step(1 / 120); stepFlame(1 / 120); flamer.update(t + i / 120, 1 / 120, alien.centre, flameT > 0, flameReach()); prism.update(t + i / 120, 1 / 120, camera); mortar.update(t + i / 120, 1 / 120, null); lob.step(1 / 120); holes.update(1 / 120, camera); trace.step(1 / 120); alien.update(t + i / 120, S.anim); }
    zapT = shotEvent[0] === 'zap' && shotEvent[2] < 0.35 ? 0.2 : 0; alien.update(t + T, S.anim);
  }
  zapT = Math.max(0, zapT - dt); drawZap(arcR); CABLES?.update(t, S.power as PowerKind); 
  if ((S.anim === 'walk' && S.zoom === 'close') || S.zoom === 'macro') applyCamera(spinA);
  arcT -= dt; if ((arcT <= 0 || fixedT !== null) && tesla.root.visible) { tesla.update(t, arcR, zapT > 0); arcT = 0.07; }
  const flick = 0.85 + 0.15 * Math.sin(t * 37) * Math.sin(t * 11);
  tesla.light.intensity = (S.light === 'dusk' ? 2.2 : 0.8) * flick;
  const adt = fixedT !== null ? 1 : dt; // stills: towers already turned to face the alien
  // only the tower on the pad animates
  if (flamer.root.visible) flamer.update(t, adt, alien.isGibbed ? null : alien.centre, flameT > 0, flameReach());
  if (prism.root.visible) prism.update(t, fixedT === null ? dt : 0, camera);
  if (mortar.root.visible) mortar.update(t, dt, alien.isGibbed || alien.flying ? null : alien.centre, adt);
  if (outpost.root.visible) outpost.update(t, fixedT === null ? dt : 0, alien.isGibbed ? null : alien.centre, CADENCE ?? 1.4 + 0.15 * Math.sin(t * 0.7)); // the operator pedals at the rider's cadence (here ?cad=rpm)
  if (S.spin) { spinA += dt * 20; applyCamera(spinA); }
  lob.update(camera, renderer.domElement.height);
  bloom.threshold = S.light === 'dusk' ? 1.25 : 2.1; // keep sunlit brass highlights out of the glow
  // world matrices once per frame (the renderer would redo them for every pass: shadows, cube faces, the view)
  if (ANIM.linked && wave && S.wave === '1') animApply();
  seg('other'); scene.updateMatrixWorld(); seg('matrices'); if (wave && S.wave === '1') { wave.batcher?.setCulling(S.zoom !== 'game'); wave.sync(BENCH.sync); } seg('batch sync');
  // the full wave redraws its shadow map every other frame: walkers move well under a shadow texel a frame, Gliders about one
  fitShadow(); shadowTick++; renderer.shadowMap.needsUpdate = shadowDrawn = BENCH.shadows && (fixedT !== null || S.wave !== '1' || BENCH.everyShadow || (shadowTick & 1) === 0); // the first render this frame (a cube face or the main view) draws the shadows
  // reflections move slowly (only the alien and the arcs change): the cube map redraws one face per frame
  if (prism.root.visible) { ground.material = groundFlat; prism.reflect(renderer, scene, fixedT !== null); ground.material = groundMat; }
  seg('other');
  renderer.info.reset(); bloom.enabled = S.bloom === 'on';
  const r0 = performance.now();
  if (BENCH.empty) renderer.clear(); else if (!BENCH.post) renderer.render(scene, camera); else composer.render();
  if (!probing) BENCH.render += performance.now() - r0;
  seg(BENCH.post && !BENCH.empty ? 'output' : 'draw');
  adapt(dt);
  frames++; fpsT += dt;
  if (fpsT > 0.5) { const real = perf.n / Math.max(1e-3, perf.wall / 1000); info.innerHTML = `${real.toFixed(real < 10 ? 1 : 0)} fps (worst frame ${Math.round(perf.worst)} ms, script ${(perf.cpu / Math.max(1, perf.n)).toFixed(1)} ms/frame) · ${dpr.toFixed(2)}× res · ${renderer.info.render.calls} draw calls${MULTI ? '' : ' (no multi-draw: batches split!)'} · ${(renderer.info.render.triangles / 1000).toFixed(0)}k tris<br>${alien.name} (${(alien.triangles() / 1000).toFixed(0)}k tris, ${alien.partCount} separate parts) ${wave && S.wave === '1' ? ` · full wave: ${wave.aliens.length} aliens (${wave.merged.before} → ${wave.merged.after} meshes), ${wave.towers.length} towers (built in ${Math.round(wave.buildMs)} ms)` : ` + ${TOWER_NAME[S.tower]} L${S.level}`}, built in code${info2 ? '<br>' + info2 : ''}`; frames = 0; fpsT = 0; perf.n = perf.wall = perf.cpu = perf.worst = 0; }
}
/** phone bench (?bench=1 or the Bench button, full wave): switches one cost off at a time for 3 s each and lists the
 *  frame rate and script time for each, so a phone can say where its frame goes (shadows, glow, pixels, animation,
 *  towers, aliens) without dev tools */
const BENCH = { shadowFlush: true, shadowWait: true, everyShadow: false, probing: false, seg: [{}, {}] as Array<Record<string, number>>, segN: [0, 0], cpuN: 0, running: false, shadows: true, sim: true, sync: true, post: true, empty: false, render: 0, full: [0, 0], probes: [0, 0], n: 0, wall: 0, cpu: 0, worst: 0 };
const benchOut = document.createElement('pre');
benchOut.style.cssText = 'position:fixed;left:8px;top:8px;margin:0;padding:8px 10px;background:rgba(10,8,6,.88);color:#f0dcb0;font:12px/1.45 ui-monospace,monospace;border:1px solid #8a6a3a;border-radius:6px;z-index:20;display:none;white-space:pre';
document.body.appendChild(benchOut);
const benchBtn = document.createElement('button'); benchBtn.textContent = 'Bench';
benchBtn.style.cssText = 'position:fixed;right:8px;top:8px;z-index:20;padding:6px 12px;font:600 13px system-ui;background:#3a2c18;color:#f0dcb0;border:1px solid #8a6a3a;border-radius:6px';
document.body.appendChild(benchBtn); if (Q.has('shot')) benchBtn.style.display = 'none';
async function runBench() {
  if (BENCH.running) return;
  if (S.wave !== '1') { S.wave = '1'; setWave(true); buildBar(); await new Promise((r) => setTimeout(r, 1500)); }
  BENCH.running = true; benchBtn.disabled = true; benchOut.style.display = 'block';
  // the worker builds its copy of the crowd after the page's: wait for it (up to 20 s) so the run measures it
  // (a campaign map's page build can hold it up for a long while on a phone: wait up to 90 s, and say so)
  for (let i = 0; i < 900 && ANIM.worker && !ANIM.linked; i++) { benchOut.textContent = `waiting for the animation worker… ${Math.round(i / 10)} s`; await new Promise((r) => setTimeout(r, 100)); }
  const gl = renderer.getContext() as WebGL2RenderingContext, dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown GPU';
  const bloom0 = S.bloom, lines: string[] = [], stages: string[] = [];
  const STAGED = new Set(['everything on', 'no wait after shadows', 'crowd posed on the page', 'no post-processing', 'post, no MSAA, no glow', 'glow, 1 blur level', 'everything on (again)']);
  const hide = (what: 'aliens' | 'towers' | 'half', v: boolean) => { if (!wave) return; if (what === 'aliens' || what === 'half') wave.aliens.forEach((a, i) => { if (what === 'aliens' || i % 2) a.setVisible(v); }); else { wave.towers.forEach(({ t }) => { t.root.visible = v; }); wave.outpost.root.visible = v; } };
  const msaa = (n: number) => { for (const rt of [composer.renderTarget1, composer.renderTarget2]) if (rt.samples !== n) { rt.samples = n; rt.dispose(); } };
  const reset = () => { animUse(true); msaa(4); (bloom as unknown as { nMips: number }).nMips = 5; if (PEBBLES) PEBBLES.visible = true; groundMat.bumpMap = groundBump; groundMat.needsUpdate = true; BENCH.shadows = true; BENCH.shadowWait = true; BENCH.shadowFlush = true; BENCH.everyShadow = false; if (shadowCap) { shadowCap = 0; shadowKey = ''; } BENCH.sim = true; BENCH.sync = true; BENCH.post = true; BENCH.empty = false; S.bloom = bloom0; if (dpr !== DPR_MAX) { dpr = DPR_MAX; resize(); } hide('aliens', true); hide('towers', true); };
  const steps: Array<[string, () => void]> = [
    ['everything on', () => {}],
    // the composer (MSAA half-float target, bloom, output pass) against drawing straight to the canvas, measured first
    // while the device is cool and before other rows swap programs
    ['no post-processing', () => { BENCH.post = false; }], // straight to the canvas: no MSAA target, bloom or output pass
    ['post, no MSAA', () => { msaa(0); }],
    ['post, no MSAA, no glow', () => { msaa(0); S.bloom = 'off'; }],
    ['post, MSAA 2x', () => { msaa(2); }],
    ['crowd posed on the page', () => animUse(false)], // the worker's share: the aliens' animation and matrices, back on this thread
    ['glow, 1 blur level', () => { (bloom as unknown as { nMips: number }).nMips = 1; }], // passes vs pixels: 4 of its 5 blur levels (8 small passes) skipped
    ['1x res, no post', () => { dpr = 1; resize(); BENCH.post = false; }],
    ['no shadow redraw', () => { BENCH.shadows = false; }],
    // is a shadow frame's extra cost the pass itself, or the pass and the view overlapping on the GPU?
    ['no wait after shadows', () => { BENCH.shadowWait = false; }],
    ['no wait or flush', () => { BENCH.shadowWait = false; BENCH.shadowFlush = false; }],
    ['shadows every frame', () => { BENCH.everyShadow = true; }],
    ['shadow map 1024', () => { shadowCap = 1024; shadowKey = ''; }],
    ['no glow (bloom)', () => { S.bloom = 'off'; }],
    ['1x resolution', () => { dpr = 1; resize(); }],
    ['animation frozen', () => { BENCH.sim = false; }],
    ['towers hidden', () => hide('towers', false)],
    ['half the aliens hidden', () => hide('half', false)],
    ['frozen, no batch upload', () => { BENCH.sim = false; BENCH.sync = false; }],
    ['aliens hidden', () => hide('aliens', false)],
    ['aliens hidden + frozen', () => { hide('aliens', false); BENCH.sim = false; }],
    ['ground only', () => { hide('aliens', false); hide('towers', false); BENCH.sim = false; BENCH.shadows = false; S.bloom = 'off'; }],
    ['ground only, no post', () => { hide('aliens', false); hide('towers', false); BENCH.sim = false; BENCH.shadows = false; BENCH.post = false; }],
    // the ground on its own, with one GPU cost taken away at a time
    ['ground, no pebbles', () => { hide('aliens', false); hide('towers', false); BENCH.sim = false; BENCH.shadows = false; S.bloom = 'off'; if (PEBBLES) PEBBLES.visible = false; }],
    ['ground, no bump map', () => { hide('aliens', false); hide('towers', false); BENCH.sim = false; BENCH.shadows = false; S.bloom = 'off'; groundMat.bumpMap = null; groundMat.needsUpdate = true; }],
    ['empty frame', () => { BENCH.sim = false; BENCH.shadows = false; BENCH.empty = true; }], // the browser's own floor
    ['everything on (again)', () => {}], // the same as the first row: a drop here means the device slowed down (heat)
  ];
  const head = `${gpu}\n${MAP ? `map ${MAP.level.name}` : 'diorama'}, ${innerWidth}x${innerHeight} at ${DPR_MAX}x, multi-draw ${MULTI ? 'yes' : 'NO'}\n${ANIM.msg || 'crowd posed on the page'}${ANIM.linked ? ` (${ANIM.ms.toFixed(1)} ms a pose there)` : ''}\n\n${'test'.padEnd(24)}  fps  frame shadow  script  render  calls  ktris`;
  for (const [name, set] of steps) {
    reset(); set();
    benchOut.textContent = `${head}\n${lines.join('\n')}\n${name}…`;
    await new Promise((r) => setTimeout(r, 700));
    BENCH.cpuN = 0; BENCH.segN = [0, 0]; BENCH.seg = [{}, {}]; BENCH.full = [0, 0]; BENCH.probes = [0, 0]; BENCH.n = BENCH.wall = BENCH.cpu = BENCH.worst = BENCH.render = 0;
    // fps and script first, on frames left alone; then the probes (each waits for the GPU, which stalls the pipeline,
    // so they'd drag the frame rate down if measured together)
    BENCH.probing = false; await new Promise((r) => setTimeout(r, 1800));
    const fps = BENCH.n / Math.max(1e-3, BENCH.wall / 1000), cpu = BENCH.cpu / Math.max(1, BENCH.cpuN), rend = BENCH.render / Math.max(1, BENCH.cpuN);
    BENCH.probing = true; BENCH.n = 0; await new Promise((r) => setTimeout(r, 1500)); BENCH.probing = false;
    // whole frames apart by whether they redrew the shadow map ('-' when none of that kind was probed)
    const full = (sh: number) => (BENCH.probes[sh] ? (BENCH.full[sh] / BENCH.probes[sh]).toFixed(1) : '-');
    if (STAGED.has(name)) for (const sh of [0, 1]) {
      if (!BENCH.segN[sh]) continue;
      const per = (k: string) => (BENCH.seg[sh][k] ?? 0) / BENCH.segN[sh], order = ['animation', 'other', 'matrices', 'batch sync', 'draw setup', 'shadows', 'draw', 'glow', 'output'];
      const parts = order.filter((k) => per(k) >= 0.05).map((k) => `${k} ${per(k).toFixed(1)}`), total = order.reduce((a, k) => a + per(k), 0);
      stages.push(`${name}${sh ? ', shadow frame' : ''} (${total.toFixed(1)} staged):`); for (let i = 0; i < parts.length; i += 3) stages.push('  ' + parts.slice(i, i + 3).join(' · ')); // narrow enough for a phone held upright
    }
    const posedHere = !!ANIM.worker && !ANIM.linked && name !== 'crowd posed on the page'; // the worker wasn't there for this row
    lines.push(`${(name + (posedHere ? ' *' : '')).padEnd(24)} ${fps.toFixed(1).padStart(5)} ${full(0).padStart(6)} ${full(1).padStart(6)} ${cpu.toFixed(1).padStart(7)} ${rend.toFixed(1).padStart(7)} ${String(renderer.info.render.calls).padStart(6)} ${String(Math.round(renderer.info.render.triangles / 1000)).padStart(6)}`);
  }
  reset(); BENCH.running = false; benchBtn.disabled = false;
  benchOut.textContent = `${head}\n${lines.join('\n')}\n\nstages, ms with the GPU waited on after each:\n${stages.join('\n')}${lines.some((l) => l.includes(' * ')) ? '\n* the crowd was posed on the page in this row: the worker wasn\'t ready' : ''}\n\n(frame = ms for a whole frame, CPU and GPU, timed with a GPU sync; shadow = the same\n for the frames that also redraw the shadow map (every other one);\n script = ms of JS per frame, render = the part of it spent submitting draws; tap to close)`;
  console.log(benchOut.textContent);
}
benchBtn.onclick = () => { void runBench(); };
benchOut.onclick = () => { if (!BENCH.running) benchOut.style.display = 'none'; };
if (Q.get('bench') === '1') setTimeout(() => { void runBench(); }, 2500);
renderer.autoClear = true; renderer.info.autoReset = false;
requestAnimationFrame(frame);
/** dev bench: time n full frames (sim + render, GPU flushed) */
function bench(n: number) { const gl = renderer.getContext(); const t0 = performance.now(); for (let i = 0; i < n; i++) { frameBody(t0 + i * 16.7, 1 / 60); gl.finish(); } return (performance.now() - t0) / n; }
(window as unknown as Record<string, unknown>).__td3d = { MAP, BRIDGES, PADS, groundHeight, ANIM, get wave() { return wave; }, camera, bench, frameBody, renderer, holes, scene, tesla, flamer, prism, mortar, warrior, ALIENS, lob, BENCH };
for (const a of Object.values(ALIENS)) a.setVisible(S.wave !== '1' && a === alien); // the full wave hides the hero alien
