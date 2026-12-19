// Ripcord cast: the bone-hood executioner, five foes and the Archbishop.
// Procedural Canvas 2D only. Every figure is authored facing +x around its
// foot point (0, 0), y up is negative. Thick ink outlines, flat lacquer fills,
// one cheap gloss stroke per big shape. No gradients, no shadows, no filters.
import type { Soul } from '../sim/wheel';
import type { State } from '../sim/game';
import { colors, gold, ink, ivory, red, rune } from './art';

type G = CanvasRenderingContext2D;
type Foe = State['enemies'][number];
const tau = Math.PI * 2;
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (k: number) => k * k * (3 - 2 * k);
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

// ---------- the executioner ----------
const swingKinds = new Set(['slash', 'rip', 'shadow']);
const SWING = 0.32;
/** Progress 0..1 through the newest swing, or -1 when resting. */
function swing(s: State) {
  const fx = s.fx;

  for (let i = fx.length - 1; i >= 0 && i >= fx.length - 8; i--) {
    const f = fx[i];
    if (!swingKinds.has(f.kind)) continue;
    const a = (s.t - f.at) / SWING;
    if (a >= 0 && a < 1) return a;
  }
  return -1;
}
/** Sword angle (radians from +x, y down) through rest, wind-up, strike and recovery. */
function swordAngle(a: number, rest: number) {
  const up = -2.35,
    hit = 0.14; // keeps the tip above the floor at full reach
  if (a < 0) return rest;
  if (a < 0.2) return mix(rest - tau, up, ease(a / 0.2));
  if (a < 0.42) return mix(up, hit, ease((a - 0.2) / 0.22) ** 0.7);
  // recover up and over the shoulder, never through the floor
  return mix(hit, rest - tau, ease((a - 0.42) / 0.58));
}

function halo(g: G, s: State, r: number, angle: number, wheel: Soul[]) {
  // Outer cog, built as one even-odd path: 24 teeth around a pierced ring.
  g.save();
  g.rotate(angle);
  g.beginPath();
  const teeth = 24;
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * tau,
      a1 = a0 + (0.45 / teeth) * tau,
      a2 = a0 + (0.6 / teeth) * tau,
      a3 = a0 + (1 / teeth) * tau;
    const R = r + 9;
    if (!i) g.moveTo(Math.cos(a0) * r, Math.sin(a0) * r);
    g.lineTo(Math.cos(a0 + 0.02) * R, Math.sin(a0 + 0.02) * R);
    g.lineTo(Math.cos(a1) * R, Math.sin(a1) * R);
    g.lineTo(Math.cos(a2) * r, Math.sin(a2) * r);
    g.lineTo(Math.cos(a3) * r, Math.sin(a3) * r);
  }
  g.closePath();
  g.moveTo(r - 13, 0);
  g.arc(0, 0, r - 13, 0, -tau, true);
  g.fillStyle = gold;
  g.fill('evenodd');
  g.lineWidth = OL;
  g.strokeStyle = ink;
  g.stroke();
  // spokes and the currently weighted soul chambers
  const n = wheel.length;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * tau;
    const cx = Math.cos(a) * (r - 6),
      cy = Math.sin(a) * (r - 6);
    stroke(g, ink, 5, Math.cos(a) * 18, Math.sin(a) * 18, cx * 0.82, cy * 0.82);
    oval(g, cx, cy, 12.5, 12.5, '#2a1834', 3.5);
    const soul = wheel[i];
    if (soul) {
      g.save();
      g.translate(cx, cy);
      g.rotate(-angle); // runes stay upright
      rune(g, soul, 0, 0, 8.5, colors[soul]);
      g.restore();
    } else dot(g, cx, cy, 3, '#6b4a62');
  }
  g.restore();
  // counter-rotating inner ratchet with escapement ticks
  g.save();
  g.rotate(-angle * 1.7);
  oval(g, 0, 0, 19, 19, '#7a4a3a', 3.5);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * tau;
    stroke(g, ink, 3, Math.cos(a) * 9, Math.sin(a) * 9, Math.cos(a) * 17, Math.sin(a) * 17);
  }
  oval(g, 0, 0, 6, 6, gold, 3);
  g.restore();
  gloss(g, 0, 0, r + 3, 3.6, 4.5, 3, 0.65);
  // tiny hot rivet lights pulse with the crank
  const pulse = 0.5 + 0.5 * Math.sin(s.rev * tau * 2);
  g.globalAlpha *= 0.4 + 0.6 * pulse;
  dot(g, 0, -r - 14, 3.5, red);
  g.globalAlpha /= 0.4 + 0.6 * pulse;
}

