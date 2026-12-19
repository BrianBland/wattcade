// Alpine Cable Car (`sky_cablecar`) diorama: the rider pedals a bike bolted inside an open gondola that
// hangs from an inclined haul cable. A chain runs from the crank up to the roof grip wheel, so every pedal
// stroke visibly hauls the cabin uphill (toward -X, the way the rider faces). The mountain itself — pines,
// boulders, lattice pylons, the descending return car and finally the summit station — scrolls downhill
// past the cabin at pedaling speed and stops dead when the rider stalls.
import * as THREE from 'three';
import { buildPerson, lookFor, setArms } from './people';
import { addToonOutlines, disposeObject, type MatFactory } from './models';

/** Incline of the haul cable (rad). Uphill is toward -X. */
export const CABLE_SLOPE = 0.4;
/** Gondola cabin floor (world, z = conveyor lane). The rider rig stands here. */
const CABIN_FLOOR = new THREE.Vector3(0.2, 2.35, 0);
const CABIN_W = 3.1; // along X
const CABIN_D = 1.8; // along Z
const CABIN_H = 2.85;
const HANGER = 1.35;
/** Perpendicular distance from the haul cable down to the snow surface. */
const GROUND_BELOW_CABLE = 6.4;
/** Scenery wraps over this length of slope so it streams forever. */
const WRAP = 48;
const PYLON_SPACING = 24;
const RETURN_Z = -3.0;
/** Share of rides up the mountain that meet the yeti. */
const YETI_CHANCE = 0.33;

export interface CableCarRig {
  root: THREE.Group;
  /** World position for the rider rig root (inside the cabin), refreshed every update. */
  riderAnchor: THREE.Vector3;
  /** Cabin swing (rad about Z) so the rider rig can swing with it. */
  readonly riderTilt: number;
  update(opts: {
    active: boolean;
    t: number;
    dt: number;
    /** Crank angle (rad) — drives the roof grip wheel and chain. */
    angle: number;
    /** Haul speed in slope units per second (0 when stalled). */
    speed: number;
    /** 0..100 progress to the summit. */
    pct: number;
    stalled: boolean;
  }): void;
  dispose(): void;
}

function wrapS(s: number): number {
  const half = WRAP / 2;
  return ((((s + half) % WRAP) + WRAP) % WRAP) - half;
}

