// Shared Canvas 2D primitives for HAMSTERGRID: rounded rects, the hamster, the wheel.
export type G = CanvasRenderingContext2D;
export const TAU = Math.PI * 2;
export const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export const FONT = 'ui-rounded,"SF Pro Rounded","Nunito","Varela Round","Segoe UI",system-ui,sans-serif';
export const COMIC = '"Comic Sans MS","Chalkboard SE","Comic Neue",cursive';

export function rr(g: G, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); g.roundRect(x, y, w, h, Math.max(0, r)); }
export function shadow(g: G, x: number, y: number, rx: number, ry: number, a = 0.28) {
  const gr = g.createRadialGradient(x, y, 0, x, y, rx);
  gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.save(); g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y);
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, rx, 0, TAU); g.fill(); g.restore();
}
export function glow(g: G, x: number, y: number, r: number, color: string, a = 0.5) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, color.replace('A', String(a))); gr.addColorStop(1, color.replace('A', '0'));
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
}

export interface Fur { light: string; mid: string; dark: string; line: string }
export const FURS: Record<string, Fur> = {
  gerald: { light: '#ffd9a0', mid: '#eaa257', dark: '#b8672a', line: '#7a3e14' },
  gerbil: { light: '#f3e2c0', mid: '#d6b98a', dark: '#a8875a', line: '#6a5230' },
  guinea: { light: '#d9a77a', mid: '#9a6038', dark: '#5e3418', line: '#3a1e0a' },
  white: { light: '#ffffff', mid: '#efe8f2', dark: '#c4b8cc', line: '#7a6a88' },
  grey: { light: '#e2e2ea', mid: '#a8a8b8', dark: '#6a6a7a', line: '#3a3a4a' },
  golden: { light: '#fff6b0', mid: '#ffcf3a', dark: '#c88a00', line: '#7a5200' },
  rage: { light: '#ffb08a', mid: '#e8603a', dark: '#a82a10', line: '#5a1000' },
  pink: { light: '#ffe0ff', mid: '#ff9ef0', dark: '#c060b8', line: '#702a6a' },
};
/** Shift a #rrggbb colour's hue (degrees) and lightness (−1..1 of the remaining range). */
export function shiftColor(hex: string, dh: number, dl: number) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, gg = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); let h = 0, s = 0; const l0 = (mx + mn) / 2;
  if (mx !== mn) { const dd = mx - mn; s = l0 > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn); h = mx === r ? (gg - b) / dd + (gg < b ? 6 : 0) : mx === gg ? (b - r) / dd + 2 : (r - gg) / dd + 4; h *= 60; }
  h = (h + dh + 360) % 360; const l = dl >= 0 ? l0 + (1 - l0) * dl : l0 * (1 + dl);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const ch = (t: number) => { t = (t + 1) % 1; const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; return Math.round(Math.max(0, Math.min(1, v)) * 255); };
  return '#' + ((ch(h / 360 + 1 / 3) << 16) | (ch(h / 360) << 8) | ch(h / 360 - 1 / 3)).toString(16).padStart(6, '0');
}
/** Per-animal individuality, deterministic from a slot number: coat shade, size, ear size and a marking. */
interface Quirk { hue: number; light: number; size: number; ear: number; mark: number }
export function quirk(seed: number): Quirk {
  return { hue: (hash(seed * 1.37 + 4) - 0.5) * 40, light: (hash(seed * 2.11 + 9) - 0.5) * 0.5, size: 0.9 + hash(seed * 3.07 + 1) * 0.2, ear: 0.85 + hash(seed * 5.3 + 2) * 0.35, mark: Math.floor(hash(seed * 7.9 + 3) * 5) };
}
export function varyFur(f: Fur, q: Quirk): Fur {
  return { light: shiftColor(f.light, q.hue, q.light * 0.6), mid: shiftColor(f.mid, q.hue, q.light), dark: shiftColor(f.dark, q.hue, q.light), line: shiftColor(f.line, q.hue, q.light * 0.5) };
}
export interface Look {
  /** 0 none, 1 face blaze, 2 dark back stripe, 3 white collar, 4 eye patch. */
  mark?: number; ear?: number;
  fur?: Fur; swole?: number; shades?: boolean; rage?: boolean; halo?: boolean; bigHead?: boolean;
  sign?: string; sleep?: boolean; flip?: boolean; noShadow?: boolean; sweat?: boolean;
}
/** A tapered, round-ended limb from (ax, ay) to (bx, by), widths wa → wb, with a thin outline. */
export function limb(g: G, ax: number, ay: number, bx: number, by: number, wa: number, wb: number, fill: string, line: string, pass: 'line' | 'fill' | 'both' = 'both') {
  const a0 = g.globalAlpha, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const shape = (o: number) => {
    const ra = wa / 2 + o, rb = wb / 2 + o;
    g.beginPath();
    g.moveTo(ax + ra, ay); g.arc(ax, ay, ra, 0, TAU);
    g.moveTo(bx + rb, by); g.arc(bx, by, rb, 0, TAU);
    // Wind the joining quad the same way as the arcs so nonzero fill unions them.
    const q = [[ax + nx * ra, ay + ny * ra], [bx + nx * rb, by + ny * rb], [bx - nx * rb, by - ny * rb], [ax - nx * ra, ay - ny * ra]];
    let area = 0; for (let i = 0; i < 4; i++) { const [x0, y0] = q[i], [x1, y1] = q[(i + 1) % 4]; area += x0 * y1 - x1 * y0; }
    if (area < 0) q.reverse();
    g.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) g.lineTo(q[i][0], q[i][1]); g.closePath();
  };
  if (pass !== 'fill') { g.fillStyle = line; g.globalAlpha = a0 * 0.4; shape(Math.max(0.5, wb * 0.12)); g.fill(); g.globalAlpha = a0; }
  if (pass !== 'line') { g.fillStyle = fill; shape(0); g.fill(); }
}
/** A pink side-view paw pointing right, sole on y, centred on x, tipped by `ang` (heel up when positive). */
export function paw(g: G, x: number, y: number, len: number, h: number, near: boolean, s: number, ang = 0) {
  g.save(); g.translate(x, y); if (ang) g.rotate(ang);
  g.fillStyle = near ? '#f6aebb' : '#d58c9b';
  g.beginPath(); g.ellipse(0, -h * 0.5, len / 2, h, 0, 0, TAU); g.fill();
  if (s >= 30) {
    g.fillStyle = near ? '#ffd0d8' : '#e8a5b2';
    g.beginPath(); g.ellipse(-len * 0.08, -h * 0.85, len * 0.3, h * 0.35, 0, 0, TAU); g.fill();
    g.strokeStyle = near ? '#c46a7e' : '#a85a6c'; g.lineWidth = Math.max(0.6, s * 0.006);
    for (let i = 0; i < 2; i++) { const tx = len * (0.26 + i * 0.12); g.beginPath(); g.moveTo(tx, -h * 0.9); g.lineTo(tx - len * 0.02, -h * 0.1); g.stroke(); }
  }
  g.restore();
}
/** Two-bone IK: the joint between root (ax, ay) and end (bx, by), bending toward +x when `fwd`. */
export function joint(ax: number, ay: number, bx: number, by: number, l1: number, l2: number, fwd: boolean): [number, number] {
  const dx = bx - ax, dy = by - ay, d = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, Math.hypot(dx, dy)));
  const a = Math.atan2(dy, dx), k = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const j1: [number, number] = [ax + Math.cos(a - k) * l1, ay + Math.sin(a - k) * l1], j2: [number, number] = [ax + Math.cos(a + k) * l1, ay + Math.sin(a + k) * l1];
  return (j1[0] > j2[0]) === fwd ? j1 : j2;
}
/** Leg proportions in units of `s`. Hind knees bend forward, front elbows back. */
export interface LegSpec { hind: boolean; foot: number; h: number; l1: number; l2: number; w: [number, number, number]; reach: number; stride: number; lift: number }
/**
 * One running leg hung from the root (ax, ay) in the bobbing body's frame; the ground is at y = `ground`.
 * Swing when cos(ph) > 0; the heel peels up at push-off and the paw lands flat. Returns the stride offset.
 */
