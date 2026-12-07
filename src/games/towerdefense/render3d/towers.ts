// The Flamethrower, Prism Lens and Mortar towers (levels 1-5, levels.ts) for the 3D test page, built in code to
// sit beside the Tesla: the same riveted tread-plate plinth, each in its own colour and with its own weapon on top.
// L2-L4 follow the 2D upgrade art (bottles or side pieces, then cells or capsules, then armour skirts); L5 is the
// unlock-only capstone, with gilded trim and a new silhouette and firing moment:
//   Flamethrower (red): copper fuel tanks, a firebox and a duckbill nozzle with a blue pilot flame; it fires a fanning
//     shader flame. L5 "Dragon's Maw": a gaping toothed dragon jaw, blue-hot crucible tanks and a plasma-cored jet.
//   Prism Lens (purple): a clear refracting violet crystal (live cube-map reflections, a glowing heart, light held
//     inside), glints, motes and a glyph ring; the glow grows from the heart to engulf it, then the beam fires. L5
//     "Lotus": three whorls of crystal petals round a bud, beaming into a floating focus that fires the beam.
//   Mortar (hazard yellow): a banded barrel on trunnions with a loader arm that drops a shell from the rack into the
//     muzzle after each shot. L5 "Revolver": five barrels that turn after each shot, fed by a fixed loader.
import * as THREE from './three';
import { ParametricGeometry } from 'three/examples/jsm/geometries/ParametricGeometry.js';
import { RoundedBoxGeometry } from './three';
import { Helix, M, chamferPoly, lathe, mesh, metal, ring } from './tesla';
import { V, fbm, paint, smooth } from './util';
import { GOLD, HAZARD, Levels, armour, bottles, masterwork } from './levels';

const hdr = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });
const add = (r: number, g: number, b: number, o = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
const gaugeFace = paint(64, 64, (x, y) => { const dx = x - 32, dy = y - 32, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx); const tick = d > 22 && d < 28 && Math.abs(((a / (Math.PI / 8)) % 1 + 1) % 1 - 0.5) > 0.42 ? 1 : 0; const red = d > 22 && d < 28 && a > 0.3 && a < 1.2 ? 1 : 0; return red ? [200, 40, 30] : tick ? [40, 34, 28] : [236, 226, 204]; });
/** a small round gauge facing +Z, with a needle the caller can turn */
function gauge(parent: THREE.Object3D, r: number): THREE.Object3D {
  const g = new THREE.Group(); parent.add(g);
  mesh(new THREE.CylinderGeometry(r, r, r * 0.5, 24), M.brass, g).rotation.x = Math.PI / 2;
  const f = mesh(new THREE.CircleGeometry(r * 0.82, 24), new THREE.MeshStandardMaterial({ map: gaugeFace, roughness: 0.4 }), g, 0, 0, r * 0.26); f.castShadow = false;
  const needle = new THREE.Group(); needle.position.z = r * 0.3; g.add(needle);
  mesh(new THREE.BoxGeometry(r * 0.08, r * 0.7, r * 0.05), new THREE.MeshBasicMaterial({ color: 0x8a1a10 }), needle, 0, r * 0.3, 0);
  g.userData.needle = needle; return g;
}
/** the shared base: dark footing, tread-plate octagon, brass band and rivets, vents lit in the tower's colour, pipe stubs */
function plinth(r: THREE.Object3D, vent: THREE.Material) {
  mesh(chamferPoly(8, 0.52, 0.06, 0.012), M.dark, r);
  mesh(chamferPoly(8, 0.48, 0.08, 0.014), M.plate, r, 0, 0.05, 0);
  mesh(new THREE.TorusGeometry(0.46, 0.008, 6, 8), M.brass, r, 0, 0.125, 0).rotation.set(Math.PI / 2, 0, Math.PI / 8);
  ring(r, new THREE.SphereGeometry(0.011, 8, 6), M.brass, 0.445, 0.13, 32, Math.PI / 32);
  const slit = new THREE.BoxGeometry(0.05, 0.007, 0.006);
  for (let i = 0; i < 8; i++) {
    if (i % 4 === 0) continue;
    const a = (i / 8) * Math.PI * 2, ap = 0.48 * Math.cos(Math.PI / 8) - 0.012;
    for (let k = 0; k < 3; k++) { const v = mesh(slit, vent, r, Math.cos(a) * ap, 0.072 + k * 0.016, Math.sin(a) * ap); v.rotation.y = -a - Math.PI / 2; v.castShadow = false; }
  }
  for (const s of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(s * 0.47, 0.08, 0); r.add(g);
    mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 18), M.copper, g).rotation.z = Math.PI / 2;
    for (const x of [-0.04, 0.05]) mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.014, 18), M.brass, g, x * s, 0, 0).rotation.z = Math.PI / 2;
  }
}
const tube = (pts: THREE.Vector3[], r: number, m: THREE.Material, parent: THREE.Object3D, seg = 24) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 10), m, parent);
/** yaw a head group so its +Z points at a world target */
function aimYaw(head: THREE.Object3D, target: THREE.Vector3, k: number) {
  head.parent!.updateWorldMatrix(true, false);
  const p = head.parent!.worldToLocal(target.clone()), want = Math.atan2(p.x, p.z);
  let d = want - head.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); head.rotation.y += d * k;
}

export interface Tower { readonly root: THREE.Group; readonly light: THREE.PointLight; setVisible(v: boolean): void }

// ---------- Flamethrower ----------
/** polished red copper: the tanks and pipes, saturated enough to read red (not brown) against the dark ground */
const RED_COPPER = (() => { const b = metal(0xd2552a, 51, 0.3, 0.95, 0.12); const m = new THREE.MeshPhysicalMaterial({ map: b.map, metalness: 0.95, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.2, emissive: 0x3a0a02, emissiveIntensity: 1 }); return m; })();
const PIPE_COPPER = metal(0x9a5434, 54, 0.42, 0.95, 0.12);
const BILL_STEEL = (() => { const m = metal(0x77726a, 52, 0.38, 0.85, 0.35); m.side = THREE.DoubleSide; return m; })();
/** the duckbill's throat glow: white-orange in the middle of the slot, red at its ends */
const SLOT = paint(128, 32, (x, y) => { const u = Math.abs(x / 63.5 - 1), v = Math.abs(y / 15.5 - 1), k = (1 - u ** 3) * (1 - v * v), n = 0.85 + fbm(x / 7, y / 4, 53) * 0.3; return [255 * Math.min(1, k * 1.4 * n), 200 * k ** 2 * n, 70 * k ** 4 * n]; });
const superRect = (a: number, w: number, h: number, e = 0.35) => { const c = Math.cos(a), s = Math.sin(a); return [w * Math.sign(c) * Math.abs(c) ** e, h * Math.sign(s) * Math.abs(s) ** e]; };
/** the duckbill: a rounded square throat flaring into a wide, flat, riveted mouth, along +Z */
const BILL = { len: 0.16, w0: 0.042, h0: 0.042, w1: 0.13, h1: 0.026 };
const billWH = (v: number) => [BILL.w0 + (BILL.w1 - BILL.w0) * v ** 1.15, BILL.h0 + (BILL.h1 - BILL.h0) * Math.min(1, v * 1.4)];
function duckbillGeo(): THREE.BufferGeometry {
  return new ParametricGeometry((u: number, v: number, out: THREE.Vector3) => {
    const [w, h] = billWH(v), [x, y] = superRect(u * Math.PI * 2, w, h); out.set(x, y, v * BILL.len);
  }, 48, 16);
}
/** the jet's body: crossed fan-shaped sheets (unit length along +Z, widening to `spread` each side) running a scrolling
 *  turbulent-fire shader: blue at the nozzle, a white-yellow core, orange body and ragged red edges and tips */
const FAN_VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FAN_FRAG = /* glsl */`
  uniform float uT, uK, uSeed, uHot; varying vec2 vUv;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
  void main() {
    float x = vUv.x * 2.0 - 1.0, y = vUv.y;
    vec2 q = vec2(x * (2.2 + y * 2.0), y * 4.5 - uT * 6.5);
    float a = fbm(q), b = fbm(q * 2.3 + vec2(3.7, -uT * 4.0));
    float edge = 1.0 - smoothstep(0.2, 1.0, abs(x) + (a - 0.5) * 1.25);
    float tail = 1.0 - smoothstep(0.45, 1.0, y + (b - 0.5) * 0.6);
    float i = edge * tail * (0.35 + 0.9 * a) * (0.65 + 0.7 * b) * smoothstep(0.0, 0.05, y) * (1.15 - y * 0.35);
    vec3 col = mix(vec3(0.4, 0.025, 0.0), vec3(1.15, 0.22, 0.015), smoothstep(0.18, 0.5, i));
    col = mix(col, vec3(1.7, 0.8, 0.16), smoothstep(0.65, 1.05, i));
    col = mix(col, vec3(0.55, 0.85, 2.4), uHot * smoothstep(0.5, 0.95, i) * (1.0 - smoothstep(0.08, 0.5, y)));
    col = mix(vec3(0.25, 0.45, 1.6), col, smoothstep(0.0, 0.12 + uHot * 0.1, y));
    float al = smoothstep(0.16, 0.55, i) * uK;
    gl_FragColor = vec4(col * al, al);
  }`;
