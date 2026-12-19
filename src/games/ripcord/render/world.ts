import type { State } from '../sim/game';
import type { Layout } from './layout';
import type { Track } from './terrain';
import { look, outdoor, rideProgress, pieceProgress, districtTint } from './scene';
import { deadGod, godBox } from './scenes/god';
import { crash, crashKind, CRASH_S } from './scenes/crash';
import { poly, line, disc, rune, ink, ivory, gold, red, colors } from './art';

// The moving world behind the fight: sky, three parallax depths of scenery with one huge
// animated setpiece per room, then the running surface itself. Everything is anchored to
// travel, so it flows with the rider. Flat fills only, two gradients a frame, no blur.
type G = CanvasRenderingContext2D;
const tau = Math.PI * 2;
const fr = (n: number) => n - Math.floor(n);
const hash = (i: number, k = 0) => fr(Math.sin(i * 127.1 + k * 311.7) * 43758.5453);

type Theme = {
  sky: [string, string, string];
  far: string;
  mid: string;
  near: string;
  ground: string;
  trim: string;
  glow: string;
};
const themes: Theme[] = [
  {
    sky: ['#2b1447', '#c9416b', '#ffb066'],
    far: '#7a3466',
    mid: '#431d4c',
    near: '#24122f',
    ground: '#170f24',
    trim: ivory,
    glow: '#ffbf61',
  },
  {
    sky: ['#3d0f3a', '#e2484f', '#ffcf6a'],
    far: '#8a2a52',
    mid: '#52183c',
    near: '#2c0f2a',
    ground: '#21102a',
    trim: '#ffcf6a',
    glow: '#ff5a6e',
  },
  {
    sky: ['#081230', '#28557f', '#9fd6e6'],
    far: '#27496f',
    mid: '#152b4c',
    near: '#0d1a33',
    ground: '#0b1226',
    trim: '#9fe8f0',
    glow: '#75f5fa',
  },
  {
    sky: ['#2a0d2e', '#a3284f', '#ff8a4a'],
    far: '#6b2249',
    mid: '#421436',
    near: '#280d24',
    ground: '#1c0b1f',
    trim: '#ffb347',
    glow: '#ff5a3c',
  },
  {
    sky: ['#1d1230', '#7f2440', '#ff8c4f'],
    far: '#55264a',
    mid: '#311734',
    near: '#1e1024',
    ground: '#150d1f',
    trim: '#ffbf61',
    glow: '#ff3054',
  },
  {
    sky: ['#071a30', '#1b6170', '#a8f0dc'],
    far: '#2d7480',
    mid: '#124a57',
    near: '#0b2f3c',
    ground: '#e9e2c6',
    trim: '#fff1ce',
    glow: '#87ffce',
  },
  {
    sky: ['#1c0f4d', '#7a4fc4', '#ffb0c8'],
    far: '#6444ad',
    mid: '#3f277f',
    near: '#2a1763',
    ground: '#241255',
    trim: '#b6eeff',
    glow: '#dca4ff',
  },
  {
    sky: ['#2e0b18', '#d9461c', '#ffd35a'],
    far: '#84261a',
    mid: '#501616',
    near: '#300d12',
    ground: '#1f0c12',
    trim: '#ffd35a',
    glow: '#ff7a1c',
  },
  {
    sky: ['#17173f', '#6464a8', '#ffc89a'],
    far: '#51518f',
    mid: '#302e63',
    near: '#1e1b40',
    ground: '#17132e',
    trim: '#ffd9a0',
    glow: '#ffbf61',
  },
  {
    sky: ['#0d0416', '#7d1238', '#ff5e4a'],
    far: '#500f33',
    mid: '#2e0a22',
    near: '#1a0616',
    ground: '#0f0616',
    trim: '#ff3054',
    glow: '#ff3054',
  },
  {
    sky: ['#2c0820', '#d92645', '#ffb84d'],
    far: '#76163a',
    mid: '#430d26',
    near: '#290818',
    ground: '#190714',
    trim: '#ffbc53',
    glow: '#ff6a2a',
  },
  {
    sky: ['#3b3470', '#f58a6a', '#ffe29a'],
    far: '#93628f',
    mid: '#614480',
    near: '#3a2b5c',
    ground: '#2a2148',
    trim: '#fff1ce',
    glow: '#ffe29a',
  },
];

type F = {
  g: G;
  s: State;
  th: Theme;
  W: number;
  H: number;
  /** Baseline ground y. */
  Y: number;
  /** Horizon: just below the lowest the surface can dip. Scenery stands on it. */
  hz: number;
  /** Travel in pixels. */
  tp: number;
  t: number;
  /** 1 for full motion, 0 for reduced. */
  m: number;
  /** A finish push is on. */
  hot: boolean;
  /** The set piece's objective progress, 0 to 1 (stage time until W1-C publishes one). */
  prog: number;
};

function rect(g: G, c: string, x: number, y: number, w: number, h: number) {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
}
function curve(g: G, c: string, w: number, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number) {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(x0, y0);
  g.quadraticCurveTo(cx, cy, x1, y1);
  g.stroke();
}
/** Calls f for every repeat of a strip that has scrolled `off` pixels. i is stable per repeat. */
function tile(off: number, gap: number, W: number, pad: number, f: (x: number, i: number) => void) {
  for (let i = Math.floor((off - pad) / gap); i * gap - off < W + pad; i++) f(i * gap - off, i);
}
function arch(g: G, c: string, x: number, base: number, w: number, h: number) {
  g.fillStyle = c;
  g.beginPath();
  g.moveTo(x - w / 2, base);
  g.lineTo(x - w / 2, base - h * 0.55);
  g.quadraticCurveTo(x - w / 2, base - h * 0.86, x, base - h);
  g.quadraticCurveTo(x + w / 2, base - h * 0.86, x + w / 2, base - h * 0.55);
  g.lineTo(x + w / 2, base);
  g.fill();
}
function spire(g: G, c: string, lit: string, x: number, base: number, w: number, h: number) {
  rect(g, c, x - w, base - h, w * 2, h);
  poly(g, c, x - w * 1.25, base - h, x, base - h - w * 3.4, x + w * 1.25, base - h);
  rect(g, c, x - 1, base - h - w * 4.2, 2, w);
  rect(g, c, x - w * 0.3, base - h - w * 3.9, w * 0.6, 2);
  if (lit) for (let k = -1; k <= 1; k += 2) arch(g, lit, x + k * w * 0.45, base - h + 44, w * 0.34, 30);
}
function lamp(g: G, x: number, y: number, r: number, c: string) {
  disc(g, x, y, r, c + '30');
  disc(g, x, y, r * 0.52, c + '80');
  disc(g, x, y, r * 0.2, ivory);
}
function bell(g: G, c: string, hi: string, x: number, y: number, k: number) {
  poly(
    g,
    c,
    x - 7 * k,
    y,
    x + 7 * k,
    y,
    x + 9 * k,
    y + 12 * k,
    x + 13 * k,
    y + 26 * k,
    x + 19 * k,
    y + 32 * k,
    x - 19 * k,
    y + 32 * k,
    x - 13 * k,
    y + 26 * k,
    x - 9 * k,
    y + 12 * k,
  );
  line(g, hi, 2, x - 17 * k, y + 29 * k, x + 17 * k, y + 29 * k);
  line(g, hi, 1.5, x - 10 * k, y + 13 * k, x + 10 * k, y + 13 * k);
  disc(g, x, y + 35 * k, 3.6 * k, hi);
}
function orb(f: F, ax: number, ay: number, R: number, c = f.th.sky[2]) {
  const x = f.W * ax,
    y = f.Y * ay;
  disc(f.g, x, y, R * 1.3, c + '26');
  disc(f.g, x, y, R, c);
  disc(f.g, x, y, R * 1.13, c, 1.5);
}
function stars(f: F, n: number) {
  for (let i = 0; i < n; i++)
    rect(f.g, i % 5 ? '#ffffff66' : '#ffffffcc', hash(i, 7) * f.W, 100 + hash(i, 8) * f.Y * 0.55, 2, 2);
}
function skyline(f: F, p: number, gap: number, c: string, lit: string, lo: number, hi: number, k: number) {
  tile(f.tp * p, gap, f.W, gap, (x, i) => {
    const r = hash(i, k);
    spire(f.g, c, lit, x + r * gap * 0.3, f.hz, 9 + hash(i, k + 1) * 15, lo + r * (hi - lo));
  });
}
/** Small bright flecks that drift up (embers, sparks, motes) or streak sideways. */
function flecks(f: F, n: number, c: string, rise: number, drift: number, k: number) {
  const { g, W, hz, t, m } = f;
  for (let i = 0; i < n; i++) {
    const life = fr((m ? t : 3) * (0.1 + hash(i, k) * 0.12) * rise + hash(i, k + 1));
    const x = fr(hash(i, k + 2) - (f.tp / W) * 0.5 - life * drift) * (W + 40) - 20;
    rect(g, c, x, hz - life * (hz - 110), 2 + (i % 3), 2 + (i % 2) * 3);
  }
}
function streaks(f: F, n: number, c: string, p: number) {
  if (!f.m) return;
  for (let i = 0; i < n; i++) {
    const span = f.W + 400;
    const x = span - ((((f.tp * p * (0.7 + hash(i, 31) * 0.6) + hash(i, 32) * span) % span) + span) % span);
    rect(f.g, c, x - 200, 120 + hash(i, 33) * (f.hz - 150), 60 + hash(i, 34) * 130, 2);
  }
}