export function rodentLeg(g: G, ax: number, ay: number, ground: number, ph: number, still: boolean, near: boolean, L: LegSpec, skin: string, line: string, s: number) {
  const sw = still ? 0 : Math.sin(ph), up = still ? 0 : Math.max(0, Math.cos(ph)), roll = still ? 0 : Math.max(0, Math.cos(ph + 0.55));
  const len = L.foot * s, ang = (L.hind ? 0.85 : 0.6) * roll + 0.15 * up;
  // The ball of the paw is the pivot: it stays on the ground while the heel lifts.
  const bx = ax + (L.reach + sw * L.stride) * s, by = ground - up * L.lift * s - (near ? 0 : s * 0.012);
  const c = Math.cos(ang), sn = Math.sin(ang), cx = bx - c * len * 0.22, cy = by - sn * len * 0.22;
  const ex = bx - c * len * 0.62 + sn * L.h * s, ey = by - sn * len * 0.62 - c * L.h * s;
  const [jx, jy] = joint(ax, ay, ex, ey, L.l1 * s, L.l2 * s, L.hind);
  // Both outlines first, then both fills, so the joint has no seam.
  for (const pass of ['line', 'fill'] as const) {
    limb(g, ax, ay, jx, jy, L.w[0] * s, L.w[1] * s, skin, line, pass);
    limb(g, jx, jy, ex, ey, L.w[1] * s, L.w[2] * s, skin, line, pass);
  }
  paw(g, cx, cy, len, L.h * s * 0.75, near, s, ang);
  return sw * L.stride * s;
}
/** The hind haunch: a swell drawn with the body's own fill, a crease where the thigh meets the belly and a soft underside. */
export function haunch(g: G, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, line: string, s: number) {
  const a0 = g.globalAlpha;
  g.save(); g.beginPath(); g.ellipse(x, y, rx, ry, -0.2, 0, TAU); g.fillStyle = fill; g.fill(); g.clip();
  g.strokeStyle = 'rgba(70,30,10,0.16)'; g.lineWidth = ry * 0.5; g.beginPath(); g.ellipse(x, y + ry * 0.12, rx, ry, -0.2, 0.3, 2.9); g.stroke();
  g.restore();
  g.strokeStyle = line; g.globalAlpha = a0 * 0.4; g.lineWidth = Math.max(0.8, s * 0.012); g.lineCap = 'round';
  g.beginPath(); g.ellipse(x, y, rx, ry, -0.2, -1.2, 1.7); g.stroke(); g.globalAlpha = a0;
}
export function zzz(g: G, x: number, y: number, s: number, time: number) {
  const a0 = g.globalAlpha;
  g.fillStyle = '#fff'; g.font = `700 ${s * 0.2}px ${FONT}`;
  const k = time % 1.5 / 1.5; g.globalAlpha = a0 * (1 - k);
  g.fillText('z', x, y - k * s * 0.3); g.fillText('Z', x + s * 0.12, y - s * 0.16 - k * s * 0.3); g.globalAlpha = a0;
}
/** The strike placard, held on a post above the back. */
export function picket(g: G, px: number, s: number, text: string, time: number) {
  g.strokeStyle = '#8a6440'; g.lineWidth = Math.max(1.5, s * 0.035); g.beginPath(); g.moveTo(px, -s * 0.28); g.lineTo(px, -s * 1.15); g.stroke();
  g.save(); g.translate(px, -s * 1.33); g.rotate(Math.sin(time * 4) * 0.08);
  g.fillStyle = '#fbf6e6'; rr(g, -s * 0.55, -s * 0.2, s * 1.1, s * 0.4, s * 0.04); g.fill();
  g.strokeStyle = '#c8b890'; g.lineWidth = 1; g.stroke();
  g.fillStyle = '#c0161a'; g.font = `900 ${Math.max(6, s * 0.14)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 0, 0); g.restore(); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
}

const HAM_HIND: LegSpec = { hind: true, foot: 0.15, h: 0.045, l1: 0.1, l2: 0.1, w: [0.11, 0.075, 0.055], reach: 0.08, stride: 0.1, lift: 0.07 };
const HAM_FORE: LegSpec = { hind: false, foot: 0.085, h: 0.035, l1: 0.06, l2: 0.055, w: [0.09, 0.07, 0.055], reach: 0.035, stride: 0.08, lift: 0.05 };
/** A hamster in side view facing right with feet at (x, y). `s` ≈ body length. `p` = run-cycle phase (radians). */
export function hamster(g: G, x: number, y: number, s: number, p: number, look: Look = {}, time = 0) {
  const a0 = g.globalAlpha;
  const fur = look.fur ?? FURS.gerald, sw = look.swole ?? 0, still = !!look.sleep;
  g.save(); g.translate(x, y);
  if (!look.noShadow) shadow(g, 0, 0, s * 0.42, s * 0.07, 0.3);
  if (look.flip) g.scale(-1, 1);
  const bob = still ? 0 : Math.abs(Math.sin(p)) * s * 0.045;
  g.translate(0, -bob);
  // Jointed legs hang from the bobbing body down to paws on the ground (y = bob in this frame).
  const leg = (ax: number, ay: number, k: number, near: boolean, L: LegSpec) => rodentLeg(g, ax, ay, bob, p + k, still, near, L, near ? fur.light : fur.mid, fur.line, s);
  // far legs, a step behind the near ones so the paws don't stack
  leg(-s * 0.15, -s * 0.13, Math.PI, false, HAM_HIND); leg(s * 0.21, -s * 0.1, 0, false, HAM_FORE);
  // tail
  g.fillStyle = fur.mid; g.beginPath(); g.ellipse(-s * 0.44, -s * 0.26, s * 0.06, s * 0.035, -0.5, 0, TAU); g.fill();
  // far ear (behind head)
  g.fillStyle = fur.dark; g.beginPath(); g.arc(s * 0.36, -s * 0.62, s * 0.065 * (look.ear ?? 1), 0, TAU); g.fill();
  // body
  const bx = -s * 0.03, by = -s * 0.29, brx = s * (0.42 + sw * 0.05), bry = s * (0.27 + sw * 0.06);
  const bg = g.createRadialGradient(bx - brx * 0.3, by - bry * 0.6, s * 0.03, bx, by, brx * 1.1);
  bg.addColorStop(0, fur.light); bg.addColorStop(0.55, fur.mid); bg.addColorStop(1, fur.dark);
  g.fillStyle = bg; g.beginPath(); g.ellipse(bx, by, brx, bry, -0.06, 0, TAU); g.fill();
  g.strokeStyle = fur.line; g.globalAlpha = a0 * (0.45); g.lineWidth = Math.max(1, s * 0.018); g.stroke(); g.globalAlpha = a0;
  // Short directional fur strokes add a drawn surface without changing the silhouette.
  if (s > 24) {
    g.save(); g.beginPath(); g.ellipse(bx, by, brx * .94, bry * .94, -.06, 0, TAU); g.clip();
    g.lineWidth = Math.max(.6, s * .006);
    for (let i = 0; i < 38; i++) {
      const fx = bx + (hash(i + 8) - .5) * brx * 2, fy = by + (hash(i + 71) - .5) * bry * 2;
      g.strokeStyle = i % 3 ? 'rgba(255,237,196,.25)' : 'rgba(111,64,34,.18)';
      g.beginPath(); g.moveTo(fx, fy); g.quadraticCurveTo(fx + s * .025, fy - s * .012, fx + s * .045, fy + s * .005); g.stroke();
    }
    g.restore();
  }
  // belly
  g.save(); g.beginPath(); g.ellipse(bx, by, brx, bry, -0.06, 0, TAU); g.clip();
  if (look.mark === 2) { g.fillStyle = fur.dark; g.globalAlpha = a0 * (0.7); g.beginPath(); g.ellipse(bx - s * 0.02, by - bry * 0.95, brx * 0.9, bry * 0.32, -0.06, 0, TAU); g.fill(); g.globalAlpha = a0; }
  if (look.mark === 3) { g.fillStyle = 'rgba(255,248,236,0.92)'; g.beginPath(); g.ellipse(s * 0.22, by, s * 0.08, bry * 1.1, 0.15, 0, TAU); g.fill(); }
  g.fillStyle = 'rgba(255,248,236,0.92)'; g.beginPath(); g.ellipse(s * 0.06, -s * 0.07, s * 0.36, s * 0.14, -0.05, 0, TAU); g.fill();
  if (sw > 0.05) { // abs
    g.strokeStyle = 'rgba(160,100,60,0.55)'; g.lineWidth = Math.max(0.8, s * 0.012);
    for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-s * 0.06 + i * s * 0.09, -s * 0.15); g.lineTo(-s * 0.06 + i * s * 0.09, -s * 0.05); g.stroke(); }
    g.beginPath(); g.moveTo(-s * 0.1, -s * 0.1); g.lineTo(s * 0.2, -s * 0.1); g.stroke();
  }
  g.restore();
  // swole arm
  if (sw > 0.05) {
    const ax = s * 0.2, ay = -s * 0.24, br = s * (0.06 + sw * 0.11);
    const ag = g.createRadialGradient(ax - br * 0.4, ay - br * 0.5, 1, ax, ay, br);
    ag.addColorStop(0, fur.light); ag.addColorStop(1, fur.mid);
    g.fillStyle = ag; g.beginPath(); g.arc(ax, ay, br, 0, TAU); g.fill();
    g.strokeStyle = fur.line; g.globalAlpha = a0 * (0.4); g.lineWidth = Math.max(1, s * 0.015); g.stroke(); g.globalAlpha = a0;
    if (sw > 0.5 || look.rage) {
      g.strokeStyle = '#c0204a'; g.lineWidth = Math.max(0.8, s * 0.012);
      g.beginPath(); g.moveTo(ax - br * 0.5, ay - br * 0.3); g.quadraticCurveTo(ax, ay - br * 0.7, ax + br * 0.4, ay - br * 0.2); g.quadraticCurveTo(ax + br * 0.2, ay + br * 0.2, ax + br * 0.5, ay + br * 0.4); g.stroke();
    }
  }
  // head
  g.save();
  const hx = s * 0.3, hy = -s * 0.43, hr = s * 0.22;
  if (look.bigHead) { g.translate(hx - hr * 0.6, hy + hr * 0.6); g.scale(1.9, 1.9); g.translate(-(hx - hr * 0.6), -(hy + hr * 0.6)); }
  const hg = g.createRadialGradient(hx - hr * 0.35, hy - hr * 0.45, 1, hx, hy, hr * 1.1);
  hg.addColorStop(0, fur.light); hg.addColorStop(0.6, fur.mid); hg.addColorStop(1, fur.dark);
  g.fillStyle = hg; g.beginPath(); g.ellipse(hx, hy, hr * 1.05, hr * 0.95, 0.15, 0, TAU); g.fill();
  g.strokeStyle = fur.line; g.globalAlpha = a0 * (0.45); g.lineWidth = Math.max(1, s * 0.018); g.stroke(); g.globalAlpha = a0;
  // cheek pouch + blush
  g.fillStyle = 'rgba(255,246,234,0.95)'; g.beginPath(); g.ellipse(hx + hr * 0.35, hy + hr * 0.45, hr * 0.5, hr * 0.38, 0.2, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,120,150,0.35)'; g.beginPath(); g.arc(hx + hr * 0.1, hy + hr * 0.35, hr * 0.18, 0, TAU); g.fill();
  // near ear
  const er = look.ear ?? 1;
  g.fillStyle = fur.mid; g.beginPath(); g.arc(hx - hr * 0.45, hy - hr * 0.8, hr * 0.36 * er, 0, TAU); g.fill();
  g.fillStyle = '#f7a8b8'; g.beginPath(); g.arc(hx - hr * 0.42, hy - hr * 0.76, hr * 0.22 * er, 0, TAU); g.fill();
  if (look.mark === 4) { g.fillStyle = fur.dark; g.globalAlpha = a0 * (0.75); g.beginPath(); g.ellipse(hx + hr * 0.36, hy - hr * 0.16, hr * 0.42, hr * 0.36, 0.2, 0, TAU); g.fill(); g.globalAlpha = a0; }
  if (look.mark === 1) { g.fillStyle = 'rgba(255,248,236,0.9)'; g.beginPath(); g.ellipse(hx + hr * 0.55, hy - hr * 0.35, hr * 0.5, hr * 0.13, 0.55, 0, TAU); g.fill(); }
  // eye
  const ex = hx + hr * 0.38, ey = hy - hr * 0.15;
  const blink = !look.rage && time % 5.7 > 5.55;
  if (still || blink) { g.strokeStyle = '#2a1408'; g.lineWidth = Math.max(1, s * 0.02); g.beginPath(); g.arc(ex, ey, hr * 0.2, 0.2, Math.PI - 0.2); g.stroke(); }
  else {
    g.fillStyle = look.rage ? '#3a0000' : '#140a06'; g.beginPath(); g.arc(ex, ey, hr * 0.26, 0, TAU); g.fill();
    if (look.rage) { g.fillStyle = '#ff2020'; g.beginPath(); g.arc(ex, ey, hr * 0.12, 0, TAU); g.fill(); }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(ex + hr * 0.08, ey - hr * 0.1, hr * 0.09, 0, TAU); g.fill();
    g.beginPath(); g.arc(ex - hr * 0.08, ey + hr * 0.09, hr * 0.04, 0, TAU); g.fill();
  }
  if (look.rage) { g.strokeStyle = fur.line; g.lineWidth = Math.max(1.5, s * 0.03); g.beginPath(); g.moveTo(ex - hr * 0.35, ey - hr * 0.5); g.lineTo(ex + hr * 0.25, ey - hr * 0.3); g.stroke(); }
  // nose, mouth, whiskers
  const nx = hx + hr * 0.98, ny = hy + hr * 0.12;
  g.fillStyle = '#ff7f9c'; g.beginPath(); g.ellipse(nx, ny, hr * 0.12, hr * 0.09, 0, 0, TAU); g.fill();
  g.strokeStyle = fur.line; g.lineWidth = Math.max(0.8, s * 0.01); g.beginPath(); g.moveTo(nx - hr * 0.05, ny + hr * 0.1); g.quadraticCurveTo(nx - hr * 0.1, ny + hr * 0.3, nx - hr * 0.3, ny + hr * 0.25); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = Math.max(0.6, s * 0.007);
  for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(nx - hr * 0.15, ny + hr * 0.1); g.lineTo(nx + hr * 0.6, ny + hr * (0.05 + i * 0.22)); g.stroke(); }
  if (look.shades) {
    g.fillStyle = '#08080c'; rr(g, ex - hr * 0.42, ey - hr * 0.28, hr * 0.8, hr * 0.42, hr * 0.15); g.fill();
    g.fillRect(ex - hr * 0.95, ey - hr * 0.2, hr * 0.6, hr * 0.07);
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.moveTo(ex - hr * 0.25, ey - hr * 0.22); g.lineTo(ex - hr * 0.05, ey - hr * 0.22); g.lineTo(ex - hr * 0.2, ey + hr * 0.08); g.closePath(); g.fill();
  }
  g.restore();
  // near legs: the front arm, then the hind leg under a round haunch that belongs to the body
  leg(s * 0.15, -s * 0.09, Math.PI, true, HAM_FORE);
  const swing = leg(-s * 0.23, -s * 0.14, 0, true, HAM_HIND);
  haunch(g, -s * 0.21 + swing * 0.12, -s * 0.15, s * 0.14, s * 0.11, bg, fur.line, s);
  if (look.halo) {
    g.save(); g.strokeStyle = '#fff6a0'; g.lineWidth = Math.max(1.5, s * 0.035); g.shadowColor = '#fff6a0'; g.shadowBlur = 12;
    g.beginPath(); g.ellipse(hx - hr * 0.1, hy - hr * (look.bigHead ? 2.8 : 1.6), hr * 0.75, hr * 0.22, 0, 0, TAU); g.stroke(); g.restore();
  }
  if (look.sweat && !still) { g.fillStyle = '#9ad8ff'; for (let i = 0; i < 2; i++) { const k = (time * 1.6 + i * 0.5) % 1; g.globalAlpha = a0 * (1 - k); g.beginPath(); g.ellipse(hx - hr * (0.6 + k), hy - hr * (0.6 - k * 0.8), s * 0.02, s * 0.03, 0, 0, TAU); g.fill(); } g.globalAlpha = a0; }
  if (look.sign) picket(g, s * 0.16, s, look.sign, time);
  if (still) zzz(g, hx + hr, hy - hr, s * 1.1, time);
  g.restore();
}

export interface WheelStyle { rim: string; rimDark: string; glow?: string; motionDirection?: number }
export const STEEL: WheelStyle = { rim: '#e8eef8', rimDark: '#7a849c' };
/** The back half of a hamster wheel (drawn behind the runner). Depth is faked by offsetting the back rim. */
export function wheelBack(g: G, x: number, y: number, r: number, ang: number, st: WheelStyle, speed: number) {
  const a0 = g.globalAlpha;
  const d = r * 0.16, bx = x - d * 0.7, by = y - d * 0.5;
  // back disc (mesh)
  const dg = g.createRadialGradient(bx, by, r * 0.1, bx, by, r);
  dg.addColorStop(0, 'rgba(255,255,255,0.06)'); dg.addColorStop(1, 'rgba(255,255,255,0.14)');
  g.fillStyle = dg; g.beginPath(); g.arc(bx, by, r, 0, TAU); g.fill();
  // back spokes
  g.strokeStyle = st.rimDark; g.lineWidth = Math.max(1, r * 0.035); g.lineCap = 'round';
  const blur = Math.min(1, speed / 2.5);
  // Dense repeated detail can alias into apparent reverse motion. On Gerald's
  // wheel, fade it as speed rises and let the unique rim marker carry motion.
  const detail = st.motionDirection === undefined ? 1 : 1 / (1 + speed * speed * 2);
  g.globalAlpha = a0 * ((1 - blur * 0.6) * detail);
  for (let i = 0; i < 6; i++) { const a = ang + (i / 6) * TAU; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(a) * r, by + Math.sin(a) * r); g.stroke(); }
  g.globalAlpha = a0;
  if (blur > 0.2) { g.strokeStyle = `rgba(200,210,230,${blur * 0.12})`; g.lineWidth = r * 0.9; g.beginPath(); g.arc(bx, by, r * 0.5, 0, TAU); g.stroke(); }
  g.strokeStyle = st.rimDark; g.lineWidth = Math.max(1, r * 0.06);
  g.beginPath(); g.arc(bx, by, r, 0, TAU); g.stroke();
  // rungs connecting back rim to front rim
  const n = Math.max(12, Math.min(36, Math.round(r / 3)));
  g.lineWidth = Math.max(0.8, r * 0.028); g.strokeStyle = st.rimDark;
  for (let i = 0; i < n; i++) {
    const a = ang + (i / n) * TAU, c = Math.cos(a), s = Math.sin(a);
    g.globalAlpha = a0 * ((0.55 + 0.45 * Math.max(0, s)) * detail);
    g.beginPath(); g.moveTo(bx + c * r, by + s * r); g.lineTo(x + c * r, y + s * r); g.stroke();
  }
  g.globalAlpha = a0;
}
/** The front rim (drawn over the runner). */
export function wheelFront(g: G, x: number, y: number, r: number, st: WheelStyle) {
  const lg = g.createLinearGradient(x - r, y - r, x + r, y + r);
  lg.addColorStop(0, st.rim); lg.addColorStop(0.5, st.rimDark); lg.addColorStop(1, st.rim);
  if (st.glow) { g.save(); g.shadowColor = st.glow; g.shadowBlur = r * 0.35; }
  g.strokeStyle = lg; g.lineWidth = Math.max(1.5, r * 0.075);
  g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
  if (st.glow) g.restore();
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = Math.max(0.6, r * 0.015);
  g.beginPath(); g.arc(x, y, r - r * 0.03, Math.PI * 1.05, Math.PI * 1.55); g.stroke();
}
export function wheelStand(g: G, x: number, y: number, r: number, st: WheelStyle) {
  const fy = y + r * 1.12, d = r * 0.16;
  shadow(g, x, fy, r * 0.95, r * 0.1, 0.35);
  g.strokeStyle = st.rimDark; g.lineCap = 'round'; g.lineWidth = Math.max(1.5, r * 0.06);
  g.beginPath(); g.moveTo(x - d * 0.7, y - d * 0.5); g.lineTo(x - r * 0.55 - d * 0.7, fy - d * 0.3); g.stroke();
  const sg = g.createLinearGradient(x - r, 0, x + r, 0); sg.addColorStop(0, st.rimDark); sg.addColorStop(0.5, st.rim); sg.addColorStop(1, st.rimDark);
  g.strokeStyle = sg; g.lineWidth = Math.max(2, r * 0.08);
  g.beginPath(); g.moveTo(x, y); g.lineTo(x + r * 0.55, fy); g.moveTo(x, y); g.lineTo(x - r * 0.55, fy); g.stroke();
  g.fillStyle = st.rimDark; rr(g, x - r * 0.75, fy - r * 0.035, r * 1.5, r * 0.07, r * 0.03); g.fill();
  if (r > 55) {
    // Rubber feet, a riveted maker's plate, and visible wear on the stand.
    g.fillStyle = '#453d46'; rr(g, x - r * .73, fy, r * .22, r * .045, 2); g.fill(); rr(g, x + r * .51, fy, r * .22, r * .045, 2); g.fill();
    const px = x + r * .22, py = y + r * .72;
    g.save(); g.translate(px, py); g.rotate(.47); g.fillStyle = '#c9a967'; rr(g, -r * .11, -r * .045, r * .22, r * .09, 2); g.fill();
    g.fillStyle = '#5b4b42'; for (const xx of [-r * .08, r * .08]) { g.beginPath(); g.arc(xx, 0, 1.2, 0, TAU); g.fill(); }
    g.restore();
  }
}
export function hub(g: G, x: number, y: number, r: number, st: WheelStyle) {
  const hg = g.createRadialGradient(x - r * 0.04, y - r * 0.04, 1, x, y, r * 0.12);
  hg.addColorStop(0, '#fff'); hg.addColorStop(1, st.rimDark);
  g.fillStyle = hg; g.beginPath(); g.arc(x, y, r * 0.1, 0, TAU); g.fill();
}
/** A complete wheel with a runner. `runner` draws the hamster with its feet at the wheel's bottom. */
export function wheelWith(g: G, x: number, y: number, r: number, ang: number, st: WheelStyle, speed: number, runner?: (fx: number, fy: number) => void, stand = true) {
  const a0 = g.globalAlpha;
  if (stand) wheelStand(g, x, y, r, st);
  wheelBack(g, x, y, r, ang, st, speed);
  runner?.(x, y + r * 0.94);
  wheelFront(g, x, y, r, st);
  if (st.motionDirection !== undefined) {
    g.save();
    g.strokeStyle = '#ffc85a'; g.lineWidth = Math.max(2, r * 0.055); g.lineCap = 'round';
    // A single bright rim patch breaks rotational symmetry. Its fading trail
    // follows the true direction, including the reversal during rage mode.
    const trail = Math.min(TAU / 4, speed * TAU / 12);
    for (let i = 8; i >= 1; i--) {
      const a = ang - st.motionDirection * trail * i / 8;
      g.globalAlpha = a0 * ((1 - i / 9) * 0.35);
      g.beginPath(); g.arc(x, y, r, a - 0.045, a + 0.045); g.stroke();
    }
    g.globalAlpha = a0;
    g.beginPath(); g.arc(x, y, r, ang - 0.06, ang + 0.06); g.stroke();
    g.restore();
  }
  hub(g, x, y, r, st);
}
