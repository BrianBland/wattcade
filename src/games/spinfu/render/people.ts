// Spin-Fu people: cartoon bystanders with a shaped torso, arms and hands, legs and shoes, a face, and varied hair
// and hats. Two builders share one body plan:
//   - buildCrowd: many people as one InstancedMesh per body part (about two dozen draw calls for any crowd size,
//     ink hulls included), animated together from a crowd mood (idle chatter/claps -> cheer -> gasp).
//   - buildPerson: one person as plain meshes with arm pivots, for the odd figure a gag animates by hand.
// Body plan (person-local, metres at scale 1): feet at y 0, facing +Z, shoulders at y 1.24, head centre at 1.52.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MatFactory } from './models';

export type HairStyle = 'short' | 'long' | 'bun' | 'pony' | 'bald';
export type HatStyle = 'cap' | 'sun' | 'beanie' | 'chef';

export interface PersonLook {
  shirt: string;
  pants: string;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  hat: HatStyle | null;
  hatColor: string;
  shoe: string;
  /** Uniform scale (kids ~0.72, grown-ups 0.92..1.06). */
  scale: number;
}

export interface CrowdSeat {
  x: number;
  y: number;
  z: number;
  /** Heading about Y (0 faces +Z, toward the default camera). */
  yaw?: number;
  /** Sitting on a bench at local y 0.66 (feet dangle) instead of standing. */
  seated?: boolean;
  /** Head tilt up, radians (craning at a hoisted piano). */
  lookUp?: number;
  /** Lean back, radians (to look up a tall thing). */
  leanBack?: number;
  look?: Partial<PersonLook>;
}

export interface CrowdMood {
  /** 0..1: jump, arms up and wave (someone else went in the mud, a big delivery). */
  cheer: number;
  /** 0..1: lean back, hands to cheeks (the rider got dunked). */
  gasp: number;
}

export interface Crowd {
  group: THREE.Group;
  update(t: number, mood?: CrowdMood): void;
  dispose(): void;
}

export interface Person {
  root: THREE.Group;
  head: THREE.Group;
  /** Shoulder pivots: rotate (x forward-raise is negative, z raises outward: -z left arm, +z right arm). */
  armL: THREE.Group;
  armR: THREE.Group;
}

const SKINS = ['#ffd9b8', '#f2bf94', '#d99a6c', '#a8683f', '#7a4a2a', '#ffe3cc'];
const HAIRS = ['#2b1a12', '#5a3420', '#8a5a2b', '#e0b356', '#1c1c28', '#b8492e', '#d9d4cc'];
// A notch softer than the hero/enemy palette so a crowd reads as background, not as more things to hit.
const SHIRTS = ['#f0628f', '#4fa6e8', '#f2d35a', '#4fd0a6', '#b07ad6', '#f0965a', '#86cbe8', '#e87070', '#8cc866', '#f4f0ea'];
const PANTS = ['#2d3a66', '#3b2f4f', '#4d6b8a', '#6b4a2e', '#1f2433', '#8c8c99'];
const HATS = ['#ff3b5c', '#2b9eff', '#ffd836', '#2de2a6', '#ffffff'];
const SHOES = ['#1c1b29', '#ffffff', '#8a3b2b', '#2b9eff'];
const STYLES: HairStyle[] = ['short', 'long', 'bun', 'pony', 'short', 'bald', 'long'];

const SHOULDER_Y = 1.24;
const SHOULDER_X = 0.25;
const HEAD_Y = 1.52;
const ARM_LEN = 0.5;
const SEAT_Y = 0.66;

