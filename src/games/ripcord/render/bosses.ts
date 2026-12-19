// Ripcord bosses: the Archbishop and the district elites. Procedural Canvas 2D in the cast's
// style (thick ink outlines, flat lacquer fills, one gloss stroke per big shape). Moved out of
// cast.ts so boss work does not collide with the hero; cast.ts re-exports `bishop`.
import type { Soul } from '../sim/wheel';
import type { State } from '../sim/game';
import { colors, gold, ink, red, rune } from './art';

type G = CanvasRenderingContext2D;
type Tint = (c: string) => string;
const tau = Math.PI * 2;
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const OL = 4; // base outline width in figure units

// ---------- primitives ----------
function path(g: G, xy: ArrayLike<number>, close = true) {
  g.beginPath();
  g.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
  if (close) g.closePath();
}
/** Closed curve through the midpoints of the given control points (rounded blob). */
function curve(g: G, xy: ArrayLike<number>) {
  const n = xy.length;
  g.beginPath();
  g.moveTo((xy[n - 2] + xy[0]) / 2, (xy[n - 1] + xy[1]) / 2);
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    g.quadraticCurveTo(xy[i], xy[i + 1], (xy[i] + xy[j]) / 2, (xy[i + 1] + xy[j + 1]) / 2);
  }
  g.closePath();
}
function paint(g: G, fill: string, w = OL) {
  g.fillStyle = fill;
  g.fill();
  if (w) {
    g.lineWidth = w;
    g.strokeStyle = ink;
    g.stroke();
  }
}
function shape(g: G, fill: string, w: number, ...xy: number[]) {
  path(g, xy);
  paint(g, fill, w);
}
function blob(g: G, fill: string, w: number, ...xy: number[]) {
  curve(g, xy);
  paint(g, fill, w);
}
/** Round-capped limb: ink underlay then colour core. */
function limb(g: G, fill: string, w: number, ...xy: number[]) {
  path(g, xy, false);
  g.strokeStyle = ink;
  g.lineWidth = w + OL * 2;
  g.stroke();
  g.strokeStyle = fill;
  g.lineWidth = w;
  g.stroke();
}
function stroke(g: G, c: string, w: number, ...xy: number[]) {
  path(g, xy, false);
  g.strokeStyle = c;
  g.lineWidth = w;
  g.stroke();
}
function oval(g: G, x: number, y: number, rx: number, ry: number, fill: string, w = OL, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, tau);
  paint(g, fill, w);
}
function dot(g: G, x: number, y: number, r: number, c: string) {
  g.beginPath();
  g.arc(x, y, r, 0, tau);
  g.fillStyle = c;
  g.fill();
}
/** Lacquer highlight: a short white arc hugging the upper-left of a form. */
function gloss(g: G, x: number, y: number, r: number, a0 = 3.5, a1 = 4.6, w = 3, alpha = 0.55) {
  g.beginPath();
  g.arc(x, y, r, a0, a1);
  g.strokeStyle = `rgba(255,248,230,${alpha})`;
  g.lineWidth = w;
  g.stroke();
}
/** Two-bone IK: knee/elbow for a joint at (ax, ay) reaching (bx, by). bend +1 bends toward +x. */
function joint(ax: number, ay: number, bx: number, by: number, l1: number, l2: number, bend: number) {
  const dx = bx - ax,
    dy = by - ay,
    d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01) || 0.01;
  const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const a = Math.atan2(dy, dx) - bend * Math.acos(c);
  return [ax + Math.cos(a) * l1, ay + Math.sin(a) * l1];
}
function begin(g: G, x: number, y: number, k: number, flip = false) {
  g.save();
  g.translate(x, y);
  g.scale(flip ? -k : k, k);
  g.lineJoin = 'round';
  g.lineCap = 'round';
}