/**
 * The bone-hood executioner. (x, y) is the foot point, `jump` the leap height
 * already folded into y. `shade` draws the Afterimage: one dark tone, no halo,
 * a longer blade.
 */
export function hero(g: G, s: State, x: number, y: number, scale: number, shade = false, jump = 0) {
  const r = shade ? 1 : s.cue.moving ? clamp(s.cue.rpm / 45) : 0;
  const ph = s.rev * tau;
  const air = clamp(jump / 55);
  const a = swing(s);
  const C = shade
    ? { bone: '#3b2348', cloth: '#22142e', coat: '#2a1838', boot: '#1d1128', gold: '#4a2c4e', scarf: '#7b1e3e', eye: red }
    : { bone: ivory, cloth: '#3a2142', coat: '#4c2647', boot: '#2a1a33', gold, scarf: red, eye: '#ff3054' };
  begin(g, x, y, scale);
  const breath = Math.sin(s.t * 2.3) * (1 - r);
  const bob = -r * Math.abs(Math.sin(ph)) * 7 + breath * 1.5 - air * 4;
  const lean = r * 0.16 + air * 0.22 + (a >= 0.2 && a < 0.6 ? 0.14 : 0) - (a >= 0 && a < 0.2 ? 0.1 : 0);
  const hipY = -74 + bob + air * 8;

  // feet: run cycle, stance, vault tuck
  const feet: number[][] = [];
  for (let i = 0; i < 2; i++) {
    const p = ph + i * Math.PI;
    let fx = mix(i ? -10 : 14, Math.sin(p) * 36, r);
    let fy = -r * Math.max(0, -Math.cos(p)) * 26;
    if (a >= 0.2 && a < 0.7) fx += i ? -14 : 18; // lunge stance
    fx = mix(fx, i ? -20 : 22, air);
    fy = mix(fy, i ? -30 : -44, air);
    feet.push([fx, fy]);
  }
  const hipX = 0;
  const leg = (i: number, col: string) => {
    const [fx, fy] = feet[i];
    const [kx, ky] = joint(hipX + (i ? -6 : 6), hipY, fx, fy, 40, 40, 1);
    limb(g, col, 15, hipX + (i ? -6 : 6), hipY, kx, ky, fx, fy - 4);
    // boot: heavy toe with an iron cap
    shape(g, C.boot, OL, fx - 9, fy - 12, fx + 10, fy - 10, fx + 20, fy - 2, fx + 19, fy + 1, fx - 10, fy + 1);
    if (!shade) stroke(g, C.gold, 2.5, fx + 12, fy - 7, fx + 18, fy - 1);
  };

  // torso frame
  const sx = Math.sin(lean),
    cx = Math.cos(lean);
  const at = (u: number, v: number): [number, number] => [hipX + u * cx - v * sx, hipY + u * sx + v * cx];
  const [nx, ny] = at(6, -50); // neck
  const [hx, hy] = at(12, -70); // head centre
  const [fsx, fsy] = at(10, -44); // front shoulder
  const [bsx, bsy] = at(-8, -44); // back shoulder

  // halo, far behind
  if (!shade) {
    g.save();
    g.translate(hx - 18, hy - 6 + Math.sin(s.t * 1.7) * 2);
    halo(g, s, 58, s.rev * tau * 0.25, s.wheel);
    g.restore();
  }

  // scarf: long red ribbon trailing behind with lagging waves
  {
    const segs = 7,
      len = 13 + 6 * r + 4 * air;
    const xy: number[] = [nx - 2, ny + 3];
    for (let k = 1; k <= segs; k++) {
      const wave = Math.sin(s.t * 8.5 - k * 0.85) * k * (0.9 + 1.6 * r);
      xy.push(nx - k * len, ny + 3 + k * (2.6 - 2.2 * r) + wave - air * k * 3);
    }
    path(g, xy, false);
    g.strokeStyle = ink;
    g.lineWidth = 15;
    g.stroke();
    g.strokeStyle = C.scarf;
    g.lineWidth = 8;
    g.stroke();
    const ex = xy[xy.length - 2],
      ey = xy[xy.length - 1];
    shape(g, C.scarf, 3, ex + 2, ey - 6, ex - 18, ey - 10, ex - 10, ey, ex - 20, ey + 8, ex + 2, ey + 5);
  }

  // back arm (pumps while running, joins the hilt when swinging)
  const swAng = swordAngle(a, mix(3.15, 3.24, r) + Math.sin(ph * 2) * 0.04 * r + air * 0.8);
  const reach = 34;
  const gx = fsx + Math.cos(swAng) * reach,
    gy = fsy + Math.sin(swAng) * reach;
  const twoHand = a >= 0 && a < 0.75;
  const bh = twoHand
    ? [gx - Math.cos(swAng) * 11, gy - Math.sin(swAng) * 11]
    : [bsx + Math.sin(ph + Math.PI) * 24 * r + 10 * (1 - r), bsy + 34 - air * 22];
  {
    const [ex, ey] = joint(bsx, bsy, bh[0], bh[1], 24, 24, -1);
    limb(g, C.cloth, 11, bsx, bsy, ex, ey, bh[0], bh[1]);
    oval(g, bh[0], bh[1], 6.5, 6.5, C.boot, 3);
  }
  leg(1, C.boot);

  // coat tails flap with a lag (overlapping action)
  {
    const lag = Math.sin(ph - 0.9) * 8 * r + Math.sin(s.t * 3) * 2;
    const [ax, ay] = at(-14, -8),
      [bx, by] = at(16, -6);
    shape(
      g,
      C.coat,
      OL,
      ax,
      ay,
      bx,
      by,
      bx - 6 + lag * 0.4,
      6 + air * -8,
      ax - 30 - 14 * r + lag,
      -4 + air * -18 + lag * 0.5,
    );
    if (!shade) stroke(g, '#7c3a5c', 2.5, ax - 4, ay + 6, ax - 22 - 10 * r + lag, -6 + air * -16);
  }

  // torso: lacquered coat, bone ribs, red sash
  {
    const p: number[] = [];
    for (const [u, v] of [
      [-16, 0],
      [-18, -26],
      [-12, -48],
      [8, -54],
      [22, -40],
      [18, -12],
      [14, 2],
    ])
      p.push(...at(u, v));
    blob(g, C.coat, OL, ...p);
    if (!shade) {
      for (let k = 0; k < 3; k++) {
        const [a1, b1] = at(-2, -40 + k * 9),
          [a2, b2] = at(16, -36 + k * 9);
        stroke(g, ink, 7, a1, b1, a2, b2);
        stroke(g, C.bone, 3.5, a1, b1, a2, b2);
      }
      const [g1, g2] = at(4, -36);
      gloss(g, g1, g2, 16, 3.4, 4.4, 3, 0.4);
    }
    const [s1, s2] = at(-17, -10),
      [s3, s4] = at(18, -12),
      [s5, s6] = at(18, -4),
      [s7, s8] = at(-15, -2);
    shape(g, C.scarf, 3, s1, s2, s3, s4, s5, s6, s7, s8);
    const [bx, by] = at(4, -7);
    oval(g, bx, by, 5, 5, C.gold, 2.5);
  }
  leg(0, shade ? C.boot : '#33203d');

  // bone hood: pointed, ridged, tip flops behind
  {
    const flop = Math.sin(ph - 1.2) * 6 * r + Math.sin(s.t * 2.1) * 1.5 + air * 6;
    g.save();
    g.translate(hx, hy);
    g.rotate(lean * 0.6 + (a >= 0 && a < 0.2 ? -0.12 : 0));
    // mantle of bone plates over the shoulders
    shape(g, C.bone, OL, -26, 18, -8, 4, 22, 8, 26, 22, 4, 30, -18, 30);
    stroke(g, ink, 2.5, -6, 10, -2, 28);
    stroke(g, ink, 2.5, 10, 10, 10, 26);
    // hood shell
    blob(
      g,
      C.bone,
      OL,
      -16,
      16,
      -26,
      -6,
      -24 - flop,
      -30,
      -46 - flop * 1.5,
      -40 + flop * 0.5,
      -6,
      -32,
      18,
      -26,
      26,
      -6,
      24,
      14,
    );
    // dark face opening
    blob(g, ink, 0, 2, 12, 2, -12, 14, -20, 26, -8, 24, 12);
    // eyes: hot red slits with a lacquer glint
    const blink = (s.t * 0.7 + 0.3) % 1 < 0.04 ? 0.25 : 1;
    oval(g, 13, -7, 4.5, 3 * blink, C.eye, 0, -0.25);
    oval(g, 22, -6, 3.2, 2.4 * blink, C.eye, 0, -0.25);
    if (!shade) dot(g, 12, -8.5, 1.3, ivory);
    // bone jaw plate with grinning teeth
    shape(g, C.bone, 3.5, 4, 6, 27, 4, 25, 14, 6, 17);
    for (let t = 0; t < 4; t++) stroke(g, ink, 2, 9 + t * 4.5, 6, 9 + t * 4.5, 13);
    // crest ridge with studs
    stroke(g, ink, 3, -18 - flop * 0.5, -30, 2, -32, 18, -22);
    if (!shade) {
      dot(g, -4, -32, 2.2, C.gold);
      dot(g, 10, -28, 2.2, C.gold);
      gloss(g, -6, -10, 20, 3.5, 4.5, 3.5, 0.6);
    }
    g.restore();
  }

  // chain sword: engine hilt, rack of teeth, molten edge
  {
    const len = shade ? 230 : 162;
    g.save();
    g.translate(gx, gy);
    g.rotate(swAng);
    // smear crescent during the strike (local, never full screen)
    if (a >= 0.2 && a < 0.5) {
      const k = (a - 0.2) / 0.3;
      const from = swordAngle(Math.max(0.2, a - 0.12), 0) - swAng;
      g.save();
      g.globalAlpha *= 0.55 * (1 - k * 0.6);
      g.beginPath();
      g.arc(-reach * 0.2, 0, len + 18, from, 0, false);
      g.arc(-reach * 0.2, 0, len * 0.45, 0, from, true);
      g.closePath();
      g.fillStyle = shade ? '#ff305466' : '#ffe8c8';
      g.fill();
      g.restore();
    }
    // engine housing
    shape(g, C.boot, OL, -16, -9, 26, -12, 30, 12, -14, 10);
    oval(g, 6, 0, 8, 8, C.gold, 3);
    stroke(g, ink, 2.5, 2, -3, 10, 3);
    // blade
    const bw = 12;
    shape(g, shade ? '#3a2a4a' : '#d7cfe0', OL, 28, -bw, len, -bw, len + 26, -bw * 0.2, len, bw, 28, bw);
    if (!shade) {
      stroke(g, '#ffffff', 2.5, 34, -bw + 4, len - 4, -bw + 4);
      stroke(g, '#8a7fa0', 3, 34, 3, len - 6, 3);
    }
    // running chain teeth along the top edge
    g.save();
    g.setLineDash([5, 7]);
    g.lineDashOffset = -s.t * 140 - s.rev * 30;
    stroke(g, ink, 7, 30, -bw - 3, len + 4, -bw - 3);
    stroke(g, shade ? red : gold, 3.5, 30, -bw - 3, len + 4, -bw - 3);
    g.restore();
    stroke(g, red, 3, 30, bw - 2, len - 2, bw - 2);
    g.restore();
  }

  // front arm on top of the hilt
  {
    const [ex, ey] = joint(fsx, fsy, gx, gy, 22, 22, 1);
    limb(g, C.cloth, 12, fsx, fsy, ex, ey, gx, gy);
    oval(g, gx, gy, 7.5, 7.5, C.boot, 3);
    if (!shade) shape(g, C.bone, 3, fsx - 9, fsy - 8, fsx + 10, fsy - 10, fsx + 12, fsy + 4, fsx - 6, fsy + 8);
  }
  g.restore();
}

