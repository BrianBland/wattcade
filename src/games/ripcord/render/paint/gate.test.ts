import { describe, expect, it } from 'vitest';
import { counterText, drawGateDress, gateLayout, WARD_NEON, type GateBox, type GateDress } from './gate';

// a gate as Run draws it at px 3 on a 1180x820 stage: 1.5 u wide at ~10 art px per u, 3 u tall
const box: GateBox = { L: 200, R: 215, T: 120, B: 150, lintel: 3, pylon: 2 };
const big: GateBox = { L: 400, R: 445, T: 100, B: 190, lintel: 14, pylon: 6 };
const dress = (o: Partial<GateDress> = {}): GateDress => ({ dealt: 37, toll: 60, ward: null, state: 'open', ...o });

/** A context that records every fill (rect + colour). */
function recorder() {
  const fills: Array<{ x: number; y: number; w: number; h: number; c: string }> = [];
  const g = {
    fillStyle: '#000',
    save() {},
    restore() {},
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ x, y, w, h, c: String(this.fillStyle) });
    },
  };
  return { g: g as unknown as CanvasRenderingContext2D, fills };
}

describe('blind gate dressing', () => {
  it('counts dealt over toll, clamped and whole', () => {
    expect(counterText(dress())).toBe('37/60');
    expect(counterText(dress({ dealt: 80.6 }))).toBe('60/60');
    expect(counterText(dress({ dealt: -3, toll: 12.4 }))).toBe('0/12');
  });

  it('keeps the counter on the lintel span and the glyphs inside the pylons', () => {
    for (const b of [box, big])
      for (const d of [dress(), dress({ ward: { soul: 'Volt', rule: 'double' } }), dress({ dealt: 999, toll: 999 })]) {
        const L = gateLayout(b, d);
        expect(L.plate.x).toBeGreaterThanOrEqual(b.L - b.pylon);
        expect(L.plate.x + L.plate.w).toBeLessThanOrEqual(b.R + b.pylon);
        expect(L.c).toBeGreaterThanOrEqual(1);
        for (const y of L.glyph.ys) {
          expect(y).toBeGreaterThanOrEqual(b.T);
          expect(y + L.glyph.size).toBeLessThanOrEqual(b.B);
        }
        for (const x of L.glyph.xs) {
          expect(x).toBeGreaterThanOrEqual(b.L);
          expect(x + L.glyph.size).toBeLessThanOrEqual(b.R);
        }
      }
    // the big gate has room for glyphs and a bigger font (positive baseline: the loop above saw some glyphs)
    const L = gateLayout(big, dress());
    expect(L.glyph.ys.length).toBeGreaterThan(0);
    expect(L.c).toBeGreaterThan(gateLayout(box, dress()).c);
    expect(L.glyph.xs.length).toBe(2);
    // the narrow gate still shows its ward: one glyph on the shutter, and what is still owed
    const N = gateLayout(box, dress());
    expect(N.glyph.xs.length * N.glyph.ys.length).toBe(1);
    expect(N.text).toBe('23');
  });

  it('shows "x2" for a doubling ward and lights the glyphs in the warded soul', () => {
    expect(gateLayout(big, dress({ ward: { soul: 'Maw', rule: 'double' } })).text).toBe('37/60 x2');
    const { g, fills } = recorder();
    drawGateDress(g, big, dress({ ward: { soul: 'Siren', rule: 'cancel' } }), 0, 1);
    expect(fills.some((f) => f.c === WARD_NEON.Siren)).toBe(true);
    // settled gates go dark: no soul neon once cleared
    const r2 = recorder();
    drawGateDress(r2.g, big, dress({ ward: { soul: 'Siren', rule: 'cancel' }, state: 'cleared' }), 0, 1);
    expect(r2.fills.some((f) => f.c === WARD_NEON.Siren)).toBe(false);
    expect(r2.fills.some((f) => f.c === '#7dffa8')).toBe(true);
  });

  it('blinks a failed counter only with motion on', () => {
    const lit = (m: number, t: number) => {
      const { g, fills } = recorder();
      drawGateDress(g, big, dress({ state: 'failed' }), t, m);
      return fills.some((f) => f.c === '#ff2a3a');
    };
    expect(lit(1, 0)).toBe(true);
    expect(lit(1, 0.4)).toBe(false);
    expect(lit(0, 0.4)).toBe(true);
  });
});
