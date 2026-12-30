// Build-time helpers for the cyclist rig (Art Lab study spinfu/cyclist, r2c "Wrap visor" with r2d's merging):
// a flat parts list merged per moving part into a few vertex-coloured toon meshes (one ink hull on the inked one),
// plus head-surface fitting (visor shield, frame, strap, cheeks) so the face pieces hug the head and helmet.
// Everything here runs once in buildRiderRig, never per frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { newLimbSolve, solveTwoBone } from './ik';
import type { MatFactory } from './models';

export type V3 = [number, number, number];
const TAU = Math.PI * 2;

/** ~0.7× segment counts on round parts (the merged rig's budget), never below 4. */
export const lean = (n: number): number => Math.max(4, Math.round(n * 0.7));

interface Part {
  geo: THREE.BufferGeometry;
  color: string;
  glow?: [string, number];
  ink: boolean;
  noShadow?: boolean;
}

export interface PartOpts { at?: V3; rot?: V3; scale?: V3; glow?: [string, number]; ink?: boolean; noShadow?: boolean }

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export class Parts {
  readonly list: Part[] = [];
  add(geo: THREE.BufferGeometry, color: string, o: PartOpts = {}): this {
    _p.set(...(o.at ?? [0, 0, 0]));
    _q.setFromEuler(_e.set(...(o.rot ?? [0, 0, 0])));
    _s.set(...(o.scale ?? [1, 1, 1]));
    geo.applyMatrix4(_m.compose(_p, _q, _s));
    this.list.push({ geo, color, glow: o.glow, ink: o.ink ?? true, noShadow: o.noShadow });
    return this;
  }
  /** Move every part (head-local parts onto the body). */
  offset(v: V3): this {
    for (const p of this.list) p.geo.translate(...v);
    return this;
  }
}

/** Same rule as addToonOutlines: only parts at least 0.14 in bounding radius get ink. */
function inked(p: Part): boolean {
  if (!p.ink) return false;
  p.geo.computeBoundingSphere();
  return (p.geo.boundingSphere?.radius ?? 0) >= 0.14;
}

/**
 * Merge parts into one group: an inked vertex-coloured mesh (+ one hull), an un-inked one, an un-inked one that casts
 * no shadow (glints, cheeks, smile), and one mesh per strong glow material (visor lens). Faint glows fold into the
 * vertex colour.
 */
export function emitMerged(parts: Parts, mats: MatFactory, ink: number, name: string, gloss = 0): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const buckets = new Map<string, Part[]>();
  for (const p of parts.list) {
    const strong = p.glow && p.glow[1] > 0.2;
    const key = strong ? `glow|${p.color}|${p.glow![0]}|${p.glow![1]}` : ink > 0 && inked(p) ? 'ink' : p.noShadow ? 'flat' : 'plain';
    let list = buckets.get(key);
    if (!list) buckets.set(key, (list = []));
    list.push(p);
  }
  const c = new THREE.Color();
  const glowC = new THREE.Color();
  for (const [key, list] of buckets) {
    const glow = key.startsWith('glow');
    const prepared = list.map((p) => {
      const geo = p.geo;
      if (!glow) {
        c.set(p.color);
        if (p.glow) c.lerp(glowC.set(p.glow[0]), p.glow[1] * 0.6);
        const n = geo.attributes.position.count;
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      }
      return geo;
    });
    const merged = mergeGeometries(prepared);
    for (const geo of prepared) geo.dispose();
    if (!merged) throw new Error(`spinfu rider: could not merge ${name} ${key}`);
    const mat = glow
      ? mats.toon(list[0]!.color, { emissive: list[0]!.glow![0], emissiveIntensity: list[0]!.glow![1] })
      : mats.toon('#ffffff', { vertexColors: true, gloss });
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = `${name} ${key === 'ink' ? 'inked' : glow ? 'glow' : key}`;
    if (key !== 'flat') {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    if (key === 'ink') {
      const hull = new THREE.Mesh(merged, mats.outline(ink));
      hull.name = '__outline';
      mesh.add(hull);
    }
    g.add(mesh);
  }
  return g;
}

// ---------------------------------------------------------------- head surface fitting

export interface Shell { c: V3; r: V3; yMin?: number }

