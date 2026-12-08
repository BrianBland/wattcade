import { describe, expect, it } from 'vitest';
import { synthTimeline } from '../../../media/synth/queue';
import { buildTrack } from '../sim/track';
import { Path } from '../render/path';
import { GAUGE, Gauge, gaugeMarks } from '../render/gauge';

describe('track power gauge', () => {
  it('reaches the target bar exactly at the target, caps, and flags over the ceiling', () => {
    expect(gaugeMarks(0.91, 0.91, 1.21)).toMatchObject({ fill: GAUGE.targetM, target: GAUGE.targetM, state: 'ok' });
    expect(gaugeMarks(0.45, 0.91, 1.21).state).toBe('under');
    expect(gaugeMarks(0.45, 0.91, 1.21).fill).toBeCloseTo(GAUGE.targetM * 0.45 / 0.91, 5);
    expect(gaugeMarks(3, 0.91, 1.21)).toMatchObject({ fill: GAUGE.maxM, state: 'over' });
    expect(gaugeMarks(0.91, 0.91, 1.21).ceil!).toBeGreaterThan(GAUGE.targetM);
  });
  it('recovering (no floor): only a ceiling, scaled to the target distance', () => {
    expect(gaugeMarks(0.5, 0, 0.76)).toMatchObject({ target: null, ceil: GAUGE.targetM, state: 'free' });
    expect(gaugeMarks(0.9, 0, 0.76).state).toBe('over');
  });
  it('collapses absent target/ceiling tick quads instead of rendering black ghost posts', () => {
    const tl = synthTimeline({ style: 'edm', songs: 1, short: true, seed: 1 });
    const path = new Path(buildTrack(tl, { difficulty: 'pro', mode: 'mono', seed: 1 }));
    const gauge = new Gauge(path);
    const pos = gauge.mesh.geometry.getAttribute('position');
    const nStrip = 2 * (28 + 1) * 2;
    const span = (quadIdx: number) => {
      const a = nStrip + quadIdx * 4;
      const dx = pos.getX(a + 1) - pos.getX(a), dy = pos.getY(a + 1) - pos.getY(a), dz = pos.getZ(a + 1) - pos.getZ(a);
      return Math.hypot(dx, dy, dz);
    };
    // Positive baseline: target present (quads 0,1) has full 2.8m height; absent ceiling (quads 2,3) collapses to 0.
    gauge.update(50, { fill: 12, target: 16, ceil: null, state: 'under' }, 1, 0.05, 1);
    expect(gauge.mesh.visible).toBe(true);
    expect(span(0)).toBeGreaterThan(2.5);
    expect(span(1)).toBeGreaterThan(2.5);
    expect(span(2)).toBe(0);
    expect(span(3)).toBe(0);
    // Hidden in menus/launches: mesh.visible is false.
    gauge.update(50, { fill: 12, target: 16, ceil: 22, state: 'under' }, 1, 0.05, 0);
    expect(gauge.mesh.visible).toBe(false);
  });
});
