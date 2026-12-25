import { layout } from '../render/layout';
import type { CamView } from '../render/run/camera';
import { PX } from '../render/run/tune';

/** The play band the renderer gives the director on a w × h screen over a 92 px bar. */
export function bandOf(w = 1180, h = 820): CamView {
  const l = layout(w, h, { top: 0, left: 0, right: 0, bottom: 92 });
  return { w, h, top: l.y + l.world.top * l.scale, bottom: Math.min(h - 92, l.y + l.world.bottom * l.scale), px: PX };
}