const back: Array<(f: F) => void> = [
  // 0 Bell yard: a gantry of colossal bells swinging over the graves at dusk.
  (f) => {
    const { g, W, Y, hz, tp, t, m, th } = f;
    orb(f, 0.72, 0.62, 132);
    skyline(f, 0.05, 124, th.far, th.sky[2] + 'aa', Y * 0.28, Y * 0.6, 1);
    rect(g, th.far + '55', 0, hz - 90, W, 90);
    rect(g, th.mid, 0, 116, W, 18);
    rect(g, th.near, 0, 134, W, 4);
    tile(tp * 0.24, 520, W, 320, (x, i) => {
      rect(g, th.mid, x - 15, 116, 30, hz - 116);
      line(g, th.mid, 10, x - 90, 134, x, 214, x + 90, 134);
      arch(g, th.sky[1] + '66', x, hz - 40, 16, 110);
      const k = 2.6 + hash(i, 3) * 1.5;
      g.save();
      g.translate(x + 260, 132);
      g.rotate(Math.sin(t * 1.15 + i * 2.1) * 0.2 * m);
      rect(g, th.near, -4, 0, 8, 46);
      bell(g, th.near, th.trim, 0, 44, k);
      rune(g, 'Bell', 0, 44 + 20 * k, 7 * k, th.glow);
      g.restore();
    });
    tile(tp * 0.56, 118, W, 90, (x, i) => {
      const r = hash(i, 5),
        h = 34 + r * 44;
      line(g, th.near, 3, x, hz - 30, x + 118, hz - 30);
      rect(g, th.near, x + 56, hz - 44, 3, 44);
      poly(g, th.near, x + 54, hz - 44, x + 57.5, hz - 54, x + 61, hz - 44);
      if (r < 0.42) {
        rect(g, th.near, x - 5, hz - h, 10, h);
        rect(g, th.near, x - 18, hz - h * 0.76, 36, 9);
      } else if (r < 0.8) arch(g, th.near, x, hz, 34, h);
    });
  },
  // 1 Puppet march: giant marionettes dance under a proscenium of drapes and spotlights.
  (f) => {
    const { g, W, hz, tp, t, m, th } = f;
    for (let i = 0; i < 3; i++) {
      const x = W * (0.2 + i * 0.3),
        a = Math.sin(t * 0.5 + i * 2) * 150 * m;
      poly(g, i % 2 ? '#ffcf6a1c' : '#ff9a7a22', x - 12, 96, x + 12, 96, x + a + 150, hz, x + a - 150, hz);
    }
    tile(tp * 0.06, 150, W, 150, (x, i) => {
      const h = 120 + hash(i, 2) * 110;
      rect(g, th.far, x - 44, hz - h, 88, h);
      disc(g, x, hz - h, 44, th.far);
      rect(g, th.far, x - 2, hz - h - 62, 4, 22);
      for (let a = -1; a <= 1; a++) arch(g, th.sky[2] + '88', x + a * 26, hz - h + 58, 13, 36);
    });
    tile(tp * 0.26, 580, W, 300, (x, i) => {
      const a = Math.sin(t * 2.1 + i * 1.7) * m,
        b = Math.cos(t * 2.1 + i * 1.7) * m;
      const top = 124,
        hy = 232 + a * 12,
        k = hash(i, 4) < 0.5 ? 1 : -1;
      g.save();
      g.translate(x, top);
      g.rotate(a * 0.12);
      rect(g, th.near, -96, -5, 192, 10);
      rect(g, th.near, -5, -34, 10, 68);
      g.restore();
      line(g, th.trim + '88', 1.5, x, top, x, hy - 40);
      line(g, th.trim + '88', 1.5, x - 90, top - a * 11, x - 92, hy + 40 - a * 44);
      line(g, th.trim + '88', 1.5, x + 90, top + a * 11, x + 92, hy + 40 + a * 44);
      line(g, th.near, 13, x - 26, hy + 8, x - 62, hy + 60, x - 92, hy + 40 - a * 44);
      line(g, th.near, 13, x + 26, hy + 8, x + 62, hy + 60, x + 92, hy + 40 + a * 44);
      line(g, th.near, 15, x - 16, hy + 120, x - 30 - b * 22, hy + 172, x - 24 - b * 34, hy + 226);
      line(g, th.near, 15, x + 16, hy + 120, x + 30 - b * 22, hy + 172, x + 24 + b * 34, hy + 226);
      poly(g, th.near, x - 34, hy, x + 34, hy, x + 50, hy + 130, x - 50, hy + 130);
      poly(g, th.glow, x - 12, hy + 16, x + 12, hy + 16, x, hy + 104);
      disc(g, x, hy - 30, 38, th.near);
      poly(g, th.near, x - 34, hy - 50, x + k * 12, hy - 124, x + 34, hy - 50);
      disc(g, x + k * 12, hy - 124, 8, th.trim);
      for (const e of [-1, 1]) disc(g, x + e * 14, hy - 32, 6, th.trim);
      line(g, th.glow, 4, x - 14, hy - 12, x, hy - 6, x + 14, hy - 12);
    });
    tile(tp * 0.15, 150, W, 150, (x) => {
      poly(g, '#7d1438', x, 96, x + 150, 96, x + 150, 128, x + 75, 172, x, 128);
      curve(g, th.trim, 4, x, 128, x + 75, 190, x + 150, 128);
      disc(g, x, 132, 9, th.trim);
    });
    tile(tp * 0.6, 92, W, 60, (x, i) => {
      poly(g, th.near, x - 20, hz, x - 14, hz - 20, x + 14, hz - 20, x + 20, hz);
      lamp(g, x, hz - 26, 15 + (m ? Math.sin(t * 5 + i) * 2 : 0), th.trim);
    });
  },
  // 2 Kennel car: a night express over a viaduct, the mountains crawling, the poles whipping by.
  (f) => {
    const { g, W, Y, hz, tp, t, m, th } = f;
    stars(f, 46);
    const mx = W * 0.74,
      my = Y * 0.36;
    disc(g, mx, my, 92, th.sky[2] + '22');
    disc(g, mx, my, 66, th.sky[2]);
    disc(g, mx + 24, my - 12, 58, th.sky[0]);
    tile(tp * 0.04, 260, W, 260, (x, i) => {
      const h = 150 + hash(i, 1) * 130;
      poly(g, th.far, x - 190, hz, x - 40, hz - h * 0.7, x, hz - h, x + 60, hz - h * 0.62, x + 200, hz);
      poly(g, th.sky[2] + '55', x, hz - h, x + 60, hz - h * 0.62, x + 22, hz - h * 0.66, x + 6, hz - h * 0.8);
    });
    rect(g, th.far + '66', 0, hz - 70, W, 70);
    tile(tp * 0.5, 250, W, 250, (x, i) => {
      rect(g, th.mid, x - 125, hz - 96, 250, 96);
      arch(g, th.sky[1], x, hz, 180, 82);
      rect(g, th.near, x - 125, hz - 102, 250, 8);
      if (i % 3 === 0) spire(g, th.mid, th.trim + 'aa', x + 125, hz - 96, 14, 90);
    });
    tile(tp * 1.5, 150, W, 200, (x, i) => {
      const r = hash(i, 9);
      disc(g, x, 150 + r * 70 + (m ? Math.sin(t + i) * 6 : 0), 30 + r * 34, '#c8e6f51c');
    });
    tile(tp * 2.6, 760, W, 800, (x) => {
      rect(g, th.near, x - 5, 150, 10, hz - 150);
      rect(g, th.near, x - 44, 168, 88, 6);
      rect(g, th.near, x - 30, 192, 60, 5);
      curve(g, th.near, 2, x - 40, 170, x + 340, 250, x + 720, 170);
      curve(g, th.near, 2, x + 40, 170, x + 420, 236, x + 800, 170);
    });
    streaks(f, 9, th.trim + '55', 3.2);
  },
  // 3 Red market: stacked shanties, striped awnings and swaying strings of lanterns.
  (f) => {
    const { g, W, hz, tp, t, m, th } = f;
    orb(f, 0.3, 0.5, 80, th.sky[2]);
    tile(tp * 0.07, 96, W, 100, (x, i) => {
      const h = 110 + hash(i, 1) * 170,
        w = 62 + hash(i, 2) * 30;
      rect(g, th.far, x, hz - h, w, h);
      poly(g, th.far, x - 8, hz - h, x + w / 2, hz - h - 30, x + w + 8, hz - h);
      for (let a = 0; a < 3; a++)
        if (hash(i * 7 + a, 3) < 0.6) rect(g, th.sky[2] + 'aa', x + 12 + (a % 2) * 26, hz - h + 20 + a * 34, 12, 18);
    });
    tile(tp * 0.28, 330, W, 330, (x, i) => {
      const h = 190 + hash(i, 4) * 80;
      rect(g, th.mid, x, hz - h, 230, h);
      rect(g, th.near, x - 10, hz - h - 10, 250, 12);
      for (let a = 0; a < 3; a++) {
        const wx = x + 22 + a * 70;
        arch(g, hash(i * 5 + a, 5) < 0.7 ? th.trim + 'cc' : th.near, wx + 20, hz - h + 92, 38, 62);
        rect(g, th.mid, wx + 18.5, hz - h + 30, 3, 62);
      }
      for (let a = 0; a < 5; a++)
        poly(
          g,
          a % 2 ? ivory : '#c9213f',
          x - 16 + a * 52,
          hz - h + 110,
          x + 36 + a * 52,
          hz - h + 110,
          x + 46 + a * 52,
          hz - h + 146,
          x - 26 + a * 52,
          hz - h + 146,
        );
      rect(g, th.near, x + 262, 110, 7, hz - 110);
      poly(g, '#97163d', x + 269, 122, x + 322, 122, x + 322, 250, x + 295, 228, x + 269, 250);
      rune(g, 'Blood', x + 295, 172, 17, th.trim);
    });
    tile(tp * 0.42, 300, W, 320, (x, i) => {
      const y0 = 128 + hash(i, 6) * 40,
        y1 = 128 + hash(i + 1, 6) * 40,
        sag = 70 + (m ? Math.sin(t * 1.3 + i) * 8 : 0);
      curve(g, th.near, 2, x, y0, x + 150, (y0 + y1) / 2 + sag * 2, x + 300, y1);
      for (let a = 1; a < 6; a++) {
        const q = a / 6,
          lx = x + 300 * q,
          ly = (1 - q) * (1 - q) * y0 + 2 * q * (1 - q) * ((y0 + y1) / 2 + sag * 2) + q * q * y1;
        lamp(g, lx, ly + 12, 17, (i + a) % 3 ? th.glow : th.trim);
        rect(g, th.near, lx - 5, ly + 2, 10, 4);
      }
    });
    tile(tp * 0.62, 210, W, 160, (x, i) => {
      rect(g, th.near, x - 52, hz - 70, 5, 70);
      rect(g, th.near, x + 48, hz - 70, 5, 70);
      for (let a = 0; a < 4; a++)
        poly(
          g,
          (a + i) % 2 ? '#e9c9a0' : '#b01c3c',
          x - 60 + a * 30,
          hz - 92,
          x - 30 + a * 30,
          hz - 92,
          x - 26 + a * 30,
          hz - 62,
          x - 64 + a * 30,
          hz - 62,
        );
      rect(g, th.near, x - 40, hz - 26, 80, 26);
    });
  },
  // 4 Shield line: a fortress wall, searchlights and a rank of colossal kite shields.
  (f) => {
    const { g, W, Y, hz, tp, t, m, th, hot } = f;
    orb(f, 0.5, 0.74, 150);
    const wall = Y * 0.5;
    rect(g, th.far, 0, wall, W, hz - wall);
    tile(tp * 0.05, 64, W, 70, (x, i) => {
      rect(g, th.far, x, wall - 20, 36, 22);
      if (i % 6 === 0) {
        spire(g, th.far, th.sky[2] + 'aa', x + 18, hz, 26, hz - wall + 60);
        const a = Math.sin(t * (hot ? 1.5 : 0.55) + i) * 0.55 * m + (i % 12 ? 0.3 : -0.3);
        const bx = x + 18,
          by = wall - 60;
        poly(
          g,
          (hot ? th.glow : th.sky[2]) + '2e',
          bx,
          by,
          bx + Math.sin(a - 0.09) * 700,
          by - Math.cos(a - 0.09) * 700,
          bx + Math.sin(a + 0.09) * 700,
          by - Math.cos(a + 0.09) * 700,
        );
      }
    });
    rect(g, th.sky[1] + '44', 0, hz - 80, W, 80);
    const souls = ['Bell', 'Wolf', 'Storm', 'Blood'] as const;
    tile(tp * 0.25, 340, W, 240, (x, i) => {
      const top = 150 + hash(i, 2) * 26;
      line(g, th.near, 7, x - 130, hz, x - 60, 112);
      poly(g, th.trim, x - 66, 116, x - 60, 92, x - 52, 114);
      line(g, th.near, 7, x + 140, hz, x + 76, 120);
      poly(g, th.trim, x + 70, 124, x + 76, 100, x + 84, 122);
      poly(g, th.near, x - 92, top, x, top - 22, x + 92, top, x + 84, top + 150, x, top + 262, x - 84, top + 150);
      line(
        g,
        th.trim,
        4,
        x - 80,
        top + 8,
        x,
        top - 10,
        x + 80,
        top + 8,
        x + 73,
        top + 146,
        x,
        top + 244,
        x - 73,
        top + 146,
        x - 80,
        top + 8,
      );
      rect(g, th.mid, x - 3, top, 6, 240);
      disc(g, x, top + 96, 46, th.mid);
      disc(g, x, top + 96, 46, th.trim, 3);
      rune(g, souls[((i % 4) + 4) % 4], x, top + 96, 30, hot ? th.glow : th.trim);
    });
    tile(tp * 0.6, 120, W, 80, (x) => {
      line(g, th.near, 7, x - 34, hz, x + 30, hz - 60);
      line(g, th.near, 7, x + 34, hz, x - 30, hz - 60);
      poly(g, th.trim, x + 26, hz - 54, x + 38, hz - 74, x + 34, hz - 50);
    });
  },
  // 5 Bone ferry: a drowned giant's ribs arch over fog, wisps and still water.
  (f) => {
    const { g, W, Y, hz, tp, t, m, th } = f;
    stars(f, 30);
    orb(f, 0.26, 0.4, 70, '#d9fff2');
    const bone = '#cfe9dc';
    tile(tp * 0.04, 190, W, 200, (x, i) => {
      const h = 120 + hash(i, 1) * 120;
      line(g, th.far, 6, x, hz, x + 6, hz - h);
      line(g, th.far, 3, x + 3, hz - h * 0.5, x + 40, hz - h * 0.78);
      line(g, th.far, 3, x + 4, hz - h * 0.66, x - 34, hz - h * 0.92);
    });
    tile(tp * 0.1, 1500, W, 420, (x) => {
      const y = hz - 150;
      disc(g, x, y, 150, th.far);
      rect(g, th.far, x - 104, y + 60, 208, 100);
      for (const e of [-1, 1]) {
        disc(g, x + e * 58, y + 8, 40, th.sky[0]);
        lamp(g, x + e * 58, y + 12, 22 + (m ? Math.sin(t * 1.4) * 3 : 0), th.glow);
      }
      poly(g, th.sky[0], x - 16, y + 80, x, y + 44, x + 16, y + 80);
      for (let a = -3; a <= 3; a++) rect(g, th.sky[0], x + a * 28 - 3, y + 110, 6, 50);
    });
    for (let i = 0; i < 4; i++)
      rect(g, th.sky[2] + '14', 0, Y * 0.5 + i * 38 + (m ? Math.sin(t * 0.4 + i) * 8 : 0), W, 22);
    g.globalAlpha = 0.72;
    rect(g, bone, 0, 112, W, 12);
    tile(tp * 0.22, 210, W, 260, (x, i) => {
      disc(g, x, 118, 17, bone);
      const w = 22 - (((i % 5) + 5) % 5) * 1.6;
      curve(g, bone, w, x, 124, x + 210, 200, x + 150 + hash(i, 3) * 30, hz + 20);
      curve(g, th.far, 3, x + 10, 130, x + 206, 206, x + 160, hz + 20);
    });
    g.globalAlpha = 1;
    for (let i = 0; i < 7; i++) {
      const x = fr(hash(i, 11) - (tp / W) * 0.35) * (W + 80) - 40,
        y = Y * 0.5 + hash(i, 12) * Y * 0.36 + (m ? Math.sin(t * 0.9 + i * 2) * 16 : 0);
      lamp(g, x, y, 13, th.glow);
    }
    tile(tp * 0.6, 240, W, 80, (x, i) => {
      line(g, th.near, 5, x, hz + 20, x - 8, hz - 80 - hash(i, 4) * 50);
      line(g, th.near, 5, x + 26, hz + 20, x + 34, hz - 50);
      poly(g, th.near, x - 40, hz - 76, x - 8, hz - 110, x - 8, hz - 70);
    });
  },
  // 6 Mirror hall: towering looking-glasses, sliding glints and candle chandeliers.
  (f) => {
    const { g, W, hz, tp, t, m, th } = f;
    stars(f, 24);
    tile(tp * 0.06, 110, W, 120, (x, i) => {
      const h = 120 + hash(i, 1) * 190,
        w = 26 + hash(i, 2) * 30;
      poly(g, th.far, x - w, hz, x - w * 0.4, hz - h * 0.8, x + w * 0.2, hz - h, x + w, hz);
      poly(g, '#ffffff22', x + w * 0.2, hz - h, x + w, hz, x + w * 0.35, hz);
    });
    rect(g, th.sky[2] + '22', 0, hz - 90, W, 90);
    tile(tp * 0.27, 310, W, 200, (x, i) => {
      const h = hz - 150 + hash(i, 3) * 36;
      arch(g, th.near, x, hz, 196, h + 16);
      arch(g, th.trim + 'aa', x, hz - 8, 164, h - 4);
      arch(g, th.sky[1] + '88', x, hz - 8, 164, h * 0.55);
      const sweep = fr((tp * 0.0016 + i * 0.37) % 1) * 200 - 100;
      g.save();
      g.beginPath();
      g.rect(x - 82, hz - h, 164, h - 8);
      g.clip();
      poly(g, '#ffffff66', x + sweep - 24, hz, x + sweep + 60, hz - h, x + sweep + 84, hz - h, x + sweep, hz);
      poly(g, '#ffffff3a', x + sweep + 26, hz, x + sweep + 110, hz - h, x + sweep + 120, hz - h, x + sweep + 36, hz);
      // On-cue cuts shatter the hall: more mirrors star-crack as the objective fills.
      if (hash(i, 9) < f.prog) {
        const cx = x + (hash(i, 10) - 0.5) * 80,
          cy = hz - h * (0.35 + hash(i, 11) * 0.4);
        for (let a = 0; a < 7; a++) {
          const an = a * 0.9 + hash(i, 12) * 3,
            r = 50 + hash(i * 7 + a, 13) * 60;
          line(g, '#ffffffcc', 2, cx, cy, cx + Math.cos(an) * r * 0.5, cy + Math.sin(an) * r * 0.5 + 6, cx + Math.cos(an) * r, cy + Math.sin(an) * r);
        }
        disc(g, cx, cy, 7, '#ffffffdd');
      }
      g.restore();
      disc(g, x, hz - h - 22, 15, th.near);
      disc(g, x, hz - h - 22, 7, th.glow);
    });
    tile(tp * 0.4, 470, W, 200, (x, i) => {
      g.save();
      g.translate(x + 150, 96);
      g.rotate(Math.sin(t * 0.9 + i) * 0.07 * m);
      rect(g, th.near, -2, 0, 4, 70);
      curve(g, th.near, 6, -86, 76, 0, 124, 86, 76);
      curve(g, th.near, 4, -52, 70, 0, 100, 52, 70);
      for (let a = -2; a <= 2; a++) {
        rect(g, ivory, a * 40 - 3, 68 - Math.abs(a) * 3, 6, 16);
        lamp(g, a * 40, 60 - Math.abs(a) * 3, 11 + (m ? Math.sin(t * 7 + a + i) * 1.5 : 0), '#ffd9a0');
      }
      poly(g, th.trim, -8, 104, 0, 132, 8, 104);
      g.restore();
    });
    tile(tp * 0.62, 170, W, 80, (x, i) => {
      const h = 40 + hash(i, 5) * 60;
      poly(g, th.near, x - 26, hz, x - 6, hz - h, x + 10, hz);
      poly(g, th.near, x, hz, x + 22, hz - h * 0.6, x + 34, hz);
      line(g, th.trim + '99', 1.5, x - 6, hz - h, x + 4, hz);
    });
  },
  // 7 Bell foundry: crucibles tip molten bronze, cogs grind and the stacks spit sparks.
  (f) => {
    const { g, W, hz, tp, t, m, th } = f;
    orb(f, 0.6, 0.86, 190, '#ffd35a');
    tile(tp * 0.05, 140, W, 140, (x, i) => {
      const h = 150 + hash(i, 1) * 150,
        w = 16 + hash(i, 2) * 12;
      poly(g, th.far, x - w, hz, x - w * 0.7, hz - h, x + w * 0.7, hz - h, x + w, hz);
      rect(g, th.glow, x - w * 0.7, hz - h, w * 1.4, 5);
      for (let a = 0; a < 3; a++) {
        const q = fr((m ? t * 0.16 : 0.3) + a / 3 + hash(i, 3));
        disc(g, x + q * 44, hz - h - q * 90, 12 + q * 26, '#2a0c1433');
      }
    });
    rect(g, th.glow + '2a', 0, hz - 110, W, 110);
    tile(tp * 0.23, 660, W, 340, (x, i) => {
      // cog
      const cx = x + 330,
        cy = 250 + hash(i, 4) * 40,
        R = 92;
      g.save();
      g.translate(cx, cy);
      g.rotate((m ? t * 0.5 : 0.4) * (i % 2 ? 1 : -1));
      for (let a = 0; a < 12; a++) {
        g.rotate(tau / 12);
        rect(g, th.mid, -11, -R - 16, 22, 22);
      }
      disc(g, 0, 0, R, th.mid);
      disc(g, 0, 0, R - 26, th.glow + '55');
      for (let a = 0; a < 3; a++) {
        g.rotate(tau / 6);
        rect(g, th.mid, -R, -7, R * 2, 14);
      }
      disc(g, 0, 0, 20, th.near);
      g.restore();
      // crucible on chains, tipping its pour
      const tip = 0.12 + 0.45 * f.prog + Math.sin(t * 0.6 + i) * 0.1 * m;
      line(g, th.near, 4, x - 50, 96, x - 44, 190);
      line(g, th.near, 4, x + 50, 96, x + 44, 190);
      rect(g, th.glow + '40', x - 74, 268, 34, hz - 268);
      rect(g, th.trim, x - 66, 262, 16 + (m ? Math.sin(t * 9 + i) * 3 : 0), hz - 262);
      disc(g, x - 58, hz - 4, 34, th.glow + '55');
      g.save();
      g.translate(x, 196);
      g.rotate(-tip);
      poly(g, th.near, -62, -14, 62, -14, 46, 82, -46, 82);
      rect(g, th.mid, -68, -22, 136, 12);
      poly(g, th.trim, -58, -12, 58, -12, 54, 2, -54, 2);
      rune(g, 'Bell', 0, 40, 20, th.glow);
      g.restore();
    });
    tile(tp * 0.6, 260, W, 120, (x, i) => {
      const k = 1.4 + hash(i, 6) * 0.8;
      bell(g, th.near, th.glow, x, hz - 36 * k, k);
      rect(g, th.near, x + 80, hz - 18, 70, 18);
      rect(g, th.near, x + 100, hz - 40, 30, 24);
    });
    flecks(f, 30, th.trim, 2.2, 0.25, 40);
  },
  // 8 Procession: a nave of stained glass, hanging banners and great swinging censers.
  (f) => {
    const { g, W, hz, tp, t, m, th } = f;
    rect(g, th.far + '88', 0, 96, W, hz - 96);
    const glass = [colors.Bell, colors.Storm, colors.Blood, colors.Wolf];
    tile(tp * 0.08, 230, W, 140, (x, i) => {
      const h = hz - 150;
      arch(g, th.mid, x, hz - 20, 122, h + 12);
      for (let a = 0; a < 4; a++)
        arch(g, glass[(a + (((i % 4) + 4) % 4)) % 4] + (a ? '99' : 'cc'), x, hz - 28, 102 - a * 2, h * (1 - a * 0.22));
      rect(g, th.mid, x - 2.5, hz - 28 - h, 5, h);
      for (let a = 1; a < 4; a++) rect(g, th.mid, x - 52, hz - 28 - h * a * 0.22, 104, 4);
      poly(g, th.sky[2] + '1c', x - 50, hz - h * 0.6, x + 50, hz - h * 0.6, x + 250, hz, x + 50, hz);
    });
    tile(tp * 0.27, 440, W, 300, (x, i) => {
      rect(g, th.near, x + 216, 96, 8, 20);
      poly(g, '#7d1438', x + 180, 110, x + 260, 110, x + 260, 300, x + 220, 270, x + 180, 300);
      line(g, th.trim, 3, x + 186, 118, x + 254, 118);
      rune(g, 'Bell', x + 220, 190, 22, th.trim);
      const a = Math.sin(t * 1.25 + i * 1.9) * (0.14 + 0.5 * f.prog) * m,
        L = 170 + hash(i, 2) * 50;
      const cx = x + Math.sin(a) * L,
        cy = 96 + Math.cos(a) * L;
      for (let k = 1; k < 5; k++) disc(g, cx - Math.sin(a) * k * 26 - k * 12 * m, cy - k * 30, 12 + k * 7, '#ffffff14');
      line(g, th.trim + 'aa', 2, x, 96, cx, cy);
      lamp(g, cx, cy + 16, 30, th.glow);
      poly(g, th.near, cx - 16, cy + 4, cx, cy - 12, cx + 16, cy + 4, cx + 20, cy + 22, cx, cy + 40, cx - 20, cy + 22);
      line(g, th.trim, 2, cx - 18, cy + 14, cx + 18, cy + 14);
    });
    tile(tp * 0.66, 400, W, 260, (x) => {
      curve(g, th.near, 14, x, 150, x + 100, 100, x + 200, 96);
      curve(g, th.near, 14, x, 150, x - 100, 100, x - 200, 96);
      rect(g, th.near, x - 21, 120, 42, hz - 120);
      rect(g, th.near, x - 32, 138, 64, 14);
      rect(g, th.near, x - 32, hz - 24, 64, 24);
      rect(g, th.trim + '55', x - 21, 152, 4, hz - 176);
      lamp(g, x, hz - 86, 12 + (m ? Math.sin(t * 6 + x) * 1.5 : 0), th.glow);
    });
    flecks(f, 14, th.trim + 'aa', 0.5, 0.05, 50);
  },
  // 9 Archbishop: the great rose window turns over organ pipes and a vault of ribs.
  (f) => {
    const { g, W, Y, hz, tp, t, m, th, s } = f;
    const calm = s.dead,
      c = calm ? gold : th.trim;
    const rx = W * 0.56,
      ry = Y * 0.52,
      R = Math.min(196, Y * 0.46);
    const beat = m && !calm ? Math.sin(t * 3) * 0.5 + 0.5 : 0.3;
    disc(g, rx, ry, R * 1.3, c + '22');
    disc(g, rx, ry, R, '#1a0616');
    g.save();
    g.translate(rx, ry);
    g.rotate((m ? t : 2) * 0.12);
    const petals = [colors.Blood, colors.Bell, colors.Storm, colors.Wolf];
    for (let i = 0; i < 12; i++) {
      g.rotate(tau / 12);
      g.globalAlpha = 0.55 + beat * 0.35;
      poly(g, petals[i % 4], -R * 0.2, -R * 0.66, 0, -R * 0.93, R * 0.2, -R * 0.66, 0, -R * 0.36);
      disc(g, 0, -R * 0.26, R * 0.07, c);
      g.globalAlpha = 1;
      rect(g, '#1a0616', -2.5, -R, 5, R);
    }
    g.restore();
    disc(g, rx, ry, R, c, 5);
    disc(g, rx, ry, R * 0.62, '#1a0616', 4);
    disc(g, rx, ry, R * 0.17, c);
    rune(g, 'Bell', rx, ry, R * 0.1, '#1a0616');
    tile(tp * 0.05, 40, W, 40, (x, i) => {
      const h = 90 + Math.abs(Math.sin(i * 0.37)) * 170 + hash(i, 1) * 26;
      rect(g, th.far, x, hz - h, 28, h);
      rect(g, c + '88', x, hz - h, 28, 4);
      poly(g, '#1a0616', x + 8, hz - 38, x + 14, hz - 52, x + 20, hz - 38);
    });
    rect(g, th.trim + '1e', 0, hz - 120, W, 120);
    tile(tp * 0.24, 430, W, 240, (x) => {
      curve(g, th.mid, 20, x, 220, x + 110, 104, x + 215, 96);
      curve(g, th.mid, 20, x, 220, x - 110, 104, x - 215, 96);
      curve(g, th.mid, 9, x, 300, x + 150, 190, x + 215, 96);
      curve(g, th.mid, 9, x, 300, x - 150, 190, x - 215, 96);
      rect(g, th.mid, x - 26, 190, 52, hz - 190);
      rect(g, th.mid, x - 38, 210, 76, 16);
      rect(g, c + '66', x - 26, 226, 5, hz - 226);
    });
    tile(tp * 0.6, 150, W, 80, (x, i) => {
      rect(g, th.near, x - 3, hz - 74, 6, 74);
      rect(g, th.near, x - 26, hz - 60, 52, 5);
      for (let a = -1; a <= 1; a++) {
        rect(g, ivory, x + a * 22 - 3, hz - 78 + Math.abs(a) * 8, 6, 14);
        lamp(g, x + a * 22, hz - 84 + Math.abs(a) * 8, 8 + (m ? Math.sin(t * 8 + a + i) : 0), calm ? gold : red);
      }
    });
    flecks(f, 16, c, 0.8, 0.1, 60);
  },
  // 10 Last chase: the city burns and topples as the viaduct tears past.
  (f) => {
    const { g, W, hz, tp, t, m, th } = f;
    orb(f, 0.45, 0.9, 240, '#ffb84d');
    tile(tp * 0.09, 130, W, 160, (x, i) => {
      const h = 150 + hash(i, 1) * 170,
        w = 12 + hash(i, 2) * 14;
      g.save();
      g.translate(x, hz + 10);
      g.rotate((hash(i, 3) - 0.5) * 0.36);
      spire(g, th.far, th.sky[2] + 'cc', 0, 0, w, h);
      const fl = m ? Math.sin(t * 9 + i * 3) * 10 : 0;
      poly(
        g,
        th.glow,
        -w,
        -h * 0.6,
        -w * 0.3,
        -h * 0.6 - 50 - fl,
        w * 0.2,
        -h * 0.6 - 20,
        w * 0.8,
        -h * 0.6 - 64 + fl,
        w,
        -h * 0.6,
      );
      g.restore();
    });
    rect(g, th.glow + '3a', 0, hz - 130, W, 130);
    tile(tp * 0.5, 280, W, 280, (x, i) => {
      const broken = hash(i, 4) < 0.4;
      rect(g, th.mid, x - 140, hz - 150, broken ? 150 : 280, 150);
      arch(g, th.sky[1], x, hz, 200, 118);
      rect(g, th.near, x - 140, hz - 158, broken ? 150 : 280, 10);
      if (broken)
        for (let a = 0; a < 4; a++) {
          const q = fr((m ? t * 0.55 : 0.4) + a * 0.25 + hash(i, 5));
          g.save();
          g.translate(x + 30 + a * 28, hz - 150 + q * q * 190);
          g.rotate(q * 3 * (a % 2 ? 1 : -1));
          rect(g, th.mid, -14, -10, 28, 20);
          g.restore();
        }
    });
    tile(tp * 2.2, 620, W, 300, (x, i) => {
      g.save();
      g.translate(x, hz + 10);
      g.rotate(-0.16 - hash(i, 6) * 0.3);
      rect(g, th.near, -6, -250, 12, 250);
      rect(g, th.near, -40, -236, 80, 7);
      g.restore();
      lamp(g, x - 60, hz - 220, 20, th.glow);
    });
    flecks(f, 34, th.trim, 2.6, 1.3, 70);
    streaks(f, 12, '#ffe7b055', 3.4);
  },
  // 11 Daybreak: the sun climbs over a quiet sea, a ruined abbey and wheeling birds.
  (f) => {
    const { g, W, Y, hz, tp, t, m, th, s } = f;
    const sx = W * 0.62,
      sy = Y * (0.86 - 0.34 * Math.min(1, s.sec / 50)),
      R = 150;
    g.save();
    g.translate(sx, sy);
    g.rotate((m ? t : 4) * 0.05);
    for (let i = 0; i < 12; i++) {
      g.rotate(tau / 12);
      poly(g, i % 2 ? '#fff1ce20' : '#fff1ce10', 0, 0, -70, -900, 70, -900);
    }
    g.restore();
    disc(g, sx, sy, R * 1.35, '#fff1ce33');
    disc(g, sx, sy, R, '#fff6dc');
    tile(tp * 0.03, 380, W, 300, (x, i) => {
      const y = 130 + hash(i, 1) * 120,
        w = 150 + hash(i, 2) * 120;
      rect(g, '#fff1ce44', x, y, w, 12);
      rect(g, '#fff1ce33', x + 30, y - 10, w * 0.6, 10);
      rect(g, '#ffb0902e', x - 40, y + 12, w * 1.1, 8);
    });
    const sea = hz - 54;
    tile(tp * 0.05, 1300, W, 500, (x) => {
      poly(g, th.far, x - 330, sea + 4, x - 160, sea - 44, x + 60, sea - 60, x + 330, sea + 4);
      spire(g, th.far, '#fff1ceaa', x - 40, sea - 40, 17, 130);
      rect(g, th.far, x - 20, sea - 132, 130, 90);
      for (let a = 0; a < 3; a++) arch(g, th.sky[1], x + 12 + a * 34, sea - 56, 20, 62);
      poly(g, th.far, x + 106, sea - 132, x + 118, sea - 176, x + 124, sea - 132);
      rect(g, th.far, x + 228, sea - 150, 14, 110);
      lamp(g, x + 235, sea - 156, 20, th.glow);
    });
    rect(g, th.mid, 0, sea, W, hz - sea + 30);
    rect(g, '#fff1ce55', 0, sea, W, 2);
    for (let i = 0; i < 16; i++) {
      const q = hash(i, 3),
        w = 20 + q * 150 * hash(i, 4);
      rect(
        g,
        '#fff6dc99',
        sx - w / 2 + (hash(i, 5) - 0.5) * 120 * q + (m ? Math.sin(t * 1.2 + i) * 8 : 0),
        sea + 6 + q * 46,
        w,
        2,
      );
    }
    for (let i = 0; i < 7; i++) {
      const x = fr(hash(i, 6) + (m ? t * 0.012 : 0) - (tp / W) * 0.1) * (W + 60) - 30,
        y = 140 + hash(i, 7) * 110,
        a = m ? Math.sin(t * 5 + i * 2) * 7 : 3;
      line(g, th.near, 2.5, x - 13, y - a, x, y, x + 13, y - a);
    }
    tile(tp * 0.62, 280, W, 100, (x, i) => {
      rect(g, th.near, x - 2, hz - 120, 4, 120);
      const a = m ? Math.sin(t * 3 + i) * 7 : 0;
      poly(g, i % 2 ? '#ff7d6a' : ivory, x + 2, hz - 118, x + 62, hz - 106 + a, x + 2, hz - 90);
      for (let k = 0; k < 5; k++)
        line(g, th.near, 2, x + 60 + k * 26, hz, x + 66 + k * 26 + a * 0.5, hz - 22 - hash(i * 5 + k, 8) * 18);
    });
  },
];

