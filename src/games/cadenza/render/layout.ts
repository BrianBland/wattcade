// Pure layout math for the Cadenza renderer (unit-tested): HUD boxes and camera framing above the shell HUD.

export interface Box { x: number; y: number; w: number; h: number }
export interface Layout {
  /** Usable height above the shell HUD. */
  UH: number;
  /** three.js setViewOffset y shift so the craft sits in the usable area. */
  viewOffsetY: number;
  score: Box;    // top-left: score, multiplier, chain
  zone: Box;     // top-right: target band and effort time left
  shield: Box;   // top-centre: shield bar
  song: Box;     // under the score: now playing + credit
  pop: Box;      // milestone / bonus / reboot flourish, clear of score and song
  callout: Box;  // primary coaching instruction / drop countdown
  menu: Box;     // pre-game menu: the area it may fill (the panel is content-sized, centred within)
  launch: Box;   // the launch meter (bottom centre, above the shell HUD)
  recap: Box;    // end-of-song recap card
  perf: Box;     // debugStats only: one line of frame stats, bottom-left of the usable area
  /** Phone portrait: score and target share one row, compact type (the world shows through above the road). */
  narrow: boolean;
  /** Bottom of the top HUD band (score / target / song / shield). */
  topH: number;
}

/** `lift(x, w)`: extra px a box along the bottom edge must rise to clear the shell's corner (`games/kit/hudCorner.ts`). */
export function layout(W: number, H: number, insetB: number, lift: (x: number, w: number) => number = () => 0): Layout {
  const b = Math.max(0, Math.min(insetB, H / 2));
  const UH = Math.max(160, H - b);
  const pad = 12, narrow = W < 720;
  const colW = Math.min(W - 2 * pad, narrow ? W - 2 * pad : 290);
  // narrow: score | target in one row, then a one-line song and a thin shield (about half the old stacked height)
  const split = Math.round(W * 0.56);
  const score: Box = narrow ? { x: pad, y: pad, w: split - pad - 3, h: 60 } : { x: pad, y: pad, w: colW, h: 78 };
  const zone: Box = narrow ? { x: split + 3, y: pad, w: W - pad - split - 3, h: 60 } : { x: W - pad - 260, y: pad, w: 260, h: 90 };
  const song: Box = narrow ? { x: pad, y: score.y + score.h + 5, w: colW, h: 26 } : { x: pad, y: score.y + score.h + 6, w: colW, h: 42 };
  const sw = Math.min(narrow ? W - 2 * pad : 340, Math.max(120, narrow ? W - 2 * pad : W - score.w - zone.w - 4 * pad));
  const shield: Box = narrow ? { x: pad, y: song.y + song.h + 5, w: sw, h: 12 } : { x: (W - sw) / 2, y: pad, w: sw, h: 22 };
  const popTop = narrow ? shield.y + shield.h + 6 : song.y + song.h + 6;
  const pop: Box = { x: pad, y: Math.min(UH - 36 - pad, popTop), w: Math.min(W - 2 * pad, 340), h: 36 };
  const rw = Math.min(W - 2 * pad, narrow ? 300 : W < 960 ? 276 : 300), rh = Math.min(240, UH - 2 * pad);
  const recapTop = narrow ? Math.max(pad, (UH - rh) / 2) : Math.min(UH - rh - pad, zone.y + zone.h + 10);
  const recap: Box = { x: narrow ? (W - rw) / 2 : W - pad - rw, y: Math.max(pad, recapTop), w: rw, h: rh };
  const cw = Math.min(W - 2 * pad, narrow ? W - 2 * pad : 520);
  const ch = Math.min(120, Math.max(60, UH - (shield.y + shield.h + 8) - pad));
  // On tall medium-width viewports (e.g. 820×1180 portrait), place callout below the top-right recap band so they never collide.
  const calloutMinY = !narrow && W < 960 && UH > recap.y + recap.h + ch + 2 * pad
    ? Math.max(UH * 0.34, recap.y + recap.h + 12)
    : Math.max(shield.y + shield.h + 8, UH * 0.28);
  const callout: Box = { x: (W - cw) / 2, y: Math.min(UH - ch - pad, calloutMinY), w: cw, h: ch };
  // the menu sizes to its content (centred in this box, scrolling only if the box is too short)
  const mw = Math.min(W - 2 * pad, 460);
  const menu: Box = { x: (W - mw) / 2, y: pad, w: mw, h: UH - 2 * pad };
  const lw = Math.min(W - 2 * pad, 420), lh = 64;
  const launch: Box = { x: (W - lw) / 2, y: UH - lh - pad - lift((W - lw) / 2, lw), w: lw, h: lh };
  const perf: Box = { x: pad, y: UH - 16 - pad, w: Math.min(W - 2 * pad, 300), h: 16 };
  const topH = Math.max(score.y + score.h, zone.y + zone.h, song.y + song.h, shield.y + shield.h);
  // narrow: centre the view in the band between the top HUD and the shell HUD (the horizon drops below the HUD)
  return { UH, viewOffsetY: narrow ? (b - topH) / 2 : b / 2, score, zone, shield, song, pop, callout, menu, launch, recap, perf, narrow, topH };
}
