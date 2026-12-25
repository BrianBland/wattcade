// Each alien wears its own colours: a burnt corpse or a shocked neighbour must not repaint the rest of its species.
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Track, type Species } from '../render3d/track';

// a canvas that paints nothing: the aliens' textures are drawn in code as their modules load
const paint = new Proxy({}, { get: (_t, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => paint }) });
const { Crowd } = await import('../render3d/crowd');

type Look = { diff: THREE.Color; emis: THREE.Color };
/** the colours each alien of the (one) chunk is drawn in, as the skins' shaders read them */
function looksOf(crowd: InstanceType<typeof Crowd>): Look[][] {
  const [skin] = (crowd as unknown as { skins: Array<{ byGroup: Array<THREE.SkinnedMesh | null>; bones: Array<{ alien: number }> }> }).skins;
  const looks = crowd.members.map((): Look[] => []);
  for (const m of skin.byGroup) {
    if (!m || m.userData.on !== undefined) continue; // (shadow-only)
    const sh = { uniforms: {} as Record<'uDiff' | 'uEmis', { value: THREE.Color[] }>, vertexShader: '', fragmentShader: '' }, seen = new Set<string>();
    (m.material as THREE.Material).onBeforeCompile(sh as never, null as never);
    const slot = m.geometry.attributes.aVar.array, bone = m.geometry.attributes.skinIndex.array;
    for (let i = 0; i < slot.length; i++) {
      const alien = skin.bones[bone[i * 4]].alien, id = alien + ':' + slot[i]; if (seen.has(id)) continue; seen.add(id);
      looks[alien].push({ diff: sh.uniforms.uDiff.value[slot[i]], emis: sh.uniforms.uEmis.value[slot[i]] });
    }
  }
  return looks;
}
const brightness = (look: Look[]) => look.reduce((n, l) => n + l.diff.r + l.diff.g + l.diff.b + l.emis.r + l.emis.g + l.emis.b, 0) / look.length;

it.each<Species>(['warrior', 'skitter', 'brood'])('a burnt %s leaves the living ones their colours', (species) => {
  const scene = new THREE.Scene(), crowd = new Crowd(scene, () => 0), track = new Track(100, (d) => ({ x: d * 0.2, z: 0 }), 0.2);
  crowd.grow(species, 3);
  const [living, burnt] = looksOf(crowd), [, b] = [1, 2, 3].map((id) => { const m = crowd.take(species, id, track, 0, () => 0); m.a.drive = 3 + id; return m; });
  let t = 0;
  const run = (n: number) => { for (let i = 0; i < n; i++) crowd.update((t += 1 / 30), 1 / 30); crowd.sync(); };
  const burn = () => { b.id = -1; b.diedAt = t; b.a.gib(new THREE.Vector3(1, 1, 1), 'fire'); };
  run(30);
  const healthy = brightness(living);
  burn(); run(120);
  for (let i = 0; i < 4; i++) { // every frame, whichever half of the crowd was posed last
    run(1);
    expect(brightness(living)).toBeGreaterThan(healthy * 0.8);
    expect(brightness(burnt)).toBeLessThan(healthy * 0.75);
  }
  for (const wait of [1, 2]) { // back from the pool as a new alien, on its turn to be posed or off it: not burnt on its first frame
    crowd.release(b); run(wait); crowd.take(species, 9, track, 0, () => 0); b.a.drive = 5; run(1);
    expect(brightness(burnt)).toBeGreaterThan(healthy * 0.8);
    burn(); run(121);
  }
});
