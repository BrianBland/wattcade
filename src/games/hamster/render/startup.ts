// Startup-era office: floor-to-ceiling windows on the night city, a treadmill-desk open plan, a glass hedge-fund room,
// an influencer set and a kombucha bar. Static architecture is cached through `layer`.
import { FONT, FURS, TAU, glow, hamster, hash, rr, shadow } from './draw';
import { layer, type Rect } from './backdrop';
type G = CanvasRenderingContext2D;

/** Night skyline through the window wall, mullions, ceiling beam and a polished plank floor (cached). */
export function officeShell(g: G, b: Rect, wallY: number, lit: boolean) {
  layer(g, b, `startup-shell-${lit ? 1 : 0}`, (c) => {
    const { x, y, w, h } = b, bottom = y + h;
    // skyline in three depths
    for (const [n, col, maxH, on, seed] of [[12, '#151a36', 0.34, 0.18, 3], [16, '#10142c', 0.26, 0.3, 9], [22, '#0b0e22', 0.17, 0.42, 14]] as Array<[number, string, number, number, number]>) {
      for (let i = 0; i < n; i++) {
        const bw = (w / n) * (0.7 + hash(i + seed) * 0.5), bh = h * maxH * (0.35 + hash(i * 3 + seed) * 0.65), bx = x + (i / n) * w - bw * 0.1, top = wallY - bh;
        c.fillStyle = col; c.fillRect(bx, top, bw, bh);
        if (hash(i + seed * 7) > 0.75) { c.fillRect(bx + bw * 0.45, top - h * 0.04, 2, h * 0.04); c.fillStyle = '#ff4a4a'; c.fillRect(bx + bw * 0.45 - 1, top - h * 0.04 - 2, 4, 3); c.fillStyle = col; }
        for (let r = 0; r < bh / 10 - 1; r++) for (let k = 0; k < bw / 7 - 1; k++) {
          if (hash(i * 31 + r * 7 + k * 3 + seed) > (lit ? on : 0.04)) continue;
          c.fillStyle = hash(r * 3 + k + i) > 0.8 ? 'rgba(150,210,255,0.8)' : 'rgba(255,210,120,0.8)'; c.fillRect(bx + 3 + k * 7, top + 5 + r * 10, 3, 5);
        }
      }
    }
    // glass tint and reflections
    c.fillStyle = 'rgba(140,180,255,0.06)'; c.fillRect(x, y, w, wallY - y);
    c.save(); c.beginPath(); c.rect(x, y, w, wallY - y); c.clip();
    for (let i = 0; i < 6; i++) { const sx = x + w * (0.05 + i * 0.18); c.fillStyle = 'rgba(255,255,255,0.035)'; c.beginPath(); c.moveTo(sx, y); c.lineTo(sx + w * 0.06, y); c.lineTo(sx - w * 0.06, wallY); c.lineTo(sx - w * 0.12, wallY); c.closePath(); c.fill(); }
    c.restore();
    // mullions, transom and sill
    const mg = c.createLinearGradient(0, 0, 10, 0); mg.addColorStop(0, '#0a0c18'); mg.addColorStop(1, '#22263a');
    for (let i = 0; i <= 5; i++) { const mx = x + (i / 5) * w; c.fillStyle = '#0a0c18'; c.fillRect(mx - 5, y, 10, wallY - y); c.fillStyle = 'rgba(160,170,210,0.25)'; c.fillRect(mx - 5, y, 2, wallY - y); }
    c.fillStyle = '#0a0c18'; c.fillRect(x, y + (wallY - y) * 0.42, w, 5);
    c.fillStyle = '#2a2440'; c.fillRect(x, wallY - 6, w, 8);
    c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(x, wallY - 6, w, 1.5);
    // floor: warm planks in perspective with a sheen
    const fg = c.createLinearGradient(0, wallY, 0, bottom); fg.addColorStop(0, '#3a2c3a'); fg.addColorStop(1, '#5a4048');
    c.fillStyle = fg; c.fillRect(x, wallY + 2, w, bottom - wallY);
    const vx = x + w * 0.55;
    c.strokeStyle = 'rgba(20,10,20,0.35)'; c.lineWidth = 1;
    for (let i = -14; i <= 14; i++) { c.beginPath(); c.moveTo(vx + i * w * 0.03, wallY + 2); c.lineTo(vx + i * w * 0.16, bottom); c.stroke(); }
    for (let r = 1; r < 10; r++) { const yy = wallY + 2 + Math.pow(r / 10, 1.6) * (bottom - wallY); c.strokeStyle = 'rgba(20,10,20,0.18)'; c.beginPath(); c.moveTo(x, yy); c.lineTo(x + w, yy); c.stroke(); }
    const sh = c.createLinearGradient(0, wallY, 0, wallY + h * 0.16); sh.addColorStop(0, 'rgba(255,160,230,0.12)'); sh.addColorStop(1, 'rgba(255,160,230,0)');
    c.fillStyle = sh; c.fillRect(x, wallY + 2, w, h * 0.16);
  });
}

