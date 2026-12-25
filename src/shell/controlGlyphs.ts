import type { ControlHint, ControlTarget } from '../contracts';
import { UI } from '../ui/tokens';

const DPAD = '#8a84b8', SHIFT = '#b07cff', PADDLE = '#00f0ff', POWER = '#ffb020';
const G: Partial<Record<ControlTarget, { glyph: string; color: string }>> = {
  a: { glyph: 'A', color: UI.controller.a }, b: { glyph: 'B', color: UI.controller.b }, y: { glyph: 'Y', color: UI.controller.y }, z: { glyph: 'Z', color: UI.controller.z },
  up: { glyph: '▲', color: DPAD }, down: { glyph: '▼', color: DPAD }, left: { glyph: '◀', color: DPAD }, right: { glyph: '▶', color: DPAD }, dpad: { glyph: '✥', color: DPAD },
  paddles: { glyph: '⇕', color: PADDLE },
  shiftersL: { glyph: 'L±', color: SHIFT }, shiftersR: { glyph: 'R±', color: SHIFT },
  shiftUpL: { glyph: 'L+', color: SHIFT }, shiftDnL: { glyph: 'L−', color: SHIFT }, shiftUpR: { glyph: 'R+', color: SHIFT }, shiftDnR: { glyph: 'R−', color: SHIFT },
  powerUpL: { glyph: 'L⏻', color: POWER }, powerUpR: { glyph: 'R⏻', color: POWER }, onOffL: { glyph: 'L●', color: POWER }, onOffR: { glyph: 'R●', color: POWER },
};

/** Ride-style glyph + colour for a control target. */
export function controlGlyph(t: ControlTarget): { glyph: string; color: string } {
  return G[t] ?? { glyph: String(t).slice(0, 2).toUpperCase(), color: DPAD };
}

/** Controller guide rows: identical labels merged ("▲▼ Move"). */
export function controlRows(hints: readonly ControlHint[]) {
  const rows: Array<{ glyphs: Array<{ glyph: string; color: string }>; label: string }> = [];
  for (const h of hints) {
    const r = rows.find((x) => x.label === h.label);
    if (r) r.glyphs.push(controlGlyph(h.button));
    else rows.push({ glyphs: [controlGlyph(h.button)], label: h.label });
  }
  return rows;
}
