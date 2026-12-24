// Overdrive visuals: pure helpers (colours, bands, timings) used by the renderer.

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Smooths the sim's on/off Overdrive into a 0..1 blend (fast in, slower out). */
export function stepBlend(cur: number, on: boolean, dt: number): number {
  const rate = on ? 6 : 2;
  return clamp01(cur + ((on ? 1 : 0) - cur) * Math.min(1, dt * rate));
}

export interface Band { x: number; y: number; w: number; h: number; alpha: number }
/** Heat-shimmer bands along the left, right and top edges of the play area (above `uh`, the HUD line). */
export function shimmerBands(t: number, W: number, uh: number, heat: number, n = 7): Band[] {
  const h = clamp01(heat); if (h <= 0.01) return [];
  const out: Band[] = [], edge = Math.max(24, W * 0.05);
  for (let i = 0; i < n; i++) {
    const y = ((i / n + t * 0.18) % 1) * uh, sway = Math.sin(t * 5 + i * 1.7) * 0.5 + 0.5, a = 0.1 + 0.12 * sway;
    out.push({ x: 0, y, w: edge * (0.6 + 0.4 * sway), h: uh / n * 0.8, alpha: a * h });
    out.push({ x: W - edge * (0.6 + 0.4 * sway), y: (y + uh / (2 * n)) % uh, w: edge * (0.6 + 0.4 * sway), h: uh / n * 0.8, alpha: a * h });
  }
  for (let i = 0; i < 5; i++) { const x = ((i / 5 + t * 0.12) % 1) * W; out.push({ x, y: 0, w: W / 5 * 0.8, h: edge * 0.7, alpha: (0.08 + 0.06 * Math.sin(t * 4 + i)) * h }); }
  return out.filter((b) => b.alpha > 0 && b.y < uh);
}