/** Head-local surface made of ellipsoid shells (head, helmet); points are cast horizontally from the head axis. */
export class Surface {
  constructor(readonly shells: Shell[]) {}
  at(phi: number, y: number, off = 0): { p: THREE.Vector3; n: THREE.Vector3 } {
    const d = new THREE.Vector3(Math.sin(phi), 0, Math.cos(phi));
    let best = -1;
    let shell: Shell | null = null;
    for (const s of this.shells) {
      if (s.yMin !== undefined && y < s.yMin) continue;
      const q = new THREE.Vector3(-s.c[0] / s.r[0], (y - s.c[1]) / s.r[1], -s.c[2] / s.r[2]);
      const e = new THREE.Vector3(d.x / s.r[0], 0, d.z / s.r[2]);
      const a = e.dot(e), b = 2 * q.dot(e), cc = q.dot(q) - 1;
      const disc = b * b - 4 * a * cc;
      if (disc < 0) continue;
      const t = (-b + Math.sqrt(disc)) / (2 * a);
      if (t > best) { best = t; shell = s; }
    }
    if (!shell) return { p: new THREE.Vector3(0, y, 0), n: new THREE.Vector3(0, 1, 0) };
    const p = new THREE.Vector3(d.x * best, y, d.z * best);
    const n = new THREE.Vector3(
      (p.x - shell.c[0]) / shell.r[0] ** 2, (p.y - shell.c[1]) / shell.r[1] ** 2, (p.z - shell.c[2]) / shell.r[2] ** 2,
    ).normalize();
    return { p: p.addScaledVector(n, off), n };
  }
}

/**
 * A thick shell patch lying on the surface: front layer at `front` off the surface, back layer at `back`, walls along
 * the open borders. `map(u, v)` gives the surface coordinates for u, v in [0, 1]. Faces are oriented per triangle.
 */
