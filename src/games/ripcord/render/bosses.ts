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
function legacyBishop(g: G, x: number, y: number, s: State, k: number, motion = 1) {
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

// ---------- the boss dispatcher ----------
type View = NonNullable<State['boss']>;
const DEATH_S = 2.6;
const steel = '#3a3046',
  bone = '#efe2c4',
  gild = '#d9a548',
  gildDark = '#9c6b2c',
  glass = '#7d4fc9';

/** Recent hit flash on the boss end of the screen (kills and spells near x ≥ 0.6). */
function flashOf(s: State, motion: number, kinds: readonly string[]) {
  if (!motion) return 0;
  let flash = 0;
  const fx = s.fx;
  for (let i = fx.length - 1; i >= 0 && i >= fx.length - 8; i--) {
    const d = s.t - fx[i].at;
    if (kinds.includes(fx[i].kind) && d >= 0 && d < 0.12) flash = Math.max(flash, 1 - d / 0.12);
  }
  return flash;
}

/**
 * Draws the current stage's boss at its foot point. The Archbishop is a gold cathedral on insect
 * legs; elites have their own figures. Falls back to the old bishop when the sim sends no view.
 */
export function drawBoss(g: G, x: number, y: number, s: State, k: number, motion = 1) {
  const v = s.boss;
  if (!v) return legacyBishop(g, x, y, s, k, motion);
  if (v.id === 'archbishop') return cathedral(g, x, y, s, v, k, motion);
  return elite(g, x, y, s, v, k, motion);
}

// ---------- the Archbishop: a gold cathedral on insect legs ----------
function cathedral(g: G, x: number, y: number, s: State, v: View, k: number, motion: number) {
  const d = v.slainAt >= 0 ? s.t - v.slainAt : -1;
  if (d > DEATH_S + 1.4) return;
  const hit = flashOf(s, motion, ['boss', 'spell', 'shadow']);
  const f: Tint = (c) => (hit > 0.5 ? '#fff6e6' : c);
  const ph = s.t * 2;
  const slump = v.slump;
  const dying = d >= 0;
  const sink = dying ? Math.min(1, d / DEATH_S) : 0;
  begin(g, x, y, k * 0.9);
  const bob = dying ? 0 : Math.sin(ph) * 4 * motion;
  const bodyY = -120 + slump * 44 + sink * 90 + bob; // the cathedral's floor line
  const tilt = slump * 0.08 + (dying ? sink * 0.25 : 0);

  // ---- legs: three behind, three in front. Cracked knees buckle and spark.
  const leg = (j: number, near: boolean) => {
    const p = ph * 1.4 + j * 1.1;
    const hipX = (j - 2.5) * 34,
      hipY = bodyY + 6;
    const footX = (j - 2.5) * 58 + (dying ? 0 : Math.sin(p) * 14 * motion),
      lift = dying ? 0 : Math.max(0, -Math.cos(p)) * 12 * motion;
    const cracked = j < v.knees * 1.5;
    const kneeX = hipX + (j < 3 ? -24 : 24) * (cracked ? 1.4 : 1),
      kneeY = hipY - 58 + (cracked ? 30 : 0);
    if (dying) {
      // Dismemberment: each leg flies off spinning, under gravity.
      const dir = j < 3 ? -1 : 1;
      const tt = Math.min(d, DEATH_S);
      g.save();
      g.translate(hipX + dir * (60 + j * 12) * tt, hipY - 220 * tt + 260 * tt * tt);
      g.rotate(dir * tt * (3 + j * 0.4));
      limb(g, f(near ? gild : gildDark), 11, 0, 0, kneeX - hipX, kneeY - hipY, footX - hipX, -lift - hipY);
      g.restore();
      return;
    }
    limb(g, f(near ? gild : gildDark), 14, hipX, hipY, kneeX, kneeY, footX, -lift);
    oval(g, kneeX, kneeY, 8, 8, f(near ? '#e8c06a' : '#b88440'), 3);
    // claw
    shape(g, f(ink), 0, footX - 7, -lift - 10, footX + 7, -lift - 10, footX + (j < 3 ? -6 : 6), -lift + 3);
    if (cracked) {
      stroke(g, ink, 2.5, kneeX - 6, kneeY - 6, kneeX + 1, kneeY, kneeX - 3, kneeY + 6);
      if (motion && (s.t * 7 + j) % 1 < 0.25) dot(g, kneeX + 6, kneeY - 8, 2.5, '#ffe28a');
    }
  };
  for (let j = 0; j < 6; j += 2) leg(j, false);

  g.save();
  g.translate(0, bodyY);
  g.rotate(-tilt);
  if (dying) g.globalAlpha *= Math.max(0, 1 - Math.max(0, d - DEATH_S * 0.6) / 1.6);

  // ---- organ pipes on the roof. Burst ones are shorter and vent steam; in death they fly.
  const pm = v.pipesMax;
  for (let i = 0; i < pm; i++) {
    const px = -50 + (i / Math.max(1, pm - 1)) * 100,
      burst = i < v.pipes,
      L = (burst ? 60 : 110) - Math.abs(i - (pm - 1) / 2) * 12;
    g.save();
    g.translate(px, -150);
    if (dying) {
      const tt = Math.min(d, DEATH_S);
      g.translate((i - pm / 2) * 40 * tt, -260 * tt + 240 * tt * tt);
      g.rotate((i % 2 ? 1 : -1) * tt * 4);
    }
    shape(g, f('#c9c0d8'), 3, -6, 0, 6, 0, 6, -L, -6, -L);
    stroke(g, 'rgba(255,255,255,0.6)', 2, -2, -6, -2, -L + 6);
    shape(g, f(gild), 3, -8, -L, 8, -L, 8, -L - 6, -8, -L - 6);
    if (burst && !dying) {
      stroke(g, ink, 2, -4, -L - 6, 0, -L - 14, 4, -L - 6);
      const puff = (s.t * 1.1 + i * 0.31) % 1;
      g.globalAlpha *= 0.55 * (1 - puff);
      dot(g, 0, -L - 18 - puff * 34, 7 + puff * 12, '#efe6f2');
    }
    g.restore();
  }

  // ---- the cathedral body: nave block, gable, spires, stained glass.
  shape(g, f(gild), OL, -112, 0, 112, 0, 112, -112, 72, -150, -72, -150, -112, -112);
  shape(g, f('#e8c06a'), OL, -56, -150, 0, -206, 56, -150);
  for (const sx of [-112, 112, -72, 72]) {
    const h = Math.abs(sx) > 100 ? 60 : 84;
    shape(g, f(gildDark), 3, sx - 9, -110 + (Math.abs(sx) > 100 ? 0 : -38), sx + 9, -110 + (Math.abs(sx) > 100 ? 0 : -38), sx, -110 - h);
  }
  // stained-glass lancets in the walls (left and right of the heart)
  for (const wx of [-84, 84]) {
    shape(g, f(glass), 3, wx - 13, -36, wx + 13, -36, wx + 13, -82, wx, -98, wx - 13, -82);
    stroke(g, f(ink), 2, wx, -38, wx, -94);
  }
  // rose window in the gable
  oval(g, 0, -166, 20, 20, f(glass), 3);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * tau + s.t * 0.4 * motion;
    stroke(g, f(gild), 2.5, 0, -166, Math.cos(a) * 18, -166 + Math.sin(a) * 18);
  }
  // the nave spine: a crack that runs up the roof as the rider climbs
  if (v.climb > 0) {
    const top = -150 - 50 * v.climb;
    stroke(g, ink, 3, 10, -112, -4, -126, 8, -138, -6, top);
  }
  // banner
  shape(g, f(red), 3, -16, -2, 16, -2, 16, 40, 0, 52, -16, 40);
  stroke(g, f(gold), 3, 0, 6, 0, 38);
  stroke(g, f(gold), 3, -8, 16, 8, 16);
  gloss(g, -60, -70, 70, 3.6, 4.3, 4, 0.5);

  // ---- the heart weak point: iron ribs part as armor falls, glowing hotter when exposed.
  const heart = v.heart;
  const beat = 1 + 0.08 * Math.sin(s.t * 9) * motion;
  oval(g, 0, -64, 40, 40, f('#2a1730'), OL);
  if (v.window >= 0 && motion) {
    g.globalAlpha *= 0.4 + 0.3 * Math.sin(s.t * 12);
    oval(g, 0, -64, 50 + 6 * Math.sin(s.t * 6), 50 + 6 * Math.sin(s.t * 6), 'rgba(255,248,230,0.35)', 0);
    g.globalAlpha = 1;
  }
  g.save();
  g.translate(0, -64);
  g.scale(beat * (0.8 + heart * 0.3), beat * (0.8 + heart * 0.3));
  g.beginPath();
  g.moveTo(0, 22);
  g.bezierCurveTo(-34, -4, -22, -30, 0, -14);
  g.bezierCurveTo(22, -30, 34, -4, 0, 22);
  paint(g, f(heart > 0.6 ? '#ff4a5e' : '#c8243d'), 3);
  stroke(g, ink, 1.5, -4, -8, 2, 2, -2, 10);
  gloss(g, -10, -10, 8, 3.4, 4.6, 2.5, 0.7);
  g.restore();
  const ribs = Math.round(5 * (1 - heart));
  for (let i = 0; i < 5; i++) {
    if (i >= ribs) continue;
    const rx = -28 + i * 14;
    stroke(g, f(steel), 5, rx, -100, rx, -28);
  }
  // armor plates over the base: they fall away as combat armor drops
  const plates = Math.ceil(6 * clamp(v.armor));
  for (let i = 0; i < 6; i++) {
    const px = -95 + i * 38;
    if (Math.abs(px) < 30) continue;
    if (i < plates) shape(g, f('#f3d38a'), 3, px - 12, -8, px + 12, -8, px + 10, -28, px - 10, -28);
  }

  // ---- the bell on its crane arm, swinging toward the hero
  const swing = Math.sin(ph * 0.7) * 0.3 * motion;
  stroke(g, f(gildDark), 7, -100, -112, -150, -150, -170, -136);
  g.save();
  g.translate(-170, -136);
  g.rotate(swing);
  stroke(g, ink, 3, 0, 0, 0, 14);
  shape(g, f('#c7b6dc'), OL, -16, 14, 16, 14, 24, 48, -24, 48);
  oval(g, 0, 52, 5, 5, f(gild), 2);
  g.restore();

  // ---- the tiny furious bishop at his pulpit on the front porch
  pulpit(g, -128, 0, s, f, motion);
  g.restore();

  for (let j = 1; j < 6; j += 2) leg(j, true);

  // ---- death: the hubcap halo rolls away across the floor
  if (dying) {
    const rollX = 40 + d * 150,
      r = 18;
    g.save();
    g.translate(-128 + rollX, -r - Math.max(0, 90 - d * 160));
    g.rotate(d * 8);
    g.beginPath();
    g.arc(0, 0, r, 0, tau);
    g.lineWidth = 6 + OL * 2;
    g.strokeStyle = ink;
    g.stroke();
    g.lineWidth = 6;
    g.strokeStyle = gold;
    g.stroke();
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * tau;
      stroke(g, gold, 2.5, 0, 0, Math.cos(a) * r, Math.sin(a) * r);
    }
    g.restore();
  }
  g.restore();
}

