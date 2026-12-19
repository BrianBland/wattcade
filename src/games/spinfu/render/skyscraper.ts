// Piano Hoist skyscraper (`climb` mode: `piano_hoist`, `espresso_press`). The load climbs storey after
// storey up one tall tower instead of resetting to the street, and the camera steps out a little per floor
// (camera.ts), so the higher windows only come into view as a reward. A ~43 s wave climbs 6-11 floors, so
// every gag sits on floors 1-11 (one per storey); above that it's clouds, a blimp and the roof: a cat, a fish tank, a rider on a
// stationary bike, a chef on fire, a disco, a bubble bath, a window washer, a party dog, King Kong swatting
// at biplanes, clouds, a blimp and a rooftop hot tub under the hoist crane.
import * as THREE from 'three';
import { buildPerson, lookFor, setArms, type Person, type PersonLook } from './people';
import { CLIMB_BASE_Y, CLIMB_FLOOR_H, CLIMB_TOWER_FLOORS } from '../sim/roster';
import { addToonOutlines, disposeObject, type MatFactory } from './models';

const FLOORS = CLIMB_TOWER_FLOORS;
const H = CLIMB_FLOOR_H;
/** Tower footprint, world coords (the conveyor lane is z = 1.45; the load hangs at x = -2.35). */
const TX = -6.75;
const TZ = 1.2;
const TW = 6.2;
const TD = 5.0;
const FRONT = TZ + TD / 2;
const RIGHT = TX + TW / 2;
const ROOF_Y = CLIMB_BASE_Y + FLOORS * H;
const LOAD_X = -2.35;
const LOAD_Z = 1.45;
/** Height of the hoist hook above the load's origin. */
const LOAD_TOP = 1.25;

/** Front windows (frames, glass and the gag rooms inside) are scaled up from a 1.5 x 1.45 frame so the
 *  people in them read at the climb camera's distance; 1.45 is as big as fits between the storey ledges. */
const WIN_S = 1.45;
/** Window center for floor `f` (0 = street level), front face column `col` (0 left, 1 right). */
function frontWindow(f: number, col: 0 | 1, out: THREE.Vector3): THREE.Vector3 {
  return out.set(TX + (col === 0 ? -1.45 : 1.45), CLIMB_BASE_Y + f * H + 1.15, FRONT + 0.02);
}

export interface SkyscraperRig {
  root: THREE.Group;
  update(opts: {
    active: boolean;
    t: number;
    /** Crank angle (rad) — spins the roof crane wheel. */
    angle: number;
    /** World Y of the hoisted load (same formula as the sim: climbLoadY). */
    loadY: number;
    slipping: boolean;
    tension: number;
    /** Front-wheel pulley on the bike (world) the haul cable starts from. */
    bikePulley: THREE.Vector3;
  }): void;
  dispose(): void;
}

