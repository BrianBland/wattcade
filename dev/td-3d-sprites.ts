// One draw for many sprites: every Sprite under the given roots that shares a texture and drawing state is drawn as
// an instance of one mesh running three's own sprite shader, fed per instance with exactly the numbers three would
// have uploaded for that sprite (its model-view position, its scale columns, rotation, centre, colour and opacity).
// Instances are put in three's back-to-front order at the start of every render, for whichever camera draws it, so the
// blending adds up in the same order. The sprites keep animating as before; they just move to a hidden layer.
import * as THREE from 'three';

const HIDDEN_LAYER = 31;
const SKIP = new Set(['uuid', 'id', 'name', 'version', 'userData', '_listeners', 'needsUpdate', 'color', 'opacity', 'rotation']);
function stateKey(m: THREE.SpriteMaterial, s: THREE.Sprite): string {
  const r = m as unknown as Record<string, unknown>, out: string[] = [m.type, 'order=' + s.renderOrder, 'layers=' + s.layers.mask, 'cast=' + s.castShadow];
  for (const k of Object.keys(r).sort()) {
    if (SKIP.has(k) || k.startsWith('_')) continue;
    const v = r[k];
    if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') out.push(k + '=' + v);
    else if ((v as THREE.Texture).isTexture) out.push(k + '=' + (v as THREE.Texture).uuid);
    else if ((v as THREE.Color).isColor) out.push(k + '=' + (v as THREE.Color).getHexString());
    else return m.uuid + s.uuid;
  }
  return out.join(';');
}

interface Group { mesh: THREE.Mesh; sprites: THREE.Sprite[]; geo: THREE.InstancedBufferGeometry; a: Record<string, THREE.InstancedBufferAttribute> }