function surfacePatch(
  S: Surface, nu: number, nv: number,
  map: (u: number, v: number) => { phi: number; y: number; front: number; back: number },
  opts: { closedU?: boolean; degenerateV0?: boolean } = {},
): THREE.BufferGeometry {
  const iCount = opts.closedU ? nu : nu + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const out: THREE.Vector3[] = [];
  const P: THREE.Vector3[] = [];
  for (const layer of [0, 1]) {
    for (let i = 0; i < iCount; i++) {
      for (let j = 0; j <= nv; j++) {
        const m = map(i / nu, j / nv);
        const { p, n } = S.at(m.phi, m.y, layer === 0 ? m.front : m.back);
        pos.push(p.x, p.y, p.z);
        uv.push(i / nu, j / nv);
        P.push(p);
        out.push(n);
      }
    }
  }
  const per = iCount * (nv + 1);
  const id = (i: number, j: number, layer: number) => layer * per + ((i + iCount) % iCount) * (nv + 1) + j;
  const index: number[] = [];
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const tri = (a: number, b: number, c: number, want: THREE.Vector3) => {
    ab.subVectors(P[b]!, P[a]!).cross(ac.subVectors(P[c]!, P[a]!));
    if (ab.dot(want) < 0) index.push(a, c, b);
    else index.push(a, b, c);
  };
  const quad = (a: number, b: number, c: number, d: number, want: THREE.Vector3) => { tri(a, b, c, want); tri(a, c, d, want); };
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      quad(id(i, j, 0), id(i + 1, j, 0), id(i + 1, j + 1, 0), id(i, j + 1, 0), out[id(i, j + 1, 0)]!);
      quad(id(i, j, 1), id(i + 1, j, 1), id(i + 1, j + 1, 1), id(i, j + 1, 1), out[id(i, j + 1, 0)]!.clone().negate());
    }
  }
  for (let i = 0; i < nu; i++) {
    quad(id(i, nv, 0), id(i + 1, nv, 0), id(i + 1, nv, 1), id(i, nv, 1), P[id(i, nv, 0)]!.clone().sub(P[id(i, nv - 1, 0)]!));
    if (!opts.degenerateV0) quad(id(i, 0, 0), id(i + 1, 0, 0), id(i + 1, 0, 1), id(i, 0, 1), P[id(i, 0, 0)]!.clone().sub(P[id(i, 1, 0)]!));
  }
  if (!opts.closedU) {
    for (let j = 0; j < nv; j++) {
      quad(id(0, j, 0), id(0, j + 1, 0), id(0, j + 1, 1), id(0, j, 1), P[id(0, j, 0)]!.clone().sub(P[id(1, j, 0)]!));
      quad(id(nu, j, 0), id(nu, j + 1, 0), id(nu, j + 1, 1), id(nu, j, 1), P[id(nu, j, 0)]!.clone().sub(P[id(nu - 1, j, 0)]!));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

const spow = (x: number, p: number) => Math.sign(x) * Math.abs(x) ** p;

export interface Disc {
  phi: number; y: number; w: number; h: number;
  /** 1 = ellipse, 0.5 = squircle. */
  sq?: number;
  /** Rotation of the disc in the (phi, y) plane. */
  tilt?: number;
}

function discAt(d: Disc, rho: number, theta: number): { phi: number; y: number } {
  const p = d.sq ?? 1;
  const x = spow(Math.cos(theta), p) * rho * d.w;
  const yy = spow(Math.sin(theta), p) * rho * d.h;
  const t = d.tilt ?? 0;
  return { phi: d.phi + x * Math.cos(t) - yy * Math.sin(t), y: d.y + x * Math.sin(t) + yy * Math.cos(t) };
}

/** A domed lens/cheek/glint lying on the surface. */
export function dome(S: Surface, d: Disc, off: number, bulge: number, back = -0.012, segs = 16, rings = 3): THREE.BufferGeometry {
  return surfacePatch(S, segs, rings, (u, v) => {
    const { phi, y } = discAt(d, v, u * TAU);
    return { phi, y, front: off + bulge * (1 - v * v), back };
  }, { closedU: true, degenerateV0: true });
}

/** A round tube following the border of a disc on the surface (the visor frame). */
export function rim(S: Surface, d: Disc, off: number, r: number, scale = 1.04, segs = 28): THREE.BufferGeometry {
  const pts = Array.from({ length: segs }, (_, i) => {
    const { phi, y } = discAt(d, scale, (i / segs) * TAU);
    return S.at(phi, y, off).p;
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), segs, r, 5, true);
}

/** A flat strap band on the surface along azimuth [phi0, phi1] (may wrap past ±π), centre height y(phi), width w. */
export function strap(S: Surface, phi0: number, phi1: number, y: (phi: number) => number, w: number, off: number): THREE.BufferGeometry {
  return surfacePatch(S, 24, 2, (u, v) => {
    const phi = THREE.MathUtils.lerp(phi0, phi1, u);
    return { phi, y: y(phi) + (v - 0.5) * w, front: off, back: -0.004 };
  });
}

export interface Helmet { c: V3; r: V3; cut: number; lip: number }

/** Smooth helmet shell with a rolled lip: a lathe of an ellipse cap, scaled to `r` and centred at `c`. */
export function helmetShell(h: Helmet, segs = 20): THREE.BufferGeometry {
  const [a, b, c] = h.r;
  const pts: THREE.Vector2[] = [];
  const n = 10;
  for (let k = 0; k <= n; k++) {
    const t = (h.cut * k) / n;
    pts.push(new THREE.Vector2(Math.max(1e-4, a * Math.sin(t)), b * Math.cos(t)));
  }
  const end = pts[pts.length - 1]!;
  const lip = h.lip;
  pts.push(
    new THREE.Vector2(end.x + lip * 0.7, end.y - lip * 0.35),
    new THREE.Vector2(end.x + lip * 0.75, end.y - lip * 1.1),
    new THREE.Vector2(end.x + lip * 0.2, end.y - lip * 1.45),
    new THREE.Vector2(end.x - lip * 1.2, end.y - lip * 1.2),
  );
  // Lathe faces point outward when the profile runs bottom to top.
  const geo = new THREE.LatheGeometry(pts.reverse(), segs);
  geo.scale(1, 1, c / a);
  geo.translate(...h.c);
  return geo;
}

/** Bottom height of a helmet shell (head-local), below which the surface is the head. */
const helmetCutY = (h: { c: V3; r: V3; cut: number }): number => h.c[1] + h.r[1] * Math.cos(h.cut);

/** Raised ridge over the helmet's crown, front to back (a tube flattened sideways). */
export function ridge(h: { c: V3; r: V3 }, from: number, to: number, r: number, widen = 1.7): THREE.BufferGeometry {
  const [, b, c] = h.r;
  const pts = Array.from({ length: 17 }, (_, i) => {
    const t = THREE.MathUtils.lerp(from, to, i / 16);
    return new THREE.Vector3(0, h.c[1] + b * Math.cos(t), h.c[2] + c * Math.sin(t));
  });
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 8, false);
  geo.scale(widen, 1, 1);
  return geo;
}

// ---------------------------------------------------------------- the rider's parts (r2c "Wrap visor", lean segments)

const SKIN = '#ffcca8';
const DARK = '#202636';
const GOLD = '#ffd836';
const CHROME = '#e8f2ff';
const FRAME = '#ff3355';
const INK = '#1c1824';
const NAVY = '#2a2f4a';
/** Head centre in body space. */
const HEAD: V3 = [0, 1.62, 0.16];

/** Machined steel-and-gold gear ring driven 1:1 by the cranks. */
export function riderHubParts(): Parts {
  const p = new Parts();
  p.add(new THREE.CylinderGeometry(1.14, 1.28, 0.28, 28), '#23293a');
  p.add(new THREE.CylinderGeometry(0.92, 0.96, 0.3, 24), '#353f59');
  p.add(new THREE.TorusGeometry(1.16, 0.13, lean(10), lean(32)), GOLD, { at: [0, 0.06, 0], rot: [Math.PI / 2, 0, 0], glow: ['#ff9500', 0.14] });
  for (let i = 0; i < 16; i++) {
    const a = (i * TAU) / 16;
    p.add(new THREE.BoxGeometry(0.22, 0.22, 0.18), '#ff9f1c', { at: [Math.cos(a) * 1.3, 0.02, Math.sin(a) * 1.3], rot: [0, -a, 0] });
  }
  for (let i = 0; i < 6; i++) {
    p.add(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 8), '#dce7f5', { at: [0, 0.14, 0], rot: [0, (i * Math.PI) / 3, Math.PI / 2] });
  }
  p.add(new THREE.CylinderGeometry(0.42, 0.48, 0.34, 16), '#ff3b6b', { at: [0, 0.08, 0] });
  return p;
}

