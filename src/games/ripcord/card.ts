// Arcade card: close-up poster of the bone-hood executioner. Shell calls this;
// keep it cheap, no renderer imports, native Canvas 2D only.

type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const INK = '#09060d';
const BONE = '#fff3d4';
const VERM = '#ff2d52';
const VERM2 = '#b81234';
const GOLD = '#ffc56a';
const COAT = '#3a1a38';
const COAT2 = '#241228';
const CHROME = '#c3ccd8';
const CHROME2 = '#7b8798';

function poly(g: G, c: string, ...xy: number[]) {
  g.fillStyle = c;
  g.beginPath();
  g.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
  g.closePath();
  g.fill();
}

function inked(g: G, fill: string, w: number, ...xy: number[]) {
  poly(g, fill, ...xy);
  g.strokeStyle = INK;
  g.lineWidth = w;
  g.lineJoin = 'round';
  g.stroke();
}

function stroke(g: G, c: string, w: number, ...xy: number[]) {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
  g.stroke();
}

function disc(g: G, x: number, y: number, r: number, c: string) {
  g.fillStyle = c;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function oval(g: G, x: number, y: number, rx: number, ry: number, c: string, rot = 0) {
  g.fillStyle = c;
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, TAU);
  g.fill();
}

function glow(g: G, x: number, y: number, r: number, inner: string) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Night over the scrap city: a dead god's helm sunk in the skyline (one ember eye), antenna masts, rain. */
function scrapCity(g: G, t: number) {
  const sky = g.createLinearGradient(0, 0, 0, 100);
  sky.addColorStop(0, '#05070b');
  sky.addColorStop(0.45, '#0f1824');
  sky.addColorStop(0.8, '#3a1020');
  sky.addColorStop(1, '#6a1a22');
  g.fillStyle = sky;
  g.fillRect(0, 0, 230, 100);
  glow(g, 150, 60, 70, 'rgba(232,32,58,0.22)');

  // The dead god's helm: plated, cracked, a visor slit with one steady ember eye.
  poly(g, '#18202c', 92, 86, 98, 54, 122, 30, 158, 24, 192, 36, 208, 62, 212, 86);
  g.strokeStyle = '#33405a';
  g.lineWidth = 0.9;
  g.beginPath();
  g.moveTo(92, 86);
  g.lineTo(98, 54);
  g.lineTo(122, 30);
  g.lineTo(158, 24);
  g.lineTo(192, 36);
  g.lineTo(208, 62);
  g.lineTo(212, 86);
  g.stroke();
  poly(g, '#05070b', 150, 24, 156, 46, 151, 50);
  g.fillStyle = '#05070b';
  g.fillRect(110, 56, 92, 6);
  const pulse = 0.85 + 0.15 * Math.sin(t * 1.2);
  glow(g, 172, 59, 16, `rgba(232,32,58,${0.5 * pulse})`);
  g.fillStyle = '#ff3a50';
  g.fillRect(164, 57.5, 16, 3);

  // Skyline blocks with lit windows, and masts with slow red lamps.
  for (let i = 0; i < 16; i++) {
    const bw = 8 + ((i * 37) % 9),
      bx = i * 15 - 4,
      bh = 10 + ((i * 53) % 22);
    g.fillStyle = i % 2 ? '#0a0e15' : '#0d121b';
    g.fillRect(bx, 86 - bh, bw, bh);
    for (let k = 0; k < 4; k++) {
      if ((i * 7 + k * 3) % 5 > 1) continue;
      g.fillStyle = (i + k) % 2 ? 'rgba(69,240,255,0.55)' : 'rgba(255,166,48,0.55)';
      g.fillRect(bx + 2 + (k % 2) * (bw * 0.5), 86 - bh + 3 + Math.floor(k / 2) * 5, 1.2, 1.6);
    }
    if (i % 5 === 2) {
      g.fillStyle = '#121925';
      g.fillRect(bx + bw / 2 - 0.4, 86 - bh - 14, 0.8, 14);
      g.fillStyle = `rgba(232,32,58,${0.45 + 0.3 * Math.sin(t * 1.6 + i)})`;
      g.fillRect(bx + bw / 2 - 1, 86 - bh - 15, 2, 2);
    }
  }

  // A steel deck with a hazard edge.
  g.fillStyle = '#0b0d12';
  g.fillRect(0, 86, 230, 14);
  for (let x = -4; x < 232; x += 8) poly(g, '#ffc21a', x, 88, x + 2, 86, x + 4, 86, x + 2, 88);
  const floor = g.createLinearGradient(0, 88, 0, 100);
  floor.addColorStop(0, 'rgba(232,32,58,0.22)');
  floor.addColorStop(1, 'rgba(9,6,13,0)');
  g.fillStyle = floor;
  g.fillRect(0, 88, 230, 12);
}

