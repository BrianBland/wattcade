// The city around the Piano Hoist skyscraper (`climb` mode), built with it by skyscraper.ts. The camera climbs with the
// load until it looks over the rooftops, so the streets and blocks run on until the fog has closed: no edge, no sky under
// a building. `cityBlocks` is the plan (pure, `test/city.test.ts`); `buildCity` merges it into a handful of meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addToonOutlines, type MatFactory } from './models';

/** Where this stage's fog ends before the camera pulls back (renderer.ts moves it out with the shot). */
export const CITY_FOG_FAR = 110;
/** The ground, world units. */
export const CITY_GROUND = { halfW: 280, nearZ: 45, farZ: -150 };
/** Streets running across the shot (z) and avenues running away from it (x), as [from, to]. */
export const CITY_STREETS: ReadonlyArray<readonly [number, number]> = [[7.6, 12.6], [-6.5, -1.9], [-30.5, -25.5], [-54, -48], [-82, -76]];
const AVENUE_W = 6;
const BLOCK_W = 46;
const BLOCKS = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4];
/** Blocks with a dressed main street; the shot is never wide enough there to see further along it. */
const STREET_BLOCKS = [-3, -2, -1, 0, 1];
/** Centre of the avenue left of block `k`. The skyscraper and your bike are on block -1. */
const avenueX = (k: number) => 22 + BLOCK_W * k;
export const CITY_AVENUES: ReadonlyArray<readonly [number, number]> = [...BLOCKS, 5].map((k) => [avenueX(k) - AVENUE_W / 2, avenueX(k) + AVENUE_W / 2]);

interface Building {
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  color: string;
  /** Row 0 is the shops on the main street (inked); the rest fade into the haze behind them. */
  row: number;
  awning?: string;
  tank?: boolean;
  ac?: boolean;
  antenna?: boolean;
}

const SHOP_COLS = ['#74b9ff', '#ff9ff3', '#ffeaa7', '#a29bfe', '#7ee0b8', '#ffb38a'];
const AWNINGS = ['#ff3b5c', '#2b9eff', '#2de2a6', '#ffd836'];
const FAR_COLS = ['#8fb3d9', '#b8a6e0', '#9fd1c4', '#d9b3c7'];

/** Every building: pastel shops on the main street, mid-rises behind them, then towers, then a hazy skyline. */
export function cityBlocks(): Building[] {
  const out: Building[] = [];
  /** `n` lots side by side between the avenues of block `k`. */
  const lots = (k: number, n: number, each: (x: number, i: number) => void) => {
    const from = avenueX(k) + AVENUE_W / 2 + 1;
    const lot = (BLOCK_W - AVENUE_W - 2) / n;
    for (let j = 0; j < n; j++) each(from + lot * (j + 0.5), (k + 6) * n + j);
  };
  for (const k of BLOCKS) {
    if (STREET_BLOCKS.includes(k)) {
      lots(k, 8, (x, i) => out.push({
        row: 0, x, z: -10.8, w: 3.9, h: 4.8 + (i % 3) * 2.1, d: 2.8, color: SHOP_COLS[i % SHOP_COLS.length]!,
        awning: AWNINGS[i % AWNINGS.length], tank: i % 3 === 1, ac: i % 3 !== 1,
      }));
      lots(k, 5, (x, i) => out.push({
        row: 1, x, z: -19.4, w: 5.4 + (i % 3) * 0.6, h: 8.5 + ((i * 3) % 5) * 1.5, d: 5.4, color: FAR_COLS[(i + 2) % FAR_COLS.length]!, ac: i % 2 === 0,
      }));
    }
    lots(k, 4, (x, i) => {
      const h = 14 + ((i * 7) % 5) * 5.5;
      out.push({ row: 2, x, z: -37 - (i % 2) * 2.5, w: 5 + (i % 3) * 1.5, h, d: 5, color: FAR_COLS[i % FAR_COLS.length]!, antenna: h > 30, tank: i % 4 === 1, ac: i % 2 === 0 });
    });
    lots(k, 3, (x, i) => out.push({ row: 3, x, z: -65 + (i % 2) * 3, w: 8.5 + (i % 3), h: 18 + ((i * 5) % 7) * 4, d: 8, color: FAR_COLS[(i + 1) % FAR_COLS.length]! }));
  }
  return out;
}

const tint = new THREE.Color();
/** Paint a whole geometry one colour, so pieces of any colour merge into one mesh. */
function paint<G extends THREE.BufferGeometry>(geo: G, color: string): G {
  tint.set(color);
  const n = geo.attributes.position!.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) tint.toArray(col, i * 3);
  return geo.setAttribute('color', new THREE.BufferAttribute(col, 3)) as G;
}