// ---------- foes ----------
const FLASH = 0.16;

/**
 * One enemy, facing the hero (left). (x, y) is the foot point; for wraiths the
 * parent already lifted y. Hit flashes white with a squash and knock-back.
 */
export function foe(g: G, s: State, e: Foe, x: number, y: number, scale: number, jump = 0, motion = 1) {
  const kind = e.kind;
  const since = e.hit >= 0 ? s.t - e.hit : 99;
  const hit = motion && since >= 0 && since < FLASH ? 1 - since / FLASH : 0;
  const ph = s.t * (kind === 'hound' ? 11 : kind === 'brute' ? 5 : kind === 'wraith' ? 2.4 : 7.5) + e.id * 1.93;
  begin(g, x, y, scale, true);
  g.translate(-hit * 12, 0);
  g.scale(1 + hit * 0.16, 1 - hit * 0.13);
  const f = (c: string) => (hit > 0.35 ? '#fff6e6' : c);
  const air = clamp(jump / 50);
  if (kind === 'hound') hound(g, ph, e.armor, f, air);
  else if (kind === 'knight') knight(g, ph, e.armor, f);
  else if (kind === 'wraith') wraith(g, s, ph, e.armor, f);
  else if (kind === 'brute') brute(g, ph, e.armor, f);
  else monk(g, s, ph, e.armor, f);
  if (e.bleed > s.t) {
    for (let i = 0; i < 3; i++) {
      const k = (s.t * 2.2 + i / 3) % 1;
      dot(g, 4 + i * 7 - 10, -50 + k * 40, 3.5 * (1 - k * 0.6), red);
    }
  }
  g.restore();
}