export function buildSkyscraperRig(mats: MatFactory): SkyscraperRig {
  const root = new THREE.Group();
  root.visible = false;
  const disposables: THREE.Material[] = [];
  const outlined = new THREE.Group(); // everything here gets cel outlines
  root.add(outlined);
  const anim: Array<(t: number) => void> = [];
  const tmp = new THREE.Vector3();
  const win = new THREE.Vector3();

  // --- Tower body with lobby, storey ledges and a cornice ---
  const body = new THREE.Mesh(new THREE.BoxGeometry(TW, ROOF_Y + 0.2, TD), mats.toon('#ffcf96'));
  body.position.set(TX, (ROOF_Y + 0.2) / 2, TZ);
  outlined.add(body);
  const lobby = new THREE.Mesh(new THREE.BoxGeometry(TW + 0.3, 2.2, TD + 0.3), mats.toon('#e8684a'));
  lobby.position.set(TX, 1.1, TZ);
  outlined.add(lobby);
  const doors = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.7, 0.1), mats.toon('#7ceeff', { emissive: '#38c8ff', emissiveIntensity: 0.3 }));
  doors.position.set(TX, 0.9, FRONT + 0.2);
  outlined.add(doors);
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(TW + 0.7, 0.6, TD + 0.7), mats.toon('#e8684a'));
  cornice.position.set(TX, ROOF_Y + 0.3, TZ);
  outlined.add(cornice);

  // --- Gag rooms (built before outlines). Each lights one front window. ---
  const roomMat = (c: string) => mats.toon(c, { emissive: c, emissiveIntensity: 0.25 });
  const gagFloors = new Set<string>();
  const room = (f: number, col: 0 | 1, color: string): THREE.Group => {
    gagFloors.add(`${f}:${col}`);
    frontWindow(f, col, win);
    const g = new THREE.Group();
    g.position.copy(win);
    g.scale.setScalar(WIN_S);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.25, 0.06), roomMat(color));
    back.position.z = 0.02;
    g.add(back);
    outlined.add(g);
    return g;
  };
  // A person (people.ts) with feet at the group origin. Room units: the window is about ±0.62, so at the
  // default 0.6 a standing figure fills it from sill to lintel.
  let figureN = 0;
  const figure = (shirt: string, skin = '#ffdfc4', look: Partial<PersonLook> = {}, seated = false, scale = 0.6) => {
    const g = new THREE.Group();
    const p = buildPerson(mats, lookFor(40 + figureN++, { shirt, skin, scale, ...look }), { seated });
    g.add(p.root);
    g.userData.person = p;
    return g;
  };

  // Floor 1: orange cat loafing on the sill, tail swishing.
  {
    const g = room(1, 1, '#ffe9b8');
    const cat = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), mats.toon('#ff9933'));
    cat.scale.set(1.3, 0.8, 0.9);
    cat.position.set(0, -0.42, 0.2);
    g.add(cat);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), mats.toon('#ff9933'));
    head.position.set(0.3, -0.26, 0.26);
    g.add(head);
    for (const ex of [0.22, 0.38]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 4), mats.toon('#ff9933'));
      ear.position.set(ex, -0.1, 0.26);
      g.add(ear);
    }
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.4, 3, 6), mats.toon('#ff9933'));
    tail.position.set(-0.4, -0.3, 0.2);
    g.add(tail);
    anim.push((t) => (tail.rotation.z = 0.6 + Math.sin(t * 3) * 0.5));
  }
  // Floor 2: fish tank with a goldfish doing laps.
  {
    const g = room(2, 0, '#4fb8ff');
    const fish = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), mats.toon('#ff8822'));
    fish.scale.set(1.4, 0.9, 0.7);
    g.add(fish);
    anim.push((t) => {
      fish.position.set(Math.sin(t * 0.9) * 0.4, Math.sin(t * 2.1) * 0.15, 0.12);
      fish.rotation.y = Math.cos(t * 0.9) > 0 ? 0 : Math.PI;
    });
  }
  // Floor 3: someone on a stationary bike, pedaling along with you.
  {
    const g = room(3, 1, '#d9f5c9');
    const p = figure('#ff3b7d', '#ffd9b8', { hairStyle: 'pony', hat: null }, true);
    p.position.set(-0.05, -0.58, 0.18);
    p.rotation.y = 0.6;
    g.add(p);
    // The bike, in the same frame as her body (person units, feet at 0, facing +Z) but without her bob.
    {
      const bk = new THREE.Group();
      bk.position.set(-0.05, -0.58, 0.18);
      bk.rotation.y = 0.6;
      bk.scale.setScalar(0.6);
      const frame = mats.toon('#2c82ff');
      const dark = mats.toon('#1c1b29');
      const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, rz = 0) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.rotation.set(rx, 0, rz);
        bk.add(m);
      };
      part(new THREE.BoxGeometry(0.3, 0.07, 1.15), frame, 0, 0.035, 0.22); // floor rail
      part(new THREE.CylinderGeometry(0.045, 0.045, 0.58, 6), frame, 0, 0.32, -0.02); // seat post
      part(new THREE.BoxGeometry(0.26, 0.07, 0.34), dark, 0, 0.6, -0.02); // saddle
      part(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 14), dark, 0, 0.3, 0.66, 0, Math.PI / 2); // flywheel
      part(new THREE.CylinderGeometry(0.045, 0.045, 0.78, 6), frame, 0, 0.66, 0.58, -0.18); // bar stem
      part(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 6), dark, 0, 1.03, 0.5, 0, Math.PI / 2); // handlebar
      g.add(bk);
    }
    const rider = p.userData.person as Person;
    setArms(rider, { ax: -1.1, az: 0.1 });
    anim.push((t) => {
      // Pedalling along with you: a bob on every stroke and a rocking head.
      p.position.y = -0.58 + Math.abs(Math.sin(t * 9)) * 0.03;
      rider.head.rotation.z = Math.sin(t * 9) * 0.12;
    });
  }
  // Floor 4: chef with a pan on fire.
  {
    const g = room(4, 0, '#fff1db');
    const chef = figure('#ffffff', '#f2bf94', { hat: 'chef', hatColor: '#ffffff', hairStyle: 'short' });
    chef.position.set(-0.25, -0.6, 0.15);
    g.add(chef);
    const chefP = chef.userData.person as Person;
    anim.push((t) => setArms(chefP, { ax: -0.3, az: 0.3 }, { ax: -1.2 + Math.sin(t * 13) * 0.25, az: 0.2 }));
    const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.15, 0.06, 10), mats.toon('#1c1b29'));
    pan.position.set(0.15, -0.05, 0.35);
    g.add(pan);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.45, 7), mats.toon('#ff5c26', { emissive: '#ff8800', emissiveIntensity: 0.8 }));
    flame.position.set(0.15, 0.2, 0.37);
    g.add(flame);
    anim.push((t) => {
      const fl = 0.8 + Math.abs(Math.sin(t * 13)) * 0.6;
      flame.scale.set(1 / Math.sqrt(fl), fl, 1 / Math.sqrt(fl));
    });
  }
  // Floor 5: DISCO — color-cycling room, spinning ball, two dancers.
  {
    const g = room(5, 1, '#c75bff');
    const back = g.children[0] as THREE.Mesh;
    const discoMat = new THREE.MeshToonMaterial({ color: '#c75bff', emissive: '#c75bff', emissiveIntensity: 0.6 });
    back.material = discoMat;
    disposables.push(discoMat);
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 0), mats.toon('#eef6ff', { emissive: '#ffffff', emissiveIntensity: 0.4 }));
    ball.position.set(0, 0.42, 0.15);
    g.add(ball);
    const d1 = figure('#ffd836');
    const d2 = figure('#39d98a', '#c68d5f');
    d1.position.set(-0.3, -0.6, 0.18);
    d2.position.set(0.3, -0.6, 0.18);
    g.add(d1, d2);
    const cols = ['#c75bff', '#ff3b7d', '#2c82ff', '#39d98a', '#ffd836'];
    const c = new THREE.Color();
    anim.push((t) => {
      const i = Math.floor(t * 4) % cols.length;
      c.set(cols[i]!);
      discoMat.color.copy(c);
      discoMat.emissive.copy(c);
      ball.rotation.y = t * 3;
      d1.position.y = -0.6 + Math.abs(Math.sin(t * 8)) * 0.1;
      d2.position.y = -0.6 + Math.abs(Math.sin(t * 8 + 1.5)) * 0.1;
      d1.rotation.z = Math.sin(t * 8) * 0.2;
      d2.rotation.z = -Math.sin(t * 8) * 0.2;
      // Disco point: one arm up, one on the hip, swapping on the beat.
      const up = Math.sin(t * 4) > 0;
      setArms(d1.userData.person as Person, { ax: 0, az: up ? 2.7 : 0.5 }, { ax: 0, az: up ? 0.5 : 2.7 });
      setArms(d2.userData.person as Person, { ax: 0, az: up ? 0.5 : 2.7 }, { ax: 0, az: up ? 2.7 : 0.5 });
    });
  }
  // Floor 6: bubble bath with a rubber duck.
  {
    const g = room(6, 0, '#bff4ff');
    const tub = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.6, 4, 8), mats.toon('#ffffff'));
    tub.rotation.z = Math.PI / 2;
    tub.position.set(0, -0.38, 0.2);
    tub.scale.set(1.25, 1, 1.25); // deeper, not wider (rotated: local y is its length)
    g.add(tub);
    const bather = figure('#ffdfc4', '#ffdfc4', { pants: '#ffdfc4', hat: null }, true);
    bather.position.set(-0.2, -0.62, 0.1);
    g.add(bather);
    const duck = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), mats.toon('#ffe01b'));
    g.add(duck);
    const bubbles: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), mats.toon('#ffffff'));
      g.add(b);
      bubbles.push(b);
    }
    anim.push((t) => {
      duck.position.set(0.25 + Math.sin(t * 1.5) * 0.06, -0.2 + Math.sin(t * 3) * 0.02, 0.3);
      bubbles.forEach((b, i) => {
        const u = (t * 0.4 + i / 4) % 1;
        b.position.set(-0.3 + i * 0.2, -0.2 + u * 0.7, 0.3);
        b.scale.setScalar(0.6 + u);
      });
    });
  }
  // Floor 8: party dog in a hat leaning out of the window, barking at the passing piano.
  {
    const g = room(8, 1, '#ffe9b8');
    // Facing out of the window, paws on the sill, barking (head bob + open mouth) with the tail going.
    const fur = mats.toon('#c98b4a');
    const muzzle = mats.toon('#f0c48e');
    const ink = mats.toon('#1a1020');
    const at = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    at(new THREE.SphereGeometry(0.3, 12, 10), fur, g, 0, -0.4, 0.16).scale.set(1, 0.8, 1.05);
    for (const px of [-0.15, 0.15]) at(new THREE.SphereGeometry(0.085, 8, 6), muzzle, g, px, -0.56, 0.44).scale.set(1, 0.7, 1.3);
    const tail = new THREE.Group();
    tail.position.set(0.22, -0.3, 0.02);
    at(new THREE.CapsuleGeometry(0.05, 0.3, 3, 6), fur, tail, 0, 0.17, 0);
    g.add(tail);
    const headG = new THREE.Group();
    headG.position.set(0, -0.06, 0.32);
    g.add(headG);
    at(new THREE.SphereGeometry(0.24, 12, 10), fur, headG, 0, 0, 0);
    at(new THREE.SphereGeometry(0.13, 10, 8), muzzle, headG, 0, -0.07, 0.2).scale.set(1.1, 0.8, 1.1);
    at(new THREE.SphereGeometry(0.05, 8, 6), ink, headG, 0, -0.01, 0.34);
    for (const ex of [-0.09, 0.09]) at(new THREE.SphereGeometry(0.038, 8, 6), ink, headG, ex, 0.07, 0.21);
    const jaw = at(new THREE.SphereGeometry(0.09, 8, 6), mats.toon('#ff6f91'), headG, 0, -0.16, 0.22);
    jaw.scale.set(1, 0.45, 0.9);
    for (const sx of [-1, 1]) {
      const ear = at(new THREE.SphereGeometry(0.11, 8, 6), mats.toon('#8a5a2e'), headG, sx * 0.22, -0.04, 0.02);
      ear.scale.set(0.5, 1.2, 0.35);
      ear.rotation.z = sx * 0.35;
    }
    const hat = at(new THREE.ConeGeometry(0.1, 0.3, 8), mats.toon('#ff3b7d'), headG, 0.07, 0.3, -0.02);
    hat.rotation.z = -0.3;
    at(new THREE.SphereGeometry(0.04, 6, 5), mats.toon('#ffd836'), hat, 0, 0.16, 0);
    anim.push((t) => {
      const bark = Math.max(0, Math.sin(t * 7));
      headG.rotation.x = -bark * 0.25;
      jaw.position.y = -0.14 - bark * 0.05;
      tail.rotation.z = Math.sin(t * 14) * 0.6;
    });
  }

  // Window washer cradle swinging off the front at floor 7.
  {
    const cradle = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 0.6), mats.toon('#ffd836'));
    cradle.add(deck);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.08), mats.toon('#ffd836'));
    rail.position.set(0, 0.5, 0.28);
    cradle.add(rail);
    const washer = figure('#2c82ff', '#d99a6c', { hat: 'cap', hatColor: '#ffd836' }, false, 0.57);
    const washerP = washer.userData.person as Person;
    washer.position.set(-0.3, 0.07, 0); // feet on the deck
    cradle.add(washer);
    const squeegee = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.08), mats.toon('#1c1b29'));
    cradle.add(squeegee);
    // Sized to the scaled-up windows; ropes run all the way up to the roof cornice.
    const CRADLE_S = 1.3;
    const cradleY = CLIMB_BASE_Y + 7 * H + 0.4;
    const ropeLen = (ROOF_Y - cradleY) / CRADLE_S;
    // Centered on the left window column, ropes down the pillars either side so they never cross a gag window.
    for (const sx of [-0.885, 0.885]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, ropeLen, 4), mats.toon('#eef6ff'));
      rope.position.set(sx, ropeLen / 2, 0);
      cradle.add(rope);
    }
    cradle.scale.setScalar(CRADLE_S);
    cradle.position.set(TX - 1.45, cradleY, FRONT + 0.4);
    outlined.add(cradle);
    anim.push((t) => {
      cradle.rotation.z = Math.sin(t * 0.8) * 0.04;
      squeegee.position.set(0.3 + Math.sin(t * 4) * 0.3, 0.95, -0.25);
      setArms(washerP, { ax: 0, az: 0.2 }, { ax: 0.4, az: 1.9 + Math.sin(t * 4) * 0.35 });
    });
  }

  // King Kong clinging to the far corner around floors 9–11 (the strong rider's finale), swatting at circling biplanes.
  {
    const kong = new THREE.Group();
    const fur = mats.toon('#4a3326');
    const torso = new THREE.Mesh(new THREE.SphereGeometry(1.1, 14, 12), fur);
    torso.scale.set(1, 1.2, 0.85);
    kong.add(torso);
    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 10), mats.toon('#7a5a45'));
    chest.scale.set(1, 1.1, 0.5);
    chest.position.set(0, 0, 0.6);
    kong.add(chest);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), fur);
    head.position.set(0, 1.45, 0.2);
    kong.add(head);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), mats.toon('#8c6a55'));
    face.scale.set(1.1, 0.9, 0.6);
    face.position.set(0, 1.35, 0.6);
    kong.add(face);
    for (const sx of [-0.17, 0.17]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), mats.toon('#ffffff'));
      eye.position.set(sx, 1.55, 0.82);
      kong.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.042, 6, 6), mats.toon('#1a1020'));
      pupil.position.set(sx * 0.85, 1.54, 0.89);
      kong.add(pupil);
    }
    {
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.16), fur);
      brow.position.set(0, 1.68, 0.76);
      brow.rotation.x = 0.3;
      kong.add(brow);
      const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mats.toon('#2a1712'));
      mouth.scale.set(1.2, 0.45, 0.4);
      mouth.position.set(0, 1.18, 0.82);
      kong.add(mouth);
    }
    // Left arm grips the building; right arm swats.
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.4, 4, 8), fur);
    grip.position.set(0.95, 0.5, -0.2);
    grip.rotation.z = -1.0;
    kong.add(grip);
    const swat = new THREE.Group();
    swat.position.set(-0.9, 0.7, 0.1);
    const swatArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.5, 4, 8), fur);
    swatArm.position.y = 0.9;
    swat.add(swatArm);
    // A big fist and a bent forearm so the swat reads as an arm, not a stick.
    const fore = new THREE.Group();
    fore.position.y = 1.75;
    fore.rotation.z = 0.7;
    const foreArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.8, 4, 8), fur);
    foreArm.position.y = 0.5;
    fore.add(foreArm);
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), mats.toon('#5c4030'));
    fist.position.y = 1.15;
    fore.add(fist);
    swat.add(fore);
    kong.add(swat);
    for (const sx of [-0.5, 0.5]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 4, 8), fur);
      leg.position.set(sx, -1.4, 0);
      kong.add(leg);
    }
    kong.position.set(TX - TW / 2 - 0.4, CLIMB_BASE_Y + 10 * H, FRONT - 0.6);
    kong.rotation.y = 0.35;
    outlined.add(kong);

    const planes: THREE.Group[] = [];
    for (let i = 0; i < 2; i++) {
      const p = new THREE.Group();
      const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.8, 4, 8), mats.toon(i === 0 ? '#e8384f' : '#ffd836'));
      fuselage.rotation.z = Math.PI / 2;
      p.add(fuselage);
      for (const wy of [-0.14, 0.18]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 1.5), mats.toon('#eef6ff'));
        wing.position.y = wy;
        p.add(wing);
      }
      const prop = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.6, 0.08), mats.toon('#1c1b29'));
      prop.position.x = 0.62;
      p.add(prop);
      p.userData.prop = prop;
      outlined.add(p);
      planes.push(p);
    }
    anim.push((t) => {
      swat.rotation.z = 0.6 + Math.sin(t * 2.2) * 0.9;
      head.rotation.y = Math.sin(t * 1.1) * 0.4;
      planes.forEach((p, i) => {
        const a = t * 0.9 + i * Math.PI;
        p.position.set(kong.position.x + Math.cos(a) * 3.6, kong.position.y + 1.0 + Math.sin(a * 2) * 0.8, kong.position.z + Math.sin(a) * 3.6);
        p.rotation.y = -a;
        (p.userData.prop as THREE.Object3D).rotation.x = t * 40;
      });
    });
  }

  // Rooftop: hot tub with a flamingo float, water tower, blinking antenna, and the hoist crane.
  const crane = new THREE.Group();
  {
    const roof = new THREE.Group();
    roof.position.set(TX, ROOF_Y + 0.6, TZ);
    const tub = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.5, 16), mats.toon('#e8f2ff'));
    tub.position.set(-1.2, 0.25, 0.8);
    roof.add(tub);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.06, 16), mats.toon('#4de6ff', { emissive: '#38c8ff', emissiveIntensity: 0.3 }));
    water.position.set(-1.2, 0.48, 0.8);
    roof.add(water);
    const flamingo = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.12, 8, 14), mats.toon('#ff82b8'));
    flamingo.rotation.x = Math.PI / 2;
    flamingo.position.set(-1.2, 0.56, 0.8);
    roof.add(flamingo);
    const towerT = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 1.4, 12), mats.toon('#a0663a'));
    towerT.position.set(1.4, 1.6, -1.2);
    roof.add(towerT);
    const towerCap = new THREE.Mesh(new THREE.ConeGeometry(0.8, 0.6, 12), mats.toon('#6b3f20'));
    towerCap.position.set(1.4, 2.6, -1.2);
    roof.add(towerCap);
    for (const lx of [0.9, 1.9]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), mats.toon('#6b3f20'));
      leg.position.set(lx, 0.45, -1.2);
      roof.add(leg);
    }
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 4.5, 6), mats.toon('#c9d3e3'));
    antenna.position.set(-2.2, 2.25, -1.6);
    roof.add(antenna);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), mats.toon('#ff2442', { emissive: '#ff0000', emissiveIntensity: 0.8 }));
    beacon.position.set(-2.2, 4.6, -1.6);
    roof.add(beacon);
    anim.push((t) => {
      flamingo.position.x = -1.2 + Math.sin(t * 0.7) * 0.3;
      beacon.visible = Math.sin(t * 4) > 0;
    });
    outlined.add(roof);

    // Crane: base on the roof edge, jib out over the hoist line, wheel right above the load.
    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.4, 0.4), mats.toon('#e82038'));
    mast.position.set(RIGHT - 0.4, ROOF_Y + 1.8, LOAD_Z);
    crane.add(mast);
    const jib = new THREE.Mesh(new THREE.BoxGeometry(LOAD_X - RIGHT + 1.4, 0.36, 0.4), mats.toon('#e82038'));
    jib.position.set((RIGHT - 0.6 + LOAD_X + 0.4) / 2, ROOF_Y + 3.0, LOAD_Z);
    crane.add(jib);
    outlined.add(crane);
  }
  const craneWheel = new THREE.Group();
  craneWheel.position.set(LOAD_X, ROOF_Y + 2.65, LOAD_Z);
  craneWheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.1, 8, 18), mats.toon('#ffd026')));
  for (let s = 0; s < 4; s++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.08), mats.toon('#ffd026'));
    sp.rotation.z = (s * Math.PI) / 4;
    craneWheel.add(sp);
  }
  outlined.add(craneWheel);

  // Pigeons along a few ledges, bobbing.
  for (const [f, x] of [[2, 1.6], [4, 2.2], [7, -2.4], [9, 1.6], [12, -0.6]] as const) {
    const pg = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), mats.toon('#8a9ab3'));
    pg.scale.set(1.3, 1, 1);
    pg.position.set(TX + x, CLIMB_BASE_Y + f * H + 0.28, FRONT + 0.35);
    outlined.add(pg);
    anim.push((t) => (pg.rotation.z = Math.max(0, Math.sin(t * 3 + f)) * 0.5));
  }

  // Clouds drift past the upper floors, front and back of the tower.
  const clouds: Array<{ obj: THREE.Group; speed: number; span: number; base: number }> = [];
  const cloudGroup = new THREE.Group();
  root.add(cloudGroup);
  const cloudMat = mats.toon('#ffffff');
  for (const [y, z, sc, speed] of [[29, -6, 1.6, 0.6], [33, 5, 1.2, 0.9], [40, -10, 2.0, 0.4], [46, 3, 1.4, 0.7], [26, -14, 2.4, 0.3]] as const) {
    const c = new THREE.Group();
    for (const [dx, dy, r] of [[0, 0, 1.2], [1.2, 0.2, 0.9], [-1.1, 0.1, 0.95], [0.4, 0.6, 0.8]] as const) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), cloudMat);
      puff.position.set(dx, dy, 0);
      c.add(puff);
    }
    c.scale.set(sc * 1.4, sc, sc);
    c.position.set(0, y, z);
    cloudGroup.add(c);
    clouds.push({ obj: c, speed, span: 36, base: y * 7 });
  }
  // Blimp cruising high above the city.
  const blimp = new THREE.Group();
  {
    const env = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 12), mats.toon('#ff3b7d'));
    env.scale.set(2.4, 1, 1);
    blimp.add(env);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 0.6, 16), mats.toon('#ffd836'));
    band.rotation.z = Math.PI / 2;
    blimp.add(band);
    const gondolaB = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.4, 0.5), mats.toon('#1c1b29'));
    gondolaB.position.y = -1.7;
    blimp.add(gondolaB);
    for (const fy of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 1.4), mats.toon('#ffd836'));
      fin.position.set(-3.4, fy * 0.5, 0);
      fin.rotation.z = fy * 0.4;
      blimp.add(fin);
    }
    blimp.position.set(0, ROOF_Y + 6, -18);
    outlined.add(blimp);
  }

  addToonOutlines(outlined, mats, 0.03);
  addToonOutlines(cloudGroup, mats, 0.04);

  // --- Instanced facade details (added after outlines; outline hulls don't support instancing) ---
  const frameGeo = new THREE.BoxGeometry(1.5 * WIN_S, 1.45 * WIN_S, 0.12);
  const glassGeo = new THREE.BoxGeometry(1.26 * WIN_S, 1.2 * WIN_S, 0.14);
  const ledgeGeo = new THREE.BoxGeometry(TW + 0.24, 0.16, TD + 0.24);
  const sideGeo = new THREE.BoxGeometry(0.12, 1.2 * WIN_S, 1.4 * 1.3);
  const frameMat = mats.toon('#ffffff');
  const glassMat = mats.toon('#7ceeff', { emissive: '#38c8ff', emissiveIntensity: 0.25 });
  const ledgeMat = mats.toon('#f0a868');
  const frames = new THREE.InstancedMesh(frameGeo, frameMat, FLOORS * 2);
  const glass = new THREE.InstancedMesh(glassGeo, glassMat, FLOORS * 2);
  const ledges = new THREE.InstancedMesh(ledgeGeo, ledgeMat, FLOORS);
  const sides = new THREE.InstancedMesh(sideGeo, glassMat, FLOORS * 2);
  const m4 = new THREE.Matrix4();
  let gi = 0;
  let si = 0;
  for (let f = 1; f < FLOORS; f++) {
    for (const col of [0, 1] as const) {
      frontWindow(f, col, win);
      // Frame sits just behind the glass so a gag room's lit panel can cover it.
      m4.makeTranslation(win.x, win.y, win.z - 0.04);
      frames.setMatrixAt(gi, m4);
      // Gag rooms keep the frame but drop the glass so their lit interior shows.
      if (!gagFloors.has(`${f}:${col}`)) {
        m4.makeTranslation(win.x, win.y, win.z + 0.01);
        glass.setMatrixAt(gi, m4);
      } else {
        m4.makeScale(0, 0, 0);
        glass.setMatrixAt(gi, m4);
      }
      gi++;
    }
    m4.makeTranslation(TX, CLIMB_BASE_Y + f * H, TZ);
    ledges.setMatrixAt(f, m4);
    for (const dz of [-1.2, 1.2]) {
      m4.makeTranslation(RIGHT + 0.02, CLIMB_BASE_Y + f * H + 1.15, TZ + dz);
      sides.setMatrixAt(si++, m4);
    }
  }
  frames.count = gi;
  glass.count = gi;
  sides.count = si;
  m4.makeScale(0, 0, 0);
  ledges.setMatrixAt(0, m4);
  for (const im of [frames, glass, ledges, sides]) {
    im.instanceMatrix.needsUpdate = true;
    root.add(im);
  }

  // --- Hoist cables (live) ---
  const cableMat = new THREE.MeshToonMaterial({ color: '#eef6ff', emissive: '#ffd836', emissiveIntensity: 0.2 });
  disposables.push(cableMat);
  const cableGeo = new THREE.CylinderGeometry(0.06, 0.06, 1, 6);
  const haul = new THREE.Mesh(cableGeo, cableMat);
  const drop = new THREE.Mesh(cableGeo, cableMat);
  root.add(haul, drop);
  const upVec = new THREE.Vector3(0, 1, 0);
  const wheelTop = new THREE.Vector3(LOAD_X + 0.5, ROOF_Y + 2.65, LOAD_Z);

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.name !== '__outline') {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });

  return {
    root,
    update({ active, t, angle, loadY, slipping, tension, bikePulley }) {
      root.visible = active;
      if (!active) return;
      for (const fn of anim) fn(t);
      craneWheel.rotation.z = angle * 1.1;
      for (const c of clouds) {
        const x = ((((c.base + t * c.speed) % c.span) + c.span) % c.span) - c.span / 2 - 4;
        c.obj.position.x = x;
      }
      blimp.position.x = -14 + ((t * 0.5) % 40);

      // Haul line: bike pulley -> crane wheel; drop line: crane wheel -> hook on the load.
      tmp.subVectors(wheelTop, bikePulley);
      haul.position.copy(bikePulley).addScaledVector(tmp, 0.5);
      haul.scale.set(1, tmp.length(), 1);
      haul.quaternion.setFromUnitVectors(upVec, tmp.normalize());
      const hookY = loadY + LOAD_TOP;
      const dropLen = Math.max(0.2, craneWheel.position.y - hookY);
      drop.position.set(LOAD_X, hookY + dropLen / 2, LOAD_Z);
      drop.scale.set(1, dropLen, 1);
      if (slipping) {
        cableMat.color.set('#ff6b2b');
        cableMat.emissive.set('#ff2442');
        cableMat.emissiveIntensity = 0.55 + Math.abs(Math.sin(t * 22)) * 0.45;
      } else {
        cableMat.color.set('#eef6ff');
        cableMat.emissive.set('#ffd836');
        cableMat.emissiveIntensity = 0.2 + tension * 0.5;
      }
    },
    dispose() {
      disposeObject(root, false);
      for (const d of disposables) d.dispose();
      for (const im of [frames, glass, ledges, sides]) im.dispose();
    },
  };
}
