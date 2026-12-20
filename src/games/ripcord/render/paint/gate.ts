// The blind gate's dressing (v4, Paint's half of the seam): the toll counter on the lintel and the ward glyphs down
// the pylons. Run owns the gate itself (render/run/crash.ts: shutter, hazard pylons, cracks, lamp, noose, debris);
// it calls drawGateDress() for an intact gate with the box it drew and the blind from snapshot.stakes.blind.
//
//   counter: amber LED digits "dealt/toll" (just the toll still owed on a narrow gate) on a dark plate centred
//            on the lintel; green once cleared, blinking red
//            (1.5 Hz, a few pixels, never a full flash) when failed.
//   ward:    the warded soul's glyph in its neon, stacked down both pylons; `cancel` strikes each glyph through,
//            `double` pairs it ("x2" under the counter). No ward: plain chevrons in the gate's amber.
//
// Pure layout lives in gateLayout() (tested): nothing lands outside the gate's box and lintel.
import type { Soul } from '../../sim/types';

export type GateWard = { soul: Soul; rule: 'cancel' | 'double' } | null;
export type GateDress = { dealt: number; toll: number; ward: GateWard; state: 'open' | 'cleared' | 'failed' };
/** The gate as Run drew it, in stage px: shutter box [L, R) x [T, B), lintel band [T - lintel, T), pylon width. */
export type GateBox = { L: number; R: number; T: number; B: number; lintel: number; pylon: number };

/** Each soul's neon (the same colours as their sword light). */
export const WARD_NEON: Record<Soul, string> = { Maw: '#ffd576', Blood: '#ff4869', Volt: '#75f5fa', Siren: '#dca4ff' };

// 3x5 digits and a slash, rows top to bottom, 3 bits each (msb = left)
const DIGITS: Record<string, number[]> = {
  '0': [7, 5, 5, 5, 7],
  '1': [2, 6, 2, 2, 7],
  '2': [7, 1, 7, 4, 7],
  '3': [7, 1, 3, 1, 7],
  '4': [5, 5, 7, 1, 1],
  '5': [7, 4, 7, 1, 7],
  '6': [7, 4, 7, 5, 7],
  '7': [7, 1, 2, 2, 2],
  '8': [7, 5, 7, 5, 7],
  '9': [7, 5, 7, 1, 7],
  '/': [1, 1, 2, 4, 4],
  x: [0, 5, 2, 5, 0],
};
// 5x5 soul glyphs (5 bits per row): Maw a jaw, Blood a drop, Volt a bolt, Siren a horn
const GLYPHS: Record<Soul, number[]> = {
  Maw: [0b10101, 0b11111, 0b10001, 0b11111, 0b10101],
  Blood: [0b00100, 0b01110, 0b11111, 0b11111, 0b01110],
  Volt: [0b00110, 0b01100, 0b11110, 0b00110, 0b01100],
  Siren: [0b10000, 0b11000, 0b11111, 0b11000, 0b10000],
};
const CHEVRON = [0b10001, 0b01010, 0b00100, 0b00000, 0b00000];

export const counterText = (d: GateDress) => `${Math.max(0, Math.round(Math.min(d.dealt, d.toll)))}/${Math.max(0, Math.round(d.toll))}`;

