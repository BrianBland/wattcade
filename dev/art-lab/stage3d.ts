// Art Lab 3D stage: one WebGL renderer drawing every visible variant into its own tile (scissored viewports, so a
// phone never hits the WebGL context limit), one shared orbit camera (rotate one, compare all), lighting presets,
// toggleable context layers, and picking for pinned notes.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { isBuilt, type Built3D, type Study3D } from './api';
import type { Pin } from './model';

export interface Tile {
  variant: string;
  /** CSS px relative to the stage. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Compare mode: only draw columns [clipX0, clipX1) of this tile. */
  clipX0?: number;
  clipX1?: number;
}

export interface Look3D {
  light: string;
  exposure: number;
  tone: string;
  shadows: boolean;
  bg: string;
}

interface Item { group: THREE.Group; built?: Built3D; layer: string }

const TONES: Record<string, THREE.ToneMapping> = {
  aces: THREE.ACESFilmicToneMapping,
  agx: THREE.AgXToneMapping,
  neutral: THREE.NeutralToneMapping,
  none: THREE.NoToneMapping,
};
const BGS: Record<string, number> = { grey: 0x6b6f76, black: 0x050505, white: 0xf4f4f4 };

export const LIGHT_LABELS: Record<string, string> = {
  studio: 'Studio', noon: 'Noon sun', golden: 'Golden hour', overcast: 'Overcast', night: 'Night', harsh: 'Harsh', game: 'Game',
};

export class Stage3D {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(35, 1, 0.05, 2000);
  readonly controls: OrbitControls;
  private variants = new Map<string, Item>();
  private context = new Map<string, Item>();
  private rig = new THREE.Group();
  private gameAdded: THREE.Object3D[] = [];
  private env?: THREE.Texture;
  private sun?: THREE.DirectionalLight;
  private radius = 1;
  private center = new THREE.Vector3();
  private ray = new THREE.Raycaster();
  private baseFov = 35;
  private post?: { render(w: number, h: number): void; dispose?(): void };
  dirty = true;

  constructor(private host: HTMLElement, private study: Study3D) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'al-gl';
    host.prepend(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setScissorTest(true);
    this.scene.add(this.rig);
    this.controls = new OrbitControls(this.camera, host);
    this.controls.enableDamping = true;
    this.controls.addEventListener('change', () => { this.dirty = true; });
  }