function hash(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
const pick = <T,>(arr: readonly T[], i: number, k: number): T => arr[Math.floor(hash(i, k) * arr.length) % arr.length]!;

/** A deterministic, varied look for person `i` (same index -> same person every build). */
export function lookFor(i: number, over: Partial<PersonLook> = {}): PersonLook {
  const kid = hash(i, 9) < 0.14;
  const hatRoll = hash(i, 5);
  const hat: HatStyle | null = hatRoll < 0.16 ? 'cap' : hatRoll < 0.24 ? 'sun' : hatRoll < 0.3 ? 'beanie' : null;
  return {
    shirt: pick(SHIRTS, i, 1),
    pants: pick(PANTS, i, 2),
    skin: pick(SKINS, i, 3),
    hair: pick(HAIRS, i, 4),
    hairStyle: pick(STYLES, i, 6),
    hat,
    hatColor: pick(HATS, i, 7),
    shoe: pick(SHOES, i, 8),
    scale: kid ? 0.72 : 0.92 + hash(i, 10) * 0.14,
    ...over,
  };
}

// ---- Geometry (person-local; head parts are head-local, arm parts shoulder-local) ---------------------------

function torsoGeo(): THREE.BufferGeometry {
  // Hips -> waist -> chest -> shoulders -> neck: a soft bell, not a capsule.
  const pts = [
    [0.0, 0.64], [0.19, 0.66], [0.21, 0.78], [0.195, 0.9], [0.232, 1.06], [0.235, 1.18], [0.18, 1.29], [0.075, 1.35], [0.0, 1.36],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 14);
  g.scale(1, 1, 0.78);
  return g;
}

function headGeo(): THREE.BufferGeometry {
  return new THREE.SphereGeometry(0.21, 14, 10);
}

function faceGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.03, 8, 6);
    eye.scale(1, 1.35, 0.6);
    eye.translate(sx * 0.072, 0.03, 0.195);
    parts.push(eye);
  }
  const smile = new THREE.TorusGeometry(0.052, 0.013, 4, 10, Math.PI);
  smile.rotateZ(Math.PI);
  smile.translate(0, -0.045, 0.192);
  parts.push(smile);
  return merge(parts);
}

function hairGeo(style: HairStyle): THREE.BufferGeometry | null {
  if (style === 'bald') return null;
  const cap = new THREE.SphereGeometry(0.222, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.45);
  cap.rotateX(-0.22);
  cap.translate(0, 0.012, -0.012);
  const parts: THREE.BufferGeometry[] = [cap];
  if (style === 'long') {
    const back = new THREE.SphereGeometry(0.21, 12, 8);
    back.scale(1.02, 1.25, 0.55);
    back.translate(0, -0.1, -0.1);
    parts.push(back);
  } else if (style === 'bun') {
    const bun = new THREE.SphereGeometry(0.095, 10, 8);
    bun.translate(0, 0.2, -0.1);
    parts.push(bun);
  } else if (style === 'pony') {
    const tail = new THREE.ConeGeometry(0.075, 0.34, 8);
    tail.rotateX(Math.PI + 0.5);
    tail.translate(0, -0.04, -0.27);
    parts.push(tail);
    const tie = new THREE.SphereGeometry(0.06, 8, 6);
    tie.translate(0, 0.1, -0.2);
    parts.push(tie);
  }
  return merge(parts);
}

