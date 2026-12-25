// A still of the playable map, using the game's terrain, outpost and overview camera.
// Campaign stills ship as WebP. Generated maps use the same shot in a menu worker.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { disposeTree } from '../../kit/dispose';
import { levelGeometry, type TdLevel } from '../sim/level';
import { applyPose, Director } from './camera';
import { setInset, toWorld, useLevel } from './env';
import { Outpost } from './outpost';
import { buildTerrain, groundAt } from './terrain';
import { withDetail } from './three';

/** The room every map is lit by: the same each time, and a third of the work of drawing one map in software WebGL. */
const rooms = new WeakMap<THREE.WebGLRenderer, THREE.WebGLRenderTarget>();
function roomLight(renderer: THREE.WebGLRenderer) {
  let env = rooms.get(renderer);
  if (!env) {
    const pm = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
    env = pm.fromScene(room, 0.04);
    room.dispose(); pm.dispose();
    rooms.set(renderer, env);
  }
  return env;
}

export function drawPreview(renderer: THREE.WebGLRenderer, level: TdLevel, outpostCover = false) {
  const W = 560, H = 350;
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  setInset(0.16);
  useLevel(level);
  const terrain = buildTerrain({ texelsPerUnit: 24 });
  const L = terrain.zone.lighting;
  renderer.setClearColor(L.haze);
  renderer.toneMappingExposure = L.exposure * 1.04;
  const scene = new THREE.Scene();
  scene.environment = roomLight(renderer).texture; scene.environmentIntensity = L.envInt;
  const sun = new THREE.DirectionalLight(L.sunColor, L.sunInt);
  sun.position.set(...L.sunPos); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 20, bottom: -20, near: 0.1, far: 60 });
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(new THREE.HemisphereLight(L.hemiSky, L.hemiGround, L.hemiInt), sun, terrain.ground, terrain.props, terrain.outer);
  const at = (x: number, y: number, h = 0) => {
    const p = toWorld({ x, y });
    return new THREE.Vector3(p.x, groundAt(p.x, p.z) + h, p.z);
  };
  const outpost = withDetail(0.35, () => new Outpost(scene, at(level.turret.x, level.turret.y, 0.02)));
  outpost.root.scale.setScalar(1.45);
  const director = new Director(), geo = levelGeometry(level);
  const box = { x: 0, y: 0, w: W, h: H };
  const pose = director.view({ W, H, box, field: { x: 0, y: 0, k: 1, turned: true }, turret: geo.base, pads: geo.pads, road: geo.road, at, ground: groundAt });
  if (outpostCover) {
    const target = at(level.turret.x, level.turret.y, 0.85);
    Object.assign(pose, { x: target.x, y: target.y, z: target.z, yaw: -0.7, pitch: 0.38, dist: 6 });
  }
  const camera = new THREE.PerspectiveCamera();
  applyPose(camera, pose, W, H, box);
  try {
    renderer.render(scene, camera);
  } finally {
    // Hold on to the shader programs, or the next map compiles the same ones again.
    for (const program of renderer.info.programs ?? []) program.usedTimes++;
    disposeTree(scene);
    sun.shadow.dispose();
  }
}
