import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cloudAltitude, layout, menuBox } from '../render/layout';
import { cameraMotionOffsets, fitOverhead, overheadPitch, project, valleyOutline } from '../render/camFit';
import { rpmLine } from '../render/hud';
import { Forest } from '../render/scenery';
import { createGameSession, motionScale, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import type { WatershedSnapshot } from '../sim/sim';

describe('watershed layout', () => {
  for (const [W, H, b] of [[1180, 820, 160], [820, 1180, 200], [390, 844, 180], [1366, 1024, 0]]) {
    it(`${W}x${H} inset ${b}: everything sits above the shell HUD`, () => {
      const L = layout(W, H, b);
      const limit = H - b;
      for (const box of [L.block, L.stats, L.meter, L.plan, L.popup, L.camChip]) {
        expect(box.y + box.h).toBeLessThanOrEqual(limit);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.w).toBeLessThanOrEqual(W);
      }
      expect(L.focusY).toBeLessThan(limit);
      expect(L.viewOffsetY).toBeCloseTo(Math.min(b, H / 2) / 2);
      // Campaign block cards have room for bonus goals + levee %; the reset chip meets the 44 px Fitts floor.
      expect(L.block.h).toBeGreaterThanOrEqual(L.wide ? 114 : 132);
      if (L.wide) expect(L.block.w).toBeGreaterThanOrEqual(360);
      expect(L.camChip.h).toBeGreaterThanOrEqual(44);
      // the HUD cards never overlap each other
      const boxes = [L.block, L.stats, L.meter, L.plan, L.camChip];
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const p = boxes[i], q = boxes[j];
        expect(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y).toBe(true);
      }
      // live instruction/level popups stay clear of top HUD panels
      for (const q of [L.block, L.stats, L.meter, L.plan]) {
        const p = L.popup;
        expect(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y).toBe(true);
      }
    });

    it(`${W}x${H} inset ${b}: the overview shows the whole valley inside the band, under the top strip when wide`, () => {
      const L = layout(W, H, b), o = valleyOutline(96, 144), fov = (40 * Math.PI) / 180;
      const fit = fitOverhead(o, fov, W / H, L.band.yLo, L.band.yHi, overheadPitch(L.wide), L.wide);
      let xLo = 1, xHi = -1;
      const off = L.viewOffsetY;
      for (const [f, hgt] of o.heights) for (const z of [-o.zHalf, o.zHalf]) {
        const q = project({ x: o.x0 + (o.x1 - o.x0) * f, y: hgt, z }, fit.pos, fit.tgt, fov, W / H)!;
        expect(q).not.toBeNull();
        expect(Math.abs(q.x)).toBeLessThanOrEqual(0.95);
        const row = ((1 - q.y) * H) / 2 - off;    // screen row after the renderer's view offset
        expect(row).toBeLessThanOrEqual(H - b);   // above the shell HUD
        if (L.wide) expect(row).toBeGreaterThanOrEqual(L.block.y + L.block.h);   // below the HUD strip
        xLo = Math.min(xLo, q.x); xHi = Math.max(xHi, q.x);
      }
      // the valley uses most of the width (the old upright landscape view used under half)
      expect((xHi - xLo) / 2).toBeGreaterThan(W / (H - b) > 1.2 ? 0.7 : 0.6);
    });
  }
});

describe('watershed rain cloud altitude', () => {
  // a valley: ridges at x = 20 / 76 (height 30), floor 10 in between
  const valley = (x: number) => 10 + 20 * Math.max(0, 1 - Math.min(Math.abs(x - 20), Math.abs(x - 76)) / 10);
  for (const radius of [4, 8, 14]) {
    it(`radius ${radius}: carving a gorge under the cloud does not sink it below the ground around it`, () => {
      let depth = 0;
      const ground = (x: number, y: number) => valley(x) - (Math.hypot(x - 48, y - 13) < 3 ? depth : 0);
      const before = cloudAltitude(ground, 48, 13, radius, 0);
      depth = 25;   // the rain cuts a deep hole right under the cloud's centre
      const after = cloudAltitude(ground, 48, 13, radius, 0);
      expect(after).toBeCloseTo(before, 6);
      // the drawn underside (≈ 0.55·radius below centre) stays above every point of the footprint
      for (let a = 0; a < 16; a++) for (const r of [0, radius / 2, radius]) {
        const gx = 48 + Math.cos(a) * r, gy = 13 + Math.sin(a) * r;
        expect(after - 0.55 * radius).toBeGreaterThan(ground(gx, gy) + 2);
      }
    });
  }
  it('clears a ridge at the edge of its footprint', () => {
    const alt = cloudAltitude(valley, 30, 13, 10, 0);
    expect(alt - 0.55 * 10).toBeGreaterThan(30);
  });
});

