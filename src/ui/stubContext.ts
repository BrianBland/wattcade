/** Test stand-in for a 2D context: accepts every call and tells `onCall` about it (`g` has the current fill style). */
export function stubContext(onCall?: (fn: string, args: any[], g: CanvasRenderingContext2D) => void): CanvasRenderingContext2D {
  const grad = { addColorStop() {} };
  const answers: Record<string, unknown> = { createLinearGradient: grad, createRadialGradient: grad, measureText: { width: 10 } };
  const state: Record<string, unknown> = { fillStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over' };
  const g = new Proxy(state, {
    get: (t, k: string) => (k in t ? t[k] : (...args: unknown[]) => { onCall?.(k, args, g); return answers[k]; }),
    set(t, k: string, v) { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return g;
}
