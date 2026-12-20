import type { Insets } from '../../../contracts';
import type { LobbyView } from '../sim/lobby';
import { ink, ivory, poly, red } from './art';
import { HAZARD, STEEL } from './reelsArt';

type G = CanvasRenderingContext2D;
export type Rect = { x: number; y: number; w: number; h: number };
/** `bells` are the ride-length pulls (the key predates the cyber-metal re-theme; the renderer hit-tests it). */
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

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const font = (weight: number, px: number) => `${weight} ${Math.max(18, Math.round(px))}px ${FONT}`;
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** A ripcord hanging from a pulley block: steel cable down to a T-grip (hazard-striped when chosen). */
function pull(g: G, cx: number, top: number, size: number, drop: number, lit: boolean) {
  const block = { w: size * 0.34, h: size * 0.2 };
  // Cable from the top of the screen to the block, and on down to the grip.
  g.fillStyle = STEEL[1];
  g.fillRect(cx - 1.5, 0, 3, top);
  g.fillStyle = '#1f2733';
  g.fillRect(cx - block.w / 2, top, block.w, block.h);
  g.fillStyle = STEEL[2];
  g.fillRect(cx - block.w / 2, top, block.w, 3);
  g.fillStyle = '#07090d';
  g.beginPath();
  g.arc(cx, top + block.h / 2, block.h * 0.28, 0, Math.PI * 2);
  g.fill();
  const gy = top + block.h + size * 0.46 + drop;
  g.fillStyle = lit ? STEEL[3] : STEEL[1];
  g.fillRect(cx - 1.5, top + block.h, 3, gy - top - block.h);
  // The grip: a T-bar with an ink rim, hazard stripes when lit, a red tag under it.
  const gw = size * 0.82,
    gh = size * 0.2;
  const x = cx - gw / 2;
  g.fillStyle = '#07090d';
  g.fillRect(x - 3, gy - 3, gw + 6, gh + 6);
  g.fillStyle = lit ? HAZARD : '#3f4d60';
  g.fillRect(x, gy, gw, gh);
  g.save();
  g.beginPath();
  g.rect(x, gy, gw, gh);
  g.clip();
  g.fillStyle = lit ? '#0b0d12' : '#2c3746';
  for (let sx = x - gh; sx < x + gw; sx += gh * 1.2) poly(g, g.fillStyle as string, sx, gy + gh, sx + gh * 0.6, gy, sx + gh * 1.0, gy, sx + gh * 0.4, gy + gh);
  g.restore();
  g.fillStyle = lit ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)';
  g.fillRect(x, gy, gw, 2);
  const tw = size * 0.2;
  g.fillStyle = lit ? '#e8203a' : '#5a1a24';
  g.fillRect(cx - tw / 2, gy + gh + 3, tw, size * 0.18);
  g.fillStyle = '#07090d';
  g.beginPath();
  g.arc(cx, gy + gh + 3 + size * 0.05, size * 0.025, 0, Math.PI * 2);
  g.fill();
}

