// Censored Blocks sample the scene on a canvas of their own, where that is cheap: on the graphics chip for a large scene.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawCensor } from './draw/censor';
import type { G } from './draw/prims';

interface Canvas { width: number; height: number; resized: number; calls: Call[]; getContext: () => G }
interface Call { fn: string; args: any[]; op: string; smooth: boolean }
const made: Canvas[] = [];
const unit = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
/** A canvas that writes down what is drawn on it; `canvas()` as the page makes them, with the size set later. */
function canvas(width = 300, height = 150): Canvas {
  const calls: Call[] = [], state: Record<string, unknown> = { globalCompositeOperation: 'source-over', imageSmoothingEnabled: true };
  const g = new Proxy(state, {
    get: (t, k: string) => k in t ? t[k] : k === 'getTransform' ? () => ({ ...unit, inverse: () => unit })
      : (...args: unknown[]) => { calls.push({ fn: k, args, op: String(t.globalCompositeOperation), smooth: !!t.imageSmoothingEnabled }); },
  }) as unknown as G;
  let w = width, h = height;
  const c: Canvas = { resized: 0, calls, getContext: () => g, get width() { return w; }, set width(v) { w = v; c.resized++; }, get height() { return h; }, set height(v) { h = v; } };
  state.canvas = c; return c;
}
vi.stubGlobal('document', { createElement: () => { const c = canvas(); made.push(c); return c; } });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => { made.length = 0; });

/** WebKit's smallest canvas on the graphics chip */
const CHIP = 256 * 257;
const area = (c: Canvas) => c.width * c.height;
const wears = (scene: Canvas, riders = 1) => { for (let i = 0; i < riders; i++) drawCensor(scene.getContext(), [i * 9, -10], i); };
const samplesOf = (scene: Canvas) => made.filter((c) => c.calls.some((k) => k.fn === 'drawImage' && k.args[0] === scene));

describe('Censored Blocks', () => {
  it('sample a large scene only on canvases as large as the graphics chip takes', () => {
    for (const [w, h] of [[787, 547], [440, 440], [257, 257]]) {
      const scene = canvas(w, h); wears(scene);
      const on = samplesOf(scene);
      expect(on, `${w}x${h}`).toHaveLength(1); expect(area(on[0]), `${w}x${h}`).toBeGreaterThanOrEqual(CHIP);
    }
  });
  it('sample a small picture, as in the menus, on a tiny canvas', () => {
    for (const [w, h] of [[124, 124], [260, 220]]) {
      const scene = canvas(w, h); wears(scene);
      const on = samplesOf(scene);
      expect(on, `${w}x${h}`).toHaveLength(1); expect([on[0].width, on[0].height]).toEqual([6, 4]);
    }
  });
  it('sample into 6 by 4 cells that were cleared, and draw exactly those back', () => {
    const scene = canvas(787, 547); wears(scene);
    const [own] = samplesOf(scene), at = (fn: string, nth = 0) => own.calls.map((c, i) => [c, i] as const).filter(([c]) => c.fn === fn)[nth][1];
    expect(own.calls[at('rect')].args).toEqual([0, 0, 6, 4]);
    expect(own.calls[at('clearRect')].args).toEqual([0, 0, 6, 4]);
    expect(own.calls[at('drawImage')].args[0]).toBe(scene);
    expect([at('rect'), at('clip'), at('clearRect'), at('drawImage')]).toEqual([at('rect'), at('clip'), at('clearRect'), at('drawImage')].sort((a, b) => a - b));
    expect(own.calls.filter((c) => c.fn === 'fillRect')).toHaveLength(24);
    // the cells are spread over the whole canvas, replacing what was there, hard-edged
    const spread = own.calls[at('drawImage', 1)];
    expect(spread.args).toEqual([own, 0, 0, 6, 4, 0, 0, own.width, own.height]);
    expect(spread).toMatchObject({ op: 'copy', smooth: false }); expect(own.width / 6).toBe(own.height / 4);
    const back = scene.calls.filter((c) => c.fn === 'drawImage');
    expect(back.map((c) => c.args)).toEqual([[own, -3.5, -11, 8.4, 5.6]]);
  });
  it('need one canvas however many riders wear them, and never resize it', () => {
    const scene = canvas(787, 547); wears(scene, 14);
    expect(made).toHaveLength(1);
    const sized = made[0].resized;
    for (const [w, h] of [[124, 124], [787, 547], [124, 124], [900, 600]]) { scene.width = w; scene.height = h; wears(scene, 2); }
    expect(made).toHaveLength(2); // one for each kind of scene
    expect(made[0].resized).toBe(sized); expect(made[1].resized).toBe(1);
    const other = canvas(787, 547); wears(other);
    expect(samplesOf(other)).not.toContain(made[0]);
  });
});
