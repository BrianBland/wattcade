import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { WebGLAttributes } from 'three/src/renderers/webgl/WebGLAttributes.js';
import { createSpace } from '../render/space';

// The cloud texture paints on a canvas; nothing here looks at it.
const paint = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, getContext: () => paint }) });

/** A graphics chip that only remembers: three's own upload code writes into it, so its buffers hold what a real one would. */
function chip() {
  let bound: { mem: Uint8Array } | null = null, sent = 0;
  const bytes = (a: ArrayBufferView) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const gl = {
    ARRAY_BUFFER: 1, FLOAT: 2, createBuffer: () => ({ mem: new Uint8Array(0) }), deleteBuffer() {},
    bindBuffer: (_: number, b: { mem: Uint8Array }) => { bound = b; },
    bufferData: (_: number, a: ArrayBufferView) => { bound!.mem = bytes(a).slice(); sent += a.byteLength; },
    bufferSubData: (_: number, at: number, a: Float32Array, from = 0, count = a.length - from) => { const b = bytes(a.subarray(from, from + count)); bound!.mem.set(b, at); sent += b.length; },
  };
  const attributes = new (WebGLAttributes as unknown as new (gl: unknown) => { get(a: unknown): { buffer: { mem: Uint8Array } }; update(a: unknown, type: number): void })(gl);
  return {
    /** Draw every pool the way three does (a hidden mesh is skipped, an empty one is not); returns the bytes sent. */
    draw(pools: THREE.InstancedMesh[]) { sent = 0; for (const p of pools) if (p.visible) for (const a of buffers(p)) attributes.update(a, 1); return sent; },
    /** Names of the pools whose slots in use differ from what the game placed. */
    wrong: (pools: THREE.InstancedMesh[]) => pools.filter((p) => p.count && buffers(p).some((a) => {
      const n = p.count * a.itemSize, got = new Float32Array(attributes.get(a).buffer.mem.buffer, 0, n);
      return got.some((v, i) => v !== a.array[i]);
    })).map((p) => p.name),
  };
}
/** A chip after the game's warm-up, which draws every pool once and so sends each buffer whole. */
function warmed(pools: THREE.InstancedMesh[]) { const gpu = chip(); for (const p of pools) p.visible = true; gpu.draw(pools); return gpu; }
const buffers = (p: THREE.InstancedMesh) => [p.instanceMatrix, p.instanceColor, p.geometry.getAttribute('aFade')].filter((a) => !!a) as THREE.InstancedBufferAttribute[];
const inUse = (pools: THREE.InstancedMesh[]) => pools.reduce((sum, p) => sum + buffers(p).reduce((k, a) => k + p.count * a.itemSize * 4, 0), 0);

const CITY = 1, CANYON = 2, SEA = 3, ARCTIC = 4;
describe('scenery uploads', () => {
  let space: ReturnType<typeof createSpace>, pools: THREE.InstancedMesh[], pool: (name: string) => THREE.InstancedMesh, t = 0;
  /** One frame `s` along a straight route over `biome`, the next biome starting at `seam`. */
  const fly = (biome: number, s = 0, { next = biome, seam = 1e6, ground = [] as Array<{ x: number; z: number }> } = {}) =>
    space.update(t += 1 / 30, 0, 0, 9, { pose: { x: 0, z: -s, h: 0 }, f0: { x: 0, z: 0, h: 0, s: 0, biome, seed: 77 }, f1: { x: 0, z: -seam, h: 0, s: seam, biome: next, seed: 5 }, routeAhead: [] }, ground, { beatIndex: 0, bands: [0, 0, 0] });
  beforeAll(() => {
    const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#000', 1, 2); space = createSpace(scene); pools = [];
    scene.traverse((o) => { if (o instanceof THREE.InstancedMesh) pools.push(o); });
    pool = (name) => pools.find((p) => p.name === name)!;
  });

  it('draws every pool on the first frame, so no shader is built mid-ride, then skips the empty ones', () => { // (runs first)
    fly(CITY); expect(pools.some((p) => !p.count)).toBe(true); expect(pools.every((p) => p.visible)).toBe(true);
    for (const biome of [CITY, SEA, CITY]) { fly(biome, 900); for (const p of pools) expect(p.visible, p.name).toBe(p.count > 0); }
  });
  it('sends only the slots in use, and nothing for an empty pool', () => {
    const gpu = warmed(pools);
    for (const biome of [CITY, CANYON, SEA, ARCTIC]) {
      fly(biome, 900);
      const sent = gpu.draw(pools);
      expect(sent).toBe(inUse(pools));
      expect(sent).toBeGreaterThan(5_000);
    }
    expect(pool('walls').count).toBe(0);
    expect(gpu.draw(pools)).toBe(0); // drawn again with nothing new
  });
  it('shows a pool that sat empty with its new places, tints and fades', () => {
    const gpu = warmed(pools), seen = new Map<string, number[]>();
    for (const [biome, s] of [[CITY, 0], [SEA, 700], [ARCTIC, 1500], [CITY, 2600], [SEA, 3100], [CANYON, 3900], [SEA, 5200], [CITY, 6000]]) for (let k = 0; k < 6; k++) {
      fly(biome, s + k * 90, { next: (biome + 1) % 5, seam: s + 600 }); gpu.draw(pools);
      expect(gpu.wrong(pools)).toEqual([]);
      for (const n of ['walls', 'pebbles', 'carriers', 'destroyers']) seen.set(n, [...(seen.get(n) ?? []), pool(n).count]);
    }
    // Baseline: tinted and fading pools really did empty, fill again and change size.
    for (const [n, counts] of seen) { expect(counts, n).toContain(0); expect(new Set(counts).size, n).toBeGreaterThan(3); }
  });
  it('catches up after frames nobody drew, and in a second view', () => {
    const a = warmed(pools), b = warmed(pools), show = (g: ReturnType<typeof chip>) => { g.draw(pools); return g.wrong(pools); };
    fly(CITY, 0); a.draw(pools); b.draw(pools);
    fly(SEA, 800); fly(CITY, 1600); fly(CITY, 1900); // the page was hidden, or its graphics context lost
    expect(show(a)).toEqual([]);
    expect(show(b)).toEqual([]); // the other view had already used up the ranges
    fly(CITY, 2600); expect(show(b)).toEqual([]); expect(show(a)).toEqual([]);
    fly(CITY, 3300); expect(show(chip())).toEqual([]); // a restored context starts from empty buffers
    fly(SEA, 4000); expect(show(a)).toEqual([]); fly(CITY, 4800); expect(show(a)).toEqual([]); expect(show(b)).toEqual([]);
  });
  it('fills a pool that overflows to its last slot', () => {
    const gpu = warmed(pools);
    fly(SEA, 900, { ground: Array.from({ length: 40 }, (_, i) => ({ x: (i % 8) * 9 - 32, z: -20 - Math.floor(i / 8) * 14 })) });
    const barges = pool('barges'); expect(barges.count).toBe(barges.instanceMatrix.count);
    expect(space.stats().overflowed).toContain('barges');
    expect(gpu.draw(pools)).toBe(inUse(pools)); expect(gpu.wrong(pools)).toEqual([]);
  });
});
