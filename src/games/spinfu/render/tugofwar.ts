// Rope Tug-of-War (`rope_tug`) diorama: a county-fair mud pit with you on the left pulling left and a rival
// cyclist on the right pulling right. Both bikes and the rope shift together with the sim's `tugPos`; whoever
// loses a round slides rear-first into the mud. The rival telegraphs heaves with a "!" and leans hard into them.
import * as THREE from 'three';
import { TUG_PIT_HALF, TUG_RIDER_HOME_X, TUG_RIVAL_HOME_X, TUG_TRAVEL } from '../sim/roster';
import type { EnemyId } from '../sim/types';
import { addToonOutlines, buildEnemyMesh, disposeObject, type MatFactory } from './models';

const LANE_Z = 1.45;
const ROPE_SEGS = 14;
/** Rope ties to each bike just behind the saddle (bike-local, toward the rear). */
const HITCH_BACK = 0.78;
const HITCH_Y = 0.95;
const RESET_S = 2.8;
/** Pool half-extents (x along the rope, z across) and the mud surface height inside the bank. */
const PIT_RX = TUG_PIT_HALF + 0.15;
const PIT_RZ = 1.9;
const MUD_Y = 0.17;
/** How deep the loser sits: rider root and foe line drop this far, so everything under MUD_Y is in the mud. */
const RIDER_SINK = 0.78;
const FOE_SINK = 0.5;
const RIPPLES = 4;
const DROPS = 16;
const GRAV = 9.8;
/** Foe lines trail back diagonally (away from the pit and into the scene) so a long conga stays in frame. */
const LINE_DIR = new THREE.Vector3(0.55, 0, -0.84);

export interface TugRig {
  root: THREE.Group;
  /** World position for the rider rig root, refreshed every update. */
  riderAnchor: THREE.Vector3;
  /** Rider rig tilt about Z (lean into the pull / topple into the mud). */
  readonly riderTilt: number;
  update(opts: {
    active: boolean;
    t: number;
    pos: number;
    heave: 0 | 1 | 2;
    splash: 'rival' | 'rider' | null;
    resetS: number;
    riderForce: number;
    rivalForce: number;
    rivalAngle: number;
    tension: number;
    foe: number;
  }): void;
  dispose(): void;
}

/** Where the loser slides to inside the pit as the reset plays out (0 → 1 over the first second). */
function sink(resetS: number): number {
  const u = Math.max(0, Math.min(1, (RESET_S - resetS) / 0.9));
  return 1 - (1 - u) * (1 - u);
}