/** Toothed chainring or rear cog, facing across the bike. */
function gear(p: Parts, radius: number, thickness: number, teeth: number, size: number, color: string): void {
  p.add(new THREE.CylinderGeometry(radius, radius, thickness, teeth * 2), color, { at: [0.13, 0, 0], rot: [0, 0, Math.PI / 2] });
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * TAU;
    const r = radius + size * 0.4;
    p.add(new THREE.BoxGeometry(thickness, size, size * 1.2), color, { at: [0.13, Math.cos(a) * r, Math.sin(a) * r], rot: [a, 0, 0] });
  }
}

export function riderWheelParts(rear: boolean): Parts {
  const p = new Parts();
  p.add(new THREE.TorusGeometry(0.28, 0.075, lean(10), lean(24)), DARK, { rot: [0, Math.PI / 2, 0] });
  p.add(new THREE.TorusGeometry(0.22, 0.035, lean(8), lean(24)), GOLD, { rot: [0, Math.PI / 2, 0] });
  for (let i = 0; i < 8; i++) p.add(new THREE.CylinderGeometry(0.011, 0.011, 0.44, 4), CHROME, { at: [i % 2 ? -0.025 : 0.025, 0, 0], rot: [(i * Math.PI) / 8, 0, 0], ink: false });
  p.add(new THREE.CylinderGeometry(0.06, 0.06, 0.18, 10), CHROME, { rot: [0, 0, Math.PI / 2] });
  if (rear) gear(p, 0.075, 0.04, 9, 0.025, CHROME);
  return p;
}

export function riderCrankParts(radius: number): Parts {
  const p = new Parts();
  gear(p, 0.16, 0.05, 14, 0.035, GOLD);
  for (const sx of [-1, 1]) p.add(new THREE.BoxGeometry(0.045, radius + 0.05, 0.065), CHROME, { at: [sx * 0.17, sx * radius / 2, 0] });
  return p;
}