type Tint = (c: string) => string;

function monk(g: G, s: State, ph: number, armor: boolean, f: Tint) {
  // Hunched censer-swinging acolyte with one bulging eye and a candle on his hood.
  const step = Math.sin(ph),
    bob = -Math.abs(step) * 4;
  for (const k of [-1, 1]) {
    const fx = step * k * 10;
    shape(g, f('#2a1a2e'), OL, fx - 6, -6, fx + 10, -6, fx + 13, 0, fx - 7, 0);
  }
  g.translate(0, bob);
  // censer on a chain, swinging out front
  const sw = Math.sin(ph * 0.5) * 0.8;
  const cx = 26 + Math.sin(sw) * 30,
    cy = -52 + Math.cos(sw) * 30;
  stroke(g, ink, 2.5, 18, -54, cx, cy);
  blob(g, f(gold), 3, cx - 7, cy, cx, cy - 7, cx + 7, cy, cx, cy + 9);
  dot(g, cx, cy - 2, 2, '#ff7a3a');
  // robe
  blob(g, f('#6b1d3c'), OL, -24, -4, -28, -40, -14, -72, 10, -78, 20, -50, 26, -4);
  stroke(g, ink, 2.5, -4, -40, -10, -6);
  if (armor) {
    shape(g, f('#4a4f6a'), OL, -12, -66, 16, -64, 20, -32, -8, -28);
    for (const [px, py] of [
      [-6, -60],
      [12, -58],
      [14, -36],
      [-4, -34],
    ])
      dot(g, px, py, 2.4, f(gold));
    gloss(g, 4, -48, 14, 3.4, 4.3, 3, 0.5);
  }
  // arm holding the chain
  limb(g, f('#6b1d3c'), 9, 4, -60, 14, -52, 19, -54);
  oval(g, 19, -54, 5, 5, f('#d9c3a8'), 3);
  // hood with drooping point, candle on top
  const droop = Math.sin(ph - 1) * 3;
  blob(g, f('#541631'), OL, -18, -64, -22, -86, -14 - droop, -104, 4, -100, 22, -86, 22, -64);
  blob(g, f('#e9d3b2'), OL, 2, -82, 16, -90, 26, -78, 22, -64, 6, -64);
  // bulging eye, pupil looks toward hero, a dangling tongue
  oval(g, 15, -80, 7, 7, f('#fff8e0'), 3);
  dot(g, 18, -79, 3, ink);
  dot(g, 13.5, -82, 1.4, '#ffffff');
  stroke(g, ink, 2.5, 8, -70, 13, -68, 18, -71, 22, -68);
  blob(g, f('#ff6a8a'), 2.5, 15, -69, 19, -69, 19, -63 + Math.sin(ph) * 1.5, 16, -62);
  // candle with wobbling flame
  shape(g, f(ivory), 3, -12 - droop, -104, -6 - droop, -104, -6 - droop, -116, -12 - droop, -116);
  const fl = Math.sin(s.t * 23) * 1.5;
  blob(g, '#ffd060', 2, -9 - droop + fl, -132, -4 - droop, -120, -9 - droop, -116, -14 - droop, -120);
}