function inGap(tr: Track, x: number, pad = 0) {
  for (const sp of tr.spans) if (x > sp.x0 - pad && x < sp.x1 + pad) return true;
  return false;
}
/** Details set into the walking surface, pinned to the world so they slide past with it. */
function decor(f: F, tr: Track) {
  const { g, W, th, s, t, m } = f;
  const piece = s.stage.theme;
  tile(tr.travel * W, 96, W, 100, (x, i) => {
    const q = (x + 48) / W;
    if (inGap(tr, q, 0.045)) return;
    const y = tr.solid(q),
      y1 = tr.solid(q + 60 / W);
    if (piece === 'bellyard') {
      for (let a = 0; a < 3; a++) disc(g, x + 10 + a * 30, y + 22 + (a % 2) * 12, 9, '#ffffff10');
      if (i % 3 === 0) poly(g, th.near, x + 40, y, x + 44, y - 14, x + 48, y, x + 52, y - 10, x + 56, y);
    } else if (piece === 'rooftops') {
      rect(g, '#00000030', x + 46, y + 10, 3, 60);
      disc(g, x + 48, y + 22, 4, th.trim);
      if (i % 2) lamp(g, x + 48, y + 2, 9, th.trim);
    } else if (piece === 'market') {
      for (let a = 0; a < 3; a++) disc(g, x + 16 + a * 32, y + 14 + ((y1 - y) * a) / 2, 13, th.trim + '66', 2);
      rect(g, '#c9213f', x + 6, y + 34 + (y1 - y) / 2, 84, 5);
    } else if (piece === 'procession') {
      rect(g, th.ground, x + 26, (y + y1) / 2 - 15, 44, 20);
      rect(g, th.trim + '88', x + 26, (y + y1) / 2 - 15, 44, 3);
      line(g, '#ffffff14', 2, x + 4, y + 34, x + 92, y + 34 + (y1 - y));
    } else if (piece === 'mirror') {
      poly(g, '#ffffff1c', x + 20, y + 8, x + 62, y1 + 8, x + 8, y + 150, x - 34, y + 150);
      line(g, th.trim + '70', 1.5, x + 62, y1 + 8, x + 8, y + 150);
    } else if (piece === 'foundry') {
      const hot = 0.5 + (m ? Math.sin(t * 3 + i) * 0.3 : 0);
      g.globalAlpha = hot;
      line(g, th.glow, 3, x + 30, y + 12, x + 44, y + 34, x + 34, y + 58, x + 52, y + 90);
      g.globalAlpha = 1;
      disc(g, x + 78, y + 18, 4, th.trim);
    } else if (piece === 'censer') {
      rect(g, th.trim + '70', x, y + 10, 62, 3);
      rect(g, '#7d1438', x, y + 13, 96, 9);
      rect(g, th.trim + '40', x + 30, y + 30, 66, 2);
    } else if (piece === 'archbishop') {
      poly(g, th.trim + 'aa', x + 20, y + 12, x + 76, y1 + 12, x + 48, y + 46);
      disc(g, x + 48, y + 20, 4, '#0f0616');
    } else if (piece === 'nave') {
      line(g, '#00000055', 2, x + 4, y + 20, x + 92, y1 + 20);
      line(g, th.glow + 'aa', 2, x + 20, y + 12, x + 30, y + 36, x + 22, y + 60);
      rect(g, '#00000040', x + 60, y + 24, 3, 22);
    } else if (piece === 'escape') {
      for (let a = 0; a < 4; a++)
        line(
          g,
          th.trim + 'aa',
          2,
          x + 14 + a * 22,
          y + ((y1 - y) * a) / 3,
          x + 18 + a * 22 + (m ? Math.sin(t * 2 + i + a) * 3 : 0),
          y - 13 + ((y1 - y) * a) / 3,
        );
      disc(g, x + 70, y + 24, 5, '#ffffff1c');
    }
  });
}