function hatGeo(style: HatStyle): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (style === 'cap') {
    const crown = new THREE.SphereGeometry(0.228, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
    crown.translate(0, 0.03, 0);
    const brim = new THREE.CylinderGeometry(0.16, 0.16, 0.025, 12, 1, false, -Math.PI / 2, Math.PI);
    brim.scale(1, 1, 0.9);
    brim.translate(0, 0.04, 0.12);
    parts.push(crown, brim);
  } else if (style === 'sun') {
    const brim = new THREE.CylinderGeometry(0.36, 0.36, 0.022, 18);
    brim.translate(0, 0.1, 0);
    const crown = new THREE.CylinderGeometry(0.17, 0.205, 0.16, 14);
    crown.translate(0, 0.19, 0);
    parts.push(brim, crown);
  } else if (style === 'beanie') {
    const crown = new THREE.SphereGeometry(0.232, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
    crown.translate(0, 0.02, 0);
    const pom = new THREE.SphereGeometry(0.06, 8, 6);
    pom.translate(0, 0.27, 0);
    parts.push(crown, pom);
  } else {
    const band = new THREE.CylinderGeometry(0.2, 0.2, 0.1, 14);
    band.translate(0, 0.15, 0);
    const puff = new THREE.SphereGeometry(0.24, 12, 8);
    puff.scale(1, 0.75, 1);
    puff.translate(0, 0.32, 0);
    parts.push(band, puff);
  }
  return merge(parts);
}

/** Short sleeve (shirt colour). The bare forearm rides on the hand part, which already follows the arm's pose,
 *  so raised arms read as arms instead of coloured sticks at no extra draw calls. */
function armGeo(): THREE.BufferGeometry {
  const shoulder = new THREE.SphereGeometry(0.07, 10, 8);
  const sleeve = new THREE.CylinderGeometry(0.066, 0.06, ARM_LEN * 0.5, 10);
  sleeve.translate(0, -ARM_LEN * 0.25, 0);
  return merge([shoulder, sleeve]);
}

/** Hand + forearm (skin), origin at the hand: the forearm runs back up to the sleeve's cuff. */
function handGeo(): THREE.BufferGeometry {
  const hand = new THREE.SphereGeometry(0.068, 10, 8);
  const fore = new THREE.CylinderGeometry(0.05, 0.045, ARM_LEN * 0.5 + 0.03, 8);
  fore.translate(0, (ARM_LEN * 0.5 + 0.03) / 2, 0);
  return merge([hand, fore]);
}

function legsGeo(seated: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    if (seated) {
      const thigh = new THREE.CylinderGeometry(0.088, 0.08, 0.44, 10);
      thigh.rotateX(Math.PI / 2);
      thigh.translate(sx * 0.1, SEAT_Y + 0.02, 0.2);
      const shin = new THREE.CylinderGeometry(0.075, 0.068, 0.56, 10);
      shin.translate(sx * 0.1, SEAT_Y - 0.26, 0.42);
      const knee = new THREE.SphereGeometry(0.082, 8, 6);
      knee.translate(sx * 0.1, SEAT_Y + 0.01, 0.42);
      parts.push(thigh, shin, knee);
    } else {
      const leg = new THREE.CylinderGeometry(0.09, 0.075, 0.66, 10);
      leg.translate(sx * 0.1, 0.36, 0);
      parts.push(leg);
    }
  }
  return merge(parts);
}

function shoesGeo(seated: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    const shoe = new THREE.SphereGeometry(0.095, 10, 6);
    shoe.scale(1, 0.62, 1.45);
    shoe.translate(sx * 0.1, seated ? SEAT_Y - 0.55 : 0.05, seated ? 0.48 : 0.05);
    parts.push(shoe);
  }
  return merge(parts);
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // mergeGeometries needs matching attribute sets: Lathe/Sphere/Cylinder/Torus/Cone all carry position+normal+uv.
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  for (const p of parts) p.dispose();
  return g;
}

// ---- Pose ---------------------------------------------------------------------------------------------------

interface ArmPose {
  /** Forward raise (negative = in front). */
  ax: number;
  /** Outward raise (positive = away from the body, mirrored per side). */
  az: number;
}

