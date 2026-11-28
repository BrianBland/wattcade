// Dynamo Defense 3D test (dev only): one Warrior alien and one Tesla tower (L3), built in code with three.js,
// on a small code-built patch of ground. Answers "would 3D look better than our cut-out puppets?" without
// touching the game. URL: ?cam=top|tilt|iso&zoom=game|close&light=day|dusk&px=1|2&anim=still|idle|walk&spin=1
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// ---------- small utils ----------
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function h2(x: number, y: number, s: number) {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, y: number, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = h2(xi, yi, s), b = h2(xi + 1, yi, s), c = h2(xi, yi + 1, s), d = h2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, s = 0, oct = 4) {
  let a = 0.5, f = 1, sum = 0, n = 0;
  for (let i = 0; i < oct; i++) { sum += a * vnoise(x * f, y * f, s + i * 17); n += a; a *= 0.5; f *= 2.03; }
  return sum / n;
}
/** cellular noise: distance to the nearest and second-nearest feature point, plus the nearest cell's hash */
function worley(x: number, y: number, seed = 0): { f1: number; f2: number; id: number } {
  const xi = Math.floor(x), yi = Math.floor(y); let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, px = cx + h2(cx, cy, seed), py = cy + h2(cx, cy, seed + 1), d = Math.hypot(x - px, y - py);
    if (d < f1) { f2 = f1; f1 = d; id = h2(cx, cy, seed + 2); } else if (d < f2) f2 = d;
  }
  return { f1, f2, id };
}
type RGB = [number, number, number];
const hex = (h: number): RGB => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function paint(w: number, h: number, fn: (x: number, y: number) => RGB, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!; const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = fn(x, y), i = (y * w + x) * 4;
    img.data[i] = p[0]; img.data[i + 1] = p[1]; img.data[i + 2] = p[2]; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

// ---------- params ----------
const Q = new URLSearchParams(location.search);
const S = {
  cam: Q.get('cam') ?? 'tilt', zoom: Q.get('zoom') ?? 'close', light: Q.get('light') ?? 'dusk',
  px: Number(Q.get('px') ?? 1), anim: Q.get('anim') ?? 'idle', spin: Q.get('spin') === '1',
};

// ---------- renderer / scene ----------
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('shot') });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; 
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);

const hemi = new THREE.HemisphereLight(0xbfd0e6, 0x3a3026, 1);
const sun = new THREE.DirectionalLight(0xffe6c4, 2.4);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 60 }); sun.shadow.camera.updateProjectionMatrix();
scene.add(hemi, sun, sun.target);

// ---------- road ----------
const ROAD: THREE.Vector2[] = (() => {
  const c = new THREE.SplineCurve([-9, -5, -2.6, 0, 2.6, 5.2, 9].map((x, i) => new THREE.Vector2(x, [2.9, 2.8, 1.5, 0.35, -0.55, -1.1, -1.2][i])));
  return c.getSpacedPoints(160);
})();
const ROAD_HALF = 0.78;
/** signed distance to the road centre line (+ = right of travel) and arc position */
function roadDist(x: number, z: number): { d: number; s: number } {
  let best = 1e9, sd = 0, bs = 0, acc = 0;
  for (let i = 0; i < ROAD.length - 1; i++) {
    const a = ROAD[i], b = ROAD[i + 1], ex = b.x - a.x, ez = b.y - a.y, L2 = ex * ex + ez * ez;
    const t = clamp(((x - a.x) * ex + (z - a.y) * ez) / L2, 0, 1), px = a.x + ex * t, pz = a.y + ez * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; sd = Math.sign(ex * (z - a.y) - ez * (x - a.x)) * d; bs = acc + Math.sqrt(L2) * t; }
    acc += Math.sqrt(L2);
  }
  return { d: sd, s: bs };
}

