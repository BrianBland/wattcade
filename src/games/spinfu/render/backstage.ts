// Backstage lobby (PROMOTION.md §7 item 7): before each fresh show the curtains stay shut and the overlay shows the
// Studio Wall full-bleed with a pedal-to-start meter. A rider's first show gets a short welcome card instead of an
// empty wall. Layout math: studioWallLayout.ts `backstageLayout` (unit-tested: nothing below the shell HUD).
import type { SpinFuLobby } from '../sim/types';
import { sfFont } from './fonts';
import type { Box } from './layout';
import { comicText, drawStudioWall, panelBg } from './studioWall';
import { backstageLayout } from './studioWallLayout';

const C = { pink: '#ff3b7d', gold: '#ffd23b', cyan: '#38e8ff', ink: '#120821', green: '#39ff7a' };

/** Draw the whole backstage frame: backdrop full-bleed, everything else inside `safe` (the surface minus HUD insets). */
export function drawBackstage(g: CanvasRenderingContext2D, W: number, H: number, safe: Box, lobby: SpinFuLobby, motion: number): void {
  const still = motion <= 0;
  const t = still ? 0 : lobby.t;
  const lay = backstageLayout(safe);
  panelBg(g, W, H);
  // stage light from above, a curtain valance along the top edge
  const spot = g.createRadialGradient(W / 2, -H * 0.1, 10, W / 2, -H * 0.1, Math.max(W, H) * 0.9);
  spot.addColorStop(0, 'rgba(255,210,120,.16)'); spot.addColorStop(1, 'rgba(255,210,120,0)');
  g.fillStyle = spot; g.fillRect(0, 0, W, H);
  drawValance(g, W, Math.max(10, Math.min(22, safe.y + 14)));

  // title strip
  const T = lay.title;
  const px = T.h * 0.78;
  comicText(g, 'BACKSTAGE', T.x, T.y + T.h / 2, px * 0.62, C.pink, { align: 'left', ink: Math.max(3, px * 0.12), shadow: 2 });
  g.font = sfFont(px * 0.62);
  const bw = g.measureText('BACKSTAGE').width;
  comicText(g, lobby.first ? 'WELCOME TO THE SHOW' : 'STUDIO WALL', T.x + bw + px * 0.4, T.y + T.h / 2, px, C.gold, { align: 'left', ink: Math.max(4, px * 0.14), shadow: 3 });

  // the wall (or the first-show welcome card)
  const B = lay.wall;
  g.save();
  g.beginPath(); g.rect(B.x, B.y, B.w, B.h); g.clip();
  if (lobby.first) drawWelcome(g, B, lay.u);
  else {
    g.translate(B.x, B.y);
    drawStudioWall(g, B.w, B.h, lobby.wall, { t, reducedMotion: still, bg: false });
  }
  g.restore();

  drawPrompt(g, lay.prompt, lobby, t, lay.u);
}

function drawValance(g: CanvasRenderingContext2D, W: number, h: number): void {
  g.save();
  g.fillStyle = '#b0123f';
  g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0);
  const n = Math.max(6, Math.round(W / 70));
  for (let i = n; i >= 0; i--) {
    const x = (i / n) * W;
    g.lineTo(x, h);
    if (i > 0) g.quadraticCurveTo(x - W / n / 2, h * 1.9, x - W / n, h);
  }
  g.closePath(); g.fill();
  g.fillStyle = C.gold; g.fillRect(0, h * 0.35, W, Math.max(2, h * 0.12));
  g.restore();
}