function hound(g: G, ph: number, armor: boolean, f: Tint, air: number) {
  // Clockwork bone hound: iron ribcage, piston legs, a jaw that snaps open on each bound.
  const body = '#2e2838',
    bone = '#efe0c2';
  const bound = Math.sin(ph),
    lift = Math.max(0, -Math.cos(ph)) * 6 + air * 10;
  const legs: Array<[number, number, number]> = [
    [-34, 0, 0],
    [-26, 0, 0.6],
    [26, 0, Math.PI],
    [34, 0, Math.PI + 0.6],
  ];
  const draw = (i: number) => {
    const [hx, , off] = legs[i];
    const p = ph + off,
      fx = hx + Math.sin(p) * 18,
      fy = -Math.max(0, -Math.cos(p)) * 14 - air * 16;
    const [kx, ky] = joint(hx, -40 - lift, fx, fy, 24, 24, i < 2 ? -1 : 1);
    limb(g, f(i % 2 ? '#4a4256' : bone), 6, hx, -40 - lift, kx, ky, fx, fy);
    shape(g, f(ink), 0, fx - 4, fy - 4, fx + 8, fy - 2, fx + 8, fy + 1, fx - 4, fy + 1);
  };
  draw(1);
  draw(3);
  g.translate(0, -lift);
  // chain tail
  for (let k = 0; k < 4; k++) {
    const tx = -44 - k * 8,
      ty = -50 - k * 3 + Math.sin(ph * 1.3 - k) * 4;
    oval(g, tx, ty, 4.5, 3.5, f(gold), 2.5);
  }
  // ribcage body
  blob(g, f(body), OL, -44, -50, -30, -64, 10, -62, 34, -58, 40, -40, 6, -34, -38, -36);
  for (let k = 0; k < 4; k++) stroke(g, f(bone), 4, -24 + k * 11, -58, -22 + k * 11 + bound * 2, -38);
  if (armor) {
    shape(g, f('#5c637e'), OL, -34, -62, 26, -64, 20, -74, 8, -84, -6, -72, -20, -84, -30, -70);
    gloss(g, -2, -60, 22, 3.6, 4.4, 3, 0.5);
  }
  // skull head with snapping jaw
  const snap = Math.max(0, Math.sin(ph * 2)) * 0.45;
  g.save();
  g.translate(38, -54);
  g.rotate(-0.1 + bound * 0.08);
  g.save();
  g.rotate(snap);
  shape(g, f(bone), OL, 0, 4, 34, 6, 30, 12, 2, 12);
  for (let t = 0; t < 4; t++) shape(g, f('#ffffff'), 1.5, 8 + t * 6, 5, 11 + t * 6, 5, 9.5 + t * 6, 1);
  g.restore();
  blob(g, f(bone), OL, -8, 2, -6, -16, 12, -20, 38, -8, 38, 4, 10, 8);
  dot(g, 12, -8, 4.5, ink);
  dot(g, 13, -8, 2.2, f(red));
  shape(g, f(body), 3, -4, -14, -12, -28, 4, -18);
  for (let t = 0; t < 4; t++) shape(g, f('#ffffff'), 1.5, 14 + t * 6, 3, 17 + t * 6, 3, 15.5 + t * 6, 8);
  gloss(g, 8, -4, 12, 3.6, 4.6, 2.5, 0.6);
  g.restore();
  g.translate(0, lift);
  draw(0);
  draw(2);
}

