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

/** Industrial riveted steel bridge deck: transverse plate seams, worn central wheel tracks, subtle rust, and hazard curbs. */
const DECK_MAT = (() => {
  const map = paint(256, 512, (x, y) => {
    const u = x / 256, v = y / 512, n = fbm(x / 18, y / 18, 94), fine = fbm(x / 5, y / 5, 95);
    const panelV = (v * 6) % 1, seamV = smooth(0.032, 0.008, Math.min(panelV, 1 - panelV));
    const seamU = smooth(0.018, 0.004, Math.abs(u - 0.5));
    // diamond steel tread micro-pattern
    const gx = Math.abs(((x * 0.25 + y * 0.25) % 2) - 1), gy = Math.abs(((x * 0.25 - y * 0.25 + 64) % 2) - 1);
    const tread = smooth(0.32, 0.14, Math.min(gx, gy)) * 0.09;
    let c = mix(hex(0x3a3e44), hex(0x5a5f66), 0.3 + n * 0.45 + (fine - 0.5) * 0.2 + tread);
    // worn wheel/claw tracks + packed road dust down the centre lanes
    const track = Math.exp(-(((Math.abs(u - 0.5) - 0.19) / 0.09) ** 2));
    c = mix(c, mix(hex(0x6d6152), hex(0x847664), fine), track * (0.34 + 0.18 * n));
    // rust patches near seams and gutters
    const rust = smooth(0.56, 0.8, fbm(x / 24, y / 24, 96) + (Math.abs(u - 0.5) > 0.34 ? 0.14 : 0));
    c = mix(c, hex(0x6a3c20), rust * 0.42);
    // weathered amber/black hazard safety strips along outer deck curbs
    if (u < 0.085 || u > 0.915) {
      const diag = (((u < 0.5 ? x : 256 - x) + y) / 22) % 1;
      const stripe = diag < 0.48 ? hex(0xc48c2c) : hex(0x1b1a18);
      c = mix(c, stripe, 0.72 * (0.65 + 0.35 * fine));
    }
    // dark recessed plate seams + bolt heads along panel borders
    const seam = Math.max(seamV, seamU * 0.75);
    c = mix(c, hex(0x161719), seam * 0.85);
    const rv = Math.min(panelV, 1 - panelV), ru = ((u * 12) % 1) - 0.5;
    if (rv > 0.045 && rv < 0.085 && Math.abs(ru) < 0.14 && u > 0.09 && u < 0.91) c = mix(c, hex(0x9a8c74), 0.55);
    return c;
  });
  const bump = paint(256, 512, (x, y) => {
    const u = x / 256, v = y / 512, panelV = (v * 6) % 1;
    const seamV = smooth(0.032, 0.008, Math.min(panelV, 1 - panelV)), seamU = smooth(0.018, 0.004, Math.abs(u - 0.5));
    const gx = Math.abs(((x * 0.25 + y * 0.25) % 2) - 1), gy = Math.abs(((x * 0.25 - y * 0.25 + 64) % 2) - 1);
    const tread = smooth(0.32, 0.14, Math.min(gx, gy)) * 0.18;
    const k = Math.max(0, Math.min(1, 0.55 + tread - Math.max(seamV, seamU * 0.7) * 0.45 + (fbm(x / 6, y / 6, 97) - 0.5) * 0.15)) * 255;
    return [k, k, k];
  }, false);
  return new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 0.9, roughness: 0.62, metalness: 0.52 });
})();
const BRIDGE_LAMP = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.55, 0.55) });

/** the bridge at `c` (deck top centre), along unit direction (tx, tz): `span` long, for a road `half` wide each side,
 *  standing on ground `ground` */
