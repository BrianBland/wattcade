import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createMatFactory } from '../render/models';
import { buildCrowd, buildPerson, lookFor, type CrowdSeat } from '../render/people';

/** World positions of every hand instance (crowd hands are the InstancedMesh with 2 instances per person). */
function handsAndHeads(crowd: ReturnType<typeof buildCrowd>, n: number) {
  const meshes = crowd.group.children.filter((c): c is THREE.InstancedMesh => (c as THREE.InstancedMesh).isInstancedMesh && c.name !== '__outline');
  const hands = meshes.find((m) => m.count === n * 2)!;
  const head = meshes.find((m) => m.geometry.type === 'SphereGeometry' && m.count === n)!;
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const at = (mesh: THREE.InstancedMesh, i: number) => {
    mesh.getMatrixAt(i, m);
    return p.setFromMatrixPosition(m).clone();
  };
  return {
    hands: Array.from({ length: n * 2 }, (_, i) => at(hands, i)),
    heads: Array.from({ length: n }, (_, i) => at(head, i)),
  };
}

describe('people', () => {
  const mats = createMatFactory();
  const seats: CrowdSeat[] = Array.from({ length: 12 }, (_, i) => ({ x: i * 1.1, y: 0, z: 0, seated: i % 2 === 0 }));

  it('draws a whole crowd in a fixed handful of instanced draw calls', () => {
    const small = buildCrowd(mats, seats.slice(0, 3), 1);
    const big = buildCrowd(mats, [...seats, ...seats, ...seats], 1);
    const calls = (c: ReturnType<typeof buildCrowd>) => c.group.children.length;
    expect(calls(big)).toBeLessThanOrEqual(40);
    expect(calls(big) - calls(small)).toBeLessThanOrEqual(10); // only extra hair/hat styles, never per person
    small.dispose();
    big.dispose();
  });

  it('hangs hands low when idle, throws them overhead to cheer, and brings them to the face to gasp', () => {
    const crowd = buildCrowd(mats, seats, 2);
    const n = seats.length;
    // Idle baseline: hands down, bar the odd idle waver.
    crowd.update(10, { cheer: 0, gasp: 0 });
    let { hands, heads } = handsAndHeads(crowd, n);
    expect(hands.filter((h, k) => h.y > heads[k >> 1]!.y).length).toBeLessThanOrEqual(Math.ceil(n * 0.25));
    const idleBelow = hands.filter((h, k) => h.y < heads[k >> 1]!.y - 0.25).length;
    expect(idleBelow).toBeGreaterThan(n); // most hands genuinely hang (some clap in front)
    // Full cheer (after the mood eases in): every hand above its head.
    for (let t = 10; t < 13; t += 0.05) crowd.update(t, { cheer: 1, gasp: 0 });
    ({ hands, heads } = handsAndHeads(crowd, n));
    for (let i = 0; i < n; i++) for (const h of [hands[i * 2]!, hands[i * 2 + 1]!]) expect(h.y).toBeGreaterThan(heads[i]!.y);
    // Full gasp: hands up near the face, in front of it.
    for (let t = 13; t < 17; t += 0.05) crowd.update(t, { cheer: 0, gasp: 1 });
    ({ hands, heads } = handsAndHeads(crowd, n));
    for (let i = 0; i < n; i++) {
      for (const h of [hands[i * 2]!, hands[i * 2 + 1]!]) {
        expect(h.distanceTo(heads[i]!)).toBeLessThan(0.55);
        expect(h.z).toBeGreaterThan(heads[i]!.z);
      }
    }
    crowd.dispose();
  });

  it('half a mood makes about half the crowd react fully instead of everyone halfway (no T-poses)', () => {
    const crowd = buildCrowd(mats, seats, 4);
    const n = seats.length;
    for (let t = 0; t < 4; t += 0.05) crowd.update(t, { cheer: 0.5, gasp: 0 });
    const { hands, heads } = handsAndHeads(crowd, n);
    let up = 0;
    let level = 0;
    for (let i = 0; i < n; i++) {
      const h = hands[i * 2 + 1]!;
      const shoulderY = heads[i]!.y - 0.28;
      if (h.y > heads[i]!.y) up++;
      else if (Math.abs(h.y - shoulderY) < 0.12) level++;
    }
    expect(up).toBeGreaterThan(0);
    expect(up).toBeLessThan(n);
    expect(level).toBeLessThanOrEqual(1);
    crowd.dispose();
  });

  it('varies looks deterministically', () => {
    expect(lookFor(5)).toEqual(lookFor(5));
    const shirts = new Set(Array.from({ length: 30 }, (_, i) => lookFor(i).shirt));
    const styles = new Set(Array.from({ length: 30 }, (_, i) => lookFor(i).hairStyle));
    expect(shirts.size).toBeGreaterThan(5);
    expect(styles.size).toBeGreaterThan(3);
    const p = buildPerson(mats, lookFor(3, { hat: 'chef' }));
    expect(p.armL.parent).toBeTruthy();
    expect(p.head.children.length).toBeGreaterThanOrEqual(3); // head, face, hat (+hair)
  });
});