/** The tiny Archbishop himself, ranting at a gold pulpit. */
function pulpit(g: G, x: number, y: number, s: State, f: Tint, motion: number) {
  g.save();
  g.translate(x, y);
  const rant = Math.sin(s.t * 14) * motion;
  // the man: red robe, white face, mitre, halo, shaking fist
  shape(g, f('#b8243a'), 3, -12, -34, 10, -34, 8, -62, -10, -62);
  oval(g, -1, -72, 10, 10, f('#f4ead8'), 3);
  oval(g, -6, -73, 2, 2, ink, 0);
  g.beginPath();
  g.ellipse(-6, -66, 4, 2.5 + Math.abs(rant) * 1.5, 0, 0, tau);
  paint(g, ink, 0);
  shape(g, f('#8a1c3e'), 3, -9, -80, 7, -80, -1, -98);
  stroke(g, f(gold), 2, -1, -82, -1, -94);
  g.beginPath();
  g.ellipse(-1, -100, 10, 3, 0, 0, tau);
  g.lineWidth = 2.5;
  g.strokeStyle = gold;
  g.stroke();
  limb(g, f('#b8243a'), 5, -6, -58, -18, -66, -22, -80 - rant * 4);
  oval(g, -22, -82 - rant * 4, 4, 4, f('#f4ead8'), 2);
  // the pulpit box
  shape(g, f(gild), 3, -16, 0, 16, 0, 18, -40, -18, -40);
  shape(g, f(red), 2, -8, -8, 8, -8, 8, -32, -8, -32);
  stroke(g, f(gold), 2, 0, -12, 0, -28);
  g.restore();
}