function ground(f: F, tr: Track) {
  const { g, W, H, th, s, t, m, hz, tp } = f;
  const piece = s.stage.theme,
    train = piece === 'kennel',
    raft = piece === 'ferry';
  // What a chasm falls away to.
  const base = tr.low + 10;
  if (train) {
    rect(g, th.near, 0, base + 30, W, H - base);
    rect(g, th.trim + 'aa', 0, base + 30, W, 3);
    tile(tp * 2.8, 54, W, 60, (x) => rect(g, '#00000055', x, base + 36, 16, 12));
    rect(g, '#1d2c4a', 0, base - 8, W, 10);
  } else if (raft) {
    const wy = tr.low - 8;
    rect(g, th.mid, 0, wy, W, H - wy);
    rect(g, th.sky[2] + '66', 0, wy, W, 2);
    tile(tp * 1.3, 86, W, 90, (x, i) =>
      rect(g, th.sky[2] + '55', x + (m ? Math.sin(t + i) * 6 : 0), wy + 8 + hash(i, 1) * 60, 24 + hash(i, 2) * 44, 2),
    );
  } else {
    const grad = g.createLinearGradient(0, hz - 30, 0, Math.min(H, hz + 190));
    grad.addColorStop(0, th.sky[0]);
    grad.addColorStop(1, th.glow);
    g.fillStyle = grad;
    g.fillRect(0, hz - 30, W, H - hz + 30);
  }
  for (const sp of tr.spans) {
    if (sp.x1 < 0 || sp.x0 > 1 || train) continue;
    const x = sp.x0 * W,
      w = (sp.x1 - sp.x0) * W,
      y = Math.min(sp.y0, sp.y1);
    rect(g, th.glow + '26', x, y, w, H - y);
    for (let i = 0; i < 4; i++) {
      const q = fr((m ? t * 0.7 : 0.3) + i * 0.25);
      rect(g, th.trim, x + hash(i, 21) * w, f.Y + 120 - q * 170, 3, 6);
    }
  }
  // The built stretches between chasms.
  const lo = -0.04,
    hi = 1.04;
  let a = lo;
  const segs: Array<[number, number]> = [];
  for (const sp of tr.spans) {
    if (sp.x1 <= a) continue;
    if (sp.x0 >= hi) break;
    if (sp.x0 > a) segs.push([a, sp.x0]);
    a = sp.x1;
  }
  if (a < hi) segs.push([a, hi]);
  for (const [x0, x1] of segs) {
    const n = Math.max(1, Math.ceil(((x1 - x0) * W) / 14));
    const pts: number[] = [];
    for (let j = 0; j <= n; j++) {
      const x = x0 + ((x1 - x0) * j) / n;
      pts.push(x * W, tr.solid(x));
    }
    const L = x0 * W,
      R = x1 * W;
    if (train) {
      const y = pts[1],
        wheel = base + 22;
      rect(g, '#1d2c4a', L + 6, y + 6, R - L - 12, wheel - 18 - y);
      rect(g, th.ground, L + 6, y + 44, R - L - 12, wheel - 56 - y > 0 ? wheel - 56 - y : 0);
      rect(g, th.trim + '99', L + 6, wheel - 22, R - L - 12, 3);
      for (let wx = L + 34, k = 0; wx < R - 52; wx += 62, k++) {
        rect(g, '#050a18', wx, y + 16, 40, 22);
        const blink = m && fr(t * 0.3 + hash(k, Math.round(L + tp))) > 0.92;
        if (!blink && k % 3 !== 1) for (const e of [11, 27]) disc(g, wx + e, y + 27, 3.4, k % 2 ? th.glow : gold);
        for (let b = 1; b < 4; b++) rect(g, '#1d2c4a', wx + b * 10 - 1, y + 16, 2, 22);
      }
      rect(g, th.near, L - 2, y, R - L + 4, 8);
      rect(g, th.trim, L - 2, y, R - L + 4, 3);
      for (let wx = L + 44; wx < R - 20; wx += 108) {
        disc(g, wx, wheel, 15, th.near);
        disc(g, wx, wheel, 15, th.trim + '88', 2);
        const an = (m ? t * 9 : 1) + wx * 0.01;
        line(
          g,
          th.trim + '88',
          2,
          wx - Math.cos(an) * 13,
          wheel - Math.sin(an) * 13,
          wx + Math.cos(an) * 13,
          wheel + Math.sin(an) * 13,
        );
      }
      rect(g, th.near, R - 6, wheel - 34, 60, 6);
    } else if (raft) {
      const bone = th.ground;
      tile(tp, 74, W, 80, (x, i) => {
        const q = (x + 20) / W;
        if (q < x0 + 0.02 || q > x1 - 0.03) return;
        const y = tr.solid(q);
        curve(g, '#cfe9dc', 6, x + 20, y + 6, x + 4, y - 30, x + 30, y - 52);
        if (i % 4 === 0) {
          rect(g, th.near, x + 54, y - 64, 4, 66);
          lamp(g, x + 56, y - 66, 13 + (m ? Math.sin(t * 5 + i) * 2 : 0), th.glow);
        }
      });
      g.fillStyle = bone;
      g.beginPath();
      g.moveTo(pts[0], pts[1]);
      for (let j = 2; j < pts.length; j += 2) g.lineTo(pts[j], pts[j + 1]);
      for (let j = pts.length - 2; j >= 0; j -= 2)
        g.lineTo(pts[j] + (j ? (j === pts.length - 2 ? -10 : 0) : 10), pts[j + 1] + 26);
      g.fill();
      g.save();
      g.translate(0, 13);
      line(g, '#8fae9f', 3, ...pts);
      g.restore();
      line(g, ink, 3, ...pts);
      tile(tp, 46, W, 50, (x) => {
        const q = x / W;
        if (q > x0 + 0.01 && q < x1 - 0.01) rect(g, '#8fae9f', x, tr.solid(q) + 3, 3, 20);
      });
    } else {
      g.fillStyle = th.ground;
      g.beginPath();
      g.moveTo(L, H);
      for (let j = 0; j < pts.length; j += 2) g.lineTo(pts[j], pts[j + 1]);
      g.lineTo(R, H);
      g.fill();
      if (piece === 'mirror') {
        g.save();
        g.translate(0, 5);
        line(g, th.trim + '40', 10, ...pts);
        g.restore();
      }
      g.save();
      g.translate(0, 9);
      line(g, (piece === 'foundry' || piece === 'nave' ? th.glow : '#a92a4a') + 'cc', 5, ...pts);
      g.restore();
      line(g, th.trim, 4, ...pts);
      // lit faces of the chasm walls
      if (x0 > lo) rect(g, th.glow + '66', L, pts[1], 4, 150);
      if (x1 < hi) rect(g, th.glow + '66', R - 4, pts[pts.length - 1], 4, 150);
    }
  }
  if (!train && !raft) decor(f, tr);
}