  async load(): Promise<void> {
    const { study } = this;
    const box = new THREE.Box3(), tmp = new THREE.Box3();
    for (const v of study.variants) {
      let made: THREE.Object3D | Built3D;
      try { made = await v.build(); } catch (e) { console.error(`[art-lab] ${v.id} failed to build`, e); made = errorMarker(); }
      const built = isBuilt(made) ? made : { object: made };
      const group = new THREE.Group();
      group.add(built.object);
      group.visible = false;
      shadowsOn(built.object);
      this.scene.add(group);
      this.variants.set(v.id, { group, built, layer: study.layer });
      tmp.setFromObject(built.object);
      if (!tmp.isEmpty()) box.union(tmp);
    }
    const sphere = box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1) : box.getBoundingSphere(new THREE.Sphere());
    this.radius = Math.max(0.1, sphere.radius);
    this.center.copy(sphere.center);
    if (study.stage?.ground !== false) {
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(this.radius * 3, 64).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0x8c8a80, roughness: 1 }),
      );
      ground.position.y = box.isEmpty() ? 0 : box.min.y - 0.001;
      ground.receiveShadow = true;
      const group = new THREE.Group(); group.add(ground);
      this.context.set('ground', { group, layer: 'background' });
      this.scene.add(group);
    }
    for (const c of study.context ?? []) {
      const made = c.build(), built = isBuilt(made) ? made : { object: made };
      shadowsOn(built.object);
      const group = new THREE.Group(); group.add(built.object); group.visible = c.on !== false;
      this.context.set(c.id, { group, built, layer: c.layer });
      this.scene.add(group);
    }
    this.resetCamera();
  }

  resetCamera(): void {
    const cam = this.study.stage?.camera ?? this.study.stage?.views?.[0];
    if (cam) {
      this.setCamera(cam);
    } else {
      const d = this.radius / Math.sin(THREE.MathUtils.degToRad(this.baseFov / 2)) * 1.05;
      const az = THREE.MathUtils.degToRad(35), el = THREE.MathUtils.degToRad(18);
      this.controls.target.copy(this.center);
      this.camera.position.set(
        this.center.x + d * Math.cos(el) * Math.sin(az), this.center.y + d * Math.sin(el), this.center.z + d * Math.cos(el) * Math.cos(az));
    }
    const clip = this.study.stage?.clip;
    this.camera.near = clip?.near ?? this.radius * 0.02; this.camera.far = clip?.far ?? this.radius * 400;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.dirty = true;
  }

  cameraState(): { position: [number, number, number]; target: [number, number, number] } {
    const r = (n: number) => Math.round(n * 1000) / 1000;
    const p = this.camera.position, t = this.controls.target;
    return { position: [r(p.x), r(p.y), r(p.z)], target: [r(t.x), r(t.y), r(t.z)] };
  }

  setCamera(c: { position: number[]; target: number[]; fov?: number }): void {
    if (c.fov) this.baseFov = c.fov;
    this.camera.position.set(c.position[0], c.position[1], c.position[2]);
    this.controls.target.set(c.target[0], c.target[1], c.target[2]);
    this.controls.update();
    this.dirty = true;
  }

  contextIds(): Array<{ id: string; label: string; layer: string }> {
    const out = [...this.context.keys()].map((id) => {
      const c = this.study.context?.find((x) => x.id === id);
      return { id, label: c?.label ?? 'Ground', layer: this.context.get(id)!.layer };
    });
    return out;
  }

  setLayers(on: Record<string, boolean>): void {
    for (const [id, item] of this.context) item.group.visible = on[id] ?? (this.study.context?.find((c) => c.id === id)?.on !== false);
    this.dirty = true;
  }

  setLook(look: Look3D): void {
    const { renderer, scene, rig } = this;
    for (const o of this.gameAdded) o.removeFromParent();
    this.gameAdded = [];
    rig.clear();
    scene.environment = null; scene.fog = null;
    this.sun = undefined;
    const sun = (color: number, intensity: number, dir: [number, number, number]) => {
      const l = new THREE.DirectionalLight(color, intensity);
      l.position.set(...dir).normalize().multiplyScalar(this.radius * 6).add(this.center);
      l.target.position.copy(this.center);
      rig.add(l, l.target);
      this.sun ??= l;
      return l;
    };
    const hemi = (sky: number, ground: number, i: number) => rig.add(new THREE.HemisphereLight(sky, ground, i));
    let bg = 0x2a2d33;
    switch (look.light) {
      case 'noon': bg = 0x9cc8ec; hemi(0xcfe8ff, 0x6a5a40, 1.1); sun(0xfffaf0, 3.2, [0.3, 1, 0.4]); break;
      case 'golden': bg = 0xe9a877; hemi(0xffd2a0, 0x4a3a2a, 0.55); sun(0xffa152, 3, [-1, 0.25, 0.45]); break;
      case 'overcast': bg = 0xb8bec6; hemi(0xe6ecf2, 0x6a6a66, 2.2); sun(0xffffff, 0.35, [0.2, 1, 0.1]); break;
      case 'night': {
        bg = 0x0c1424; hemi(0x22365a, 0x080808, 0.4); sun(0x8aa8ff, 0.7, [0.5, 0.8, -0.6]);
        const lamp = new THREE.PointLight(0xffb060, 5 * this.radius * this.radius, this.radius * 8, 2);
        lamp.position.set(this.center.x + this.radius * 1.2, this.center.y + this.radius * 0.6, this.center.z + this.radius * 1.2);
        rig.add(lamp);
        break;
      }
      case 'harsh': bg = 0xe8f2ff; hemi(0xffffff, 0xbbbbbb, 2.4); sun(0xffffff, 6.5, [0.15, 1, 0.25]); break;
      case 'game': {
        const before = new Set(scene.children);
        const prevBg = scene.background;
        this.study.stage?.gameLight?.(scene, renderer);
        this.gameAdded = scene.children.filter((c) => !before.has(c));
        for (const c of this.gameAdded) c.traverse((o) => {
          const l = o as THREE.DirectionalLight;
          if (!l.isDirectionalLight) return;
          // keep the game's sun direction, but bring it to this stage's scale so shadows fit the asset
          l.position.sub(l.target.position).normalize().multiplyScalar(this.radius * 6).add(this.center);
          l.target.position.copy(this.center);
          if (!l.target.parent) { scene.add(l.target); this.gameAdded.push(l.target); }
          this.sun ??= l;
        });
        if (scene.background && scene.background !== prevBg && (scene.background as THREE.Color).isColor) bg = (scene.background as THREE.Color).getHex();
        else if (!this.study.stage?.gameLight) { hemi(0xffffff, 0x444444, 1); sun(0xffffff, 2.5, [0.5, 1, 0.6]); }
        break;
      }
      default: { // studio: three-point + soft room reflections
        hemi(0xffffff, 0x3a3a3a, 0.5);
        sun(0xfff4e6, 2.6, [0.6, 0.8, 0.7]);
        const fill = new THREE.DirectionalLight(0xcfe0ff, 0.8); fill.position.set(-6, 3, 4); rig.add(fill);
        const rim = new THREE.DirectionalLight(0xffffff, 1.6); rim.position.set(0, 5, -8); rig.add(rim);
        this.env ??= new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
        scene.environment = this.env;
        scene.environmentIntensity = 0.5;
      }
    }
    scene.background = new THREE.Color(BGS[look.bg] ?? bg);
    renderer.toneMapping = TONES[look.tone] ?? THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = look.exposure;
    renderer.shadowMap.enabled = look.shadows;
    const key = this.sun as THREE.DirectionalLight | undefined; // assigned inside the closures above
    if (key) {
      key.castShadow = look.shadows;
      const cam = key.shadow.camera, r = this.radius * 2.2;
      cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 0.01; cam.far = this.radius * 20;
      cam.updateProjectionMatrix();
      key.shadow.mapSize.set(2048, 2048);
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = this.radius * 0.02;
    }
    // material programs change with shadows/tone mapping
    scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true; });
    this.dirty = true;
  }

  tick(t: number): void {
    for (const item of [...this.variants.values(), ...this.context.values()]) item.built?.tick?.(t);
    this.dirty = true;
  }

  resize(): void {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (this.canvas.width !== Math.round(w * this.renderer.getPixelRatio()) || this.canvas.height !== Math.round(h * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h, false);
      this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`;
      this.dirty = true;
    }
  }

  /** Peak cost seen per variant (its own meshes only, not context or ground): draw calls and triangles. */
  readonly cost = new Map<string, { calls: number; tris: number }>();

  private measure(id: string, item: Item): void {
    let calls = 0, tris = 0;
    item.group.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!(m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) || !m.geometry) return;
      const g = m.geometry, mats = Array.isArray(m.material) ? m.material.length : 1;
      const inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : (g as THREE.InstancedBufferGeometry).instanceCount ?? 1;
      const n = g.index ? g.index.count : g.attributes.position?.count ?? 0;
      const range = Math.min(n, g.drawRange.count);
      calls += mats;
      if (m.isMesh) tris += Math.floor(range / 3) * (Number.isFinite(inst) ? inst : 1);
    });
    const prev = this.cost.get(id);
    if (!prev || calls > prev.calls || tris > prev.tris) this.cost.set(id, { calls: Math.max(calls, prev?.calls ?? 0), tris: Math.max(tris, prev?.tris ?? 0) });
  }

  render(tiles: Tile[]): void {
    this.resize();
    const { renderer } = this, H = this.host.clientHeight;
    renderer.setScissor(0, 0, this.host.clientWidth, H);
    renderer.setClearColor(0x111317, 1);
    renderer.clear();
    for (const tile of tiles) {
      const item = this.variants.get(tile.variant);
      if (!item || tile.w < 2 || tile.h < 2) continue;
      for (const v of this.variants.values()) v.group.visible = v === item;
      this.measure(tile.variant, item);
      this.aim(tile);
      const x0 = tile.x + (tile.clipX0 ?? 0), x1 = tile.x + (tile.clipX1 ?? tile.w);
      renderer.setViewport(tile.x, H - tile.y - tile.h, tile.w, tile.h);
      renderer.setScissor(x0, H - tile.y - tile.h, Math.max(0, x1 - x0), tile.h);
      if (this.study.stage?.post) {
        this.post ??= this.study.stage.post(renderer, this.scene, this.camera);
        this.post.render(tile.w, tile.h);
      } else renderer.render(this.scene, this.camera);
    }
    for (const v of this.variants.values()) v.group.visible = false;
    this.dirty = false;
  }

  /** Fit the camera to a tile; portrait tiles keep the landscape framing's width (so phones see the whole asset). */
  private aim(tile: Tile): void {
    const aspect = tile.w / tile.h, base = THREE.MathUtils.degToRad(this.baseFov);
    this.camera.aspect = aspect;
    this.camera.fov = aspect >= 1 ? this.baseFov : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(base / 2) / aspect));
    this.camera.updateProjectionMatrix();
  }

  /** Pin from a tap at (px, py) CSS px inside `tile`. */
  pick(tile: Tile, px: number, py: number): Pin {
    const x = (px - tile.x) / tile.w, y = (py - tile.y) / tile.h;
    const item = this.variants.get(tile.variant);
    const pin: Pin = { x: clamp01(x), y: clamp01(y) };
    if (!item) return pin;
    this.aim(tile);
    this.ray.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), this.camera);
    item.group.visible = true;
    const targets = [item.group, ...[...this.context.values()].filter((c) => c.group.visible).map((c) => c.group)];
    const hit = this.ray.intersectObjects(targets, true).find((h) => (h.object as THREE.Mesh).isMesh);
    item.group.visible = false;
    if (hit) {
      pin.world = [hit.point.x, hit.point.y, hit.point.z].map((n) => Math.round(n * 1000) / 1000) as [number, number, number];
      pin.hit = partName(hit.object, item.group, this.context);
      const col = (hit.object as THREE.Mesh).geometry?.getAttribute('color') as THREE.BufferAttribute | undefined;
      if (col && hit.face) pin.hit += ` (vertex colour #${new THREE.Color().fromBufferAttribute(col, hit.face.a).getHexString()})`;
    }
    return pin;
  }

  /** Where a pinned world point lands in a tile now (0..1), or null if behind the camera. */
  project(tile: Tile, world: [number, number, number]): { x: number; y: number } | null {
    this.aim(tile);
    const v = new THREE.Vector3(...world).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }

  dispose(): void {
    this.controls.dispose();
    for (const item of [...this.variants.values(), ...this.context.values()]) {
      item.built?.dispose?.();
      item.group.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        if (m.material) for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.dispose();
      });
    }
    this.env?.dispose();
    this.post?.dispose?.();
    this.renderer.dispose();
    this.canvas.remove();
  }
}