/** Neon wordmark with a flicker; reflects faintly on the floor. */
export function neonSign(g: G, x: number, y: number, size: number, floorY: number, time: number, running: boolean) {
  const flick = !running ? 0.3 : hash(Math.floor(time * 8)) > 0.97 ? 0.45 : 1;
  g.save(); g.textAlign = 'center';
  g.font = `900 ${Math.round(size)}px ${FONT}`;
  g.shadowColor = '#ff4fd8'; g.shadowBlur = 22 * flick; g.fillStyle = `rgba(255,170,240,${flick})`; g.fillText('WheelWork™', x, y);
  g.shadowBlur = 0; g.font = `700 ${Math.round(size * 0.32)}px ${FONT}`; g.fillStyle = `rgba(255,190,240,${0.65 * flick})`; g.fillText('disrupting the circle since this morning', x, y + size * 0.48);
  g.scale(1, -0.35); g.globalAlpha = 0.12 * flick; g.font = `900 ${Math.round(size)}px ${FONT}`; g.fillStyle = '#ff9ef0'; g.fillText('WheelWork™', x, -(floorY + 6) / 0.35 - size * 0.2);
  g.restore();
}

/** Wall TV with the company's own ticker. */
export function geraldTV(g: G, x: number, y: number, w: number, h: number, time: number, running: boolean) {
  g.fillStyle = '#05060c'; rr(g, x - 5, y - 5, w + 10, h + 10, 5); g.fill();
  g.fillStyle = '#0a1a14'; g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(58,255,138,0.12)'; g.lineWidth = 1; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x, y + (i / 4) * h); g.lineTo(x + w, y + (i / 4) * h); g.stroke(); }
  g.beginPath(); const N = 36;
  for (let i = 0; i <= N; i++) { const px = x + (i / N) * w, py = y + h * (0.9 - (i / N) * 0.65 - 0.08 * Math.sin(i * 1.3 + (running ? time * 2 : 0)) * hash(i)); if (i) g.lineTo(px, py); else g.moveTo(px, py); }
  g.strokeStyle = '#3aff8a'; g.lineWidth = 2; g.stroke();
  g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath(); const cg = g.createLinearGradient(0, y, 0, y + h); cg.addColorStop(0, 'rgba(58,255,138,0.3)'); cg.addColorStop(1, 'rgba(58,255,138,0)'); g.fillStyle = cg; g.fill();
  g.fillStyle = '#3aff8a'; g.font = `800 ${Math.max(9, Math.round(h * 0.2))}px ${FONT}`; g.fillText(`$GERALD ▲ ${420 + Math.floor(time * 7) % 600}%`, x + 6, y + h * 0.26, w - 12);
  g.fillStyle = '#2a2a34'; g.fillRect(x + w / 2 - 2, y - 30, 4, 25);
}

