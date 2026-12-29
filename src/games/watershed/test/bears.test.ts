// @vitest-environment jsdom
// The salmon run's bears and eagles share the shapes and materials of one bear and one eagle, built while the game loads.
import * as THREE from 'three';
import { beforeAll, expect, it, vi } from 'vitest';
import { disposeTree } from '../../kit/dispose';
import { finish } from '../../kit/sliced';
import { SalmonLayer } from '../render/creatures';
import { bearWork, eagleModel, poseBear, poseEagle } from '../render/wildlife';
import type { SalmonView, WatershedSnapshot } from '../sim/sim';

type Kind = 'bear' | 'eagle';
type Predator = SalmonView['predators'][number];

/** Answers any property or call with itself: a stand-in for a 2D context. */
const paint: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : paint), apply: () => paint, set: () => true });
beforeAll(() => { HTMLCanvasElement.prototype.getContext = (() => paint) as never; });

const NX = 20, NY = 30, grid = () => new Float32Array(NX * NY);
const valley = { nx: NX, ny: NY, h: grid().fill(3), w: grid().fill(1) } as unknown as WatershedSnapshot;
const predator = (id: number, kind: Kind, more: Partial<Predator> = {}): Predator => ({ id, kind, y: 10 + id, x: 10, side: 1, lane: 0, t: 2, struck: -1, caught: 0, enter: 1, ...more }) as Predator;
const run = (...predators: Predator[]) => ({ leader: { x: 10, y: 15 }, fish: [], heading: { x: 0, y: -1 }, predators }) as unknown as SalmonView;

const bodies = (o: THREE.Object3D) => { const all: THREE.Mesh[] = []; o.traverse((x) => { if ((x as THREE.Mesh).isMesh) all.push(x as THREE.Mesh); }); return all; };
/** The bears and eagles in the scene: all but the two that are never shown. */
const seen = (l: SalmonLayer, kind: Kind) => l.group.children.filter((o) => o.visible && o.getObjectByName(kind === 'bear' ? 'jaw' : 'talons'));
/** How an animal stands: where each part is, and whether it shows. */
const pose = (o: THREE.Object3D) => { o.updateMatrixWorld(true); return bodies(o).map((m) => [m.name, m.visible, m.castShadow, ...m.matrixWorld.toArray()].join()); };
/** What it is made of: every part's material and shape. */
const made = (o: THREE.Object3D) => bodies(o).map((m) => {
  const mat = { ...(m.material as THREE.Material).toJSON(), uuid: '' }, shape = Object.entries(m.geometry.attributes).map(([k, a]) => `${k} ${Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength).toString('base64')}`);
  return JSON.stringify([mat, m.material instanceof THREE.MeshStandardMaterial, shape]);
});
function layer() { const l = new SalmonLayer('#d64545', (j) => j - NY / 2, (i) => i - NX / 2); finish(l.work); return l; }

it('builds no shape while the salmon run: a bear took longer than a picture', () => {
  const l = layer(), built = vi.spyOn(THREE.BufferGeometry.prototype, 'setAttribute');
  l.update(valley, run(predator(1, 'bear')), 0.1, 1);
  l.update(valley, run(predator(1, 'bear'), predator(2, 'bear'), predator(3, 'eagle'), predator(4, 'eagle')), 0.1, 1.1);
  expect(seen(l, 'bear')).toHaveLength(2); expect(seen(l, 'eagle')).toHaveLength(2);
  expect(built.mock.calls.filter(([name]) => name === 'color')).toEqual([]);
  built.mockRestore();
});

