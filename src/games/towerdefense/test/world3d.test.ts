import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { layout } from '../render/layout';
import { toScreen } from '../render/fieldView';
import { Director, ZOOM, applyPose, toScreen3, type Stage } from '../render3d/camera';
import { toWorld } from '../render3d/env';
import { Track, speciesOf } from '../render3d/track';
import { want3d, renderPref } from '../render/view3d';
import { BAKED_LEVELS } from '../sim/baked';
import { levelGeometry } from '../sim/level';
import { FIELD_H, FIELD_W } from '../sim/road';

const level = Object.values(BAKED_LEVELS)[0];
const SIZES: Array<[number, number, number]> = [[1366, 1024, 120], [1180, 820, 96], [820, 1180, 96], [844, 390, 80], [390, 844, 90]];
const at = (cam: THREE.Camera, W: number, H: number, p: { x: number; y: number }, h = 0) => { const q = toWorld(p); return toScreen3(cam, W, H, new THREE.Vector3(q.x, h, q.z)); };
const flat = (x: number, z: number) => 0 * x * z;
function stageFor(W: number, H: number, bottom: number): Stage {
  const L = layout(W, H, { top: 0, right: 0, bottom, left: 0 }, true, level), g = levelGeometry(level);
  return { field: L.field, W, H, at: (x, y, h = 0) => { const q = toWorld({ x, y }); return new THREE.Vector3(q.x, h, q.z); }, ground: flat, turret: level.turret, pads: g.pads, ahead: g.road[Math.max(0, g.road.length - 12)], road: g.road };
}
type Snap = Parameters<Director['update']>[0];
const snap = (o: Partial<Snap> = {}): Snap => ({ phase: 'run', loading: false, padCursor: 0, workshop: null, towers: [], enemies: [], baseHp: 100, baseMaxHp: 100, ...o } as unknown as Snap);
const enemy = (id: number, x: number, y: number, progress: number, o: Record<string, unknown> = {}) => ({ id, kind: 'brute', x, y, progress, flying: false, lane: 0, route: -1, ...o });
const inBox = (cam: THREE.Camera, st: Stage, R: { x: number; y: number; w: number; h: number }, p: { x: number; y: number }, h = 0) => {
  const q = at(cam, st.W, st.H, p, h); return q.x >= R.x - 1 && q.x <= R.x + R.w + 1 && q.y >= R.y - 1 && q.y <= R.y + R.h + 1;
};