interface PersonState {
  hop: number;
  lean: number;
  turn: number;
  headUp: number;
  headYaw: number;
  armL: ArmPose;
  armR: ArmPose;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Pose for person `i` at time `t` under `mood`. Pure, so instanced crowds and single figures move the same way. */
function poseFor(i: number, t: number, mood: CrowdMood, seated: boolean, out: PersonState): PersonState {
  const ph = hash(i, 11) * Math.PI * 2;
  const habit = Math.floor(hash(i, 12) * 4); // 0 sway, 1 clapper, 2 waver, 3 chatter
  // Idle.
  let lAx = -0.08 + Math.sin(t * 1.3 + ph) * 0.06;
  let lAz = 0.14;
  let rAx = -0.08 + Math.sin(t * 1.3 + ph + 1) * 0.06;
  let rAz = 0.14;
  let headYaw = 0;
  const burst = Math.sin(t * 0.45 + ph) > 0.55 ? 1 : 0;
  if (habit === 1 && burst) {
    const clap = Math.abs(Math.sin(t * 9 + ph)) * 0.32;
    lAx = rAx = -1.25;
    lAz = rAz = -0.3 + clap;
  } else if (habit === 2 && burst) {
    rAx = -0.4;
    rAz = 2.5 + Math.sin(t * 8 + ph) * 0.35;
  } else if (habit === 3) {
    headYaw = Math.sin(t * 0.7 + ph) * 0.5;
  }
  // Mood strength sets how many people react, not how far: each person has a threshold and, past it, goes all in
  // (a half-raised arm reads as a T-pose). The eased mood still sweeps everyone smoothly in and out.
  const react = (level: number, k: number) => Math.max(0, Math.min(1, (level - hash(i, k) * 0.85) / 0.15));
  // Cheer: both arms up in a waving V.
  const c = react(mood.cheer, 14);
  const wave = Math.sin(t * 10 + ph) * 0.32;
  lAx = lerp(lAx, -0.35, c);
  lAz = lerp(lAz, 2.55 + wave, c);
  rAx = lerp(rAx, -0.35, c);
  rAz = lerp(rAz, 2.55 - wave, c);
  // Gasp: hands up beside the cheeks, lean back. The arm has no elbow, so it points up-and-forward (ax) with a small
  // outward roll (az < 0 once raised past horizontal): hands land either side of the face, not across it.
  const g = react(mood.gasp, 15);
  lAx = lerp(lAx, -2.39, g);
  lAz = lerp(lAz, -0.18, g);
  rAx = lerp(rAx, -2.39, g);
  rAz = lerp(rAz, -0.18, g);
  const idleBob = Math.max(0, Math.sin(t * 2.2 + ph)) * 0.02;
  out.hop = idleBob + c * Math.abs(Math.sin(t * 7.2 + ph)) * (seated ? 0.22 : 0.34);
  out.lean = -0.22 * g + Math.sin(t * 1.1 + ph) * 0.03;
  out.turn = Math.sin(t * 0.5 + ph * 2) * 0.12 * (1 - c);
  out.headUp = 0.18 * g + 0.15 * c;
  out.headYaw = headYaw * (1 - c) * (1 - g);
  out.armL.ax = lAx;
  out.armL.az = lAz;
  out.armR.ax = rAx;
  out.armR.az = rAz;
  return out;
}

// ---- Instanced crowd -------------------------------------------------------------------------------------------

interface Part {
  mesh: THREE.InstancedMesh;
  hull: THREE.InstancedMesh | null;
}

export function buildCrowd(mats: MatFactory, seats: readonly CrowdSeat[], seed = 0, outline = 0.028): Crowd {
  const group = new THREE.Group();
  const n = seats.length;
  const looks = seats.map((s, i) => lookFor(seed * 101 + i, s.look));
  const white = mats.toon('#ffffff');
  const faceMat = mats.toon('#1a1020');
  const hullMat = mats.outline(outline);
  const parts: Part[] = [];
  const color = new THREE.Color();

  const makePart = (geo: THREE.BufferGeometry, count: number, mat: THREE.Material, inked: boolean): Part => {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
    mesh.count = count;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    let hull: THREE.InstancedMesh | null = null;
    if (inked) {
      hull = new THREE.InstancedMesh(geo, hullMat, Math.max(1, count));
      hull.name = '__outline';
      hull.instanceMatrix = mesh.instanceMatrix;
      hull.count = count;
      hull.frustumCulled = false;
      group.add(hull);
    }
    const p = { mesh, hull };
    parts.push(p);
    return p;
  };

  const seatedIdx = seats.map((s, i) => (s.seated ? i : -1)).filter((i) => i >= 0);
  const standIdx = seats.map((s, i) => (s.seated ? -1 : i)).filter((i) => i >= 0);
  const torso = makePart(torsoGeo(), n, white, true);
  const head = makePart(headGeo(), n, white, true);
  const face = makePart(faceGeo(), n, faceMat, false);
  const armL = makePart(armGeo(), n, white, true);
  const armR = makePart(armGeo(), n, white, true);
  const hands = makePart(handGeo(), n * 2, white, false);
  const legsSeat = makePart(legsGeo(true), seatedIdx.length, white, true);
  const legsStand = makePart(legsGeo(false), standIdx.length, white, true);
  const shoesSeat = makePart(shoesGeo(true), seatedIdx.length, white, false);
  const shoesStand = makePart(shoesGeo(false), standIdx.length, white, false);
  // Hair/hats: one part per style, each person mapped to a slot (or -1).
  const styleSlots = new Map<string, { part: Part; members: number[] }>();
  const slotOf: Array<Array<{ key: string; slot: number }>> = seats.map(() => []);
  const addStyled = (key: string, i: number) => {
    let e = styleSlots.get(key);
    if (!e) {
      e = { part: null as unknown as Part, members: [] };
      styleSlots.set(key, e);
    }
    slotOf[i]!.push({ key, slot: e.members.length });
    e.members.push(i);
  };
  looks.forEach((lk, i) => {
    // Hats sit on short hair; long/bun/pony still show under a cap.
    if (lk.hairStyle !== 'bald') addStyled(`hair:${lk.hat && lk.hairStyle === 'bun' ? 'short' : lk.hairStyle}`, i);
    if (lk.hat) addStyled(`hat:${lk.hat}`, i);
  });
  for (const [key, e] of styleSlots) {
    const [kind, style] = key.split(':') as ['hair' | 'hat', string];
    const geo = kind === 'hair' ? hairGeo(style as HairStyle)! : hatGeo(style as HatStyle);
    e.part = makePart(geo, e.members.length, white, true);
  }

  // Colours.
  const setCol = (p: Part, slot: number, c: string) => p.mesh.setColorAt(slot, color.set(c));
  looks.forEach((lk, i) => {
    setCol(torso, i, lk.shirt);
    setCol(armL, i, lk.shirt);
    setCol(armR, i, lk.shirt);
    setCol(head, i, lk.skin);
    setCol(hands, i * 2, lk.skin);
    setCol(hands, i * 2 + 1, lk.skin);
    for (const { key, slot } of slotOf[i]!) {
      const e = styleSlots.get(key)!;
      setCol(e.part, slot, key.startsWith('hat') ? lk.hatColor : lk.hair);
    }
  });
  seatedIdx.forEach((i, k) => {
    setCol(legsSeat, k, looks[i]!.pants);
    setCol(shoesSeat, k, looks[i]!.shoe);
  });
  standIdx.forEach((i, k) => {
    setCol(legsStand, k, looks[i]!.pants);
    setCol(shoesStand, k, looks[i]!.shoe);
  });
  for (const p of parts) if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
  const legSlot = seats.map((s, i) => (s.seated ? seatedIdx.indexOf(i) : standIdx.indexOf(i)));

  const body = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  const tmp = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const sc = new THREE.Vector3();
  const state: PersonState = { hop: 0, lean: 0, turn: 0, headUp: 0, headYaw: 0, armL: { ax: 0, az: 0 }, armR: { ax: 0, az: 0 } };
  const mood: CrowdMood = { cheer: 0, gasp: 0 };
  let lastT: number | null = null;

  const local = (x: number, y: number, z: number, rx: number, ry: number, rz: number, order: THREE.EulerOrder = 'XYZ') =>
    tmp.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz, order)), one);

  const update = (t: number, target: CrowdMood = { cheer: 0, gasp: 0 }) => {
    // Ease toward the target mood so reactions ramp in and settle (frame-rate independent).
    const dt = lastT === null ? 1 : Math.max(0, Math.min(0.25, t - lastT));
    lastT = t;
    const kUp = 1 - Math.exp(-dt * 9);
    const kDown = 1 - Math.exp(-dt * 2.5);
    mood.cheer += (target.cheer - mood.cheer) * (target.cheer > mood.cheer ? kUp : kDown);
    mood.gasp += (target.gasp - mood.gasp) * (target.gasp > mood.gasp ? kUp : kDown);
    for (let i = 0; i < n; i++) {
      const s = seats[i]!;
      const lk = looks[i]!;
      // Stagger reactions a touch per person so the crowd ripples instead of moving as one.
      const delay = hash(i, 13) * 0.35;
      poseFor(i, t - delay, mood, Boolean(s.seated), state);
      body.compose(
        v.set(s.x, s.y + state.hop, s.z),
        q.setFromEuler(e.set(state.lean - (s.leanBack ?? 0), (s.yaw ?? 0) + state.turn, 0, 'YXZ')),
        sc.setScalar(lk.scale),
      );
      torso.mesh.setMatrixAt(i, body);
      const ls = legSlot[i]!;
      (s.seated ? legsSeat : legsStand).mesh.setMatrixAt(ls, body);
      (s.seated ? shoesSeat : shoesStand).mesh.setMatrixAt(ls, body);
      m.multiplyMatrices(body, local(0, HEAD_Y, 0, -(s.lookUp ?? 0) - state.headUp, state.headYaw, 0, 'YXZ'));
      head.mesh.setMatrixAt(i, m);
      face.mesh.setMatrixAt(i, m);
      for (const { key, slot } of slotOf[i]!) styleSlots.get(key)!.part.mesh.setMatrixAt(slot, m);
      for (const side of [-1, 1] as const) {
        const a = side < 0 ? state.armL : state.armR;
        m.multiplyMatrices(body, local(side * SHOULDER_X, SHOULDER_Y, 0, a.ax, 0, side * a.az, 'ZXY'));
        (side < 0 ? armL : armR).mesh.setMatrixAt(i, m);
        m.multiply(local(0, -ARM_LEN - 0.03, 0, 0, 0, 0));
        hands.mesh.setMatrixAt(i * 2 + (side < 0 ? 0 : 1), m);
      }
    }
    for (const p of parts) p.mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);

  return {
    group,
    update,
    dispose() {
      for (const p of parts) {
        p.mesh.geometry.dispose();
        p.mesh.dispose();
        p.hull?.dispose();
      }
    },
  };
}