/** Angular chrome hound (Maw), facing +x, paws at y=0: steel plates, amber eye, red maw. */
function wolf(g: G, t: number, phase: number) {
  const bound = Math.sin(t * 3.4 + phase);
  g.translate(0, -Math.max(0, bound) * 2.2);
  inked(g, CHROME2, 1.25, -24, -6, -18, -15, -6, -18, 8, -14, 16, -8, 14, -3, 2, -2, -14, -2);
  poly(g, CHROME, 6, -12, 11, -21, 17, -14, 14, -9, 7, -9);
  inked(g, CHROME, 1.2, 12, -12, 20, -17, 30, -15, 44, -12, 46, -9, 32, -7, 16, -8);
  poly(g, INK, 32, -11.2, 47, -10.2, 45, -6.6, 30, -7.6);
  poly(g, CHROME, 34, -10.6, 35.4, -7.2, 36.8, -10.4);
  poly(g, CHROME, 37.6, -10.2, 39, -6.8, 40.4, -10);
  poly(g, VERM2, 33, -8.6, 44, -7.8, 42.5, -7, 32, -7.6);
  inked(g, CHROME, 1.05, 16, -16, 15.5, -27, 21, -16);
  inked(g, CHROME, 1.05, 21, -16, 26, -26, 27, -15);
  oval(g, 24.4, -13.8, 2, 1.25, '#ffa630', -0.28);
  disc(g, 23.8, -14.2, 0.48, '#fff2c8');
  const step = Math.sin(t * 6.5 + phase);
  const leg = (x0: number, y0: number, x1: number) => {
    stroke(g, INK, 3.2, x0, y0, x1, 1);
    stroke(g, CHROME2, 1.9, x0, y0, x1, 1);
  };
  leg(-14, -6, -16 + step * 5);
  leg(-5, -5, -3 - step * 5);
  leg(6, -6, 8 + step * 5);
  leg(12, -5, 15 - step * 4);
  stroke(g, INK, 3.4, -22, -11, -32, -17 + bound * 2, -38, -9);
  stroke(g, CHROME, 2, -22, -11, -32, -17 + bound * 2, -38, -9);
}

function halo(g: G, t: number, color: string) {
  const spin = t * 0.28;
  glow(g, 0, 0, 30, 'rgba(255,197,106,0.36)');
  g.save();
  g.rotate(spin);
  g.beginPath();
  const teeth = 18;
  const r = 22;
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * TAU;
    const a1 = a0 + (0.4 / teeth) * TAU;
    const a2 = a0 + (0.6 / teeth) * TAU;
    const a3 = a0 + (1 / teeth) * TAU;
    const R = r + 3.6;
    if (!i) g.moveTo(Math.cos(a0) * r, Math.sin(a0) * r);
    g.lineTo(Math.cos(a0 + 0.015) * R, Math.sin(a0 + 0.015) * R);
    g.lineTo(Math.cos(a1) * R, Math.sin(a1) * R);
    g.lineTo(Math.cos(a2) * r, Math.sin(a2) * r);
    g.lineTo(Math.cos(a3) * r, Math.sin(a3) * r);
  }
  g.closePath();
  g.moveTo(r - 5.4, 0);
  g.arc(0, 0, r - 5.4, 0, -TAU, true);
  g.fillStyle = GOLD;
  g.fill('evenodd');
  g.strokeStyle = INK;
  g.lineWidth = 1.4;
  g.stroke();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    const cx = Math.cos(a) * 16.6;
    const cy = Math.sin(a) * 16.6;
    disc(g, cx, cy, 3.5, '#241428');
    g.strokeStyle = INK;
    g.lineWidth = 0.9;
    g.beginPath();
    g.arc(cx, cy, 3.5, 0, TAU);
    g.stroke();
    g.save();
    g.translate(cx, cy);
    g.rotate(-spin);
    g.globalAlpha = 0.55 + 0.45 * Math.sin(t * 2.2 + i);
    const kind = i % 4;
    if (kind === 0) poly(g, GOLD, -2.1, -2, -0.6, -1, 0.6, -1, 2.1, -2, 1.5, 0.4, 0, 2.2, -1.5, 0.4);
    else if (kind === 1) {
      poly(g, VERM, 0, -2.2, -1.5, 0.3, 1.5, 0.3);
      disc(g, 0, 0.8, 1.4, VERM);
    } else if (kind === 2)
      poly(g, '#ffe8a8', 0.2, -2.2, 1.6, -2.2, 0.2, -0.2, 1.6, -0.2, -1.3, 2.3, -0.2, 0.2, -1.6, 0.2);
    else {
      disc(g, 0, -0.3, 1.4, color);
      poly(g, color, -1.5, 0.3, 1.5, 0.3, 1, 1.9, -1, 1.9);
    }
    g.restore();
  }
  g.restore();
  g.save();
  g.rotate(-spin * 1.7);
  disc(g, 0, 0, 7, '#6e4034');
  g.strokeStyle = INK;
  g.lineWidth = 1.1;
  g.beginPath();
  g.arc(0, 0, 7, 0, TAU);
  g.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    stroke(g, INK, 0.8, Math.cos(a) * 3, Math.sin(a) * 3, Math.cos(a) * 6.2, Math.sin(a) * 6.2);
  }
  disc(g, 0, 0, 2.1, GOLD);
  g.restore();
}

