import { describe, expect, it } from 'vitest';
import { HI, farPlace, godPlace, horizonOf, linePlace, midPlace, nearPlan } from './hires';
import { stageSize, playH } from './stage';

describe('hi-res plates', () => {
  it('ships a far and a mid plate per district within the byte budget', () => {
    const plates = Object.entries(HI.plates);
    expect(plates.filter(([k]) => k.startsWith('far-')).length).toBe(plates.filter(([k]) => k.startsWith('mid-')).length);
    // the v5 brief: <= 3 MB of new shipped bytes in all
    expect(plates.reduce((s, [, p]) => s + p.bytes, 0)).toBeLessThan(3 * 1024 * 1024);
    for (const [k, p] of plates) {
      // at least the device height of a 1180x820 iPad at DPR 1.5 for the play area's plates
      expect(p.h, k).toBeGreaterThanOrEqual(1000);
      if (k.startsWith('mid-')) expect(p.base, k).toMatch(/^#[0-9a-f]{6}$/);
      else expect(p.horizon, k).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('spans the screen with the far plate', () => {
    const s = stageSize(1180, 820, 3, 92);
    for (const [k, m] of Object.entries(HI.plates)) if (k.startsWith('far-')) expect(farPlace(m, s, playH(s), 0, 0, 0.006).W, k).toBeGreaterThan(s.w * 0.5);
  });

  it('shows each district one dead god, whole, from its first step to its last', () => {
    const gods = Object.entries(HI.gods);
    expect(gods.map(([k]) => k).sort()).toEqual(['bellyard', 'cathedral', 'daybreak', 'foundry', 'kennel', 'market']);
    expect(gods.reduce((s, [, p]) => s + p.bytes, 0)).toBeLessThan(700 * 1024);
    for (const [w, h] of [[1180, 820], [820, 1180], [390, 844], [844, 390]] as const) {
      const s = stageSize(w, h, 2, 92),
        ph = playH(s);
      for (const [k, m] of gods) {
        let last = Infinity;
        for (const gone of [0, 500, 5000, 30000, 90000, 1e6]) {
          const p = godPlace(m, s, ph, gone, 0);
          const seen = Math.min(s.w, p.x + p.W) - Math.max(0, p.x);
          expect(seen / p.W, `${k} ${w}x${h} after ${gone}`).toBeGreaterThan(0.6); // (most of him, always)
          expect(p.x, k).toBeLessThan(last); // ever to the left, never back
          last = p.x;
          expect(p.y0, k).toBeGreaterThanOrEqual(0); // his head is never cut off
          expect(p.y0 + p.H * 0.6, k).toBeLessThan(horizonOf(ph).ground);
        }
      }
    }
  });

  it('stands the mid city in the open part of the screen, its foot between the horizon and the floor (v5b)', () => {
    for (const [w, h, px] of [[1180, 820, 2], [1180, 820, 3], [820, 1180, 2]] as const) {
      const s = stageSize(w, h, px, 92);
      const ph = playH(s);
      for (const f of [undefined, { horizonY: ph * 0.32, groundY: ph * 0.66 }, { horizonY: ph * 0.45, groundY: ph * 0.76 }]) {
        const hz = horizonOf(ph, f);
        for (const [k, m] of Object.entries(HI.plates)) {
          if (!k.startsWith('mid-')) continue;
          const p = midPlace(m, ph, 0, hz);
          expect(p.bottom, k).toBeGreaterThan(hz.horizon);
          expect(p.bottom, k).toBeLessThan(hz.ground);
          // the plate's roofs are in view (at most its top 22 %, mostly the keyed sky over them, is cut)
          expect(p.y0, k).toBeGreaterThanOrEqual(-p.H * 0.22);
          expect(p.H, k).toBeGreaterThanOrEqual(ph * 0.55 * (m.scale ?? 1) - 1e-6);
        }
      }
    }
  });

  it('stands a distant skyline between the god and the city, its foot lost behind the city', () => {
    const cities = Object.keys(HI.plates).filter((k) => k.startsWith('mid-'));
    expect(Object.keys(HI.lines).length).toBe(cities.length);
    for (const [w, h] of [[1180, 820], [820, 1180]] as const) {
      const ph = playH(stageSize(w, h, 2, 92)),
        hz = horizonOf(ph);
      for (const [k, m] of Object.entries(HI.lines)) {
        const city = midPlace(HI.plates['mid-' + k], ph, 0, hz),
          p = linePlace(m, city, ph, 0, hz);
        expect(p.H, k).toBeLessThan(city.H * 0.6);
        expect(p.y0 + (p.H * m.foot) / m.h, k).toBeLessThan(city.bottom);
        expect(p.y0 + (p.H * m.foot) / m.h, k).toBeGreaterThan(hz.horizon);
      }
    }
  });

  it('paints every district\'s walls and the structures in front of its city', () => {
    const pairs = Object.keys(HI.plates).filter((k) => k.startsWith('far-')).map((k) => k.slice(4)).sort();
    expect(Object.keys(HI.fronts).sort()).toEqual(pairs);
    expect(Object.keys(HI.nears).sort()).toEqual(pairs);
    const all = [...Object.entries(HI.fronts), ...Object.entries(HI.nears)];
    expect(all.reduce((s, [, p]) => s + p.bytes, 0)).toBeLessThan(1.25 * 1024 * 1024);
    // (the hero's red is his: paint.test.ts)
    for (const [k, p] of all) expect(p.hero, k).toBeLessThan(0.002);
    for (const [k, m] of Object.entries(HI.nears)) {
      expect(m.at.length, k).toBeGreaterThanOrEqual(4);
      for (const [x0, x1, top] of m.at) {
        expect(x0, k).toBeGreaterThanOrEqual(0);
        expect(x1, k).toBeLessThanOrEqual(m.w);
        expect(x1 - x0, k).toBeGreaterThan(40);
        expect(top, k).toBeLessThan(m.h * 0.75);
      }
    }
  });

  it('never stands the same structure twice running, and leaves the city open between them', () => {
    for (const [k, m] of Object.entries(HI.nears))
      for (const seed of [1, 2, 3, 99, 12345]) {
        const { slots, period } = nearPlan(m, seed);
        let covered = 0;
        slots.forEach((q, i) => {
          const next = slots[(i + 1) % slots.length];
          expect(next.i, `${k} ${seed} #${i}`).not.toBe(q.i);
          const w = m.at[q.i][1] - m.at[q.i][0],
            gap = (next.x > q.x ? next.x : next.x + period) - q.x - w;
          expect(gap, k).toBeGreaterThan(m.h * 0.4);
          covered += w;
        });
        expect(new Set(slots.map((q) => q.i)).size, k).toBe(m.at.length);
        expect(covered / period, k).toBeLessThan(0.3);
      }
  });

  it('takes Camera\'s framing when it has one', () => {
    expect(horizonOf(300, { horizonY: 120, groundY: 210 })).toEqual({ horizon: 120, ground: 210 });
    expect(horizonOf(300, null)).toEqual({ horizon: 120, ground: 213 });
    // a horizon under the floor is held at the floor
    expect(horizonOf(300, { horizonY: 250, groundY: 210 }).horizon).toBe(210);
  });
});

describe('full-bleed framing (v6: "backgrounds cut off, with a blank space under them" in portrait)', () => {
  it('covers the whole surface with plate art in every district, portrait and landscape, at any camera height', async () => {
    const { depthPlan, depthEnd } = await import('./hires');
    const { framingOf, baseU } = await import('../run/camera');
    const pairs = Object.keys(HI.plates)
      .filter((k) => k.startsWith('far-'))
      .map((k) => k.slice(4));
    // every district and Daybreak (the roofs set serves both the Antenna Roofs and Daybreak)
    expect(pairs).toEqual(expect.arrayContaining(['roofs-bellyard', 'roofs-daybreak', 'market-market', 'foundry-foundry', 'maglev-kennel', 'scrapyard-ossuary', 'heart-cathedral']));
    let checked = 0,
      under = 0;
    for (const [w, h] of [[1180, 820], [820, 1180], [390, 844], [844, 390], [1366, 1024], [1024, 1366]] as const) {
      const inset = 92;
      const s = stageSize(w, h, 2, inset);
      const ph = playH(s);
      // Camera's own framing for this surface (the band under the timeline strip, over the deck), and the fallback
      const deck = h > w ? 190 : 120;
      const view = { w, h, top: 60, bottom: h - inset - deck, px: 2 };
      for (const f of [undefined, framingOf(view, baseU(view))]) {
        const hz = horizonOf(ph, f);
        for (const camY of [-ph * 0.3, -ph * 0.1, 0, ph * 0.1, ph * 0.3]) {
          for (const k of pairs) {
            const fm = HI.plates['far-' + k],
              mm = HI.plates['mid-' + k];
            const fp = farPlace(fm, s, ph, 0, camY, 0.025, hz);
            const mp = midPlace(mm, ph, camY, hz);
            const tag = `${k} ${w}x${h} camY ${camY.toFixed(0)} ${f ? 'camera' : 'default'}`;
            // the sky is never cut off at the top
            expect(fp.y0, tag).toBeLessThanOrEqual(0);
            // the far plate reaches down behind the mid city's opaque base (no flat horizon band between them)
            const opaque = mp.y0 + (Math.min(mm.solid ?? mm.h, mm.h) / mm.h) * mp.H;
            expect(fp.y0 + fp.H, tag).toBeGreaterThanOrEqual(Math.min(opaque, s.h) - 1);
            // the mid city's roofs stand over the horizon (it sinks a little as the camera climbs)
            expect(mp.y0 + ((mm.top ?? 0) / mm.h) * mp.H, tag).toBeLessThan(hz.horizon + Math.max(0, camY) * 0.26);
            // and under its foot the city goes on down past the floor line (no flat band where the backdrop shows
            // behind and between the platforms), fading into the dark only below it
            const end = depthEnd(s.h, ph, hz);
            expect(end, tag).toBeGreaterThanOrEqual(Math.min(s.h, hz.ground + ph * 0.1));
            const bands = depthPlan(mp, end);
            if (mp.bottom < s.h * 0.9) under++;
            let y = mp.bottom;
            for (const b of bands) {
              expect(b.top, tag).toBeLessThanOrEqual(y + 1e-6);
              y = Math.max(y, b.top + (b.bottom - b.top) * b.r1);
              // each lower level is darker than the one above it
              expect(b.a1, tag).toBeGreaterThanOrEqual(b.a0);
            }
            expect(y, tag).toBeGreaterThanOrEqual(end - 1e-6);
            checked++;
          }
        }
      }
    }
    expect(checked).toBe(6 * 2 * 5 * pairs.length);
    // a positive baseline: the plates alone stop well above the bottom (the old blank band), so the lower levels matter
    expect(under).toBeGreaterThan(checked * 0.8);
  });

});