// ---------- ground ----------
const GW = 18, GD = 12;
const TOWER_AT = V(-1.55, 0, -1.05), ALIEN_AT = V(1.25, 0, -0.08);
const PADS = [V(1.55, 0, -2.45), V(-4.1, 0, 0.35), V(4.2, 0, 0.75), V(-1.3, 0, 3.0)];
function groundHeight(x: number, z: number): number {
  const { d } = roadDist(x, z), ad = Math.abs(d);
  const rock = (fbm(x * 0.9, z * 0.9, 3) - 0.5) * 0.35 + (fbm(x * 3.1, z * 3.1, 9) - 0.5) * 0.08;
  const road = -0.05 + (fbm(x * 2, z * 2, 5) - 0.5) * 0.02 - Math.exp(-((Math.abs(d) - 0.33) ** 2) / 0.004) * 0.02;
  const berm = Math.exp(-((ad - ROAD_HALF - 0.12) ** 2) / 0.02) * 0.06;
  let h = THREE.MathUtils.lerp(road, rock + 0.06, smooth(ROAD_HALF - 0.1, ROAD_HALF + 0.35, ad)) + berm;
  for (const p of [...PADS, TOWER_AT]) h = THREE.MathUtils.lerp(0.02, h, smooth(0.55, 0.85, Math.hypot(x - p.x, z - p.z)));
  return h;
}
function buildGround(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(GW, GD, 270, 180); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, groundHeight(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const TW = 2048, TH = 1366, kx = GW / TW, kz = GD / TH;
  const ROCK_A = hex(0x1b1a19), ROCK_B = hex(0x46413b), CRACK = hex(0x0e0d0c), MOSS = hex(0x3a2b44);
  const DIRT_A = hex(0x6e5136), DIRT_B = hex(0xa98659), RUT = hex(0x4f3a27), GRAVEL = hex(0x7a7168);
  // a coarse distance grid keeps painting fast
  const GS = 6, gw = Math.ceil(TW / GS) + 1, gh = Math.ceil(TH / GS) + 1, dist = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) dist[j * gw + i] = roadDist(i * GS * kx - GW / 2, j * GS * kz - GD / 2).d;
  const D = (x: number, y: number) => {
    const fx = x / GS, fy = y / GS, i = Math.min(gw - 2, fx | 0), j = Math.min(gh - 2, fy | 0), u = fx - i, v = fy - j;
    const a = dist[j * gw + i], b = dist[j * gw + i + 1], c = dist[(j + 1) * gw + i], d = dist[(j + 1) * gw + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  // colour and a matching height map (for bump) are painted in one pass
  const bc = document.createElement('canvas'); bc.width = TW; bc.height = TH;
  const bctx = bc.getContext('2d')!, bimg = bctx.createImageData(TW, TH);
  const tex = paint(TW, TH, (px, py) => {
    const x = px * kx - GW / 2, z = py * kz - GD / 2, d = D(px, py), ad = Math.abs(d);
    const n = fbm(x * 1.6, z * 1.6, 1), n2 = fbm(x * 6, z * 6, 2);
    // rock: cracked plates (cellular), each plate its own shade, worn toward its edges, fine cracks inside
    const wx = x * 1.5 + (fbm(x * 2, z * 2, 40) - 0.5) * 0.5, wz = z * 1.5 + (fbm(x * 2, z * 2, 41) - 0.5) * 0.5;
    const W = worley(wx, wz, 50), edgeW = W.f2 - W.f1;
    const crack = smooth(0.07, 0.015, edgeW);
    const fine = smooth(0.025, 0.0, Math.abs(fbm(x * 3.2, z * 3.2, 8) - 0.5)) * 0.6;
    let rock = mix(ROCK_A, ROCK_B, 0.25 + W.id * 0.55 + (n2 - 0.5) * 0.35);
    rock = mix(rock, mix(rock, ROCK_A, 0.6), smooth(0.25, 0.07, edgeW));
    rock = mix(rock, MOSS, smooth(0.55, 0.8, fbm(x * 0.35 + 7, z * 0.35, 4)) * 0.55 * smooth(2, 7, x));
    rock = mix(rock, CRACK, clamp(crack * 0.95 + fine, 0, 0.95));
    let rockH = 0.55 + W.id * 0.15 + smooth(0.0, 0.25, edgeW) * 0.25 - crack * 0.5 - fine * 0.3 + n2 * 0.1;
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
    let c = mix(g, rock, edge), hgt = dirtH + (rockH - dirtH) * edge;
    // build-pad aprons are swept flat
    for (const p of [...PADS, TOWER_AT]) {
      const r = Math.hypot(x - p.x, z - p.z), k = (1 - smooth(0.55, 0.75, r)) * 0.9;
      c = mix(c, mix(hex(0x3b3630), hex(0x57504a), n2), k); hgt += (0.5 - hgt) * k;
    }
    const grit = (h2(px, py, 1) - 0.5) * 12, i4 = (py * TW + px) * 4, hv = clamp(hgt + (h2(px, py, 4) - 0.5) * 0.06, 0, 1) * 255;
    bimg.data[i4] = bimg.data[i4 + 1] = bimg.data[i4 + 2] = hv; bimg.data[i4 + 3] = 255;
    return [c[0] + grit, c[1] + grit, c[2] + grit];
  });
  bctx.putImageData(bimg, 0, 0);
  const bump = new THREE.CanvasTexture(bc); bump.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, bumpMap: bump, bumpScale: 3, roughness: 0.95, metalness: 0 });
  const m = new THREE.Mesh(geo, mat); m.receiveShadow = true;
  return m;
}