/** Fixed parts of the bike and the rider's grip. */
export function riderBodyParts(jersey: string): Parts {
  const p = new Parts();
  const tube = (a: V3, b: V3, r: number, color: string, dx = 0, limb = false) => {
    const span = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
    const len = span.length();
    const geo = limb ? new THREE.CapsuleGeometry(r, len - r, 4, 8) : new THREE.CylinderGeometry(r, r, len, 8);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.normalize()));
    p.add(geo, color, { at: [dx + (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] });
  };
  const bb: V3 = [0, 0.26, -0.02], seat: V3 = [0, 0.74, -0.2], rear: V3 = [0, 0.24, -0.48];
  const top: V3 = [0, 0.8, 0.42], low: V3 = [0, 0.56, 0.47];
  tube(bb, seat, 0.062, FRAME);
  tube(seat, top, 0.056, FRAME);
  tube(bb, low, 0.066, FRAME);
  tube(low, top, 0.072, FRAME);
  for (const dx of [-0.075, 0.075]) {
    tube(bb, rear, 0.034, FRAME, dx);
    tube(seat, rear, 0.03, FRAME, dx);
    tube(low, [0, 0.24, 0.56], 0.034, CHROME, dx * 0.9);
  }
  tube(seat, [0, 0.8, -0.23], 0.04, CHROME);
  tube(top, [0, 0.88, 0.52], 0.042, CHROME);
  for (const [y0, y1] of [[0.42, 0.315], [0.1, 0.165]]) tube([0.13, y0, bb[2]], [0.13, y1, rear[2]], 0.014, '#3a3f52');
  p.add(new THREE.CapsuleGeometry(0.1, 0.26, 4, 10), DARK, { at: [0, 0.82, -0.22], rot: [Math.PI / 2, 0, 0], scale: [1.25, 1, 0.5] });
  p.add(new THREE.CapsuleGeometry(0.06, 0.18, 4, 10), jersey, { at: [0, 0.52, 0.16], rot: [1.02, 0, 0] });
  p.add(new THREE.CylinderGeometry(0.035, 0.045, 0.06, 8), '#ffffff', { at: [0, 0.614, 0.313], rot: [1.02, 0, 0] });
  p.add(new THREE.CylinderGeometry(0.045, 0.045, 0.86, 8), CHROME, { at: [0, 0.88, 0.52], rot: [0, 0, Math.PI / 2] });
  p.add(new THREE.SphereGeometry(0.26, 12, 8), DARK, { at: [0, 0.88, -0.17], scale: [1.22, 0.62, 1.05] });
  const arm = newLimbSolve();
  solveTwoBone(1.36, 0.1, 0.9, 0.53, 0.33, 0.33, -1, arm);
  for (const sx of [-1, 1]) {
    const sh: V3 = [sx * 0.33, 1.36, 0.1], el: V3 = [sx * 0.42, arm.kneeY, arm.kneeZ];
    p.add(new THREE.TorusGeometry(0.11, 0.048, lean(8), lean(12), Math.PI), '#00e5ff', { at: [sx * 0.4, 0.78, 0.56], rot: [0, Math.PI / 2, 0] });
    p.add(new THREE.SphereGeometry(0.12, 8, 6), jersey, { at: sh });
    tube(sh, el, 0.1, jersey, 0, true);
    tube(el, [sx * 0.38, 0.9, 0.53], 0.085, SKIN, 0, true);
    p.add(new THREE.SphereGeometry(0.11, 8, 6), FRAME, { at: [sx * 0.38, 0.89, 0.55], scale: [1, 0.85, 1.15] });
  }
  return p;
}

export function riderChestParts(jersey: string): Parts {
  const p = new Parts();
  const rot: V3 = [0.34, 0, 0];
  p.add(new THREE.CapsuleGeometry(0.32, 0.4, lean(8), lean(16)), jersey, { at: [0, 1.08, 0.02], rot });
  p.add(new THREE.CylinderGeometry(0.33, 0.33, 0.16, 14), '#ffffff', { at: [0, 1.1, 0.03], rot });
  p.add(new THREE.TorusGeometry(0.16, 0.045, 6, 12), '#ffffff', { at: [0, 1.47, 0.17], rot: [Math.PI / 2 + 0.34, 0, 0] });
  p.add(new THREE.BoxGeometry(0.3, 0.24, 0.02), '#ffffff', { at: [0, 1.16, -0.27], rot });
  for (const [x, w] of [[-0.06, 0.04], [0.05, 0.08]]) p.add(new THREE.BoxGeometry(w, 0.15, 0.01), INK, { at: [x, 1.16, -0.285], rot });
  return p.offset([0, -0.86, 0.18]);
}

