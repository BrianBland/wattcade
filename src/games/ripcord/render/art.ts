import type { Soul } from '../sim/wheel';
import type { State } from '../sim/game';
import type { Layout } from './layout';

type G = CanvasRenderingContext2D;
export const ink = '#170f24',
  ivory = '#fff1ce',
  gold = '#ffbf61',
  red = '#ff3054';
export const colors: Record<Soul, string> = { Wolf: '#ffd576', Blood: '#ff4869', Storm: '#75f5fa', Bell: '#dca4ff' };
const tau = Math.PI * 2;
export function poly(g: G, c: string, ...xy: number[]) {
  g.fillStyle = c;
  g.beginPath();
  g.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
  g.closePath();
  g.fill();
}
export function line(g: G, c: string, w: number, ...xy: number[]) {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
  g.stroke();
}
export function disc(g: G, x: number, y: number, r: number, c: string, stroke = 0) {
  g.beginPath();
  g.arc(x, y, r, 0, tau);
  if (stroke) {
    g.lineWidth = stroke;
    g.strokeStyle = c;
    g.stroke();
  } else {
    g.fillStyle = c;
    g.fill();
  }
}
function block(g: G, x: number, y: number, w: number, h: number, c: string) {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
}
export function rune(g: G, s: Soul, x: number, y: number, size: number, c = colors[s]) {
  g.save();
  g.translate(x, y);
  g.scale(size / 20, size / 20);
  if (s === 'Wolf') {
    poly(g, c, -19, -19, -6, -11, 6, -11, 19, -19, 15, -3, 18, 5, 10, 5, 0, 20, -10, 5, -18, 5, -15, -3);
    for (const k of [-1, 1]) poly(g, ink, k * 12, -4, k * 3, 0, k * 3, 4, k * 10, 1);
    disc(g, 0, 12, 2.6, ink);
  } else if (s === 'Blood') {
    poly(g, c, 0, -21, -12, 1, 12, 1);
    disc(g, 0, 5, 12.7, c);
    disc(g, -5, 7, 3, ivory);
  } else if (s === 'Storm') poly(g, c, 0, -19, 15, -19, 3, -3, 15, -3, -10, 22, -3, 4, -15, 4);
  else {
    disc(g, 0, -5, 11, c);
    disc(g, 0, -16, 3, c);
    disc(g, 0, 14, 4, c);
    poly(g, c, -10, -5, -16, 10, 16, 10, 10, -5);
    block(g, -9, 5, 18, 2, ink);
  }
  g.restore();
}
function tower(g: G, x: number, y: number, h: number, w: number, c: string, lit: string) {
  block(g, x - w, y - h, w * 2, h, c);
  poly(g, c, x - w * 1.22, y - h, x, y - h - 3.6 * w, x + w * 1.22, y - h);
  block(g, x - 1, y - h - 4.3 * w, 2, w, c);
  block(g, x - w * 0.26, y - h - 3.95 * w, w * 0.52, 2, c);
  block(g, x - w - 3, y - h + 7, w * 2 + 6, 5, c);
  for (let i = -1; i <= 1; i++) {
    const X = x + i * w * 0.54;
    poly(
      g,
      lit,
      X - w * 0.11,
      y - h + 26,
      X,
      y - h + 17,
      X + w * 0.11,
      y - h + 26,
      X + w * 0.11,
      y - h + 52,
      X - w * 0.11,
      y - h + 52,
    );
  }
}
const skies = [
  ['#341649', '#dc4568', '#ffad62'],
  ['#541e44', '#f35352', '#ffc762'],
  ['#172749', '#5188a9', '#ffb36c'],
  ['#422044', '#b84463', '#ffa064'],
  ['#321438', '#bd324f', '#ff9552'],
  ['#112447', '#357f95', '#94ebe5'],
  ['#261355', '#8656be', '#ff9d96'],
  ['#561831', '#ef5421', '#ffd867'],
  ['#282650', '#7474ae', '#ffbf94'],
  ['#210d2b', '#a01c46', '#ff7654'],
  ['#360c27', '#e42d4a', '#ffbc53'],
  ['#3e3165', '#fa8662', '#ffdc90'],
];
export function world(g: G, s: State, l: Layout, motion: number) {
  const { W, H, ground: y } = l;
  const [dark, mid, light] = skies[s.room];
  const grad = g.createLinearGradient(0, 0, 0, y);
  grad.addColorStop(0, dark);
  grad.addColorStop(0.69, mid);
  grad.addColorStop(1, light);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  const d = s.rev * (motion ? 1 : 0.23);
  const sunX = W * 0.68,
    sunY = y * 0.46,
    R = Math.min(198, y * 0.32);
  disc(g, sunX, sunY, R, light);
  disc(g, sunX, sunY, R * 1.1, light, 1.4);
  for (let i = 0; i < 28; i++) {
    const x = ((((119 * i - d * 1.6) % (W + 160)) + W + 160) % (W + 160)) - 80,
      h = 100 + ((i * 127) % (y * 0.55));
    block(g, x, h, 25 + (i % 7) * 17, 1 + (i % 3), '#ffd59b44');
  }
  for (let j = 0; j < 2; j++) {
    const gap = j ? 173 : 96,
      offset = d * (j ? 9 : 3);
    g.save();
    g.globalAlpha = j ? 0.64 : 0.29;
    for (let i = 0; i < W / gap + 3; i++) {
      const x = i * gap - (offset % gap),
        idx = i + Math.floor(offset / gap);
      const h = (j ? 0.12 : 0.28) * y + Math.sin(idx * 3.89) * 48;
      tower(g, x, y, h + 74, 12 + (idx % 4) * 4, j ? ink : dark, light);
      tower(g, x - 28, y, h, 12, j ? ink : dark, light);
      if (j) {
        g.strokeStyle = ink;
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(x - 173, y - h - 54);
        g.quadraticCurveTo(x - 86, y - h + 55, x, y - h - 72);
        g.stroke();
        for (let a = 0; a < 3; a++) block(g, x - 62 + a * 49, y - h + 21, 36, h, ink);
      }
    }
    g.restore();
  }
  if (s.room === 5 || s.room === 11) {
    block(g, 0, y - 56, W, 56, mid);
    for (let i = 0; i < 52; i++) block(g, ((127 * i + d * 24) % (W + 100)) - 60, y - 55 + i, 16 + (i % 7) * 10, 2, light);
  }
  // Locomotive ironwork. Each car has a distinct silhouette and moves behind the combat plane.
  const offset = d * 45;
  for (let i = 0; i < W / 310 + 2; i++) {
    const x = i * 310 - (offset % 310);
    if ([2, 4, 9, 10].includes(s.room)) {
      block(g, x, y - 55, 301, 54, ink);
      for (let a = 0; a < 9; a++) block(g, x + 10 + a * 32, y - 47, 22, 18, mid);
      block(g, x + 26, y - 74, 14, 22, ink);
      block(g, x + 21, y - 78, 24, 6, ink);
      if (s.room === 2) {
        for (let a = 0; a <= 5; a++) block(g, x + 70 + a * 20, y - 175, 5, 124, ink);
        poly(g, ink, x + 52, y - 169, x + 123, y - 207, x + 190, y - 169);
        rune(g, 'Wolf', x + 121, y - 117, 25);
      }
    } else if (s.room === 7 || s.room === 0) {
      const swing = Math.sin(s.rev * 1.7 + i) * 0.37;
      g.save();
      g.translate(x, 0);
      g.rotate(swing * 0.55);
      block(g, -3, 0, 6, y * 0.48, ink);
      rune(g, 'Bell', 0, y * 0.48, 46, ink);
      g.restore();
    } else if (s.room === 6) {
      disc(g, x, y - 115, 86, ink, 10);
      disc(g, x, y - 115, 75, '#b6eeff', 2);
      line(g, '#ffffff50', 6, x - 51, y - 71, x + 28, y - 179);
    } else if (s.room !== 5 && s.room !== 11) {
      block(g, x, y - 210, 6, 210, ink);
      poly(g, '#97163d', x + 4, y - 206, x + 97, y - 192, x + 66, y - 165, x + 93, y - 143, x + 4, y - 153);
      rune(g, 'Storm', x + 39, y - 176, 15, gold);
    }
  }
  block(g, 0, y, W, H - y, ink);
  block(g, 0, y, W, 5, ivory);
  block(g, 0, y + 7, W, 6, '#a92a4a');
  for (let i = 0; i < W / 96 + 2; i++) {
    const x = i * 96 - ((d * 89) % 96);
    poly(g, '#49223d', x, y + 15, x + 85, y + 15, x + 68, y + 25, x - 14, y + 25);
    disc(g, x + 30, y + 20, 3, gold);
    if (s.room === 2 || s.room >= 9) disc(g, x + 38, y + 70, 34, '#522338', 7);
    if (H - y > 210) {
      const depth = H - y - 132;
      block(g, x, y + 31, 9, depth, '#301931');
      line(g, '#301931', 6, x, y + 32, x + 96, y + depth);
      disc(g, x + 52, y + 60, 6, '#a83d49');
    }
  }
}