export function world(g: G, s: State, l: Layout, motion: number, track: Track) {
  const { W, H } = l;
  const room = look(s);
  const th = themes[room];
  const m = motion ? 1 : 0;
  const hz = track.low + 6;
  const f: F = {
    g,
    s,
    th,
    W,
    H,
    Y: l.ground,
    hz,
    tp: track.travel * W,
    t: s.t,
    m,
    hot: s.cue.kind === 'push',
    prog: pieceProgress(s as Parameters<typeof pieceProgress>[0]),
  };
  const grad = g.createLinearGradient(0, 0, 0, hz);
  grad.addColorStop(0, th.sky[0]);
  grad.addColorStop(0.66, th.sky[1]);
  grad.addColorStop(1, th.sky[2]);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  if (outdoor(s.stage.theme)) {
    const near = rideProgress(s);
    deadGod(g, godBox(W, hz, 100, near), th.far, districtTint(s), near);
  }
  back[room](f);
  if (f.hot) {
    // A finish push floods the horizon with the room's glow.
    g.globalAlpha = 0.16 + (m ? Math.sin(s.t * 6) * 0.06 : 0);
    rect(g, th.glow, 0, hz - 170, W, 170);
    g.globalAlpha = 1;
    streaks(f, 8, th.trim + '66', 2.6);
  }
  ground(f, track);
  // The way in from the last piece: remember its colors so its wall is what breaks.
  if (s.stage.index !== seen.index) {
    seen.prev = seen.index >= 0 ? seen.th : th;
    seen.index = s.stage.index;
  }
  seen.th = th;
  if (s.stage.index > 0 && s.sec < CRASH_S) {
    const p = seen.prev;
    crash(g, crashKind(s.stage.theme), s.sec, W, H, 100, track.floor, { wall: p.near, edge: p.trim, glow: p.glow }, m);
  }
}
const seen: { index: number; th: Theme; prev: Theme } = { index: -1, th: themes[0], prev: themes[0] };