/** A flat rectangle on the ground at height `y`. */
function quad(x0: number, x1: number, z0: number, z1: number, y: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  return g;
}

/** The geometry of one layer of the city: brick (tiled windows), plain parts and lit glass. */
interface Pile { walls: THREE.BufferGeometry[]; plain: THREE.BufferGeometry[]; glass: THREE.BufferGeometry[] }

function pileBuilding(b: Building, p: Pile): void {
  const walls = new THREE.BoxGeometry(b.w, b.h, b.d);
  // One `cityWindows` cell per window; the UV tiling would put windows on the roof too, but the parapet covers it.
  const uv = walls.attributes.uv!;
  const cols = Math.max(1, Math.round(b.w / 1.3));
  const floors = Math.max(1, Math.round(b.h / 1.6));
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * cols, uv.getY(i) * floors);
  p.walls.push(paint(walls.translate(b.x, b.h / 2, b.z), b.color));
  const put = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => p.plain.push(paint(geo.translate(b.x + x, y, b.z + z), color));
  put(new THREE.BoxGeometry(b.w + 0.3, 0.4, b.d + 0.3), '#f4efe6', 0, b.h + 0.2, 0);
  if (b.awning) {
    // Striped shopfront: glass window + a slanted awning over it.
    p.glass.push(new THREE.BoxGeometry(b.w * 0.8, 1.5, 0.12).translate(b.x, 1.05, b.z + b.d / 2 + 0.07));
    put(new THREE.BoxGeometry(b.w * 0.86, 0.14, 1.1).rotateX(0.38), b.awning, 0, 2.15, b.d / 2 + 0.45);
  }
  if (b.tank) {
    const x = b.w * 0.22;
    for (const [lx, lz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]] as const) {
      put(new THREE.BoxGeometry(0.1, 0.9, 0.1), '#6b3f20', x + lx, b.h + 0.85, lz);
    }
    put(new THREE.CylinderGeometry(0.62, 0.62, 1.2, 12), '#b9783f', x, b.h + 1.9, 0);
    put(new THREE.ConeGeometry(0.7, 0.5, 12), '#6b3f20', x, b.h + 2.75, 0);
  }
  if (b.ac) for (const ax of [-0.25, 0.2]) put(new THREE.BoxGeometry(0.7, 0.5, 0.6), '#c9d3e3', b.w * ax, b.h + 0.65, -b.d * 0.15);
  if (b.antenna) {
    put(new THREE.CylinderGeometry(0.06, 0.12, 3.2, 6), '#c9d3e3', 0, b.h + 2, 0);
    put(new THREE.SphereGeometry(0.16, 8, 6), '#ff2442', 0, b.h + 3.65, 0);
  }
}

function pileCar(p: Pile, x: number, z: number, color: string): void {
  const round = Math.abs(x) < 20 ? 12 : 8;
  const put = (geo: THREE.BufferGeometry, c: string, dx: number, y: number, dz: number) => p.plain.push(paint(geo.translate(x + dx, y, z + dz), c));
  put(new THREE.BoxGeometry(3.0, 0.8, 1.5), color, 0, 0.65, 0);
  p.glass.push(new THREE.BoxGeometry(1.7, 0.7, 1.36).translate(x - 0.15, 1.35, z));
  if (color === TAXI) put(new THREE.BoxGeometry(0.6, 0.25, 0.3), '#ffffff', -0.15, 1.85, 0);
  for (const [wx, wz] of [[-0.95, 0.76], [0.95, 0.76], [-0.95, -0.76], [0.95, -0.76]] as const) {
    put(new THREE.CylinderGeometry(0.34, 0.34, 0.24, round).rotateX(Math.PI / 2), '#1c1b29', wx, 0.34, wz);
  }
}
const TAXI = '#ffd026';