function scarf(g: G, t: number) {
  const xy: number[] = [-12, -44];
  for (let k = 1; k <= 9; k++) {
    const wave = Math.sin(t * 5.2 - k * 0.85) * (1 + k * 0.5);
    xy.push(-12 - k * 11.2, -44 + k * 0.6 + wave);
  }
  stroke(g, INK, 7.8, ...xy);
  stroke(g, VERM, 4.8, ...xy);
  const ex = xy[xy.length - 2];
  const ey = xy[xy.length - 1];
  poly(g, VERM, ex + 2, ey - 3.2, ex - 10, ey - 6.5, ex - 5, ey, ex - 12, ey + 5.5, ex + 1, ey + 3);
  poly(g, VERM2, ex - 1, ey - 0.8, ex - 15, ey + 1.4, ex - 8, ey + 4.6);
  poly(g, INK, ex - 6.2, ey - 2, ex - 8.6, ey + 0.2, ex - 5.8, ey + 1.3);
}

function chainSword(g: G, t: number) {
  glow(g, 64, 0, 26, 'rgba(255,45,82,0.32)');
  inked(g, COAT2, 1.3, -11, -6.5, 17, -7.5, 19, 7.5, -10, 6.5);
  disc(g, 4, 0, 4.3, GOLD);
  g.strokeStyle = INK;
  g.lineWidth = 1;
  g.beginPath();
  g.arc(4, 0, 4.3, 0, TAU);
  g.stroke();
  inked(g, VERM, 1.5, 17, -8, 112, -6.8, 132, 0, 112, 7, 17, 7.8);
  poly(g, '#ff6a78', 21, -5.8, 108, -5, 122, -0.2, 108, -1.4, 21, -2);
  poly(g, BONE, 23, -1, 114, -0.6, 126, 0.2, 114, 1.3, 23, 1.5);
  poly(g, VERM2, 21, 3, 112, 2.8, 126, 0.4, 112, 6.2, 21, 6.8);
  g.save();
  g.setLineDash([3.2, 3]);
  g.lineDashOffset = -t * 52;
  stroke(g, INK, 3.6, 19, -9.6, 116, -8.2);
  stroke(g, GOLD, 1.9, 19, -9.6, 116, -8.2);
  g.restore();
}

