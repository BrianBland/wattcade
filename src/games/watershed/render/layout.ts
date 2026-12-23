// Pure layout math for the Watershed renderer (unit-tested): camera framing and HUD boxes above the shell HUD.

import type { Insets } from '../../../contracts';
import { cornerLift } from '../../kit/hudCorner';

export interface Box { x: number; y: number; w: number; h: number }

export interface Layout {
  /** Usable height above the shell HUD. */
  UH: number;
  /** Pixels to shift the camera view down by (three.js setViewOffset y), so the valley centres in UH. */
  viewOffsetY: number;
  /** Screen y the camera target (valley centre) lands on. */
  focusY: number;
  block: Box;     // top-left: block name, hint, time left
  stats: Box;     // top-right: gorge / delta
  plan: Box;      // top-centre: the ride timeline
  meter: Box;     // water-style meter (heavy ↔ light) under the block card
  popup: Box;     // centred instruction popup (one or two lines)
  /** Wide screen: the HUD cards sit in one strip along the top and the overview turns sideways (camFit). */
  wide: boolean;
  /** NDC band (of the un-offset camera, −1 bottom … 1 top) the overview valley must fit in: below the top strip, above the shell HUD. */
  band: { yLo: number; yHi: number };
  /** The "reset view" chip shown while the player has moved the camera: right edge, under the stats card. */
  camChip: Box;
}

/** Fitts-compliant touch target height for in-ride HUD chips (CSS px). */
export const CHIP_H = 44;

export function layout(W: number, H: number, insetB: number): Layout {
  const b = Math.max(0, Math.min(insetB, H / 2));
  const UH = Math.max(120, H - b);
  const pad = 12, colW = Math.min(W - 2 * pad, W >= 700 ? 310 : 290);
  // Wide (landscape iPad): block · timeline/meter · stats in one strip across the top, so the sideways overview gets
  // the whole width below it. Otherwise a left column (block card, ride timeline, water meter) with stats top-right;
  // the top-centre stays clear: in the upright view that's where the spring and the head of the valley are.
  const wide = W >= 860 && W / UH >= 1.2;
  // Reserve full height for campaign cards (title + badge + objective bar + bonus drops + levee %) so block never collides with plan.
  // On wide viewports, widen the block card into the spare top-strip width so hints and bonuses stay single-line and compact.
  const statsW = 210, planW = wide ? Math.min(280, colW) : colW;
  const blockW = wide ? Math.min(410, Math.max(colW, W - 2 * pad - statsW - planW - 24)) : colW;
  const block: Box = { x: pad, y: pad, w: blockW, h: wide ? 116 : 136 };
  const plan: Box = wide ? { x: block.x + block.w + 8, y: pad, w: planW, h: 34 } : { x: pad, y: block.y + block.h + 6, w: planW, h: 34 };
  const meter: Box = { x: plan.x, y: plan.y + plan.h + 6, w: planW, h: 44 };
  const narrow = W < 700;
  const stats: Box = narrow ? { x: pad, y: meter.y + meter.h + 6, w: colW, h: 70 } : { x: W - pad - statsW, y: pad, w: statsW, h: 96 };
  const pw = Math.min(W - 2 * pad, 600), ph = 92;
  const below = narrow ? stats.y + stats.h + 12 : wide ? block.y + block.h + 12 : meter.y + meter.h + 12;
  const popup: Box = { x: (W - pw) / 2, y: Math.min(Math.max(below, UH * 0.3), UH - ph - pad), w: pw, h: ph };
  const camChip: Box = { x: W - pad - 140, y: Math.max(pad, Math.min(UH - CHIP_H - pad, stats.y + stats.h + 8)), w: 140, h: CHIP_H };
  // the overview's band: below the top strip when wide; otherwise up to the top (the column only covers sky/peaks)
  const off = b / 2, top = wide ? block.y + block.h + 4 : 0;
  const ndc = (row: number) => 1 - (2 * (row + off)) / H;
  return { UH, viewOffsetY: off, focusY: UH / 2, block, stats, plan, meter, popup, wide, band: { yLo: ndc(UH - 4), yHi: ndc(top) }, camChip };
}

/** The pre-game menu: centred, beside the shell's corner when there's room, else above it. */
export function menuBox(W: number, H: number, insets: Pick<Insets, 'bottom'> & Partial<Insets>): Box {
  const i = { top: 0, left: 0, right: 0, ...insets }, UH = layout(W, H, i.bottom).UH, y = Math.max(12, UH * 0.16);
  let w = Math.min(W * 0.92, 760), h = UH - y - 12;
  const lift = cornerLift(i, H, (W - w) / 2, w);
  if (lift > 0) {
    const beside = 2 * (Math.min(...i.occlusions!.filter((r) => r.y >= H / 2).map((r) => r.x)) - W / 2) - 8;
    if (beside >= 560) w = beside; else h = UH - y - lift;
  }
  return { x: (W - w) / 2, y, w, h: Math.max(160, h) };
}

/**
 * The rain cloud's altitude (world units) over grid cell (x, y). It clears the HIGHEST ground anywhere under its
 * footprint, not just the cell under its centre: when the rain carves a gorge beneath it, the cloud must not sink
 * into its own gorge (and below the ridges around it), or the raindrops would start underground. The clearance grows
 * with the cloud so its drawn underside (≈ 0.55 · radius below centre) stays above the terrain.
 */
export function cloudAltitude(heightAt: (x: number, y: number) => number, x: number, y: number, radius: number, sea: number): number {
  let top = Math.max(sea, heightAt(x, y));
  const R = Math.max(2, radius);
  for (let r = R / 2; r <= R + 1e-6; r += R / 2) {
    const n = Math.max(8, Math.ceil(r * 1.5));
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; top = Math.max(top, heightAt(x + Math.cos(a) * r, y + Math.sin(a) * r)); }
  }
  return top + Math.max(9 + radius * 0.35, 3 + radius * 0.65);
}
