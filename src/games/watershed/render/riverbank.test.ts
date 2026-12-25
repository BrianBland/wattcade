import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { WatershedSnapshot } from '../sim/sim';
import { Riverbank } from './riverbank';

const NX = 40, NY = 40, KINDS = ['grass', 'flower', 'reed', 'pebble', 'lily', 'lotus'] as const;
type Kind = (typeof KINDS)[number];
interface Drawn { at: string; matrix: string; size: number; tint: string }

/** A flat valley with one straight river down it, which can be moved or dried up. */
function valley() {
  const grid = () => new Float32Array(NX * NY), h = grid().fill(3);
  const snap = { nx: NX, ny: NY, coastY: NY, h, h0: h.slice(), hard: grid().fill(1) } as unknown as WatershedSnapshot;
  const water = { depth: grid(), speedAt: () => 0 };
  const bank = new Riverbank(snap, (j) => j, (i) => i);
  const meshes = Object.fromEntries(KINDS.map((k, n) => [k, bank.group.children[n] as THREE.InstancedMesh]));
  // what the graphics chip holds: whole buffers at first, then only the ranges marked for upload (as three does)
  const sent = new Map<THREE.InstancedBufferAttribute, { version: number; data: Float32Array }>();
  const upload = (a: THREE.InstancedBufferAttribute) => {
    const src = a.array as Float32Array, was = sent.get(a), data = was?.data ?? src.slice();
    if (was && was.version !== a.version) {
      for (const r of a.updateRanges.length ? a.updateRanges : [{ start: 0, count: src.length }]) data.set(src.subarray(r.start, r.start + r.count), r.start);
      a.clearUpdateRanges();
    }
    sent.set(a, { version: a.version, data });
    return data;
  };
  return {
    meshes,
    /** River at column `x` (null: dry) for `turns` rounds of growing and wilting. */
    river(x: number | null, turns: number) {
      for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) water.depth[j * NX + i] = x !== null && Math.abs(i - x) < 3 ? 0.5 : 0;
      for (let k = 0; k < turns; k++) bank.update(snap, water, () => 3, 1, k);
    },
    /** Every plant the chip is told to draw, in order. */
    drawn(k: Kind): Drawn[] {
      const mesh = meshes[k]!, m = upload(mesh.instanceMatrix), c = mesh.instanceColor && upload(mesh.instanceColor);
      return Array.from({ length: mesh.count }, (_, n) => {
        const e = m.subarray(n * 16, n * 16 + 16);
        return { at: `${e[12]},${e[14]}`, matrix: e.join(), size: Math.hypot(e[0]!, e[1]!, e[2]!), tint: c ? c.subarray(n * 3, n * 3 + 3).join() : '' };
      });
    },
  };
}

describe('riverbank plants', () => {
  it('draws only the living', () => {
    const v = valley();
    v.river(10, 10);
    for (const k of KINDS) {
      expect(v.drawn(k).length, k).toBeGreaterThan(1);
      expect(v.drawn(k).filter((p) => !(p.size > 0)), k).toEqual([]);
    }
  });

  it('still draws one plant of size zero where none grows, so its shader is ready before the first one does', () => {
    const v = valley(), bare = () => KINDS.map((k) => v.drawn(k).map((p) => p.size));
    expect(bare()).toEqual(KINDS.map(() => [0])); // as warmed up while the game loads
    for (const k of ['grass', 'flower'] as const) expect(v.meshes[k]!.instanceColor, k).not.toBeNull();
    v.river(10, 10); v.river(null, 10);
    // a little grass and a few flowers grow away from water; the rest needs a river
    expect(bare().slice(2)).toEqual([[0], [0], [0], [0]]);
  });

  it('keeps each plant its own place, size and colour while others come and go, in one fixed order', () => {
    const v = valley(), known = new Map<string, Drawn>(), order = new Map<string, string[]>(), pictures: Drawn[][][] = [];
    const living = (k: Kind) => v.drawn(k).filter((p) => p.size > 1e-6);
    let regrown = 0;
    for (const x of [10, 28, null, 14, 10]) {
      for (let k = 0; k < 9; k++) { v.river(x, 1); KINDS.forEach((kind) => v.drawn(kind)); } // half-grown rounds are uploaded too
      v.river(x, 3);
      for (const kind of KINDS) {
        const now = living(kind), seen = order.get(kind) ?? [];
        for (const p of now) {
          const was = known.get(`${kind} ${p.at}`);
          if (was) { regrown++; expect(p.tint, `${kind} at ${p.at}`).toBe(was.tint); }
          known.set(`${kind} ${p.at}`, p);
        }
        // plants seen in an earlier round are drawn in the order they had then
        const at = now.map((p) => p.at), both = new Set(seen.filter((a) => at.includes(a)));
        expect(at.filter((a) => both.has(a)), kind).toEqual(seen.filter((a) => both.has(a)));
        order.set(kind, at);
      }
      pictures.push(KINDS.map(living));
      const pads = new Set(living('lily').map((p) => p.matrix));
      for (const f of living('lotus')) expect(pads.has(f.matrix)).toBe(true); // every flower sits on its pad
    }
    expect(pictures[4]).toEqual(pictures[0]); // the river is back where it was, and so is every plant
    expect(regrown).toBeGreaterThan(500);
    expect(new Set([...known].filter(([k]) => k.startsWith('flower')).map(([, p]) => p.tint)).size).toBeGreaterThan(3);
  });

  it('uploads only the slots in use', () => {
    const v = valley();
    v.river(10, 10); KINDS.forEach((k) => v.drawn(k));
    v.river(10, 1);
    for (const k of KINDS) for (const a of [v.meshes[k]!.instanceMatrix, v.meshes[k]!.instanceColor]) {
      if (a) expect(a.updateRanges, k).toEqual([{ start: 0, count: v.meshes[k]!.count * a.itemSize }]);
    }
  });
});