// ---------- elites ----------
function elite(g: G, x: number, y: number, s: State, v: View, k: number, motion: number) {
  const dead = v.slainAt >= 0 ? s.t - v.slainAt : -1;
  const fled = v.fledAt >= 0 ? s.t - v.fledAt : -1;
  if (dead > 2.2 || fled > 4) return;
  const hit = flashOf(s, motion, ['kill', 'spell', 'shadow']);
  const f: Tint = (c) => (hit > 0.6 ? '#fff6e6' : c);
  const second = v.phase === 'second';
  begin(g, x + (fled > 0 ? fled * 70 : 0), y, k * 1.05);
  if (dead >= 0) {
    g.rotate(Math.min(1.3, dead * 2));
    g.globalAlpha *= Math.max(0, 1 - dead / 2.2);
  } else if (fled > 0) g.rotate(Math.sin(fled * 6) * 0.08); // the limp
  const ph = s.t * (second ? 3.2 : 2.2) * motion;
  if (v.id === 'kennelmaster') kennelmaster(g, ph, second, f, s);
  else if (v.id === 'ossuary-queen') queen(g, ph, second, f);
  else if (v.id === 'foundry-abbot') abbot(g, ph, second, f, s);
  else saint(g, ph, second, f);
  // armor pips above the head, so the strip reads from the saddle
  const pips = Math.ceil(5 * clamp(v.armor));
  for (let i = 0; i < 5; i++) {
    const px = -36 + i * 18;
    if (i < pips) shape(g, f(gold), 3, px - 7, -262, px + 7, -262, px + 6, -248, px, -242, px - 6, -248);
    else dot(g, px, -254, 3, 'rgba(23,15,36,0.6)');
  }
  g.restore();
}

