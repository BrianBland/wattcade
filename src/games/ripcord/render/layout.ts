import type { Insets } from '../../../contracts';
export function layout(width: number, height: number, insets: Insets) {
  const w = Math.max(1, width - insets.left - insets.right),
    h = Math.max(1, height - insets.top - insets.bottom);
  const scale = Math.min(w / 1060, h / 508);
  const W = w / scale,
    H = h / scale;
  return {
    W,
    H,
    scale,
    x: insets.left,
    y: insets.top,
    ground: H - 122 - (H - 508) * 0.32,
    cast: { x: W - 254, y: H - 94, w: 230, h: 76 },
    choices: [0, 1].map((i) => ({ x: W / 2 - 470 + i * 480, y: H / 2 - 60, w: 460, h: 171 })),
  };
}
export type Layout = ReturnType<typeof layout>;
