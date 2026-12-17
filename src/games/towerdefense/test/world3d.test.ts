import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { layout } from '../render/layout';
import { Director, FREE_S, INTRO_S, ZOOM, applyPose, toScreen3, type Stage } from '../render3d/camera';
import { mirrors, setMap, toWorld, useLevel } from '../render3d/env';
import { Track, speciesOf } from '../render3d/track';
import { broodMaterials } from '../render3d/kit';
import { ATMO_STYLES, BiomeAtmosphere } from '../render3d/atmosphere';
import { zoneOf, type ZoneId } from '../render3d/zones';
import { BAKED_LEVELS } from '../sim/baked';
import { levelGeometry } from '../sim/level';
import { FIELD_H, FIELD_W } from '../sim/road';

const level = Object.values(BAKED_LEVELS)[0];
const SIZES: Array<[number, number, number]> = [[1366, 1024, 120], [1180, 820, 96], [820, 1180, 96], [844, 390, 80], [390, 844, 90]];
const at = (cam: THREE.Camera, W: number, H: number, p: { x: number; y: number }, h = 0) => { const q = toWorld(p); return toScreen3(cam, W, H, new THREE.Vector3(q.x, h, q.z)); };
const flat = (x: number, z: number) => 0 * x * z;
function stageFor(W: number, H: number, bottom: number): Stage {
  const L = layout(W, H, { top: 0, right: 0, bottom, left: 0 }, true, level), g = levelGeometry(level);
  return { field: L.field, W, H, at: (x, y, h = 0) => { const q = toWorld({ x, y }); return new THREE.Vector3(q.x, h, q.z); }, ground: flat, turret: level.turret, pads: g.pads, road: g.road, box: (L as { area: Stage['box'] }).area };
}
type Snap = Parameters<Director['update']>[0];
const snap = (o: Partial<Snap> = {}): Snap => ({ phase: 'run', loading: false, padCursor: 0, workshop: null, towers: [], enemies: [], baseHp: 100, baseMaxHp: 100, ...o } as unknown as Snap);
const enemy = (id: number, x: number, y: number, progress: number, o: Record<string, unknown> = {}) => ({ id, kind: 'brute', x, y, progress, flying: false, lane: 0, route: -1, ...o });
const inBox = (cam: THREE.Camera, st: Stage, R: { x: number; y: number; w: number; h: number }, p: { x: number; y: number }, h = 0) => {
  const q = at(cam, st.W, st.H, p, h); return q.x >= R.x - 1 && q.x <= R.x + R.w + 1 && q.y >= R.y - 1 && q.y <= R.y + R.h + 1;
};