// ---- Single person ---------------------------------------------------------------------------------------------

/** One person as plain meshes (origin at the feet, facing +Z), with a head group and shoulder pivots to animate. */
export function buildPerson(mats: MatFactory, look: PersonLook, opts: { seated?: boolean } = {}): Person {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(look.scale);
  root.add(body);
  body.add(new THREE.Mesh(torsoGeo(), mats.toon(look.shirt)));
  body.add(new THREE.Mesh(legsGeo(Boolean(opts.seated)), mats.toon(look.pants)));
  body.add(new THREE.Mesh(shoesGeo(Boolean(opts.seated)), mats.toon(look.shoe)));
  const head = new THREE.Group();
  head.position.y = HEAD_Y;
  head.add(new THREE.Mesh(headGeo(), mats.toon(look.skin)));
  head.add(new THREE.Mesh(faceGeo(), mats.toon('#1a1020')));
  const hair = hairGeo(look.hat && look.hairStyle === 'bun' ? 'short' : look.hairStyle);
  if (hair) head.add(new THREE.Mesh(hair, mats.toon(look.hair)));
  if (look.hat) head.add(new THREE.Mesh(hatGeo(look.hat), mats.toon(look.hatColor)));
  body.add(head);
  const arm = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * SHOULDER_X, SHOULDER_Y, 0);
    pivot.rotation.order = 'ZXY';
    pivot.rotation.z = side * 0.14;
    pivot.add(new THREE.Mesh(armGeo(), mats.toon(look.shirt)));
    const hand = new THREE.Mesh(handGeo(), mats.toon(look.skin));
    hand.position.y = -ARM_LEN - 0.03;
    pivot.add(hand);
    body.add(pivot);
    return pivot;
  };
  return { root, head, armL: arm(-1), armR: arm(1) };
}

/** Raise a single person's arms: `ax` forward (negative = in front), `az` outward (mirrored per side). */
export function setArms(p: Person, l: ArmPose, r: ArmPose = l): void {
  p.armL.rotation.set(l.ax, 0, -l.az, 'ZXY');
  p.armR.rotation.set(r.ax, 0, r.az, 'ZXY');
}