/** Pure: where the counter plate, its digits and the glyph stack go, at cell size c (stage px per font pixel). */
export function gateLayout(box: GateBox, d: GateDress) {
  const W = box.R - box.L;
  const span = W + box.pylon * 2;
  // "dealt/toll" (and "x2" for a doubling ward) when it fits across the lintel span (gate plus a pylon either side),
  // else just what is still owed
  const x2 = d.ward?.rule === 'double' ? ' x2' : '';
  const fits = (t: string) => t.length * 4 + 1 <= span - 4;
  const owed = String(Math.max(0, Math.round(d.toll - Math.min(d.dealt, d.toll))));
  const text = [counterText(d) + x2, counterText(d), owed + x2, owed].find(fits) ?? owed;
  const chars = text.length;
  const c = Math.max(1, Math.min(Math.floor((span - 4) / (chars * 4 + 1)), Math.floor((box.lintel - 2) / 6) || 1));
  const tw = chars * 4 * c - c;
  const pw = tw + 2 * c + 2,
    ph = 5 * c + 2 * c;
  const px = Math.round(box.L + W / 2 - pw / 2);
  const py = Math.round(box.T - box.lintel / 2 - ph / 2);
  // glyphs: one per ~2.2 glyph heights down each pylon when a pylon can hold one; a narrow gate (Run's 2 px pylons
  // at px 3) wears a single glyph high on the shutter instead
  const g = Math.max(1, Math.floor((box.pylon - 2) / 5));
  const gs = 5 * g;
  const ys: number[] = [];
  let xs: number[];
  if (box.pylon >= gs + 1) {
    for (let y = box.T + gs; y + gs <= box.B - gs; y += Math.round(gs * 2.2)) ys.push(y);
    xs = [box.L + Math.round((box.pylon - gs) / 2), box.R - box.pylon + Math.round((box.pylon - gs) / 2)];
  } else {
    if (box.T + 2 + gs <= box.B) ys.push(box.T + 2);
    xs = [Math.round(box.L + W / 2 - gs / 2)];
  }
  return { text, c, plate: { x: px, y: py, w: pw, h: ph }, textX: px + c + 1, textY: py + c, glyph: { g, size: gs, xs, ys } };
}

function bits(g: CanvasRenderingContext2D, rows: number[], w: number, x: number, y: number, c: number) {
  for (let r = 0; r < rows.length; r++)
    for (let b = 0; b < w; b++) if (rows[r] & (1 << (w - 1 - b))) g.fillRect(x + b * c, y + r * c, c, c);
}

/**
 * Draw the counter and ward glyphs over an intact gate (Run calls this after its shutter, before the noose).
 * `show` is the director's show clock, `m` the motion scale (0 = reduced motion: no blink, steady colours).
 */
export function drawGateDress(g: CanvasRenderingContext2D, box: GateBox, d: GateDress, show: number, m: number) {
  const L = gateLayout(box, d);
  g.save();
  // the counter plate: a dark inset with a lit rim, LED digits in the state's colour
  g.fillStyle = '#0b0d11';
  g.fillRect(L.plate.x, L.plate.y, L.plate.w, L.plate.h);
  g.fillStyle = '#4a525e';
  g.fillRect(L.plate.x, L.plate.y, L.plate.w, 1);
  const blinkOff = d.state === 'failed' && m > 0 && Math.floor(show * 3) % 2 === 1;
  const led = d.state === 'cleared' ? '#7dffa8' : d.state === 'failed' ? (blinkOff ? '#5a0d16' : '#ff2a3a') : '#ffb02a';
  g.fillStyle = led;
  let x = L.textX;
  for (const ch of L.text) {
    const rows = DIGITS[ch];
    if (rows) bits(g, rows, 3, x, L.textY, L.c);
    x += 4 * L.c;
  }
  // the ward glyphs down the pylons (dark once the blind is settled)
  const w = d.ward;
  const settled = d.state !== 'open';
  const neon = settled ? '#2a2f36' : w ? WARD_NEON[w.soul] : '#ffb02a';
  const rows = w ? GLYPHS[w.soul] : CHEVRON;
  const { g: gc, size, xs, ys } = L.glyph;
  for (const gx of xs)
    for (const gy of ys) {
      g.fillStyle = '#0b0d11';
      g.fillRect(gx - 1, gy - 1, size + 2, size + 2);
      g.fillStyle = neon;
      bits(g, rows, 5, gx, gy, gc);
      if (w?.rule === 'cancel') {
        // struck through: a dark diagonal across the glyph
        g.fillStyle = '#0b0d11';
        for (let i = 0; i < size; i++) g.fillRect(gx + i, gy + size - 1 - i, Math.max(1, gc), Math.max(1, gc));
      }
    }
  g.restore();
}
