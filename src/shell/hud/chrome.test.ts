import { describe, expect, it } from 'vitest';
import { ChromePeek, PEEK_IN_S, PEEK_OUT_S, PEEK_PILL_MAX, PEEK_PILL_MIN, chromeMode, offTarget, peekSlot } from './chrome';
import type { ZoneView } from './ZoneWidget';

const view = (zone: number, source: 'power' | 'hr' = 'power'): ZoneView => ({ source, pos: { zone, pos: (zone - .5) / 5 } as ZoneView['pos'] });
const bike = { cadence3s: 90, hr5s: 140 };

it('follows the game unless the rider chose Always or Never', () => {
  expect(chromeMode(undefined, undefined)).toEqual({ hidden: false, peeks: false });
  expect(chromeMode('full', 'game')).toEqual({ hidden: false, peeks: false });
  expect(chromeMode('none', undefined)).toEqual({ hidden: true, peeks: true });
  expect(chromeMode('none', 'game')).toEqual({ hidden: true, peeks: true });
  expect(chromeMode('none', 'always')).toEqual({ hidden: false, peeks: false });
  // Never hides the bar in any game and keeps it gone: the rider asked for no bar
  expect(chromeMode('full', 'never')).toEqual({ hidden: true, peeks: false });
  expect(chromeMode('none', 'never')).toEqual({ hidden: true, peeks: false });
});

it('is off target outside the zone band or the cadence band, and never on unknown readings', () => {
  const hud = { targetZone: { min: 2 as const, max: 3 as const } };
  expect(offTarget(view(2), hud, bike)).toBe(false);
  expect(offTarget(view(3), hud, bike)).toBe(false);
  expect(offTarget(view(1), hud, bike)).toBe(true);
  expect(offTarget(view(4), hud, bike)).toBe(true);
  expect(offTarget(view(1, 'hr'), hud, { ...bike, hr5s: null })).toBe(false); // waiting for HR
  expect(offTarget(view(1), {}, bike)).toBe(false); // no target, nothing to drift from
  const cad = { targetCadence: { min: 80, max: 95 } };
  expect(offTarget(view(1), cad, bike)).toBe(false);
  expect(offTarget(view(1), cad, { ...bike, cadence3s: 70 })).toBe(true);
  expect(offTarget(view(1), cad, { ...bike, cadence3s: 101 })).toBe(true);
  expect(offTarget(view(1), { targetCadence: { min: 95 } }, { ...bike, cadence3s: 120 })).toBe(false);
});

it('slides in after five seconds off target and out after three back on', () => {
  const p = new ChromePeek(), dt = .25; // exact in binary, so the sums land on the thresholds
  const run = (s: number, off: boolean) => { for (let n = Math.round(s / dt); n > 0; n--) p.tick(dt, off); return p.visible; };
  expect(run(PEEK_IN_S - .25, true)).toBe(false);
  expect(run(.25, true)).toBe(true);
  expect(run(PEEK_OUT_S - .25, false)).toBe(true);
  // a brief drift back off restarts the out timer
  expect(run(.5, true)).toBe(true);
  expect(run(PEEK_OUT_S - .25, false)).toBe(true);
  expect(run(.25, false)).toBe(false);
  // short drifts never add up to a peek
  for (let i = 0; i < 5; i++) { run(2, true); run(.5, false); }
  expect(p.visible).toBe(false);
  run(PEEK_IN_S, true); expect(p.visible).toBe(true);
  p.reset(); expect(p.visible).toBe(false);
});

describe('peekSlot: the returning pill shares the bottom row with the buttons', () => {
  it('centres in an empty row, capped at the pill width', () => {
    expect(peekSlot(1180, 12, 1120)).toEqual({ left: 380, width: PEEK_PILL_MAX, above: false });
  });
  it('sits left of right-anchored controller statuses, as near the middle as it can', () => {
    const s = peekSlot(1180, 12, 1120, { l: 800, r: 1110 });
    expect(s.above).toBe(false);
    expect(s.left + s.width).toBeLessThanOrEqual(792);
    expect(s.left).toBe(372);
  });
  it('hugs centred touch keys from the wider side', () => {
    const s = peekSlot(1180, 12, 1120, { l: 340, r: 840 });
    expect(s).toEqual({ left: 12, width: 320, above: false });
  });
  it('moves one row up only when no span beside the keys fits', () => {
    const s = peekSlot(390, 12, 320, { l: 20, r: 370 });
    expect(s.above).toBe(true);
    expect(s.width).toBe(308);
    expect(s.width).toBeGreaterThanOrEqual(PEEK_PILL_MIN);
  });
});