describe('3D battlefield camera', () => {
  const onMap = (q: { x: number; y: number }) => q.x >= 0 && q.x <= FIELD_W && q.y >= 0 && q.y <= FIELD_H;
  for (const [W, H, bottom] of SIZES) {
    it(`frames the whole map inside the HUD-clear play box at ${W}x${H} (the view)`, () => {
      const st = stageFor(W, H, bottom), d = new Director(), cam = new THREE.PerspectiveCamera(), R = d.rect(st);
      applyPose(cam, d.view(st), W, H, R);
      // the road's run in from the hive starts off the map (in the cave): only its on-field part counts
      const pts = [...level.pads, level.turret, ...levelGeometry(level).road.filter(onMap)];
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) for (const h of [0, 0.5]) {
        const q = at(cam, W, H, p, h);
        expect(inBox(cam, st, R, p, h)).toBe(true);
        expect(q.y).toBeLessThanOrEqual(H - bottom); // nothing important under the HUD
        x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
      }
      // and it fills the box one way or the other (less the room kept for the turret's drawn deck)
      expect(Math.max((x1 - x0) / R.w, (y1 - y0) / R.h)).toBeGreaterThan(0.82);
    });
    it(`lays the map turret-left, hive-right and far, at ${W}x${H} (the D-pad steps that way)`, () => {
      const st = stageFor(W, H, bottom), d = new Director(), cam = new THREE.PerspectiveCamera();
      const v = d.view(st); applyPose(cam, v, W, H, d.rect(st));
      const hive = levelGeometry(level).road.find(onMap)!, T = at(cam, W, H, level.turret), Hv = at(cam, W, H, hive);
      expect(T.x).toBeLessThan(Hv.x); expect(T.y).toBeGreaterThan(Hv.y);
      expect(Math.abs(v.yaw)).toBeGreaterThan(0.15); expect(Math.abs(v.yaw)).toBeLessThan(0.75);
    });
  }
  const [W, H, bottom] = SIZES[1], g = levelGeometry(level);
  const roadAt = (k: number) => g.road[Math.round((g.road.length - 1) * k)];
  it('holds the view while a wave walks (no chasing)', () => {
    const st = stageFor(W, H, bottom), d = new Director(), v = d.view(st);
    const kinds = snap({ enemies: [enemy(1, roadAt(0.1).x, roadAt(0.1).y, 0.1)] as never });
    for (let i = 0; i < 30 * (INTRO_S + 3); i++) d.update(kinds, st, 1 / 30); // its intro comes and goes
    for (let k = 0.2; k < 0.9; k += 0.01) {
      const lead = roadAt(k); d.update(snap({ enemies: [enemy(1, lead.x, lead.y, k)] as never }), st, 1 / 30);
      expect(d.mode).toBe('view');
    }
    expect(d.pose!.dist).toBeCloseTo(v.dist, 1); expect(d.pose!.x).toBeCloseTo(v.x, 1);
  });
  it('introduces each alien kind once a level, and every boss', () => {
    const st = stageFor(W, H, bottom), d = new Director(), v = d.view(st), a = roadAt(0.1), b = roadAt(0.3), cam = new THREE.PerspectiveCamera(), R = d.rect(st);
    const run = (s: Snap, secs: number) => { for (let i = 0; i < secs * 30; i++) d.update(s, st, 1 / 30); };
    const one = snap({ enemies: [enemy(1, a.x, a.y, 0.1)] as never });
    d.update(one, st, 1 / 30); expect(d.mode).toBe('intro');
    run(one, 2); expect(d.pose!.dist).toBeLessThan(v.dist * 0.7);
    applyPose(cam, d.pose!, W, H, R); expect(inBox(cam, st, R, a)).toBe(true);
    run(one, INTRO_S + 6); expect(d.mode).toBe('view');
    // another of the same kind: no intro; a new kind: one
    run(snap({ enemies: [enemy(2, a.x, a.y, 0.1)] as never }), 1); expect(d.mode).toBe('view');
    d.update(snap({ enemies: [enemy(2, b.x, b.y, 0.3), enemy(3, a.x, a.y, 0.1, { kind: 'mini' })] as never }), st, 1 / 30); expect(d.mode).toBe('intro');
    // a boss right after: no wait
    d.update(snap({ enemies: [enemy(9, a.x, a.y, 0.1, { kind: 'boss' })] as never }), st, 1 / 30);
    run(snap({ enemies: [enemy(9, a.x, a.y, 0.1, { kind: 'boss' })] as never }), INTRO_S + 1); expect(d.mode).toBe('view');
    d.update(snap({ enemies: [enemy(10, a.x, a.y, 0.1, { kind: 'boss' })] as never }), st, 1 / 30); expect(d.mode).toBe('intro');
    // a new level starts over
    d.reset(); d.update(one, st, 1 / 30); expect(d.mode).toBe('intro');
  });
  it('keeps every intro on its aliens over uneven ground, flyers at the map edge included (no runaway aim)', () => {
    // rims and bumps like the real terrain: the aim point rides them while the framing settles
    const rough = (x: number, z: number) => Math.sin(x * 1.3) * Math.cos(z * 1.1) * 0.6 + Math.max(0, Math.abs(z) - 5) * 1.4 + Math.max(0, x - 9) * 1.2;
    const H3 = (x: number, y: number, h: number) => { const q = toWorld({ x, y }); return new THREE.Vector3(q.x, rough(q.x, q.z) + h, q.z); };
    let checked = 0;
    for (const lv of Object.values(BAKED_LEVELS).slice(0, 4)) {
      useLevel(lv);
      for (const [W2, H2, b2] of [SIZES[0], SIZES[3]]) {
        const L = layout(W2, H2, { top: 0, right: 0, bottom: b2, left: 0 }, true, lv), lg = levelGeometry(lv);
        const st: Stage = { field: L.field, W: W2, H: H2, at: H3, ground: rough, turret: lv.turret, pads: lg.pads, road: lg.road, box: (L as { area: Stage['box'] }).area };
        const d = new Director(), R = d.rect(st), ov = d.view(st), cam = new THREE.PerspectiveCamera();
        // a pack of Shriekwings along each flight (from its spawn just off the map to the turret), walkers and a boss on the road
        const packs: Array<Array<{ x: number; y: number; flying: boolean; kind: string }>> = [];
        for (const a of lv.flyerSpawns) for (const k of [0, 0.06, 0.15, 0.3, 0.6]) {
          const x = a.x + (lv.turret.x - a.x) * k, y = a.y + (lv.turret.y - a.y) * k;
          packs.push([0, 1, 2].map((i) => ({ x: x + i * 1.5, y: y + i * 2, flying: true, kind: 'dart' })));
        }
        for (const k of [0, 0.1, 0.5, 0.9]) { const p = lg.road[Math.round((lg.road.length - 1) * k)]; packs.push([{ ...p, flying: false, kind: 'brute' }], [{ ...p, flying: false, kind: 'boss' }]); }
        for (const pack of packs) {
          const s = snap({ enemies: pack.map((e, i) => enemy(i + 1, e.x, e.y, 0.1, { kind: e.kind, flying: e.flying, route: e.flying ? 0 : -1 })) as never });
          (d as unknown as { introIds: number[] }).introIds = pack.map((_, i) => i + 1);
          const goal = d.introView(s, st, ov)!;
          expect(Number.isFinite(goal.x + goal.z + goal.dist)).toBe(true);
          applyPose(cam, goal, W2, H2, R);
          for (const e of pack) {
            const q = toScreen3(cam, W2, H2, H3(e.x, e.y, e.flying ? 1.5 : 0.8));
            expect(q.x).toBeGreaterThanOrEqual(R.x - 1); expect(q.x).toBeLessThanOrEqual(R.x + R.w + 1);
            expect(q.y).toBeGreaterThanOrEqual(R.y - 1); expect(q.y).toBeLessThanOrEqual(R.y + R.h + 1);
          }
          checked++;
        }
      }
    }
    setMap(null);
    expect(checked).toBeGreaterThan(100);
  }, 30000);
  it('a D-pad step ends an intro', () => {
    const st = stageFor(W, H, bottom), d = new Director(), a = roadAt(0.1);
    const s = (pad: number) => snap({ padCursor: pad, enemies: [enemy(1, a.x, a.y, 0.1)] as never });
    d.update(s(0), st, 1 / 30); expect(d.mode).toBe('intro');
    d.update(s(1), st, 1 / 30); expect(d.mode).toBe('view');
  });
  it('closes in on the build menu\'s pad, and stays a moment after it closes', () => {
    const st = stageFor(W, H, bottom), d = new Director(), cam = new THREE.PerspectiveCamera(), R = d.rect(st), ov = d.view(st), pad = g.pads[3];
    const open = snap({ padCursor: -1, workshop: { pad: 3, row: 0, rows: [], idleLeft: 10, revision: 1 } as never });
    for (let i = 0; i < 120; i++) d.update(open, st, 1 / 30);
    expect(d.mode).toBe('build'); expect(d.pose!.dist).toBeLessThan(ov.dist * 0.9);
    applyPose(cam, d.pose!, W, H, R); expect(inBox(cam, st, R, pad)).toBe(true);
    d.update(snap({ padCursor: 3 }), st, 1 / 30); expect(d.mode).toBe('build');
    for (let i = 0; i < 60; i++) d.update(snap({ padCursor: 3 }), st, 1 / 30);
    expect(d.mode).toBe('view');
  });
  it('keeps the rider\'s own view for a while after a gesture; Recenter (or a double tap) ends it', () => {
    const st = stageFor(W, H, bottom), d = new Director(), s = snap();
    for (let i = 0; i < 30; i++) d.update(s, st, 1 / 30);
    const mine = { ...d.pose!, dist: d.pose!.dist * 0.7, yaw: d.pose!.yaw + 0.5 };
    d.setManual(mine); d.update(s, st, 1 / 30);
    expect(d.mode).toBe('free'); expect(d.pose!.yaw).toBeCloseTo(mine.yaw);
    for (let i = 0; i < 30 * FREE_S; i++) d.update(s, st, 1 / 30);
    expect(d.mode).toBe('view');
    d.setManual(mine); d.update(s, st, 1 / 30); expect(d.mode).toBe('free');
    d.recenter(); d.update(s, st, 1 / 30); expect(d.mode).toBe('view');
    expect(ZOOM).toBeGreaterThan(1);
  });
});

