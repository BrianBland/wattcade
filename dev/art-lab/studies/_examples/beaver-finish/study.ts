// Example 3D study: Watershed's beaver, four surface treatments on the same shipped geometry. Shows lighting
// presets (try Harsh on r1d), a matched "Game" light, context layers (dam, cottage, water) and animation.
import * as THREE from 'three';
import { defineStudy, type Built3D } from '../../../api';
import { beaverModel, poseBeaver } from '../../../../../src/games/watershed/render/wildlife';
import { damSticks, houseGeometry } from '../../../../../src/games/watershed/render/buildings';

type Finish = (m: THREE.Mesh) => THREE.Material | void;

/** The shipped beaver with each mesh's material swapped/adjusted and its vertex colours remapped. */
function beaver(finish: Finish, recolor?: (c: THREE.Color) => void, ink = 0, inkColor = 0x1a0f08): Built3D {
  const root = beaverModel();
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  for (const m of meshes) {
    m.geometry = m.geometry.clone();
    const col = m.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (col && recolor) {
      const c = new THREE.Color();
      for (let i = 0; i < col.count; i++) { c.fromBufferAttribute(col, i); recolor(c); col.setXYZ(i, c.r, c.g, c.b); }
    }
    const next = finish(m);
    if (next) m.material = next;
    if (ink) { // inverted-hull outline: a back-face shell pushed out along the normals
      const hull = m.geometry.clone(), p = hull.getAttribute('position') as THREE.BufferAttribute, n = hull.getAttribute('normal') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * ink, p.getY(i) + n.getY(i) * ink, p.getZ(i) + n.getZ(i) * ink);
      const shell = new THREE.Mesh(hull, new THREE.MeshBasicMaterial({ color: inkColor, side: THREE.BackSide }));
      shell.name = 'ink'; shell.castShadow = false;
      m.add(shell);
    }
  }
  root.scale.setScalar(1.4);
  return { object: root, tick: (t) => poseBeaver(root, 1, Math.max(0, Math.sin(t * 0.7)) > 0.97 ? 1 : 0, 0, t) };
}

const std = (o: Partial<THREE.MeshStandardMaterialParameters>): Finish => () => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, ...o });
/** Lift lightness by `k` and scale saturation by `sat` (HSL). */
const lift = (k: number, sat = 1) => (c: THREE.Color) => { const h = { h: 0, s: 0, l: 0 }; c.getHSL(h); c.setHSL(h.h, Math.min(1, h.s * sat), Math.min(0.85, h.l * k)); };

