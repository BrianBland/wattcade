import { describe, expect, it } from 'vitest';
import { CHROME_PX, EDGE_PX, formatStormHud, hudLayout, ROW_PX, rowWindow } from '../render/panel';

interface Rect { x: number; y: number; w: number; h: number }
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

describe('build menu row window', () => {
  it('never needs more height than is available, and always contains the selection', () => {
    for (const H of [320, 480, 600, 768, 1000]) for (let sel = 0; sel < 13; sel++) {
      const w = rowWindow(13, sel, H);
      expect(w.start).toBeLessThanOrEqual(sel);
      expect(sel).toBeLessThan(w.start + w.count);
      expect(w.start + w.count).toBeLessThanOrEqual(13);
      if (w.count > 3) expect(CHROME_PX + w.count * ROW_PX).toBeLessThanOrEqual(H);
    }
  });
  it('shows everything when there is room', () => {
    expect(rowWindow(13, 12, 1200)).toEqual({ start: 0, count: 13 });
  });
});

describe('HUD panel layout above insets', () => {
  it('stacks the storm banner on portrait iPad and keeps build, ships, storm, and coach panels non-overlapping', () => {
    // Positive baseline: on 820 px portrait, a 440 px inline storm banner at top:12 would collide with tl (256 px) and tr (238 px).
    const tlRect: Rect = { x: EDGE_PX, y: EDGE_PX, w: 256, h: 150 };
    const trRect: Rect = { x: 820 - EDGE_PX - 238, y: EDGE_PX, w: 238, h: 130 };
    const naiveStorm: Rect = { x: (820 - 440) / 2, y: EDGE_PX, w: 440, h: 76 };
    expect(overlaps(naiveStorm, tlRect)).toBe(true);
    expect(overlaps(naiveStorm, trRect)).toBe(true);

    // Across landscape (1180x728 above 92px HUD), portrait (820x1088), and compact (720x500): zero pairwise overlap.
    const cases = [
      { viewW: 1180, viewH: 820 - 92, tlW: 256, tlH: 150, trW: 238, trH: 145, stormH: 76 },
      { viewW: 820, viewH: 1180 - 92, tlW: 256, tlH: 150, trW: 238, trH: 145, stormH: 76 },
      { viewW: 720, viewH: 600 - 92, tlW: 210, tlH: 144, trW: 190, trH: 120, stormH: 76 },
    ];
    for (const c of cases) {
      const l = hudLayout({ ...c, stormActive: true, buildOpen: true });
      const tl: Rect = { x: EDGE_PX, y: EDGE_PX, w: c.tlW, h: c.tlH };
      const tr: Rect = { x: c.viewW - EDGE_PX - c.trW, y: EDGE_PX, w: c.trW, h: c.trH };
      const stormW = Math.min(440, l.stormMaxW);
      const storm: Rect = { x: (c.viewW - stormW) / 2, y: l.stormTop, w: stormW, h: c.stormH };
      const build: Rect = { x: c.viewW - EDGE_PX - l.buildW, y: c.viewH - EDGE_PX - l.buildMaxH, w: l.buildW, h: l.buildMaxH };
      const coach: Rect = { x: EDGE_PX, y: c.viewH - EDGE_PX - 64, w: l.coachMaxW, h: 64 };
      const toastW = Math.min(260, l.toastMaxW);
      const toast: Rect = { x: l.toastCenterX - toastW / 2, y: c.viewH - l.toastBottom - 34, w: toastW, h: 34 };

      const rects = [tl, tr, storm, build, coach, toast];
      for (const r of rects) {
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.y + r.h).toBeLessThanOrEqual(c.viewH);
      }
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          expect(overlaps(rects[i], rects[j])).toBe(false);
        }
      }
      // Portrait stacks storm banner; landscape keeps it inline on the top row.
      expect(l.stormTop > EDGE_PX).toBe(c.viewW < 1020);
    }
  });
});

describe('storm and lightning surge HUD copy', () => {
  it('shows lamp danger only below stormZone, and displays personal watt target + bonus framing during surges', () => {
    const base = { duration: 75, timeInPhase: 36, integrity: 0.9, failed: false, requirement: 3 };
    // Positive baseline: dropping below Zone 3 during a surge still warns truthfully that Zone 3+ keeps the lamp alive.
    const danger = formatStormHud({ ...base, zone: 2, surge: true, surgeLeft: 12, surgeProgress: 0, surgeHit: false, surgeTargetW: 264, surgeZone: 5 });
    expect(danger.coachMsg).toContain('Zone 3+');
    expect(danger.coachColor).toBe('#ff8a7a');

    // Holding Zone 3 during a surge is lamp-safe: coach shows gold optional bonus prompt, banner shows personal watts & surge countdown.
    const safe = formatStormHud({ ...base, zone: 3, surge: true, surgeLeft: 12, surgeProgress: 0.25, surgeHit: false, surgeTargetW: 264, surgeZone: 5 });
    expect(safe.bannerHead).toContain('264 W+');
    expect(safe.bannerTime).toBe('12s');
    expect(safe.barPct).toBe(25);
    expect(safe.coachMsg).toContain('Lamp safe');
    expect(safe.coachColor).toBe('#ffd84a');

    // Completing surge salvage celebrates and stops pulsing.
    const won = formatStormHud({ ...base, zone: 4, surge: true, surgeLeft: 3, surgeProgress: 1, surgeHit: true, surgeTargetW: 264, surgeZone: 5 });
    expect(won.bannerHead).toContain('SALVAGE WON');
    expect(won.pulse).toBe(false);
    expect(won.barPct).toBe(100);
    expect(won.coachColor).toBe('#7dff9a');
  });
});
