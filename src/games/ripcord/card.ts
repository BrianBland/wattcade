// Arcade card: close-up poster of the bone-hood executioner. Shell calls this;
// keep it cheap, no renderer imports, native Canvas 2D only.

type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const INK = '#09060d';
const BONE = '#fff3d4';
const BONE2 = '#e6d0a4';
const VERM = '#ff2d52';
const VERM2 = '#b81234';
const GOLD = '#ffc56a';
const ORANGE = '#ff7a32';
const COAT = '#3a1a38';
const COAT2 = '#241228';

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

function tower(g: G, x: number, base: number, h: number, w: number, body: string, slit: string) {
  g.fillStyle = body;
  g.fillRect(x - w, base - h, w * 2, h);
  poly(g, body, x - w * 1.2, base - h, x, base - h - w * 3.5, x + w * 1.2, base - h);
  g.fillRect(x - 0.7, base - h - w * 3.5 - 4.5, 1.4, 5);
  g.fillStyle = slit;
  for (let i = -1; i <= 1; i++) {
    const sx = x + i * w * 0.5;
    poly(
      g,
      slit,
      sx - 1.2,
      base - h + 18,
      sx,
      base - h + 10,
      sx + 1.2,
      base - h + 18,
      sx + 1.2,
      base - h + 28,
      sx - 1.2,
      base - h + 28,
    );
  }
}

function cathedral(g: G, t: number) {
  const sky = g.createLinearGradient(0, 0, 0, 100);
  sky.addColorStop(0, '#10060e');
  sky.addColorStop(0.4, '#2c0c16');
  sky.addColorStop(0.74, '#7c2418');
  sky.addColorStop(1, '#d45a28');
  g.fillStyle = sky;
  g.fillRect(0, 0, 230, 100);

  glow(g, 168, 36, 62, 'rgba(255,150,60,0.48)');
  glow(g, 70, 72, 36, 'rgba(255,45,82,0.14)');

  g.globalAlpha = 0.5;
  tower(g, 12, 82, 36, 5.5, '#1a0a14', '#ff8a4055');
  tower(g, 32, 82, 50, 6.5, '#1c0c16', '#ffb06055');
  tower(g, 52, 82, 32, 5, '#180a12', '#ff8a4044');
  tower(g, 214, 82, 42, 6.5, '#1a0a14', '#ffb06055');
  g.globalAlpha = 1;

  g.fillStyle = '#12080f';
  g.fillRect(86, 48, 92, 38);
  tower(g, 98, 86, 54, 9, '#140910', '#ff9a4acc');
  tower(g, 148, 86, 68, 11, '#160a12', '#ffc56acc');
  tower(g, 176, 86, 50, 8, '#140910', '#ff9a4abb');

  const pulse = 0.6 + 0.4 * Math.sin(t * 1.5);
  disc(g, 148, 52, 12, '#2a0c16');
  disc(g, 148, 52, 9.6, `rgba(255,122,50,${0.55 + 0.3 * pulse})`);
  disc(g, 148, 52, 3.6, GOLD);
  g.strokeStyle = '#ffe2a0';
  g.lineWidth = 0.75;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + t * 0.06;
    g.beginPath();
    g.moveTo(148 + Math.cos(a) * 4, 52 + Math.sin(a) * 4);
    g.lineTo(148 + Math.cos(a) * 9.4, 52 + Math.sin(a) * 9.4);
    g.stroke();
  }
  g.strokeStyle = GOLD;
  g.lineWidth = 1;
  g.beginPath();
  g.arc(148, 52, 11.2, 0, TAU);
  g.stroke();

  for (const wx of [104, 120, 164]) {
    poly(g, `rgba(255,150,70,${0.42 + 0.22 * pulse})`, wx - 3, 82, wx, 64, wx + 3, 82);
  }

  g.strokeStyle = '#1a0a12';
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(86, 58);
  g.quadraticCurveTo(70, 72, 56, 86);
  g.moveTo(188, 56);
  g.quadraticCurveTo(204, 70, 218, 86);
  g.stroke();

  g.fillStyle = '#0a060c';
  g.fillRect(0, 86, 230, 14);
  const floor = g.createLinearGradient(0, 86, 0, 100);
  floor.addColorStop(0, 'rgba(255,122,50,0.3)');
  floor.addColorStop(1, 'rgba(9,6,13,0)');
  g.fillStyle = floor;
  g.fillRect(0, 86, 230, 14);
}

