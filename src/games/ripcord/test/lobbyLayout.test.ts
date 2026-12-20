import { expect, it } from 'vitest';
import { lobbyLayout } from '../render/lobby';
import { buildCardRect } from '../render/buildCard';

it('keeps every bell, the oath plate, the start meter and the build card above the HUD', () => {
  for (const [w, h, b] of [[1180, 820, 92], [820, 1180, 92], [640, 360, 120], [1366, 1024, 140]]) {
    for (const n of [1, 3]) {
      const l = lobbyLayout(w, h, { top: 0, left: 0, right: 0, bottom: b }, n);
      for (const r of [...l.bells.map((x) => ({ ...x, h: x.w * 1.4 })), l.plate, l.meter]) {
        expect(r.y + r.h).toBeLessThanOrEqual(h - b);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(w);
      }
    }
    const c = buildCardRect(w, h, b);
    expect(c.y + c.h).toBeLessThanOrEqual(h - b);
  }
});
