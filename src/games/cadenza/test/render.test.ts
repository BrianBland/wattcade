import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { estimatedAnalysis } from '../../../media/online/rolling';
import { buildTimeline } from '../../../media/mix/timeline';
import { planMix } from '../../../media/mix/plan';
import { buildTrack, extendTrack } from '../sim/track';
import { Path } from '../render/path';
import { buildTrackMeshes } from '../render/trackMesh';
import { City } from '../render/city';
import { Blocks } from '../render/blocks';
import { disposeObjects } from '../render/dispose';

function longTrack() {
  const items = [{ id: 'long', title: 'Mixtape', artist: 'Artist', analysis: estimatedAnalysis(14400) }];
  return buildTrack(buildTimeline(planMix(items, 'continuous'), items), { difficulty: 'pro', mode: 'mono', seed: 1 });
}
it('renders bounded, finite geometry near either end of a four-hour video', () => {
  const track = longTrack(), path = new Path(track);
  track.blocks = [{ t: 30, lane: 0, color: 0, zone: 0, band: 1 }, { t: 14350, lane: 0, color: 0, zone: 0, band: 1 }];
  for (const [from, to] of [[0, 120], [14300, 14400]]) {
    const world = buildTrackMeshes(path, from, to), city = new City(path, 1, from, to), blocks = new Blocks(path, from, to);
    expect((world.children[0] as THREE.Mesh).geometry.getAttribute('position').count).toBeLessThanOrEqual(2402);
    const towers = city.group.children[0] as THREE.InstancedMesh;
    expect(towers.count).toBeLessThan(1500);
    expect((blocks.group.children[0] as THREE.InstancedMesh).instanceMatrix.count).toBe(1); // capacity: only this slice's pickups
    world.traverse((o) => { const a = (o as THREE.Mesh).geometry?.getAttribute('position'); if (a) expect(Array.from(a.array).every(Number.isFinite)).toBe(true); });
    const scene = new THREE.Scene(); city.addTo(scene); city.removeFrom(scene);
    expect(scene.children).toHaveLength(0);
    disposeObjects(world, blocks.group);
  }
});
it('preserves more than the JS argument limit of ridden samples when analyzing a late window', () => {
  const old = longTrack(), next = longTrack();
  old.intensity[130000] = 0.37; old.bands[2][130000] = 0.81;
  const extended = extendTrack(old, next, 14000);
  expect(extended.intensity[130000]).toBe(0.37);
  expect(extended.bands[2][130000]).toBe(0.81);
  expect(extended.dist[140001]).toBeGreaterThan(extended.dist[140000]);
});
it('releases shared geometry/materials once and instance buffers for every removed mesh', () => {
  const texture = new THREE.Texture(), g = new THREE.BoxGeometry(), m = new THREE.MeshBasicMaterial({ map: texture }), group = new THREE.Group();
  const a = new THREE.InstancedMesh(g, m, 1), b = new THREE.InstancedMesh(g, m, 1); group.add(a, b);
  const td = vi.spyOn(texture, 'dispose'), gd = vi.spyOn(g, 'dispose'), md = vi.spyOn(m, 'dispose'), ad = vi.spyOn(a, 'dispose'), bd = vi.spyOn(b, 'dispose');
  disposeObjects(group);
  expect(td).toHaveBeenCalledTimes(1); expect(gd).toHaveBeenCalledTimes(1); expect(md).toHaveBeenCalledTimes(1);
  expect(ad).toHaveBeenCalledTimes(1); expect(bd).toHaveBeenCalledTimes(1);
});

it('art pass: one frosted mesh per band, value beads per pickup, beads hidden once caught', async () => {
  const { BLOCK } = await import('../sim/sim');
  const track = longTrack(), path = new Path(track);
  track.blocks = [
    { t: 30, lane: 0, color: 0, zone: 0, band: 0 }, { t: 31, lane: 1, color: 4, zone: 0, band: 2 },
    { t: 32, lane: -1, color: 2, zone: 0, band: 2 }, { t: 33, lane: 0, color: -1, zone: 0, band: 1 },
  ];
  const blocks = new Blocks(path, 0, 120, true), meshes = blocks.group.children as THREE.InstancedMesh[];
  // low / mid / high gems, the mine, shards, beads
  expect(meshes.slice(0, 3).map((m) => m.instanceMatrix.count)).toEqual([1, 1, 2]);
  const beads = meshes.at(-1)!;
  expect(beads.instanceMatrix.count).toBe(1 + 5 + 3);
  const scale = (i: number) => { const m = new THREE.Matrix4(); beads.getMatrixAt(i, m); return new THREE.Vector3().setFromMatrixScale(m).x; };
  const state = new Uint8Array(4), on = { absorb: vi.fn(), greyHit: vi.fn() }, v = new THREE.Vector3(), d = path.distAt(30) - 10;
  blocks.update(state, v, d, new THREE.Vector3(0, 0, -1), 20, 1 / 60, 0, on);
  expect(meshes.slice(0, 3).map((m) => m.count)).toEqual([1, 0, 2]); // all in the window near the ship (no mid gems)
  expect(beads.count).toBe(9);
  expect(scale(1)).toBe(1);
  state[1] = BLOCK.HIT;
  blocks.update(state, v, d, new THREE.Vector3(0, 0, -1), 20, 1 / 60, 0.01, on);
  for (let i = 1; i <= 5; i++) expect(scale(i)).toBe(0);
  expect(scale(0)).toBe(1);
  disposeObjects(blocks.group);
});