/** Angular spectral wolf, facing +x, paws at y=0. */
function wolf(g: G, t: number, phase: number) {
  const bound = Math.sin(t * 3.4 + phase);
  g.translate(0, -Math.max(0, bound) * 2.2);
  inked(g, '#cbb892', 1.25, -24, -6, -18, -15, -6, -18, 8, -14, 16, -8, 14, -3, 2, -2, -14, -2);
  poly(g, BONE, 6, -12, 11, -21, 17, -14, 14, -9, 7, -9);
  inked(g, BONE, 1.2, 12, -12, 20, -17, 30, -15, 44, -12, 46, -9, 32, -7, 16, -8);
  poly(g, INK, 32, -11.2, 47, -10.2, 45, -6.6, 30, -7.6);
  poly(g, BONE, 34, -10.6, 35.4, -7.2, 36.8, -10.4);
  poly(g, BONE, 37.6, -10.2, 39, -6.8, 40.4, -10);
  poly(g, VERM2, 33, -8.6, 44, -7.8, 42.5, -7, 32, -7.6);
  inked(g, BONE, 1.05, 16, -16, 15.5, -27, 21, -16);
  inked(g, BONE, 1.05, 21, -16, 26, -26, 27, -15);
  oval(g, 24.4, -13.8, 2, 1.25, VERM, -0.28);
  disc(g, 23.8, -14.2, 0.48, BONE);
  const step = Math.sin(t * 6.5 + phase);
  const leg = (x0: number, y0: number, x1: number) => {
    stroke(g, INK, 3.2, x0, y0, x1, 1);
    stroke(g, BONE2, 1.9, x0, y0, x1, 1);
  };
  leg(-14, -6, -16 + step * 5);
  leg(-5, -5, -3 - step * 5);
  leg(6, -6, 8 + step * 5);
  leg(12, -5, 15 - step * 4);
  stroke(g, INK, 3.4, -22, -11, -32, -17 + bound * 2, -38, -9);
  stroke(g, BONE, 2, -22, -11, -32, -17 + bound * 2, -38, -9);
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

/** 230×100 units (~16:7): cathedral, spectral wolves, sprinting executioner. */
export function drawCard(g: CanvasRenderingContext2D, w: number, h: number, t: number, color: string): void {
  g.save();
  g.scale(w / 230, h / 100);
  g.beginPath();
  g.rect(0, 0, 230, 100);
  g.clip();

  cathedral(g, t);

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
    disc(g, x - 4, y, i % 2 ? 0.7 : 1.05, i % 3 ? ORANGE : GOLD);
  }
  g.globalAlpha = 1;

  const vig = g.createRadialGradient(118, 50, 30, 115, 50, 132);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(8,4,10,0.48)');
  g.fillStyle = vig;
  g.fillRect(0, 0, 230, 100);

  g.restore();
}

// ---------- summary: the illuminated build card (drawn by the renderer's ending recap) ----------
export type BuildCard = {
  name: string;
  slots: readonly string[];
  hand: string;
  mods: readonly string[];
  kills: number;
  score: number;
  slain: boolean;
  oath: string;
  minutes: number;
};
const soulInk: Record<string, string> = { Wolf: '#ffd576', Blood: '#ff4869', Storm: '#75f5fa', Bell: '#dca4ff' };

/** Pure layout: the card's box inside the area above the HUD. */
export function buildCardRect(w: number, h: number, bottomInset: number) {
  const ah = h - bottomInset;
  const cw = Math.min(w * 0.86, 560),
    ch = Math.min(ah * 0.86, 420);
  return { x: (w - cw) / 2, y: Math.max(8, (ah - ch) / 2), w: cw, h: ch };
}