function kennelmaster(g: G, ph: number, second: boolean, f: Tint, s: State) {
  // hounds at his feet; in the second phase they lunge toward the hero
  for (let i = 0; i < 3; i++) {
    const hx = -70 + i * 34 - (second ? 30 + 20 * Math.sin(ph + i) : 0),
      hy = second ? -Math.max(0, Math.sin(ph * 1.5 + i)) * 18 : 0;
    blob(g, f('#4a4458'), 3, hx - 18, hy - 6, hx - 10, hy - 24, hx + 14, hy - 22, hx + 18, hy - 4);
    shape(g, f('#4a4458'), 3, hx - 18, hy - 22, hx - 32, hy - 18, hx - 20, hy - 10);
    dot(g, hx - 22, hy - 18, 2, red);
  }
  // body: hulking, tan, gold pauldrons, red mane
  shape(g, f('#a67c52'), OL, -30, -20, 30, -20, 46, -150, -46, -150);
  shape(g, f('#5b1532'), 3, -26, -20, 26, -20, 20, -70, -20, -70);
  oval(g, -46, -150, 22, 16, f(gild), OL);
  oval(g, 46, -150, 22, 16, f(gild), OL);
  oval(g, 0, -176, 24, 24, f('#a67c52'), OL);
  shape(g, f(red), 3, -20, -192, -6, -214, 6, -196, 16, -214, 22, -190);
  shape(g, f(ink), 0, -18, -172, -8, -172, -13, -166);
  dot(g, -10, -182, 3, f(red));
  // whip arm: a chain lashes toward the hero
  const lash = Math.sin(ph * 1.2);
  limb(g, f('#a67c52'), 16, -46, -144, -70, -110, -84, -132);
  g.beginPath();
  g.moveTo(-84, -132);
  for (let i = 1; i <= 8; i++) g.lineTo(-84 - i * 14, -132 + Math.sin(i * 0.8 + ph * 3) * 10 * (1 + lash) - i * lash * 6);
  g.lineWidth = 4;
  g.strokeStyle = '#6a5a40';
  g.stroke();
  if (s.t % 1.6 < 0.08) dot(g, -196, -132, 6, '#fff6e6');
  limb(g, f('#a67c52'), 16, 46, -144, 64, -100, 54, -70);
}