function hero(g: G, t: number, color: string) {
  const bob = Math.sin(t * 5.6) * 1.1;
  const stride = Math.sin(t * 5.6);
  g.save();
  g.translate(108, 90 + bob);
  g.rotate(0.22);

  g.save();
  g.translate(-18, -58 + Math.sin(t * 1.4) * 0.6);
  halo(g, t, color);
  g.restore();

  scarf(g, t);

  stroke(g, INK, 8.8, -6, -28, -18 - stride * 2, -11, -26, 1);
  stroke(g, COAT2, 5.4, -6, -28, -18 - stride * 2, -11, -26, 1);
  inked(g, '#160e1c', 1.1, -32, -2, -22, -4, -18, 2, -34, 2);

  const flap = Math.sin(t * 4.8) * 3;
  inked(g, COAT, 1.3, -17, -30, 12, -28, 8, -6, -28 - flap, -10);

  inked(g, COAT, 1.4, -15, -28, -17, -48, -8, -58, 12, -56, 19, -42, 15, -26, 10, -20);
  for (let k = 0; k < 3; k++) {
    stroke(g, INK, 2.6, -2, -50 + k * 6, 12, -48 + k * 6);
    stroke(g, BONE, 1.4, -2, -50 + k * 6, 12, -48 + k * 6);
  }
  poly(g, VERM, -14, -30, 14, -32, 14, -27, -13, -25);
  disc(g, 1, -28.4, 2.2, GOLD);

  stroke(g, INK, 9, 5, -28, 18 + stride, -13, 28, 1);
  stroke(g, '#2c1a32', 5.6, 5, -28, 18 + stride, -13, 28, 1);
  inked(g, '#160e1c', 1.1, 22, -3, 34, -4.2, 38, 2, 20, 2);
  stroke(g, GOLD, 1, 32, -2.4, 37, 0.3);

  stroke(g, INK, 6.6, -9, -50, -19, -36, -13, -26);
  stroke(g, '#321c38', 4, -9, -50, -19, -36, -13, -26);
  disc(g, -13, -26, 2.6, '#160e1c');

  // bone hood: simple shell + trailing tip, dark mask, grinning jaw
  const flop = Math.sin(t * 4.2) * 1.8;
  inked(g, BONE, 1.3, -12, -50, -24 - flop, -62, -42 - flop * 1.2, -70, -34 - flop, -56, -16, -46);
  inked(g, BONE, 1.45, -18, -42, -8, -50, 16, -48, 20, -40, 4, -36, -16, -36);
  inked(g, BONE, 1.5, -14, -42, -18, -58, -8, -72, 6, -76, 18, -66, 22, -52, 18, -42, 4, -38, -10, -38);
  poly(g, INK, 4, -44, 6, -62, 16, -60, 21, -50, 17, -43, 6, -42);
  oval(g, 11.2, -54.2, 2.7, 1.45, VERM, -0.3);
  oval(g, 16.4, -53.2, 1.9, 1.15, VERM, -0.3);
  disc(g, 10.4, -54.8, 0.55, BONE);
  inked(g, BONE, 1, 5, -44.5, 19, -45.2, 17.4, -39.2, 5.5, -38.6);
  for (let i = 0; i < 4; i++) stroke(g, INK, 0.8, 7.4 + i * 2.5, -44.6, 7.4 + i * 2.5, -40);
  stroke(g, INK, 1.15, -10, -68, 4, -74, 14, -64);
  disc(g, 0, -72, 1.15, GOLD);
  disc(g, 10, -66, 1.15, GOLD);

  g.save();
  g.translate(17, -40);
  g.rotate(-0.4 + Math.sin(t * 1.05) * 0.025);
  chainSword(g, t);
  g.restore();

  stroke(g, INK, 6.8, 11, -50, 21, -44, 23, -38);
  stroke(g, '#321c38', 4.2, 11, -50, 21, -44, 23, -38);
  inked(g, BONE, 1.05, 6, -50, 16, -51, 18, -44, 7, -43);
  disc(g, 23, -38, 3.1, '#160e1c');

  g.restore();
}

/** 230×100 units (~16:7): the scrap city under a dead god, chrome hounds, the sprinting executioner. */
export function drawCard(g: CanvasRenderingContext2D, w: number, h: number, t: number, color: string): void {
  g.save();
  g.scale(w / 230, h / 100);
  g.beginPath();
  g.rect(0, 0, 230, 100);
  g.clip();

  scrapCity(g, t);

  g.save();
  g.globalAlpha = 0.52;
  g.translate(32, 80);
  g.scale(0.8, 0.8);
  wolf(g, t, 0.3);
  g.restore();

  g.save();
  g.globalAlpha = 0.94;
  g.translate(198, 88);
  g.scale(-1.15, 1.15);
  wolf(g, t, 1.8);
  g.restore();

  hero(g, t, color);

  g.save();
  g.globalAlpha = 0.32;
  g.translate(16, 92);
  g.scale(0.48, 0.48);
  wolf(g, t, 2.7);
  g.restore();

  for (let i = 0; i < 9; i++) {
    const x = (i * 41 + t * (5 + (i % 3) * 2)) % 240;
    const y = 14 + ((i * 17 + t * 7) % 64);
    g.globalAlpha = 0.22 + 0.3 * Math.abs(Math.sin(t * 1.3 + i));
    disc(g, x - 4, y, i % 2 ? 0.7 : 1.05, i % 3 ? '#45f0ff' : '#ffc21a');
  }
  g.globalAlpha = 1;

  const vig = g.createRadialGradient(118, 50, 30, 115, 50, 132);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(8,4,10,0.48)');
  g.fillStyle = vig;
  g.fillRect(0, 0, 230, 100);

  g.restore();
}