class FlameFan {
  readonly group = new THREE.Group(); private mats: THREE.ShaderMaterial[] = [];
  constructor(spread: number) {
    const g = new THREE.BufferGeometry(), pos: number[] = [], uv: number[] = [], idx: number[] = [], NX = 8, NZ = 16;
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
      const v = j / NZ, u = i / NX, hw = 0.05 + spread * v; pos.push((u * 2 - 1) * hw, 0, v); uv.push(u, v);
    }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    [0, 0.45, -0.45].forEach((roll, k) => {
      const m = new THREE.ShaderMaterial({ vertexShader: FAN_VERT, fragmentShader: FAN_FRAG, uniforms: { uT: { value: 0 }, uK: { value: 0 }, uSeed: { value: k * 17.3 }, uHot: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const o = new THREE.Mesh(g, m); o.rotation.z = roll; o.frustumCulled = false; o.renderOrder = 7; this.group.add(o); this.mats.push(m);
    });
  }
  hot = 0;
  /** `len` world length (0 = out); `k` strength; `w` width relative to L3 */
  set(t: number, len: number, k: number, w = 1) {
    this.group.visible = len > 0.01 && k > 0.01; const L = Math.max(0.001, len); this.group.scale.set(L * w, L * w, L);
    this.mats.forEach((m, i) => { m.uniforms.uT.value = t; m.uniforms.uK.value = k * (i ? 0.35 : 0.8); m.uniforms.uHot.value = this.hot; });
  }
}
export class Flamethrower implements Tower {
  readonly root = new THREE.Group(); readonly light = new THREE.PointLight(0xff6a20, 0.4, 1.4, 1.8);
  private head = new THREE.Group(); private slots: THREE.MeshBasicMaterial; private mouth: THREE.MeshBasicMaterial; private lipGlow!: THREE.MeshBasicMaterial;
  private pilot: THREE.Group; private pilotCore: THREE.Mesh; private pilotTip: THREE.Mesh; private pilotLight = new THREE.PointLight(0x4a8aff, 0.15, 0.2, 2);
  private needles: THREE.Object3D[] = []; private heat = 0; private muzzleLocal = V(0, 0, 0);
  private fan = new FlameFan(Math.tan(0.55)) /* the sim's cone half-angle (TOWERS.flamer.cone) */; private fanLen = 0; private fanW = 1; private groundGlow = new THREE.PointLight(0xff6a1a, 0, 2.2, 1.6);
  private lv = new Levels(); private bill = new THREE.Group(); private slots5!: THREE.MeshBasicMaterial; private jawU = new THREE.Group(); private jawL = new THREE.Group(); private palate!: THREE.MeshBasicMaterial; private eyes!: THREE.MeshBasicMaterial; private open = 0; private static JAW = 0.27; private static HEAD_UP = 0.07; private static HEAD_S = 1.35; private inlay!: THREE.MeshBasicMaterial; private static BY = 0.07; private static Z0 = 0.12;
  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r);
    plinth(r, hdr(2.4, 0.5, 0.08));
    // turntable: dark octagon, a steel race with brass bolts
    mesh(chamferPoly(8, 0.3, 0.06, 0.012), M.dark, r, 0, 0.13, 0);
    mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.04, 40), M.steel, r, 0, 0.2, 0);
    ring(r, new THREE.CylinderGeometry(0.01, 0.01, 0.012, 6), M.brass, 0.23, 0.205, 16);
    const h = this.head; h.position.y = 0.22; r.add(h);
    // riveted deck
    mesh(chamferPoly(8, 0.21, 0.04, 0.01), M.steel, h, 0, 0, -0.02);
    ring(h, new THREE.SphereGeometry(0.007, 8, 6), M.brass, 0.185, 0.042, 16, Math.PI / 16);
    this.slots = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.7, 0.1) }); this.slots5 = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.2, 3) });
    // the fuel rig, in three builds as in the 2D art: L1-2 two plain domed tanks and a single firebox port; L3-4 taller
    // tanks with raking spikes and a three-slit firebox; L5 big tanks with gauges and long spikes, steel bottles, a gold-framed firebox
    const rig = (parent: THREE.Object3D, v: 1 | 3 | 5) => {
      const H = v === 1 ? 0.16 : v === 3 ? 0.2 : 0.23, R = v === 5 ? 0.07 : 0.064, X = v === 5 ? 0.15 : 0.135, trim = v === 5 ? GOLD : M.brass;
      for (const s of [-1, 1]) {
        const g = new THREE.Group(); g.position.set(s * X, 0.04, -0.07); parent.add(g);
        mesh(lathe([[0, 0], [R - 0.014, 0], [R - 0.002, 0.015], [R, 0.04], [R, H], [0, H]], 36), v === 5 ? M.blueSteel : RED_COPPER, g);
        if (v === 5) for (const [y0, y1] of [[0.05, H * 0.6 - 0.012], [H * 0.6 + 0.012, H - 0.022]]) for (let k = 0; k < 8; k++) { // crucible windows, blue-hot inside
          const a = (k / 8) * Math.PI * 2 + 0.2, w = mesh(new THREE.BoxGeometry(0.014, y1 - y0, 0.004), this.slots5, g, Math.cos(a) * (R + 0.0005), (y0 + y1) / 2, Math.sin(a) * (R + 0.0005)); w.rotation.y = Math.PI / 2 - a; w.castShadow = false;
        }
        mesh(lathe([[R + 0.002, 0], [R + 0.002, 0.01], [R - 0.006, 0.035], [R - 0.024, 0.055], [0.016, 0.066], [0, 0.068]], 36), M.brass, g, 0, H - 0.002, 0);
        for (const y of [0.035, H * 0.6, H - 0.01]) { mesh(new THREE.CylinderGeometry(R + 0.004, R + 0.004, 0.016, 36, 1, true), trim, g, 0, y, 0); ring(g, new THREE.SphereGeometry(0.004, 6, 4), M.steel, R + 0.005, y, 14); }
        if (v === 1) mesh(lathe([[0, 0], [0.012, 0], [0.008, 0.03], [0, 0.045]], 12), M.brass, g, 0, H + 0.062, 0);
        else {
          mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.025, 14), M.steel, g, 0, H + 0.07, 0);
          const L = 0.22, spike = mesh(lathe([[0, 0], [0.006, 0], [0.004, L * 0.27], [0.0015, L * 0.9], [0, L]], 10), M.steel, g, 0, H + 0.08, 0); spike.rotation.set(-0.35, 0, -s * 0.28);
          mesh(new THREE.SphereGeometry(0.009, 10, 8), trim, g, 0, H + 0.085, 0);
        }
        if (v === 5) { const gg = gauge(g, 0.03); gg.position.set(-s * 0.04, H * 0.78, R - 0.004); gg.rotation.y = -s * 0.5; this.needles.push(gg.userData.needle); }
        // big copper pipes: from the tank foot, out and round the front, into the side of the firebox
        tube([V(s * (X + 0.035), 0.07, -0.025), V(s * (X + 0.065), 0.055, 0.04), V(s * 0.14, 0.05, 0.09), V(s * 0.075, 0.08, 0.06), V(s * 0.06, 0.1, 0.02)], 0.016, PIPE_COPPER, parent, 32);
        for (const p of [V(s * (X + 0.033), 0.07, -0.022), V(s * 0.065, 0.098, 0.028)]) mesh(new THREE.SphereGeometry(0.021, 14, 10), trim, parent, p.x, p.y, p.z);
        tube([V(s * (X - 0.035), H, -0.07), V(s * (X - 0.055), H + 0.04, -0.04), V(s * 0.04, Math.min(0.23, H + 0.03), -0.02)], 0.008, PIPE_COPPER, parent, 16);
        if (v === 5) { // a steel bottle beside the throat, strapped in brass, with a valve
          const b = new THREE.Group(); b.position.set(s * 0.09, 0.04, 0.035); parent.add(b);
          mesh(lathe([[0, 0], [0.026, 0], [0.027, 0.01], [0.027, 0.12], [0.02, 0.14], [0.008, 0.148], [0, 0.149]], 20), metal(0xa4a6a8, 72, 0.25, 0.95, 0.15), b);
          for (const y of [0.03, 0.1]) mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.01, 20, 1, true), GOLD, b, 0, y, 0);
          mesh(new THREE.TorusGeometry(0.013, 0.003, 6, 16), new THREE.MeshStandardMaterial({ color: 0xa01c14, roughness: 0.5 }), b, 0, 0.16, 0).rotation.x = Math.PI / 2;
        }
      }
      // the firebox between the tanks
      const fh = v === 1 ? 0.15 : 0.18;
      mesh(new RoundedBoxGeometry(0.11, fh, 0.11, 3, 0.01), M.blueSteel, parent, 0, 0.04 + fh / 2, -0.03);
      mesh(new RoundedBoxGeometry(0.085, v === 1 ? 0.08 : 0.11, 0.012, 2, 0.004), trim, parent, 0, v === 1 ? 0.135 : 0.15, 0.026);
      const sm = v === 5 ? this.slots5 : this.slots;
      if (v === 1) mesh(new THREE.BoxGeometry(0.04, 0.04, 0.004), sm, parent, 0, 0.135, 0.032).castShadow = false;
      else for (const x of [-0.022, 0, 0.022]) mesh(new THREE.BoxGeometry(0.01, 0.07, 0.004), sm, parent, x, 0.155, 0.032).castShadow = false;
      mesh(new THREE.BoxGeometry(0.05, 0.016, 0.004), sm, parent, 0, 0.085, 0.026).castShadow = false;
      for (const x of [-0.045, 0.045]) for (const y of [0.05, 0.04 + fh - 0.01]) mesh(new THREE.SphereGeometry(0.006, 8, 6), trim, parent, x, y, 0.026);
      mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 20), trim, parent, 0, 0.05 + fh, -0.03);
      mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 8), M.steel, parent, 0, 0.08 + fh, -0.03);
      mesh(new THREE.TorusGeometry(0.018, 0.004, 6, 16), new THREE.MeshStandardMaterial({ color: 0xa82418, roughness: 0.5 }), parent, 0, 0.105 + fh, -0.03).rotation.x = Math.PI / 2;
    };
    rig(this.lv.at(h, 1, 2), 1); rig(this.lv.at(h, 3, 4), 3); rig(this.lv.at(h, 5), 5);
    // neck: steel throat with brass collars into the duckbill
    const by = Flamethrower.BY, bz = 0.03;
    mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.09, 24).rotateX(Math.PI / 2), M.steel, h, 0, by, bz + 0.045);
    for (const z of [bz + 0.01, bz + 0.085]) mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.016, 24, 1, true).rotateX(Math.PI / 2), M.brass, h, 0, by, z);
    // the duckbill: riveted steel, flaring into a wide flat mouth that glows from the burner inside (scaled per level)
    const z0 = Flamethrower.Z0, bill = this.bill; bill.position.set(0, by, z0); this.lv.at(h, 1, 4).add(bill);
    mesh(duckbillGeo(), BILL_STEEL, bill);
    const riv = new THREE.SphereGeometry(0.0042, 8, 6);
    for (let i = 1; i <= 5; i++) {
      const v = i / 5.6, [w, hh] = billWH(v);
      for (const sy of [-1, 1]) for (const k of [-0.75, 0, 0.75]) mesh(riv, M.brass, bill, k * w, sy * hh * 0.98, v * BILL.len).castShadow = false;
    }
    const lip = new THREE.CatmullRomCurve3(Array.from({ length: 33 }, (_, i) => { const [w, hh] = billWH(1), [x, y] = superRect((i / 32) * Math.PI * 2, w, hh); return V(x, y, BILL.len); }), true);
    mesh(new THREE.TubeGeometry(lip, 64, 0.004, 6, true), M.brass, bill);
    // the hot inner edge of the mouth, glowing like the reference art
    this.lipGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.7, 0.1) });
    const lipIn = new THREE.CatmullRomCurve3(Array.from({ length: 33 }, (_, i) => { const [w, hh] = billWH(0.985), [x, y] = superRect((i / 32) * Math.PI * 2, w * 0.93, hh * 0.8); return V(x, y, BILL.len * 0.985); }), true);
    mesh(new THREE.TubeGeometry(lipIn, 64, 0.0035, 6, true), this.lipGlow, bill).castShadow = false;
    this.mouth = new THREE.MeshBasicMaterial({ map: SLOT, color: new THREE.Color(1.6, 1.6, 1.6) });
    const [mw, mh] = billWH(0.92), mo = mesh(new THREE.PlaneGeometry(mw * 1.9, mh * 1.6), this.mouth, bill, 0, 0, BILL.len * 0.92); mo.castShadow = false;
    // pilot light: a small feed pipe under the bill and a little blue flame licking at the lower lip
    tube([V(0.03, by - 0.035, bz + 0.02), V(0.03, by - 0.045, z0 + 0.06), V(0.025, by - 0.035, z0 + BILL.len * 0.85)], 0.0045, M.brass, h, 16);
    this.pilot = new THREE.Group(); h.add(this.pilot);
    this.pilotCore = mesh(new THREE.ConeGeometry(1, 1, 12).translate(0, 0.5, 0).rotateX(Math.PI / 2), add(0.06, 0.2, 1.1, 0.95), this.pilot); this.pilotCore.castShadow = false;
    this.pilotTip = mesh(new THREE.ConeGeometry(1, 1, 12).translate(0, 0.5, 0).rotateX(Math.PI / 2), add(0.7, 0.22, 0.06, 0.45), this.pilot); this.pilotTip.castShadow = false;
    this.pilot.add(this.pilotLight);
    // L2: pressure bottles; L4: hazard-striped armour skirts
    // L2-4: two steel fuel bottles strapped to the back of the turret, hosed into the tanks (they turn with the nozzle)
    const B2 = this.lv.at(h, 2, 4), rubber = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.8 }), BOT = metal(0x8d8f90, 71, 0.3, 0.9, 0.2);
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.245, -0.02, -0.04); B2.add(g);
      mesh(new RoundedBoxGeometry(0.05, 0.02, 0.05, 2, 0.006), M.steel, B2, s * 0.215, 0.02, -0.04); // bracket off the deck
      mesh(lathe([[0, 0], [0.036, 0], [0.038, 0.01], [0.038, 0.15], [0.03, 0.175], [0.012, 0.185], [0, 0.186]], 24), BOT, g);
      for (const y of [0.04, 0.12]) mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 24, 1, true), M.brass, g, 0, y, 0);
      mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.025, 10), M.brass, g, 0, 0.2, 0);
      mesh(new THREE.TorusGeometry(0.018, 0.004, 6, 16), new THREE.MeshStandardMaterial({ color: 0xa01c14, roughness: 0.5 }), g, 0, 0.215, 0).rotation.x = Math.PI / 2;
      tube([V(s * 0.245, 0.18, -0.04), V(s * 0.25, 0.22, -0.07), V(s * 0.2, 0.2, -0.08)], 0.007, rubber, B2, 14);
    }
    // L4: pressure gauges on the tanks and a riveted heat-shield cowl over the throat, striped in hazard yellow
    const C4 = this.lv.at(h, 4, 4);
    for (const s of [-1, 1]) { const gg = gauge(C4, 0.028); gg.position.set(s * 0.135 - s * 0.035, 0.04 + 0.15, -0.07 + 0.058); gg.rotation.y = -s * 0.5; this.needles.push(gg.userData.needle); }
    mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.1, 24, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2), BILL_STEEL, C4, 0, by, bz + 0.05);
    mesh(new THREE.CylinderGeometry(0.0625, 0.0625, 0.02, 24, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: HAZARD, roughness: 0.6, side: THREE.DoubleSide }), C4, 0, by, bz + 0.085);
    for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k / 4) * Math.PI; mesh(riv, M.brass, C4, Math.sin(a) * 0.064, by + Math.cos(a) * 0.064, bz + 0.02); }
    armour(this.lv.at(r, 4), { hazard: true, trim: M.brass });
    // L5 (unlock-only) "Dragon's Maw": gilded trim; the duckbill becomes a riveted steel dragon's jaw with gold teeth,
    // swept horns and blue-hot eyes, that gapes when it fires; the tanks become crucibles glowing blue-hot through their
    // windows; and the jet burns as a wide blue-white plasma fan with orange edges
    const L5 = this.lv.at(r, 5), L5h = this.lv.at(h, 5);
    this.inlay = masterwork(L5, new THREE.Color(2.6, 0.5, 0.06));
    const J = Flamethrower.JAW, jw = (v: number) => 0.075 * (1 - 0.45 * v) * (1 + 0.12 * Math.exp(-((v - 0.85) ** 2) * 80)), jh = (v: number, k: number) => k * (1 - 0.55 * v) + 0.016 * Math.exp(-((v - 0.22) ** 2) * 60);
    const half = (lower: boolean, len: number, k: number) => new ParametricGeometry((u: number, v: number, out: THREE.Vector3) => {
      const a = (lower ? Math.PI : 0) + u * Math.PI, c = Math.cos(a), sn = Math.sin(a), w = jw(v) * (lower ? 0.92 : 1), hh = lower ? k * (1 - 0.5 * v) : jh(v, k);
      out.set(w * Math.sign(c) * Math.abs(c) ** 0.6, hh * Math.sign(sn) * Math.abs(sn) ** 0.8, v * len - (lower ? 0 : 0.004 * Math.sin(v * Math.PI)));
    }, 32, 16);
    this.palate = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.6, 3), side: THREE.DoubleSide });
    this.eyes = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 2.2, 4) });
    const tooth = lathe([[0, 0], [0.006, 0], [0.004, 0.01], [0, 0.022]], 8), spike = (len: number, r: number) => lathe([[0, 0], [r, 0], [r * 0.7, len * 0.35], [r * 0.3, len * 0.8], [0, len]], 8);
    const DARK_SCALE = metal(0x3a3632, 73, 0.32, 0.9, 0.3);
    // the head rides up on a raised, armoured neck so it reads over the tanks
    const dragon = new THREE.Group(); dragon.position.set(0, by + Flamethrower.HEAD_UP, z0 + 0.01); dragon.scale.setScalar(Flamethrower.HEAD_S); L5h.add(dragon);
    for (const [jaw, lower] of [[this.jawU, false], [this.jawL, true]] as const) {
      dragon.add(jaw);
      const len = lower ? J * 0.86 : J;
      mesh(half(lower, len, lower ? 0.034 : 0.05), DARK_SCALE, jaw);
      const pal = mesh(new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2), this.palate, jaw, 0, lower ? 0.002 : -0.002, len * 0.5); pal.scale.set(jw(0.5) * 1.6, 1, len * 0.9); pal.castShadow = false;
      for (const sx of [-1, 1]) for (let k = 0; k < 7; k++) { // interlocking teeth along each edge, long fangs at the front
        const v = 0.22 + k * 0.105 + (lower ? 0.05 : 0), fang = k === 6 || (!lower && k === 2), tt = mesh(tooth, GOLD, jaw, sx * jw(v) * 0.88, 0, v * len); tt.castShadow = false;
        tt.scale.set(1.3, fang ? 2.6 : 1.4, 1.3); tt.rotation.x = lower ? 0 : Math.PI;
      }
    }
    // the hooked snout tip and glowing nostrils, a chin spike
    const hook = mesh(spike(0.045, 0.014), GOLD, this.jawU, 0, 0.012, J * 0.98); hook.rotation.x = 2.1;
    for (const sx of [-1, 1]) { const n = mesh(new THREE.SphereGeometry(0.006, 8, 6), this.eyes, this.jawU, sx * 0.016, jh(0.88, 0.05) + 0.002, J * 0.86); n.scale.set(1, 0.5, 1.8); n.castShadow = false; }
    const chin = mesh(spike(0.05, 0.01), M.steel, this.jawL, 0, -0.03, J * 0.55); chin.rotation.x = Math.PI * 0.62;
    // the skull: a domed cranium behind the snout, heavy brow ridges over sunken blue-hot eyes, a fan of frill spines
    // and two great horns sweeping back, and gold hinge plates at the jaw corners
    const skull = mesh(new THREE.SphereGeometry(1, 28, 16), DARK_SCALE, this.jawU, 0, 0.022, 0.035); skull.scale.set(0.078, 0.055, 0.075);
    for (const sx of [-1, 1]) {
      const brow = mesh(new THREE.CapsuleGeometry(0.012, 0.06, 4, 10), GOLD, this.jawU, sx * 0.042, 0.058, 0.07); brow.rotation.set(Math.PI / 2 - 0.35, 0, sx * 0.5);
      const e = mesh(new THREE.SphereGeometry(0.011, 12, 8), this.eyes, this.jawU, sx * 0.058, 0.04, 0.085); e.scale.set(0.7, 0.5, 1.7); e.rotation.y = sx * 0.5; e.castShadow = false;
      const horn = new THREE.Group(); horn.position.set(sx * 0.045, 0.06, 0.02); horn.rotation.set(-1.15, 0, -sx * 0.45); this.jawU.add(horn);
      mesh(spike(0.1, 0.017), GOLD, horn); const tip = mesh(spike(0.09, 0.011), GOLD, horn, 0, 0.095, 0); tip.rotation.x = -0.55;
      for (let k = 0; k < 4; k++) { // the frill: spines fanning back and out from the cheek
        const a = -0.5 + k * 0.35, fr = mesh(spike(0.07 + k * 0.012, 0.008), k % 2 ? M.steel : GOLD, this.jawU, sx * 0.07, 0.015 + k * 0.008, -0.005); fr.rotation.set(-1.35 + k * 0.1, 0, -sx * (0.9 + a));
      }
      mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.012, 16).rotateZ(Math.PI / 2), GOLD, dragon, sx * 0.07, -0.006, 0.005);
    }
    for (let k = 0; k < 5; k++) { const sp = mesh(spike(0.035 - k * 0.004, 0.007), GOLD, this.jawU, 0, 0.075 - k * 0.002, 0.06 - k * 0.03); sp.rotation.x = -0.9; }
    // the neck: overlapping armour rings from the firebox to the skull
    const neck = new THREE.CatmullRomCurve3([V(0, by - 0.01, bz - 0.02), V(0, by + 0.01, bz + 0.04), V(0, by + Flamethrower.HEAD_UP * 0.8, z0 - 0.04), V(0, by + Flamethrower.HEAD_UP, z0 + 0.01)]);
    mesh(new THREE.TubeGeometry(neck, 20, 0.05, 16), DARK_SCALE, L5h);
    for (let k = 0; k < 4; k++) { const u = 0.15 + k * 0.22, p = neck.getPointAt(u), tg = neck.getTangentAt(u), rg = mesh(new THREE.CylinderGeometry(0.058, 0.062, 0.022, 20, 1, true), k % 2 ? GOLD : BILL_STEEL, L5h, p.x, p.y, p.z); rg.quaternion.setFromUnitVectors(V(0, 1, 0), tg);
      const sp = mesh(spike(0.04, 0.008), GOLD, L5h, p.x, p.y + 0.055, p.z); sp.rotation.x = -0.6; }
    this.light.position.set(0, 0.35, 0.12); h.add(this.light);
    h.add(this.fan.group); h.add(this.groundGlow);
    this.setLevel(3);
  }
  get level() { return this.lv.level; }
  setLevel(l: number) {
    this.lv.set(l);
    // the nozzle grows with the head: narrow at L1-2, the standard bill at L3-4, the big jaw at L5; the jet widens to match
    const sx = [0.72, 0.84, 1, 1.14, 1][l - 1], sz = [0.82, 0.9, 1, 1.08, 1][l - 1];
    this.bill.scale.set(sx, l === 4 ? 1.08 : 1, sz);
    const D = l >= 5, z1 = D ? Flamethrower.Z0 + 0.01 + Flamethrower.JAW * 0.8 * Flamethrower.HEAD_S : Flamethrower.Z0 + BILL.len * sz, my = Flamethrower.BY + (D ? Flamethrower.HEAD_UP : 0);
    this.muzzleLocal.set(0, my, z1 + 0.01);
    this.pilot.position.set(D ? 0 : 0.022 * sx, my - (D ? 0.008 : 0.024), z1 - 0.006);
    this.fan.group.position.copy(this.muzzleLocal).add(V(0, 0, -0.012));
    this.fanW = [0.94, 0.97, 1, 1.03, 1.06][l - 1]; // the cone is the same at every level; only its reach grows this.fan.hot = l >= 5 ? 1 : 0;
  }
  /** how wide the jet fans, relative to L3 */
  get spread() { return this.fanW; }
  /** the nozzle mouth and the way it points, in world space */
  muzzle() { this.root.updateMatrixWorld(true); const p = this.head.localToWorld(this.muzzleLocal.clone()), d = V(0, 0, 1).transformDirection(this.head.matrixWorld); return { p, d }; }
  update(t: number, dt: number, target: THREE.Vector3 | null, firing: boolean, reach = 1.2) {
    if (target) aimYaw(this.head, target, Math.min(1, dt * 6)); this.root.updateMatrixWorld();
    // the jet runs out to its reach in a fraction of a second, and draws back into the mouth when it stops
    const want = firing ? reach : 0; this.fanLen += Math.sign(want - this.fanLen) * Math.min(Math.abs(want - this.fanLen), dt * (firing ? 9 : 5));
    this.fan.set(t, this.fanLen, firing ? 1 : Math.min(1, this.fanLen * 3), this.fanW);
    this.groundGlow.position.set(0, 0.05, this.muzzleLocal.z + this.fanLen * 0.5); this.groundGlow.intensity = this.fanLen * 0.7 * (0.85 + 0.15 * Math.sin(t * 37));
    this.heat += ((firing ? 1 : 0) - this.heat) * Math.min(1, dt * (firing ? 8 : 2));
    const f = 0.82 + 0.18 * Math.sin(t * 31) * Math.sin(t * 13), g = 0.85 + 0.15 * Math.sin(t * 47 + 1) * Math.sin(t * 23);
    this.slots.color.setRGB((2.4 + this.heat * 2) * f, (0.6 + this.heat * 0.9) * f, 0.1 * f);
    this.slots5.color.setRGB((0.5 + this.heat * 0.9) * f, (1.0 + this.heat * 1.2) * f, (2.6 + this.heat * 1.6) * f);
    this.open += ((firing ? 1 : 0) - this.open) * Math.min(1, dt * (firing ? 10 : 4));
    const gape = 0.14 + this.open * 0.86; this.jawU.rotation.x = -gape * 0.32 - 0.04 * Math.sin(t * 1.3) ** 8; this.jawL.rotation.x = gape * 0.26;
    this.palate.color.setRGB((0.5 + this.heat * 1.2) * f, (0.7 + this.heat * 1.4) * f, (1.4 + this.heat * 2) * f); this.eyes.color.setRGB(1.4 * g, 2.2 * g, (4 + this.heat * 2) * g);
    this.mouth.color.setScalar((0.9 + this.heat * 1.6) * f); this.lipGlow.color.setRGB((1.8 + this.heat * 2) * f, (0.45 + this.heat * 0.8) * f, 0.06);
    this.inlay.color.setRGB((1.2 + this.heat * 1.4) * f, (0.22 + this.heat * 0.3) * f, 0.04);
    // the pilot: a steady blue core and a flickering orange tip; it ducks back while the jet is on
    const pk = 1 - this.heat * 0.6;
    this.pilotCore.scale.set(0.006 * pk, 0.006 * pk, 0.022 * g * pk); this.pilotTip.scale.set(0.008 * pk, 0.008 * pk, (0.04 + 0.012 * Math.sin(t * 29)) * pk);
    this.pilotLight.intensity = 0.15 * g * pk;
    this.needles.forEach((n, i) => { n.rotation.z = -0.6 + 0.12 * Math.sin(t * 0.7 + i) - this.heat * 0.9; });
    this.light.intensity = (0.3 + this.heat * 1.2) * f;
  }
  setVisible(v: boolean) { this.root.visible = v; }
}