/** the slab's cut edge: rock strata under the battlefield, so it reads as a diorama from tilted cameras */
function buildSkirt(): THREE.Mesh {
  const strata = paint(512, 128, (x, y) => {
    const w = y / 128 + (fbm(x / 40, 0, 70) - 0.5) * 0.15, band = Math.floor(w * 7);
    const base = mix(hex(0x3a332d), hex(0x6a5a48), h2(band, 0, 71)), k = 0.75 + fbm(x / 9, y / 3, 72) * 0.45;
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
  const hx = GW / 2, hz = GD / 2;
  edge(-hx, hz, hx, hz, 0); edge(hx, hz, hx, -hz, 4); edge(hx, -hz, -hx, -hz, 8); edge(-hx, -hz, -hx, hz, 12);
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
  rock: new THREE.MeshStandardMaterial({ map: metalTex(0x4f4841, 9, 0), roughness: 0.95, flatShading: true }),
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
function pipe(parent: THREE.Object3D, x: number, z: number, yaw: number, len: number) {
  const g = new THREE.Group(); g.position.set(x, groundHeight(x, z), z); g.rotation.y = yaw; parent.add(g);
  mesh(new THREE.CylinderGeometry(0.07, 0.07, len, 14), MAT.copper, 0, len / 2 - 0.05, 0, g);
  const elbow = mesh(new THREE.TorusGeometry(0.14, 0.07, 10, 16, Math.PI / 2), MAT.copper, 0.14, len - 0.05, 0, g);
  elbow.rotation.set(0, 0, Math.PI / 2);
  mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 14), MAT.brass, 0, len * 0.4, 0, g);
  const out = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.25, 14), MAT.copper, 0.26, len + 0.09, 0, g); out.rotation.z = Math.PI / 2;
  mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 14), MAT.brass, 0.39, len + 0.09, 0, g).rotation.z = Math.PI / 2;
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
  const g = new THREE.Group(); g.position.set(p.x, 0.02, p.z); parent.add(g);
  const plate = mesh(new THREE.CylinderGeometry(0.5, 0.52, 0.05, 6), new THREE.MeshStandardMaterial({ color: 0x8a6a3a, metalness: 0.5, roughness: 0.6, transparent: true, opacity: 0.45 }), 0, 0, 0, g);
  plate.castShadow = false;
  const ring = mesh(new THREE.TorusGeometry(0.5, 0.025, 6, 6), MAT.brass, 0, 0.03, 0, g); ring.rotation.x = Math.PI / 2; ring.rotation.z = Math.PI / 6;
  return g;
}

