// Extra set dressing for the widescreen linear stages: the props, wall detail and ambient movers that make
// each backdrop read as a lived-in toybox diorama. Called from buildLinearScenery before the outline pass,
// so everything here gets the same cel ink. Crowds of small props are merged per material (PropBatch) to
// keep draw calls flat on iPad; distant pieces skip shadow casting (userData.noShadow).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LocaleId } from '../sim/types';
import type { MatFactory } from './models';

export interface BackdropParts {
  group: THREE.Group;
  spinParts: THREE.Object3D[];
  swayParts: Array<{ obj: THREE.Object3D; phase: number }>;
  hopParts: Array<{ obj: THREE.Object3D; baseY: number; phase: number }>;
}

const tmpMat = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();

/** Collects transformed primitives and merges them into a single mesh (one draw call per material). */
export class PropBatch {
  private parts: THREE.BufferGeometry[] = [];

  /** Adds `geo` (consumed and disposed) at the given transform. */
  add(geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): this {
    tmpEuler.set(rx, ry, rz);
    tmpQuat.setFromEuler(tmpEuler);
    tmpPos.set(x, y, z);
    tmpScale.set(sx, sy, sz);
    tmpMat.compose(tmpPos, tmpQuat, tmpScale);
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    g.applyMatrix4(tmpMat);
    this.parts.push(g);
    return this;
  }

  get size(): number {
    return this.parts.length;
  }

  build(mat: THREE.Material, name = ''): THREE.Mesh {
    const merged = this.parts.length > 0 ? mergeGeometries(this.parts, false) : null;
    for (const p of this.parts) p.dispose();
    this.parts = [];
    const mesh = new THREE.Mesh(merged ?? new THREE.BufferGeometry(), mat);
    if (name) mesh.name = name;
    return mesh;
  }
}

/** Deterministic hash in [0, 1) so dressing is identical every visit (no Math.random in art). */
function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function farMesh(mesh: THREE.Mesh): THREE.Mesh {
  mesh.userData.noShadow = true;
  return mesh;
}

/** Hands on a clock face that sweep with the stage's spin rhythm. */
function addWallClock(p: BackdropParts, mats: MatFactory, x: number, y: number, z: number, r: number): void {
  const face = new THREE.Mesh(new THREE.CircleGeometry(r, 24), mats.toon('#ffffff', { tex: 'clockFace' }));
  face.position.set(x, y, z);
  p.group.add(face);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.12, 8, 24), mats.toon('#ff3b7d', { gloss: 0.5 }));
  rim.position.set(x, y, z);
  p.group.add(rim);
  const hands = new THREE.Group();
  hands.position.set(x, y, z + 0.04);
  const minute = new THREE.Mesh(new THREE.BoxGeometry(r * 0.08, r * 0.8, 0.03), mats.toon('#1c0f30'));
  minute.position.y = r * 0.36;
  minute.name = 'noInk';
  hands.add(minute);
  const hour = new THREE.Mesh(new THREE.BoxGeometry(r * 0.12, r * 0.5, 0.03), mats.toon('#1c0f30'));
  hour.position.y = -r * 0.2;
  hour.rotation.z = 0.4;
  hour.name = 'noInk';
  hands.add(hour);
  p.group.add(hands);
  p.spinParts.push(hands);
}

/** A potted plant whose leaf cluster sways. */
function addPottedPlant(p: BackdropParts, mats: MatFactory, x: number, z: number, s: number, phase: number): void {
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.5 * s, 0.38 * s, 0.8 * s, 12), mats.toon('#ff7a45'));
  pot.position.set(x, 0.4 * s, z);
  p.group.add(pot);
  const leaves = new THREE.Group();
  leaves.position.set(x, 0.75 * s, z);
  const leafMat = mats.toon('#2de2a6');
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.2 * s, 1.5 * s, 6), leafMat);
    leaf.position.set(Math.cos(a) * 0.22 * s, 0.7 * s, Math.sin(a) * 0.22 * s);
    leaf.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
    leaves.add(leaf);
  }
  p.group.add(leaves);
  p.swayParts.push({ obj: leaves, phase });
}

/** A string of glowing bulbs hanging in a shallow catenary between two x positions. */
function addBulbString(
  p: BackdropParts,
  mats: MatFactory,
  x0: number,
  x1: number,
  y: number,
  z: number,
  sag: number,
  count: number,
  colors: readonly string[],
): void {
  const wire = new PropBatch();
  const bulbs = colors.map(() => new PropBatch());
  const segs = count;
  for (let i = 0; i < segs; i++) {
    const u0 = i / segs;
    const u1 = (i + 1) / segs;
    const xa = x0 + (x1 - x0) * u0;
    const xb = x0 + (x1 - x0) * u1;
    const ya = y - Math.sin(u0 * Math.PI) * sag;
    const yb = y - Math.sin(u1 * Math.PI) * sag;
    const len = Math.hypot(xb - xa, yb - ya);
    wire.add(new THREE.CylinderGeometry(0.025, 0.025, len, 4), (xa + xb) / 2, (ya + yb) / 2, z, 0, 0, Math.atan2(xb - xa, -(yb - ya)) + Math.PI);
    const um = (u0 + u1) / 2;
    bulbs[i % colors.length]!.add(new THREE.SphereGeometry(0.14, 8, 6), x0 + (x1 - x0) * um, y - Math.sin(um * Math.PI) * sag - 0.16, z, 0, 0, 0, 1, 1.25, 1);
  }
  const wireMesh = wire.build(mats.toon('#2a1530'), 'noInk');
  p.group.add(wireMesh);
  colors.forEach((c, i) => {
    if (bulbs[i]!.size > 0) p.group.add(bulbs[i]!.build(mats.toon(c, { emissive: c, emissiveIntensity: 0.85 }), 'noInk'));
  });
}

