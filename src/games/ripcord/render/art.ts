import type { Soul } from '../sim/types';

type G = CanvasRenderingContext2D;
export const ink = '#0b0d12',
  ivory = '#fff1ce',
  gold = '#ffc21a', // hazard yellow (v4: UI accent, never a soul)
  red = '#ff3054';
/** v4 soul colours (the colour rule): Maw amber, Blood crimson, Volt cyan, Siren violet. */
export const colors: Record<Soul, string> = { Maw: '#ffa630', Blood: '#e8203a', Volt: '#45f0ff', Siren: '#b45cff' };
const tau = Math.PI * 2;
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Stable hash in [0, 1), for decoration. */
export const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
export function poly(g: G, c: string, ...xy: number[]) {
  g.fillStyle = c;
  g.beginPath();
  g.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
  g.closePath();
  g.fill();
}
export function line(g: G, c: string, w: number, ...xy: number[]) {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
  g.stroke();
}
export function disc(g: G, x: number, y: number, r: number, c: string, stroke = 0) {
  g.beginPath();
  g.arc(x, y, r, 0, tau);
  if (stroke) {
    g.lineWidth = stroke;
    g.strokeStyle = c;
    g.stroke();
  } else {
    g.fillStyle = c;
    g.fill();
  }
}
function block(g: G, x: number, y: number, w: number, h: number, c: string) {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
}
export function rune(g: G, s: Soul, x: number, y: number, size: number, c = colors[s]) {
  g.save();
  g.translate(x, y);
  g.scale(size / 20, size / 20);
  if (s === 'Maw') {
    poly(g, c, -19, -19, -6, -11, 6, -11, 19, -19, 15, -3, 18, 5, 10, 5, 0, 20, -10, 5, -18, 5, -15, -3);
    for (const k of [-1, 1]) poly(g, ink, k * 12, -4, k * 3, 0, k * 3, 4, k * 10, 1);
    disc(g, 0, 12, 2.6, ink);
  } else if (s === 'Blood') {
    poly(g, c, 0, -21, -12, 1, 12, 1);
    disc(g, 0, 5, 12.7, c);
    disc(g, -5, 7, 3, ivory);
  } else if (s === 'Volt') poly(g, c, 0, -19, 15, -19, 3, -3, 15, -3, -10, 22, -3, 4, -15, 4);
  else {
    disc(g, 0, -5, 11, c);
    disc(g, 0, -16, 3, c);
    disc(g, 0, 14, 4, c);
    poly(g, c, -10, -5, -16, 10, 16, 10, 10, -5);
    block(g, -9, 5, 18, 2, ink);
  }
  g.restore();
}