// ---------- the Tesla tower (L3) ----------
interface Tesla { root: THREE.Group; orb: THREE.Mesh; core: THREE.Mesh; light: THREE.PointLight; arcs: THREE.LineSegments; pods: THREE.Vector3[]; halo: THREE.Sprite }
function rivets(parent: THREE.Object3D, r: number, y: number, n: number, size = 0.022) {
  const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 8, 6), MAT.brass, n), m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + Math.PI / n; m.makeTranslation(Math.cos(a) * r, y, Math.sin(a) * r); inst.setMatrixAt(i, m); }
  inst.castShadow = true; parent.add(inst);
}
function glowSprite(color: number, size: number) {
  const tex = paint(64, 64, (x, y) => { const r = Math.hypot(x - 31.5, y - 31.5) / 32, k = Math.max(0, 1 - r) ** 2.2 * 255; return [k, k, k]; }, false);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  s.scale.setScalar(size); return s;
}
function buildTesla(at: THREE.Vector3): Tesla {
  const root = new THREE.Group(); root.position.copy(at); scene.add(root);
  const oct = (r: number, h: number, mat: THREE.Material, y: number) => { const m = mesh(new THREE.CylinderGeometry(r, r * 1.04, h, 8), mat, 0, y, 0, root); m.rotation.y = Math.PI / 8; return m; };
  // pad: riveted octagon plate with a raised bevel and side lugs
  oct(0.5, 0.07, MAT.darkSteel, 0.035); oct(0.45, 0.06, MAT.steel, 0.1); oct(0.33, 0.05, MAT.darkSteel, 0.155);
  rivets(root, 0.47, 0.075, 24); rivets(root, 0.41, 0.135, 16);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2, lug = mesh(new THREE.BoxGeometry(0.12, 0.09, 0.16), MAT.brass, Math.cos(a) * 0.52, 0.06, Math.sin(a) * 0.52, root); lug.rotation.y = -a;
  }
  // coil column
  mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.08, 20), MAT.brass, 0, 0.21, 0, root);
  mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 20), MAT.darkSteel, 0, 0.44, 0, root);
  for (let i = 0; i < 9; i++) { const t = mesh(new THREE.TorusGeometry(0.125, 0.022, 8, 24), MAT.copper, 0, 0.27 + i * 0.042, 0, root); t.rotation.x = Math.PI / 2; }
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.44, 8), MAT.brass, Math.cos(a) * 0.155, 0.45, Math.sin(a) * 0.155, root); }
  mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.06, 20), MAT.brass, 0, 0.68, 0, root);
  mesh(new THREE.TorusGeometry(0.13, 0.02, 8, 24), MAT.brass, 0, 0.72, 0, root).rotation.x = Math.PI / 2;
  // glass orb with a lit core
  const orb = mesh(new THREE.SphereGeometry(0.17, 32, 24), new THREE.MeshPhysicalMaterial({ color: 0x050a14, metalness: 0.2, roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.82, emissive: 0x0b3a8a, emissiveIntensity: 0.45 }), 0, 0.86, 0, root);
  const core = mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: 0x9fd8ff }), 0, 0.86, 0, root);
  core.castShadow = false;
  const halo = glowSprite(0x4aa8ff, 0.9); halo.position.set(0, 0.86, 0); root.add(halo);
  // L3 capacitor pods with their own small coils and blue tips
  const pods: THREE.Vector3[] = [];
  for (const s of [-1, 1]) {
    const px = s * 0.33, pz = 0.12;
    mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.08, 12), MAT.brass, px, 0.17, pz, root);
    mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 12), MAT.darkSteel, px, 0.3, pz, root);
    for (let i = 0; i < 4; i++) { const t = mesh(new THREE.TorusGeometry(0.058, 0.014, 6, 16), MAT.copper, px, 0.23 + i * 0.035, pz, root); t.rotation.x = Math.PI / 2; }
    const tip = mesh(new THREE.SphereGeometry(0.045, 14, 10), new THREE.MeshBasicMaterial({ color: 0x7cc8ff }), px, 0.43, pz, root); tip.castShadow = false;
    const hs = glowSprite(0x3d8fff, 0.3); hs.position.set(px, 0.43, pz); root.add(hs);
    pods.push(V(px, 0.43, pz));
    // brass feed pipe from the column
    const curve = new THREE.CatmullRomCurve3([V(s * 0.13, 0.25, 0.04), V(s * 0.22, 0.2, 0.12), V(px, 0.16, pz)]);
    mesh(new THREE.TubeGeometry(curve, 12, 0.02, 8), MAT.brass, 0, 0, 0, root);
  }
  const light = new THREE.PointLight(0x5ab0ff, 2.5, 4.5, 1.6); light.position.set(0, 1.25, 0); root.add(light);
  const arcs = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xbfe6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  arcs.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 2 * 80), 3)); root.add(arcs);
  return { root, orb, core, light, arcs, pods, halo };
}
function updateArcs(t: Tesla, R: () => number) {
  const p = t.arcs.geometry.attributes.position as THREE.BufferAttribute; let k = 0;
  const bolt = (a: THREE.Vector3, b: THREE.Vector3, segs: number, amp: number) => {
    let prev = a.clone();
    for (let i = 1; i <= segs; i++) {
      const q = a.clone().lerp(b, i / segs);
      if (i < segs) q.add(V((R() - 0.5) * amp, (R() - 0.5) * amp, (R() - 0.5) * amp));
      if (k < 80) { p.setXYZ(k * 2, prev.x, prev.y, prev.z); p.setXYZ(k * 2 + 1, q.x, q.y, q.z); k++; }
      prev = q;
    }
  };
  const C = V(0, 0.86, 0);
  for (let i = 0; i < 4; i++) { const a = R() * Math.PI * 2, e = (R() - 0.3) * 1.2; bolt(C.clone().add(V(Math.cos(a) * 0.12, Math.sin(e) * 0.1, Math.sin(a) * 0.12)), C.clone().add(V(Math.cos(a) * 0.32, Math.sin(e) * 0.25 + 0.05, Math.sin(a) * 0.32)), 5, 0.06); }
  for (const pod of t.pods) if (R() < 0.6) bolt(pod, pod.clone().add(V((R() - 0.5) * 0.3, 0.12 + R() * 0.1, (R() - 0.5) * 0.3)), 3, 0.05);
  for (; k < 80; k++) { p.setXYZ(k * 2, 0, -9, 0); p.setXYZ(k * 2 + 1, 0, -9, 0); }
  p.needsUpdate = true; t.arcs.geometry.computeBoundingSphere();
}

