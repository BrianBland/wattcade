import { describe, expect, it } from 'vitest';
import { BASE_X, BASE_Y, PADS, ROAD_LENGTH, roadAt } from '../sim/defs';
import { FIELD_H, FIELD_W, TURRET_R } from '../sim/road';
import { toScreen, toWorld, type FieldView } from '../render/fieldView';
import { layout } from '../render/layout';

describe('field view', () => {
  const views: FieldView[] = [{ x: 30, y: 160, k: 7.3, turned: false }, { x: 284, y: 12, k: 6.6, turned: true }];
  it('round-trips world and screen in both orientations', () => {
    for (const v of views) for (const p of [{ x: 0, y: 0 }, { x: FIELD_W, y: FIELD_H }, { x: BASE_X, y: BASE_Y }, ...PADS]) {
      const back = toWorld(v, toScreen(v, p));
      expect(back.x).toBeCloseTo(p.x, 9); expect(back.y).toBeCloseTo(p.y, 9);
    }
  });
  it('the turret, its apron and the whole road stay inside the field above the HUD', () => {
    for (const [w, h] of [[1366, 1024], [1180, 820], [820, 1180], [390, 844], [844, 390]]) for (const inset of [0, 90, 160]) {
      const L = layout(w, h, inset);
      const apron = toScreen(L.field, { x: BASE_X, y: BASE_Y + TURRET_R });
      expect(L.field.turned ? toScreen(L.field, { x: BASE_X + TURRET_R, y: BASE_Y }).y : apron.y).toBeLessThanOrEqual(h - inset + 0.5);
      for (let d = 0; d <= ROAD_LENGTH; d += 5) { const q = toScreen(L.field, roadAt(d)); expect(q.y).toBeLessThanOrEqual(h - inset + 0.5); }
    }
  });
});