/** Kombucha bar: counter, taps, jars and a beanbag. */
export function kombuchaBar(g: G, x: number, y: number, w: number, time: number, running: boolean) {
  const h = w * 0.36;
  shadow(g, x + w / 2, y, w * 0.6, 6, 0.4);
  const cg = g.createLinearGradient(0, y - h, 0, y); cg.addColorStop(0, '#6a5a7a'); cg.addColorStop(1, '#3a2e48');
  g.fillStyle = cg; rr(g, x, y - h, w, h, 4); g.fill();
  g.fillStyle = '#c8b8e0'; rr(g, x - 3, y - h - 5, w + 6, 6, 3); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.1)'; for (let i = 0; i < 6; i++) g.fillRect(x + 6 + i * (w - 12) / 6, y - h + 6, 2, h - 12);
  // taps
  for (let k = 0; k < 3; k++) {
    const tx = x + w * (0.22 + k * 0.2);
    g.fillStyle = '#d0d4de'; g.fillRect(tx - 2, y - h - 20, 4, 15); g.fillRect(tx - 2, y - h - 20, 9, 3);
    g.fillStyle = ['#ff8a3a', '#7ad04a', '#ff4fa3'][k]; rr(g, tx - 3, y - h - 30, 6, 11, 2); g.fill();
    if (running && k === 1) { const d = (time * 1.2) % 1; g.fillStyle = `rgba(230,190,90,${1 - d})`; g.beginPath(); g.arc(tx + 6, y - h - 15 + d * 10, 1.5, 0, TAU); g.fill(); }
  }
  // fermenting jars with SCOBYs
  for (let k = 0; k < 2; k++) {
    const jx = x + w * (0.8 + k * 0.12) - 6;
    g.fillStyle = 'rgba(220,170,80,0.65)'; rr(g, jx - 7, y - h - 26, 14, 21, 4); g.fill();
    g.fillStyle = 'rgba(255,240,200,0.6)'; g.fillRect(jx - 7, y - h - 22, 14, 3);
    g.fillStyle = '#e8e0d0'; g.fillRect(jx - 8, y - h - 28, 16, 3);
  }
  g.fillStyle = '#f2ead6'; rr(g, x + w * 0.18, y - h * 0.62, w * 0.64, h * 0.34, 2); g.fill();
  g.fillStyle = '#6a3a5a'; g.font = `900 ${Math.max(7, w * 0.07)}px ${FONT}`; g.textAlign = 'center'; g.fillText('KOMBUCHA ON TAP', x + w / 2, y - h * 0.4, w * 0.6); g.textAlign = 'left';
}

export function beanbag(g: G, x: number, y: number, s: number, col: string) {
  shadow(g, x, y, s * 0.9, s * 0.18, 0.4);
  const bg = g.createRadialGradient(x - s * 0.3, y - s * 0.55, s * 0.1, x, y - s * 0.3, s);
  bg.addColorStop(0, '#ffffff55'); bg.addColorStop(0.15, col); bg.addColorStop(1, '#1a0a20');
  g.fillStyle = bg; g.beginPath(); g.moveTo(x - s * 0.85, y); g.quadraticCurveTo(x - s, y - s * 0.6, x - s * 0.2, y - s * 0.75); g.quadraticCurveTo(x + s * 0.5, y - s * 0.95, x + s * 0.8, y - s * 0.3); g.quadraticCurveTo(x + s, y, x + s * 0.7, y + s * 0.05); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x - s * 0.3, y - s * 0.45); g.quadraticCurveTo(x, y - s * 0.3, x + s * 0.3, y - s * 0.5); g.stroke();
}