// ---------- Prism Lens ----------
/** a soft round glow and a four-point star, for flares and glints */
const GLOW = paint(64, 64, (x, y) => { const d = Math.hypot(x - 31.5, y - 31.5) / 32, a = Math.max(0, 1 - d) ** 2.2 * 255; return [a, a, a]; }, false);
const STAR = paint(64, 64, (x, y) => {
  const dx = Math.abs(x - 31.5) / 32, dy = Math.abs(y - 31.5) / 32, d = Math.hypot(dx, dy);
  const a = Math.min(1, Math.max(0, 1 - d * 3) ** 2 + Math.max(0, 1 - dx * 14) * Math.max(0, 1 - dy) ** 3 + Math.max(0, 1 - dy * 14) * Math.max(0, 1 - dx) ** 3) * 255; return [a, a, a];
}, false);
/** a ring of arcane glyphs: two thin circles with marks between them, drawn on a canvas */
const RUNES = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!, R = (i: number) => ((Math.sin(i * 91.7) * 43758.5) % 1 + 1) % 1;
  g.translate(256, 256); g.strokeStyle = '#fff'; g.lineCap = 'round';
  g.lineWidth = 3; for (const r of [236, 196]) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); }
  g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, 228, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 28; i++) {
    g.save(); g.rotate((i / 28) * Math.PI * 2); g.translate(0, -214); g.lineWidth = 3;
    for (let k = 0; k < 3; k++) {
      const a = R(i * 7 + k), b = R(i * 13 + k + 3); g.beginPath();
      if (a < 0.35) { g.moveTo(-7 + b * 6, -9); g.lineTo(-7 + b * 6, 9); } else if (a < 0.6) { g.arc(0, 0, 4 + b * 4, b * 3, b * 3 + 3.5); } else if (a < 0.8) { g.moveTo(-8, -6 + b * 10); g.lineTo(8, 6 - b * 10); } else { g.moveTo(-6, 8); g.lineTo(0, -8); g.lineTo(6, 8); }
      g.stroke();
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
})();
/** an elongated hexagonal crystal, flat-faceted, centred on its waist */
const crystalGeo = (r: number, below: number, mid: number, top: number) => facets(lathe([[0, -below], [r * 0.62, -below * 0.7], [r, -below * 0.15], [r * 0.94, mid], [r * 0.5, mid + (top - mid) * 0.55], [0, top]], 6));
/** flat-faceted copy of a geometry with its zero-area triangles (a lathe's poles) dropped: their normals would be NaN,
 *  and one NaN pixel blacks out the whole frame through the bloom blur */
