// The Flamethrower, Prism Lens and Mortar towers (L3) for the 3D test page, built in code to sit beside the Tesla:
// the same riveted tread-plate plinth, each in its own colour and with its own weapon on top.
//   Flamethrower (red): an aiming head carrying two upright copper fuel tanks with gauges and spiked caps, a firebox
//     glowing through its grate, copper feed pipes, and a finned barrel ending in a wide flat duckbill nozzle with a
//     pilot flame in its mouth. It fires a roaring jet of flame (particles from the shared Lobber).
//   Prism Lens (purple): a tall faceted violet crystal with a glowing heart, held up by four curved brass claws, two
//     brass focusing rings turning round it, and two smaller L3 crystals on lit conduits. It charges, then fires its
//     beam from the crystal's centre.
//   Mortar (hazard yellow): a turret ring wrapped in yellow and black chevrons, two trunnion cheeks holding a stubby
//     banded barrel up at about 50 degrees with recoil pistons beneath, an ember glow deep in the bore, and a rack of
//     ready shells. It kicks back on each shot and settles again.
import * as THREE from 'three';
import { ParametricGeometry } from 'three/examples/jsm/geometries/ParametricGeometry.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { M, chamferPoly, lathe, mesh, metal, ring } from './td-3d-tesla';
import { V, fbm, paint, smooth } from './td-3d-util';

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
  uniform float uT, uK, uSeed; varying vec2 vUv;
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
    col = mix(vec3(0.25, 0.45, 1.6), col, smoothstep(0.0, 0.12, y));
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
      const m = new THREE.ShaderMaterial({ vertexShader: FAN_VERT, fragmentShader: FAN_FRAG, uniforms: { uT: { value: 0 }, uK: { value: 0 }, uSeed: { value: k * 17.3 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const o = new THREE.Mesh(g, m); o.rotation.z = roll; o.frustumCulled = false; o.renderOrder = 7; this.group.add(o); this.mats.push(m);
    });
  }
  /** `len` world length (0 = out); `k` strength */
  set(t: number, len: number, k: number) {
    this.group.visible = len > 0.01 && k > 0.01; this.group.scale.setScalar(Math.max(0.001, len));
    this.mats.forEach((m, i) => { m.uniforms.uT.value = t; m.uniforms.uK.value = k * (i ? 0.35 : 0.8); });
  }
}
export class Flamethrower implements Tower {
  readonly root = new THREE.Group(); readonly light = new THREE.PointLight(0xff6a20, 0.4, 1.4, 1.8);
  private head = new THREE.Group(); private slots: THREE.MeshBasicMaterial; private mouth: THREE.MeshBasicMaterial; private lipGlow!: THREE.MeshBasicMaterial;
  private pilot: THREE.Group; private pilotCore: THREE.Mesh; private pilotTip: THREE.Mesh; private pilotLight = new THREE.PointLight(0x4a8aff, 0.15, 0.2, 2);
  private needles: THREE.Object3D[] = []; private heat = 0; private muzzleLocal = V(0, 0, 0);
  private fan = new FlameFan(0.42); private fanLen = 0; private groundGlow = new THREE.PointLight(0xff6a1a, 0, 2.2, 1.6);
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
    ring(h, new THREE.SphereGeometry(0.007, 8, 6), M.brass, 0.185, 0.042, 16, Math.PI / 16).position.z = -0.02;
    // two upright red-copper tanks: brass dome caps, banded and riveted, gauges, and tall spikes raking out
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.135, 0.04, -0.07); h.add(g);
      mesh(lathe([[0, 0], [0.05, 0], [0.062, 0.015], [0.064, 0.04], [0.064, 0.2], [0, 0.2]], 36), RED_COPPER, g);
      mesh(lathe([[0.066, 0], [0.066, 0.01], [0.058, 0.035], [0.04, 0.055], [0.016, 0.066], [0, 0.068]], 36), M.brass, g, 0, 0.198, 0);
      mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.025, 14), M.steel, g, 0, 0.27, 0);
      for (const y of [0.035, 0.12, 0.19]) { mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.016, 36, 1, true), M.brass, g, 0, y, 0); ring(g, new THREE.SphereGeometry(0.004, 6, 4), M.steel, 0.069, y, 14); }
      const spike = mesh(lathe([[0, 0], [0.006, 0], [0.004, 0.06], [0.0015, 0.2], [0, 0.22]], 10), M.steel, g, 0, 0.28, 0); spike.rotation.set(-0.35, 0, -s * 0.28);
      mesh(new THREE.SphereGeometry(0.009, 10, 8), M.brass, g, 0, 0.285, 0);
      const gg = gauge(g, 0.026); gg.position.set(-s * 0.035, 0.155, 0.058); gg.rotation.y = -s * 0.5; this.needles.push(gg.userData.needle);
      // big copper pipes: from the tank foot, out and round the front, into the side of the firebox
      tube([V(s * 0.17, 0.07, -0.025), V(s * 0.2, 0.055, 0.04), V(s * 0.14, 0.05, 0.09), V(s * 0.075, 0.08, 0.06), V(s * 0.06, 0.1, 0.02)], 0.016, PIPE_COPPER, h, 32);
      for (const p of [V(s * 0.168, 0.07, -0.022), V(s * 0.065, 0.098, 0.028)]) mesh(new THREE.SphereGeometry(0.021, 14, 10), M.brass, h, p.x, p.y, p.z);
      tube([V(s * 0.1, 0.2, -0.07), V(s * 0.08, 0.24, -0.04), V(s * 0.04, 0.23, -0.02)], 0.008, PIPE_COPPER, h, 16);
    }
    // the firebox between the tanks: riveted steel, a brass-framed face with three glowing slits, a hot port below
    mesh(new RoundedBoxGeometry(0.11, 0.18, 0.11, 3, 0.01), M.blueSteel, h, 0, 0.13, -0.03);
    mesh(new RoundedBoxGeometry(0.085, 0.11, 0.012, 2, 0.004), M.brass, h, 0, 0.15, 0.026);
    this.slots = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.7, 0.1) });
    for (const x of [-0.022, 0, 0.022]) mesh(new THREE.BoxGeometry(0.01, 0.07, 0.004), this.slots, h, x, 0.155, 0.032).castShadow = false;
    mesh(new THREE.BoxGeometry(0.05, 0.016, 0.004), this.slots, h, 0, 0.085, 0.026).castShadow = false;
    for (const x of [-0.045, 0.045]) for (const y of [0.05, 0.21]) mesh(new THREE.SphereGeometry(0.006, 8, 6), M.brass, h, x, y, 0.026);
    mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 20), M.brass, h, 0, 0.23, -0.03);
    mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 8), M.steel, h, 0, 0.26, -0.03);
    mesh(new THREE.TorusGeometry(0.018, 0.004, 6, 16), new THREE.MeshStandardMaterial({ color: 0xa82418, roughness: 0.5 }), h, 0, 0.285, -0.03).rotation.x = Math.PI / 2;
    // neck: steel throat with brass collars into the duckbill
    const by = 0.07, bz = 0.03;
    mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.09, 24).rotateX(Math.PI / 2), M.steel, h, 0, by, bz + 0.045);
    for (const z of [bz + 0.01, bz + 0.085]) mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.016, 24, 1, true).rotateX(Math.PI / 2), M.brass, h, 0, by, z);
    // the duckbill: riveted steel, flaring into a wide flat mouth that glows from the burner inside
    const z0 = bz + 0.09, bill = new THREE.Group(); bill.position.set(0, by, z0); h.add(bill);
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
    this.muzzleLocal.set(0, by, z0 + BILL.len + 0.01);
    // pilot light: a small feed pipe under the bill and a little blue flame licking at the lower lip
    tube([V(0.03, by - 0.035, bz + 0.02), V(0.03, by - 0.045, z0 + 0.06), V(0.025, by - 0.035, z0 + BILL.len - 0.005)], 0.0045, M.brass, h, 16);
    this.pilot = new THREE.Group(); this.pilot.position.set(0.022, by - 0.024, z0 + BILL.len - 0.006); h.add(this.pilot);
    this.pilotCore = mesh(new THREE.ConeGeometry(1, 1, 12).translate(0, 0.5, 0).rotateX(Math.PI / 2), add(0.06, 0.2, 1.1, 0.95), this.pilot); this.pilotCore.castShadow = false;
    this.pilotTip = mesh(new THREE.ConeGeometry(1, 1, 12).translate(0, 0.5, 0).rotateX(Math.PI / 2), add(0.7, 0.22, 0.06, 0.45), this.pilot); this.pilotTip.castShadow = false;
    this.pilot.add(this.pilotLight);
    this.light.position.set(0, 0.35, 0.12); h.add(this.light);
    this.fan.group.position.copy(this.muzzleLocal).add(V(0, 0, -0.012)); h.add(this.fan.group); h.add(this.groundGlow);
  }
  /** the nozzle mouth and the way it points, in world space */
  muzzle() { this.root.updateMatrixWorld(true); const p = this.head.localToWorld(this.muzzleLocal.clone()), d = V(0, 0, 1).transformDirection(this.head.matrixWorld); return { p, d }; }
  update(t: number, dt: number, target: THREE.Vector3 | null, firing: boolean, reach = 1.2) {
    if (target) aimYaw(this.head, target, Math.min(1, dt * 6)); this.root.updateMatrixWorld();
    // the jet runs out to its reach in a fraction of a second, and draws back into the mouth when it stops
    const want = firing ? reach : 0; this.fanLen += Math.sign(want - this.fanLen) * Math.min(Math.abs(want - this.fanLen), dt * (firing ? 9 : 5));
    this.fan.set(t, this.fanLen, firing ? 1 : Math.min(1, this.fanLen * 3));
    this.groundGlow.position.set(0, 0.05, this.muzzleLocal.z + this.fanLen * 0.5); this.groundGlow.intensity = this.fanLen * 0.7 * (0.85 + 0.15 * Math.sin(t * 37));
    this.heat += ((firing ? 1 : 0) - this.heat) * Math.min(1, dt * (firing ? 8 : 2));
    const f = 0.82 + 0.18 * Math.sin(t * 31) * Math.sin(t * 13), g = 0.85 + 0.15 * Math.sin(t * 47 + 1) * Math.sin(t * 23);
    this.slots.color.setRGB((2.4 + this.heat * 2) * f, (0.6 + this.heat * 0.9) * f, 0.1 * f);
    this.mouth.color.setScalar((0.9 + this.heat * 1.6) * f); this.lipGlow.color.setRGB((1.8 + this.heat * 2) * f, (0.45 + this.heat * 0.8) * f, 0.06);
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
const crystalGeo = (r: number, below: number, mid: number, top: number) => {
  const g = lathe([[0, -below], [r * 0.62, -below * 0.7], [r, -below * 0.15], [r * 0.94, mid], [r * 0.5, mid + (top - mid) * 0.55], [0, top]], 6).toNonIndexed(); g.computeVertexNormals(); return g;
};
/** fresnel glow: bright where the surface turns away from the eye, so it outlines and swells around the crystal */
const auraMat = () => new THREE.ShaderMaterial({
  uniforms: { uK: { value: 0 }, uCol: { value: new THREE.Color(1.1, 0.3, 2.4) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
  vertexShader: `varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float uK; uniform vec3 uCol; varying vec3 vN; varying vec3 vV; void main() { float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0); float a = (0.25 + f) * uK; gl_FragColor = vec4(uCol * a, a); }`,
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
    vec3 col = vec3(1.6, 1.4, 2.2) * core * 1.6 + vec3(1.3, 0.25, 2.2) * body * flow + vec3(0.45, 0.06, 0.9) * haze * 0.6;
    float ends = smoothstep(0.0, 0.02, vUv.y) * smoothstep(1.0, 0.97, vUv.y);
    float a = clamp((core + body * 0.7 + haze * 0.35) * uK * ends, 0.0, 1.0);
    gl_FragColor = vec4(col * uK * ends, a);
  }`;
class PrismBeam {
  readonly group = new THREE.Group(); private ribbon: THREE.Mesh; private mat: THREE.ShaderMaterial; private strands: THREE.Mesh[] = [];
  private flareA: THREE.Sprite; private flareB: THREE.Sprite; private starB: THREE.Sprite; readonly light = new THREE.PointLight(0xc070ff, 0, 2.5, 1.5);
  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(4 * 3), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); g.setIndex([0, 2, 1, 1, 2, 3]);
    this.mat = new THREE.ShaderMaterial({ vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, fragmentShader: BEAM_FRAG, uniforms: { uT: { value: 0 }, uK: { value: 0 }, uLen: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.ribbon = new THREE.Mesh(g, this.mat); this.ribbon.frustumCulled = false; this.ribbon.renderOrder = 8;
    for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(new THREE.BufferGeometry(), add(1.4, 0.5, 2.6, 0.8)); m.frustumCulled = false; m.renderOrder = 8; this.strands.push(m); }
    const spr = (tex: THREE.Texture, c: THREE.Color) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.renderOrder = 9; return s; };
    this.flareA = spr(GLOW, new THREE.Color(1.6, 0.6, 2.8)); this.flareB = spr(GLOW, new THREE.Color(1.8, 0.7, 3)); this.starB = spr(STAR, new THREE.Color(2, 1.6, 3));
    this.group.add(this.ribbon, ...this.strands, this.flareA, this.flareB, this.starB, this.light); this.group.visible = false;
  }
  set(t: number, a: THREE.Vector3, b: THREE.Vector3, k: number, camera: THREE.Camera) {
    this.group.visible = k > 0.01; if (!this.group.visible) { this.light.intensity = 0; return; }
    const axis = b.clone().sub(a), len = axis.length(); axis.normalize();
    const view = camera.getWorldDirection(new THREE.Vector3()), side = new THREE.Vector3().crossVectors(axis, view).normalize();
    const w = 0.07 * k * (0.92 + 0.08 * Math.sin(t * 60)), p = this.ribbon.geometry.attributes.position as THREE.BufferAttribute;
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
  readonly root = new THREE.Group(); readonly light = new THREE.PointLight(0xb060ff, 0.6, 3, 1.6);
  private heart: THREE.MeshBasicMaterial; private heartMesh: THREE.Mesh; private aura: THREE.ShaderMaterial; private auraMesh: THREE.Mesh; private halo: THREE.Sprite;
  private runes: THREE.Mesh; private runeMat: THREE.MeshBasicMaterial; private slots: THREE.MeshBasicMaterial; private cells: THREE.MeshBasicMaterial;
  private glints: Array<{ s: THREE.Sprite; p: number; f: number }> = []; private motes: Array<{ s: THREE.Sprite; a: number; r: number; y: number; v: number }> = [];
  private crystal = new THREE.Group(); private beam = new PrismBeam(); private glow = 0; private shot: { t: number; target: () => THREE.Vector3; hit: () => void; fired: boolean } | null = null;
  static CENTRE = V(0, 0.66, 0);
  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    const r = this.root; r.position.copy(at); scene.add(r); scene.add(this.beam.group);
    plinth(r, hdr(1.4, 0.25, 2.4));
    const violetSteel = metal(0x2e2638, 48, 0.32, 0.85, 0.2);
    mesh(chamferPoly(8, 0.3, 0.07, 0.012), violetSteel, r, 0, 0.13, 0);
    ring(r, new THREE.CylinderGeometry(0.012, 0.012, 0.012, 6), M.brass, 0.265, 0.205, 16);
    // the socket: a tall octagonal housing with violet-lit slots in its faces and brass bolts at its corners, as in the art
    const sock = new THREE.Group(); sock.position.y = 0.2; r.add(sock);
    mesh(chamferPoly(8, 0.15, 0.2, 0.012), violetSteel, sock);
    mesh(chamferPoly(8, 0.17, 0.035, 0.01), M.brass, sock, 0, 0.19, 0);
    mesh(chamferPoly(8, 0.165, 0.03, 0.008), M.brass, sock, 0, 0.0, 0);
    this.slots = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.2, 2.4) });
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
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xe0b0ff, metalness: 0, roughness: 0.03, transmission: 0.9, thickness: 0.16, ior: 1.75, dispersion: 4, iridescence: 0.6, iridescenceIOR: 1.6,
      emissive: 0x6a18c8, emissiveIntensity: 0.55, attenuationColor: new THREE.Color(0xb050ff), attenuationDistance: 0.9, specularIntensity: 1, clearcoat: 1, envMapIntensity: 2.2, flatShading: true,
    });
    mesh(crystalGeo(0.085, 0.2, 0.18, 0.4), glass, this.crystal).castShadow = false;
    this.heart = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.35, 2.8) });
    this.heartMesh = mesh(crystalGeo(0.04, 0.1, 0.08, 0.2), this.heart, this.crystal); this.heartMesh.castShadow = false;
    // two smaller shards growing from the foot
    for (const [ax, az, s] of [[0.06, 0.02, 0.45], [-0.05, -0.04, 0.38]]) {
      const sh = mesh(crystalGeo(0.035 * s / 0.4, 0.05, 0.08, 0.17), glass, this.crystal, ax, -0.2, az); sh.rotation.set(az * 6, 0, -ax * 7); sh.castShadow = false;
    }
    // the aura: a fresnel shell that grows from the heart to engulf the crystal as it charges, and a halo beyond it
    this.aura = auraMat(); this.auraMesh = mesh(crystalGeo(0.1, 0.23, 0.2, 0.45), this.aura, this.crystal); this.auraMesh.castShadow = false; this.auraMesh.renderOrder = 5;
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: new THREE.Color(1.0, 0.3, 2.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); this.halo.renderOrder = 6; this.crystal.add(this.halo);
    // arcane glints that wink on the facets, and motes drifting up round the crystal
    for (let i = 0; i < 9; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: STAR, color: new THREE.Color(2.2, 1.6, 3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      const a = (i / 9) * Math.PI * 2 * 2.3, y = -0.12 + (i / 9) * 0.38, rr = 0.088 * (y > 0.18 ? 1 - (y - 0.18) / 0.25 : 1);
      s.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr); s.renderOrder = 7; this.crystal.add(s); this.glints.push({ s, p: i * 1.37, f: 0.7 + (i % 3) * 0.35 });
    }
    for (let i = 0; i < 14; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: new THREE.Color(1.2, 0.4, 2.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.renderOrder = 7; r.add(s); this.motes.push({ s, a: i * 2.4, r: 0.14 + (i % 4) * 0.03, y: (i / 14), v: 0.6 + (i % 5) * 0.15 }); }
    // a ring of glyphs turning round the crystal's foot
    this.runeMat = new THREE.MeshBasicMaterial({ map: RUNES, color: new THREE.Color(1.0, 0.3, 2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.runes = mesh(new THREE.PlaneGeometry(0.46, 0.46).rotateX(-Math.PI / 2), this.runeMat, r, 0, 0.44, 0); this.runes.castShadow = false; this.runes.renderOrder = 5;
    // L3: two capacitor cells on the deck, glass tubes with glowing violet filaments, copper bands and steel caps
    this.cells = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 0.25, 2.6) });
    const cellGlass = new THREE.MeshPhysicalMaterial({ color: 0xe0c8ff, transmission: 0.9, thickness: 0.02, roughness: 0.05, ior: 1.4, transparent: true, opacity: 0.85 });
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.3, 0.13, 0.06); r.add(g);
      mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.03, 20), violetSteel, g, 0, 0.015, 0);
      mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 20), M.dark, g, 0, 0.045, 0);
      mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 8), this.cells, g, 0, 0.13, 0).castShadow = false;
      mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 20, 1, true), cellGlass, g, 0, 0.13, 0).castShadow = false;
      for (const y of [0.09, 0.17]) mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.014, 20), M.copper, g, 0, y, 0);
      mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.025, 20), M.dark, g, 0, 0.21, 0);
      mesh(new THREE.SphereGeometry(0.01, 10, 8), M.brass, g, 0, 0.23, 0);
      tube([V(s * 0.3, 0.37, 0.06), V(s * 0.22, 0.4, 0.04), V(s * 0.15, 0.36, 0.02)], 0.008, M.copper, r, 14);
    }
    this.light.position.copy(C); r.add(this.light);
  }
  /** where the beam leaves: the crystal's heart */
  get beamAt() { this.root.updateMatrixWorld(true); return this.crystal.localToWorld(V(0, 0.03, 0)); }
  /** charge, then fire at the target; `hit` lands when the beam does */
  fire(target: () => THREE.Vector3, hit: () => void) { this.shot = { t: 0, target, hit, fired: false }; }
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
    this.heartMesh.scale.setScalar(1 + g * 0.9);
    this.aura.uniforms.uK.value = (0.22 * pulse + smooth(0.15, 0.9, g) * 0.8) * flick; this.auraMesh.scale.setScalar(1 + Math.max(0, g - 0.8) * 0.5);
    this.halo.scale.setScalar(0.3 + g * 0.9); (this.halo.material as THREE.SpriteMaterial).opacity = 0.25 + smooth(0.6, 1.2, g) * 0.75;
    this.slots.color.setRGB(1.2 * (1 + g), 0.2 * (1 + g), 2.4 * (1 + g)); this.cells.color.setRGB(1.3 * (1 + g * 1.5), 0.25 * (1 + g * 1.5), 2.6 * (1 + g * 1.5));
    this.runes.rotation.y = t * (0.25 + g * 2.5); this.runeMat.opacity = 0.35 + g * 0.65; this.runes.scale.setScalar(1 + g * 0.15);
    this.crystal.rotation.y = t * 0.12; this.crystal.position.y = PrismLens.CENTRE.y + Math.sin(t * 1.3) * 0.005;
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
const HAZARD = paint(256, 32, (x, y) => { const s = ((x + y) % 32) < 16; const n = 0.85 + fbm(x / 6, y / 6, 61) * 0.3; return s ? [232 * n, 190 * n, 30 * n] : [26 * n, 24 * n, 20 * n]; });
HAZARD.wrapS = THREE.RepeatWrapping; HAZARD.repeat.set(4, 1);
export class Mortar implements Tower {
  readonly root = new THREE.Group(); readonly light = new THREE.PointLight(0xffb040, 0, 3, 1.6);
  private head = new THREE.Group(); private pivot = new THREE.Group(); private barrel = new THREE.Group(); private ember: THREE.MeshBasicMaterial; private lamp: THREE.MeshBasicMaterial; private caps!: THREE.MeshBasicMaterial;
  private kick = 0; private kickV = 0; private flash = 0; static ELEV = 0.9;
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
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 0.255, 0.05, -0.06); g.rotation.x = Math.PI / 2; h.add(g);
      mesh(new THREE.CapsuleGeometry(0.026, 0.07, 6, 16), M.dark, g);
      mesh(new THREE.CylinderGeometry(0.0275, 0.0275, 0.05, 16, 1, true), this.caps, g).castShadow = false;
      for (const y of [-0.03, 0.03]) mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 16), M.brass, g, 0, y, 0);
    }
    // two trunnion cheeks holding the barrel's pivot
    for (const s of [-1, 1]) {
      mesh(new RoundedBoxGeometry(0.05, 0.18, 0.2, 3, 0.012), M.blueSteel, h, s * 0.12, 0.13, 0);
      for (const [y, z] of [[0.07, -0.07], [0.07, 0.07], [0.2, -0.07], [0.2, 0.07]]) mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 6).rotateZ(Math.PI / 2), M.brass, h, s * 0.147, y, z);
      mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 20).rotateZ(Math.PI / 2), M.brass, h, s * 0.12, 0.17, 0);
    }
    this.pivot.position.set(0, 0.17, 0); h.add(this.pivot); this.pivot.rotation.x = -Mortar.ELEV;
    this.pivot.add(this.barrel);
    // the barrel along +Z from the pivot: breech cap, banded tube, muzzle ring, a dark bore with embers deep inside
    mesh(new THREE.SphereGeometry(0.085, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2), M.dark, this.barrel, 0, 0, -0.06);
    const outer = lathe([[0.085, -0.06], [0.085, 0.0], [0.078, 0.06], [0.072, 0.26], [0.086, 0.27], [0.088, 0.31], [0.064, 0.315], [0.06, 0.1]], 32);
    outer.rotateX(Math.PI / 2); mesh(outer, metal(0x3d3b36, 49, 0.45, 0.8), this.barrel);
    // two broad brass bands with bolt rows, and a polished steel muzzle rim
    for (const z of [0.03, 0.17]) {
      mesh(new THREE.CylinderGeometry(0.086, 0.086, 0.045, 32, 1, true).rotateX(Math.PI / 2), M.brass, this.barrel, 0, 0, z);
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; mesh(new THREE.SphereGeometry(0.006, 8, 6), M.steel, this.barrel, Math.cos(a) * 0.087, Math.sin(a) * 0.087, z); }
    }
    mesh(new THREE.TorusGeometry(0.075, 0.012, 12, 40), new THREE.MeshStandardMaterial({ color: 0xd8d4cc, metalness: 1, roughness: 0.15 }), this.barrel, 0, 0, 0.312);
    mesh(new THREE.CylinderGeometry(0.0855, 0.0855, 0.012, 32, 1, true).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: HAZARD, roughness: 0.6, side: THREE.DoubleSide }), this.barrel, 0, 0, 0.245);
    this.ember = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.3, 0.05) });
    mesh(new THREE.CircleGeometry(0.06, 24), this.ember, this.barrel, 0, 0, 0.04).castShadow = false;
    // recoil pistons under the barrel
    for (const s of [-1, 1]) {
      mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 12).rotateX(Math.PI / 2), M.steel, this.barrel, s * 0.05, -0.075, 0.08);
    }
    // ready rack: three shells standing at the back, yellow-banded like the one in flight
    const shell = lathe([[0, -0.07], [0.018, -0.065], [0.024, -0.04], [0.026, 0.0], [0.024, 0.03], [0.016, 0.055], [0.006, 0.07], [0, 0.072]], 18);
    const shellM = metal(0x3b3f33, 50, 0.5, 0.6), yel = new THREE.MeshStandardMaterial({ color: 0xe8c22a, roughness: 0.45, metalness: 0.3 });
    mesh(new RoundedBoxGeometry(0.2, 0.03, 0.07, 2, 0.008), M.dark, h, 0, 0.065, -0.17);
    for (let i = 0; i < 3; i++) { const x = (i - 1) * 0.06; mesh(shell, shellM, h, x, 0.15, -0.17); mesh(new THREE.CylinderGeometry(0.0262, 0.0262, 0.014, 18), yel, h, x, 0.162, -0.17); }
    mesh(new THREE.BoxGeometry(0.2, 0.012, 0.012), M.brass, h, 0, 0.13, -0.135);
    // amber warning lamp on the ring
    this.lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.2) });
    mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.02, 14), M.dark, r, 0.24, 0.2, 0.17);
    mesh(new THREE.SphereGeometry(0.017, 14, 10), this.lamp, r, 0.24, 0.225, 0.17).castShadow = false;
    this.light.position.set(0, 0.6, 0.2); h.add(this.light);
  }
  /** the muzzle mouth, world space */
  muzzle() { this.root.updateMatrixWorld(true); return this.barrel.localToWorld(V(0, 0, 0.33)); }
  fire() { this.kickV = -2.6; this.flash = 1; }
  update(t: number, dt: number, target: THREE.Vector3 | null, aimDt = dt) {
    if (target) aimYaw(this.head, target, Math.min(1, aimDt * 4));
    // recoil: the barrel slams back along its axis and springs home
    this.kickV += (-this.kick * 260 - this.kickV * 18) * dt; this.kick += this.kickV * dt; this.kick = Math.max(-0.06, this.kick);
    this.barrel.position.z = this.kick; this.pivot.rotation.x = -Mortar.ELEV + this.kick * 0.8;
    this.flash = Math.max(0, this.flash - dt * 2.5);
    const e = 0.9 + 0.1 * Math.sin(t * 7) + this.flash * 4; this.ember.color.setRGB(0.7 * e, 0.12 * e, 0.02 * e); this.caps.color.setRGB(1.4 * (0.8 + 0.2 * Math.sin(t * 3)) + this.flash * 1.5, 0.12, 0.03);
    const blink = Math.sin(t * 4) > 0 ? 1 : 0.12; this.lamp.color.setRGB(3 * blink, 1.6 * blink, 0.2 * blink);
    this.light.intensity = this.flash * 6; void smooth;
  }
  setVisible(v: boolean) { this.root.visible = v; }
}
