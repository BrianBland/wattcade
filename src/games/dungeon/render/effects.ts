import type { Fx } from '../sim/types';
import { colorRamp } from './weapons';
import { pixelDisc, pixelLine, pixelRing } from './pixel';
export function drawPixelFx(g: CanvasRenderingContext2D, f: Fx, t: number, TS: number) {
  const k = (t - f.t0) / f.life;
  if (k < 0 || k > 1) return;
  const x = Math.round(f.x * TS),
    y = Math.round(f.y * TS),
    r = (f.r ?? 1) * TS,
    p = colorRamp(f.color);
  // Three discrete phases keep bursts readable without covering the actor in a translucent blob.
  const phase = Math.min(2, Math.floor(k * 3));
  switch (f.kind) {
    case 'chain':
      {
        const pts = f.pts ?? [];
        for (let i = 1; i < pts.length; i++) {
          let ax = pts[i - 1].x * TS,
            ay = pts[i - 1].y * TS;
          const bx = pts[i].x * TS,
            by = pts[i].y * TS;
          for (let j = 1; j <= 4; j++) {
            const xx = pts[i - 1].x * TS + (bx - pts[i - 1].x * TS) * j / 4 + (j < 4 ? j % 2 ? 2 : -2 : 0),
              yy = pts[i - 1].y * TS + (by - pts[i - 1].y * TS) * j / 4;
            pixelLine(g, ax, ay, xx, yy, p.dark, 3);
            pixelLine(g, ax, ay, xx, yy, phase === 2 ? p.base : p.light);
            ax = xx;
            ay = yy;
          }
        }
        break;
      }
    case 'boom':
      {
        // a flattened shockwave on the floor (3/4 view): dark rim, coloured body, light inner edge; a core flash; flying chips
        const e = 1 - (1 - k) * (1 - k), radius = Math.round(r * (0.2 + e * 0.8)), sq = 0.62;
        if (phase === 0) { pixelDisc(g, x, y, Math.min(8, radius * 0.6), p.light, sq); pixelDisc(g, x, y, Math.min(4, radius * 0.3), '#ffffff', sq); }
        if (phase < 2) pixelRing(g, x, y, radius + 1, p.dark, false, sq);
        pixelRing(g, x, y, radius, p.base, phase === 2, sq);
        if (phase < 2) pixelRing(g, x, y, radius - 1, p.light, phase === 1, sq);
        for (let i = 0; i < 10; i++) {
          const a = i * 2.39996 + f.t0 * 7, d = e * r * (0.5 + (i % 3) * 0.22), lift = Math.sin(Math.min(1, k * 1.4) * Math.PI) * (6 + (i % 4) * 3);
          g.fillStyle = i % 3 ? p.base : p.light; const sz = phase === 2 ? 1 : 2;
          g.fillRect(Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d * sq - lift), sz, sz);
        }
        break;
      }
    case 'hit':
    case 'muzzle':
      {
        const radius = (f.kind === 'muzzle' ? 2 : 3) + phase * 2;
        if (phase === 0) {
          pixelLine(g, x - 2, y, x + 2, y, p.light);
          pixelLine(g, x, y - 2, x, y + 2, p.light);
        }
        for (let i = 0; i < 4; i++) {
          const a = i * Math.PI / 2 + Math.PI / 4;
          g.fillStyle = phase === 2 ? p.base : p.light;
          g.fillRect(Math.round(x + Math.cos(a) * radius), Math.round(y + Math.sin(a) * radius), phase === 2 ? 1 : 2, phase === 2 ? 1 : 2);
        }
        break;
      }
    case 'levelup':
      pixelRing(g, x, y - Math.round(k * 8), r * (0.35 + k * 0.65), p.base, true, 0.4);
      for (let i = 0; i < 5; i++) {
        const xx = x + (i - 2) * 4,
          yy = y - Math.round(k * 20) - i % 2 * 3;
        pixelLine(g, xx, yy, xx, yy - 2, p.light);
      }
      break;
  }
}
