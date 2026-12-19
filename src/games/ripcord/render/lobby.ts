import type { Insets } from '../../../contracts';
import type { LobbyView } from '../sim/lobby';
import { disc, gold, ink, ivory, line, poly, red } from './art';

type G = CanvasRenderingContext2D;
export type Rect = { x: number; y: number; w: number; h: number };
export type LobbyLayout = { bells: Rect[]; plate: Rect; meter: Rect; title: number; floor: number };

/** Pure layout in CSS px: everything tappable sits above the HUD (h - insets.bottom). */
export function lobbyLayout(w: number, h: number, insets: Insets, count: number): LobbyLayout {
  const top = insets.top + 8,
    bottom = h - insets.bottom - 8,
    left = insets.left + 12,
    right = w - insets.right - 12;
  const usable = Math.max(120, bottom - top);
  const plateH = Math.min(78, usable * 0.2),
    meterH = Math.min(14, usable * 0.04);
  const plate = { x: left + (right - left) * 0.18, y: bottom - plateH - meterH - 14, w: (right - left) * 0.64, h: plateH };
  const meter = { x: plate.x, y: bottom - meterH, w: plate.w, h: meterH };
  const title = top + Math.min(40, usable * 0.09);
  const bellTop = title + 40,
    bellBottom = plate.y - 16;
  const span = (right - left) / count;
  const size = Math.max(36, Math.min(span * 0.62, (bellBottom - bellTop) * 0.62, (right - left) * 0.22));
  const bells = Array.from({ length: count }, (_, i) => ({
    x: left + span * i + (span - size) / 2,
    y: bellTop,
    w: size,
    h: Math.max(size, bellBottom - bellTop),
  }));
  return { bells, plate, meter, title, floor: plate.y - 6 };
}

function bell(g: G, cx: number, top: number, size: number, swing: number, lit: boolean) {
  g.save();
  g.translate(cx, top);
  g.rotate(swing);
  line(g, '#6b5232', 3, 0, -top, 0, size * 0.12);
  const y = size * 0.12,
    hw = size * 0.42,
    hh = size * 0.7;
  const body = lit ? '#e8b65a' : '#8a6a3c',
    rim = lit ? '#ffd98a' : '#a8844e';
  poly(g, '#4a3a22', -size * 0.16, y, size * 0.16, y, size * 0.12, y + size * 0.1, -size * 0.12, y + size * 0.1);
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(-hw * 0.42, y + size * 0.1);
  g.quadraticCurveTo(-hw * 0.55, y + hh * 0.55, -hw, y + hh);
  g.lineTo(hw, y + hh);
  g.quadraticCurveTo(hw * 0.55, y + hh * 0.55, hw * 0.42, y + size * 0.1);
  g.closePath();
  g.fill();
  poly(g, rim, -hw * 1.06, y + hh, hw * 1.06, y + hh, hw * 0.98, y + hh + size * 0.07, -hw * 0.98, y + hh + size * 0.07);
  g.globalAlpha = 0.35;
  poly(g, '#fff4d0', -hw * 0.25, y + size * 0.16, -hw * 0.12, y + size * 0.16, -hw * 0.5, y + hh * 0.92, -hw * 0.68, y + hh * 0.92);
  g.globalAlpha = 1;
  disc(g, Math.sin(swing * 2) * hw * 0.3, y + hh + size * 0.1, size * 0.07, '#4a3a22');
  g.restore();
}