describe('3D battlefield camera', () => {
  for (const [W, H, bottom] of SIZES) {
    it(`frames the whole field inside the HUD-clear box at ${W}x${H} (overview)`, () => {
      const st = stageFor(W, H, bottom), d = new Director(), cam = new THREE.PerspectiveCamera(), R = d.rect(st);
      applyPose(cam, d.overview(st), W, H, R);
      // the road's run in from the hive starts off the map (in the cave): only its on-field part counts
      const pts = [...level.pads, level.turret, ...levelGeometry(level).road.filter((q) => q.x >= 0 && q.x <= FIELD_W && q.y >= 0 && q.y <= FIELD_H)];
      for (const p of pts) for (const h of [0, 0.5]) {
        const q = at(cam, W, H, p, h);
        expect(q.x).toBeGreaterThanOrEqual(0); expect(q.x).toBeLessThanOrEqual(W);
        expect(q.y).toBeGreaterThanOrEqual(0); expect(q.y).toBeLessThanOrEqual(H - bottom); // nothing important under the HUD
      }
    });
    it(`keeps the 2D field's orientation at ${W}x${H} (taps and the D-pad's pad steps)`, () => {
      const st = stageFor(W, H, bottom), d = new Director(), cam = new THREE.PerspectiveCamera();
      applyPose(cam, d.overview(st), W, H, d.rect(st));
      const a = { x: 30, y: 40 }, b = { x: 50, y: 70 }, A = at(cam, W, H, a), B = at(cam, W, H, b), A2 = toScreen(st.field, a), B2 = toScreen(st.field, b);
      expect(Math.sign(B.x - A.x)).toBe(Math.sign(B2.x - A2.x));
      expect(Math.sign(B.y - A.y)).toBe(Math.sign(B2.y - A2.y));
    });
  }
  const [W, H, bottom] = SIZES[1], tur = level.turret, g = levelGeometry(level);
  const roadAt = (k: number) => g.road[Math.round((g.road.length - 1) * k)];
  it('frames the front of the alien column closer than the overview (action)', () => {
    const st = stageFor(W, H, bottom), d = new Director(), cam = new THREE.PerspectiveCamera(), R = d.rect(st), ov = d.overview(st);
    const lead = roadAt(0.7), next = roadAt(0.62);
    const s = snap({ enemies: [enemy(1, lead.x, lead.y, 0.7), enemy(2, next.x, next.y, 0.62)] as never });
    for (let i = 0; i < 300; i++) d.update(s, st, 1 / 30);
    expect(d.mode).toBe('action');
    expect(d.pose!.dist).toBeLessThan(ov.dist * 0.85); expect(d.pose!.dist).toBeGreaterThanOrEqual(ov.dist / ZOOM - 1e-6);
    applyPose(cam, d.pose!, W, H, R);
    for (const p of [lead, next]) expect(inBox(cam, st, R, p)).toBe(true);
  });
  it('holds key angles along the road and keeps the front in frame as it walks', () => {
    const st = stageFor(W, H, bottom), d = new Director(), cam = new THREE.PerspectiveCamera(), R = d.rect(st);
    d.overview(st);
    expect(d.shots.length).toBeGreaterThan(2);
    const goals = new Set<string>();
    for (let k = 0.2; k < 0.9; k += 0.002) {
      const lead = roadAt(k), s = snap({ enemies: [enemy(1, lead.x, lead.y, k)] as never });
      for (let i = 0; i < 3; i++) d.update(s, st, 1 / 30);
      const v = d.actionView(s, st, d.overview(st)); goals.add(`${v.x.toFixed(3)},${v.z.toFixed(3)},${v.yaw.toFixed(3)}`);
      applyPose(cam, v, W, H, R); expect(inBox(cam, st, R, lead)).toBe(true);
    }
    // a handful of angles over the whole walk, not one per step
    expect(goals.size).toBeLessThanOrEqual(d.shots.length + 1);
  });
  it('shows the whole map while the D-pad steps, then returns to the action', () => {
    const st = stageFor(W, H, bottom), d = new Director(), ov = d.overview(st), lead = roadAt(0.7);
    const s = (pad: number) => snap({ padCursor: pad, enemies: [enemy(1, lead.x, lead.y, 0.7)] as never });
    for (let i = 0; i < 90; i++) d.update(s(0), st, 1 / 30);
    expect(d.mode).toBe('action');
    d.update(s(1), st, 1 / 30); expect(d.mode).toBe('overview');
    for (let i = 0; i < 60; i++) d.update(s(1), st, 1 / 30);
    expect(d.pose!.dist).toBeGreaterThan(ov.dist * 0.95);
    for (let i = 0; i < 60; i++) d.update(s(1), st, 1 / 30);
    expect(d.mode).toBe('action');
  });
  it('closes in on the build menu\'s pad, and stays a moment after it closes', () => {
    const st = stageFor(W, H, bottom), d = new Director(), cam = new THREE.PerspectiveCamera(), R = d.rect(st), ov = d.overview(st), pad = g.pads[3];
    const open = snap({ padCursor: -1, workshop: { pad: 3, row: 0, rows: [], idleLeft: 10, revision: 1 } as never });
    for (let i = 0; i < 120; i++) d.update(open, st, 1 / 30);
    expect(d.mode).toBe('build'); expect(d.pose!.dist).toBeLessThan(ov.dist * 0.9);
    applyPose(cam, d.pose!, W, H, R); expect(inBox(cam, st, R, pad)).toBe(true);
    d.update(snap({ padCursor: 3 }), st, 1 / 30); expect(d.mode).toBe('build');
    for (let i = 0; i < 60; i++) d.update(snap({ padCursor: 3 }), st, 1 / 30);
    expect(d.mode).toBe('overview'); // nothing on the field
  });
  it('drops behind the turret when aliens reach the base, facing up the road', () => {
    const st = stageFor(W, H, bottom), d = new Director(), cam = new THREE.PerspectiveCamera(), R = d.rect(st);
    const s = snap({ enemies: [enemy(1, tur.x + 4, tur.y - 6, 0.97)] as never });
    for (let i = 0; i < 120; i++) d.update(s, st, 1 / 30);
    expect(d.mode).toBe('last');
    applyPose(cam, d.pose!, W, H, R);
    // the turret sits nearer the bottom of the box than the road ahead
    expect(at(cam, W, H, tur).y).toBeGreaterThan(at(cam, W, H, st.ahead).y);
    expect(inBox(cam, st, R, tur)).toBe(true);
    for (let i = 0; i < 150; i++) d.update(snap(), st, 1 / 30);
    expect(d.mode).toBe('overview');
  });
  it('keeps the rider\'s own view for a while after a gesture, and pins the overview on a double tap', () => {
    const st = stageFor(W, H, bottom), d = new Director(), lead = roadAt(0.7), s = snap({ enemies: [enemy(1, lead.x, lead.y, 0.7)] as never });
    for (let i = 0; i < 30; i++) d.update(s, st, 1 / 30);
    const mine = { ...d.pose!, dist: d.pose!.dist * 0.7, yaw: d.pose!.yaw + 0.5 };
    d.setManual(mine); d.update(s, st, 1 / 30);
    expect(d.mode).toBe('free'); expect(d.pose!.yaw).toBeCloseTo(mine.yaw);
    for (let i = 0; i < 30 * 8; i++) d.update(s, st, 1 / 30);
    expect(d.mode).toBe('action');
    d.toggleOverview(); d.update(s, st, 1 / 30); expect(d.mode).toBe('overview');
    for (let i = 0; i < 300; i++) d.update(s, st, 1 / 30);
    expect(d.mode).toBe('overview');
    d.toggleOverview(); d.update(s, st, 1 / 30); expect(d.mode).toBe('action');
  });
  it('glances at a boss leaving the hive', () => {
    const st = stageFor(W, H, bottom), d = new Director(), lead = roadAt(0.5), mouth = roadAt(0.08);
    const base = [enemy(1, lead.x, lead.y, 0.5)];
    for (let i = 0; i < 30; i++) d.update(snap({ enemies: base as never }), st, 1 / 30);
    const s = snap({ enemies: [...base, enemy(9, mouth.x, mouth.y, 0.08, { kind: 'boss' })] as never });
    d.update(s, st, 1 / 30); expect(d.mode).toBe('arrival');
  });
});

describe('3D aliens', () => {
  it('maps every alien kind to a species, the boss by its brood', () => {
    expect(speciesOf('mini', 'blue')).toBe('skitter');
    expect(speciesOf('dart', 'blue')).toBe('glider');
    expect(speciesOf('brute', 'red')).toBe('warrior');
    expect(speciesOf('carrier', 'purple')).toBe('brood');
    expect(speciesOf('boss', 'red')).toBe('molten');
    expect(speciesOf('boss', 'blue')).toBe('storm');
    expect(speciesOf('boss', 'purple')).toBe('tyrant');
  });
  it('walks a track by the level distance, carrying on straight past its ends', () => {
    const tr = new Track(10, (d) => ({ x: d * 0.2, z: 0 }), 0.2);
    expect(tr.at(1).x).toBeCloseTo(1); expect(tr.at(1).tx).toBeCloseTo(1);
    expect(tr.at(3).x).toBeCloseTo(3); // past the end (2 world units)
    expect(tr.at(-1).x).toBeCloseTo(-1);
  });
});

describe('render choice', () => {
  it('defaults to 3D and stays 2D outside a browser', () => {
    expect(renderPref()).toBe('3d');
    expect(want3d()).toBe(false);
  });
});
