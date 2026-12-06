// A road bridge for the 3D maps: where the road crosses itself, its later pass rides an iron truss deck over the
// earlier one (the terrain raises the approaches on embankments, env.ts). Riveted plate deck on cross girders,
// a Warren truss down each side with brass rivet bosses at the joints, and masonry abutments capped in iron.
import * as THREE from 'three';
import { M } from './tesla';
import { fbm, hex, mix, paint, smooth, V, worley } from './util';

const MASONRY = new THREE.MeshStandardMaterial({
  roughness: 0.92,
  map: paint(256, 256, (x, y) => {
    // fitted fieldstone (Voronoi patches, wider than tall so they read as laid courses), each its own shade, pale worn
    // edges and dark mortar between: the same hand as the carved road's flagstones, not a grid of bricks
    const W = worley(x / 34 + (fbm(x / 60, y / 60, 93) - 0.5) * 0.6, y / 22, 91), e = W.f2 - W.f1, n = fbm(x / 14, y / 14, 92);
    const c = mix(mix(hex(0x4d463e), hex(0x7a6f61), 0.3 + W.id * 0.5 + (n - 0.5) * 0.4), hex(0x8a7f70), smooth(0.14, 0.05, e) * 0.35);
    return e < 0.05 ? mix([34, 30, 27], c, smooth(0.02, 0.05, e)) : c;
  }),
});

/** the bridge at `c` (deck top centre), along unit direction (tx, tz): `span` long, for a road `half` wide each side,
 *  standing on ground `ground` */
export function buildBridge(c: THREE.Vector3, tx: number, tz: number, span: number, half: number, ground: (x: number, z: number) => number): THREE.Group {
  const g = new THREE.Group(); g.name = 'bridge';
  g.position.copy(c); g.rotation.y = Math.atan2(tx, tz); // local +z runs along the road, +x across it
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const W = half + 0.1, T = 0.07, L = span + 0.3;
  add(new THREE.BoxGeometry(W * 2, T, L), M.plate, 0, -T / 2, 0); // deck
  // cross girders underneath, and two long stringers
  for (let z = -L / 2 + 0.12; z <= L / 2 - 0.1; z += 0.26) add(new THREE.BoxGeometry(W * 2 + 0.04, 0.06, 0.05), M.dark, 0, -T - 0.03, z);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.09, L), M.dark, s * W * 0.55, -T - 0.07, 0);
  // the trusses: chords, verticals and alternating diagonals, rivet bosses at the joints
  const H = 0.22, bays = Math.max(3, Math.round(L / 0.32)), bay = L / bays;
  for (const s of [-1, 1]) {
    const x = s * (W + 0.03);
    add(new THREE.BoxGeometry(0.045, 0.05, L), M.steel, x, 0.02, 0); // bottom chord
    add(new THREE.BoxGeometry(0.05, 0.04, L - bay), M.steel, x, H, 0); // top chord
    for (let i = 0; i <= bays; i++) {
      const z = -L / 2 + i * bay, end = i === 0 || i === bays;
      if (!end) add(new THREE.BoxGeometry(0.03, H, 0.03), M.steel, x, H / 2 + 0.02, z);
      if (i < bays) { // a diagonal across each bay, leaning alternately
        const z0 = z, z1 = z + bay, up0 = i === 0 ? 0.02 : (i % 2 ? H : 0.02), up1 = i === bays - 1 ? 0.02 : (i % 2 ? 0.02 : H);
        const len = Math.hypot(z1 - z0, up1 - up0), d = add(new THREE.BoxGeometry(0.025, 0.025, len), M.steel, x, (up0 + up1) / 2, (z0 + z1) / 2);
        d.rotation.x = -Math.atan2(up1 - up0, z1 - z0);
      }
      for (const y of end ? [0.02] : [0.02, H]) add(new THREE.SphereGeometry(0.02, 8, 6), M.brass, x + s * 0.025, y, z);
    }
  }
  // abutments at both ends, down to the ground below
  for (const e of [-1, 1]) {
    const z = e * (L / 2 + 0.06), w = new THREE.Vector3(0, 0, z).applyEuler(g.rotation).add(c), gy = Math.min(ground(w.x, w.z), c.y) - 0.15;
    const h = Math.max(0.05, c.y - T - gy), ab = add(new THREE.BoxGeometry(W * 2 + 0.24, h, 0.34), MASONRY, 0, -T - h / 2, z);
    (ab.geometry as THREE.BufferGeometry).computeBoundingSphere();
    add(new THREE.BoxGeometry(W * 2 + 0.3, 0.05, 0.4), M.dark, 0, -T + 0.005, z).castShadow = false;
  }
  void V;
  return g;
}