export class SpriteBatcher {
  readonly meshes: THREE.Mesh[] = [];
  private groups: Group[] = [];
  constructor(scene: THREE.Scene, roots: THREE.Object3D[]) {
    const by = new Map<string, THREE.Sprite[]>();
    for (const root of roots) root.traverse((o) => {
      const s = o as THREE.Sprite; if (!s.isSprite || Array.isArray(s.material)) return;
      const m = s.material as THREE.SpriteMaterial;
      if (!m.transparent || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || s.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender || s.geometry !== SPRITE_GEO()) return;
      const k = stateKey(m, s); let l = by.get(k); if (!l) by.set(k, (l = [])); l.push(s);
    });
    for (const sprites of by.values()) {
      if (sprites.length < 2) continue;
      const n = sprites.length, src = sprites[0], geo = new THREE.InstancedBufferGeometry(), sg = SPRITE_GEO();
      geo.setIndex(sg.index); geo.setAttribute('position', sg.attributes.position); geo.setAttribute('uv', sg.attributes.uv);
      const a: Record<string, THREE.InstancedBufferAttribute> = {};
      for (const [name, size] of [['iMv', 4], ['iC0', 3], ['iC1', 3], ['iSpr', 3], ['iCol', 4]] as const) { a[name] = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size); a[name].setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a[name]); }
      geo.instanceCount = 0;
      const mat = (src.material as THREE.SpriteMaterial).clone();
      mat.onBeforeCompile = (sh) => {
        sh.vertexShader = 'attribute vec4 iMv;\nattribute vec3 iC0;\nattribute vec3 iC1;\nattribute vec3 iSpr;\nattribute vec4 iCol;\nflat varying vec4 vSprCol;\n' + sh.vertexShader
          .replace('vec4 mvPosition = modelViewMatrix[ 3 ];', 'vec4 mvPosition = iMv; vSprCol = iCol;')
          .replace('vec2 scale = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );', 'vec2 scale = vec2( length( iC0 ), length( iC1 ) );')
          .replace('( center - vec2( 0.5 ) )', '( iSpr.yz - vec2( 0.5 ) )')
          .replace(/cos\( rotation \)/g, 'cos( iSpr.x )').replace(/sin\( rotation \)/g, 'sin( iSpr.x )');
        sh.fragmentShader = 'flat varying vec4 vSprCol;\n' + sh.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vSprCol;');
      };
      mat.customProgramCacheKey = () => 'spritebatch1';
      const mesh = new THREE.Mesh(geo, mat); mesh.name = 'sprite batch'; mesh.frustumCulled = false; mesh.renderOrder = src.renderOrder;
      mesh.castShadow = mesh.receiveShadow = false; mesh.matrixAutoUpdate = false; mesh.layers.mask = src.layers.mask;
      const g: Group = { mesh, sprites, geo, a };
      for (const s of sprites) s.layers.set(HIDDEN_LAYER);
      scene.add(mesh); this.meshes.push(mesh); this.groups.push(g);
    }
    // every render (the view, each reflection cube face) fills the instances for its own camera before three sorts
    // and uploads anything
    // (a Scene's hook gets (renderer, scene, camera, renderTarget), not a mesh's arguments)
    const prev = scene.onBeforeRender as (...a: unknown[]) => void;
    (scene as unknown as { onBeforeRender: (...a: unknown[]) => void }).onBeforeRender = (...a: unknown[]) => { prev.apply(scene, a); for (const g of this.groups) if (g.mesh.visible) this.fill(g, a[2] as THREE.Camera); };
  }
  setVisible(v: boolean) { for (const m of this.meshes) m.visible = v; }
  /** this camera's instances, in three's transparent order: farthest first, then by id */
  private fill(g: Group, camera: THREE.Camera) {
    const list = this.list; list.length = 0;
    _proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    for (const s of g.sprites) {
      let o: THREE.Object3D | null = s, vis = true; while (o) { if (!o.visible) { vis = false; break; } o = o.parent; }
      if (!vis || !(s.material as THREE.SpriteMaterial).visible) continue;
      const e = s.matrixWorld.elements, x = e[12], y = e[13], z = e[14], p = _proj.elements, w = 1 / (p[3] * x + p[7] * y + p[11] * z + p[15]);
      list.push({ s, z: (p[2] * x + p[6] * y + p[10] * z + p[14]) * w });
    }
    list.sort((a, b) => (a.z !== b.z ? b.z - a.z : a.s.id - b.s.id));
    const { iMv, iC0, iC1, iSpr, iCol } = g.a, MV = iMv.array as Float32Array, C0 = iC0.array as Float32Array, C1 = iC1.array as Float32Array, SP = iSpr.array as Float32Array, CO = iCol.array as Float32Array;
    for (let i = 0; i < list.length; i++) {
      const s = list[i].s, m = s.material as THREE.SpriteMaterial, e = s.matrixWorld.elements;
      const mv = _mv.multiplyMatrices(camera.matrixWorldInverse, s.matrixWorld).elements;
      MV[i * 4] = mv[12]; MV[i * 4 + 1] = mv[13]; MV[i * 4 + 2] = mv[14]; MV[i * 4 + 3] = mv[15];
      C0[i * 3] = e[0]; C0[i * 3 + 1] = e[1]; C0[i * 3 + 2] = e[2]; C1[i * 3] = e[4]; C1[i * 3 + 1] = e[5]; C1[i * 3 + 2] = e[6];
      SP[i * 3] = m.rotation; SP[i * 3 + 1] = s.center.x; SP[i * 3 + 2] = s.center.y;
      CO[i * 4] = m.color.r; CO[i * 4 + 1] = m.color.g; CO[i * 4 + 2] = m.color.b; CO[i * 4 + 3] = m.opacity;
    }
    g.geo.instanceCount = list.length;
    for (const k in g.a) { g.a[k].clearUpdateRanges(); g.a[k].addUpdateRange(0, list.length * g.a[k].itemSize); g.a[k].needsUpdate = true; }
  }
  private list: Array<{ s: THREE.Sprite; z: number }> = [];
}
const _proj = new THREE.Matrix4(), _mv = new THREE.Matrix4();
let _spriteGeo: THREE.BufferGeometry | null = null;
/** three's shared sprite quad */
function SPRITE_GEO() { return (_spriteGeo ??= new THREE.Sprite().geometry); }