// ---------- the Warrior (red brood brute) ----------
const CHITIN = (() => {
  const map = paint(256, 256, (x, y) => {
    const band = Math.abs(((y / 256) * 6) % 1 - 0.5) * 2; // plate rims across the segment
    const n = fbm(x / 18, y / 18, 21), v = fbm(x / 6, y / 40, 22);
    const k = 0.55 + n * 0.5 + smooth(0.75, 1, band) * 0.35;
    const c = mix(hex(0x2a0f10), hex(0x6a2321), smooth(0.35, 0.8, n) * 0.8);
    const vein = smooth(0.02, 0, Math.abs(v - 0.5)) * 0.8;
    const o = mix(c, hex(0x1a0808), vein * 0.5);
    return [o[0] * k, o[1] * k, o[2] * k];
  });
  const emi = paint(256, 256, (x, y) => { const v = fbm(x / 6, y / 40, 22), g = smooth(0.012, 0, Math.abs(v - 0.5)) * 255 * smooth(0.4, 0.7, fbm(x / 30, y / 30, 23)); return [g, g * 0.15, g * 0.08]; });
  return { map, emi };
})();
const shell = (tint = 1) => new THREE.MeshPhysicalMaterial({ map: CHITIN.map, emissiveMap: CHITIN.emi, emissive: 0xff2a10, emissiveIntensity: 1.2, color: new THREE.Color(tint, tint, tint), roughness: 0.32, metalness: 0.15, clearcoat: 0.8, clearcoatRoughness: 0.35 });
const SHELL = shell(), LEG = shell(0.9), BLADE = new THREE.MeshPhysicalMaterial({ color: 0x3a1414, roughness: 0.25, metalness: 0.3, clearcoat: 1, emissive: 0x400606 });