/** Triangle pennant bunting between two points; each flag group sways. */
function addBunting(p: BackdropParts, mats: MatFactory, x0: number, x1: number, y: number, z: number, count: number, colors: readonly string[]): void {
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count;
    const flag = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.85, 3), mats.toon(colors[i % colors.length]!));
    flag.rotation.z = Math.PI;
    flag.scale.z = 0.25;
    flag.position.set(x0 + (x1 - x0) * u, y - Math.sin(u * Math.PI) * 0.7 - 0.4, z);
    p.group.add(flag);
    p.swayParts.push({ obj: flag, phase: i * 0.8 });
  }
}

/** Dress one linear-stage backdrop. Locales without extra dressing are left untouched. */
export function dressLinearBackdrop(locale: LocaleId, mats: MatFactory, p: BackdropParts): void {
  const { group } = p;
  switch (locale) {
    case 'office': {
      // Ribbon windows looking out on a pale city, with mullions; a wall clock and a motivational poster.
      for (const wx of [-10.6, 10.6]) {
        const glass = new THREE.Mesh(
          new THREE.BoxGeometry(4.2, 1.7, 0.1),
          mats.toon('#bfe9ff', { emissive: '#8fd6ff', emissiveIntensity: 0.35, gloss: 0.6 }),
        );
        glass.position.set(wx, 3.7, -7.45);
        group.add(glass);
        const frame = new PropBatch();
        frame.add(new THREE.BoxGeometry(4.4, 0.16, 0.18), wx, 4.6, -7.4);
        frame.add(new THREE.BoxGeometry(4.4, 0.16, 0.18), wx, 2.8, -7.4);
        for (const mx of [-2.15, -0.7, 0.7, 2.15]) frame.add(new THREE.BoxGeometry(0.14, 1.8, 0.18), wx + mx, 3.7, -7.4);
        group.add(frame.build(mats.toon('#3b4e73')));
        // City silhouettes painted across the glass.
        const city = new PropBatch();
        for (let i = 0; i < 6; i++) {
          const h = 0.35 + hash01(i + wx) * 0.9;
          city.add(new THREE.BoxGeometry(0.55, h, 0.02), wx - 1.6 + i * 0.64, 2.9 + h / 2, -7.38);
        }
        const cityMesh = city.build(mats.toon('#8fb3d9'), 'noInk');
        group.add(cityMesh);
      }
      addWallClock(p, mats, -5.9, 4.0, -7.45, 0.55);
      const poster = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.9, 0.06), mats.toon('#ffd836'));
      poster.position.set(5.3, 3.9, -7.46);
      group.add(poster);
      const posterArt = new PropBatch();
      posterArt.add(new THREE.ConeGeometry(0.45, 0.8, 3), 5.3, 4.05, -7.42, 0, 0, 0, 1, 1, 0.1);
      posterArt.add(new THREE.BoxGeometry(1.1, 0.14, 0.02), 5.3, 3.25, -7.42);
      group.add(posterArt.build(mats.toon('#5c428a'), 'noInk'));
      // Desk clutter at every cubicle: keyboard, mug, paper stacks and a sticky-note rainbow on the monitor.
      const keyboards = new PropBatch();
      const mugs = new PropBatch();
      const papers = new PropBatch();
      const notes = new PropBatch();
      for (const cx of [-9.2, -3.4, 2.4, 8.2]) {
        keyboards.add(new THREE.BoxGeometry(1.0, 0.07, 0.36), cx, 1.09, -5.45, -0.12);
        mugs.add(new THREE.CylinderGeometry(0.13, 0.11, 0.26, 10), cx + 1.15, 1.18, -5.55);
        for (let k = 0; k < 3; k++) papers.add(new THREE.BoxGeometry(0.62, 0.09, 0.44), cx - 1.15, 1.1 + k * 0.1, -6.2, 0, (k - 1) * 0.12);
        notes.add(new THREE.BoxGeometry(0.2, 0.2, 0.02), cx + 0.5, 1.97, -5.6, 0, 0, 0.15);
      }
      group.add(keyboards.build(mats.toon('#3b4e73')));
      group.add(mugs.build(mats.toon('#ff3b7d', { gloss: 0.5 })));
      group.add(papers.build(mats.toon('#ffffff')));
      group.add(notes.build(mats.toon('#ffd836'), 'noInk'));
      // Tall filing cabinet and two office ferns.
      const cabinet = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.7, 1.05), mats.toon('#8a9bb8'));
      cabinet.position.set(12.9, 1.35, -5.7);
      group.add(cabinet);
      const pulls = new PropBatch();
      for (let d = 0; d < 4; d++) pulls.add(new THREE.BoxGeometry(0.42, 0.08, 0.1), 12.9, 0.45 + d * 0.62, -5.13);
      group.add(pulls.build(mats.toon('#e8f2ff', { gloss: 0.8 }), 'noInk'));
      addPottedPlant(p, mats, 11.5, -5.5, 1.1, 0.4);
      addPottedPlant(p, mats, -14.2, -6.0, 0.9, 2.1);
      break;
    }

    case 'kitchen': {
      // Two-tone subway-tile backsplash, open shelf of spice jars, knife strip, herbs and a range hood.
      const tileA = new PropBatch();
      const tileB = new PropBatch();
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 40; col++) {
          const x = -17.55 + col * 0.9 + (row % 2) * 0.45;
          if (x > 17.6) continue;
          ((row + col) % 5 === 0 ? tileB : tileA).add(new THREE.BoxGeometry(0.84, 0.4, 0.06), x, 1.78 + row * 0.46, -6.9);
        }
      }
      group.add(farMesh(tileA.build(mats.toon('#ffffff', { gloss: 0.4 }), 'noInk')));
      group.add(farMesh(tileB.build(mats.toon('#7de8e0', { gloss: 0.4 }), 'noInk')));
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(6, 0.18, 0.8), mats.toon('#c78c52'));
      shelf.position.set(-13.5, 4.3, -6.7);
      group.add(shelf);
      const jarCols = ['#ff3b7d', '#ffd836', '#2de2a6'] as const;
      const jars = jarCols.map(() => new PropBatch());
      const lids = new PropBatch();
      for (let i = 0; i < 6; i++) {
        const h = 0.45 + hash01(i * 3.1) * 0.4;
        const x = -15.9 + i * 0.95;
        jars[i % 3]!.add(new THREE.CylinderGeometry(0.28, 0.28, h, 12), x, 4.39 + h / 2, -6.65);
        lids.add(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 12), x, 4.44 + h, -6.65);
      }
      jars.forEach((b, i) => group.add(b.build(mats.toon(jarCols[i]!, { gloss: 0.35 }))));
      group.add(lids.build(mats.toon('#525d73'), 'noInk'));
      const knifeBar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.22, 0.12), mats.toon('#2a1530'));
      knifeBar.position.set(12.6, 3.75, -6.82);
      group.add(knifeBar);
      const blades = new PropBatch();
      const handles = new PropBatch();
      for (let k = 0; k < 5; k++) {
        const x = 11.3 + k * 0.65;
        const len = 0.75 + hash01(k) * 0.4;
        blades.add(new THREE.BoxGeometry(0.16 + (k % 2) * 0.1, len, 0.03), x, 3.72 - len / 2 - 0.12, -6.74);
        handles.add(new THREE.CapsuleGeometry(0.06, 0.3, 4, 6), x, 3.98, -6.74);
      }
      group.add(blades.build(mats.toon('#e8f2ff', { gloss: 0.9 }), 'noInk'));
      group.add(handles.build(mats.toon('#5c381c')));
      for (const hx of [-9.6, 9.6]) {
        const herbs = new THREE.Group();
        herbs.position.set(hx, 4.05, -6.58);
        for (let k = 0; k < 4; k++) {
          const sprig = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.9, 6), mats.toon(k % 2 ? '#2fa857' : '#2de2a6'));
          sprig.rotation.x = Math.PI;
          sprig.position.set((k - 1.5) * 0.14, -0.45, 0);
          herbs.add(sprig);
        }
        const tie = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.05, 6, 10), mats.toon('#ff3b7d'));
        tie.rotation.x = Math.PI / 2;
        tie.name = 'noInk';
        herbs.add(tie);
        group.add(herbs);
        p.swayParts.push({ obj: herbs, phase: hx });
      }
      // Pasta pot: lid with knob, handles, blue burner flames and a stainless hood above.
      const lid = new THREE.Mesh(new THREE.SphereGeometry(1.42, 18, 6, 0, Math.PI * 2, 0, Math.PI * 0.22), mats.toon('#e8f2ff', { gloss: 0.8 }));
      lid.position.set(8.6, 3.0, -5.8);
      group.add(lid);
      const lidHop = new THREE.Group();
      lidHop.position.set(8.6, 3.32, -5.8);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), mats.toon('#2a1530'));
      lidHop.add(knob);
      group.add(lidHop);
      p.hopParts.push({ obj: lidHop, baseY: 3.32, phase: 1.3 });
      for (const hx of [-1.55, 1.55]) {
        const ear = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.07, 6, 10, Math.PI), mats.toon('#525d73'));
        ear.position.set(8.6 + hx, 2.9, -5.8);
        ear.rotation.z = hx > 0 ? -Math.PI / 2 : Math.PI / 2;
        group.add(ear);
      }
      const flames = new PropBatch();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        flames.add(new THREE.ConeGeometry(0.12, 0.34, 5), 8.6 + Math.cos(a) * 0.9, 1.62, -5.8 + Math.sin(a) * 0.9);
      }
      group.add(flames.build(mats.toon('#4dc3ff', { emissive: '#2a7bff', emissiveIntensity: 0.9 }), 'noInk'));
      const hood = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 2.3, 1.2, 4, 1), mats.toon('#d8e4f2', { gloss: 0.6 }));
      hood.rotation.y = Math.PI / 4;
      hood.scale.z = 0.6;
      hood.position.set(8.6, 4.85, -6.6);
      group.add(hood);
      // Cutting board with a chopped carrot and tomatoes on the counter.
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 1.2), mats.toon('#e0a96d'));
      board.position.set(-3.4, 1.56, -5.6);
      group.add(board);
      const carrot = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.1, 8), mats.toon('#ff7a1c'));
      carrot.rotation.z = Math.PI / 2;
      carrot.position.set(-3.6, 1.76, -5.6);
      group.add(carrot);
      const toms = new PropBatch();
      for (const [tx, tz] of [[-2.6, -5.3], [-2.75, -5.85], [-4.4, -5.4]] as const) toms.add(new THREE.SphereGeometry(0.2, 10, 8), tx, 1.8, tz, 0, 0, 0, 1, 0.85, 1);
      group.add(toms.build(mats.toon('#ff3b4d', { gloss: 0.6 })));
      break;
    }

    case 'laundry': {
      // Clothes tumbling behind every porthole, control dials, a folding table, vending machine and a clock.
      const sockCols = ['#ff5ea8', '#ffd836', '#4de6ff', '#78f08a', '#c75bff'];
      const dials = new PropBatch();
      [-9.6, -5.2, -0.8, 3.6, 8.0].forEach((wx, i) => {
        const drum = new THREE.Group();
        drum.position.set(wx, 1.55, -6.2 + 1.07);
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2 + i;
          const sock = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.02), mats.toon(sockCols[(i + k) % sockCols.length]!));
          sock.position.set(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0);
          sock.rotation.z = a + 0.6;
          sock.name = 'noInk';
          drum.add(sock);
        }
        const froth = new THREE.Mesh(new THREE.CircleGeometry(0.78, 16, Math.PI * 1.1, Math.PI * 0.8), mats.toon('#ffffff', { transparent: true, opacity: 0.7 }));
        froth.position.z = -0.005;
        froth.name = 'noInk';
        drum.add(froth);
        group.add(drum);
        p.spinParts.push(drum);
        for (const dx of [-0.85, -0.4, 0.8]) dials.add(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 10), wx + dx, 3.25, -6.2 + 1.1, Math.PI / 2);
      });
      group.add(dials.build(mats.toon('#5c428a'), 'noInk'));
      const vending = new THREE.Mesh(new THREE.BoxGeometry(2.1, 3.9, 1.5), mats.toon('#ffffff', { tex: 'vendingFront' }));
      vending.position.set(-13.2, 1.95, -6.1);
      group.add(vending);
      const table = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.2, 1.6), mats.toon('#ffd8a8'));
      table.position.set(12.4, 1.45, -5.9);
      group.add(table);
      const legs = new PropBatch();
      for (const [lx, lz] of [[-1.6, -0.65], [1.6, -0.65], [-1.6, 0.65], [1.6, 0.65]] as const) legs.add(new THREE.CylinderGeometry(0.07, 0.07, 1.4, 6), 12.4 + lx, 0.7, -5.9 + lz);
      group.add(legs.build(mats.toon('#525d73')));
      const folded = sockCols.map(() => new PropBatch());
      for (let k = 0; k < 6; k++) folded[k % 5]!.add(new THREE.BoxGeometry(0.95, 0.2, 0.75), 11.6 + (k > 2 ? 1.3 : 0), 1.65 + (k % 3) * 0.21, -5.9, 0, (k % 3 - 1) * 0.08);
      folded.forEach((b, i) => b.size > 0 && group.add(b.build(mats.toon(sockCols[i]!))));
      const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.6, 0.8, 14, 1, true), mats.toon('#4de6ff', { side: THREE.DoubleSide }));
      basket.position.set(10.4, 0.4, -5.0);
      group.add(basket);
      const pile = new THREE.Mesh(new THREE.SphereGeometry(0.68, 10, 8), mats.toon('#ff5ea8'));
      pile.scale.set(1, 0.5, 1);
      pile.position.set(10.4, 0.78, -5.0);
      group.add(pile);
      addWallClock(p, mats, 11.6, 4.5, -7.45, 0.6);
      break;
    }

    case 'lounge': {
      // Turntable console with a spinning record, lava lamps, a disco ball, string lights and record crates.
      const console_ = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.2, 1.5), mats.toon('#9a5a2c', { gloss: 0.35 }));
      console_.position.set(0, 0.6, -6.2);
      group.add(console_);
      const deck = new THREE.Group();
      deck.position.set(-0.6, 1.24, -6.2);
      deck.userData.spinAxis = 'y';
      const record = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.05, 24), mats.toon('#1c1b29', { gloss: 0.7 }));
      deck.add(record);
      const label = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 12), mats.toon('#ff3b8d'));
      label.position.x = 0;
      label.name = 'noInk';
      deck.add(label);
      const labelDot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.06), mats.toon('#ffd836'));
      labelDot.position.x = 0.12;
      labelDot.name = 'noInk';
      deck.add(labelDot);
      group.add(deck);
      p.spinParts.push(deck);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.2), mats.toon('#e8f2ff', { gloss: 0.8 }));
      arm.position.set(0.55, 1.36, -6.3);
      arm.rotation.y = 0.5;
      group.add(arm);
      for (const lx of [1.6, -6.6]) {
        const lamp = new THREE.Group();
        lamp.position.set(lx, lx > 0 ? 1.2 : 0, -6.2);
        const base = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.5, 10), mats.toon('#ffd836', { gloss: 0.6 }));
        base.position.y = 0.25;
        lamp.add(base);
        const globe = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.24, 0.7, 6, 10),
          mats.toon('#ff6bd5', { emissive: '#ff2aa8', emissiveIntensity: 0.55, transparent: true, opacity: 0.85 }),
        );
        globe.position.y = 1.0;
        lamp.add(globe);
        group.add(lamp);
        const blob = new THREE.Group();
        blob.position.set(lx, (lx > 0 ? 1.2 : 0) + 0.9, -6.2);
        const goo = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), mats.toon('#ffd836', { emissive: '#ff9f1c', emissiveIntensity: 0.8 }));
        goo.name = 'noInk';
        blob.add(goo);
        group.add(blob);
        p.hopParts.push({ obj: blob, baseY: blob.position.y, phase: lx });
      }
      const disco = new THREE.Group();
      disco.position.set(0, 6.0, -5.6);
      disco.userData.spinAxis = 'y';
      const ball = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.8, 1),
        mats.toon('#e8f2ff', { emissive: '#b8a6ff', emissiveIntensity: 0.25, gloss: 1 }),
      );
      disco.add(ball);
      group.add(disco);
      p.spinParts.push(disco);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 4), mats.toon('#2a1530'));
      cord.position.set(0, 7.3, -5.6);
      cord.name = 'noInk';
      group.add(cord);
      addBulbString(p, mats, -14, 14, 6.6, -7.3, 0.6, 22, ['#ffd836', '#ff3b8d', '#00f0ff']);
      const rug = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 0.04, 32), mats.toon('#ff9436'));
      rug.scale.z = 0.45;
      rug.position.set(0, 0.02, -5.2);
      rug.name = 'noInk';
      group.add(rug);
      const rugRing = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.14, 6, 32), mats.toon('#ff3b8d'));
      rugRing.rotation.x = Math.PI / 2;
      rugRing.scale.y = 0.45;
      rugRing.position.set(0, 0.05, -5.2);
      rugRing.name = 'noInk';
      group.add(rugRing);
      // Record crates beside the speakers, spines in every colour.
      const spineCols = ['#ff3b8d', '#ffd836', '#00f0ff', '#39ff7a', '#c75bff'] as const;
      const spines = spineCols.map(() => new PropBatch());
      const crates = new PropBatch();
      for (const cx of [-8.9, 8.9]) {
        crates.add(new THREE.BoxGeometry(1.9, 0.9, 1.3), cx, 0.45, -5.5);
        for (let k = 0; k < 12; k++) spines[k % 5]!.add(new THREE.BoxGeometry(0.12, 1.15, 1.1), cx - 0.8 + k * 0.145, 0.95, -5.5, 0, 0, (hash01(k + cx) - 0.5) * 0.2);
      }
      group.add(crates.build(mats.toon('#63371c', { tex: 'crateWood' })));
      spines.forEach((b, i) => group.add(b.build(mats.toon(spineCols[i]!), 'noInk')));
      // Floor lamp with a glowing fringed shade.
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.2, 6), mats.toon('#ffd836', { gloss: 0.6 }));
      pole.position.set(6.8, 2.1, -6.4);
      group.add(pole);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 0.9, 12, 1, true), mats.toon('#ffcf9e', { emissive: '#ff9f40', emissiveIntensity: 0.6, side: THREE.DoubleSide }));
      shade.position.set(6.8, 4.3, -6.4);
      group.add(shade);
      break;
    }

    case 'factory': {
      // Spinning amber beacons, crate stacks, a swaying robot arm, a duck assembly line and valve wheels.
      for (const bx of [-13.2, 13.2]) {
        const mount = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.5), mats.toon('#252d42'));
        mount.position.set(bx, 4.85, -7.35);
        group.add(mount);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.toon('#ffb020', { emissive: '#ff8a00', emissiveIntensity: 0.7 }));
        dome.position.set(bx, 5.0, -7.2);
        group.add(dome);
        const fin = new THREE.Group();
        fin.position.set(bx, 5.2, -7.2);
        fin.userData.spinAxis = 'y';
        const beam = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.4, 10, 1, true), mats.toon('#ffcf4d', { emissive: '#ffb020', emissiveIntensity: 0.6, transparent: true, opacity: 0.22, side: THREE.DoubleSide }));
        beam.rotation.z = Math.PI / 2;
        beam.position.x = 1.2;
        beam.name = 'trail';
        fin.add(beam);
        group.add(fin);
        p.spinParts.push(fin);
      }
      const crates = new PropBatch();
      for (const [cx, cy, cz, s, ry] of [
        [-12.6, 0.7, -5.8, 1.4, 0.1], [-11.1, 0.6, -5.4, 1.2, -0.2], [-12.0, 2.0, -5.7, 1.1, 0.3],
        [12.2, 0.7, -5.7, 1.4, -0.15], [12.3, 2.05, -5.8, 1.2, 0.2],
      ] as const) {
        crates.add(new THREE.BoxGeometry(s, s, s), cx, cy, cz, 0, ry);
      }
      group.add(crates.build(mats.toon('#ffffff', { tex: 'crateWood' })));
      // Duck assembly line: a belt shelf along the wall with rubber ducks bobbing in a row.
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(14, 1.1, 0.9), mats.toon('#252d42'));
      shelf.position.set(-1.5, 0.55, -7.0);
      group.add(shelf);
      const belt = new THREE.Mesh(new THREE.BoxGeometry(14, 0.06, 0.8), mats.toon('#ffffff', { tex: 'conveyorBelt' }));
      belt.position.set(-1.5, 1.13, -7.0);
      belt.name = 'noInk';
      group.add(belt);
      for (let k = 0; k < 6; k++) {
        const duck = new THREE.Group();
        duck.position.set(-7.4 + k * 2.3, 1.16, -7.0);
        const bod = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), mats.toon('#ffd836'));
        bod.scale.set(1.2, 0.85, 0.9);
        bod.position.y = 0.25;
        duck.add(bod);
        const hd = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), mats.toon('#ffd836'));
        hd.position.set(0.25, 0.6, 0);
        duck.add(hd);
        const beak = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 6), mats.toon('#ff7a1c'));
        beak.rotation.z = -Math.PI / 2;
        beak.position.set(0.48, 0.58, 0);
        beak.name = 'noInk';
        duck.add(beak);
        group.add(duck);
        p.hopParts.push({ obj: duck, baseY: 1.16, phase: k * 1.1 });
      }
      // Robot arm on a turntable base, swaying as if sorting toys.
      const robot = new THREE.Group();
      robot.position.set(10.0, 0, -6.4);
      const rBase = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.0, 0.6, 12), mats.toon('#ff5c26'));
      rBase.position.y = 0.3;
      robot.add(rBase);
      const lower = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.4, 0.45), mats.toon('#ffd836'));
      lower.position.y = 1.7;
      robot.add(lower);
      const joint = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), mats.toon('#252d42'));
      joint.position.y = 2.95;
      robot.add(joint);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.38, 0.38), mats.toon('#ffd836'));
      upper.position.set(-0.85, 3.05, 0);
      upper.rotation.z = -0.3;
      robot.add(upper);
      const claw = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.08, 6, 10, Math.PI * 1.3), mats.toon('#e8f2ff', { gloss: 0.8 }));
      claw.position.set(-1.8, 3.25, 0);
      claw.rotation.z = Math.PI * 0.9;
      robot.add(claw);
      group.add(robot);
      p.swayParts.push({ obj: robot, phase: 0.7 });
      const valves = new PropBatch();
      for (const vx of [-11, -3, 5, 11]) valves.add(new THREE.TorusGeometry(0.34, 0.08, 6, 12), vx, 6.3, -6.05);
      group.add(valves.build(mats.toon('#ff3b5c')));
      const drops = new PropBatch();
      for (const dx of [-14.5, 14.5]) drops.add(new THREE.CylinderGeometry(0.28, 0.28, 6.3, 10), dx, 3.15, -6.5);
      group.add(drops.build(mats.toon('#6c7a96')));
      // Hanging industrial lamps.
      for (const lx of [-6.8, 3.2]) {
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.55, 12, 1, true), mats.toon('#2de2a6', { side: THREE.DoubleSide }));
        shade.position.set(lx, 5.6, -6.0);
        group.add(shade);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), mats.toon('#fff4c2', { emissive: '#ffe08a', emissiveIntensity: 1 }));
        bulb.position.set(lx, 5.35, -6.0);
        bulb.name = 'noInk';
        group.add(bulb);
      }
      break;
    }

    case 'bigtop': {
      // Bleachers full of a bobbing crowd, a striped king pole, drape swags and a ring of marquee bulbs.
      const stepMat = mats.toon('#5c428a');
      for (const side of [-1, 1]) {
        const steps = new PropBatch();
        for (let r = 0; r < 3; r++) steps.add(new THREE.BoxGeometry(7, 0.7, 1.0), side * 11, (r + 1) * 0.35, -5.0 - r * 1.0, 0, 0, 0, 1, r + 1, 1);
        group.add(steps.build(stepMat));
        const crowdCols = ['#ff7a45', '#4de6ff', '#ffd836'] as const;
        for (let r = 0; r < 3; r++) {
          const row = new THREE.Group();
          const baseY = (r + 1) * 0.7;
          row.position.set(side * 11, baseY, -5.0 - r * 1.0);
          const bodies = crowdCols.map(() => new PropBatch());
          const heads = new PropBatch();
          for (let k = 0; k < 7; k++) {
            const x = -3 + k + (r % 2) * 0.4;
            bodies[(k + r) % 3]!.add(new THREE.CapsuleGeometry(0.28, 0.4, 4, 8), x, 0.55, 0);
            heads.add(new THREE.SphereGeometry(0.25, 10, 8), x, 1.15, 0);
          }
          bodies.forEach((b, i) => row.add(b.build(mats.toon(crowdCols[i]!))));
          row.add(heads.build(mats.toon('#ffcca8')));
          group.add(row);
          p.hopParts.push({ obj: row, baseY: row.position.y, phase: side + r * 1.7 });
        }
      }
      const pole = new THREE.Group();
      pole.position.set(0, 0, -7.3);
      for (let k = 0; k < 9; k++) {
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 1.0, 10), mats.toon(k % 2 ? '#fff5e0' : '#d91e3b'));
        seg.position.y = 0.5 + k;
        pole.add(seg);
      }
      const topper = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), mats.toon('#ffd836', { emissive: '#ffaa00', emissiveIntensity: 0.4, gloss: 0.8 }));
      topper.position.y = 9.4;
      pole.add(topper);
      group.add(pole);
      const swags = new PropBatch();
      for (let k = 0; k < 8; k++) swags.add(new THREE.TorusGeometry(1.9, 0.32, 6, 12, Math.PI), -14 + k * 4, 8.6, -7.35, 0, 0, Math.PI, 1, 0.55, 1);
      group.add(swags.build(mats.toon('#ffd836')));
      addBulbString(p, mats, -16, 16, 7.4, -7.2, 0.5, 26, ['#fff599', '#ff4da6']);
      const stars = new PropBatch();
      for (let k = 0; k < 5; k++) stars.add(new THREE.OctahedronGeometry(0.35), -12 + k * 6, 6.2, -7.45, 0, 0, Math.PI / 4, 1, 1, 0.2);
      group.add(stars.build(mats.toon('#ffd836', { gloss: 0.6 }), 'noInk'));
      break;
    }

    case 'range': {
      // A distant spinning Ferris wheel, plush prizes on the fence, balloons and bunting between the tents.
      const wheel = new THREE.Group();
      wheel.position.set(-24, 12, -44);
      const rimMesh = new THREE.Mesh(new THREE.TorusGeometry(9, 0.35, 8, 40), mats.toon('#ff3b7d'));
      wheel.add(farMesh(rimMesh));
      const spokes = new PropBatch();
      for (let k = 0; k < 12; k++) spokes.add(new THREE.CylinderGeometry(0.12, 0.12, 18, 4), 0, 0, 0, 0, 0, (k / 12) * Math.PI);
      wheel.add(farMesh(spokes.build(mats.toon('#fff6e0'), 'noInk')));
      const cabCols = ['#ffd836', '#00e5ff', '#2de2a6'] as const;
      const cabs = cabCols.map(() => new PropBatch());
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        cabs[k % 3]!.add(new THREE.CylinderGeometry(0.9, 0.9, 1.2, 10), Math.cos(a) * 9, Math.sin(a) * 9, 0, Math.PI / 2);
      }
      cabs.forEach((b, i) => wheel.add(farMesh(b.build(mats.toon(cabCols[i]!)))));
      group.add(wheel);
      p.spinParts.push(wheel);
      const frame = new PropBatch();
      for (const lx of [-5, 5]) frame.add(new THREE.CylinderGeometry(0.4, 0.5, 15, 6), -24 + lx * 0.5, 4.5, -45, 0, 0, lx > 0 ? 0.33 : -0.33);
      frame.add(new THREE.CylinderGeometry(0.6, 0.6, 2.4, 8), -24, 12, -44.9, Math.PI / 2);
      group.add(farMesh(frame.build(mats.toon('#e8f2ff'))));
      // Round fairground trees along the far grass.
      const canopies = new PropBatch();
      const trunks = new PropBatch();
      for (let k = 0; k < 10; k++) {
        const x = -40 + k * 9 + hash01(k) * 4;
        const z = -24 - hash01(k + 7) * 8;
        const s = 1.6 + hash01(k + 3) * 1.2;
        canopies.add(new THREE.IcosahedronGeometry(1.6, 1), x, 2.4 * s, z, 0, 0, 0, s);
        trunks.add(new THREE.CylinderGeometry(0.25, 0.35, 2 * s, 6), x, s, z);
      }
      group.add(farMesh(canopies.build(mats.toon('#2fa857'))));
      group.add(farMesh(trunks.build(mats.toon('#7a4a24'))));
      // Plush prize bears sitting along the fence top.
      const bearCols = ['#ff9ff3', '#ffd836', '#8fe3ff', '#b6f58a'] as const;
      [-10.5, -4.5, 4.5, 10.5].forEach((bx, i) => {
        const bear = new THREE.Group();
        bear.position.set(bx, 2.2, -6.2);
        const m = mats.toon(bearCols[i]!);
        const bod = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), m);
        bod.position.y = 0.42;
        bear.add(bod);
        const hd = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), m);
        hd.position.y = 1.08;
        bear.add(hd);
        for (const ex of [-0.26, 0.26]) {
          const ear = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), m);
          ear.position.set(ex, 1.38, 0);
          bear.add(ear);
        }
        const eyes = new PropBatch();
        for (const ex of [-0.12, 0.12]) eyes.add(new THREE.SphereGeometry(0.05, 6, 6), ex, 1.12, 0.33);
        eyes.add(new THREE.SphereGeometry(0.07, 6, 6), 0, 1.0, 0.36);
        const face = eyes.build(mats.toon('#1c0f30'), 'noInk');
        bear.add(face);
        group.add(bear);
        p.swayParts.push({ obj: bear, phase: i * 1.3 });
      });
      // Balloon bunch tied to the right tent.
      const balloonCols = ['#ff3b7d', '#ffd836', '#00e5ff', '#2de2a6', '#c75bff'];
      for (let k = 0; k < 5; k++) {
        const b = new THREE.Group();
        b.position.set(9.4 + (k - 2) * 0.55, 6.4 + (k % 2) * 0.6, -8.0);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), mats.toon(balloonCols[k]!, { gloss: 0.7 }));
        ball.scale.y = 1.2;
        b.add(ball);
        const str = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.4, 3), mats.toon('#ffffff'));
        str.position.y = -1.7;
        str.name = 'noInk';
        b.add(str);
        group.add(b);
        p.hopParts.push({ obj: b, baseY: b.position.y, phase: k * 0.9 });
      }
      addBunting(p, mats, -12.2, 12.2, 6.4, -8.3, 16, ['#ff3b7d', '#ffd836', '#00e5ff', '#2de2a6']);
      break;
    }

    case 'tower': {
      // Lit windows on the near buildings, rooftop water tanks, street lamps, planter trees and awnings.
      const glass = new PropBatch();
      for (let i = 0; i < 6; i++) {
        const bh = 4.8 + (i % 3) * 2.1;
        const bx = -10 + i * 4.6;
        const rows = Math.floor((bh - 1.6) / 1.1);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < 3; c++) glass.add(new THREE.BoxGeometry(0.7, 0.7, 0.08), bx - 1.1 + c * 1.1, 1.9 + r * 1.1, -7.38);
        }
      }
      group.add(glass.build(mats.toon('#eaf7ff', { emissive: '#9fdcff', emissiveIntensity: 0.25, gloss: 0.7 }), 'noInk'));
      const awnCols = ['#ff3b7d', '#2de2a6', '#ffd836'] as const;
      const awnings = awnCols.map(() => new PropBatch());
      for (let i = 0; i < 6; i++) awnings[i % 3]!.add(new THREE.BoxGeometry(3.2, 0.12, 1.0), -10 + i * 4.6, 1.5, -6.95, 0.35);
      awnings.forEach((b, i) => group.add(b.build(mats.toon(awnCols[i]!))));
      for (const [bi, side] of [[1, 1], [4, -1]] as const) {
        const bh = 4.8 + (bi % 3) * 2.1;
        const tank = new THREE.Group();
        tank.position.set(-10 + bi * 4.6 + side * 0.8, bh, -8.8);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 1.2, 10), mats.toon('#b0703c', { tex: 'crateWood' }));
        barrel.position.y = 1.3;
        tank.add(barrel);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.8, 0.6, 10), mats.toon('#5c428a'));
        cap.position.y = 2.2;
        tank.add(cap);
        const stilts = new PropBatch();
        for (const [sx, sz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] as const) stilts.add(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 4), sx, 0.4, sz);
        tank.add(stilts.build(mats.toon('#2a1530'), 'noInk'));
        group.add(tank);
      }
      for (const lx of [-8.2, 1.0, 10.2]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 3.6, 8), mats.toon('#3b4e73'));
        post.position.set(lx, 1.8, -5.9);
        group.add(post);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), mats.toon('#fff4c2', { emissive: '#ffe08a', emissiveIntensity: 0.5 }));
        head.position.set(lx, 3.75, -5.9);
        group.add(head);
      }
      for (const tx of [-4.0, 5.6]) {
        const planter = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 1.2), mats.toon('#c9b8a6'));
        planter.position.set(tx, 0.3, -5.9);
        group.add(planter);
        const tree = new THREE.Group();
        tree.position.set(tx, 0.6, -5.9);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 1.8, 6), mats.toon('#7a4a24'));
        trunk.position.y = 0.9;
        tree.add(trunk);
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 1), mats.toon('#2fa857'));
        crown.position.y = 2.2;
        tree.add(crown);
        group.add(tree);
        p.swayParts.push({ obj: tree, phase: tx });
      }
      break;
    }

    case 'alpine': {
      // Nearer foothills with pine forests and snowy tips in front of the far range.
      const mounds = new PropBatch();
      const pines = new PropBatch();
      const snowTips = new PropBatch();
      const hills: Array<[number, number, number]> = [[-38, -58, 22], [-6, -64, 26], [30, -60, 21], [58, -56, 17]];
      for (const [hx, hz, hr] of hills) {
        mounds.add(new THREE.SphereGeometry(hr, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), hx, -14, hz, 0, 0, 0, 1, 0.42, 0.7);
        for (let k = 0; k < 14; k++) {
          const a = hash01(hx + k) * Math.PI * 2;
          const d = Math.sqrt(hash01(hz + k * 1.7)) * hr * 0.85;
          const dx = Math.cos(a) * d;
          const dz = Math.sin(a) * d * 0.7;
          const local = 1 - (dx * dx) / (hr * hr) - (dz * dz) / (hr * hr * 0.49);
          if (local <= 0) continue;
          const y = -14 + Math.sqrt(local) * hr * 0.42;
          const s = 1.4 + hash01(k * 9 + hx) * 1.2;
          pines.add(new THREE.ConeGeometry(1.1, 3.2, 7), hx + dx, y + 1.6 * s, hz + dz, 0, 0, 0, s);
          snowTips.add(new THREE.ConeGeometry(0.45, 1.0, 7), hx + dx, y + 2.7 * s, hz + dz, 0, 0, 0, s);
        }
      }
      group.add(farMesh(mounds.build(mats.toon('#5aa38f'))));
      group.add(farMesh(pines.build(mats.toon('#1f6b5a'))));
      group.add(farMesh(snowTips.build(mats.toon('#ffffff'), 'noInk')));
      break;
    }

    default:
      break;
  }
}
