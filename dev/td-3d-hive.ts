// The hive's exit on a 3D map: a cave cut into a blighted hill where the road begins. A rough rock vault roofs the
// cutting the road runs out of (the terrain raises the hill around it, td-3d-env.ts); its throat goes black a little
// way in. The blight has grown over it: glossy dark sacs heaped about the mouth, tendrils draped over the lip with
// glowing veins, and pustules that catch the bloom.
import * as THREE from 'three';
import { CAVE, CAVE_DEEP, CAVE_H, CAVE_TOP, caveHalf } from './td-3d-env';
import { fbm, hex, mix, paint, rng, smooth, V, worley } from './td-3d-util';

// rock as the ground's: dark plates with paler worn edges and grit
const ROCK = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true, map: paint(256, 256, (x, y) => {
  // crusted over by the blight like the ground at its mouth
  const W = worley(x / 40, y / 40, 43), e = W.f2 - W.f1, n = fbm(x / 9, y / 9, 44), v = fbm(x / 30, y / 30, 45);
  const c = mix(mix(hex(0x2a2226), hex(0x4a3f48), 0.3 + W.id * 0.5 + (n - 0.5) * 0.4), hex(0x5e5059), smooth(0.2, 0.05, e) * 0.4);
  return mix(c, hex(0xa050d8), smooth(0.05, 0.0, e) * smooth(0.45, 0.65, v) * 0.85);
}) });
const FLESH = new THREE.MeshStandardMaterial({ color: 0x24102a, roughness: 0.28, metalness: 0.05, emissive: new THREE.Color(0x5b1d8c), emissiveIntensity: 0.22 });
const VEIN = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.6, 3.6) });
const VOID = new THREE.MeshBasicMaterial({ color: 0x050208, side: THREE.DoubleSide });

/** a semi-ellipse arch outline (x across, y up) from -w to w */
function arc(w: number, h: number, n: number, rev = false) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= n; i++) { const a = Math.PI * (rev ? i / n : 1 - i / n); pts.push(new THREE.Vector2(Math.cos(a) * w, Math.sin(a) * h)); }
  return pts;
}

export function buildHive(ground: (x: number, z: number) => number, edgeBack: number): THREE.Group {
  const c = CAVE!, g = new THREE.Group(); g.name = 'hive';
  // local frame: x across the road, y up, z back into the hill
  g.matrixAutoUpdate = true;
  const m = new THREE.Matrix4().makeBasis(V(-c.tz, 0, c.tx), V(0, 1, 0), V(-c.tx, 0, -c.tz)); g.quaternion.setFromRotationMatrix(m);
  const floor = ground(c.x, c.z); g.position.set(c.x, floor - 0.04, c.z);
  const R = rng(77), add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };

  // the vault: an arch of rock run back into the hill, roughened
  const wi = caveHalf(), wo = wi + 0.65, len = Math.min(CAVE_DEEP + 0.15, edgeBack - 0.08);
  // the outer arch just under the hill's crest: the hill swallows its flanks
  const outline = [...arc(wo, CAVE_TOP - 0.02, 18), ...arc(wi, CAVE_H, 14, true)];
  const shape = new THREE.Shape(outline);
  const vault = new THREE.ExtrudeGeometry(shape, { depth: len, steps: Math.ceil(len * 6), bevelEnabled: false, curveSegments: 1 });
  const p = vault.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = Math.min(1, y / 0.15); // the feet stay put on the ground
    const n = (fbm(x * 2.2 + z * 0.7, y * 2.2 + z * 1.9, 41, 3) - 0.5) * 0.28 * k, r = Math.hypot(x, y) || 1;
    p.setXYZ(i, x + (x / r) * n, y + (y / r) * n, z + (fbm(x * 3, y * 3, 42, 2) - 0.5) * 0.12 * (z < 0.01 ? 1 : 0.3));
  }
  vault.computeVertexNormals();
  const uv = vault.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.6, uv.getY(i) * 0.6);
  add(vault, ROCK);
  // the throat: black a little way in
  add(new THREE.ShapeGeometry(new THREE.Shape(arc(wi + 0.1, CAVE_H + 0.05, 16).concat([new THREE.Vector2(-wi - 0.1, 0)]))), VOID, 0, 0, Math.min(0.9, len - 0.1)).castShadow = false;
  // boulders about the lip
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (0.05 + 0.9 * (i / 8)), r = wo + 0.1 + R() * 0.25, b = add(new THREE.IcosahedronGeometry(0.12 + R() * 0.16, 0), ROCK, Math.cos(a) * r, Math.sin(a) * (CAVE_TOP * 0.95) * 0.9 + 0.05, -0.05 + R() * 0.2);
    b.rotation.set(R() * 3, R() * 3, R() * 3); b.scale.y = 0.7;
  }

  // the blight: sacs heaped at the mouth's feet and up its shoulders
  const sacs = new THREE.SphereGeometry(1, 16, 12);
  for (let i = 0; i < 16; i++) {
    const side = i % 2 ? 1 : -1, t = R(), a = Math.PI * (side > 0 ? 0.04 + t * 0.32 : 0.96 - t * 0.32), r = wo - 0.05 + R() * 0.25;
    const s = 0.07 + R() * 0.12, o = add(sacs, FLESH, Math.cos(a) * r, Math.max(s * 0.6, Math.sin(a) * CAVE_TOP * 0.9), -0.1 + R() * 0.5);
    o.scale.set(s, s * (0.7 + R() * 0.3), s * (0.9 + R() * 0.4));
    if (R() < 0.6) { const q = add(new THREE.SphereGeometry(s * 0.22, 8, 6), VEIN, o.position.x + s * 0.5, o.position.y + s * 0.45, o.position.z - s * 0.5); q.castShadow = false; } // a pustule
  }
  // tendrils draped over the lip, each with a glowing vein along it
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.15 + 0.7 * (i / 6) + (R() - 0.5) * 0.08), top = V(Math.cos(a) * (wo - 0.1), Math.sin(a) * CAVE_TOP + 0.05, 0.35 + R() * 0.3);
    const lip = V(Math.cos(a) * (wi + 0.15), Math.sin(a) * CAVE_H + 0.12, -0.08), hang = lip.clone().add(V((R() - 0.5) * 0.1, -0.12 - R() * 0.22, -0.04));
    const curve = new THREE.CatmullRomCurve3([top, top.clone().lerp(lip, 0.5).add(V(0, 0.08, -0.06)), lip, hang]);
    const w = 0.025 + R() * 0.025;
    add(new THREE.TubeGeometry(curve, 24, w, 7), FLESH);
    const vein = add(new THREE.TubeGeometry(curve, 24, w * 0.28, 4), VEIN); vein.position.set(0, w * 0.75, -w * 0.4); vein.castShadow = false;
  }
  // veins creeping down onto the ground either side of the road
  for (const side of [-1, 1]) for (let k = 0; k < 3; k++) {
    const x0 = side * (wo - 0.1 + R() * 0.2), pts = [V(x0, 0.25 + R() * 0.2, 0.1)];
    for (let j = 1; j < 6; j++) { const q = pts[j - 1]; pts.push(V(q.x + side * (0.1 + R() * 0.15), Math.max(0.03, q.y - 0.09), q.z - 0.15 - R() * 0.15)); }
    const v = add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.012, 4), VEIN); v.castShadow = false;
  }
  return g;
}