/**
 * Solid lit meshes cast; receiving stays as the asset set it, so self-shadowing matches the game. Effects don't:
 * unlit (MeshBasic), transparent or additive materials, and anything tagged `userData.noShadow`.
 */
function shadowsOn(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    const mats = [m.material].flat() as THREE.Material[];
    const fx = c.userData.noShadow || mats.some((x) => (x as THREE.MeshBasicMaterial).isMeshBasicMaterial || x.transparent || x.blending === THREE.AdditiveBlending);
    if (!fx) m.castShadow = true;
  });
}

function partName(o: THREE.Object3D, root: THREE.Object3D, context: Map<string, Item>): string {
  const names: string[] = [];
  let n: THREE.Object3D | null = o;
  while (n && n !== root) {
    for (const [id, c] of context) if (n === c.group) return ['context:' + id, ...names.reverse()].join('/');
    if (n.name) names.push(n.name);
    n = n.parent;
  }
  const mesh = o as THREE.Mesh, mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const col = (mat as THREE.MeshStandardMaterial | undefined)?.color;
  return names.reverse().join('/') || (col && !(mat as THREE.MeshStandardMaterial).vertexColors ? `mesh #${col.getHexString()}` : 'mesh');
}

function errorMarker(): THREE.Object3D {
  return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xff00ff, wireframe: true }));
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
