// Glow sprites drawn together. A Tesla or a Prism carries some 25 to 35 small additive sprites, and three draws each on its
// own: hundreds of draws for a late field. The sprites stay where they are and are animated as before, on a layer no
// camera sees; once a frame their places and colours go into one instanced draw per texture and order. The shader is
// three's sprite shader, fed the same numbers, so they look the same to the bit.
import * as THREE from 'three';

const UNSEEN = 31, STRIDE = 14;
const VERT = /* glsl */`
  attribute vec3 at; attribute vec3 ax; attribute vec3 ay; attribute vec4 tint; attribute float turn;
  varying vec2 vUv; flat varying vec4 vTint;
  void main() {
    vUv = uv; vTint = tint; vec4 mvPosition = vec4( at, 1.0 );
    vec2 alignedPosition = position.xy * vec2( length( ax ), length( ay ) ), rotatedPosition;
    rotatedPosition.x = cos( turn ) * alignedPosition.x - sin( turn ) * alignedPosition.y;
    rotatedPosition.y = sin( turn ) * alignedPosition.x + cos( turn ) * alignedPosition.y;
    mvPosition.xy += rotatedPosition; gl_Position = projectionMatrix * mvPosition;
  }`;
const FRAG = /* glsl */`
  uniform sampler2D map; varying vec2 vUv; flat varying vec4 vTint;
  void main() {
    vec4 diffuseColor = vTint; diffuseColor *= texture2D( map, vUv ); gl_FragColor = diffuseColor;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** a sprite the shader above draws just as three would; any other kind is left to three */
const plain = ({ material: m, center: c }: THREE.Sprite) => !!m.map && m.blending === THREE.AdditiveBlending && m.depthTest && !m.depthWrite && m.toneMapped && m.sizeAttenuation && !m.alphaMap && !m.alphaTest && c.x === 0.5 && c.y === 0.5;
/** the sprites of one texture and draw order */
class Pool {
  readonly mesh: THREE.Mesh; n = 0; private geo = new THREE.InstancedBufferGeometry(); private buf!: THREE.InstancedInterleavedBuffer; data!: Float32Array;
  constructor(map: THREE.Texture, order: number) {
    const g = this.geo; g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    this.room(64); g.instanceCount = 1; // (one of no size: the warm-up draws it)
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { map: { value: map } }, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.mesh.name = 'glows'; this.mesh.renderOrder = order; this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false;
  }
  private room(n: number) {
    const old = this.data; this.data = new Float32Array(n * STRIDE); if (old) { this.data.set(old); this.geo.dispose(); }
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer;
    let k = 0; for (const [name, size] of [['at', 3], ['ax', 3], ['ay', 3], ['tint', 4], ['turn', 1]] as const) { this.geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buf, size, k)); k += size; }
  }
  add(s: THREE.Sprite, view: ArrayLike<number>) {
    if ((this.n + 1) * STRIDE > this.data.length) this.room(this.n * 2);
    const d = this.data, m = s.matrixWorld.elements, c = s.material.color; let i = STRIDE * this.n++;
    for (let r = 0; r < 3; r++) d[i++] = view[r] * m[12] + view[r + 4] * m[13] + view[r + 8] * m[14] + view[r + 12] * m[15];
    d[i++] = m[0]; d[i++] = m[1]; d[i++] = m[2]; d[i++] = m[4]; d[i++] = m[5]; d[i++] = m[6];
    d[i++] = c.r; d[i++] = c.g; d[i++] = c.b; d[i++] = s.material.opacity; d[i] = s.material.rotation;
  }
  flush() {
    this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; if (!this.n) return;
    this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * STRIDE); this.buf.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

export class Glows {
  private pools = new Map<string, Pool>();
  constructor(private scene: THREE.Scene) {}
  private pool(s: THREE.Sprite): Pool {
    const map = s.material.map!, key = `${map.uuid}|${s.renderOrder}`; let p = this.pools.get(key);
    if (!p) { this.pools.set(key, (p = new Pool(map, s.renderOrder))); this.scene.add(p.mesh); }
    return p;
  }
  /** take over drawing the plain additive sprites under `root`; returns them, for `sync` */
  adopt(root: THREE.Object3D): THREE.Sprite[] {
    const mine: THREE.Sprite[] = [];
    root.traverse((o) => { const s = o as THREE.Sprite; if (s.isSprite && plain(s)) { s.layers.set(UNSEEN); this.pool(s); mine.push(s); } });
    return mine;
  }
  /** what is lit now, as the camera sees it: after the scene's world matrices, before rendering */
  sync(lists: Iterable<THREE.Sprite[]>, camera: THREE.Camera) {
    camera.updateMatrixWorld(); const view = camera.matrixWorldInverse.elements;
    for (const p of this.pools.values()) p.n = 0;
    for (const list of lists) for (const s of list) {
      if (!s.scale.x || s.material.opacity <= 0) continue;
      let o: THREE.Object3D | null = s; while (o && o.visible) o = o.parent;
      if (!o) this.pool(s).add(s, view);
    }
    for (const p of this.pools.values()) p.flush();
  }
  dispose() { for (const p of this.pools.values()) p.dispose(); this.pools.clear(); }
}