it.each(['bear', 'eagle'] as const)('draws each %s like one built for itself, in every pose', (kind) => {
  const l = layer(), built = kind === 'bear' ? finish(bearWork()) : eagleModel(); built.traverse((x) => { x.castShadow = true; });
  l.update(valley, run(predator(1, kind), predator(2, kind)), 0.1, 5);
  for (const o of seen(l, kind)) expect(made(o).every((m, n) => m === made(built)[n])).toBe(true);
  // two of them at different moments of their attack; each has to stand as if it were alone
  for (let k = 0; k < 40; k++) {
    const t = 2 - k * 0.1, both = [predator(1, kind, t > 0 ? { t, enter: Math.min(1, k / 10) } : { t: 0, struck: -t, caught: 1 }), predator(2, kind, { t: 3 + k * 0.05, side: -1, enter: 0.4 })];
    l.update(valley, run(...both), 0.1, 5 + k * 0.1);
    for (const o of seen(l, kind)) {
      // the same joints on the one built for itself
      built.position.copy(o.position); built.quaternion.copy(o.quaternion); built.scale.copy(o.scale);
      const from: THREE.Object3D[] = [], to: THREE.Object3D[] = []; o.traverse((x) => from.push(x)); built.traverse((x) => to.push(x));
      expect(from.map((x) => x.name)).toEqual(to.map((x) => x.name));
      from.forEach((x, n) => { to[n]!.quaternion.copy(x.quaternion); to[n]!.position.copy(x.position); to[n]!.visible = x.visible; });
      expect(pose(o)).toEqual(pose(built));
    }
  }
  const [a, b] = seen(l, kind) as [THREE.Object3D, THREE.Object3D];
  expect(pose(a)).not.toEqual(pose(b));
});

it('poses one without moving, hiding or recolouring another', () => {
  const l = layer(); l.update(valley, run(predator(1, 'bear'), predator(2, 'bear'), predator(3, 'eagle'), predator(4, 'eagle')), 0.1, 1);
  const [bear, otherBear] = seen(l, 'bear') as [THREE.Group, THREE.Group], [eagle, otherEagle] = seen(l, 'eagle') as [THREE.Group, THREE.Group];
  const look = (o: THREE.Object3D) => [pose(o), made(o)], before = [look(otherBear), look(otherEagle)], poses = [pose(bear), pose(eagle)];
  poseBear(bear, { gait: 2, stride: 1, rear: 1, swipe: 0.3, look: 1, roar: 1 });
  poseEagle(eagle, { beat: 2, flap: 1, tuck: 1, reach: 1, carrying: true });
  expect(JSON.stringify([look(otherBear), look(otherEagle)]) === JSON.stringify(before)).toBe(true);
  expect(pose(bear)).not.toEqual(poses[0]); expect(pose(eagle)).not.toEqual(poses[1]);
  expect(eagle.getObjectByName('fish')!.visible).toBe(true); expect(otherEagle.getObjectByName('fish')!.visible).toBe(false);
});

it('starts a second run, or the same one again, with animals that have not moved yet', () => {
  const one = layer(), two = layer(), start = run(predator(9, 'bear', { enter: 0.2 }));
  for (let k = 0; k < 30; k++) one.update(valley, run(predator(1, 'bear', { t: 0, struck: k * 0.1 })), 0.1, k * 0.1); // a whole attack
  one.update(valley, null, 0.1, 4);
  expect(seen(one, 'bear')).toEqual([]);
  for (const l of [one, two]) l.update(valley, start, 0.1, 5);
  expect(pose(seen(one, 'bear')[0]!)).toEqual(pose(seen(two, 'bear')[0]!));
});

it('keeps the shared shapes while animals come and go, and frees everything at the end of the ride', () => {
  const freed = new Set<unknown>(), all = new Set<unknown>();
  const l = layer(), scene = new THREE.Scene(); scene.add(l.group);
  const follow = () => scene.traverse((o) => { const m = o as THREE.Mesh; for (const x of [m.geometry, m.material as THREE.Material]) if (x && !all.has(x)) { all.add(x); x.addEventListener('dispose', () => freed.add(x)); } });
  follow();
  const kept = all.size;
  for (const id of [1, 2, 3]) { l.update(valley, run(predator(id, 'bear'), predator(id + 10, 'eagle')), 0.1, id); follow(); }
  // each eagle's shadow is its own (it fades on its own): nothing else is made or freed on the way
  expect(all.size - kept).toBe(3 * 2); expect([...freed].map((x) => (x as THREE.BufferGeometry).type)).toEqual(['CircleGeometry', 'CircleGeometry']);
  l.update(valley, null, 0.1, 9);
  expect(l.group.children.filter((o) => o.visible)).toHaveLength(3); // the school, its ring and the spray
  disposeTree(scene);
  const left = [...all].filter((x) => !freed.has(x)) as THREE.Material[];
  expect(left.map((x) => x.type)).toEqual(Array(3).fill('MeshBasicMaterial')); // the shadows of eagles that had left
});