// ---------- the Archbishop ----------
/**
 * The mechanical gothic Archbishop, ~300 tall at k = 1, facing the hero.
 * Gold armor plates around the waist fall away as `s.armor` drops.
 */
export function bishop(g: G, x: number, y: number, s: State, k: number, motion = 1) {
  const fx = s.fx;
  let flash = 0;
  for (let i = fx.length - 1; i >= 0 && i >= fx.length - 6; i--) {
    const d = s.t - fx[i].at;
    if (motion && fx[i].kind === 'boss' && d >= 0 && d < 0.14) flash = Math.max(flash, 1 - d / 0.14);
  }
  const f: Tint = (c) => (flash > 0.4 ? '#fff6e6' : c);
  const ph = s.t * 2.2;
  begin(g, x, y, k * 0.77, true); // authored ~390 tall, drawn ~300
  g.translate(-flash * 8, 0);
  const robe = '#5b1532',
    trim = gold,
    iron = '#2d2538';
  const rise = Math.sin(ph) * 5;

  // organ pipes fanning behind, puffing steam
  for (let i = 0; i < 5; i++) {
    const a = -0.9 + i * 0.22,
      L = 120 + (i % 2) * 30;
    g.save();
    g.translate(-30, -170 + rise);
    g.rotate(a - 0.5);
    shape(g, f('#a77a3c'), OL, -7, 0, 7, 0, 7, -L, -7, -L);
    shape(g, f('#d9a85a'), 3, -10, -L, 10, -L, 10, -L - 8, -10, -L - 8);
    stroke(g, 'rgba(255,248,230,0.5)', 2.5, -3, -10, -3, -L + 8);
    const puff = (s.t * 0.9 + i * 0.37) % 1;
    g.globalAlpha *= 0.5 * (1 - puff);
    dot(g, 0, -L - 14 - puff * 30, 7 + puff * 10, '#efe6f2');
    g.globalAlpha /= 0.5 * (1 - puff) || 1;
    g.restore();
  }

  // six clockwork spider legs, three behind, three in front
  const leg = (j: number, col: string) => {
    const p = ph * 1.3 + j * 1.05,
      base = (j - 2.5) * 26,
      fxp = (j - 2.5) * 46 + Math.sin(p) * 16,
      lift = Math.max(0, -Math.cos(p)) * 16;
    const [kx, ky] = [base * 1.5, -170 - lift * 0.5 + rise];
    limb(g, f(col), 12, base, -100 + rise, kx, ky, fxp, -lift);
    oval(g, kx, ky, 7, 7, f(trim), 3);
    shape(g, f(ink), 0, fxp - 6, -lift - 8, fxp + 6, -lift - 8, fxp, -lift + 2);
  };
  for (let j = 0; j < 6; j += 2) leg(j, '#3a3046');
  g.translate(0, rise);

  // crozier in the far hand
  g.save();
  g.translate(-58, -160);
  g.rotate(-0.12 + Math.sin(ph * 0.5) * 0.05);
  limb(g, f(trim), 7, 0, 70, 0, -120);
  g.beginPath();
  g.arc(16, -120, 16, Math.PI, Math.PI * 2.6);
  g.lineWidth = 7 + OL * 2;
  g.strokeStyle = ink;
  g.stroke();
  g.lineWidth = 7;
  g.strokeStyle = f(trim);
  g.stroke();
  rune(g, 'Bell', 22, -106, 9, f(red));
  g.restore();

  // robe skirt and body
  shape(g, f(robe), OL, -70, -96, 70, -96, 54, -200, -54, -200);
  stroke(g, f(trim), 5, -66, -102, 66, -102);
  for (let i = -2; i <= 2; i++) stroke(g, ink, 3, i * 22, -110, i * 18, -190);
  // armor plates around the waist
  const plates = Math.ceil(6 * clamp(s.armor));
  for (let i = 0; i < 6; i++) {
    const px = (i - 2.5) * 22;
    if (i < plates) {
      shape(g, f(trim), OL, px - 10, -128, px + 10, -128, px + 8, -102, px, -94, px - 8, -102);
      stroke(g, 'rgba(255,255,255,0.6)', 2.5, px - 5, -122, px - 4, -106);
    } else dot(g, px, -116, 3, '#2a1018');
  }
  // chest: rose-window gear
  oval(g, 0, -192, 46, 46, f(iron), OL);
  g.save();
  g.translate(0, -192);
  g.rotate(s.t * 0.6);
  const souls: Soul[] = ['Wolf', 'Blood', 'Storm', 'Bell'];
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * tau,
      a1 = a0 + tau / 8 - 0.08;
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, 38, a0, a1);
    g.closePath();
    paint(g, f(colors[souls[i % 4]]), 3);
  }
  oval(g, 0, 0, 12, 12, f(trim), 3);
  g.restore();
  gloss(g, 0, -192, 40, 3.5, 4.5, 4, 0.55);
  // shoulders / cope
  shape(g, f('#7a1e42'), OL, -74, -206, -40, -240, 40, -240, 74, -206, 52, -196, -52, -196);
  stroke(g, f(trim), 5, -66, -210, -36, -234, 36, -234, 66, -210);

  // near arm raising a censer
  const sway = Math.sin(ph * 0.8) * 0.4;
  limb(g, f(robe), 16, 46, -220, 82, -200, 96, -230);
  g.save();
  g.translate(96, -234);
  g.rotate(sway);
  stroke(g, ink, 3, 0, 0, 0, 48);
  blob(g, f(trim), OL, -12, 56, 0, 42, 12, 56, 0, 70);
  dot(g, 0, 56, 3.5, '#ff7a3a');
  g.restore();

  // porcelain mask, too-wide grin, monocle, glowing eyes
  blob(g, f('#f4ead8'), OL, -26, -250, -24, -282, 0, -294, 28, -282, 30, -252, 0, -238);
  oval(g, -9, -270, 6, 4.5, ink, 0);
  oval(g, 13, -270, 7, 5, ink, 0);
  dot(g, -9, -270, 2.5, f(red));
  dot(g, 13, -270, 2.8, f(red));
  g.beginPath();
  g.arc(13, -270, 10, 0, tau);
  g.lineWidth = 2.5;
  g.strokeStyle = f(trim);
  g.stroke();
  stroke(g, f(trim), 1.5, 22, -265, 26, -248);
  // grin with teeth
  g.beginPath();
  g.moveTo(-20, -256);
  g.quadraticCurveTo(2, -238 + Math.sin(ph * 2) * 2, 26, -258);
  g.quadraticCurveTo(2, -250, -20, -256);
  paint(g, ink, 2);
  for (let i = 0; i < 6; i++) stroke(g, '#ffffff', 2, -14 + i * 7, -254, -14 + i * 7, -250);
  stroke(g, ink, 2, 18, -285, 10, -276, 14, -272); // crack
  gloss(g, -6, -268, 20, 3.6, 4.6, 4, 0.7);
  // cathedral mitre with spires
  shape(g, f('#8a1c3e'), OL, -28, -288, 30, -288, 22, -330, 2, -372, -20, -330);
  stroke(g, f(trim), 4, -26, -292, 28, -292);
  stroke(g, f(trim), 3, 2, -292, 2, -362);
  stroke(g, f(trim), 3, -10, -328, 14, -328);
  for (const sx of [-24, 26]) shape(g, f(iron), 3, sx - 5, -288, sx + 5, -288, sx, -316);
  stroke(g, ink, 5, 2, -372, 2, -392);
  stroke(g, ink, 5, -6, -384, 10, -384);
  dot(g, 2, -394, 3, f(red));

  // near legs on top
  g.translate(0, -rise);
  for (let j = 1; j < 6; j += 2) leg(j, '#4a3e58');
  g.restore();
}
