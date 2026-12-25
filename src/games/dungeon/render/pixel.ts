// All world art is drawn at this resolution, then enlarged by an INTEGER device-pixel scale.
export const TILE_PX = 32;
/** Area keeps actor size stable on rotation; the short-axis limit leaves room to see approaching enemies. */
export function pixelViewport(width: number, height: number, zoomSteps = 0) {
  const short = Math.min(width, height);
  const baseScale = Math.max(1, Math.min(Math.round(Math.sqrt(width * height) / (16 * TILE_PX)), Math.floor(short / (8 * TILE_PX))));
  const minScale = Math.max(1, Math.round(baseScale * 0.65));
  const maxScale = Math.max(baseScale, Math.min(Math.round(baseScale * 1.5), Math.floor(short / (6 * TILE_PX))));
  const scale = Math.max(minScale, Math.min(maxScale, baseScale + Math.round(zoomSteps)));
  return {
    scale, baseScale, minScale, maxScale,
    width: Math.ceil(width / scale),
    height: Math.ceil(height / scale)
  };
}
export interface ZoomState { steps: number; held: number }
/** Either signed paddle axis steps zoom. Opposing inputs cancel; hysteresis rejects analog jitter. */
export function paddleZoom(state: ZoomState, width: number, height: number, left: number, right: number): ZoomState {
  const value = Math.max(-1, Math.min(1, left + right)), sign = Math.sign(value);
  const held = Math.abs(value) >= 0.6 || sign === state.held && Math.abs(value) >= 0.2 ? sign : 0;
  if (!held || held === state.held) return { steps: state.steps, held };
  const current = pixelViewport(width, height, state.steps);
  const steps = current.scale - current.baseScale + held;
  const view = pixelViewport(width, height, steps);
  return { steps: view.scale - view.baseScale, held };
}
/** Pinch distance is relative to the gesture's starting scale, so limits do not accumulate hidden zoom. */
export function pinchZoom(width: number, height: number, startScale: number, ratio: number): number {
  const view = pixelViewport(width, height);
  const scale = Number.isFinite(ratio) && ratio >= 0 ? Math.round(startScale * ratio) : startScale;
  return Math.max(view.minScale, Math.min(view.maxScale, scale)) - view.baseScale;
}
type PixelPoint = readonly [number, number];
/** Bresenham: connected integer pixels, including for arbitrary simulation aim angles. */
export function linePixels(ax: number, ay: number, bx: number, by: number): PixelPoint[] {
  let x = Math.round(ax),
    y = Math.round(ay);
  const ex = Math.round(bx),
    ey = Math.round(by);
  const dx = Math.abs(ex - x),
    dy = -Math.abs(ey - y),
    sx = x < ex ? 1 : -1,
    sy = y < ey ? 1 : -1;
  let err = dx + dy;
  const pts: PixelPoint[] = [];
  for (;;) {
    pts.push([x, y]);
    if (x === ex && y === ey) return pts;
    const e = err * 2;
    if (e >= dy) {
      err += dy;
      x += sx;
    }
    if (e <= dx) {
      err += dx;
      y += sy;
    }
  }
}
export function pixelLine(g: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, color: string, width = 1) {
  g.fillStyle = color;
  const w = Math.max(1, Math.round(width)),
    o = Math.floor(w / 2);
  for (const [x, y] of linePixels(ax, ay, bx, by)) g.fillRect(x - o, y - o, w, w);
}
export function pixelDisc(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, squash = 1) {
  x = Math.round(x);
  y = Math.round(y);
  r = Math.max(1, Math.round(r));
  g.fillStyle = color;
  for (let yy = -Math.ceil(r * squash); yy <= r * squash; yy++) {
    const w = Math.floor(Math.sqrt(Math.max(0, r * r - (yy / squash) ** 2)));
    g.fillRect(x - w, y + yy, w * 2 + 1, 1);
  }
}
/** One-pixel ring, clockwise from the top up to `progress`. Looks only near the rim: big boss warnings draw several every frame. */
export function pixelRing(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, dashed = false, squash = 1, progress = 1) {
  x = Math.round(x);
  y = Math.round(y);
  r = Math.max(1, Math.round(r));
  g.fillStyle = color;
  const inner = r - 0.8, outer = r + 0.2, end = progress * Math.PI * 2;
  for (let yy = -Math.ceil(r * squash); yy <= r * squash; yy++) {
    // columns the rim can cross in this row, on each side, with one to spare: the test on `d` decides
    const v = yy / squash,
      far = Math.min(r, Math.floor(Math.sqrt(Math.max(0, outer * outer - v * v))) + 1),
      near = Math.max(0, Math.ceil(Math.sqrt(Math.max(0, inner * inner - v * v))) - 1);
    for (let xx = -far; xx <= far; xx++) {
      if (xx > -near && xx < near) xx = near; // skip the empty middle
      const d = Math.hypot(xx, v);
      if (d < inner || d >= outer) continue;
      const a = (Math.atan2(v, xx) + Math.PI * 2.5) % (Math.PI * 2);
      if (a <= end && (!dashed || Math.floor(a / (Math.PI / 8)) % 2 === 0)) g.fillRect(x + xx, y + yy, 1, 1);
    }
  }
}
export function pixelTarget(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  x = Math.round(x);
  y = Math.round(y);
  r = Math.round(r);
  const n = Math.max(2, Math.round(r / 3));
  g.fillStyle = color;
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
    g.fillRect(x + dx * r - (dx > 0 ? n - 1 : 0), y + dy * r, n, 1);
    g.fillRect(x + dx * r, y + dy * r - (dy > 0 ? n - 1 : 0), 1, n);
  }
}