describe('3D map mirroring', () => {
  it('mirrors exactly the levels whose hive would sit on the near half, putting every hive on the far side', () => {
    let flipped = 0;
    for (const lv of Object.values(BAKED_LEVELS)) {
      useLevel(lv);
      const hive = levelGeometry(lv).road.find((q) => q.y >= 0 && q.x >= 0 && q.x <= FIELD_W)!;
      expect(toWorld(hive).z).toBeLessThanOrEqual(1e-9); // world -z: away from the camera
      if (mirrors(lv)) flipped++;
    }
    expect(flipped).toBeGreaterThan(0);
    setMap(null); // back to the unmirrored mapping the other tests use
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

describe('3D biome lighting', () => {
  it('gives each of the six biomes a distinct, finite lighting and haze profile', () => {
    const ids: ZoneId[] = ['outpost', 'scrapyard', 'badlands', 'volcanic', 'overgrown', 'blight'];
    const hazes = new Set<number>();
    for (const id of ids) {
      const L = zoneOf(id).lighting;
      hazes.add(L.haze);
      expect(L.sunInt).toBeGreaterThan(1.5);
      expect(L.hemiInt).toBeGreaterThan(0.4);
      expect(L.exposure).toBeGreaterThan(0.8);
      expect(L.bloomThreshold).toBeGreaterThan(1);
    }
    expect(hazes.size).toBe(ids.length);
  });
  it('gives brood chitin native PBR grazing sheen without breaking AlienSkin batching', () => {
    const prev = (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas;
    class FakeCanvas {
      constructor(public width: number, public height: number) {}
      getContext() { return { createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }; }
    }
    (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = FakeCanvas;
    try {
      const M = broodMaterials({ dark: 0x101828, light: 0x406090, vein: 0x050810, glow: [80, 170, 255], membrane: 0x102040, memGlow: 0x2060ff, blade: 0x101420, bladeGlow: 0x081838, eye: 0x90e8ff, ichor: 0x1040a0, ichorGlow: 0x082080 }, 1);
      expect(M.shell.sheen).toBeGreaterThan(0.5);
      expect(M.shell.onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile);
    } finally {
      if (prev === undefined) delete (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas;
      else (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = prev;
    }
  });
  it('builds deterministic single-draw biome ambient particles and dampens drift under reduced motion', () => {
    const ids: ZoneId[] = ['outpost', 'scrapyard', 'badlands', 'volcanic', 'overgrown', 'blight'];
    const cam = new THREE.PerspectiveCamera();
    const bounds = { x0: -8, x1: 8, z0: -8, z1: 8 };
    const m0 = new THREE.Matrix4(), m1 = new THREE.Matrix4(), mR = new THREE.Matrix4();
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), pR = new THREE.Vector3();
    for (const id of ids) {
      const a = new BiomeAtmosphere(id, bounds, flat, 42);
      expect(a.mesh.count).toBe(ATMO_STYLES[id].count);
      a.update(0, cam, false);
      a.mesh.getMatrixAt(0, m0); p0.setFromMatrixPosition(m0);
      a.update(2, cam, false);
      a.mesh.getMatrixAt(0, m1); p1.setFromMatrixPosition(m1);
      a.update(2, cam, true);
      a.mesh.getMatrixAt(0, mR); pR.setFromMatrixPosition(mR);
      const dFull = p0.distanceTo(p1), dRed = p0.distanceTo(pR);
      expect(Number.isFinite(dFull) && dFull > 0.05).toBe(true);
      expect(dRed).toBeLessThan(dFull * 0.25);
      a.dispose();
    }
  });
});
