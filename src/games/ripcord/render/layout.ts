import type { Insets } from '../../../contracts';
export function layout(width: number, height: number, insets: Insets) {
  const w = Math.max(1, width - insets.left - insets.right),
    h = Math.max(1, height - insets.top - insets.bottom);
  const scale = Math.min(w / 1060, h / 580);
  const W = w / scale,
    H = h / scale;
  const mid = W / 2 - 114;
  return {
    W,
    H,
    scale,
    x: insets.left,
    y: insets.top,
    ground: H - 205 - (H - 580) * 0.24,
    // Physical diamond, including large direct touch targets.
    slots: [
      [0, -40],
      [-104, 0],
      [104, 0],
      [0, 40],
    ].map(([x, y]) => ({ x: mid + x - 49, y: H - 82 + y - 37, w: 98, h: 74 })),
    store: { x: mid - 396, y: H - 158, w: 227, h: 144 },
    cast: { x: W - 241, y: H - 140, w: 219, h: 118 },
    choices: [0, 1].map((i) => ({ x: W / 2 - 470 + i * 480, y: H / 2 - 60, w: 460, h: 171 })),
  };
}
export type Layout = ReturnType<typeof layout>;