/** Standing desk over a treadmill wheel: drawn after the runner so the wheel tucks under the desktop. */
export function wheelDesk(g: G, x: number, deskY: number, r: number, time: number, running: boolean, seed: number) {
  const dw = r * 2.5;
  g.fillStyle = '#c8c0d8'; rr(g, x - dw / 2, deskY, dw, Math.max(3, r * 0.12), 2); g.fill();
  g.fillStyle = '#7a7090'; g.fillRect(x - dw / 2, deskY + r * 0.12, dw, 2);
  g.fillStyle = '#5a5268'; g.fillRect(x - dw / 2 + 3, deskY + r * 0.12, 3, r * 2.3); g.fillRect(x + dw / 2 - 6, deskY + r * 0.12, 3, r * 2.3);
  // laptop, glowing back at its runner
  const lw = r * 0.9, lx = x + r * 0.1;
  g.fillStyle = '#9aa0b0'; g.save(); g.translate(lx, deskY); g.transform(1, 0, -0.35, 1, 0, 0); g.fillRect(-lw / 2, -lw * 0.62, lw, lw * 0.62); g.restore();
  g.fillStyle = '#d8dce6'; g.fillRect(lx - lw * 0.6, deskY - 2, lw * 1.05, 2.5);
  const lg = hash(seed) > 0.5 ? '#ffffff' : '#ff9ef0';
  g.fillStyle = lg; g.beginPath(); g.arc(lx - lw * 0.08, deskY - lw * 0.32, Math.max(1, lw * 0.07), 0, TAU); g.fill();
  if (running) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, lx - lw * 0.5, deskY - lw * 0.2, r * 0.9, 'rgba(150,200,255,A)', 0.18); g.restore(); }
  // a coffee or a seed cup
  if (hash(seed + 3) > 0.4) { g.fillStyle = hash(seed + 5) > 0.5 ? '#f2ead6' : '#3a8a5a'; rr(g, x - dw / 2 + 6, deskY - r * 0.32, r * 0.22, r * 0.32, 1.5); g.fill(); if (running && Math.sin(time * 2 + seed) > 0) { g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x - dw / 2 + 6 + r * 0.11, deskY - r * 0.36); g.quadraticCurveTo(x - dw / 2 + 10, deskY - r * 0.55, x - dw / 2 + 6 + r * 0.11, deskY - r * 0.75); g.stroke(); } }
}