function knight(g: G, ph: number, armor: boolean, f: Tint) {
  // Tin-can templar: tiny legs, vast pauldrons, a slit helm with a flopping plume.
  const steel = '#6d7591',
    dark = '#3f4560';
  const step = Math.sin(ph * 0.7),
    bob = -Math.abs(step) * 3;
  for (const k of [-1, 1]) {
    const fx = step * k * 9 + k * 4;
    limb(g, f(dark), 10, k * 6, -34 + bob, fx, -6);
    shape(g, f(steel), OL, fx - 8, -10, fx + 12, -8, fx + 14, 0, fx - 8, 0);
  }
  g.translate(0, bob);
  // mace arm behind
  const swing = Math.sin(ph * 0.35) * 0.5;
  g.save();
  g.translate(-10, -76);
  g.rotate(-0.6 + swing);
  limb(g, f(dark), 10, 0, 0, -6, 28);
  stroke(g, ink, 6, -6, 28, -10, 52);
  oval(g, -10, 56, 9, 9, f(steel), OL);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * tau;
    shape(
      g,
      f(steel),
      2.5,
      -10 + Math.cos(a) * 8,
      56 + Math.sin(a) * 8,
      -10 + Math.cos(a + 0.3) * 15,
      56 + Math.sin(a + 0.3) * 15,
      -10 + Math.cos(a + 0.6) * 8,
      56 + Math.sin(a + 0.6) * 8,
    );
  }
  g.restore();
  // barrel torso + skirt
  shape(g, f(dark), OL, -20, -40, 22, -40, 26, -28, -22, -28);
  blob(g, f(steel), OL, -24, -40, -28, -78, -8, -94, 16, -94, 30, -78, 26, -40);
  stroke(g, ink, 3, 2, -92, 2, -44);
  gloss(g, -2, -66, 20, 3.5, 4.4, 4, 0.55);
  // pauldrons
  for (const k of [-1, 1]) {
    oval(g, k * 22, -88, 16, 11, f(steel), OL, k * 0.2);
    gloss(g, k * 22 - 2, -88, 9, 3.6, 4.6, 2.5, 0.6);
  }
  // tiny bucket helm, huge plume
  const plume = Math.sin(ph * 0.7 - 1.1) * 6;
  blob(g, f(red), OL, 0, -114, -18 - plume, -134, -40 - plume * 1.5, -128, -30 - plume, -116, -8, -110);
  shape(g, f(steel), OL, -9, -94, 13, -94, 14, -116, -8, -116);
  stroke(g, ink, 4, 2, -106, 14, -106);
  dot(g, 10, -106, 1.8, f('#ffd060'));
  // shield
  if (armor) {
    shape(g, f('#55203a'), OL, 18, -96, 46, -92, 46, -50, 32, -30, 18, -50);
    stroke(g, f(gold), 3, 22, -90, 42, -87, 42, -52, 32, -36, 22, -52, 22, -90);
    rune(g, 'Bell', 32, -66, 12, f(gold));
    gloss(g, 30, -74, 14, 3.5, 4.3, 3, 0.5);
  } else {
    limb(g, f(dark), 10, 16, -76, 30, -60, 38, -64);
    oval(g, 38, -64, 6, 6, f(steel), 3);
  }
}