function halo(g: G, r: number, angle: number, wheel: Soul[]) {
  g.save();
  g.rotate(angle);
  disc(g, 0, 0, r, ink, 12);
  disc(g, 0, 0, r, gold, 3);
  disc(g, 0, 0, r - 9, gold, 1);
  for (const s of wheel) {
    g.rotate(tau / 6);
    poly(g, gold, -4, -r, 0, -r - 22, 4, -r);
    disc(g, 0, -r, 12, ink);
    disc(g, 0, -r, 11, colors[s], 2);
    rune(g, s, 0, -r, 7);
  }
  g.restore();
}
export function hero(g: G, s: State, x: number, y: number, scale: number, shade = false) {
  const b = Math.sin(s.rev * tau),
    v = Math.cos(s.rev * tau),
    p = shade ? ink : ivory;
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  if (!shade) {
    g.save();
    g.translate(-26, -98);
    halo(g, 57, s.rev * tau, s.wheel);
    g.restore();
  }
  for (const k of [-1, 1]) {
    const f = b * k * 36;
    line(
      g,
      ink,
      15,
      0,
      -42,
      f * 0.44 + 13,
      -26 + v * k * 9,
      f,
      -5 - Math.max(0, v * k * 16),
      f + 12,
      -5 - Math.max(0, v * k * 16),
    );
  }
  g.translate(0, Math.abs(v) * 5);
  poly(g, ink, -10, -108, 27, -85, 5, -64, 26, -27, -61, -29, -39, -51, -77, -42);
  poly(g, shade ? ink : '#543051', -13, -85, -32, -40, -6, -57, 8, -85);
  poly(
    g,
    red,
    17,
    -91,
    -75,
    -102 + b * 14,
    -137,
    -78 + v * 11,
    -198,
    -106 + b * 19,
    -124,
    -93 + b * 20,
    -89,
    -124 + b * 17,
    -21,
    -111,
  );
  poly(g, p, -47, -95, -26, -144, 20, -173, 14, -151, 49, -107, 22, -93);
  poly(g, ink, -8, -96, 15, -136, 47, -107, 22, -91);
  line(g, red, 6, 9, -114, 37, -120);
  poly(g, red, -32, -104, 37, -96, 7, -79, -28, -87);
  // Broad cleaver reverses on each half revolution.
  g.translate(14, -67);
  g.rotate((shade ? 0.5 : 0.64) * v - 0.32);
  const length = shade ? 255 : 158;
  poly(g, ink, -21, -7, 23, -7, 24, -25, length, -25, length + 50, -47, length, 17, 22, 17, 21, 9, -21, 8);
  poly(g, p, 31, -16, length + 3, -17, length + 32, -32, length - 4, 11, 31, 11);
  poly(g, red, 30, -13, length + 1, -13, length - 22, 0, 30, -3);
  disc(g, 23, 0, 16, gold, 4);
  disc(g, 23, 0, 10, ink);
  g.restore();
}
export function monk(g: G, x: number, y: number, k: number, armored: boolean, hit: boolean, phase: number) {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  const c = hit ? ivory : ink,
    b = Math.sin(phase);
  for (const a of [-1, 1]) line(g, c, 10, 0, -26, 14 * b * a, -5, 14 * b * a - 8, -5);
  g.translate(0, b * 4);
  poly(g, c, -9, -82, 18, -64, 37, -20, 15, -28, 24, -14, -30, -16, -18, -47);
  poly(g, '#872141', 4, -48, 25, -20, 1, -26);
  disc(g, -6, -73, 23, c);
  poly(g, ivory, -26, -84, 0, -82, -6, -52, -19, -55);
  block(g, -25, -76, 20, 7, ink);
  block(g, -21, -75, 5, 5, red);
  line(g, gold, 3, -30, -97, 9, -99);
  if (armored) {
    poly(g, ink, -48, -80, -36, -91, -14, -76, -14, -16, -37, -4, -49, -19);
    line(g, gold, 4, -44, -77, -40, -19, -34, -13, -19, -21, -19, -73);
    rune(g, 'Bell', -32, -52, 11);
  }
  g.restore();
}
export function bishop(g: G, x: number, y: number, s: State, k: number) {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  for (let j = 0; j < 6; j++) {
    const a = Math.sin(s.rev * 3 + j * 1.7);
    line(g, ink, 18, 0, -120, (j - 2.5) * 44, -143 + a * 23, (j - 2.5) * 64, -5 - Math.max(0, a * 26));
    disc(g, (j - 2.5) * 44, -143 + a * 23, 8, gold);
  }
  g.translate(0, 6 * Math.sin(s.rev * 3));
  disc(g, 0, -189, 94, ink);
  disc(g, 0, -189, 89, gold, 4);
  for (let i = 0; i < 14; i++) {
    const a = (i * tau) / 14 + s.t * 0.36;
    line(g, red, 9, Math.sin(a) * 76, -189 + Math.cos(a) * 76, Math.sin(a) * 54, -189 + Math.cos(a) * 54);
  }
  poly(g, ink, 0, -264, 102, -59, -106, -59);
  poly(g, '#bd2147', 0, -211, 61, -62, -64, -62);
  poly(g, gold, -50, -199, 0, -314, 51, -199, 0, -173);
  poly(g, ivory, -38, -195, 0, -207, 38, -195, 22, -139, 0, -112, -24, -139);
  poly(g, ink, -35, -186, 0, -171, 36, -186, 21, -160, -23, -160);
  disc(g, -10, -174, 7, red);
  block(g, -4, -270, 8, 54, ink);
  block(g, -17, -255, 34, 8, ink);
  for (let i = 0; i < Math.ceil(6 * s.armor); i++) disc(g, (i - 2.5) * 25, -94, 11, gold);
  g.restore();
}
