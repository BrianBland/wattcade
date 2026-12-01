// Power cables on a 3D map, routed exactly as the 2D game routes them (src/games/towerdefense/render/cables.ts): from
// under the turret deck to each built pad as a tree (each cable splices off the nearest one already laid, so
// neighbours share a trunk), never across bare road. They cross it only clamped along a bridge deck's outside edge, or
// through a culvert under a steel plate. Armoured rubber laid on the ground, held by staples, strapped where cables
// share a trunk, with splice boxes at the branches and a socket and lamp where each cable meets its tower.
// The lamp shows the power state as in 2D (cableArt.ts lampLook): steady green when ok, amber blink when low, red when
// stalled; overclocked charges the cables cyan and overdrive makes them hot, both with pulses running to the towers.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cablePlan, lampLook, type PowerKind } from '../src/games/towerdefense/render/cableArt';
import { culvertPlates } from '../src/games/towerdefense/render/cables';
import type { TdLevel } from '../src/games/towerdefense/sim/level';
import type { Pt } from '../src/games/towerdefense/sim/road';
import { BRIDGES, K, ROAD_HALF, spanHalf, toWorld } from './td-3d-env';
import { M } from './td-3d-tesla';
import { V } from './td-3d-util';

const RUBBER = new THREE.MeshStandardMaterial({ color: 0x15191c, roughness: 0.55, metalness: 0.15, emissive: new THREE.Color(0, 0, 0) });
/** the cable's armour as each power state shows it: cold, charged (overclocked) or hot (overdrive) */
const LOOK: Record<'cold' | 'charged' | 'hot', { color: number; emissive: THREE.Color }> = {
  cold: { color: 0x15191c, emissive: new THREE.Color(0, 0, 0) },
  charged: { color: 0x10323c, emissive: new THREE.Color(0.003, 0.035, 0.05) },
  hot: { color: 0x3b1806, emissive: new THREE.Color(0.22, 0.05, 0.008) },
};
const PULSE = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 3.4, 4) });
const LAMP = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 3, 1.3) });

export interface Cables { root: THREE.Group; update(t: number, power: PowerKind): void }

/** where a bridge deck carries a cable along its side: the deck's height there, and the point moved out to just past
 *  the truss (the 2D route runs along the deck edge; the 3D truss stands a little wider) */
function onDeck(x: number, z: number): { y: number; x: number; z: number } | null {
  for (const b of BRIDGES) {
    const dx = x - b.x, dz = z - b.z, along = dx * b.tx + dz * b.tz, across = dx * -b.tz + dz * b.tx, L = spanHalf() + 0.15;
    if (Math.abs(along) > L || Math.abs(across) > ROAD_HALF + 1.2) continue;
    const side = Math.sign(across) || 1, out = (ROAD_HALF + 0.1 + 0.03) + 0.06; // outside the truss's bottom chord
    return { y: b.top - 0.05, x: b.x + b.tx * along - b.tz * side * out, z: b.z + b.tz * along + b.tx * side * out };
  }
  return null;
}

/** a game-space polyline as world points every `step`, laid on the ground (or a deck's side) at height `lift` */
function lay(pts: readonly Pt[], ground: (x: number, z: number) => number, lift: number, step = 0.12): THREE.Vector3[] {
  const w = pts.map((p) => toWorld(p)), out: THREE.Vector3[] = [];
  for (let i = 1; i < w.length; i++) {
    const a = w[i - 1], b = w[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let j = i === 1 ? 0 : 1; j <= n; j++) {
      const x = a.x + (b.x - a.x) * (j / n), z = a.z + (b.z - a.z) * (j / n), d = onDeck(x, z);
      out.push(d ? V(d.x, d.y, d.z) : V(x, ground(x, z) + lift, z));
    }
  }
  // drop near-duplicates (the deck clamp can fold a few points onto one)
  return out.filter((p, i) => i === 0 || p.distanceToSquared(out[i - 1]) > 1e-6);
}