export function buildBridge(c: THREE.Vector3, tx: number, tz: number, span: number, half: number, ground: (x: number, z: number) => number): THREE.Group {
  const g = new THREE.Group(); g.name = 'bridge';
  g.position.copy(c); g.rotation.y = Math.atan2(tx, tz); // local +z runs along the road, +x across it
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const W = half + 0.1, T = 0.07, L = span + 0.3;
  add(new THREE.BoxGeometry(W * 2, T, L), DECK_MAT, 0, -T / 2, 0); // riveted industrial deck with wheel tracks and hazard curbs
  // raised inner wheel-guard curbs + transverse expansion joints
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.055, 0.036, L), M.dark, s * (W - 0.035), 0.016, 0);
  for (const z of [-L / 2 + 0.03, 0, L / 2 - 0.03]) add(new THREE.BoxGeometry(W * 2 - 0.08, 0.012, 0.045), M.dark, 0, 0.005, z).castShadow = false;
  // cross girders underneath, and two long stringers
  for (let z = -L / 2 + 0.12; z <= L / 2 - 0.1; z += 0.26) add(new THREE.BoxGeometry(W * 2 + 0.04, 0.06, 0.05), M.dark, 0, -T - 0.03, z);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.09, L), M.dark, s * W * 0.55, -T - 0.07, 0);
  // the trusses: chords, verticals and alternating diagonals, rivet bosses at the joints
  const H = 0.24, bays = Math.max(3, Math.round(L / 0.32)), bay = L / bays;
  for (const s of [-1, 1]) {
    const x = s * (W + 0.03);
    add(new THREE.BoxGeometry(0.05, 0.055, L), M.steel, x, 0.02, 0); // bottom chord
    add(new THREE.BoxGeometry(0.055, 0.045, L - bay), M.steel, x, H, 0); // top chord
    for (let i = 0; i <= bays; i++) {
      const z = -L / 2 + i * bay, end = i === 0 || i === bays;
      if (!end) add(new THREE.BoxGeometry(0.032, H, 0.032), M.steel, x, H / 2 + 0.02, z);
      if (i < bays) { // a diagonal across each bay, leaning alternately
        const z0 = z, z1 = z + bay, up0 = i === 0 ? 0.02 : (i % 2 ? H : 0.02), up1 = i === bays - 1 ? 0.02 : (i % 2 ? 0.02 : H);
        const len = Math.hypot(z1 - z0, up1 - up0), d = add(new THREE.BoxGeometry(0.026, 0.026, len), M.steel, x, (up0 + up1) / 2, (z0 + z1) / 2);
        d.rotation.x = -Math.atan2(up1 - up0, z1 - z0);
      }
      for (const y of end ? [0.02] : [0.02, H]) add(new THREE.SphereGeometry(0.022, 8, 6), M.brass, x + s * 0.026, y, z);
    }
  }
  // abutments at both ends, down to the ground below, crowned with corner bollards and warm amber bridge lanterns
  for (const e of [-1, 1]) {
    const z = e * (L / 2 + 0.06), w = new THREE.Vector3(0, 0, z).applyEuler(g.rotation).add(c), gy = Math.min(ground(w.x, w.z), c.y) - 0.15;
    const h = Math.max(0.05, c.y - T - gy), ab = add(new THREE.BoxGeometry(W * 2 + 0.24, h, 0.34), MASONRY, 0, -T - h / 2, z);
    (ab.geometry as THREE.BufferGeometry).computeBoundingSphere();
    add(new THREE.BoxGeometry(W * 2 + 0.3, 0.05, 0.4), M.dark, 0, -T + 0.005, z).castShadow = false;
    for (const s of [-1, 1]) {
      const bx = s * (W + 0.07), bz = e * (L / 2 + 0.05);
      add(new THREE.CylinderGeometry(0.048, 0.06, 0.22, 8), M.dark, bx, 0.09, bz);
      add(new THREE.CylinderGeometry(0.052, 0.052, 0.022, 8), M.brass, bx, 0.2, bz);
      add(new THREE.SphereGeometry(0.032, 8, 6), BRIDGE_LAMP, bx, 0.235, bz).castShadow = false;
      add(new THREE.ConeGeometry(0.048, 0.032, 8), M.brass, bx, 0.27, bz);
    }
  }
  void V;
  return g;
}