export default defineStudy({
  kind: '3d',
  scope: '_examples',
  title: 'Beaver finish',
  layer: 'object',
  brief: 'Watershed beaver seen from ~30 m in low warm sun and close-up on landmark fly-ins. Must read as a beaver at a glance (orange teeth, paddle tail) and sit in the painterly valley without looking plastic or washed out.',
  axes: [
    { key: 'finish', label: 'Finish', hint: 'material / shading model' },
    { key: 'value', label: 'Value & colour', hint: 'how light/dark and saturated the fur is' },
    { key: 'edge', label: 'Edges', hint: 'outline / silhouette treatment' },
  ],
  rounds: [
    { n: 1, brief: 'Same geometry, four finishes: shipped, matte-lifted, toon + ink, wet sheen.' },
    { n: 2, brief: 'Wet sheen (r1d) rejected, so no specular gloss anywhere. Crosses the three survivors: velvet fur sheen (a soft, non-glossy highlight), toon with a thinner brown ink, and the shipped finish with ink only, to see whether the outline alone is what helps.' },
  ],
  stage: {
    camera: { position: [3.2, 1.6, 3.4], target: [0, 0.6, 0] },
    gameLight(scene) { // Watershed's renderer: warm low sun + sky/grass hemisphere, sky haze backdrop
      const sun = new THREE.DirectionalLight(0xffe9cc, 3.1); sun.position.set(-88, 96, -72);
      scene.add(sun, new THREE.HemisphereLight(0xcfe6ff, 0x52603a, 1.05));
      scene.background = new THREE.Color(0xbfd9e6);
    },
  },
  context: [
    { id: 'water', label: 'Pond surface', layer: 'background', build: () => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(4, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3f7f96, roughness: 0.15, transparent: true, opacity: 0.75 }));
      m.position.set(-2.4, 0.02, -2.2); m.receiveShadow = true; return m;
    } },
    { id: 'dam', label: 'Stick dam', layer: 'object', build: () => {
      const lay = damSticks(40, 3.2), sticks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.065, 1, 6).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 0.9 }), lay.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion();
      lay.forEach((s, n) => { q.setFromEuler(new THREE.Euler(0, s.ry, s.rz)); m.compose(new THREE.Vector3(s.x * 0.6, s.y * 0.6, s.z * 0.6), q, new THREE.Vector3(1, 1, s.len * 0.6)); sticks.setMatrixAt(n, m); });
      sticks.position.set(-0.6, 0, -2.2); sticks.rotation.y = Math.PI / 2 + 0.25; return sticks;
    } },
    { id: 'cottage', label: 'Cottage (scale ref)', layer: 'object', on: false, build: () => {
      const { geo } = houseGeometry({ wall: 0xf4ead6, roof: 0xb5473a, shutter: 0x2e6e4a });
      const h = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true })); h.position.set(3, 0, -4); h.rotation.y = -0.5; return h;
    } },
  ],
  variants: [
    { id: 'r1a', round: 1, title: 'As shipped', notes: 'Current game asset, the baseline.',
      attrs: { finish: 'vertex-colour fur, roughness 0.85', value: 'mid-dark browns', edge: 'none' },
      build: () => beaver(() => undefined) },
    { id: 'r1b', round: 1, title: 'Matte, lifted',
      notes: 'Reads from distance in shade; risks looking chalky in noon sun.',
      attrs: { finish: 'fully matte (roughness 1)', value: 'lighter, desaturated', edge: 'none' },
      build: () => beaver(std({ roughness: 1 }), (c) => { const h = { h: 0, s: 0, l: 0 }; c.getHSL(h); c.setHSL(h.h, h.s * 0.75, Math.min(0.85, h.l * 1.35 + 0.04)); }) },
    { id: 'r1c', round: 1, title: 'Toon + ink',
      notes: 'Storybook read; strongest silhouette at 30 m, most stylised.',
      attrs: { finish: 'toon 3-band', value: 'as shipped', edge: 'dark ink hull' },
      build: () => beaver(() => new THREE.MeshToonMaterial({ vertexColors: true }), undefined, 0.022) },
    { id: 'r1d', round: 1, title: 'Wet sheen',
      notes: 'Just out of the water: glossy, darker, more saturated.',
      attrs: { finish: 'glossy (roughness 0.35)', value: 'darker, saturated', edge: 'none' },
      build: () => beaver(std({ roughness: 0.35 }), (c) => { const h = { h: 0, s: 0, l: 0 }; c.getHSL(h); c.setHSL(h.h, Math.min(1, h.s * 1.3), h.l * 0.8); }) },

    { id: 'r2a', round: 2, title: 'Velvet fur', from: 'r1b',
      notes: 'Matte base with a fur-like sheen: a soft warm halo at grazing angles instead of a hot spot. Barely lifted and a muted sheen so it holds up under Harsh light.',
      attrs: { finish: 'matte + velvet sheen (no specular)', value: 'as shipped, natural saturation', edge: 'soft sheen rim' },
      build: () => beaver(() => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, metalness: 0, sheen: 0.7, sheenColor: new THREE.Color(0xb98a5e), sheenRoughness: 0.7 }), lift(1.04)) },
    { id: 'r2b', round: 2, title: 'Toon, fine brown ink', from: ['r1c', 'r1b'],
      notes: 'r1c with a hull half as thick, in dark brown instead of near-black, and slightly lifted values: storybook read, softer.',
      attrs: { finish: 'toon 3-band', value: 'slightly lifted', edge: 'thin dark-brown ink' },
      build: () => beaver(() => new THREE.MeshToonMaterial({ vertexColors: true }), lift(1.12), 0.011, 0x3a2112) },
    { id: 'r2c', round: 2, title: 'Shipped + ink', from: ['r1a', 'r1c'],
      notes: 'The shipped finish untouched, plus the thin brown outline: isolates the outline from the toon shading.',
      attrs: { finish: 'vertex-colour fur, roughness 0.85', value: 'mid-dark browns', edge: 'thin dark-brown ink' },
      build: () => beaver(() => undefined, undefined, 0.011, 0x3a2112) },
  ],
});