/** unit tapered segment along +Y (length 1) */
const segGeo = (r0: number, r1: number) => {
  // a leg segment: swollen near the base, pinched toward the joint (lathe profile, length 1 along +Y)
  const pts = [0, 0.08, 0.3, 0.6, 0.9, 1].map((t) => new THREE.Vector2((r0 + (r1 - r0) * t) * (1 + Math.sin(Math.min(1, t * 1.6) * Math.PI) * 0.35) * (t === 0 || t === 1 ? 0.6 : 1), t));
  return new THREE.LatheGeometry(pts, 10);
};
const JOINT = new THREE.SphereGeometry(0.042, 12, 8);
/** scythe claw along +Y with the curve bulging toward +X */
function scytheGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [], N = 10;
  for (let i = 0; i <= N; i++) { const t = i / N; pts.push(new THREE.Vector2(Math.sin(t * Math.PI) * 0.22 - t * 0.05, t)); }
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => V(p.x, p.y, 0)));
  const g = new THREE.TubeGeometry(curve, 24, 1, 8);
  const pos = g.attributes.position as THREE.BufferAttribute, tmp = new THREE.Vector3();
  // taper the tube and flatten it into a blade
  for (let i = 0; i < pos.count; i++) {
    tmp.fromBufferAttribute(pos, i);
    const t = clamp(tmp.y, 0, 1), c = curve.getPoint(t), r = 0.07 * (1 - t) ** 0.8 + 0.004;
    const off = tmp.clone().sub(c);
    pos.setXYZ(i, c.x + off.x * r * 1.0, c.y + off.y * r, c.z + off.z * r * 0.45);
  }
  g.computeVertexNormals(); return g;
}
/** place a +Y-unit part from a to b, with its local +X turned toward `side` */
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
function placeSeg(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, side: THREE.Vector3, width = 1) {
  _y.subVectors(b, a); const len = _y.length(); _y.divideScalar(len);
  _x.copy(side).addScaledVector(_y, -side.dot(_y)).normalize(); _z.crossVectors(_x, _y);
  _m.makeBasis(_x, _y, _z); o.quaternion.setFromRotationMatrix(_m); o.position.copy(a); o.scale.set(width, len, width);
}
interface Leg { side: number; hip: THREE.Vector3; foot: THREE.Vector3; coxa: THREE.Mesh; femur: THREE.Mesh; claw: THREE.Mesh; knee: THREE.Mesh; ankle: THREE.Mesh; phase: number }
interface Warrior { root: THREE.Group; body: THREE.Group; legs: Leg[]; abdomen: THREE.Object3D[]; mandibles: THREE.Object3D[]; head: THREE.Object3D; glow: THREE.PointLight }
function buildWarrior(at: THREE.Vector3, yaw: number): Warrior {
  const root = new THREE.Group(); root.position.copy(at); root.rotation.y = yaw; scene.add(root);
  const body = new THREE.Group(); body.position.y = 0.2; root.add(body);
  // the body runs along -Z (head) → +Z (tail); widths follow the cut-out's plates
  const seg = (z: number, w: number, h: number, l: number, parent: THREE.Object3D = body, ridge = true) => {
    const g = new THREE.Group(); g.position.z = z; parent.add(g);
    const m = mesh(new THREE.SphereGeometry(1, 20, 14), SHELL, 0, 0, 0, g); m.scale.set(w, h, l);
    if (ridge) { const r = mesh(new THREE.ConeGeometry(0.025, 1, 4), SHELL, 0, h * 0.92, 0, g); r.rotation.x = Math.PI / 2; r.scale.set(1, l * 1.9, 1.6); }
    for (const s of [-1, 1]) { const spike = mesh(new THREE.ConeGeometry(0.018, 0.09, 5), BLADE, s * w * 0.8, h * 0.55, l * 0.3, g); spike.rotation.set(-0.9, 0, s * -0.9); }
    return g;
  };
  const head = seg(-0.43, 0.13, 0.1, 0.15);
  for (const s of [-1, 1]) { // eyes + horns
    const eye = mesh(new THREE.SphereGeometry(0.022, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff5530 }), s * 0.055, 0.045, -0.08, head); eye.castShadow = false;
    const horn = mesh(new THREE.ConeGeometry(0.03, 0.2, 6), BLADE, s * 0.07, 0.07, -0.02, head); horn.rotation.set(-1.9, 0, s * 0.35);
  }
  const mandibles: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.05, -0.02, -0.11); head.add(pivot);
    const md = mesh(scytheGeo(), BLADE, 0, 0, 0, pivot);
    placeSeg(md, V(0, 0, 0), V(s * 0.02, -0.02, -0.17), V(-s, 0, 0), 0.55);
    mandibles.push(pivot);
  }
  seg(-0.27, 0.17, 0.115, 0.12); seg(-0.13, 0.18, 0.12, 0.11); seg(0.0, 0.17, 0.115, 0.1);
  const abdomen: THREE.Object3D[] = [];
  let parent: THREE.Object3D = body, z = 0.12;
  for (let i = 0; i < 5; i++) {
    const w = 0.16 - i * 0.024, g = seg(i === 0 ? z : 0.09, w, w * 0.72, 0.085, parent);
    abdomen.push(g); parent = g; z += 0.085;
  }
  const tip = mesh(new THREE.ConeGeometry(0.035, 0.18, 6), BLADE, 0, 0, 0.12, parent); tip.rotation.x = Math.PI / 2;
  // six legs: coxa up and out to the knee, femur out and down, scythe claw to the ground
  const legs: Leg[] = [];
  const HIPS: Array<[number, number, number]> = [[-0.27, -0.3, -0.62], [-0.13, 0.42, -0.05], [0.0, 0.42, 0.45]];
  HIPS.forEach(([hz, reachZ, footZ], li) => {
    for (const s of [-1, 1]) {
      const leg: Leg = {
        side: s, hip: V(s * 0.13, 0.2, hz), foot: V(s * (0.48 + (li === 1 ? 0.06 : 0)), 0, hz + footZ * 0.55 + reachZ * 0.1),
        coxa: mesh(segGeo(0.06, 0.045), LEG, 0, 0, 0, root), femur: mesh(segGeo(0.045, 0.03), LEG, 0, 0, 0, root),
        claw: mesh(scytheGeo(), BLADE, 0, 0, 0, root), knee: mesh(JOINT, LEG, 0, 0, 0, root), ankle: mesh(JOINT, LEG, 0, 0, 0, root), phase: (li % 2 === 0 ? 0 : 0.5) + (s > 0 ? 0.5 : 0),
      };
      legs.push(leg);
    }
  });
  const glow = new THREE.PointLight(0xff3018, 0.8, 1.6, 2); glow.position.set(0, 0.25, 0); root.add(glow);
  return { root, body, legs, abdomen, mandibles, head, glow };
}
const _a = new THREE.Vector3(), _k = new THREE.Vector3(), _f = new THREE.Vector3(), _ft = new THREE.Vector3();
function poseWarrior(w: Warrior, t: number, mode: string) {
  const walk = mode === 'walk', idle = mode !== 'still';
  const breath = idle ? Math.sin(t * 2.4) : 0;
  w.body.position.y = 0.2 + breath * 0.008 + (walk ? Math.abs(Math.sin(t * 9)) * 0.012 : 0);
  w.abdomen.forEach((a, i) => { a.rotation.y = idle ? Math.sin(t * 1.6 - i * 0.6) * 0.06 : 0; a.rotation.x = breath * 0.02; });
  w.mandibles.forEach((m, i) => { m.rotation.y = idle ? (i ? -1 : 1) * (0.15 + Math.max(0, Math.sin(t * 3.1)) ** 6 * 0.45) : 0.15 * (i ? -1 : 1); });
  w.head.rotation.y = idle ? Math.sin(t * 0.9) * 0.08 : 0;
  w.glow.intensity = 0.6 + (idle ? 0.25 * Math.sin(t * 4.3) : 0);
  for (const L of w.legs) {
    _a.copy(L.hip); _a.y = w.body.position.y;
    _ft.copy(L.foot);
    if (walk) { const ph = (t * 1.5 + L.phase) % 1, sw = ph < 0.5 ? ph / 0.5 : 1 - (ph - 0.5) / 0.5; _ft.z += (sw - 0.5) * 0.28; if (ph < 0.5) _ft.y += Math.sin((ph / 0.5) * Math.PI) * 0.1; }
    else if (idle) _ft.y += Math.max(0, Math.sin(t * 1.3 + L.phase * 7)) ** 12 * 0.05;
    // knee sits above and outward of the hip; femur tip above the foot
    _k.set(L.hip.x + L.side * 0.17, _a.y + 0.2, (_a.z * 0.6 + _ft.z * 0.4));
    _f.set(_ft.x - L.side * 0.04, 0.24, _ft.z - 0.02);
    const out = V(L.side, 0, 0);
    placeSeg(L.coxa, _a, _k, out); placeSeg(L.femur, _k, _f, out); L.knee.position.copy(_k); L.ankle.position.copy(_f); L.ankle.scale.setScalar(0.75);
    placeSeg(L.claw, _f, _ft, V(L.side * 0.4, 0, -1).normalize(), 1);
  }
}