/** First show: no wall yet, three lines on what the show is and what the wall will collect. */
function drawWelcome(g: CanvasRenderingContext2D, B: Box, u: number): void {
  const w = Math.min(B.w * 0.92, 720 * Math.max(0.8, u)), h = Math.min(B.h * 0.86, 380 * Math.max(0.8, u));
  const x = B.x + (B.w - w) / 2, y = B.y + (B.h - h) / 2;
  g.save();
  g.fillStyle = C.ink; g.beginPath(); g.roundRect(x + 5, y + 5, w, h, 14); g.fill();
  g.fillStyle = '#2a1442'; g.beginPath(); g.roundRect(x, y, w, h, 14); g.fill();
  g.lineWidth = 3; g.strokeStyle = C.gold; g.stroke();
  const head = Math.min(w / 9, h * 0.18);
  comicText(g, 'SPIN-FU!', x + w / 2, y + h * 0.2, head * 1.25, C.pink, { ink: Math.max(5, head * 0.16), shadow: 4 });
  const lines = [
    ['Your pedals spin the weapon, 1:1.', '#fff'],
    ['Ride the cue for an S on every act.', C.gold],
    ['S them on two shows and land all 16 catches', C.cyan],
    ['to fill your Studio Wall.', C.cyan],
  ] as const;
  const lp = Math.min(h * 0.085, (w * 0.9) / 24);
  g.font = sfFont(lp); g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach(([text, col], i) => { g.fillStyle = col; g.fillText(text, x + w / 2, y + h * (0.44 + i * 0.13), w * 0.92); });
  g.restore();
}

/** The start bar: what to do, the meter, the rider's rpm against the start cadence, and the button alternative. */
function drawPrompt(g: CanvasRenderingContext2D, P: Box, lobby: SpinFuLobby, t: number, u: number): void {
  const fill = Math.max(0, Math.min(1, lobby.fill));
  const spinning = lobby.rpm >= lobby.minRpm;
  g.save();
  g.fillStyle = C.ink; g.beginPath(); g.roundRect(P.x + 4, P.y + 4, P.w, P.h, 12); g.fill();
  g.fillStyle = '#1e1238'; g.beginPath(); g.roundRect(P.x, P.y, P.w, P.h, 12); g.fill();
  const pulse = fill > 0 ? 1 : 0.75 + 0.25 * Math.sin(t * 4);
  g.lineWidth = 3; g.strokeStyle = spinning ? C.green : C.pink; g.globalAlpha = pulse; g.stroke(); g.globalAlpha = 1;

  const pad = Math.max(10, P.h * 0.14);
  const narrow = P.w < 560;
  const headPx = Math.min(P.h * (narrow ? 0.26 : 0.34), (P.w - pad * 2) / (narrow ? 15 : 22));
  const word = fill >= 0.999 ? 'HERE WE GO!' : fill > 0 ? 'KEEP SPINNING…' : 'START PEDALLING TO BEGIN THE SHOW';
  comicText(g, word, P.x + pad, P.y + pad + headPx * 0.55, headPx, fill > 0 ? C.green : C.gold, { align: 'left', ink: Math.max(3, headPx * 0.14), shadow: 2 });

  // rpm readout, right
  const rpmPx = headPx * 0.9;
  comicText(g, `${Math.round(lobby.rpm)} RPM`, P.x + P.w - pad, P.y + pad + headPx * 0.55, rpmPx, spinning ? C.green : '#fff', { align: 'right', ink: Math.max(3, rpmPx * 0.14), shadow: 2 });

  // meter
  const subPx = Math.max(10, Math.min(15 * Math.max(0.85, u), P.h * 0.17));
  const mh = Math.max(8, P.h * 0.16);
  const my = P.y + P.h - pad - subPx * 1.1 - mh;
  const mx = P.x + pad, mw = P.w - pad * 2;
  g.fillStyle = 'rgba(255,255,255,.1)'; g.beginPath(); g.roundRect(mx, my, mw, mh, mh / 2); g.fill();
  if (fill > 0.001) {
    const grad = g.createLinearGradient(mx, 0, mx + mw, 0);
    grad.addColorStop(0, C.pink); grad.addColorStop(1, C.gold);
    g.fillStyle = grad; g.beginPath(); g.roundRect(mx, my, Math.max(mh, mw * fill), mh, mh / 2); g.fill();
  }
  g.lineWidth = 2; g.strokeStyle = C.ink; g.beginPath(); g.roundRect(mx, my, mw, mh, mh / 2); g.stroke();

  // the alternative, under the meter
  g.font = sfFont(subPx); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(255,255,255,.72)';
  g.fillText(`Spin ${lobby.minRpm}+ rpm to fill the meter · or press A / tap Start show`, mx, P.y + P.h - pad - subPx * 0.45, mw);
  g.restore();
}