export function buildTugRig(mats: MatFactory): TugRig {
  const root = new THREE.Group();
  root.position.set(0, 0, LANE_Z);
  root.visible = false;

  // --- Mud pit -------------------------------------------------------------------------------------------
  // A wet pool sunk inside a raised muddy bank: anything lower than the pool surface is hidden by it, so a loser
  // dropped below MUD_Y reads as waist-deep in the mud rather than parked on a disc.
  const pit = new THREE.Group();
  const mudMat = mats.toon('#5c3a21');
  const mudHi = mats.toon('#7a5030');
  const bankMat = mats.toon('#6e4527');
  const pool = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.1, 36), mudMat);
  pool.scale.set(PIT_RX, 1, PIT_RZ);
  pool.position.y = MUD_Y - 0.05;
  pit.add(pool);
  const bank = new THREE.Mesh(new THREE.TorusGeometry(1, 0.17, 8, 40), bankMat);
  bank.rotation.x = Math.PI / 2;
  bank.scale.set(PIT_RX + 0.08, PIT_RZ + 0.08, 1.15);
  bank.position.y = MUD_Y - 0.02;
  pit.add(bank);
  // Soft mud dollops slumped on the bank (rounded, not rocks), lighter where they catch the sun.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (i % 3) * 0.11;
    const r = 0.16 + (i % 3) * 0.05;
    const lump = new THREE.Mesh(new THREE.SphereGeometry(r, 9, 6), i % 3 === 0 ? mudHi : bankMat);
    lump.position.set(Math.cos(a) * (PIT_RX + 0.12), MUD_Y + 0.08, Math.sin(a) * (PIT_RZ + 0.12));
    lump.scale.set(1.5, 0.55, 1.2);
    lump.rotation.y = -a;
    pit.add(lump);
  }
  // Wet sheen: glossy streaks lying on the pool, plus pinprick glints.
  const sheenMat = mats.toon('#a06a3c', { emissive: '#4a2c15', emissiveIntensity: 0.35 });
  const glintMat = mats.toon('#f1d2a6', { emissive: '#f1d2a6', emissiveIntensity: 0.5 });
  for (const [x, z, sx, sz, rot] of [[-0.35, -0.55, 0.55, 0.13, 0.3], [0.45, 0.35, 0.42, 0.1, -0.2], [-0.1, 0.95, 0.3, 0.08, 0.1]] as const) {
    const streak = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.01, 18), sheenMat);
    streak.scale.set(sx, 1, sz);
    streak.rotation.y = rot;
    streak.position.set(x, MUD_Y + 0.005, z);
    pit.add(streak);
  }
  for (const [x, z] of [[-0.62, -0.6], [0.2, 0.32], [0.62, 0.36], [-0.2, 0.98]] as const) {
    const glint = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 8), glintMat);
    glint.scale.set(1.6, 1, 1);
    glint.position.set(x, MUD_Y + 0.01, z);
    pit.add(glint);
  }
  const bubbles: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), mudHi);
    b.position.set(-0.85 + i * 0.34, MUD_Y, -1.0 + ((i * 7) % 5) * 0.45);
    pit.add(b);
    bubbles.push(b);
  }
  // Grass tufts where the bank meets the lawn.
  const tuftMat = mats.toon('#4fae46');
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3;
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 4), tuftMat);
    tuft.position.set(Math.cos(a) * (PIT_RX + 0.42), 0.15, Math.sin(a) * (PIT_RZ + 0.38));
    tuft.rotation.z = Math.cos(a) * 0.35;
    pit.add(tuft);
  }
  // Pit-edge marker flags (cross this and you're in).
  for (const sx of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.5, 6), mats.toon('#f7f2e6'));
    pole.position.set(sx * (TUG_PIT_HALF + 0.1), 0.75, -1.9);
    pit.add(pole);
    const pennant = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 3), mats.toon(sx < 0 ? '#2d8bff' : '#ff3b5c'));
    pennant.rotation.z = -Math.PI / 2;
    pennant.position.set(sx * (TUG_PIT_HALF + 0.1) + 0.25, 1.32, -1.9);
    pit.add(pennant);
  }
  root.add(pit);

  // --- Splash: ripples (always gently, big on a splashdown), a mud crown and flying droplets ---------------
  // Ripple rings own cloned materials so each can fade on its own (disposed in dispose()).
  const ownMats: THREE.Material[] = [];
  const ripples: { mesh: THREE.Mesh; mat: THREE.MeshToonMaterial }[] = [];
  const rippleGeo = new THREE.RingGeometry(0.86, 1, 32);
  rippleGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < RIPPLES; i++) {
    const mat = mats.toon('#b07a48', { transparent: true, opacity: 0.8 }).clone();
    mat.depthWrite = false;
    ownMats.push(mat);
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.renderOrder = 2;
    pit.add(mesh);
    ripples.push({ mesh, mat });
  }
  const crownMat = mats.toon('#6a4326', { side: THREE.DoubleSide });
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.55, 1, 18, 1, true), crownMat);
  crown.visible = false;
  root.add(crown);
  const crownLip: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), crownMat);
    d.visible = false;
    root.add(d);
    crownLip.push(d);
  }
  const drops: THREE.Mesh[] = [];
  for (let i = 0; i < DROPS; i++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.1 + (i % 3) * 0.035, 8, 6), i % 2 ? mudMat : mudHi);
    d.scale.set(1, 1.35, 1);
    d.visible = false;
    root.add(d);
    drops.push(d);
  }
  // Mud coat on the rider after a dunking (world offsets from the rider root, rotated with its tilt), shaken off
  // before the next round.
  const riderMud = new THREE.Group();
  const riderBlobs: { mesh: THREE.Mesh; x: number; y: number; z: number; drip: number }[] = [];
  for (const [x, y, z, r, drip] of [
    [0.05, 2.72, 0.12, 0.2, 0], [-0.25, 2.5, 0.28, 0.14, 0.18], [0.3, 2.45, 0.25, 0.12, 0.22],
    [-0.1, 1.95, 0.32, 0.18, 0.3], [0.28, 1.7, 0.3, 0.14, 0.26], [-0.4, 1.55, 0.25, 0.13, 0.2], [0.55, 1.15, 0.35, 0.16, 0],
  ] as const) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mudMat);
    mesh.scale.set(1.25, 0.8, 0.9);
    riderMud.add(mesh);
    riderBlobs.push({ mesh, x, y, z, drip });
  }
  riderMud.visible = false;
  root.add(riderMud);

  // --- Foes: an escalating card of game enemies hauling on the far end (all face +X, away from the pit) ------
  // 0 rubber-duck conga (bandana rival ducks), 1 piggy-bank tug team, 2 Duckzilla, 3 golden Duckzilla.
  interface Foe {
    group: THREE.Group;
    members: THREE.Group[];
    /** Rope hitch (foe-local, toward the pit). */
    hitchX: number;
    hitchY: number;
    /** How far back each member sits along the line. */
    spacing: number;
    /** Lean scale (big foes rock less). */
    sway: number;
  }
  const foes: Foe[] = [];
  const makeFoe = (kind: EnemyId, count: number, spacing: number, scale: number, golden: boolean, hitchY: number, sway: number): Foe => {
    const group = new THREE.Group();
    const members: THREE.Group[] = [];
    for (let i = 0; i < count; i++) {
      const m = buildEnemyMesh(kind, i, mats, golden, kind === 'ducks' ? 'rival' : 'player');
      const halo = m.getObjectByName('goldHalo');
      if (halo) halo.visible = false;
      const shadow = m.getObjectByName('shadow');
      if (shadow) shadow.visible = false;
      m.rotation.y = Math.PI / 2;
      m.scale.setScalar(scale);
      m.position.copy(LINE_DIR).multiplyScalar(i * spacing);
      group.add(m);
      members.push(m);
    }
    // The rope carries on down the line so every member visibly has hold of it.
    if (count > 1) {
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, (count - 1) * spacing + 0.4, 6), ropeMatFoe);
      tail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), LINE_DIR);
      tail.position.copy(LINE_DIR).multiplyScalar(((count - 1) * spacing) / 2);
      tail.position.y = hitchY;
      group.add(tail);
    }
    group.visible = false;
    root.add(group);
    return { group, members, hitchX: -0.45 * scale, hitchY, spacing, sway };
  };
  const ropeMatFoe = mats.toon('#c8a063');
  foes.push(makeFoe('ducks', 5, 0.95, 1, false, 0.62, 1));
  foes.push(makeFoe('piggy_banks', 3, 1.35, 1.05, false, 0.7, 0.8));
  foes.push(makeFoe('duckzilla', 1, 0, 0.85, false, 1.2, 0.45));
  foes.push(makeFoe('duckzilla', 1, 0, 0.95, true, 1.3, 0.4));
  // Mud coat for the foe sitting in the pit.
  const foeMud = new THREE.Group();
  for (const [x, y, z, r] of [[0, 0.35, 0.3, 0.28], [0.5, 0.6, -0.3, 0.24], [-0.3, 0.9, 0.1, 0.2], [0.9, 0.3, 0.2, 0.26], [0.3, 1.2, -0.1, 0.18]] as const) {
    const blob = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mudMat);
    blob.scale.set(1.3, 0.7, 1.1);
    blob.position.set(x, y, z);
    foeMud.add(blob);
  }
  foeMud.visible = false;
  root.add(foeMud);
  // Heave telegraph: a big red "!" over the foe.
  const alert = new THREE.Group();
  const bang = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), mats.toon('#ff3b5c', { emissive: '#ff1f4b', emissiveIntensity: 0.6 }));
  bang.position.y = 0.2;
  alert.add(bang);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), mats.toon('#ff3b5c', { emissive: '#ff1f4b', emissiveIntensity: 0.6 }));
  dot.position.y = -0.18;
  alert.add(dot);
  alert.visible = false;
  root.add(alert);

  // --- Rope (segmented so it can sag and twang) + the red center ribbon --------------------------------
  const ropeMat = mats.toon('#c8a063');
  const segs: THREE.Mesh[] = [];
  const segGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
  for (let i = 0; i < ROPE_SEGS; i++) {
    const m = new THREE.Mesh(segGeo, ropeMat);
    root.add(m);
    segs.push(m);
  }
  const ribbon = new THREE.Group();
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), mats.toon('#ff3b5c'));
  ribbon.add(knot);
  for (const sz of [-1, 1]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.04), mats.toon('#ff3b5c'));
    tail.position.set(0, -0.22, sz * 0.06);
    tail.rotation.x = sz * 0.25;
    ribbon.add(tail);
  }
  root.add(ribbon);

  addToonOutlines(pit, mats, 0.03);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) m.castShadow = true;
  });

  const riderAnchor = new THREE.Vector3(TUG_RIDER_HOME_X, 0.14, LANE_Z);
  let riderTilt = 0;
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const upY = new THREE.Vector3(0, 1, 0);

  /** Splash crown, droplets, ripples and the rider's mud coat, all a pure function of time since the splash. */
  const updateSplash = (t: number, splash: 'rival' | 'rider' | null, resetS: number, riderX: number, riderY: number): void => {
    const e = splash ? RESET_S - resetS : -1;
    const sx = splash === 'rider' ? -TUG_PIT_HALF * 0.35 : TUG_PIT_HALF * 0.35;
    // Crown: a ring of mud thrown up around the landing spot, rising then slumping back in.
    const cu = e / 0.6;
    crown.visible = e >= 0 && cu < 1;
    const lipOn = crown.visible;
    if (crown.visible) {
      const rad = 0.45 + 0.85 * cu;
      const h = Math.max(0.02, Math.sin(cu * Math.PI) * 0.95);
      crown.scale.set(rad, h, rad * 1.1);
      crown.position.set(sx, MUD_Y + h / 2 - 0.02, 0);
      for (let i = 0; i < crownLip.length; i++) {
        const a = (i / crownLip.length) * Math.PI * 2 + 0.2;
        crownLip[i]!.position.set(sx + Math.cos(a) * rad, MUD_Y + h + 0.06, Math.sin(a) * rad * 1.1);
        crownLip[i]!.scale.setScalar(1 - cu * 0.5);
      }
    }
    for (const d of crownLip) d.visible = lipOn;
    // Droplets: ballistic arcs out of the crown; each vanishes once it lands.
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i]!;
      const a = (i / drops.length) * Math.PI * 2 + i * 0.37;
      const hs = 1.1 + (i % 4) * 0.5;
      const vy = 3.4 + (i % 5) * 0.55;
      const te = e - (i % 3) * 0.04;
      const y = MUD_Y + vy * te - 0.5 * GRAV * te * te;
      d.visible = te > 0 && y > 0.04;
      if (d.visible) {
        d.position.set(sx + Math.cos(a) * hs * te, y, Math.sin(a) * hs * te * 0.8);
        d.rotation.z = Math.atan2(vy - GRAV * te, hs) - Math.PI / 2;
      }
    }
    // Ripples: big rings racing out from a splashdown, otherwise a lazy ring now and then from a mud bubble.
    for (let i = 0; i < ripples.length; i++) {
      const r = ripples[i]!;
      let ph: number;
      let cx: number;
      let cz: number;
      let reach: number;
      if (e >= 0) {
        ph = e * 0.75 - i * 0.16;
        cx = sx;
        cz = 0;
        reach = 1.15;
      } else {
        ph = (t * 0.22 + i / ripples.length) % 1;
        cx = -0.6 + i * 0.4;
        cz = -0.8 + ((i * 5) % 4) * 0.5;
        reach = 0.45;
      }
      r.mesh.visible = ph > 0 && ph < 1;
      if (!r.mesh.visible) continue;
      const rad = 0.12 + ph * reach;
      r.mesh.scale.set(rad, 1, rad * 1.1);
      r.mesh.position.set(cx, MUD_Y + 0.012, cz);
      r.mat.opacity = (e >= 0 ? 0.9 : 0.5) * (1 - ph);
    }
    // Rider's mud coat: blobs on helmet, shoulders and jersey that slide down a touch, then fly off in the shake.
    const coat = splash === 'rider' && e > 0.3;
    const fade = coat ? Math.max(0, 1 - Math.max(0, e - 1.85) / 0.35) : 0;
    riderMud.visible = coat && fade > 0.02;
    if (riderMud.visible) {
      const c = Math.cos(riderTilt);
      const sn = Math.sin(riderTilt);
      const slide = Math.min(1, (e - 0.3) / 1.2);
      for (const b of riderBlobs) {
        const ly = b.y - b.drip * slide;
        const fling = (1 - fade) * 0.9;
        b.mesh.position.set(riderX + b.x * c - ly * sn + Math.sign(b.x || 1) * fling, riderY + b.x * sn + ly * c + fling * 0.4, b.z);
        b.mesh.scale.set(1.25 * fade, (0.8 + slide * b.drip) * fade, 0.9 * fade);
      }
    }
  };

  return {
    root,
    riderAnchor,
    get riderTilt() {
      return riderTilt;
    },
    update({ active, t, pos, heave, splash, resetS, riderForce, rivalForce, rivalAngle, tension, foe }) {
      root.visible = active;
      if (!active) return;
      const shift = pos * TUG_TRAVEL;
      let riderX = TUG_RIDER_HOME_X + shift;
      let rivalX = TUG_RIVAL_HOME_X + shift;
      let riderY = 0.14;
      let rivalY = 0;
      riderTilt = Math.min(0.22, riderForce * 0.1);
      // Loser slides rear-first into the pit, sits in the mud, then is back on the line for the next round.
      if (splash === 'rival') {
        const k = sink(resetS);
        rivalX = rivalX + (TUG_PIT_HALF * 0.35 - rivalX) * k;
        rivalY = -FOE_SINK * (foe >= 2 ? 1.6 : 1) * k + Math.sin(t * 3.1) * 0.03 * k;
      } else if (splash === 'rider') {
        // Rear-first, down to the waist, bobbing; then a wet-dog shake flings the mud off before the next round.
        const k = sink(resetS);
        const e = RESET_S - resetS;
        const shake = Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (e - 1.6) / 0.6))));
        riderX = riderX + (-TUG_PIT_HALF * 0.35 - riderX) * k;
        riderY = 0.14 - RIDER_SINK * k + Math.sin(t * 3.4) * 0.035 * k;
        riderTilt = -0.32 * k + Math.sin(t * 9) * 0.03 * k + Math.sin(t * 34) * 0.11 * shake;
      }
      riderAnchor.set(riderX, riderY, LANE_Z);
      const f = foes[Math.max(0, Math.min(foes.length - 1, Math.round(foe)))]!;
      for (const other of foes) other.group.visible = other === f;
      f.group.position.set(rivalX, rivalY, 0);
      const inMud = splash === 'rival';
      // Members waddle/brace in a staggered rhythm; heave = everybody throws their weight back at once.
      for (let i = 0; i < f.members.length; i++) {
        const m = f.members[i]!;
        const ph = rivalAngle + i * 1.3;
        const brace = heave === 2 ? -0.42 : heave === 1 ? 0.18 : -0.12 - Math.min(0.15, rivalForce * 0.08);
        if (inMud) {
          // Pile-up: tumble over each other in the mud.
          const k = sink(resetS);
          m.rotation.set(Math.sin(i * 2.1) * 0.6 * k, Math.PI / 2 + Math.sin(i * 1.7) * 0.8 * k, 0.9 * k + Math.sin(t * 7 + i) * 0.08 * k);
          m.position.y = 0.05 * Math.sin(t * 5 + i) * k;
          m.position.copy(LINE_DIR).multiplyScalar(i * f.spacing * (1 - 0.6 * k));
          m.position.y = 0.05 * Math.sin(t * 5 + i) * k;
        } else {
          m.rotation.set(0, Math.PI / 2, (brace + Math.sin(ph) * 0.06) * f.sway);
          m.position.y = Math.max(0, Math.sin(ph * 2)) * 0.06 * f.sway;
          m.position.copy(LINE_DIR).multiplyScalar(i * f.spacing);
          m.position.y = Math.max(0, Math.sin(ph * 2)) * 0.06 * f.sway;
        }
      }
      foeMud.visible = inMud && resetS < RESET_S - 0.4;
      foeMud.position.set(rivalX, Math.max(rivalY, MUD_Y - 0.3), 0);
      foeMud.scale.setScalar(foe >= 2 ? 1.6 : 1);
      alert.visible = heave === 1;
      alert.position.set(rivalX, foe >= 2 ? 3.6 : 1.9, 0);
      if (alert.visible) alert.scale.setScalar(1 + Math.sin(t * 16) * 0.12);

      // Rope between the two hitches: rider faces -X (rear toward +X), rival faces +X (rear toward -X).
      pA.set(riderX + HITCH_BACK * Math.cos(riderTilt), riderY + HITCH_Y, 0);
      pB.set(rivalX + f.hitchX, rivalY + f.hitchY, 0);
      const slack = splash ? 0.55 : Math.max(0.03, 0.32 - tension * 0.3);
      const twang = heave === 2 ? Math.sin(t * 38) * 0.05 : 0;
      const pointAt = (u: number, out: THREE.Vector3): THREE.Vector3 =>
        out.set(
          pA.x + (pB.x - pA.x) * u,
          pA.y + (pB.y - pA.y) * u - Math.sin(u * Math.PI) * slack + Math.sin(u * Math.PI * 3) * twang,
          0,
        );
      for (let i = 0; i < ROPE_SEGS; i++) {
        pointAt(i / ROPE_SEGS, p0);
        pointAt((i + 1) / ROPE_SEGS, p1);
        dir.subVectors(p1, p0);
        const len = dir.length();
        const m = segs[i]!;
        m.position.copy(p0).addScaledVector(dir, 0.5);
        m.scale.set(1, len + 0.02, 1);
        m.quaternion.setFromUnitVectors(upY, dir.normalize());
      }
      // Ribbon marks the rope's middle; it sits over the pit centre when nobody is winning.
      const midU = Math.max(0, Math.min(1, (shift - pA.x) / Math.max(0.1, pB.x - pA.x)));
      pointAt(midU, p0);
      ribbon.position.copy(p0);
      ribbon.rotation.z = Math.sin(t * 5) * 0.15;

      updateSplash(t, splash, resetS, riderX, riderY);
      for (let i = 0; i < bubbles.length; i++) {
        const ph = (t * 0.7 + i * 0.37) % 1;
        bubbles[i]!.scale.setScalar(ph < 0.85 ? ph : 0.01);
      }
    },
    dispose() {
      disposeObject(root, false);
      segGeo.dispose();
      for (const m of ownMats) m.dispose();
    },
  };
}