/** Night over the scrap city: antenna towers, a dead god's helm sunk in the skyline, rain. */
function backdrop(g: G, l: LobbyLayout, w: number, h: number, t: number, motion: number) {
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#05070b');
  sky.addColorStop(0.5, '#0f1824');
  sky.addColorStop(0.78, '#2a0f18');
  sky.addColorStop(1, '#0b0d12');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  // The dead god: a vast cracked helm on the horizon, one ember eye (steady, no flashing).
  const hx = w * 0.7,
    hy = l.floor,
    R = Math.min(w * 0.36, h * 0.5);
  g.fillStyle = '#18202c';
  g.beginPath();
  g.moveTo(hx - R, hy);
  g.lineTo(hx - R * 0.9, hy - R * 0.55);
  g.lineTo(hx - R * 0.5, hy - R * 0.92);
  g.lineTo(hx + R * 0.15, hy - R);
  g.lineTo(hx + R * 0.7, hy - R * 0.78);
  g.lineTo(hx + R * 0.95, hy - R * 0.35);
  g.lineTo(hx + R, hy);
  g.closePath();
  g.fill();
  g.strokeStyle = '#33405a';
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = '#05070b';
  g.fillRect(hx - R * 0.62, hy - R * 0.5, R * 1.2, R * 0.1);
  poly(g, '#05070b', hx - R * 0.1, hy - R, hx + R * 0.02, hy - R * 0.62, hx - R * 0.08, hy - R * 0.55);
  const eye = g.createRadialGradient(hx + R * 0.26, hy - R * 0.455, 1, hx + R * 0.26, hy - R * 0.455, R * 0.22);
  eye.addColorStop(0, 'rgba(232,32,58,0.45)');
  eye.addColorStop(1, 'rgba(232,32,58,0)');
  g.fillStyle = eye;
  g.fillRect(hx, hy - R * 0.7, R * 0.6, R * 0.5);
  g.fillStyle = '#e8203a';
  g.fillRect(hx + R * 0.18, hy - R * 0.48, R * 0.16, R * 0.05);
  // Skyline blocks with a few lit windows, and antenna masts with slow red lamps.
  for (let i = 0; i < 18; i++) {
    const bw = w * (0.04 + hash(i) * 0.05),
      bx = (i / 18) * w + hash(i + 40) * 20 - 10,
      bh = h * (0.05 + hash(i + 9) * 0.13);
    g.fillStyle = i % 2 ? '#0a0e15' : '#0d121b';
    g.fillRect(bx, l.floor - bh, bw, bh);
    for (let k = 0; k < 6; k++) {
      if (hash(i * 7 + k) < 0.55) continue;
      g.fillStyle = hash(i + k) < 0.5 ? 'rgba(69,240,255,0.5)' : 'rgba(255,166,48,0.5)';
      g.fillRect(bx + 4 + (k % 2) * (bw * 0.5), l.floor - bh + 6 + Math.floor(k / 2) * 10, 3, 4);
    }
    if (i % 4 === 1) {
      g.fillStyle = '#121925';
      g.fillRect(bx + bw / 2 - 1, l.floor - bh - h * 0.12, 2, h * 0.12);
      const on = motion ? 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2 + i)) : 0.6;
      g.fillStyle = `rgba(232,32,58,${on})`;
      g.fillRect(bx + bw / 2 - 2, l.floor - bh - h * 0.12 - 3, 4, 4);
    }
  }
  // Rain (thin cyan streaks; still under reduced motion).
  g.strokeStyle = 'rgba(120,200,230,0.18)';
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i < 70; i++) {
    const x = (hash(i) * w + t * 40 * motion) % w,
      y = (hash(i + 99) * l.floor + t * 520 * motion) % l.floor;
    g.moveTo(x, y);
    g.lineTo(x - 3, y + 12);
  }
  g.stroke();
  // A steel gantry deck with a hazard edge.
  g.fillStyle = '#141a22';
  g.fillRect(0, l.floor, w, h - l.floor);
  g.fillStyle = '#0b0d12';
  g.fillRect(0, l.floor, w, 8);
  g.fillStyle = HAZARD;
  for (let x = -16; x < w; x += 32) poly(g, HAZARD, x, l.floor + 8, x + 8, l.floor, x + 16, l.floor, x + 8, l.floor + 8);
}