// ---------- assemble ----------
scene.add(buildGround(), buildSkirt());
const props = new THREE.Group(); scene.add(props);
{
  const R = rng(7), geos = [1, 2, 3, 4, 5, 6].map((s) => rockGeo(s, 1));
  let placed = 0;
  for (let i = 0; i < 400 && placed < 70; i++) {
    const x = (R() - 0.5) * (GW - 1), z = (R() - 0.5) * (GD - 1);
    if (Math.abs(roadDist(x, z).d) < 1.05) continue;
    if ([...PADS, TOWER_AT].some((p) => Math.hypot(p.x - x, p.z - z) < 0.95)) continue;
    const r = 0.06 + R() ** 2.5 * 0.34, m = mesh(geos[placed % 6], MAT.rock, x, groundHeight(x, z) + r * 0.15, z, props);
    m.scale.setScalar(r); m.rotation.y = R() * 6; placed++;
  }
  pipe(props, -3.2, -2.3, 0.6, 0.55); pipe(props, 3.2, -3.4, 2.2, 0.4); pipe(props, 0.3, 2.6, -1.1, 0.7); pipe(props, -5.8, 1.4, 1.7, 0.5); pipe(props, 5.9, 2.4, 3.6, 0.6);
  cog(props, -0.6, -3.3, 0.45, 1.25); cog(props, 6.2, -2.4, 0.38, 1.1); cog(props, -6.4, -2.8, 0.5, 0.95);
  crate(props, 2.9, 1.9, 0.3); crate(props, -3.3, 3.9, -0.4); crate(props, -2.7, -3.6, 0.9);
  for (const p of PADS) hexPad(props, p);
  // loose gravel: one instanced mesh, thick on the road shoulders and scattered across the rock
  const N = 1400, peb = new THREE.InstancedMesh(rockGeo(11, 1), MAT.rock, N), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let n = 0;
  for (let i = 0; i < 9000 && n < N; i++) {
    const x = (R() - 0.5) * GW, z = (R() - 0.5) * GD, ad = Math.abs(roadDist(x, z).d);
    const want = ad < ROAD_HALF - 0.25 ? 0.12 : ad < ROAD_HALF + 0.25 ? 0.9 : 0.25;
    if (R() > want || [...PADS, TOWER_AT].some((p) => Math.hypot(p.x - x, p.z - z) < 0.6)) continue;
    const r = 0.015 + R() ** 3 * 0.05;
    m4.compose(V(x, groundHeight(x, z) + r * 0.2, z), q.setFromEuler(e.set(R() * 3, R() * 6, R() * 3)), V(r, r, r));
    peb.setMatrixAt(n++, m4);
  }
  peb.count = n; peb.castShadow = true; peb.receiveShadow = true; props.add(peb);
}
const tesla = buildTesla(TOWER_AT);
// faces along the road toward the outpost (local -Z is the head)
const warrior = buildWarrior(ALIEN_AT, -1.23);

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
function applyCamera(spinA = 0) {
  const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight, aspect = w / h;
  const close = S.zoom === 'close';
  // "game" ≈ the real field scale: a tower pad covers ~68 css px, as in the game today
  const viewH = close ? (aspect < 1 ? 5.2 : 3.4) : h / 68;
  const tgt = close ? V(-0.1, 0.25, -0.5) : V(0, 0, 0);
  camera.left = (-viewH * aspect) / 2; camera.right = (viewH * aspect) / 2; camera.top = viewH / 2; camera.bottom = -viewH / 2;
  const elev = S.cam === 'top' ? 89.9 : S.cam === 'iso' ? 35.26 : 55, yaw = (S.cam === 'iso' ? 45 : 0) + spinA;
  const e = THREE.MathUtils.degToRad(elev), y = THREE.MathUtils.degToRad(yaw);
  camera.position.copy(tgt).add(V(Math.sin(y) * Math.cos(e), Math.sin(e), Math.cos(y) * Math.cos(e)).multiplyScalar(60));
  camera.up.set(0, 1, 0); if (S.cam === 'top') camera.up.set(0, 0, -1);
  camera.lookAt(tgt); camera.updateProjectionMatrix();
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2) / S.px);
  renderer.setSize(w, h, false);
  canvas.style.imageRendering = S.px > 1 ? 'pixelated' : 'auto';
  applyCamera();
}
addEventListener('resize', resize);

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
  ['zoom', 'Zoom', [['game', 'Game size'], ['close', 'Close-up']]],
  ['light', 'Light', [['day', 'Day'], ['dusk', 'Dusk']]],
  ['anim', 'Alien', [['still', 'Still'], ['idle', 'Idle'], ['walk', 'Walk in place']]],
  ['px', 'Pixels', [['1', 'Sharp'], ['2', 'Chunky']]],
];
function buildBar() {
  const bar = document.getElementById('bar')!; bar.innerHTML = '';
  for (const [k, label, vals] of OPTS) {
    const g = document.createElement('div'); g.className = 'g'; g.innerHTML = `<span>${label}</span>`;
    for (const [v, name] of vals) {
      const b = document.createElement('button'); b.textContent = name; if (String(S[k]) === v) b.className = 'on';
      b.onclick = () => { (S as Record<string, unknown>)[k] = k === 'px' ? Number(v) : v; applyLight(); resize(); buildBar(); };
      g.appendChild(b);
    }
    bar.appendChild(g);
  }
  const g = document.createElement('div'); g.className = 'g';
  const b = document.createElement('button'); b.textContent = S.spin ? 'Stop turning' : 'Turn table'; if (S.spin) b.className = 'on';
  b.onclick = () => { S.spin = !S.spin; spinA = 0; applyCamera(); buildBar(); };
  g.appendChild(b); bar.appendChild(g);
  if (Q.has('shot')) bar.style.display = 'none';
}

