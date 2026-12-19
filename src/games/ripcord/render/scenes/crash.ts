import type { SetPieceId } from '../../sim/types';

// No curtains between pieces: the executioner crashes through into the next one. A wall bursts
// into tumbling masonry, an elevator's doors part, or a pane of glass explodes into shards. Only
// the first CRASH_S of a stage, all flat fills, deterministic from the stage clock.
type G = CanvasRenderingContext2D;
export type Crash = 'wall' | 'doors' | 'glass';
export const CRASH_S = 1.4;
const HERO = 0.19;
const fr = (n: number) => n - Math.floor(n);
const hash = (i: number, k = 0) => fr(Math.sin(i * 127.1 + k * 311.7) * 43758.5453);

export function crashKind(theme: SetPieceId): Crash {
  if (theme === 'counterweight' || theme === 'elite') return 'doors';
  if (theme === 'mirror' || theme === 'choir' || theme === 'organ') return 'glass';
  return 'wall';
}

export type CrashColors = { wall: string; edge: string; glow: string };
/**
 * k is seconds into the stage. top is the header's bottom, floor(x) the running surface at a screen
 * fraction. m is 1 for full motion; reduced motion keeps the broken stub and drops flying debris.
 */
export function crash(
  g: G,
  kind: Crash,
  k: number,
  W: number,
  H: number,
  top: number,
  floor: (x: number) => number,
  c: CrashColors,
  m: number,
) {
  if (k < 0 || k >= CRASH_S) return;
  const q = k / CRASH_S,
    fade = Math.min(1, (1 - q) * 3);
  const fy = floor(HERO + 0.08);
  if (kind === 'doors') {
    // Elevator doors part from the hero's car, then slide away.
    const open = Math.min(1, (k / 0.55) ** 2);
    const half = W / 2;
    const off = open * (half + 40);
    g.fillStyle = c.wall;
    g.fillRect(-off, top, half, H - top);
    g.fillRect(half + off, top, half, H - top);
    g.fillStyle = c.edge;
    g.fillRect(half - off - 6, top, 6, H - top);
    g.fillRect(half + off, top, 6, H - top);
    for (let i = 0; i < 4; i++) {
      const y = top + ((H - top) * (i + 0.5)) / 4;
      g.fillRect(half - off - 70, y, 50, 4);
      g.fillRect(half + off + 20, y, 50, 4);
    }
    return;
  }
  // The broken frame, already sliding past the runner.
  const wx = W * (HERO + 0.07) - k * W * 0.3 * (m ? 1 : 0.5);
  g.globalAlpha = fade;
  g.fillStyle = c.wall;
  const jag = (y0: number, y1: number, dir: number) => {
    g.beginPath();
    g.moveTo(wx - 22, y0);
    g.lineTo(wx + 22, y0);
    for (let i = 0; i <= 5; i++) g.lineTo(wx + 22 - i * 9, y1 + dir * hash(i, dir + 5) * 26);
    g.closePath();
    g.fill();
  };
  if (kind === 'wall') {
    jag(top, top + (fy - top) * 0.18, 1);
    jag(fy + 4, fy - 26, -1);
  } else {
    g.fillRect(wx - 6, top, 12, fy - top);
    g.fillStyle = c.edge;
    g.fillRect(wx - 2, top, 4, fy - top);
  }
  g.globalAlpha = 1;
  if (!m) return;
  // Debris: blocks of the wall or shards of the pane, thrown forward with gravity.
  const n = kind === 'wall' ? 16 : 22;
  for (let i = 0; i < n; i++) {
    const y0 = top + (fy - top) * (0.15 + hash(i, 1) * 0.8);
    const vx = 260 + hash(i, 2) * 700,
      vy = -120 - hash(i, 3) * 420;
    const x = wx + vx * k,
      y = y0 + vy * k + 0.5 * 1500 * k * k;
    if (y > H + 40 || x > W + 60) continue;
    const s = kind === 'wall' ? 12 + hash(i, 4) * 22 : 10 + hash(i, 4) * 26;
    g.save();
    g.translate(x, y);
    g.rotate((hash(i, 5) - 0.5) * 14 * k);
    g.globalAlpha = fade;
    g.fillStyle = kind === 'wall' ? (i % 3 ? c.wall : c.edge) : i % 2 ? c.edge + 'cc' : '#ffffffaa';
    if (kind === 'wall') g.fillRect(-s / 2, -s * 0.35, s, s * 0.7);
    else {
      g.beginPath();
      g.moveTo(0, -s / 2);
      g.lineTo(s * 0.22, s / 2);
      g.lineTo(-s * 0.3, s * 0.3);
      g.closePath();
      g.fill();
    }
    g.restore();
  }
  // a burst of dust or glitter at the break
  g.globalAlpha = 0.35 * fade;
  g.fillStyle = kind === 'wall' ? c.wall : c.glow;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.arc(wx + 30 + k * (80 + i * 60), fy - 40 - i * 34, 26 + k * 70, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}