function wraith(g: G, s: State, ph: number, armor: boolean, f: Tint) {
  // Floating shroud: tattered hem, long reaching arms, wailing porcelain face.
  const drift = Math.sin(ph) * 4;
  g.translate(0, drift);
  // ghost wisp tail
  const hem: number[] = [];
  const n = 7;
  for (let i = 0; i <= n; i++) {
    const u = i / n,
      hx = mix(24, -30, u),
      hy = -4 + Math.sin(s.t * 7 + i * 1.7) * 5 + (i % 2 ? -10 : 4);
    hem.push(hx, hy);
  }
  shape(g, f('#2b1f45'), OL, ...hem, -34, -40, -20, -80, 4, -98, 22, -80, 28, -40);
  stroke(g, '#7a5ea8', 2.5, -6, -78, -16, -14);
  stroke(g, '#7a5ea8', 2.5, 10, -74, 8, -16);
  // reaching arms with long claws
  const reach = Math.sin(ph * 1.3) * 10;
  for (const k of [0, 1]) {
    const sy = -70 + k * 10,
      hx = 46 + reach * (k ? -0.6 : 1),
      hy = -56 + k * 14;
    limb(g, f('#d9cdf0'), 5, 8, sy, 28, sy - 4, hx, hy);
    for (let c = -1; c <= 1; c++) stroke(g, ink, 3, hx, hy, hx + 12, hy + c * 6);
  }
  // porcelain face
  blob(g, f('#f3ecff'), OL, 0, -96, 22, -98, 28, -78, 16, -62, 0, -68);
  oval(g, 12, -86, 4, 5.5, ink, 0);
  oval(g, 22, -86, 3, 4.5, ink, 0);
  const wail = 4 + Math.sin(ph * 2) * 2.5;
  oval(g, 18, -72, 3.5, wail, ink, 0);
  dot(g, 12, -86, 1.6, '#75f5fa');
  dot(g, 22, -86, 1.3, '#75f5fa');
  gloss(g, 10, -82, 12, 3.6, 4.5, 2.5, 0.7);
  // hooded cowl
  blob(g, f('#3c2b60'), OL, -14, -64, -18, -96, 2, -114, 24, -104, 6, -96, -2, -74);
  if (armor) {
    for (let i = 0; i < 3; i++) {
      const a = s.t * 1.8 + (i * tau) / 3,
        px = Math.cos(a) * 36,
        py = -60 + Math.sin(a) * 14;
      shape(g, f('#5c637e'), 3, px - 7, py - 8, px + 7, py - 8, px + 9, py + 6, px - 9, py + 6);
      dot(g, px, py - 1, 2.2, f(gold));
    }
  }
}