// ---------- loop ----------
applyLight(); resize(); buildBar();
const info = document.getElementById('info')!; if (Q.has('shot')) info.style.display = 'none';
const arcR = rng(3); let last = performance.now(), arcT = 0, spinA = 0, fpsT = 0, frames = 0;
const fixedT = Q.has('t') ? Number(Q.get('t')) : null;
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = fixedT ?? now / 1000;
  poseWarrior(warrior, t, S.anim);
  arcT -= dt; if (arcT <= 0 || fixedT !== null) { updateArcs(tesla, arcR); arcT = 0.07; }
  const flick = 0.85 + 0.15 * Math.sin(t * 37) * Math.sin(t * 11);
  tesla.light.intensity = (S.light === 'dusk' ? 2.2 : 0.8) * flick; tesla.halo.material.opacity = 0.55 + 0.25 * flick;
  (tesla.core.material as THREE.MeshBasicMaterial).color.setHSL(0.57, 1, 0.75 + 0.1 * flick);
  if (S.spin) { spinA += dt * 20; applyCamera(spinA); }
  renderer.info.reset(); renderer.render(scene, camera);
  frames++; fpsT += dt;
  if (fpsT > 0.5) { info.innerHTML = `${Math.round(frames / fpsT)} fps · ${renderer.info.render.calls} draw calls · ${(renderer.info.render.triangles / 1000).toFixed(0)}k tris<br>Warrior + Tesla L3, built in code (no model files)`; frames = 0; fpsT = 0; }
  if (fixedT === null || !(window as unknown as { __done?: boolean }).__done) requestAnimationFrame(frame);
  if (fixedT !== null) (window as unknown as { __done?: boolean }).__done = true;
}
renderer.autoClear = true; renderer.info.autoReset = false;
requestAnimationFrame(frame);