describe('watershed forest initial seating', () => {
  it('seats valley trees onto terrain coordinates immediately on construction (frame 0 / menu)', () => {
    const session = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 1 });
    try {
      const snap = session.sim.snapshot() as WatershedSnapshot;
      const forest = new Forest(snap, (j) => j - snap.ny / 2, (i) => i - snap.nx / 2);
      expect(forest.count).toBeGreaterThan(100);
      const pineMesh = forest.group.children[0] as THREE.InstancedMesh;
      expect(pineMesh.count).toBeGreaterThan(50);
      const mat = new THREE.Matrix4(), pos = new THREE.Vector3();
      let placed = 0;
      for (let i = 0; i < Math.min(40, pineMesh.count); i++) {
        pineMesh.getMatrixAt(i, mat);
        pos.setFromMatrixPosition(mat);
        if (pos.lengthSq() > 1) placed++;
      }
      expect(placed).toBeGreaterThan(30);
    } finally { session.sim.dispose?.(); }
  });
});

describe('watershed camera motion & reducedMotion', () => {
  it('applies sway and trauma/geo shake normally, and suppresses both completely when reducedMotion is enabled', () => {
    const normal = testProfile();
    const reduced = { ...normal, settings: { ...normal.settings, reducedMotion: true } };
    // Positive baseline: normal profile produces measurable camera sway and impact shake
    const active = cameraMotionOffsets(12.3, 0.9, 0.5, motionScale(normal));
    expect(Math.hypot(active.sway.x, active.sway.y)).toBeGreaterThan(0.5);
    expect(Math.hypot(active.shake.x, active.shake.y, active.shake.z)).toBeGreaterThan(0.5);
    // Reduced motion suppresses both completely
    const calm = cameraMotionOffsets(12.3, 0.9, 0.5, motionScale(reduced));
    expect(Math.hypot(calm.sway.x, calm.sway.y, calm.sway.z)).toBe(0);
    expect(Math.hypot(calm.shake.x, calm.shake.y, calm.shake.z)).toBe(0);
  });
});

describe('watershed without the shell bar', () => {
  it('keeps the ride menu clear of the pause mark: beside it when wide, above it when narrow', () => {
    for (const [W, H] of [[1180, 820], [844, 390], [820, 1180], [390, 844]] as const) {
      const mark = { x: W - 64, y: H - 64, w: 64, h: 64 }, M = menuBox(W, H, { bottom: 0, occlusions: [mark] });
      expect(M.x + M.w <= mark.x || M.y + M.h <= mark.y, `${W}x${H}`).toBe(true);
      expect(M.x).toBeGreaterThanOrEqual(0); expect(M.h).toBeGreaterThanOrEqual(160);
      expect(M.w).toBeGreaterThanOrEqual(Math.min(W * 0.92, 560) - 1);
    }
    expect(menuBox(1180, 820, { bottom: 120 })).toMatchObject({ w: 760, y: 112 }); // with the bar: as before
  });
  it('reads your cadence beside the one asked for', () => {
    const line = (o: object) => { const d = { cadence: 92.4, inBand: true, block: { rpm: { min: 80 } }, salmon: null, ...o } as unknown as Parameters<typeof rpmLine>[0]; return rpmLine(d).replace(/<b class="(.*?)">(.*?)<\/b>/, (_, c, n) => `${n}${c ? '✓' : ''}`); };
    expect(line({})).toBe('92✓ / 80+ rpm');
    expect(line({ inBand: false, cadence: 71, block: { rpm: { min: 82, max: 95 } } })).toBe('71 / 82–95 rpm');
    expect(line({ block: {} })).toBe('92✓ rpm');
    expect(line({ salmon: { needLeap: true } })).toBe('92 / 95+ rpm'); // a waterfall asks for its own
  });
});