/** The gantry: three ripcords (20 / 32 / 45 min), an oath plate and the spin-to-start meter. */
export function drawLobby(g: G, s: LobbyView, w: number, h: number, insets: Insets, motion: number): LobbyLayout {
  const l = lobbyLayout(w, h, insets, s.lengths.length);
  backdrop(g, l, w, h, s.t, motion);

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const title = 'PULL A RIPCORD TO CHOOSE THE RIDE';
  g.font = font(800, Math.min(30, h * 0.05));
  g.strokeStyle = ink;
  g.lineWidth = 5;
  g.strokeText(title, w / 2, l.title, w - 24);
  g.fillStyle = ivory;
  g.fillText(title, w / 2, l.title, w - 24);

  s.lengths.forEach((min, i) => {
    const b = l.bells[i],
      lit = i === s.choice;
    const since = s.t - s.rang;
    const size = b.w;
    // A yank: the grip snaps down and springs back.
    const drop = lit && since >= 0 && since < 1.2 ? motion * size * 0.22 * Math.exp(-since * 4.5) * Math.cos(since * 13) : 0;
    if (lit) {
      const glow = g.createRadialGradient(b.x + size / 2, b.y + size * 0.75, 4, b.x + size / 2, b.y + size * 0.75, size);
      glow.addColorStop(0, 'rgba(255,194,26,0.28)');
      glow.addColorStop(1, 'rgba(255,194,26,0)');
      g.fillStyle = glow;
      g.fillRect(b.x - size / 2, b.y - size * 0.1, size * 2, size * 1.8);
    }
    pull(g, b.x + size / 2, b.y, size, drop, lit);
    const label = min + ' MIN';
    g.font = font(800, size * 0.24);
    g.strokeStyle = ink;
    g.lineWidth = 4;
    g.strokeText(label, b.x + size / 2, b.y + size * 1.28);
    g.fillStyle = lit ? HAZARD : STEEL[3];
    g.fillText(label, b.x + size / 2, b.y + size * 1.28);
  });

  // Oath plate: gunmetal, hazard head, steel rim.
  const p = l.plate;
  g.fillStyle = STEEL[1];
  g.fillRect(p.x - 4, p.y - 4, p.w + 8, p.h + 8);
  g.fillStyle = '#10151c';
  g.fillRect(p.x, p.y, p.w, p.h);
  g.save();
  g.beginPath();
  g.rect(p.x, p.y, p.w, 6);
  g.clip();
  g.fillStyle = '#0b0d12';
  g.fillRect(p.x, p.y, p.w, 6);
  for (let x = p.x - 6; x < p.x + p.w; x += 12) poly(g, HAZARD, x, p.y + 6, x + 6, p.y, x + 12, p.y, x + 6, p.y + 6);
  g.restore();
  const oath = s.oaths[s.oath];
  g.fillStyle = ivory;
  g.font = font(800, p.h * 0.3);
  g.fillText(oath ? oath.name : 'No oath', p.x + p.w / 2, p.y + p.h * 0.4, p.w - 16);
  g.fillStyle = STEEL[3];
  g.font = font(500, p.h * 0.2);
  const sub =
    s.oaths.length > 1
      ? (oath?.rule ?? '') + '  ·  tap or ▲ to change'
      : s.firstRide
        ? 'Your first ride · oaths are sworn later'
        : 'Finish a ride to swear an oath';
  g.fillText(sub, p.x + p.w / 2, p.y + p.h * 0.74, p.w - 16);
  if (s.scars.length) {
    g.fillStyle = red;
    g.font = font(800, p.h * 0.2);
    g.fillText('The War Temple returns scarred', w / 2, p.y - p.h * 0.3, w - 24);
  }

  // Spin-to-start meter.
  const m = l.meter;
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillRect(m.x, m.y, m.w, m.h);
  g.fillStyle = HAZARD;
  g.fillRect(m.x, m.y, m.w * s.start, m.h);
  const cue = s.start > 0 ? 'Keep spinning…' : 'Press A or spin to begin';
  g.font = font(700, m.h * 0.85);
  g.strokeStyle = ink;
  g.lineWidth = 4;
  g.strokeText(cue, m.x + m.w / 2, m.y + m.h / 2 + 1, m.w);
  g.fillStyle = ivory;
  g.fillText(cue, m.x + m.w / 2, m.y + m.h / 2 + 1, m.w);
  const codex = (s as { codex?: number }).codex ?? 0;
  if (s.rides) {
    g.fillStyle = STEEL[3];
    g.font = font(500, h * 0.022);
    const bits = [
      s.rides + ' rides',
      s.bestDistrict ? 'best district ' + s.bestDistrict : '',
      s.bossesSlain ? 'War Temple slain ×' + s.bossesSlain : '',
      codex ? 'codex ' + codex + (codex === 1 ? ' tome' : ' tomes') : '',
    ];
    g.fillText(bits.filter(Boolean).join('  ·  '), w / 2, l.title + 30, w - 24);
  }
  return l;
}

export const inside = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