function queen(g: G, ph: number, second: boolean, f: Tint) {
  const lift = second ? 30 + Math.sin(ph) * 6 : 0;
  // bone legs lift the throne in the second phase
  if (second)
    for (const lx of [-40, 40]) {
      limb(g, f(bone), 8, lx, -lift, lx * 0.8, -lift * 0.4, lx * 1.2, 0);
    }
  g.translate(0, -lift);
  // throne: bone back with skull, red cushion
  shape(g, f(bone), OL, -60, 0, 60, 0, 60, -150, 40, -210, -40, -210, -60, -150);
  for (let i = -2; i <= 2; i++) stroke(g, f('#c9b994'), 4, i * 22, -150, i * 22, -200);
  oval(g, 0, -214, 16, 14, f(bone), OL);
  dot(g, -5, -214, 3, ink);
  dot(g, 5, -214, 3, ink);
  shape(g, f('#8a1c3e'), 3, -50, -140, 50, -140, 50, -30, -50, -30);
  // queen in red, pale face, gold crown
  shape(g, f(red), OL, -34, -10, 34, -10, 16, -120, -16, -120);
  oval(g, 0, -134, 14, 15, f('#f4ead8'), OL);
  dot(g, -5, -136, 2, ink);
  shape(g, f(gold), 3, -12, -146, -14, -162, -6, -152, 0, -166, 6, -152, 14, -162, 12, -146);
  limb(g, f('#f4ead8'), 6, -14, -110, -38, -90, -48 - Math.sin(ph) * 8, -100);
  // bones she hurls
  for (let i = 0; i < (second ? 3 : 1); i++) {
    const p = (ph * 0.3 + i / 3) % 1;
    g.save();
    g.translate(-60 - p * 160, -110 + p * 60);
    g.rotate(p * 10);
    stroke(g, f(bone), 5, -8, 0, 8, 0);
    g.restore();
  }
}

function abbot(g: G, ph: number, second: boolean, f: Tint, s: State) {
  shape(g, f('#3d3346'), OL, -56, 0, 56, 0, 64, -120, 36, -170, -36, -170, -64, -120);
  oval(g, 0, -184, 22, 22, f('#d2a07c'), OL);
  shape(g, f('#3a2a20'), 3, -16, -176, 16, -176, 10, -160, -10, -160);
  dot(g, -8, -190, 2.5, ink);
  // the furnace belly, molten in the second phase
  const heat = second ? 0.8 + 0.2 * Math.sin(ph * 4) : 0.45;
  shape(g, f(ink), OL, -30, -30, 30, -30, 30, -84, 0, -100, -30, -84);
  g.globalAlpha *= heat;
  shape(g, f('#ff8a2a'), 0, -24, -34, 24, -34, 24, -80, 0, -94, -24, -80);
  dot(g, 0, -56, 14, '#ffd36a');
  g.globalAlpha /= heat;
  for (let i = -2; i <= 2; i++) stroke(g, f(steel), 3, i * 12, -32, i * 12, -88);
  if (second)
    for (let i = 0; i < 4; i++) {
      const p = (s.t * 1.4 + i / 4) % 1;
      dot(g, -20 + i * 13, -100 - p * 70, 3 * (1 - p), '#ffcf5a');
    }
  limb(g, f('#3d3346'), 16, -52, -130, -72, -90, -60, -66);
  limb(g, f('#3d3346'), 16, 52, -130, 72, -90, 60, -66);
}

function saint(g: G, ph: number, second: boolean, f: Tint) {
  shape(g, f(ivory()), OL, -30, 0, 30, 0, 22, -140, -22, -140);
  shape(g, f('#8a2a7a'), 3, -30, -10, 6, -10, 22, -140, 4, -140, -24, -60);
  oval(g, 0, -158, 16, 18, f(ivory()), OL);
  dot(g, -6, -160, 2, ink);
  // arms holding scales; the second pair rises in phase two
  const arms = second ? 4 : 2;
  for (let i = 0; i < arms; i++) {
    const side = i % 2 ? 1 : -1,
      hi = i >= 2;
    const hx = side * (hi ? 46 : 60),
      hy = hi ? -200 : -110 + Math.sin(ph + i) * 8;
    limb(g, f(ivory()), 7, side * 18, -130, side * 36, hi ? -170 : -120, hx, hy);
    stroke(g, f(gold), 2, hx - 14, hy + 4, hx + 14, hy + 4);
    stroke(g, f(gold), 1.5, hx - 12, hy + 4, hx - 12, hy + 22);
    stroke(g, f(gold), 1.5, hx + 12, hy + 4, hx + 12, hy + 26);
    shape(g, f(gold), 2, hx - 18, hy + 22, hx - 6, hy + 22, hx - 12, hy + 28);
    shape(g, f(gold), 2, hx + 6, hy + 26, hx + 18, hy + 26, hx + 12, hy + 32);
  }
}
function ivory() {
  return '#efe6d8';
}

/** Existing call sites draw whichever boss the stage holds. */
export const bishop = drawBoss;