function brute(g: G, ph: number, armor: boolean, f: Tint) {
  // Furnace-bellied butcher: waddles, gut grille glows, tiny horned head, huge cleaver.
  const step = Math.sin(ph),
    sway = step * 0.06,
    bob = -Math.abs(step) * 5;
  for (const k of [-1, 1]) {
    const fx = step * k * 12 + k * 10;
    limb(g, f('#4a2a36'), 15, k * 12, -30 + bob, fx, -8);
    shape(g, f('#2a1a2a'), OL, fx - 12, -10, fx + 12, -10, fx + 14, 0, fx - 12, 0);
  }
  g.translate(0, bob);
  g.rotate(sway);
  // back arm
  limb(g, f('#9c5a5a'), 15, -24, -86, -38, -60, -30, -40);
  // gut
  blob(g, f('#b8686a'), OL, -36, -30, -46, -78, -16, -112, 26, -106, 48, -66, 36, -26);
  // apron
  shape(g, f('#e9d8c0'), OL, -18, -86, 24, -84, 34, -30, -26, -28);
  stroke(g, f('#a33048'), 3, -12, -58, 2, -50);
  // furnace grille
  const glow = 0.6 + 0.4 * Math.sin(ph * 1.6);
  blob(g, ink, 0, -8, -70, 18, -72, 22, -46, -4, -44);
  g.globalAlpha *= glow;
  for (let i = 0; i < 4; i++) stroke(g, '#ff8a3a', 3, -4 + i * 6.5, -66, -2 + i * 6.5, -48);
  g.globalAlpha /= glow;
  if (armor) {
    shape(g, f('#5c637e'), OL, -30, -92, 30, -94, 40, -74, -36, -72);
    for (let i = 0; i < 4; i++) dot(g, -22 + i * 18, -84, 2.4, f(gold));
    gloss(g, 0, -80, 26, 3.6, 4.3, 3, 0.5);
  }
  gloss(g, -6, -66, 34, 3.4, 4.2, 4, 0.4);
  // tiny head with horns and an underbite
  shape(g, f('#efe0c2'), 3, -2, -112, -14, -128, 2, -118);
  shape(g, f('#efe0c2'), 3, 18, -112, 26, -130, 12, -118);
  blob(g, f('#9c5a5a'), OL, -6, -104, -4, -122, 18, -124, 24, -106, 10, -98);
  if (armor) shape(g, f('#5c637e'), OL, -6, -114, 22, -116, 22, -126, -4, -124);
  dot(g, 14, -114, 2.6, ink);
  dot(g, 20, -113, 2, ink);
  shape(g, f('#ffffff'), 2, 10, -104, 14, -110, 16, -104);
  shape(g, f('#ffffff'), 2, 18, -104, 21, -109, 23, -104);
  // front arm with the cleaver, raised on the up-step
  const chop = Math.max(0, Math.sin(ph * 0.5)) * 0.9;
  g.save();
  g.translate(28, -88);
  g.rotate(-0.4 - chop);
  limb(g, f('#b8686a'), 15, 0, 0, 20, 24, 28, 22);
  stroke(g, ink, 7, 28, 22, 30, -6);
  shape(g, f('#c9c4d6'), OL, 24, -8, 58, -18, 62, 8, 30, 8);
  stroke(g, '#ffffff', 2.5, 30, -6, 56, -14);
  dot(g, 52, -6, 3, ink);
  g.restore();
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
