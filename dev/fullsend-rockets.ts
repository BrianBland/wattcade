// Full Send reward art review: every rocket at three thrust levels on the road bike, and the new bikes with and without a rocket.
// `?t=1.3` freezes time (for captures); `?bike=` previews the rockets on another bike.
import { ROCKETS } from '../src/games/fullsend/rockets';
import { drawRocket, mountFor } from '../src/games/fullsend/render/rockets';
import { drawRider } from '../src/cosmetics/draw/rider';
import { BIKES } from '../src/cosmetics/draw/bikes';
import { riderLook } from '../src/cosmetics/unlocks';
import { ACHIEVEMENTS } from '../src/progression';
import { testProfile } from '../src/core';

const q = new URLSearchParams(location.search), frozen = q.has('t') ? Number(q.get('t')) : null;
const all = ACHIEVEMENTS.map((a) => a.id);
const look = (bike: string, paint?: string) => riderLook(testProfile({ color: '#4cc9f0', level: 50, achievements: all, cosmetics: { loadout: { bike, ...(paint ? { paint } : {}) } } as never }));
const cv = document.getElementById('c') as HTMLCanvasElement, g = cv.getContext('2d')!;
const S = 2, COLW = 330, CLOSE = 300, ROWH = 110, POWERS = [0.4, 1.2, 2.6], bikeQ = q.get('bike') ?? 'road';
const W = 170 + CLOSE + COLW * 3, H = 60 + ROWH * ROCKETS.length + 280;
cv.width = W * 2; cv.height = H * 2; cv.style.width = `${W}px`; cv.style.height = `${H}px`;
function frame(now: number) {
  const t = frozen ?? now / 1000;
  g.setTransform(2, 0, 0, 2, 0, 0); g.fillStyle = '#141826'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#e8ecf4'; g.font = '700 15px system-ui'; g.fillText('Rockets (Full Send setup sign) at easy / sprint / flat-out thrust', 16, 26);
  g.font = '600 12px system-ui'; g.fillText('close up', 170 + 110, 48); POWERS.forEach((p, i) => g.fillText(['easy spin', 'sprinting', 'flat out / jet'][i], 170 + CLOSE + i * COLW + 200, 48));
  const L = look(bikeQ);
  ROCKETS.forEach((r, i) => {
    const y0 = 60 + i * ROWH;
    g.fillStyle = i % 2 ? '#1a1f30' : '#171b2a'; g.fillRect(0, y0, W, ROWH);
    g.fillStyle = '#ffd23b'; g.font = '800 14px system-ui'; g.fillText(r.name, 16, y0 + 40);
    g.fillStyle = '#9aa3b8'; g.font = '500 11px system-ui'; g.fillText(r.achievement ? r.hint.split(' · ')[0] : 'starter', 16, y0 + 58);
    g.save(); g.translate(170 + CLOSE - 10, y0 + ROWH / 2 + 75); g.scale(6, 6); // the body big, at an easy spin
    drawRocket(g, 0.5, t + i * 0.13, 30, r.id, mountFor(BIKES.road)); g.restore();
    POWERS.forEach((p, k) => {
      g.save(); g.translate(170 + CLOSE + k * COLW + 300, y0 + ROWH - 18); g.scale(S, S); g.imageSmoothingEnabled = false;
      g.fillStyle = '#3a3f52'; g.fillRect(-150, 0, 165, 1);
      drawRocket(g, p, t + i * 0.13, 30, r.id, mountFor(BIKES[L.bike]));
      drawRider(g, L, t * 1.4, t * 8, { t, speed: 14, gear: null });
      g.restore();
    });
  });
  const yb = 60 + ROWH * ROCKETS.length;
  g.fillStyle = '#e8ecf4'; g.font = '700 15px system-ui'; g.fillText('New bikes (shared Locker) — Moon Rover: Moonwalker · Streamliner: Gold Standard', 16, yb + 28);
  const bikes: Array<[string, string | undefined, string]> = [['moonrover', undefined, 'Moon Rover'], ['streamliner', undefined, 'Streamliner'], ['streamliner', 'fs_gold_rush', 'Streamliner · Gold Rush paint']];
  bikes.forEach(([b, paint, name], k) => {
    const x = 170 + k * 420 + 80;
    g.fillStyle = '#9aa3b8'; g.font = '600 12px system-ui'; g.fillText(name, x - 30, yb + 54);
    for (const [row, rocket] of [[0, null], [1, 'retro']] as const) {
      g.save(); g.translate(x + 60 + (rocket ? 60 : 0), yb + 150 + row * 110); g.scale(3, 3); g.imageSmoothingEnabled = false;
      g.fillStyle = '#3a3f52'; g.fillRect(-60, 0, 100, 1);
      const L2 = look(b, paint);
      if (rocket) drawRocket(g, 1.4, t, 30, b === 'moonrover' ? 'retro' : 'ion', mountFor(BIKES[b]));
      drawRider(g, L2, t * 1.4, t * 8, { t, speed: rocket ? 20 : 8, gear: null });
      g.restore();
    }
  });
  if (frozen == null) requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