it('art pass stages: picked per song from a set offset, never the same twice in a row, built and removed cleanly', async () => {
  const { makeStage, stageFor, STAGE_ORDER } = await import('../render/stages');
  const kinds = Array.from({ length: 8 }, (_, n) => stageFor({ durationS: 1801 }, n));
  for (let n = 1; n < kinds.length; n++) expect(kinds[n]).not.toBe(kinds[n - 1]);
  expect(new Set(kinds)).toEqual(new Set(STAGE_ORDER));
  for (const k of STAGE_ORDER) expect(kinds.slice(0, 6).filter((x) => x === k)).toHaveLength(2); // equal shares
  expect(stageFor({ durationS: 1801 }, 3)).toBe(stageFor({ durationS: 1801 }, 3));
  const track = longTrack(), path = new Path(track), scene = new THREE.Scene();
  for (const kind of ['city', 'eclipse', 'jaws'] as const) {
    const stage = makeStage(kind, path, 0, 120);
    stage.addTo(scene);
    stage.update({ p: 10, phase: 'drop', since: 0.5, onsets: [{ t: 9.8, band: 0, s: 1 }] });
    stage.follow(new THREE.PerspectiveCamera(), new THREE.Vector3(0, 0, -1), 1);
    let tris = 0;
    scene.traverse((o) => { const g = (o as THREE.Mesh).geometry; const a = g?.getAttribute('position'); if (a) { expect(Array.from(a.array as ArrayLike<number>).every(Number.isFinite)).toBe(true); tris += a.count; } });
    expect(tris).toBeGreaterThan(0);
    stage.removeFrom(scene);
    expect(scene.children).toHaveLength(0);
  }
});

it('art pass road: obsidian deck, ladders, a gate per phrase in the window, tunnel ribs only in tunnels', async () => {
  const { ObsidianTrack } = await import('../render/obsidian');
  const track = longTrack(), path = new Path(track);
  track.phrases = [20, 50, 400];
  track.tunnel.fill(0);
  for (let i = Math.floor(60 * track.hz); i < Math.floor(80 * track.hz); i++) track.tunnel[i] = 1;
  const road = new ObsidianTrack(path, 0, 120);
  const meshes = road.group.children;
  expect(meshes.filter((o) => (o as THREE.Group).isGroup)).toHaveLength(2); // gates at 20 s and 50 s
  const ribs = meshes.find((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
  const shown = () => { let n = 0; const m = new THREE.Matrix4(); for (let i = 0; i < ribs.count; i++) { ribs.getMatrixAt(i, m); if (new THREE.Vector3().setFromMatrixScale(m).x > 0) n++; } return n; };
  road.update(10); expect(shown()).toBe(0);
  road.update(66); expect(shown()).toBeGreaterThan(5);
  road.group.traverse((o) => { const a = (o as THREE.Mesh).geometry?.getAttribute('position'); if (a) expect(Array.from(a.array as ArrayLike<number>).every(Number.isFinite)).toBe(true); });
  disposeObjects(road.group); road.dispose();
});

describe('stage transitions', () => {
  it('dip through dark across a stage change and are untouched elsewhere', async () => {
    const { stageFade } = await import('../render/stages');
    expect(stageFade(100, 120)).toBe(1);
    expect(stageFade(119.5, 120)).toBe(1);
    expect(stageFade(120, 120)).toBeCloseTo(0.15, 5); // darkest on the boundary
    expect(stageFade(119.8, 120)).toBeGreaterThan(0.15);
    expect(stageFade(120.4, 120)).toBeGreaterThan(0.15);
    expect(stageFade(120.4, 120)).toBeLessThan(1);
    expect(stageFade(121, 120)).toBe(1);
    expect(stageFade(120, 120, 0.5)).toBeCloseTo(0.5, 5);
    expect(stageFade(120, 120, 0)).toBe(1);
  });
});

it('pickups draw only the stretch of track near the ship', async () => {
  const { TrackWindow } = await import('../render/blocks');
  const n = 100, mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), n);
  const d = Float32Array.from({ length: n }, (_, i) => i * 10), phase = new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => i), 1);
  const w = new TrackWindow(mesh, d), m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) w.setMatrix(i, m.makeTranslation(i, 0, 0));
  w.track(phase);
  w.sync(-40, 2000);
  expect(mesh.count).toBe(n); // baseline: a window over everything draws everything
  w.sync(195, 405);
  expect([w.lo, w.hi, mesh.count]).toEqual([20, 41, 21]);
  mesh.getMatrixAt(0, m); expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBe(20); // the slice moved to the front
  expect(phase.array[0]).toBe(20);
  w.setMatrix(25, m.makeTranslation(-7, 0, 0)); w.sync(195, 405);
  mesh.getMatrixAt(5, m); expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBe(-7);
  w.sync(5000, 6000);
  expect(mesh.count).toBe(0);
});