/** Glass-walled hedge-fund room: LED ticker wall, monitors and a hamster in a suit yelling into a phone. */
export function hedgeRoom(g: G, x: number, y: number, w: number, h: number, funds: number, time: number, running: boolean) {
  const base = y + h;
  shadow(g, x + w / 2, base, w * 0.55, 8, 0.4);
  const ig = g.createLinearGradient(0, y, 0, base); ig.addColorStop(0, '#141a34'); ig.addColorStop(1, '#22284a');
  g.fillStyle = ig; g.fillRect(x, y, w, h);
  // ticker wall
  const ty = y + h * 0.1, th = h * 0.12;
  g.fillStyle = '#05060a'; g.fillRect(x + 4, ty, w - 8, th);
  g.save(); g.beginPath(); g.rect(x + 4, ty, w - 8, th); g.clip();
  const items = ['SEED ▲4.2', 'GRBL ▼1.1', 'WHEEL ▲9.9', 'CAPY ▲0.1', 'SQUEAK ▼3.3', 'GERALD ▲∞'];
  g.font = `800 ${Math.max(8, th * 0.62)}px ${FONT}`;
  const off = running ? (time * 40) % (w * 1.6) : 0;
  items.forEach((t, i) => { g.fillStyle = t.includes('▼') ? '#ff5a5a' : '#3aff8a'; g.fillText(t, x + w - off + i * w * 0.32 - w * 0.2, ty + th * 0.74); g.fillText(t, x + w - off + i * w * 0.32 + w * 1.4, ty + th * 0.74); });
  g.restore();
  // trading desk with monitors
  const dy = base - h * 0.3;
  const mons = Math.max(1, Math.min(4, funds));
  for (let k = 0; k < mons; k++) {
    const mw = w * 0.13, mx = x + w * 0.4 + k * mw * 1.12, my = dy - mw * 0.8;
    g.fillStyle = '#05060c'; g.fillRect(mx, my, mw, mw * 0.65);
    g.strokeStyle = k % 2 ? '#ff5a5a' : '#3aff8a'; g.lineWidth = 1.2; g.beginPath();
    for (let i = 0; i <= 8; i++) { const px = mx + 2 + (i / 8) * (mw - 4), py = my + mw * 0.32 + Math.sin(i * 1.7 + k * 2 + (running ? time * 3 : 0)) * mw * 0.15 * (k % 2 ? -1 : 1) + (k % 2 ? i : -i) * mw * 0.02; if (i) g.lineTo(px, py); else g.moveTo(px, py); }
    g.stroke(); g.fillStyle = '#3a3a48'; g.fillRect(mx + mw / 2 - 1.5, my + mw * 0.65, 3, mw * 0.18);
  }
  g.fillStyle = '#2a2236'; g.fillRect(x + w * 0.36, dy, w * 0.6, 5); g.fillRect(x + w * 0.38, dy + 5, 3, base - dy - 5); g.fillRect(x + w * 0.92, dy + 5, 3, base - dy - 5);
  // the fund manager, pacing with a phone
  const pace = running ? Math.sin(time * 0.6) * w * 0.05 : 0, hx = x + w * 0.2 + pace, hs = h * 0.36;
  hamster(g, hx, base - 2, hs, running ? time * 8 : 0, { fur: FURS.grey, noShadow: true, sleep: !running, flip: pace < 0 && running && Math.cos(time * 0.6) < 0 }, time);
  g.fillStyle = '#20202a'; g.beginPath(); g.ellipse(hx, base - hs * 0.28, hs * 0.33, hs * 0.2, 0, 0, TAU); g.fill();
  g.fillStyle = '#e8dcc6'; g.beginPath(); g.moveTo(hx + hs * 0.08, base - hs * 0.44); g.lineTo(hx + hs * 0.18, base - hs * 0.3); g.lineTo(hx + hs * 0.02, base - hs * 0.3); g.fill();
  g.fillStyle = '#c0161a'; g.fillRect(hx + hs * 0.08, base - hs * 0.34, 3, hs * 0.16);
  if (running && Math.sin(time * 2.5) > 0) {
    g.fillStyle = '#fff'; rr(g, hx - hs * 0.2, y + h * 0.4, hs * 1.4, hs * 0.38, 6); g.fill();
    g.fillStyle = '#1a1a1a'; g.font = `900 ${Math.max(7, hs * 0.2)}px ${FONT}`; g.textAlign = 'center'; g.fillText(['BUY!!', 'SELL!!', 'SHORT GERBILS', '100x IT'][Math.floor(time / 1.25) % 4], hx + hs * 0.5, y + h * 0.4 + hs * 0.26, hs * 1.3); g.textAlign = 'left';
  }
  // glass walls with gold lettering
  g.fillStyle = 'rgba(160,200,255,0.10)'; g.fillRect(x, y, w, h);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  for (let i = 0; i < 3; i++) { const sx = x + w * (0.15 + i * 0.35); g.fillStyle = 'rgba(255,255,255,0.07)'; g.beginPath(); g.moveTo(sx, y); g.lineTo(sx + w * 0.1, y); g.lineTo(sx - w * 0.05, base); g.lineTo(sx - w * 0.15, base); g.closePath(); g.fill(); }
  g.restore();
  g.strokeStyle = '#8a90a8'; g.lineWidth = 3; g.strokeRect(x, y, w, h);
  g.lineWidth = 2; g.beginPath(); g.moveTo(x + w * 0.33, y); g.lineTo(x + w * 0.33, base); g.stroke();
  g.fillStyle = '#e8c06a'; g.font = `900 ${Math.max(8, h * 0.075)}px ${FONT}`; g.textAlign = 'center';
  g.fillText('GERALD CAPITAL', x + w * 0.66, y + h * 0.31, w * 0.6); g.textAlign = 'left';
}

