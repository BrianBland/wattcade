import { layout, playBand } from '../render/layout';

/** The play band the renderer gives the director on a w × h screen over a 92 px bar. */
export function bandOf(w = 1180, h = 820) {
  const insets = { top: 0, left: 0, right: 0, bottom: 92 };
  return playBand(layout(w, h, insets), w, h, insets);
}