/** The belfry: three hanging bells (20 / 32 / 45 min), an oath plate and the spin-to-start meter. */
export function drawLobby(g: G, s: LobbyView, w: number, h: number, insets: Insets, motion: number): LobbyLayout {
  const l = lobbyLayout(w, h, insets, s.lengths.length);
  // Backdrop, full-bleed: dusk sky through arches, spires and a stone parapet.
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#1d1236');
  sky.addColorStop(0.55, '#4a2350');
  sky.addColorStop(1, '#1a0f22');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#140c20';
  for (let i = 0; i < 14; i++) {
    const x = (i / 13) * w,
      sh = h * (0.18 + ((i * 37) % 11) / 40);
    poly(g, '#140c20', x - 18, l.floor, x - 10, l.floor - sh * 0.7, x, l.floor - sh, x + 10, l.floor - sh * 0.7, x + 18, l.floor);
  }
  const arches = 4;
  for (let i = 0; i <= arches; i++) {
    const x = (i / arches) * w;
    g.fillStyle = '#20162c';
    g.fillRect(x - 16, 0, 32, l.floor);
  }
  g.fillStyle = '#2b2033';
  g.fillRect(0, l.floor, w, h - l.floor);
  g.fillStyle = '#3a2d40';
  g.fillRect(0, l.floor, w, 6);

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = ivory;
  g.font = `700 ${Math.round(Math.min(30, h * 0.05))}px Georgia, serif`;
  g.fillText('RING A BELL TO CHOOSE THE RIDE', w / 2, l.title);

  s.lengths.forEach((min, i) => {
    const b = l.bells[i],
      lit = i === s.choice;
    const since = s.t - s.rang;
    const swing = lit && since < 2.4 ? motion * 0.35 * Math.exp(-since * 1.6) * Math.sin(since * 9) : 0;
    const size = b.w;
    if (lit) {
      const glow = g.createRadialGradient(b.x + size / 2, b.y + size * 0.5, 4, b.x + size / 2, b.y + size * 0.5, size);
      glow.addColorStop(0, 'rgba(255,191,97,0.35)');
      glow.addColorStop(1, 'rgba(255,191,97,0)');
      g.fillStyle = glow;
      g.fillRect(b.x - size / 2, b.y - size * 0.3, size * 2, size * 1.8);
    }
    bell(g, b.x + size / 2, b.y, size, swing, lit);
    g.fillStyle = lit ? gold : 'rgba(255,241,206,0.7)';
    g.font = `800 ${Math.round(size * 0.24)}px Georgia, serif`;
    g.fillText(min + ' MIN', b.x + size / 2, b.y + size * 1.28);
  });

  // Oath plate.
  const p = l.plate;
  g.fillStyle = '#3d2a1a';
  g.fillRect(p.x - 4, p.y - 4, p.w + 8, p.h + 8);
  g.fillStyle = ink;
  g.fillRect(p.x, p.y, p.w, p.h);
  g.strokeStyle = gold;
  g.lineWidth = 2;
  g.strokeRect(p.x + 4, p.y + 4, p.w - 8, p.h - 8);
  const oath = s.oaths[s.oath];
  g.fillStyle = ivory;
  g.font = `700 ${Math.round(p.h * 0.3)}px Georgia, serif`;
  g.fillText(oath ? oath.name : 'No oath', p.x + p.w / 2, p.y + p.h * 0.36);
  g.fillStyle = 'rgba(255,241,206,0.75)';
  g.font = `500 ${Math.round(p.h * 0.2)}px Georgia, serif`;
  const sub =
    s.oaths.length > 1
      ? (oath?.rule ?? '') + '  •  tap or ▲ to change'
      : s.firstRide
        ? 'Your first ride • oaths are sworn later'
        : 'Finish a ride to swear an oath';
  g.fillText(sub, p.x + p.w / 2, p.y + p.h * 0.7);
  if (s.scars.length) {
    g.fillStyle = red;
    g.font = `700 ${Math.round(p.h * 0.2)}px Georgia, serif`;
    g.fillText('The Archbishop returns scarred', w / 2, p.y - p.h * 0.28);
  }

  // Spin-to-start meter.
  const m = l.meter;
  g.fillStyle = 'rgba(0,0,0,0.5)';
  g.fillRect(m.x, m.y, m.w, m.h);
  g.fillStyle = gold;
  g.fillRect(m.x, m.y, m.w * s.start, m.h);
  g.fillStyle = ivory;
  g.font = `600 ${Math.round(Math.max(10, m.h * 0.85))}px Georgia, serif`;
  g.fillText(s.start > 0 ? 'Keep spinning…' : 'Press A or spin to begin', m.x + m.w / 2, m.y + m.h / 2 + 1);
  if (s.rides) {
    g.fillStyle = 'rgba(255,241,206,0.6)';
    g.font = `500 ${Math.round(Math.max(11, h * 0.022))}px Georgia, serif`;
    const bits = [s.rides + ' rides', s.bestDistrict ? 'best district ' + s.bestDistrict : '', s.bossesSlain ? 'Archbishop slain ×' + s.bossesSlain : ''];
    g.fillText(bits.filter(Boolean).join('  •  '), w / 2, l.title + 28);
  }
  return l;
}

export const inside = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