export function buildCableCarRig(mats: MatFactory): CableCarRig {
  const root = new THREE.Group();
  root.position.set(0, 0, 1.45);
  root.visible = false;

  const cos = Math.cos(CABLE_SLOPE);
  const sin = Math.sin(CABLE_SLOPE);
  /** Uphill unit vector along the cable. */
  const up = new THREE.Vector3(-cos, sin, 0);
  /** Slope surface normal (points up out of the snow). */
  const normal = new THREE.Vector3(sin, cos, 0);
  const grip = new THREE.Vector3(CABIN_FLOOR.x, CABIN_FLOOR.y + CABIN_H + HANGER, 0);
  const onCable = (s: number, z = 0, out = new THREE.Vector3()) => out.copy(grip).addScaledVector(up, s).setZ(z);
  const onSnow = (s: number, z: number, out = new THREE.Vector3()) =>
    out.copy(grip).addScaledVector(up, s).addScaledVector(normal, -GROUND_BELOW_CABLE).setZ(z);
  // Snow height under any x along the slope (for z-offset props the slope is a flat tilted plane).
  const snowYAt = (x: number) => {
    const p0 = onSnow(0, 0);
    return p0.y + (p0.x - x) * Math.tan(CABLE_SLOPE);
  };

  // --- Mountain slope (static: it is uniform, so motion comes from what sits on it) ---
  const snowMat = mats.toon('#f4fbff');
  const slope = new THREE.Mesh(new THREE.BoxGeometry(120, 0.8, 34), snowMat);
  slope.rotation.z = -CABLE_SLOPE;
  slope.position.copy(onSnow(0, -6)).addScaledVector(normal, -0.4);
  slope.receiveShadow = true;
  root.add(slope);
  // Rounded snow cornice along the far edge: the slope ends in a soft crest against the distant ridges
  // (locales.ts 'alpine') instead of a flat rock ribbon. Uniform along X, so it needs no scrolling.
  const cornice = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 120, 10), mats.toon('#e4eefa'));
  cornice.rotation.z = Math.PI / 2 - CABLE_SLOPE;
  cornice.position.copy(onSnow(0, -22.4)).addScaledVector(normal, -0.1);
  root.add(cornice);

  // --- Cables: uphill haul line (z = 0) and the return line behind it ---
  const cableMat = mats.toon('#2b2f3d');
  const cableGeo = new THREE.CylinderGeometry(0.045, 0.045, 120, 6);
  for (const z of [0, RETURN_Z]) {
    const c = new THREE.Mesh(cableGeo, cableMat);
    c.position.copy(onCable(0, z));
    c.rotation.z = Math.PI / 2 - CABLE_SLOPE;
    root.add(c);
  }

  // --- Uphill gondola with the rider's bike inside ---
  // The cabin swings from the grip like a pendulum, so its pivot group sits on the cable.
  const gondola = new THREE.Group();
  gondola.position.copy(grip);
  root.add(gondola);
  const cabin = new THREE.Group();
  cabin.position.copy(CABIN_FLOOR).sub(grip);
  gondola.add(cabin);
  const bodyMat = mats.toon('#e8384f');
  const trimMat = mats.toon('#ffd836');
  const floor = new THREE.Mesh(new THREE.BoxGeometry(CABIN_W, 0.22, CABIN_D), mats.toon('#3a2a4d'));
  floor.position.y = -0.11;
  cabin.add(floor);
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(CABIN_W + 0.1, 0.75, CABIN_D + 0.1), bodyMat);
  skirt.position.y = 0.2;
  cabin.add(skirt);
  const skirtStripe = new THREE.Mesh(new THREE.BoxGeometry(CABIN_W + 0.14, 0.14, CABIN_D + 0.14), trimMat);
  skirtStripe.position.y = 0.5;
  cabin.add(skirtStripe);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, CABIN_H, 0.14), trimMat);
      post.position.set((sx * CABIN_W) / 2, CABIN_H / 2, (sz * CABIN_D) / 2);
      cabin.add(post);
    }
  }
  // Glass sides: the back pane is tinted, the camera-facing pane nearly clear so the rider reads.
  const glassBack = new THREE.Mesh(
    new THREE.BoxGeometry(CABIN_W, CABIN_H - 0.9, 0.04),
    mats.toon('#aee6ff', { transparent: true, opacity: 0.38 }),
  );
  glassBack.position.set(0, CABIN_H / 2 + 0.3, -CABIN_D / 2);
  cabin.add(glassBack);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(CABIN_W + 0.5, 0.36, CABIN_D + 0.4), bodyMat);
  roof.position.y = CABIN_H + 0.1;
  cabin.add(roof);
  const roofCap = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.0, 0.36, 12), trimMat);
  roofCap.position.y = CABIN_H + 0.42;
  cabin.add(roofCap);
  // Hanger arm from roof to the grip carriage.
  const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.18, HANGER, 0.18), mats.toon('#4a5068'));
  hanger.position.set(0, CABIN_H + HANGER / 2 + 0.3, 0);
  cabin.add(hanger);
  // Grip carriage on the cable: two small rollers plus the big bike-driven drive wheel.
  const carriage = new THREE.Group();
  carriage.position.copy(grip).sub(CABIN_FLOOR);
  carriage.rotation.z = -CABLE_SLOPE;
  cabin.add(carriage);
  const carriageBody = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.32, 0.42), mats.toon('#4a5068'));
  carriageBody.position.y = -0.18;
  carriage.add(carriageBody);
  const rollers: THREE.Object3D[] = [];
  for (const rx of [-0.62, 0.62]) {
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 10), trimMat);
    r.rotation.x = Math.PI / 2;
    r.position.set(rx, 0.12, 0);
    carriage.add(r);
    rollers.push(r);
  }
  const driveWheel = new THREE.Group();
  driveWheel.position.set(0, -0.05, -0.36);
  driveWheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.08, 8, 18), mats.toon('#39d98a')));
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.92, 0.06), mats.toon('#39d98a'));
    spoke.rotation.z = (i * Math.PI) / 4;
    driveWheel.add(spoke);
  }
  carriage.add(driveWheel);
  // Bike chain from the crank (rider at CABIN_FLOOR, crank ≈ +0.8 up) up through the roof to the drive wheel.
  const chainMat = mats.toon('#ffd836', { emissive: '#ff9900', emissiveIntensity: 0.3 });
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 6), chainMat);
  {
    const a = new THREE.Vector3(0.25, 0.8, -0.5);
    const b = new THREE.Vector3().copy(grip).sub(CABIN_FLOOR).add(new THREE.Vector3(0, -0.05, -0.36));
    const d = new THREE.Vector3().subVectors(b, a);
    chain.position.copy(a).addScaledVector(d, 0.5);
    chain.scale.set(1, d.length(), 1);
    chain.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  }
  cabin.add(chain);
  // Chain links that run along it so the drive reads even when the wheel is small on screen.
  const links: THREE.Mesh[] = [];
  const linkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  for (let i = 0; i < 6; i++) {
    const l = new THREE.Mesh(linkGeo, trimMat);
    cabin.add(l);
    links.push(l);
  }
  const chainA = new THREE.Vector3(0.25, 0.8, -0.5);
  const chainB = new THREE.Vector3().copy(grip).sub(CABIN_FLOOR).add(new THREE.Vector3(0, -0.05, -0.36));

  // --- Streaming scenery: pines, boulders, pylons, and the descending return gondola ---
  interface Prop {
    obj: THREE.Object3D;
    base: number;
    z: number;
    /** 'snow' props stand on the slope, 'cable' props hang from the return line. */
    kind: 'snow' | 'pylon' | 'return';
  }
  const props: Prop[] = [];
  const pineGeoTrunk = new THREE.CylinderGeometry(0.22, 0.32, 1.4, 7);
  const pineCones = [0, 1, 2].map((tier) => new THREE.ConeGeometry(1.5 - tier * 0.36, 1.8, 7));
  const pineMat = mats.toon('#1f7a46');
  const pineSnowMat = mats.toon('#ffffff');
  const trunkMat = mats.toon('#6b3f20');
  const makePine = (scale: number) => {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(pineGeoTrunk, trunkMat);
    trunk.position.y = 0.7;
    g.add(trunk);
    pineCones.forEach((geo, tier) => {
      const cone = new THREE.Mesh(geo, tier === 2 ? pineSnowMat : pineMat);
      cone.position.y = 1.9 + tier * 1.05;
      g.add(cone);
    });
    g.scale.setScalar(scale);
    return g;
  };
  // Deterministic layout (no RNG needed in a renderer, but keep it stable across mounts).
  // Tall pines stand behind the cabin (z < 0); only knee-high shrubs sit between it and the camera.
  const pineSpots: Array<[number, number, number]> = [
    [-20, -4.2, 1.0], [-15, -5.5, 1.3], [-11, -4.6, 0.9], [-7, -6.5, 1.15], [-3, -4.4, 1.25], [1, -5.0, 0.95],
    [5, -4.8, 1.1], [9, -7.0, 1.35], [12, -4.4, 1.0], [16, -6.2, 1.2], [20, -5.0, 0.9], [-18, -8.5, 1.4],
    [-5, -9.0, 1.2], [7, -10.5, 1.3], [18, -9.5, 1.1], [-9, 4.5, 0.42], [3, 5.5, 0.38], [13, 4.0, 0.45],
  ];
  for (const [s, z, sc] of pineSpots) {
    const p = makePine(sc);
    root.add(p);
    props.push({ obj: p, base: s, z, kind: 'snow' });
  }
  const boulderGeo = new THREE.DodecahedronGeometry(0.9, 0);
  const boulderMat = mats.toon('#8a9ab3');
  for (const [s, z, sc] of [[-13, 1.6, 0.9], [3, 6.5, 1.2], [14, -1.8, 0.8], [-1, -6.0, 1.1]] as const) {
    const b = new THREE.Mesh(boulderGeo, boulderMat);
    b.scale.set(sc * 1.3, sc * 0.8, sc);
    b.rotation.y = s;
    root.add(b);
    props.push({ obj: b, base: s, z, kind: 'snow' });
  }
  // Lattice pylons carry both cables on a crossarm; the column stands between the two lines.
  const pylonMat = mats.toon('#c9d3e3');
  const pylonH = GROUND_BELOW_CABLE / cos - 0.45;
  for (let i = 0; i < WRAP / PYLON_SPACING; i++) {
    const g = new THREE.Group();
    const colZ = RETURN_Z / 2;
    for (const lz of [-0.32, 0.32]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, pylonH, 0.2), pylonMat);
      leg.position.set(0, pylonH / 2, colZ + lz);
      g.add(leg);
    }
    for (let k = 1; k < 6; k++) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.8), pylonMat);
      brace.position.set(0, (pylonH * k) / 6, colZ);
      brace.rotation.x = k % 2 ? 0.6 : -0.6;
      g.add(brace);
    }
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, Math.abs(RETURN_Z) + 1.6), mats.toon('#e8384f'));
    arm.position.set(0, pylonH + 0.15, colZ);
    g.add(arm);
    for (const sz of [0, RETURN_Z]) {
      const sheave = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 10), trimMat);
      sheave.rotation.x = Math.PI / 2;
      sheave.position.set(0, pylonH + 0.15, sz);
      g.add(sheave);
    }
    root.add(g);
    props.push({ obj: g, base: i * PYLON_SPACING + 6, z: 0, kind: 'pylon' });
  }
  // Return gondola heading down with a cheerful snowman passenger (passes twice per wrap).
  const returnCar = new THREE.Group();
  {
    const rc = new THREE.Group();
    rc.position.y = -(HANGER + CABIN_H);
    const rcBody = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.9, 1.4), mats.toon('#39b5e8'));
    rcBody.position.y = 1.0;
    rc.add(rcBody);
    const rcWin = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.8, 1.46), mats.toon('#dff6ff'));
    rcWin.position.y = 1.35;
    rc.add(rcWin);
    const rcRoof = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.3, 1.6), trimMat);
    rcRoof.position.y = 2.1;
    rc.add(rcRoof);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), pineSnowMat);
    head.position.set(0, 1.55, 0.6);
    rc.add(head);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.34, 6), mats.toon('#ff8822'));
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 1.55, 0.98);
    rc.add(nose);
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.32, 10), mats.toon('#1c1b29'));
    hat.position.set(0, 1.95, 0.6);
    rc.add(hat);
    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.12, HANGER + 0.2, 0.12), mats.toon('#4a5068'));
    rod.position.y = 2.2 + HANGER / 2;
    rc.add(rod);
    returnCar.add(rc);
  }
  root.add(returnCar);
  props.push({ obj: returnCar, base: -9, z: RETURN_Z, kind: 'return' });

  // --- Summit station: slides in along the cable as progress approaches 100% ---
  const station = new THREE.Group();
  {
    const base = new THREE.Mesh(new THREE.BoxGeometry(6.5, 6.5, 7.5), mats.toon('#a0663a'));
    base.position.set(-2.4, -3.0, -1.2);
    station.add(base);
    const roofS = new THREE.Mesh(new THREE.ConeGeometry(5.6, 2.6, 4), mats.toon('#e8384f'));
    roofS.rotation.y = Math.PI / 4;
    roofS.scale.set(1.0, 1, 1.15);
    roofS.position.set(-2.4, 1.6, -1.2);
    station.add(roofS);
    const roofSnow = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.1, 4), pineSnowMat);
    roofSnow.rotation.y = Math.PI / 4;
    roofSnow.position.set(-2.4, 2.5, -1.2);
    station.add(roofSnow);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.6, 2.6), mats.toon('#1c1b29'));
    mouth.position.set(0.85, -3.4, 0);
    station.add(mouth);
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.9, 0.2),
      mats.toon('#ffd836', { emissive: '#ffaa00', emissiveIntensity: 0.5 }),
    );
    sign.position.set(-2.4, 0.6, 2.65);
    station.add(sign);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.2, 6), mats.toon('#eeeeee'));
    pole.position.set(-4.8, 2.9, 1.6);
    station.add(pole);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 0.05), mats.toon('#39d98a'));
    flag.name = 'flag';
    flag.position.set(-4.15, 4.1, 1.6);
    station.add(flag);
  }
  root.add(station);

  // --- Skiers carving down the slope, and (rarely) a yeti chasing one of them ---
  const jacketCols = ['#ff3b7d', '#ffd836', '#2c82ff', '#ff8822'];
  let skierN = 0;
  const makeSkier = (col: string) => {
    const g = new THREE.Group();
    // Tuck: a crouch (people.ts seated legs) pitched forward about the feet, downhill is +X.
    const lean = new THREE.Group();
    lean.position.set(0.1, 0.06, 0);
    lean.rotation.z = -0.5;
    g.add(lean);
    for (const sz of [-0.16, 0.16]) {
      const ski = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.12), mats.toon('#1c1b29'));
      ski.position.set(0.1, 0.03, sz);
      g.add(ski);
    }
    // Skier (people.ts) facing downhill (+X) in a tuck, arms forward on the poles.
    const s = 0.95;
    const skier = buildPerson(mats, lookFor(60 + skierN++, { shirt: col, pants: '#3a2a4d', hat: 'beanie', hatColor: col, scale: s }), { seated: true });
    skier.root.rotation.y = Math.PI / 2;
    skier.root.position.set(-0.48 * s, -0.11 * s, 0); // seated shoes sit at (z 0.48, y 0.11): put them on the pivot
    setArms(skier, { ax: -1.2, az: 0.25 });
    lean.add(skier.root);
    // Poles gripped at the hands and tucked back under the arms, shafts trailing level behind.
    for (const sz of [-0.36, 0.36]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 5), mats.toon('#d8e6f5'));
      pole.position.set(-0.435, 0.675, sz);
      pole.rotation.z = -1.1;
      lean.add(pole);
    }
    g.rotation.z = -CABLE_SLOPE;
    return g;
  };
  interface Skier {
    obj: THREE.Group;
    base: number;
    z: number;
    speed: number;
    phase: number;
  }
  const skiers: Skier[] = [
    // Lanes sit behind the haul line (z < 0) so they read on the slope above the HUD and never clip the cabin.
    { obj: makeSkier(jacketCols[0]!), base: 10, z: -4.2, speed: 2.6, phase: 0 },
    { obj: makeSkier(jacketCols[1]!), base: -6, z: -7.0, speed: 3.4, phase: 1.7 },
    { obj: makeSkier(jacketCols[2]!), base: 22, z: 1.2, speed: 2.1, phase: 3.1 },
    { obj: makeSkier(jacketCols[3]!), base: 4, z: -10.0, speed: 2.8, phase: 4.4 },
  ];
  for (const sk of skiers) root.add(sk.obj);

  const yeti = new THREE.Group();
  {
    const furMat = mats.toon('#dde9ff');
    const bodyY = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 12), furMat);
    bodyY.scale.set(1, 1.25, 0.9);
    bodyY.position.y = 1.5;
    yeti.add(bodyY);
    const headY = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 10), furMat);
    headY.position.y = 2.9;
    yeti.add(headY);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), mats.toon('#6aa8d8'));
    face.scale.set(1, 0.9, 0.5);
    face.position.set(0, 2.82, 0.42);
    yeti.add(face);
    for (const sx of [-0.14, 0.14]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), mats.toon('#12121b'));
      eye.position.set(sx, 2.92, 0.6);
      yeti.add(eye);
    }
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.06), mats.toon('#3a1a2e'));
    mouth.position.set(0, 2.68, 0.6);
    yeti.add(mouth);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Group();
      arm.name = sx < 0 ? 'armL' : 'armR';
      arm.position.set(sx * 0.95, 2.1, 0);
      const limb = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.9, 4, 8), furMat);
      limb.position.y = 0.55;
      arm.add(limb);
      yeti.add(arm);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.5, 4, 8), furMat);
      leg.position.set(sx * 0.45, 0.4, 0);
      yeti.add(leg);
    }
  }
  yeti.visible = false;
  root.add(yeti);
  const yetiArmL = yeti.getObjectByName('armL');
  const yetiArmR = yeti.getObjectByName('armR');

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = m !== slope;
      m.receiveShadow = true;
    }
  });
  addToonOutlines(root, mats, 0.036);

  const riderAnchor = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  let dist = 0;
  let riderTilt = 0;
  // Rare yeti: rolled once per ride up (renderer-only flavor, so Math.random is fine here).
  let lastPct = 0;
  let yetiAtPct = -1;
  let yetiS = 0; // slope position of the yeti once it appears
  let yetiOn = false;
  let quarry: Skier | null = null;
  const flag = station.getObjectByName('flag');

  function place(p: Prop): void {
    const s = wrapS(p.base - dist);
    if (p.kind === 'snow') {
      onSnow(s, 0, tmp);
      p.obj.position.set(tmp.x, snowYAt(tmp.x) - 0.15, p.z);
    } else if (p.kind === 'pylon') {
      onSnow(s, 0, tmp);
      p.obj.position.set(tmp.x, snowYAt(tmp.x) - 0.3, 0);
    } else {
      // Return car travels the other way, so it streams past at twice the haul speed.
      const sr = wrapS(p.base - dist * 2);
      onCable(sr, p.z, tmp);
      p.obj.position.copy(tmp);
    }
  }

  return {
    root,
    riderAnchor,
    get riderTilt() {
      return riderTilt;
    },
    update({ active, t, dt, angle, speed, pct, stalled }) {
      root.visible = active;
      if (!active) return;
      const step = Math.max(0, Math.min(0.1, dt));
      dist += Math.max(0, speed) * step;
      for (const p of props) place(p);

      // Skiers carve slaloms downhill on top of the scroll, so they pass even while we stall.
      for (const sk of skiers) {
        const sPos = wrapS(sk.base - dist - t * sk.speed);
        onSnow(sPos, 0, tmp);
        const slalom = Math.sin(t * 1.6 + sk.phase);
        sk.obj.position.set(tmp.x, snowYAt(tmp.x) + 0.02, sk.z + slalom * 0.9);
        sk.obj.rotation.y = -slalom * 0.45;
      }

      // A new ride up (progress reset) rolls the yeti: ~1 in 3 rides, somewhere mid-climb.
      if (pct + 5 < lastPct || (lastPct === 0 && pct > 0 && yetiAtPct < 0)) {
        yetiAtPct = Math.random() < YETI_CHANCE ? 25 + Math.random() * 45 : 999;
        yetiOn = false;
      }
      lastPct = pct;
      if (!yetiOn && pct >= yetiAtPct) {
        yetiOn = true;
        yetiS = 13;
        // Recruit whichever skier is furthest off screen as the yeti's (very startled) quarry, just downhill
        // of it, so nobody visibly teleports.
        let best = 0;
        for (let i = 1; i < skiers.length; i++) {
          const si = Math.abs(wrapS(skiers[i]!.base - dist - t * skiers[i]!.speed));
          if (si > Math.abs(wrapS(skiers[best]!.base - dist - t * skiers[best]!.speed))) best = i;
        }
        quarry = skiers[best]!;
        quarry.base = yetiS + 2.4 + dist + t * quarry.speed;
        quarry.z = -4.2;
      }
      if (yetiOn && quarry) {
        yetiS -= step * (Math.max(0, speed) + quarry.speed);
        yeti.visible = yetiS > -16;
        onSnow(yetiS, 0, tmp);
        const bound = Math.abs(Math.sin(t * 7));
        yeti.position.set(tmp.x, snowYAt(tmp.x) + bound * 0.5, quarry.z - 0.4);
        yeti.rotation.y = 0.5;
        if (yetiArmL) yetiArmL.rotation.z = 0.55 + Math.sin(t * 9) * 0.4;
        if (yetiArmR) yetiArmR.rotation.z = -0.55 - Math.sin(t * 9 + 1) * 0.4;
      } else {
        yeti.visible = false;
      }

      // Station rides in from up the hill during the last ~30% and docks right at 100%.
      const sStation = Math.max(0, (100 - pct) * 0.42) + 3.4;
      station.visible = sStation < 22;
      onCable(sStation, 0, tmp);
      station.position.copy(tmp);
      if (flag) flag.rotation.y = Math.sin(t * 6) * 0.35;

      // Cabin hangs plumb, with a soft pendulum sway and a little lurch when the haul stalls.
      const sway = Math.sin(t * 1.3) * 0.025 + (stalled ? Math.sin(t * 7) * 0.02 : 0);
      gondola.rotation.z = sway;
      driveWheel.rotation.z = angle * 1.6;
      for (const r of rollers) r.rotation.y = -angle * 3;
      for (let i = 0; i < links.length; i++) {
        const u = (((i / links.length + angle * 0.08) % 1) + 1) % 1;
        links[i]!.position.lerpVectors(chainA, chainB, u);
      }
      chainMat.emissiveIntensity = stalled ? 0.05 : 0.3 + Math.min(0.5, speed * 0.08);
      // Rider stands on the cabin floor and swings with it about the grip.
      const L = CABIN_H + HANGER;
      riderAnchor.set(grip.x + Math.sin(sway) * L, grip.y - Math.cos(sway) * L, root.position.z + CABIN_FLOOR.z);
      riderTilt = sway;
    },
    dispose() {
      disposeObject(root, false);
      chainMat.dispose();
    },
  };
}
