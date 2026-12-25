import type { Rect } from '../render/layout';

/** A recording 2D context: every fillText with its CSS-px size, position, width and alignment, every visible fillRect in CSS px. */
export type Text = { text: string; px: number; x: number; y: number; w: number; align: string };
export function recorder(base: number) {
  const texts: Text[] = [];
  const fills: Rect[] = [];
  let m = { a: base, d: base, e: 0, f: 0 };
  const stack: (typeof m)[] = [];
  const state: Record<string, unknown> = { font: '10px sans-serif', globalAlpha: 1, textAlign: 'left' };
  const size = () => Number(/([\d.]+)px/.exec(String(state.font))?.[1] ?? 0);
  const api: Record<string, unknown> = {
    save: () => stack.push({ ...m }),
    restore: () => (m = stack.pop() ?? m),
    translate: (x: number, y: number) => (m = { ...m, e: m.e + m.a * x, f: m.f + m.d * y }),
    scale: (x: number, y: number) => (m = { ...m, a: m.a * x, d: m.d * y }),
    fillText: (text: string, x: number, y: number, max = Infinity) =>
      texts.push({ text, px: size() * Math.min(m.a, m.d), x: m.e + m.a * x, y: m.f + m.d * y, w: m.a * Math.min(max, text.length * size() * 0.6), align: String(state.textAlign) }),
    fillRect: (x: number, y: number, w: number, h: number) => Number(state.globalAlpha) > 0 && fills.push({ x: m.e + m.a * x, y: m.f + m.d * y, w: m.a * w, h: m.d * h }),
    measureText: (text: string) => ({ width: text.length * size() * 0.6 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const g = new Proxy(state, {
    get: (t, k: string) => (k in api ? api[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  }) as unknown as CanvasRenderingContext2D;
  return { g, texts, fills };
}