function pileStreetFurniture(p: Pile): void {
  const put = (geo: THREE.BufferGeometry, c: string, x: number, y: number, z: number) => p.plain.push(paint(geo.translate(x, y, z), c));
  const lamp = (x: number, z: number) => {
    put(new THREE.CylinderGeometry(0.1, 0.14, 4.4, 6), '#394257', x, 2.2, z);
    put(new THREE.BoxGeometry(0.9, 0.12, 0.12), '#394257', x + 0.4, 4.35, z);
    put(new THREE.SphereGeometry(0.26, 8, 6), '#ffe98a', x + 0.8, 4.2, z);
  };
  const tree = (x: number, z: number) => {
    put(new THREE.BoxGeometry(1.2, 0.6, 1.2), '#b9783f', x, 0.3, z);
    put(new THREE.CylinderGeometry(0.12, 0.16, 1.4, 6), '#8c532b', x, 1.3, z);
    put(new THREE.SphereGeometry(1.0, 9, 7), '#35cc5c', x, 2.5, z);
  };
  // The far kerb of the main street. The middle block's own trees and people are in locales.ts, since they move.
  for (const k of STREET_BLOCKS) {
    for (let j = 0; j < 4; j++) {
      const x = avenueX(k) + 8.2 + j * 9.6;
      lamp(x, -7.2);
      if (k !== -1) tree(x + 4.6, -7.6);
    }
  }
  for (const [x, col] of [[9.2, TAXI], [14.6, '#ff6b8b'], [28.4, '#70d6ff'], [34.6, '#ffffff'], [44, TAXI], [-13.4, '#8ee07a'], [-31, '#ff9f5a'], [-40, '#70d6ff'], [-46.5, TAXI], [54, '#ff6b8b'], [77, '#8ee07a'], [-60, '#ffffff'], [-80, '#ff6b8b']] as const) {
    pileCar(p, x, -5.4, col);
  }
}

export function buildCity(mats: MatFactory): THREE.Group {
  const root = new THREE.Group();
  const flat = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    root.add(m);
  };

  // --- Ground: paving slabs everywhere, the road grid laid over them, then its paint ---
  const { halfW, nearZ, farZ } = CITY_GROUND;
  const slabs = quad(-halfW, halfW, farZ, nearZ, -0.04);
  const pos = slabs.attributes.position!;
  for (let i = 0; i < pos.count; i++) slabs.attributes.uv!.setXY(i, pos.getX(i) / 4, pos.getZ(i) / 4);
  flat(slabs, mats.toon('#ffffff', { tex: 'sidewalkSlabs' }));
  const roads: THREE.BufferGeometry[] = [];
  const lines: THREE.BufferGeometry[] = [];
  const line = (x0: number, x1: number, z0: number, z1: number, color: string) => lines.push(paint(quad(x0, x1, z0, z1, -0.012), color));
  for (const [z0, z1] of CITY_STREETS) roads.push(quad(-halfW, halfW, z0, z1, -0.026));
  for (const [x0, x1] of CITY_AVENUES) {
    // Between the streets only, so no two road surfaces share a plane.
    const edges = [farZ, ...[...CITY_STREETS].sort((a, b) => a[0] - b[0]).flat(), nearZ];
    for (let i = 0; i < edges.length; i += 2) roads.push(quad(x0, x1, edges[i]!, edges[i + 1]!, -0.026));
  }
  for (const [z0, z1] of CITY_STREETS) {
    for (const k of BLOCKS) {
      const from = avenueX(k) + AVENUE_W / 2;
      const to = avenueX(k + 1) - AVENUE_W / 2;
      const mid = (z0 + z1) / 2;
      for (let x = from + 3; x < to - 3.6; x += 3.2) line(x, x + 1.6, mid - 0.09, mid + 0.09, '#ffd836');
      // Kerb stones both sides, and a zebra crossing at each end of the block.
      for (const z of [z0, z1]) line(from, to, z - 0.12, z + 0.12, '#eef1f6');
      for (const x of [from + 0.6, to - 2.1]) for (let z = z0 + 0.5; z < z1 - 0.5; z += 0.95) line(x, x + 1.5, z, z + 0.48, '#f3f6fc');
    }
  }
  flat(mergeGeometries(roads)!, mats.toon('#4a5267'));
  flat(mergeGeometries(lines)!, mats.toon('#ffffff', { vertexColors: true }));

  // --- Buildings: the main street with ink, everything behind it without (small on screen, and hazy) ---
  const near: Pile = { walls: [], plain: [], glass: [] };
  const far: Pile = { walls: [], plain: [], glass: [] };
  for (const b of cityBlocks()) pileBuilding(b, b.row === 0 ? near : far);
  pileStreetFurniture(near);
  const wallMat = mats.toon('#ffffff', { tex: 'cityWindows', vertexColors: true });
  const plainMat = mats.toon('#ffffff', { vertexColors: true });
  const street = new THREE.Group();
  street.add(new THREE.Mesh(mergeGeometries(near.walls)!, wallMat));
  street.add(new THREE.Mesh(mergeGeometries(near.plain)!, plainMat));
  street.add(new THREE.Mesh(mergeGeometries(near.glass)!, mats.toon('#bfe9ff', { emissive: '#9fdcff', emissiveIntensity: 0.3 })));
  for (const m of street.children) m.castShadow = m.receiveShadow = true;
  addToonOutlines(street, mats, 0.044, '#1b162e');
  root.add(street);
  root.add(new THREE.Mesh(mergeGeometries(far.walls)!, wallMat));
  root.add(new THREE.Mesh(mergeGeometries(far.plain)!, plainMat));
  return root;
}