export function buildCables(level: TdLevel, built: ReadonlySet<number>, ground: (x: number, z: number) => number): Cables {
  const root = new THREE.Group(); root.name = 'cables';
  const plan = cablePlan(level, built);
  const tubes: THREE.BufferGeometry[] = [], steel: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], brass: THREE.BufferGeometry[] = [];
  const runs: Array<{ curve: THREE.CatmullRomCurve3; len: number }> = [];
  const place = (g: THREE.BufferGeometry, at: THREE.Vector3, dir: THREE.Vector3, up = V(0, 1, 0)) => {
    const x = new THREE.Vector3().crossVectors(up, dir).normalize(), y = new THREE.Vector3().crossVectors(dir, x).normalize();
    return g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, dir).setPosition(at));
  };
  for (const piece of plan.pieces) {
    const r = 0.034 + 0.01 * Math.sqrt(piece.load), pts = lay(piece.pts, ground, r * 0.75);
    if (pts.length < 2) continue;
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), len = curve.getLength();
    tubes.push(new THREE.TubeGeometry(curve, Math.max(4, Math.ceil(len / 0.1)), r, 6));
    runs.push({ curve, len });
    // staples pinning it to the ground (not on a deck: clamps there), straps where it carries more than one tower
    for (let d = 0.35; d < len - 0.2; d += 0.7) {
      const u = d / len, at = curve.getPointAt(u), dir = curve.getTangentAt(u).normalize();
      if (piece.bridge && onDeck(at.x, at.z)) { // a clamp bolted to the truss
        dark.push(place(new THREE.BoxGeometry(r * 2.6, r * 3, 0.03), at.clone(), dir));
        continue;
      }
      steel.push(place(new THREE.TorusGeometry(r * 1.25, 0.006, 3, 8, Math.PI), at.clone().setY(at.y - r * 0.6), dir));
      if (piece.load > 1) brass.push(place(new THREE.CylinderGeometry(r * 1.2, r * 1.2, 0.025, 8, 1, true).rotateX(Math.PI / 2), at.clone(), dir));
    }
  }
  // splice boxes where a cable branches off another
  for (const s of plan.splices) {
    const w = toWorld(s.at), y = ground(w.x, w.z), dir = V(-Math.sin(s.dir), 0, Math.cos(s.dir)); // game (cos, sin) → world (-sin, cos)
    dark.push(place(new THREE.BoxGeometry(0.09, 0.06, 0.13), V(w.x, y + 0.03, w.z), dir));
    brass.push(place(new THREE.CylinderGeometry(0.012, 0.012, 0.012, 6).rotateX(Math.PI / 2), V(w.x, y + 0.064, w.z), V(0, 1, 0), V(1, 0, 0)));
  }
  // culverts: a steel plate over the road where a cable passes under it
  for (const c of culvertPlates(level)) {
    const w = toWorld(c), h = V(-Math.sin(c.angle), 0, Math.cos(c.angle));
    steel.push(place(new THREE.BoxGeometry(c.across * K, 0.025, c.along * K * 0.6), V(w.x, ground(w.x, w.z) + 0.012, w.z), h));
  }
  // a socket where each tower's cable enters its clearing, with its lamp
  const lamps: THREE.BufferGeometry[] = [];
  for (const s of plan.sockets) {
    const w = toWorld(s.at), y = ground(w.x, w.z), dir = V(-Math.sin(s.dir), 0, Math.cos(s.dir));
    dark.push(place(new THREE.BoxGeometry(0.1, 0.08, 0.08), V(w.x, y + 0.04, w.z), dir));
    lamps.push(new THREE.SphereGeometry(0.022, 8, 6).translate(w.x, y + 0.095, w.z));
    steel.push(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 10).translate(w.x, y + 0.083, w.z));
  }
  const mesh = (gs: THREE.BufferGeometry[], m: THREE.Material, cast = true) => {
    if (!gs.length) return null;
    const o = new THREE.Mesh(mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k); return g; }))!, m);
    o.castShadow = cast; o.receiveShadow = true; root.add(o); return o;
  };
  mesh(tubes, RUBBER); mesh(steel, M.steel); mesh(dark, M.dark); mesh(brass, M.brass);
  const lampMesh = mesh(lamps, LAMP, false); if (lampMesh) lampMesh.userData.live = true; // (not baked: it blinks)
  // pulses: power strokes running out to the towers when overclocked or in overdrive
  const total = runs.reduce((s, r) => s + r.len, 0), N = Math.max(1, Math.ceil(total / 0.9));
  const pulses = new THREE.InstancedMesh(new THREE.SphereGeometry(0.028, 8, 6), PULSE, N); pulses.castShadow = false; pulses.visible = false; pulses.frustumCulled = false; pulses.userData.live = true; root.add(pulses);
  const m4 = new THREE.Matrix4(), cold = new THREE.Color(), lampHot = new THREE.Color();
  let look = '';
  return {
    root,
    update(t, power) {
      const L = lampLook({ kind: power, amount: 0.6 }, t);
      lampHot.set(L.color).multiplyScalar(0.4 + 2.6 * L.on); LAMP.color.copy(lampHot); if (lampMesh) lampMesh.visible = L.on > 0.05;
      const want = power === 'over' ? 'charged' : power === 'overdrive' ? 'hot' : 'cold';
      if (want !== look) { look = want; RUBBER.color.setHex(LOOK[want].color); RUBBER.emissive.copy(LOOK[want].emissive); PULSE.color.copy(want === 'hot' ? cold.setRGB(4, 2.2, 0.6) : cold.setRGB(1.4, 3.4, 4)); }
      pulses.visible = L.pulses;
      if (!L.pulses) return;
      let i = 0; const speed = power === 'overdrive' ? 2.4 : 1.5;
      for (const r of runs) for (let d = ((t * speed) % 0.9); d < r.len && i < N; d += 0.9) { m4.makeTranslation(r.curve.getPointAt(d / r.len).add(V(0, 0.012, 0))); pulses.setMatrixAt(i++, m4); }
      pulses.count = i; pulses.instanceMatrix.needsUpdate = true;
    },
  };
}