function facets(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = src.toNonIndexed().attributes.position, out: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    if (b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() < 1e-14) continue;
    out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); g.computeVertexNormals(); return g;
}
/** fresnel glow: bright where the surface turns away from the eye, so it outlines and swells around the crystal */
const auraMat = () => new THREE.ShaderMaterial({
  uniforms: { uK: { value: 0 }, uCol: { value: new THREE.Color(2.4, 0.44, 2.04) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
  vertexShader: `varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float uK; uniform vec3 uCol; varying vec3 vN; varying vec3 vV; void main() { float f = pow(max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vV)))), 2.0); float a = (0.25 + f) * uK; gl_FragColor = vec4(uCol * a, a); }`,
});
/** light held inside the crystal: additive, brightest where we look straight through the glass and fading at its
 *  edges, so the crystal glows a rich violet without hiding what is refracted through it */
const innerMat = () => new THREE.ShaderMaterial({
  uniforms: { uK: { value: 0.3 }, uCol: { value: new THREE.Color(1.5, 0.24, 1.24) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vY = position.y; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float uK; uniform vec3 uCol; varying vec3 vN; varying vec3 vV; varying float vY; void main() { float f = pow(clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 1.6); float a = f * uK * (0.75 + 0.5 * (1.0 - smoothstep(-0.15, 0.25, vY))); gl_FragColor = vec4(uCol * a, a); }`,
});
/** the beam: a camera-facing ribbon (white core, magenta body, violet haze, energy streaming along it), two arcane
 *  filaments winding round it, and flares where it leaves the crystal and where it strikes */
const BEAM_FRAG = /* glsl */`
  uniform float uT, uK, uLen; varying vec2 vUv;
  float h(float p) { return fract(sin(p * 127.1) * 43758.5453); }
  float n(float p) { float i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(h(i), h(i + 1.0), f); }
  void main() {
    float x = abs(vUv.x * 2.0 - 1.0), s = vUv.y * uLen;
    float flow = 0.75 + 0.25 * n(s * 9.0 - uT * 40.0) + 0.2 * n(s * 23.0 - uT * 70.0);
    float core = exp(-x * x * 90.0), body = exp(-x * x * 14.0), haze = exp(-x * x * 3.2);
    vec3 col = vec3(2.2, 1.58, 2.17) * core * 1.6 + vec3(2.2, 0.37, 1.58) * body * flow + vec3(0.94, 0.07, 0.71) * haze * 0.6;
    float ends = smoothstep(0.0, 0.02, vUv.y) * smoothstep(1.0, 0.97, vUv.y);
    float a = clamp((core + body * 0.7 + haze * 0.35) * uK * ends, 0.0, 1.0);
    gl_FragColor = vec4(col * uK * ends, a);
  }`;
class PrismBeam {
  readonly group = new THREE.Group(); private ribbon: THREE.Mesh; private mat: THREE.ShaderMaterial; private strands: THREE.Mesh[] = [];
  width = 1;
  private flareA: THREE.Sprite; private flareB: THREE.Sprite; private starB: THREE.Sprite; readonly light = new THREE.PointLight(0xff82d2, 0, 2.5, 1.5);
  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(4 * 3), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); g.setIndex([0, 2, 1, 1, 2, 3]);
    this.mat = new THREE.ShaderMaterial({ vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, fragmentShader: BEAM_FRAG, uniforms: { uT: { value: 0 }, uK: { value: 0 }, uLen: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.ribbon = new THREE.Mesh(g, this.mat); this.ribbon.frustumCulled = false; this.ribbon.renderOrder = 8;
    for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(new THREE.BufferGeometry(), add(2.6, 0.66, 2.16, 0.8)); m.frustumCulled = false; m.renderOrder = 8; this.strands.push(m); }
    const spr = (tex: THREE.Texture, c: THREE.Color) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.renderOrder = 9; return s; };
    this.flareA = spr(GLOW, new THREE.Color(2.8, 0.77, 2.28)); this.flareB = spr(GLOW, new THREE.Color(3, 0.89, 2.41)); this.starB = spr(STAR, new THREE.Color(3, 1.83, 2.9));
    this.group.add(this.ribbon, ...this.strands, this.flareA, this.flareB, this.starB, this.light); this.group.visible = false;
  }
  set(t: number, a: THREE.Vector3, b: THREE.Vector3, k: number, camera: THREE.Camera) {
    this.group.visible = k > 0.01; if (!this.group.visible) { this.light.intensity = 0; return; }
    const axis = b.clone().sub(a), len = axis.length(); axis.normalize();
    const view = camera.getWorldDirection(new THREE.Vector3()), side = new THREE.Vector3().crossVectors(axis, view).normalize();
    const w = 0.07 * this.width * k * (0.92 + 0.08 * Math.sin(t * 60)), p = this.ribbon.geometry.attributes.position as THREE.BufferAttribute;
    p.setXYZ(0, a.x - side.x * w, a.y - side.y * w, a.z - side.z * w); p.setXYZ(1, a.x + side.x * w, a.y + side.y * w, a.z + side.z * w);
    p.setXYZ(2, b.x - side.x * w, b.y - side.y * w, b.z - side.z * w); p.setXYZ(3, b.x + side.x * w, b.y + side.y * w, b.z + side.z * w); p.needsUpdate = true;
    this.mat.uniforms.uT.value = t; this.mat.uniforms.uK.value = k; this.mat.uniforms.uLen.value = len;
    // two arcane filaments spiralling round the beam
    const up = new THREE.Vector3().crossVectors(axis, side).normalize();
    this.strands.forEach((m, i) => {
      const pts: THREE.Vector3[] = [];
      for (let j = 0; j <= 80; j++) { const u = j / 80, an = u * len * 26 - t * 18 + i * Math.PI, r = 0.022 * k * Math.sin(Math.PI * Math.min(1, u * 6)); pts.push(a.clone().addScaledVector(axis, u * len).addScaledVector(side, Math.cos(an) * r).addScaledVector(up, Math.sin(an) * r)); }
      m.geometry.dispose(); m.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.0022 * k, 4);
    });
    this.flareA.position.copy(a); this.flareA.scale.setScalar(0.35 * k);
    this.flareB.position.copy(b); this.flareB.scale.setScalar(0.45 * k * (0.9 + 0.1 * Math.sin(t * 50)));
    this.starB.position.copy(b); this.starB.scale.setScalar(0.3 * k); this.starB.material.rotation = t * 2;
    this.light.position.copy(b); this.light.intensity = 3.5 * k;
  }
}
export const PRISM_CHARGE = 0.7, PRISM_FIRE = 0.45;
export class PrismLens implements Tower {
  readonly root = new THREE.Group(); readonly light = new THREE.PointLight(0xff72d4, 0.6, 3, 1.6);
  private heart: THREE.MeshBasicMaterial; private heartMesh: THREE.Mesh; private aura: THREE.ShaderMaterial; private auraMesh: THREE.Mesh; private halo: THREE.Sprite;
  private runes: THREE.Mesh; private runeMat: THREE.MeshBasicMaterial; private slots: THREE.MeshBasicMaterial; private cells: THREE.MeshBasicMaterial;
  private glints: Array<{ s: THREE.Sprite; p: number; f: number }> = []; private motes: Array<{ s: THREE.Sprite; a: number; r: number; y: number; v: number }> = [];
  private crystal = new THREE.Group(); private beam = new PrismBeam(); private glow = 0; private lv = new Levels(); private inlay!: THREE.MeshBasicMaterial;
  private glass: THREE.MeshPhysicalMaterial; private cube: THREE.CubeCamera; private lotus = new THREE.Group(); private rays: Array<{ core: THREE.Mesh; haze: THREE.Mesh }> = []; private rayCore: THREE.MeshBasicMaterial; private rayHaze: THREE.MeshBasicMaterial;
  private focus = new THREE.Group(); private focusCore: THREE.Mesh; private focusGlow: THREE.Sprite; private focusStar: THREE.Sprite; private petalGlass!: THREE.MeshPhysicalMaterial; private gimbal = new THREE.Group(); private inner!: THREE.ShaderMaterial; private crown: THREE.Mesh; private crownMat: THREE.MeshBasicMaterial;
  static FOCUS = 0.6; private shot: { t: number; target: () => THREE.Vector3; hit: () => void; fired: boolean } | null = null;
  static CENTRE = V(0, 0.66, 0);
  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r); scene.add(this.beam.group);
    plinth(r, hdr(1.4, 0.25, 2.4));
    const violetSteel = metal(0x3b2836, 48, 0.32, 0.85, 0.2);
    mesh(chamferPoly(8, 0.3, 0.07, 0.012), violetSteel, r, 0, 0.13, 0);
    ring(r, new THREE.CylinderGeometry(0.012, 0.012, 0.012, 6), M.brass, 0.265, 0.205, 16);
    // the socket: a tall octagonal housing with violet-lit slots in its faces and brass bolts at its corners, as in the art
    const sock = new THREE.Group(); sock.position.y = 0.2; r.add(sock);
    mesh(chamferPoly(8, 0.15, 0.2, 0.012), violetSteel, sock);
    mesh(chamferPoly(8, 0.17, 0.035, 0.01), M.brass, sock, 0, 0.19, 0);
    mesh(chamferPoly(8, 0.165, 0.03, 0.008), M.brass, sock, 0, 0.0, 0);
    this.slots = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.33, 1.87) });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8, ap = 0.15 * Math.cos(Math.PI / 8) + 0.001, sl = mesh(new THREE.BoxGeometry(0.022, 0.12, 0.004), this.slots, sock, Math.cos(a) * ap, 0.1, Math.sin(a) * ap);
      sl.rotation.y = -a + Math.PI / 2; sl.castShadow = false;
      const c = (i / 8) * Math.PI * 2, rr = 0.158; mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.2, 8), M.brass, sock, Math.cos(c) * rr, 0.1, Math.sin(c) * rr);
      mesh(new THREE.SphereGeometry(0.012, 10, 8), M.brass, sock, Math.cos(c) * rr, 0.222, Math.sin(c) * rr);
    }
    // a collar of brass teeth gripping the crystal's foot
    mesh(lathe([[0.13, 0], [0.13, 0.02], [0.1, 0.05], [0.075, 0.06], [0.07, 0.04], [0.07, 0]], 8), M.brass, sock, 0, 0.215, 0).rotation.y = Math.PI / 8;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, t = mesh(new THREE.ConeGeometry(0.014, 0.07, 4), M.brass, sock, Math.cos(a) * 0.082, 0.29, Math.sin(a) * 0.082); t.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3); }
    // the crystal: clear refracting violet glass (light bends and splits through it) round a glowing heart
    const C = PrismLens.CENTRE; this.crystal.position.copy(C); r.add(this.crystal);
    // polished crystal: fully transmissive so the ground and socket show through it, bent and split at the facets; the
    // colour comes from absorption inside the glass (deep where it is thick), and it mirrors the scene round it from a
    // live cube map, so the alien and the ground glint off its faces
    this.cube = new THREE.CubeCamera(0.02, 40, new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
    scene.add(this.cube);
    const glass = this.glass = new THREE.MeshPhysicalMaterial({
      color: 0xffa4e3, metalness: 0, roughness: 0.0, transmission: 1, thickness: 0.08, ior: 1.55, dispersion: 2.5, iridescence: 0.4, iridescenceIOR: 1.5,
      emissive: 0xdf26b9, emissiveIntensity: 0.03, attenuationColor: new THREE.Color(0xff58c9), attenuationDistance: 0.25, specularIntensity: 1, specularColor: new THREE.Color(1, 0.84, 0.87),
      clearcoat: 1, clearcoatRoughness: 0, envMap: this.cube.renderTarget.texture, envMapIntensity: 1.3, flatShading: true,
    });
    mesh(crystalGeo(0.085, 0.2, 0.18, 0.4), glass, this.crystal).castShadow = false;
    this.inner = innerMat(); const inn = mesh(crystalGeo(0.078, 0.18, 0.165, 0.37), this.inner, this.crystal); inn.castShadow = false; inn.renderOrder = 4;
    this.heart = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.51, 2.28) });
    this.heartMesh = mesh(crystalGeo(0.04, 0.1, 0.08, 0.2), this.heart, this.crystal); this.heartMesh.castShadow = false;
    // two smaller shards growing from the foot
    for (const [ax, az, s] of [[0.06, 0.02, 0.45], [-0.05, -0.04, 0.38]]) {
      const sh = mesh(crystalGeo(0.035 * s / 0.4, 0.05, 0.08, 0.17), glass, this.crystal, ax, -0.2, az); sh.rotation.set(az * 6, 0, -ax * 7); sh.castShadow = false;
    }
    // the aura: a fresnel shell that grows from the heart to engulf the crystal as it charges, and a halo beyond it
    this.aura = auraMat(); this.auraMesh = mesh(crystalGeo(0.1, 0.23, 0.2, 0.45), this.aura, this.crystal); this.auraMesh.castShadow = false; this.auraMesh.renderOrder = 5;
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: new THREE.Color(2.2, 0.42, 1.9), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); this.halo.renderOrder = 6; this.crystal.add(this.halo);
    // arcane glints that wink on the facets, and motes drifting up round the crystal
    for (let i = 0; i < 9; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: STAR, color: new THREE.Color(3, 1.83, 2.73), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      const a = (i / 9) * Math.PI * 2 * 2.3, y = -0.12 + (i / 9) * 0.38, rr = 0.088 * (y > 0.18 ? 1 - (y - 0.18) / 0.25 : 1);
      s.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr); s.renderOrder = 7; this.crystal.add(s); this.glints.push({ s, p: i * 1.37, f: 0.7 + (i % 3) * 0.35 });
    }
    for (let i = 0; i < 14; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: new THREE.Color(2.6, 0.55, 2.26), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.renderOrder = 7; r.add(s); this.motes.push({ s, a: i * 2.4, r: 0.14 + (i % 4) * 0.03, y: (i / 14), v: 0.6 + (i % 5) * 0.15 }); }
    // a ring of glyphs turning round the crystal's foot
    this.runeMat = new THREE.MeshBasicMaterial({ map: RUNES, color: new THREE.Color(2.2, 0.42, 1.9), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.runes = mesh(new THREE.PlaneGeometry(0.46, 0.46).rotateX(-Math.PI / 2), this.runeMat, this.lv.at(r, 2), 0, 0.44, 0); this.runes.castShadow = false; this.runes.renderOrder = 5;
    // L2: two small crystals on pedestals at the flanks, each with a lit heart
    const L2 = this.lv.at(r, 2);
    this.cells = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.39, 2.06) });
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.35, 0.13, -0.04); L2.add(g);
      mesh(chamferPoly(6, 0.055, 0.06, 0.008), violetSteel, g);
      mesh(chamferPoly(6, 0.06, 0.014, 0.004), M.brass, g, 0, 0.055, 0);
      for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2 + s, c = mesh(new THREE.ConeGeometry(0.008, 0.04, 4), M.brass, g, Math.cos(a) * 0.03, 0.085, Math.sin(a) * 0.03); c.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3); }
      const cr = new THREE.Group(); cr.position.y = 0.13; cr.rotation.z = s * 0.12; g.add(cr);
      mesh(crystalGeo(0.03, 0.05, 0.05, 0.12), glass, cr).castShadow = false;
      mesh(crystalGeo(0.013, 0.025, 0.025, 0.06), this.cells, cr).castShadow = false;
      tube([V(s * 0.35, 0.2, -0.04), V(s * 0.27, 0.26, -0.02), V(s * 0.16, 0.3, 0)], 0.007, M.copper, L2, 14);
    }
    // L3: two capacitor cells at the front corners, glass tubes with glowing violet filaments, copper bands and steel caps
    const L3 = this.lv.at(r, 3);
    const cellGlass = new THREE.MeshPhysicalMaterial({ color: 0xffd6f5, transmission: 0.9, thickness: 0.02, roughness: 0.05, ior: 1.4, transparent: true, opacity: 0.85 });
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.25, 0.13, 0.26); L3.add(g);
      mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.03, 20), violetSteel, g, 0, 0.015, 0);
      mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 20), M.dark, g, 0, 0.045, 0);
      mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 8), this.cells, g, 0, 0.13, 0).castShadow = false;
      mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 20, 1, true), cellGlass, g, 0, 0.13, 0).castShadow = false;
      for (const y of [0.09, 0.17]) mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.014, 20), M.copper, g, 0, y, 0);
      mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.025, 20), M.dark, g, 0, 0.21, 0);
      mesh(new THREE.SphereGeometry(0.01, 10, 8), M.brass, g, 0, 0.23, 0);
      tube([V(s * 0.25, 0.37, 0.26), V(s * 0.2, 0.41, 0.19), V(s * 0.13, 0.37, 0.11)], 0.008, M.copper, L3, 14);
    }
    // L4 only: two gold gimbal rings turning round the crystal, studded with violet sparks
    const G4 = this.lv.at(r, 4, 4); this.gimbal.position.copy(C).add(V(0, 0.06, 0)); G4.add(this.gimbal);
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group(); g.rotation.set(Math.PI / 2 + (i ? 0.6 : -0.6), 0, i ? 0.3 : -0.3); this.gimbal.add(g);
      mesh(new THREE.TorusGeometry(0.17 + i * 0.02, 0.0055, 8, 64), GOLD, g);
      for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + i; mesh(new THREE.OctahedronGeometry(0.011), this.cells, g, Math.cos(a) * (0.17 + i * 0.02), Math.sin(a) * (0.17 + i * 0.02), 0).castShadow = false; }
    }
    // L4: armour skirts with violet-lit slits
    armour(this.lv.at(r, 4), { plate: violetSteel, trim: M.brass, lit: this.slots });
    // L5 (unlock-only): gilded trim; a tall and a short copper coil capacitor at the back; five crystal shards orbiting the
    // crystal that draw in as it charges; and a crown of glyphs floating above its tip, turning against the lower ring
    const L5 = this.lv.at(r, 5);
    this.inlay = masterwork(L5, new THREE.Color(2.6, 0.39, 2.15));
    for (const [s, hgt] of [[-1, 0.3], [1, 0.18]]) {
      const g = new THREE.Group(); g.position.set(s * 0.27, 0.13, -0.27); L5.add(g);
      mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.03, 20), violetSteel, g, 0, 0.015, 0);
      mesh(new THREE.CylinderGeometry(0.036, 0.036, hgt, 20), M.lacquer, g, 0, 0.03 + hgt / 2, 0);
      mesh(new THREE.TubeGeometry(new Helix(Math.round(hgt * 90), 0.039, 0.04, hgt - 0.02), Math.round(hgt * 90) * 14, 0.003, 4), M.copper, g);
      mesh(new THREE.TorusGeometry(0.041, 0.003, 6, 28), this.cells, g, 0, 0.03 + hgt * 0.5, 0).rotation.x = Math.PI / 2;
      mesh(new THREE.CylinderGeometry(0.046, 0.042, 0.022, 20), GOLD, g, 0, 0.04 + hgt, 0);
      mesh(new THREE.SphereGeometry(0.016, 12, 10), this.cells, g, 0, 0.065 + hgt, 0).castShadow = false;
    }
    // the lotus: the crystal shrinks to a bud in the middle of two whorls of crystal petals opening from the socket; as
    // it charges, each petal throws a ray up into a focus that hangs over the bud, and the attack beam leaves from there
    this.lotus.position.y = 0.45; L5.add(this.lotus);
    // petals: the same clear crystal, tinted deeper and lit a little from within so the thin blades still read violet
    const petalGlass = glass.clone(); petalGlass.color.set(0xffb9e7); petalGlass.emissiveIntensity = 0.1; petalGlass.attenuationDistance = 0.12; this.petalGlass = petalGlass;
    this.rayCore = add(2.8, 0.88, 2.36, 0); this.rayHaze = add(1.6, 0.21, 1.33, 0);
    const ray = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), F = V(0, PrismLens.FOCUS, 0);
    const whorl = (n: number, tilt: number, len: number, w: number, phase: number) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + phase, d = V(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)), base = V(Math.cos(a) * 0.05, 0.02, Math.sin(a) * 0.05);
        const pg = new THREE.Group(); pg.position.copy(base); pg.quaternion.setFromUnitVectors(V(0, 1, 0), d); this.lotus.add(pg);
        const petal = new THREE.Group(); petal.rotation.y = -a + Math.PI / 2; petal.scale.set(1, 1, 0.5); pg.add(petal); // flattened across the petal
        mesh(facets(lathe([[0, 0], [w * 0.7, len * 0.1], [w, len * 0.4], [w * 0.85, len * 0.7], [w * 0.4, len * 0.9], [0, len]], 6)).rotateY(Math.PI / 6), petalGlass, petal, 0, 0, 0).castShadow = false;
        mesh(crystalGeo(w * 0.35, len * 0.06, len * 0.3, len * 0.55), this.cells, petal, 0, len * 0.12, 0).castShadow = false;
        const tip = base.clone().addScaledVector(d, len * 0.95), dir = F.clone().sub(tip), L = dir.length();
        const mk = (m: THREE.Material) => { const o = new THREE.Mesh(ray, m); o.position.copy(tip).addScaledVector(dir, 0.5); o.quaternion.setFromUnitVectors(V(0, 1, 0), dir.normalize()); o.scale.set(0.001, L, 0.001); o.renderOrder = 8; this.lotus.add(o); return o; };
        this.rays.push({ core: mk(this.rayCore), haze: mk(this.rayHaze) });
      }
    };
    whorl(8, 1.15, 0.24, 0.07, 0); whorl(8, 0.72, 0.22, 0.06, Math.PI / 8); whorl(5, 0.35, 0.17, 0.045, 0.3);
    this.focus.position.y = PrismLens.FOCUS; this.lotus.add(this.focus);
    this.focusCore = mesh(new THREE.IcosahedronGeometry(0.02, 1), this.heart, this.focus); this.focusCore.castShadow = false;
    const spr = (tex: THREE.Texture, c: THREE.Color) => { const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); o.renderOrder = 9; this.focus.add(o); return o; };
    this.focusGlow = spr(GLOW, new THREE.Color(2.6, 0.5, 2.23)); this.focusStar = spr(STAR, new THREE.Color(3, 1.62, 2.76));
    this.crownMat = new THREE.MeshBasicMaterial({ map: RUNES, color: new THREE.Color(2.2, 0.42, 1.9), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.crown = mesh(new THREE.PlaneGeometry(0.3, 0.3).rotateX(-Math.PI / 2), this.crownMat, this.focus, 0, 0, 0); this.crown.castShadow = false; this.crown.renderOrder = 5;
    this.setLevel(3);
    this.light.position.copy(C); r.add(this.light);
  }
  get level() { return this.lv.level; }
  setLevel(l: number) { this.lv.set(l); this.crystal.scale.setScalar([0.68, 0.78, 0.88, 1, 0.6][l - 1]); this.beam.width = [0.7, 0.8, 0.9, 1, 1.3][l - 1]; }
  /** refresh the crystal's reflections: render the scene round it (minus the crystal and its glows) into the cube map */
  /** crowd lenses: glass without refraction (transmission costs a second full render of the scene, and at game zoom a
   *  20 px crystal reads the same tinted and glossy) */
  solidGlass() {
    this.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
      if (m && !Array.isArray(m) && m.isMeshPhysicalMaterial && m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.opacity, 0.78); m.depthWrite = false; m.needsUpdate = true; }
    });
  }
  /** reflect the scene's environment light instead of a live cube map (crowds of lenses; only the hero needs live) */
  staticReflections() {
    const tex = this.cube.renderTarget.texture;
    this.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined; if (m && !Array.isArray(m) && m.envMap === tex) { m.envMap = null; m.needsUpdate = true; } });
  }
  disposeExtras() {
    this.cube.removeFromParent(); this.cube.renderTarget.dispose();
    this.beam.group.removeFromParent();
    this.beam.group.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
      if (mesh.material && !Array.isArray(mesh.material)) mesh.material.dispose();
    });
  }
  private face = 0; private cubeReady = false;
  /** `all` redraws every face now (stills); otherwise one face per call */
  reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, all = false) {
    if (!this.root.visible) return;
    this.crystal.getWorldPosition(this.cube.position); this.cube.updateMatrixWorld();
    const hide: THREE.Object3D[] = [this.crystal, this.runes, this.beam.group, this.lotus, ...this.motes.map((m) => m.s)], was = hide.map((o) => o.visible), bg = scene.background;
    // every mesh that samples the cube map must be out of the capture too, or it reads the texture being written
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.MeshPhysicalMaterial).envMap === this.cube.renderTarget.texture && !hide.includes(o)) hide.push(o); });
    const was2 = hide.map((o) => o.visible); was.length = 0; was.push(...was2);
    hide.forEach((o) => { o.visible = false; }); scene.background = scene.environment; const ei = scene.environmentIntensity, bi = scene.backgroundIntensity;
    scene.environmentIntensity = ei * 2.5; scene.backgroundIntensity = 0.6; // a brighter world in the mirror, so the facets glint
    if (all || !this.cubeReady) { this.cube.update(renderer, scene); this.cubeReady = true; this.face = 0; }
    else { // one face a frame: the cost is spread evenly instead of spiking, and the blurred (PMREM) copy is rebuilt once per full turn
      const rt = this.cube.renderTarget, prev = renderer.getRenderTarget(), gm = rt.texture.generateMipmaps, last = this.face === 5;
      rt.texture.generateMipmaps = last && gm;
      renderer.setRenderTarget(rt, this.face); renderer.render(scene, this.cube.children[this.face] as THREE.Camera);
      rt.texture.generateMipmaps = gm; renderer.setRenderTarget(prev);
      if (last) rt.texture.needsPMREMUpdate = true;
      this.face = (this.face + 1) % 6;
    }
    scene.background = bg; scene.environmentIntensity = ei; scene.backgroundIntensity = bi; hide.forEach((o, i) => { o.visible = was[i]; });
  }
  /** where the beam leaves: the crystal's heart, or at L5 the lotus's focus */
  get beamAt() { this.root.updateMatrixWorld(true); return this.lv.level >= 5 ? this.focus.getWorldPosition(V(0, 0, 0)) : this.crystal.localToWorld(V(0, 0.03, 0)); }
  /** charge, then fire at the target; `hit` lands when the beam does */
  fire(target: () => THREE.Vector3, hit: () => void) { this.shot = { t: 0, target, hit, fired: false }; }
  /** the beam now, its charge already spent (the game fires on the sim's schedule) */
  fireNow(target: () => THREE.Vector3) { this.shot = { t: PRISM_CHARGE, target, hit: () => {}, fired: true }; }
  get busy() { return !!this.shot; }
  update(t: number, dt: number, camera: THREE.Camera) {
    // the glow: a heart that pulses at rest; charging, it swells out through the crystal; firing, it engulfs it and
    // spills beyond as a halo; afterwards it ebbs back into the heart
    let want = 0, k = 0;
    if (this.shot) {
      const s = this.shot; s.t += dt;
      if (s.t < PRISM_CHARGE) want = s.t / PRISM_CHARGE;
      else { want = 1.25; if (!s.fired) { s.fired = true; s.hit(); } k = Math.min(1, (s.t - PRISM_CHARGE) * 12) * (1 - smooth(PRISM_CHARGE + PRISM_FIRE - 0.12, PRISM_CHARGE + PRISM_FIRE, s.t)); }
      if (s.t > PRISM_CHARGE + PRISM_FIRE) this.shot = null;
    }
    this.glow += (want - this.glow) * Math.min(1, dt * (want > this.glow ? 10 : 3));
    const g = this.glow, pulse = 0.85 + 0.15 * Math.sin(t * 2.2), flick = k ? 0.9 + 0.1 * Math.sin(t * 80) : 1;
    const hb = (1 + g * 2.2) * pulse * flick; this.heart.color.setRGB(1.4 * hb, 0.35 * hb, 2.8 * hb);
    this.heartMesh.scale.setScalar(0.55 + g * 1.35); this.glass.emissiveIntensity = 0.03 + smooth(0.1, 1, g) * 0.9; this.petalGlass.emissiveIntensity = 0.1 + smooth(0.1, 1, g) * 1.1; this.inner.uniforms.uK.value = (0.5 + g * 0.9) * pulse;
    this.aura.uniforms.uK.value = (0.05 * pulse + smooth(0.15, 0.9, g) * 0.95) * flick; this.auraMesh.scale.setScalar(1 + Math.max(0, g - 0.8) * 0.5);
    this.halo.scale.setScalar(0.3 + g * 0.9); (this.halo.material as THREE.SpriteMaterial).opacity = 0.08 + smooth(0.5, 1.2, g) * 0.92;
    this.slots.color.setRGB(1.2 * (1 + g), 0.2 * (1 + g), 2.4 * (1 + g)); this.cells.color.setRGB(1.3 * (1 + g * 1.5), 0.25 * (1 + g * 1.5), 2.6 * (1 + g * 1.5));
    this.runes.rotation.y = t * (0.25 + g * 2.5); this.runeMat.opacity = 0.35 + g * 0.65; this.runes.scale.setScalar(1 + g * 0.15);
    // L5: petal rays light up as the charge builds, and the focus swells; firing, it flares
    const rk = smooth(0.15, 0.75, g) * flick, fl = 0.8 + 0.2 * Math.sin(t * 43);
    this.rayCore.opacity = Math.min(1, rk * fl); this.rayHaze.opacity = Math.min(1, rk * 0.7);
    for (const r of this.rays) { r.core.scale.x = r.core.scale.z = 0.003 * (0.4 + rk); r.haze.scale.x = r.haze.scale.z = 0.011 * (0.4 + rk); }
    this.focusCore.scale.setScalar(0.5 + g * 1.4); this.focusGlow.scale.setScalar(0.08 + g * 0.3); this.focusStar.scale.setScalar(0.05 + g * 0.22); this.focusStar.material.rotation = t;
    (this.focusGlow.material as THREE.SpriteMaterial).opacity = 0.35 + 0.65 * smooth(0, 1, g);
    this.lotus.rotation.y = t * 0.08; this.focus.position.y = PrismLens.FOCUS + Math.sin(t * 1.1) * 0.012;

    this.crown.rotation.y = -t * (0.3 + g * 3) - this.lotus.rotation.y; this.crownMat.opacity = 0.4 + g * 0.6; this.crown.scale.setScalar(1 + g * 0.3);
    this.inlay.color.setRGB(1.0 * (1 + g), 0.22 * (1 + g), 2.2 * (1 + g)); this.gimbal.rotation.y = t * (0.5 + g * 4);
    this.crystal.rotation.y = t * 0.12; this.crystal.position.y = PrismLens.CENTRE.y + (this.crystal.scale.y - 1) * 0.2 + Math.sin(t * 1.3) * 0.005; 
    for (const gl of this.glints) { const w = Math.max(0, Math.sin(t * gl.f * 2.2 + gl.p)) ** 12; gl.s.scale.setScalar(0.06 * w * (1 + g)); }
    for (const m of this.motes) {
      const y = ((m.y + t * 0.12 * m.v * (1 + g * 2)) % 1), a = m.a + t * 0.5 * (1 + g * 3), rr = m.r * (1 - g * 0.4);
      m.s.position.set(Math.cos(a) * rr, 0.42 + y * 0.6, Math.sin(a) * rr); m.s.scale.setScalar(0.03 * Math.sin(Math.PI * y) * (1 + g));
    }
    this.light.intensity = 0.5 + g * 2.5;
    if (this.shot && k > 0) this.beam.set(t, this.beamAt, this.shot.target(), k, camera); else this.beam.set(t, V(0, 0, 0), V(0, 0, 1), 0, camera);
  }
  setVisible(v: boolean) { this.root.visible = v; }
}

// ---------- Mortar ----------
const BARREL = metal(0x3d3b36, 49, 0.45, 0.8);
export class Mortar implements Tower {
  readonly root = new THREE.Group(); readonly light = new THREE.PointLight(0xffb040, 0, 3, 1.6);
  private head = new THREE.Group(); private pivot = new THREE.Group(); private ember: THREE.MeshBasicMaterial; private lamp: THREE.MeshBasicMaterial; private caps!: THREE.MeshBasicMaterial;
  private lv = new Levels(); private single: THREE.Group; private revolver = new THREE.Group(); private kicks = [0, 0]; private kickVs = [0, 0]; private turn = 0; private ram!: THREE.Object3D; private feed!: THREE.Group; private feedT = 9;
  private inlay!: THREE.MeshBasicMaterial; private beacons!: THREE.MeshBasicMaterial;
  private rackShells: THREE.Group[] = [];
  private arm: THREE.Mesh[] = []; private pistons: THREE.Mesh[] = []; private elbow!: THREE.Mesh; private claw!: THREE.Group; private carried!: THREE.Group;
  private reload: { t: number; slot: number; barrel: THREE.Group } | null = null; private slot = 0;
  private flash = 0; static ELEV = 0.9; static ARM_BASE = V(0.17, 0.2, -0.05); static ARM = 0.26; static RELOAD = 1.6;
  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r);
    plinth(r, hdr(2.4, 1.5, 0.15));
    // turret ring wrapped in hazard chevrons
    mesh(chamferPoly(8, 0.32, 0.08, 0.012), M.dark, r, 0, 0.13, 0);
    const band = mesh(new THREE.CylinderGeometry(0.315, 0.315, 0.045, 8, 1, true), new THREE.MeshStandardMaterial({ map: HAZARD, roughness: 0.6, metalness: 0.3 }), r, 0, 0.17, 0); band.rotation.y = Math.PI / 8;
    const h = this.head; h.position.y = 0.21; r.add(h);
    // riveted octagonal housing with brass corner bolts, as on the 2D Mortar
    mesh(chamferPoly(8, 0.25, 0.07, 0.012), M.steel, h);
    mesh(chamferPoly(8, 0.2, 0.025, 0.008), M.dark, h, 0, 0.068, 0);
    ring(h, new THREE.SphereGeometry(0.0065, 8, 6), M.brass, 0.215, 0.07, 24, Math.PI / 24);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8, x = Math.cos(a) * 0.245, z = Math.sin(a) * 0.245; mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.08, 10), M.brass, h, x, 0.035, z); mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.012, 6), M.brass, h, x, 0.078, z); }
    // L3: red-glowing charge capsules on either flank
    this.caps = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.12, 0.03) });
    const L3 = this.lv.at(h, 3);
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.258, 0.05, -0.06); g.rotation.x = Math.PI / 2; L3.add(g);
      mesh(new THREE.CapsuleGeometry(0.026, 0.07, 6, 16), M.dark, g);
      mesh(new THREE.CylinderGeometry(0.0275, 0.0275, 0.05, 16, 1, true), this.caps, g).castShadow = false;
      for (const y of [-0.03, 0.03]) mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 16), M.brass, g, 0, y, 0);
    }
    // trunnion cheeks holding the barrel's pivot: close-set for one barrel, wide for the L5 pair
    const cheeks = (parent: THREE.Object3D, X: number, trim: THREE.Material) => {
      for (const s of [-1, 1]) {
        mesh(new RoundedBoxGeometry(0.05, 0.18, 0.2, 3, 0.012), M.blueSteel, parent, s * X, 0.13, 0);
        for (const [y, z] of [[0.07, -0.07], [0.07, 0.07], [0.2, -0.07], [0.2, 0.07]]) mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 6).rotateZ(Math.PI / 2), trim, parent, s * (X + 0.027), y, z);
        mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 20).rotateZ(Math.PI / 2), trim, parent, s * X, 0.17, 0);
      }
    };
    cheeks(this.lv.at(h, 1, 4), 0.12, M.brass); cheeks(this.lv.at(h, 5), 0.205, GOLD);
    this.pivot.position.set(0, 0.17, 0); h.add(this.pivot); this.pivot.rotation.x = -Mortar.ELEV;
    this.ember = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.3, 0.05) });
    // the barrel along +Z from the pivot: breech cap, banded tube, muzzle ring, a dark bore with embers deep inside
    const barrel = (gold: boolean) => {
      const b = new THREE.Group(), trim = gold ? GOLD : M.brass;
      mesh(new THREE.SphereGeometry(0.085, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2), M.dark, b, 0, 0, -0.06);
      const outer = lathe([[0.085, -0.06], [0.085, 0.0], [0.078, 0.06], [0.072, 0.26], [0.086, 0.27], [0.088, 0.31], [0.064, 0.315], [0.06, 0.1]], 32);
      outer.rotateX(Math.PI / 2); mesh(outer, BARREL, b);
      for (const z of [0.03, 0.17]) {
        mesh(new THREE.CylinderGeometry(0.086, 0.086, 0.045, 32, 1, true).rotateX(Math.PI / 2), trim, b, 0, 0, z);
        for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; mesh(new THREE.SphereGeometry(0.006, 8, 6), M.steel, b, Math.cos(a) * 0.087, Math.sin(a) * 0.087, z); }
      }
      mesh(new THREE.TorusGeometry(0.075, 0.012, 12, 40), new THREE.MeshStandardMaterial({ color: 0xd8d4cc, metalness: 1, roughness: 0.15 }), b, 0, 0, 0.312);
      mesh(new THREE.CylinderGeometry(0.0855, 0.0855, 0.012, 32, 1, true).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: HAZARD, roughness: 0.6, side: THREE.DoubleSide }), b, 0, 0, 0.245);
      mesh(new THREE.CircleGeometry(0.06, 24), this.ember, b, 0, 0, 0.04).castShadow = false;
      for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 12).rotateX(Math.PI / 2), M.steel, b, s * 0.05, -0.075, 0.08);
      if (gold) { // a slotted muzzle brake
        mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.07, 24, 1, true).rotateX(Math.PI / 2), M.dark, b, 0, 0, 0.35);
        for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; mesh(new THREE.BoxGeometry(0.012, 0.012, 0.05), this.ember, b, Math.cos(a) * 0.081, Math.sin(a) * 0.081, 0.35).castShadow = false; }
        mesh(new THREE.TorusGeometry(0.078, 0.008, 10, 32), GOLD, b, 0, 0, 0.387);
      }
      return b;
    };
    const shell = lathe([[0, -0.07], [0.018, -0.065], [0.024, -0.04], [0.026, 0.0], [0.024, 0.03], [0.016, 0.055], [0.006, 0.07], [0, 0.072]], 18);
    const shellM = metal(0x3b3f33, 50, 0.5, 0.6), yel = new THREE.MeshStandardMaterial({ color: 0xe8c22a, roughness: 0.45, metalness: 0.3 });
    const shellBand = new THREE.CylinderGeometry(0.0262, 0.0262, 0.014, 18);
    const round = () => { const g = new THREE.Group(); mesh(shell, shellM, g); mesh(shellBand, yel, g, 0, 0.012, 0); return g; };
    this.single = barrel(false); this.lv.at(this.pivot, 1, 4).add(this.single);
    // the plain barrel grows with level; L3 adds a slotted muzzle brake, L4 a finned cooling jacket and a longer brake
    const br3 = this.lv.at(this.single, 3, 4);
    mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.05, 24, 1, true).rotateX(Math.PI / 2), M.dark, br3, 0, 0, 0.34);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; mesh(new THREE.BoxGeometry(0.012, 0.012, 0.035), this.ember, br3, Math.cos(a) * 0.083, Math.sin(a) * 0.083, 0.34).castShadow = false; }
    mesh(new THREE.TorusGeometry(0.08, 0.008, 10, 32), M.brass, br3, 0, 0, 0.366);
    const j4 = this.lv.at(this.single, 4, 4);
    for (let k = 0; k < 7; k++) mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.008, 28).rotateX(Math.PI / 2), k % 3 === 0 ? M.brass : M.steel, j4, 0, 0, 0.075 + k * 0.022);
    mesh(new THREE.CylinderGeometry(0.083, 0.083, 0.03, 24, 1, true).rotateX(Math.PI / 2), M.dark, j4, 0, 0, 0.39);
    // L5: the revolver: five gold-braked barrels round a turning axle between two gold-rimmed plates; it fires from the
    // top barrel, then turns the next one up, while a fixed loader under the breech rams a shell into the bottom chamber
    const rv = this.lv.at(this.pivot, 5); rv.add(this.revolver);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2, b = barrel(true); b.position.set(Math.sin(a) * 0.1, Math.cos(a) * 0.1, 0); b.scale.set(0.58, 0.58, 0.9); this.revolver.add(b); }
    for (const z of [-0.035, 0.2]) {
      mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.018, 5).rotateX(Math.PI / 2).rotateZ(Math.PI / 2 + Math.PI / 5), M.blueSteel, this.revolver, 0, 0, z);
      mesh(new THREE.TorusGeometry(0.143, 0.006, 6, 5).rotateZ(Math.PI / 2 + Math.PI / 5), GOLD, this.revolver, 0, 0, z + 0.01);
    }
    mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.34, 16).rotateX(Math.PI / 2), M.steel, this.revolver, 0, 0, 0.09);
    mesh(new THREE.SphereGeometry(0.035, 16, 10), GOLD, this.revolver, 0, 0, 0.27);
    // the stationary loader: a hopper of stacked shells behind the bottom chamber and a ram that pushes one home
    const ld = new THREE.Group(); ld.position.set(0, -0.1, -0.2); rv.add(ld);
    mesh(new RoundedBoxGeometry(0.075, 0.08, 0.12, 2, 0.008), M.blueSteel, ld);
    mesh(new RoundedBoxGeometry(0.07, 0.16, 0.06, 2, 0.008), M.dark, ld, 0, 0.11, -0.03);
    for (let k = 0; k < 3; k++) { const g = round(); g.rotation.x = Math.PI / 2; g.position.set(0, 0.06 + k * 0.05, -0.03); g.scale.setScalar(0.62); ld.add(g); }
    for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.006, 0.17, 0.064), GOLD, ld, s * 0.037, 0.11, -0.03);
    this.ram = new THREE.Group(); ld.add(this.ram); mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 10).rotateX(Math.PI / 2), M.steel, this.ram, 0, 0, -0.08);
    mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 12).rotateX(Math.PI / 2), M.brass, this.ram, 0, 0, -0.02);
    this.feed = round(); this.feed.rotation.x = Math.PI / 2; this.feed.scale.setScalar(0.62); ld.add(this.feed);
    // ready rack: three shells standing at the back, yellow-banded like the one in flight
    const rack = this.lv.at(h, 1, 4);
    mesh(new RoundedBoxGeometry(0.2, 0.03, 0.07, 2, 0.008), M.dark, rack, 0, 0.065, -0.17);
    for (let i = 0; i < 3; i++) { const g = round(); g.position.set((i - 1) * 0.06, 0.15, -0.17); rack.add(g); this.rackShells.push(g); }
    mesh(new THREE.BoxGeometry(0.2, 0.012, 0.012), M.brass, rack, 0, 0.13, -0.135);
    // the loader: a two-jointed arm on a post at the turret's right rear, with a claw; it carries each new shell from
    // the rack (or the drum) to the barrel after a shot
    const A = this.lv.at(h, 1, 4), post = new THREE.Group(); post.position.copy(Mortar.ARM_BASE).setY(0.07); A.add(post);
    mesh(new THREE.CylinderGeometry(0.028, 0.034, Mortar.ARM_BASE.y - 0.07, 14), M.blueSteel, post, 0, (Mortar.ARM_BASE.y - 0.07) / 2, 0);
    mesh(new THREE.SphereGeometry(0.026, 14, 10), M.brass, A, Mortar.ARM_BASE.x, Mortar.ARM_BASE.y, Mortar.ARM_BASE.z);
    const bone = new THREE.CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0);
    this.arm = [mesh(bone, M.steel, A), mesh(bone, M.steel, A)];
    for (let i = 0; i < 2; i++) { const p = mesh(bone, M.brass, A); this.pistons.push(p); }
    this.elbow = mesh(new THREE.SphereGeometry(0.02, 12, 8), M.brass, A);
    this.claw = new THREE.Group(); A.add(this.claw);
    mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.02, 12), M.dark, this.claw, 0, 0.012, 0);
    for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2, f = mesh(new THREE.BoxGeometry(0.006, 0.04, 0.01), M.steel, this.claw, Math.cos(a) * 0.026, -0.012, Math.sin(a) * 0.026); f.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3); }
    this.carried = round(); this.carried.visible = false; h.add(this.carried);
    // amber warning lamp on the ring
    this.lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.2) });
    mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.02, 14), M.dark, r, 0.24, 0.2, 0.17);
    mesh(new THREE.SphereGeometry(0.017, 14, 10), this.lamp, r, 0.24, 0.225, 0.17).castShadow = false;
    // L2: hydraulic bottles; L4: hazard-striped armour skirts
    bottles(this.lv.at(r, 2), M.brass, 0.3);
    armour(this.lv.at(r, 4), { hazard: true, trim: M.brass });
    // L5 (unlock-only) "Revolver": gilded trim, the barrel revolver on wide gold trunnions, and two red capacitor columns
    // with beacon lamps at the back of the turret
    const L5 = this.lv.at(r, 5), L5h = this.lv.at(h, 5);
    this.inlay = masterwork(L5, new THREE.Color(2.6, 1.6, 0.15));
    this.beacons = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.15, 0.05) });
    // plain transparency, not transmission: a thin tube reads the same and keeps the Mortar out of the extra transmission pass
    const redGlass = new THREE.MeshPhysicalMaterial({ color: 0xff4030, emissive: 0xff2a10, emissiveIntensity: 0.55, roughness: 0.08, transparent: true, opacity: 0.38, depthWrite: false });
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.2, 0.07, -0.16); L5h.add(g);
      mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.03, 20), M.dark, g, 0, 0.015, 0);
      mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 10), this.caps, g, 0, 0.11, 0).castShadow = false;
      mesh(new THREE.TubeGeometry(new Helix(10, 0.018, 0.04, 0.14), 140, 0.0025, 4), M.copper, g);
      mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 20, 1, true), redGlass, g, 0, 0.11, 0).castShadow = false;
      for (const k of [0, 1, 2]) { const a = (k / 3) * Math.PI * 2; mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.18, 6), GOLD, g, Math.cos(a) * 0.034, 0.11, Math.sin(a) * 0.034); }
      mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.025, 20), M.dark, g, 0, 0.2, 0);
      mesh(new THREE.OctahedronGeometry(0.016), this.beacons, g, 0, 0.232, 0).castShadow = false;
    }
    this.light.position.set(0, 0.6, 0.2); h.add(this.light);
    this.setLevel(3);
  }
  get level() { return this.lv.level; }
  setLevel(l: number) { this.lv.set(l); this.single.scale.setScalar([0.8, 0.88, 0.96, 1.06, 1][l - 1]); }
  /** the muzzle mouth of the barrel that fires next, world space */
  muzzle() { this.root.updateMatrixWorld(true); return this.lv.level >= 5 ? this.pivot.localToWorld(V(0, 0.1, 0.36)) : this.single.localToWorld(V(0, 0, 0.33)); }
  fire() {
    const rev = this.lv.level >= 5; this.kickVs[rev ? 0 : 1] = -2.6; this.flash = 1;
    if (rev) { this.turn += 1; this.feedT = -0.3; } else { this.reload = { t: -0.35, slot: this.slot, barrel: this.single }; this.slot = (this.slot + 1) % 3; }
  }
  /** the loader's claw target and the carried shell's tilt for reload time u (0-1), in head space */
  private loaderPose(u: number): { p: THREE.Vector3; tilt: number; holding: boolean; into: number } {
    const twin = false, rl = this.reload!, rest = V(0.13, 0.36, -0.08);
    const pick = V((rl.slot - 1) * 0.06, 0.15 + 0.11, -0.17);
    // the muzzle (plain) or breech (twin) of the barrel to load, and the barrel's axis, in head space
    const b = rl.barrel; b.updateWorldMatrix(true, false);
    const mouth = this.head.worldToLocal(b.localToWorld(twin ? V(0, 0.11, -0.04) : V(0, 0, 0.34)));
    const axis = this.head.worldToLocal(b.localToWorld(V(0, 0, 1))).sub(this.head.worldToLocal(b.localToWorld(V(0, 0, 0)))).normalize();
    const above = twin ? mouth.clone().add(V(0, 0.09, 0)) : mouth.clone().addScaledVector(axis, 0.1).add(V(0, 0.02, 0));
    const into = twin ? mouth.clone() : mouth.clone().addScaledVector(axis, -0.03);
    const keys: Array<[number, THREE.Vector3]> = [[0, rest], [0.16, pick.clone().add(V(0, 0.07, 0))], [0.26, pick], [0.36, pick.clone().add(V(0, 0.1, 0))], [0.62, above], [0.76, into], [1, rest]];
    let k = 0; while (k < keys.length - 2 && u > keys[k + 1][0]) k++;
    const [u0, p0] = keys[k], [u1, p1] = keys[k + 1], f = smooth(0, 1, (u - u0) / (u1 - u0));
    const p = p0.clone().lerp(p1, f); if (k === 3) p.y += Math.sin(f * Math.PI) * 0.06; // arc up over the turret
    return { p, tilt: smooth(0.36, 0.62, u), holding: u >= 0.26 && u < 0.76, into: smooth(0.62, 0.76, u) };
  }
  /** two-bone IK from the arm's shoulder to the claw, elbow bent up and outward */
  private pose(target: THREE.Vector3) {
    const B = Mortar.ARM_BASE, a = Mortar.ARM, d0 = target.clone().sub(B), d = Math.min(a * 2 - 0.001, d0.length()), u = d0.normalize();
    const cosA = d / (2 * a), sinA = Math.sqrt(1 - cosA * cosA), pole = V(0.6, 1, -0.3); const w = pole.addScaledVector(u, -pole.dot(u)).normalize();
    const E = B.clone().addScaledVector(u, a * cosA).addScaledVector(w, a * sinA), T = B.clone().addScaledVector(u, d);
    const place = (m: THREE.Mesh, p: THREE.Vector3, q: THREE.Vector3, r: number) => { const v = q.clone().sub(p); m.position.copy(p); m.quaternion.setFromUnitVectors(V(0, 1, 0), v.clone().normalize()); m.scale.set(r, v.length(), r); };
    place(this.arm[0], B, E, 0.013); place(this.arm[1], E, T, 0.011);
    place(this.pistons[0], B.clone().add(V(0, -0.03, 0)), B.clone().lerp(E, 0.6), 0.006); place(this.pistons[1], E.clone().lerp(B, 0.25), E.clone().lerp(T, 0.55), 0.005);
    this.elbow.position.copy(E); this.claw.position.copy(T).add(V(0, 0.02, 0)); return T;
  }
  update(t: number, dt: number, target: THREE.Vector3 | null, aimDt = dt) {
    if (target) aimYaw(this.head, target, Math.min(1, aimDt * 4));
    // recoil: a barrel slams back along its axis and springs home
    for (let i = 0; i < 2; i++) { this.kickVs[i] += (-this.kicks[i] * 260 - this.kickVs[i] * 18) * dt; this.kicks[i] = Math.max(-0.06, this.kicks[i] + this.kickVs[i] * dt); }
    this.single.position.z = this.kicks[1]; this.revolver.position.z = this.kicks[0];
    this.pivot.rotation.x = -Mortar.ELEV + Math.min(this.kicks[0], this.kicks[1]) * 0.8;
    // the revolver turns the next barrel up once the kick settles; the ram feeds the bottom chamber as it turns
    const wantA = this.turn * (Math.PI * 2 / 5); this.revolver.rotation.z += (wantA - this.revolver.rotation.z) * Math.min(1, dt * (this.feedT > 0.05 ? 9 : 0));
    this.feedT += dt; const fu = smooth(0.25, 0.7, this.feedT), back = smooth(0.7, 1.0, this.feedT);
    this.feed.position.set(0, 0.02 - 0.02 * fu, -0.03 + 0.17 * fu); this.feed.visible = fu < 0.98; this.ram.position.z = 0.15 * fu * (1 - back);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    // reload (L1-4): the arm fetches the next shell from the rack and drops it tail-first into the muzzle
    let claw = V(0.13, 0.36, -0.08), hold = false;
    if (this.reload) {
      const rl = this.reload; rl.t += dt; const u = Math.max(0, rl.t) / Mortar.RELOAD;
      if (u >= 1) this.reload = null;
      else {
        const ps = this.loaderPose(u); claw = ps.p; hold = ps.holding;
        if (hold) {
          const b = rl.barrel, axis = this.head.worldToLocal(b.localToWorld(V(0, 0, 1))).sub(this.head.worldToLocal(b.localToWorld(V(0, 0, 0)))).normalize();
          this.carried.quaternion.slerpQuaternions(new THREE.Quaternion(), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), axis), ps.tilt);
          this.carried.position.copy(claw).add(V(0, -0.075, 0).applyQuaternion(this.carried.quaternion));
        }
        this.rackShells.forEach((g, i) => { g.visible = !(i === rl.slot && u >= 0.26); });
      }
    } else this.rackShells.forEach((g) => { g.visible = true; });
    this.carried.visible = hold;
    this.pose(claw);
    const e = 0.9 + 0.1 * Math.sin(t * 7) + this.flash * 4; this.ember.color.setRGB(0.7 * e, 0.12 * e, 0.02 * e); this.caps.color.setRGB(1.4 * (0.8 + 0.2 * Math.sin(t * 3)) + this.flash * 1.5, 0.12, 0.03);
    const blink = Math.sin(t * 4) > 0 ? 1 : 0.12; this.lamp.color.setRGB(3 * blink, 1.6 * blink, 0.2 * blink);
    const bk = Math.sin(t * 4 + Math.PI) > 0 ? 1 : 0.1; this.beacons.color.setRGB(3 * bk, 0.15 * bk, 0.05 * bk);
    this.inlay.color.setRGB(1.2 * (0.85 + 0.15 * Math.sin(t * 2)) + this.flash * 2, 0.75 + this.flash, 0.06);
    this.light.intensity = this.flash * 6;
  }
  setVisible(v: boolean) { this.root.visible = v; }
}