/** Longer, slightly aero helmet with a rolled lip (head-local). */
const RIDER_HELMET: Helmet = { c: [0, 0.035, -0.06], r: [0.37, 0.35, 0.48], cut: Math.PI * 0.41, lip: 0.035 };
const SKULL: V3 = [0.325, 0.335, 0.33];

/**
 * Head: skin, smooth white helmet with a raised ridge in the jersey colour, one cheek-to-cheek cyan shield in a navy
 * frame with a long glint streak, a navy strap round the back, and a nose, cheeks and ears below. Body space.
 */
export function riderHeadParts(ridgeColor: string): Parts {
  const p = new Parts();
  const h = RIDER_HELMET;
  const cutY = helmetCutY(h);
  const S = new Surface([{ c: [0, 0, 0], r: SKULL }, { c: h.c, r: h.r, yMin: cutY - h.lip }]);
  const skullOnly = new Surface([{ c: [0, 0, 0], r: SKULL }]);

  p.add(new THREE.SphereGeometry(1, 16, 12).scale(...SKULL), SKIN);
  // The rolled lip and the shell's bottom edge (and their ink) poked through the top of the shield: tuck them in
  // across the front, where the visor covers them; the lip stays at the sides and back.
  const helmet = helmetShell(h, 20);
  const hp = helmet.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
    const low = THREE.MathUtils.clamp((cutY + 0.035 - y) / 0.035, 0, 1);
    const front = THREE.MathUtils.clamp((1.25 - Math.abs(Math.atan2(x, z))) / 0.3, 0, 1);
    const k = 1 - 0.15 * low * front;
    hp.setXYZ(i, x * k, y, z * k);
  }
  p.add(helmet, '#ffffff');
  p.add(ridge(h, -1.1, 1.0, 0.042, 1.35), ridgeColor, { ink: false });

  const v: Disc = { phi: 0, y: 0.035, w: 0.98, h: 0.105, sq: 0.45 };
  p.add(dome(S, v, 0.032, 0.022, -0.01, 32, 3), '#141c30', { glow: ['#00e5ff', 0.45], ink: false });
  p.add(rim(S, v, 0.03, 0.03, 1.02, 44), NAVY, { ink: false });
  p.add(dome(S, { phi: -0.38, y: 0.075, w: 0.34, h: 0.016, tilt: 0.05 }, 0.06, 0.004, 0.05, 16, 2), '#ffffff', { ink: false, noShadow: true });
  p.add(dome(S, { phi: 0.12, y: 0.085, w: 0.05, h: 0.012 }, 0.06, 0.002, 0.05, 8, 1), '#ffffff', { ink: false, noShadow: true });
  const back = cutY + 0.07;
  p.add(strap(S, 1.0, TAU - 1.0, (phi) => 0.035 + (back - 0.035) * (1 - Math.cos(phi)) / 2, 0.075, 0.018), NAVY, { ink: false });

  const nose = skullOnly.at(0, -0.06, 0.012).p;
  p.add(new THREE.SphereGeometry(0.052, 10, 8).scale(1, 0.85, 0.9), SKIN, { at: [nose.x, nose.y, nose.z], ink: false });
  for (const side of [-1, 1]) {
    p.add(dome(skullOnly, { phi: side * 0.62, y: -0.09, w: 0.12, h: 0.04 }, 0.002, 0.004, -0.006, lean(12), 2), '#ff8fa3', { ink: false, noShadow: true });
  }
  for (const sx of [-1, 1]) p.add(new THREE.SphereGeometry(0.075, 8, 6), SKIN, { at: [sx * 0.31, -0.12, -0.01], scale: [0.6, 1, 0.8], ink: false });
  for (const x of [-0.14, 0, 0.14]) p.add(new THREE.ConeGeometry(0.06, 0.16, 6), '#3a2418', { at: [x, -0.14, x ? -0.28 : -0.31], rot: [-1, 0, 0], ink: false });
  return p.offset(HEAD);
}