/** Influencer set: paper sweep, ring light, phone on a tripod, product shelf; hearts rise while live. */
export function influencerSet(g: G, x: number, floorY: number, s: number, followers: number, time: number, running: boolean) {
  // paper sweep
  const sg = g.createLinearGradient(0, floorY - s * 2.6, 0, floorY); sg.addColorStop(0, '#ff9ed8'); sg.addColorStop(1, '#ffd0ec');
  g.fillStyle = sg; g.beginPath(); g.moveTo(x - s * 1.2, floorY - s * 2.6); g.lineTo(x + s * 0.9, floorY - s * 2.6); g.lineTo(x + s * 0.9, floorY - s * 0.3); g.quadraticCurveTo(x + s * 0.9, floorY + s * 0.05, x + s * 1.2, floorY + s * 0.08); g.lineTo(x - s * 1.5, floorY + s * 0.08); g.quadraticCurveTo(x - s * 1.2, floorY + s * 0.05, x - s * 1.2, floorY - s * 0.3); g.closePath(); g.fill();
  g.fillStyle = '#3a3448'; g.fillRect(x - s * 1.25, floorY - s * 2.68, s * 2.2, 4);
  // product shelf
  g.fillStyle = '#8a6a8a'; g.fillRect(x - s * 1.1, floorY - s * 1.9, s * 0.8, 3);
  for (let k = 0; k < 3; k++) { g.fillStyle = ['#ff5a3a', '#3aff8a', '#ffd84a'][k]; rr(g, x - s * 1.05 + k * s * 0.26, floorY - s * 2.18, s * 0.2, s * 0.28, 2); g.fill(); g.fillStyle = '#fff'; g.fillRect(x - s * 1.03 + k * s * 0.26, floorY - s * 2.08, s * 0.16, s * 0.06); }
  // ring light
  const rx = x + s * 0.35, ry = floorY - s * 1.45, R = s * 0.55;
  if (running) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, rx, ry, R * 2.6, 'rgba(255,250,230,A)', 0.28); g.restore(); }
  g.strokeStyle = '#4a4a54'; g.lineWidth = 2; g.beginPath(); g.moveTo(rx, ry + R); g.lineTo(rx, floorY); g.moveTo(rx - 8, floorY); g.lineTo(rx, floorY - 10); g.lineTo(rx + 8, floorY); g.stroke();
  g.save(); g.strokeStyle = running ? '#fffbe8' : '#8a8a90'; g.lineWidth = Math.max(4, R * 0.18); if (running) { g.shadowColor = '#fff'; g.shadowBlur = 16; } g.beginPath(); g.arc(rx, ry, R, 0, TAU); g.stroke(); g.restore();
  // phone on a tripod, recording
  g.fillStyle = '#1a1a22'; rr(g, rx - s * 0.12, ry - s * 0.2, s * 0.24, s * 0.4, 3); g.fill();
  g.fillStyle = running ? '#ff3a3a' : '#5a2a2a'; g.beginPath(); g.arc(rx, ry - s * 0.12, 2, 0, TAU); g.fill();
  // the influencer, posing
  const hs = s * 0.95, pose = running ? Math.sin(time * 1.6) * 0.06 : 0;
  g.save(); g.translate(x - s * 0.45, floorY); g.rotate(pose);
  hamster(g, 0, 0, hs, 0, { fur: FURS.pink, shades: true, noShadow: true, sleep: !running }, time);
  g.restore();
  // tub of pre-workout in paw
  g.fillStyle = '#ff5a3a'; rr(g, x - s * 0.05, floorY - hs * 0.55, s * 0.18, s * 0.24, 2); g.fill();
  // follower counter and hearts
  g.fillStyle = 'rgba(20,10,30,0.8)'; rr(g, x - s * 1.15, floorY - s * 2.55, s * 1.1, s * 0.3, s * 0.15); g.fill();
  g.fillStyle = '#ff3a6a'; g.beginPath(); g.arc(x - s * 1.0, floorY - s * 2.4, 3, 0, TAU); g.fill();
  g.fillStyle = '#fff'; g.font = `800 ${Math.max(7, s * 0.17)}px ${FONT}`; g.fillText(`LIVE · ${followers}K`, x - s * 0.9, floorY - s * 2.34, s * 0.9);
  if (running) for (let k = 0; k < 5; k++) {
    const p = (time * 0.35 + k / 5) % 1, hx = x - s * 0.3 + Math.sin(p * 6 + k) * s * 0.25 + (hash(k) - 0.5) * s * 0.5, hy = floorY - hs * 0.8 - p * s * 1.6, hr = s * 0.07 * (1 + p * 0.5);
    g.fillStyle = `rgba(255,80,140,${1 - p})`; g.beginPath(); g.arc(hx - hr * 0.5, hy, hr * 0.6, Math.PI, 0); g.arc(hx + hr * 0.5, hy, hr * 0.6, Math.PI, 0); g.lineTo(hx, hy + hr * 1.1); g.closePath(); g.fill();
  }
}