/** `k` 0..1 fades the card in. */
export function drawBuildCard(g: CanvasRenderingContext2D, w: number, h: number, bottomInset: number, c: BuildCard, k: number) {
  const r = buildCardRect(w, h, bottomInset);
  g.save();
  g.globalAlpha = 0.7 * k;
  g.fillStyle = '#07040c';
  g.fillRect(0, 0, w, h);
  g.globalAlpha = k;
  g.translate(0, (1 - k) * 24);
  // Vellum with a gilt double border.
  const v = g.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
  v.addColorStop(0, '#2c1d33');
  v.addColorStop(1, '#170f24');
  g.fillStyle = v;
  g.fillRect(r.x, r.y, r.w, r.h);
  g.strokeStyle = '#ffbf61';
  g.lineWidth = 3;
  g.strokeRect(r.x + 6, r.y + 6, r.w - 12, r.h - 12);
  g.lineWidth = 1;
  g.strokeRect(r.x + 12, r.y + 12, r.w - 24, r.h - 24);
  const u = r.h / 420;
  const cx = r.x + r.w / 2;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(255,241,206,0.6)';
  g.font = `600 ${Math.round(13 * u)}px Georgia, serif`;
  g.fillText(c.minutes + ' MINUTES' + (c.oath !== 'none' ? '  •  OATH OF ' + c.oath.toUpperCase() : ''), cx, r.y + 34 * u);
  g.fillStyle = '#fff1ce';
  g.font = `700 ${Math.round(34 * u)}px Georgia, serif`;
  g.fillText(c.name, cx, r.y + 70 * u);
  // Final hand: four runes.
  const size = 58 * u,
    gap = 12 * u,
    x0 = cx - (4 * size + 3 * gap) / 2;
  c.slots.forEach((soul, i) => {
    const x = x0 + i * (size + gap),
      y = r.y + 104 * u;
    g.fillStyle = '#0d0814';
    g.fillRect(x, y, size, size);
    g.strokeStyle = soulInk[soul] ?? '#fff';
    g.lineWidth = 2;
    g.strokeRect(x + 2, y + 2, size - 4, size - 4);
    g.fillStyle = soulInk[soul] ?? '#fff';
    g.font = `800 ${Math.round(13 * u)}px Georgia, serif`;
    g.fillText(soul, x + size / 2, y + size / 2);
  });
  g.fillStyle = '#ffbf61';
  g.font = `600 ${Math.round(15 * u)}px Georgia, serif`;
  g.fillText(c.hand, cx, r.y + 180 * u);
  // Relics and mutations.
  g.fillStyle = 'rgba(255,241,206,0.85)';
  g.font = `500 ${Math.round(14 * u)}px Georgia, serif`;
  const mods = c.mods.length ? c.mods : ['No mutations'];
  for (let i = 0; i < Math.min(4, Math.ceil(mods.length / 2)); i++)
    g.fillText(mods.slice(i * 2, i * 2 + 2).join('   ✦   '), cx, r.y + (210 + i * 22) * u);
  // Tallies and the boss trophy.
  g.fillStyle = '#fff1ce';
  g.font = `700 ${Math.round(22 * u)}px Georgia, serif`;
  g.fillText(c.kills + ' slain', r.x + r.w * 0.3, r.y + 306 * u);
  g.fillText(Math.round(c.score).toLocaleString('en-US') + ' pts', r.x + r.w * 0.7, r.y + 306 * u);
  g.fillStyle = c.slain ? '#ffbf61' : '#ff3054';
  g.font = `700 ${Math.round(18 * u)}px Georgia, serif`;
  if (c.slain) {
    g.beginPath();
    g.arc(cx, r.y + 352 * u, 14 * u, 0, Math.PI * 2);
    g.lineWidth = 4 * u;
    g.strokeStyle = '#ffbf61';
    g.stroke();
  }
  g.fillText(c.slain ? 'The Archbishop’s halo is yours' : 'The Archbishop escaped • he returns scarred', cx, r.y + 384 * u);
  g.restore();
}
