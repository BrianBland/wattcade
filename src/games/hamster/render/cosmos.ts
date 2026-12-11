// Space-era hardware: a rotating globe (continental wheels, core cutaway), the Moon colony, the Sun and its Dyson
// swarm, a chomped Mercury, a cached spiral galaxy, a Kerr black hole and the Big Spin itself.
import { FONT, FURS, STEEL, TAU, glow, hamster, hash, rr, wheelWith, type WheelStyle } from './draw';
import { blit, haze, layer, starfield, type Rect } from './backdrop';
type G = CanvasRenderingContext2D;
type V3 = [number, number, number];

// ---------- backdrop ----------
/** Starfield, a Milky Way band and tinted nebulae; cached per era. */
export function deepSpace(g: G, b: Rect, seed: number, tint: string, tint2: string) {
  layer(g, b, `space-${seed}`, (c) => {
    const { x, y, w, h } = b;
    const bg = c.createLinearGradient(x, y, x + w, y + h); bg.addColorStop(0, '#03030c'); bg.addColorStop(1, '#070414');
    c.fillStyle = bg; c.fillRect(x, y, w, h);
    // Milky Way: a soft diagonal band with dust and dense faint stars
    c.save(); c.translate(x + w / 2, y + h / 2); c.rotate(-0.55 + seed * 0.3); c.translate(-(x + w / 2), -(y + h / 2));
    haze(c, x + w / 2, y + h / 2, w * 0.9, h * 0.09, '170,160,220', 0.09, 22, seed);
    haze(c, x + w / 2, y + h / 2, w * 0.8, h * 0.04, '255,230,200', 0.07, 14, seed + 3);
    for (let i = 0; i < 900; i++) {
      const u = hash(i * 1.3 + seed), v = (hash(i * 2.7 + seed) + hash(i * 5.1 + seed) - 1) * 0.12;
      c.fillStyle = `rgba(255,255,255,${0.15 + hash(i + seed) * 0.35})`; c.fillRect(x - w * 0.2 + u * w * 1.4, y + h / 2 + v * h, 0.8, 0.8);
    }
    for (let i = 0; i < 10; i++) { const u = hash(i * 9 + seed), v = (hash(i * 4 + seed) - 0.5) * 0.06; haze(c, x - w * 0.1 + u * w * 1.2, y + h / 2 + v * h, w * 0.08, h * 0.012, '10,6,20', 0.35, 3, i + seed); }
    c.restore();
    haze(c, x + w * (0.15 + hash(seed) * 0.2), y + h * 0.75, w * 0.35, h * 0.18, tint, 0.07, 12, seed + 11);
    haze(c, x + w * (0.7 + hash(seed + 1) * 0.2), y + h * 0.2, w * 0.3, h * 0.2, tint2, 0.06, 10, seed + 17);
    starfield(c, b, 520, seed);
  });
}

// ---------- globe ----------
/** Earth-frame unit vector for a longitude/latitude. */
const ll = (lon: number, lat: number): V3 => [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
export interface Globe { cx: number; cy: number; R: number; rot: number; tilt: number }
/** Rotate about the axis, tip toward the viewer, then project: [screenX, screenY, depth]. */
function view(o: Globe, v: V3): V3 {
  const c = Math.cos(o.rot), s = Math.sin(o.rot), x = v[0] * c + v[2] * s, z = -v[0] * s + v[2] * c;
  const ct = Math.cos(o.tilt), st = Math.sin(o.tilt), y = v[1] * ct - z * st, z2 = v[1] * st + z * ct;
  return [o.cx + x * o.R, o.cy - y * o.R, z2];
}
const LIGHT: V3 = (() => { const v: V3 = [-0.62, 0.42, 0.66], n = Math.hypot(...v); return [v[0] / n, v[1] / n, v[2] / n]; })();
/** Screen-space lighting for a viewed point (uses the screen-facing normal). */
function lit(o: Globe, p: V3) { return ((p[0] - o.cx) / o.R) * LIGHT[0] - ((p[1] - o.cy) / o.R) * LIGHT[1] + p[2] * LIGHT[2]; }

interface Land { lon: number; lat: number; rx: number; ry: number; col: string; seed: number }
const LANDS: Land[] = [
  { lon: 0.3, lat: 0.75, rx: 1.1, ry: 0.32, col: '#7aa46a', seed: 1 }, // Eurasia
  { lon: 0.45, lat: 0.1, rx: 0.42, ry: 0.5, col: '#c8a86a', seed: 2 }, // Africa
  { lon: -1.75, lat: 0.75, rx: 0.6, ry: 0.36, col: '#6e9c5e', seed: 3 }, // North America
  { lon: -1.05, lat: -0.35, rx: 0.3, ry: 0.5, col: '#5e9a5a', seed: 4 }, // South America
  { lon: 2.35, lat: -0.45, rx: 0.38, ry: 0.22, col: '#c89a5a', seed: 5 }, // Australia
  { lon: 1.4, lat: 0.35, rx: 0.32, ry: 0.22, col: '#8aac6a', seed: 6 },
];
const outline = (L: Land, n = 26): V3[] => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * TAU, k = 0.72 + hash(L.seed * 37 + i) * 0.28 + Math.sin(a * 3 + L.seed) * 0.08;
  return ll(L.lon + Math.cos(a) * L.rx * k / Math.max(0.3, Math.cos(L.lat)), Math.max(-1.5, Math.min(1.5, L.lat + Math.sin(a) * L.ry * k)));
});
const OUTLINES = LANDS.map((l) => outline(l));
/** Fill a set of Earth-frame points, clamping hidden ones to the limb so shapes wrap around the edge. */
function patch(g: G, o: Globe, pts: V3[]) {
  let any = false; g.beginPath();
  pts.forEach((v, i) => {
    let p = view(o, v);
    if (p[2] < 0) { const dx = p[0] - o.cx, dy = p[1] - o.cy, d = Math.hypot(dx, dy) || 1; p = [o.cx + (dx / d) * o.R, o.cy + (dy / d) * o.R, 0]; } else any = true;
    if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]);
  });
  g.closePath(); return any;
}

/** A shaded, rotating Earth. `detail` 0..1 trims clouds and city lights for small globes. */
export function globe(g: G, o: Globe, time: number, detail = 1) {
  const { cx, cy, R } = o;
  // atmosphere halo
  g.save(); g.globalCompositeOperation = 'lighter'; glow(g, cx, cy, R * 1.22, 'rgba(90,160,255,A)', 0.32); g.restore();
  const og = g.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.05, cx, cy, R);
  og.addColorStop(0, '#4ab0ff'); og.addColorStop(0.55, '#1a6ad0'); og.addColorStop(1, '#0a2a70');
  g.fillStyle = og; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
  g.save(); g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.clip();
  // shallow seas around land
  for (const [i, L] of LANDS.entries()) {
    if (patch(g, o, OUTLINES[i])) {
      g.strokeStyle = 'rgba(120,210,255,0.35)'; g.lineWidth = Math.max(1, R * 0.03); g.stroke();
      g.fillStyle = L.col; g.fill();
      g.strokeStyle = 'rgba(40,60,30,0.35)'; g.lineWidth = 1; g.stroke();
    }
  }
  // highlands / deserts for texture
  for (let k = 0; k < (detail > 0.5 ? 18 : 0); k++) {
    const L = LANDS[k % LANDS.length], v = ll(L.lon + (hash(k * 3) - 0.5) * L.rx, L.lat + (hash(k * 5) - 0.5) * L.ry), p = view(o, v);
    if (p[2] < 0.1) continue;
    g.fillStyle = k % 3 ? 'rgba(60,90,50,0.35)' : 'rgba(220,190,130,0.35)';
    g.beginPath(); g.ellipse(p[0], p[1], R * 0.06 * p[2] + 1, R * 0.035, 0, 0, TAU); g.fill();
  }
  // ice caps
  for (const pole of [1, -1]) {
    const pts = Array.from({ length: 30 }, (_, i) => ll((i / 30) * TAU, pole * (1.2 + hash(i + pole * 9) * 0.08)));
    if (patch(g, o, pts)) { g.fillStyle = '#f4f8ff'; g.fill(); }
  }
  // clouds drift a little faster than the ground
  if (detail > 0) {
    const co: Globe = { ...o, rot: o.rot * 1.35 + time * 0.01 };
    for (let k = 0; k < Math.round(16 * detail); k++) {
      const lon = hash(k * 7) * TAU, lat = (hash(k * 11) - 0.5) * 2.2, len = 3 + Math.floor(hash(k * 13) * 4);
      for (let j = 0; j < len; j++) {
        const v0 = ll(lon + j * 0.1, lat + Math.sin(j * 0.9 + k) * 0.06), p = view(co, v0); if (p[2] < 0.05) continue;
        const q = view(co, ll(lon + j * 0.1 + 0.05, lat)), ang = Math.atan2(q[1] - p[1], q[0] - p[0]), rr2 = R * (0.07 + hash(k + j) * 0.05);
        const cg = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], rr2);
        cg.addColorStop(0, `rgba(255,255,255,${0.6 * Math.min(1, p[2] * 2)})`); cg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = cg; g.save(); g.translate(p[0], p[1]); g.rotate(ang); g.scale(1, 0.25 + 0.4 * p[2]); g.translate(-p[0], -p[1]);
        g.beginPath(); g.arc(p[0], p[1], rr2, 0, TAU); g.fill(); g.restore();
      }
    }
  }
  // day/night terminator, then city lights on the night side
  const lg = g.createLinearGradient(cx + LIGHT[0] * R, cy - LIGHT[1] * R, cx - LIGHT[0] * R, cy + LIGHT[1] * R);
  lg.addColorStop(0, 'rgba(255,250,230,0.16)'); lg.addColorStop(0.45, 'rgba(0,0,0,0)'); lg.addColorStop(0.62, 'rgba(2,4,20,0.55)'); lg.addColorStop(1, 'rgba(2,4,20,0.88)');
  g.fillStyle = lg; g.fillRect(cx - R, cy - R, R * 2, R * 2);
  if (detail > 0.5) for (let k = 0; k < 140; k++) {
    const L = LANDS[k % 4], v = ll(L.lon + (hash(k * 13) - 0.5) * L.rx * 1.4, L.lat + (hash(k * 17) - 0.5) * L.ry * 1.4), p = view(o, v);
    if (p[2] < 0.05 || lit(o, p) > -0.1) continue;
    g.fillStyle = `rgba(255,${200 + Math.round(hash(k) * 40)},120,${0.6 + hash(k + 1) * 0.4})`; g.fillRect(p[0], p[1], 1.4, 1.4);
  }
  g.restore();
  // fresnel rim
  const rg = g.createRadialGradient(cx, cy, R * 0.82, cx, cy, R);
  rg.addColorStop(0, 'rgba(120,200,255,0)'); rg.addColorStop(1, 'rgba(150,215,255,0.45)');
  g.fillStyle = rg; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
}

/** Continental Wheel: a rail-and-spoke wheel lying on a continent, turning with the rider. */
export function continentalWheel(g: G, o: Globe, lon: number, lat: number, rho: number, spin: number, time: number, running: boolean) {
  const C = ll(lon, lat), E: V3 = [Math.cos(lon), 0, -Math.sin(lon)], N: V3 = [-Math.sin(lat) * Math.sin(lon), Math.cos(lat), -Math.sin(lat) * Math.cos(lon)];
  const at = (th: number, r = rho): V3 => { const c = Math.cos(r), s = Math.sin(r); return [C[0] * c + s * (Math.cos(th) * E[0] + Math.sin(th) * N[0]), C[1] * c + s * (Math.cos(th) * E[1] + Math.sin(th) * N[1]), C[2] * c + s * (Math.cos(th) * E[2] + Math.sin(th) * N[2])]; };
  const hub = view(o, C); if (hub[2] < -0.2) return;
  const seg = 48;
  g.save(); g.beginPath(); g.arc(o.cx, o.cy, o.R, 0, TAU); g.clip(); g.lineCap = 'round';
  for (const [col, lw] of [['rgba(20,16,30,0.6)', 5], ['#d9b060', 3], ['#fff0c0', 1]] as Array<[string, number]>) {
    g.strokeStyle = col; g.lineWidth = lw * Math.max(0.6, o.R / 160);
    let down = false; g.beginPath();
    for (let i = 0; i <= seg; i++) { const p = view(o, at((i / seg) * TAU)); if (p[2] < 0) { down = false; continue; } if (down) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); down = true; }
    g.stroke();
  }
  g.strokeStyle = 'rgba(230,236,248,0.85)'; g.lineWidth = Math.max(1, o.R / 140);
  for (let k = 0; k < 8; k++) {
    const p = view(o, at(spin * 0.25 + (k / 8) * TAU)); if (p[2] < 0 || hub[2] < 0) continue;
    g.beginPath(); g.moveTo(hub[0], hub[1]); g.lineTo(p[0], p[1]); g.stroke();
  }
  if (hub[2] > 0) { g.fillStyle = '#fff6d0'; g.beginPath(); g.arc(hub[0], hub[1], Math.max(2, o.R * 0.02), 0, TAU); g.fill(); }
  // a runner on the rim, at the point currently nearest the bottom of the screen
  let best: V3 | null = null;
  for (let i = 0; i < seg; i++) { const p = view(o, at((i / seg) * TAU)); if (p[2] > 0.15 && (!best || p[1] > best[1])) best = p; }
  if (best && o.R > 60) hamster(g, best[0], best[1] + 1, Math.max(9, o.R * 0.075), spin * 6, { fur: FURS.gerald, noShadow: true, sleep: !running }, time);
  g.restore();
}

/** Planetary Core Wheel: a wedge cut out of the globe showing crust, mantle, core, and the wheel in the middle. */
export function coreCutaway(g: G, o: Globe, spin: number, speed: number, time: number, running: boolean, style: WheelStyle = STEEL) {
  const { cx, cy, R } = o, a0 = -Math.PI * 0.5 - 0.08, a1 = 0.12;
  g.save();
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.moveTo(cx + 3, cy + 4); g.arc(cx + 3, cy + 4, R * 0.99, a0, a1); g.closePath(); g.fill();
  const bands: Array<[number, string, string]> = [[1, '#6a4a3a', '#4a3226'], [0.95, '#e06a30', '#a8381a'], [0.58, '#ffb040', '#e07a20'], [0.32, '#fff4c0', '#ffd070']];
  for (const [rf, c1, c2] of bands) {
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, R * rf); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
    g.fillStyle = gr; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R * rf * 0.995, a0, a1); g.closePath(); g.fill();
  }
  // convection swirls in the mantle
  g.strokeStyle = 'rgba(255,220,150,0.35)'; g.lineWidth = 1.2;
  for (let k = 0; k < 5; k++) { const a = a0 + (k + 0.5) / 5 * (a1 - a0), r = R * 0.76; g.beginPath(); g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, R * 0.07, time * (running ? 0.8 : 0) + k, time * (running ? 0.8 : 0) + k + 4); g.stroke(); }
  g.save(); g.globalCompositeOperation = 'lighter'; glow(g, cx, cy, R * 0.45, 'rgba(255,200,90,A)', running ? 0.35 : 0.12); g.restore();
  // cut faces
  g.strokeStyle = 'rgba(40,20,10,0.6)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R); g.lineTo(cx, cy); g.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R); g.stroke();
  // the wheel itself, clipped to the cut
  g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R * 0.3, a0 - 0.6, a1 + 0.6); g.closePath(); g.clip();
  const wr = R * 0.15, wx = cx + R * 0.13, wy = cy - R * 0.13;
  wheelWith(g, wx, wy, wr, spin * 1.5, { ...style, rim: '#fff2c0', rimDark: '#c07020', glow: 'rgba(255,200,80,1)' }, speed, (fx, fy) =>
    hamster(g, fx, fy, wr * 0.75, spin * 6, { fur: FURS.golden, noShadow: true, sleep: !running }, time), false);
  g.restore();
}

/** The Moon with the colony: glass domes, lit corridors and its own little wheel tower. */
export function moonColony(g: G, mx: number, my: number, mr: number, domes: number, spin: number, speed: number, time: number, running: boolean, style: WheelStyle = STEEL) {
  const mg = g.createRadialGradient(mx - mr * 0.35, my - mr * 0.35, mr * 0.1, mx, my, mr);
  mg.addColorStop(0, '#f4f2ea'); mg.addColorStop(0.7, '#b0aea6'); mg.addColorStop(1, '#5a5a58');
  g.fillStyle = mg; g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.fill();
  g.save(); g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.clip();
  for (let k = 0; k < 9; k++) {
    const px = mx + (hash(k * 3) - 0.5) * mr * 1.6, py = my + (hash(k * 5) - 0.5) * mr * 1.6, r = mr * (0.08 + hash(k + 2) * 0.12);
    g.fillStyle = 'rgba(70,70,70,0.25)'; g.beginPath(); g.arc(px, py, r, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1; g.beginPath(); g.arc(px, py, r, Math.PI * 0.9, Math.PI * 1.6); g.stroke();
  }
  const sh = g.createLinearGradient(mx - mr, my - mr, mx + mr, my + mr); sh.addColorStop(0.5, 'rgba(0,0,10,0)'); sh.addColorStop(1, 'rgba(0,0,10,0.7)');
  g.fillStyle = sh; g.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
  g.restore();
  // domes along the sunlit upper limb
  for (let k = 0; k < domes; k++) {
    const a = -Math.PI * 0.5 - 0.75 + k * 0.42, px = mx + Math.cos(a) * mr * 0.97, py = my + Math.sin(a) * mr * 0.97, dr = mr * 0.2;
    g.save(); g.translate(px, py); g.rotate(a + Math.PI / 2);
    if (running) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, 0, -dr * 0.4, dr * 1.6, 'rgba(255,210,140,A)', 0.4); g.restore(); }
    const dg = g.createRadialGradient(-dr * 0.3, -dr * 0.6, 1, 0, 0, dr); dg.addColorStop(0, 'rgba(255,255,255,0.75)'); dg.addColorStop(1, 'rgba(140,200,255,0.3)');
    g.fillStyle = running ? 'rgba(255,214,140,0.55)' : 'rgba(80,90,110,0.6)'; g.beginPath(); g.arc(0, 0, dr * 0.85, Math.PI, TAU); g.fill();
    g.fillStyle = dg; g.beginPath(); g.arc(0, 0, dr, Math.PI, TAU); g.fill();
    g.strokeStyle = 'rgba(230,240,255,0.7)'; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, dr, Math.PI, TAU); g.moveTo(-dr * 0.5, 0); g.lineTo(-dr * 0.5, -dr * 0.86); g.moveTo(dr * 0.5, 0); g.lineTo(dr * 0.5, -dr * 0.86); g.stroke();
    g.fillStyle = '#8a8c94'; g.fillRect(-dr * 1.1, -1, dr * 2.2, 3);
    g.restore();
  }
  if (domes) {
    // a wheel on a lattice tower at the pole
    const tx = mx - mr * 0.12, ty = my - mr * 0.98, H = mr * 0.5;
    g.strokeStyle = '#9aa0ae'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(tx - 4, ty + 3); g.lineTo(tx, ty - H); g.lineTo(tx + 4, ty + 3); g.stroke();
    wheelWith(g, tx, ty - H - mr * 0.2, mr * 0.22, spin * 2, style, speed, (fx, fy) => hamster(g, fx, fy, mr * 0.17, spin * 6, { fur: FURS.white, noShadow: true, sleep: !running }, time), false);
  }
}

// ---------- star ----------
/** The Sun: cached granulated disk with limb darkening, live corona streamers and prominence loops. */
export function sun(g: G, cx: number, cy: number, R: number, time: number, running: boolean) {
  g.save(); g.globalCompositeOperation = 'lighter';
  glow(g, cx, cy, R * 5, 'rgba(255,110,30,A)', 0.22); glow(g, cx, cy, R * 2.4, 'rgba(255,180,80,A)', 0.45); glow(g, cx, cy, R * 1.5, 'rgba(255,240,200,A)', 0.5);
  for (let i = 0; i < 16; i++) {
    const a = time * 0.04 + (i / 16) * TAU + hash(i) * 0.3, L = R * (1.7 + hash(i + 3) * 1.4), wob = Math.sin(time * 0.6 + i) * R * 0.22;
    g.save(); g.translate(cx, cy); g.rotate(a);
    const fl = g.createLinearGradient(R, 0, L, 0); fl.addColorStop(0, 'rgba(255,210,130,0.3)'); fl.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = fl; g.beginPath(); g.moveTo(R * 0.85, -R * 0.2); g.quadraticCurveTo(R * 1.8, wob, L, 0); g.quadraticCurveTo(R * 1.8, -wob, R * 0.85, R * 0.2); g.fill(); g.restore();
  }
  g.restore();
  // prominences: glowing loops arching off the limb
  for (let k = 0; k < 3; k++) {
    const a = -2.3 + k * 2.1 + Math.sin(time * 0.1 + k) * 0.05, h = R * (0.13 + 0.03 * Math.sin(time * (running ? 0.9 : 0.2) + k * 2)), sp = 0.16;
    const p0 = [cx + Math.cos(a - sp) * R, cy + Math.sin(a - sp) * R], p1 = [cx + Math.cos(a + sp) * R, cy + Math.sin(a + sp) * R], c = [cx + Math.cos(a) * (R + h * 2), cy + Math.sin(a) * (R + h * 2)];
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (const [lw, col] of [[R * 0.1, 'rgba(255,90,40,0.25)'], [R * 0.045, 'rgba(255,150,70,0.6)'], [R * 0.018, 'rgba(255,230,160,0.9)']] as Array<[number, string]>) {
      g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(p0[0], p0[1]); g.quadraticCurveTo(c[0], c[1], p1[0], p1[1]); g.stroke();
    }
    g.restore();
  }
  const S = R * 2;
  g.save(); g.translate(cx, cy); g.rotate(time * 0.01);
  blit(g, 'sun-disk', -R, -R, S, S, (c) => {
    const dg = c.createRadialGradient(R * 0.85, R * 0.85, 1, R, R, R); dg.addColorStop(0, '#fffef0'); dg.addColorStop(0.55, '#fff0a0'); dg.addColorStop(0.9, '#ffb838'); dg.addColorStop(1, '#ff8a20');
    c.fillStyle = dg; c.beginPath(); c.arc(R, R, R, 0, TAU); c.fill();
    c.save(); c.beginPath(); c.arc(R, R, R, 0, TAU); c.clip();
    for (let i = 0; i < 700; i++) {
      const a = hash(i * 1.1) * TAU, d = Math.sqrt(hash(i * 2.3)) * R, px = R + Math.cos(a) * d, py = R + Math.sin(a) * d, r = R * (0.03 + hash(i * 3.7) * 0.035);
      c.fillStyle = hash(i) > 0.5 ? 'rgba(255,255,230,0.22)' : 'rgba(220,120,20,0.16)';
      c.beginPath(); c.arc(px, py, r, 0, TAU); c.fill();
    }
    for (let k = 0; k < 4; k++) { const a = hash(k + 40) * TAU, d = R * (0.3 + hash(k + 41) * 0.5), px = R + Math.cos(a) * d, py = R + Math.sin(a) * d; c.fillStyle = 'rgba(120,50,10,0.55)'; c.beginPath(); c.arc(px, py, R * 0.05, 0, TAU); c.fill(); c.fillStyle = 'rgba(160,70,10,0.3)'; c.beginPath(); c.arc(px, py, R * 0.09, 0, TAU); c.fill(); }
    const limb = c.createRadialGradient(R, R, R * 0.6, R, R, R); limb.addColorStop(0, 'rgba(255,120,20,0)'); limb.addColorStop(1, 'rgba(220,80,10,0.55)');
    c.fillStyle = limb; c.fillRect(0, 0, S, S);
    c.restore();
  });
  g.restore();
}

const BANDS = [{ tilt: -0.42, k: 0.26 }, { tilt: 0.18, k: 0.32 }, { tilt: 0.62, k: 0.22 }];
/** Dyson swarm panels on three inclined bands; draw back then front around the Sun. */
export function swarm(g: G, cx: number, cy: number, R: number, n: number, time: number, front: boolean, rgb: boolean, hue: number) {
  for (let i = 0; i < n; i++) {
    const band = BANDS[i % 3], r2 = R * (1.75 + hash(i) * 1.9), tilt = band.tilt + (hash(i + 3) - 0.5) * 0.12, sp = 0.35 / Math.sqrt(r2 / R), a = time * sp + hash(i + 7) * TAU;
    const sa = Math.sin(a); if ((sa > 0) !== front) continue;
    const ex = Math.cos(a) * r2, ey = sa * r2 * band.k, c = Math.cos(tilt), s = Math.sin(tilt);
    const px = cx + ex * c - ey * s, py = cy + ex * s + ey * c, sz = (front ? 3.4 : 2.4) * (0.8 + hash(i + 5) * 0.5);
    const facing = Math.cos(a * 2 + i), glint = Math.max(0, Math.cos(a * 3 + time * 0.5)) ** 10;
    g.save(); g.translate(px, py); g.rotate(tilt + a * 0.5);
    g.fillStyle = rgb ? `hsl(${(hue + i * 3) % 360},80%,${front ? 55 : 35}%)` : front ? `rgb(${30 + glint * 200},${50 + glint * 190},${110 + glint * 140})` : 'rgba(120,110,100,0.55)';
    g.fillRect(-sz, -sz * 0.6 * Math.abs(facing) - 0.4, sz * 2, sz * 1.2 * Math.abs(facing) + 0.8);
    if (front) { g.strokeStyle = 'rgba(230,190,110,0.85)'; g.lineWidth = 0.7; g.strokeRect(-sz, -sz * 0.6 * Math.abs(facing) - 0.4, sz * 2, sz * 1.2 * Math.abs(facing) + 0.8); }
    g.restore();
    if (glint > 0.6 && front) { g.fillStyle = '#fff'; g.fillRect(px - 0.5, py - 5, 1, 10); g.fillRect(px - 5, py - 0.5, 10, 1); }
  }
}
/** A hexagonal collector with a hamster wheel at its hub: the Dyson Swarm Wheel up close. */
export function collector(g: G, x: number, y: number, s: number, ang: number, spin: number, speed: number, time: number, running: boolean, style: WheelStyle = STEEL) {
  g.save(); g.translate(x, y); g.rotate(ang);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU, hx = Math.cos(a) * s * 0.95, hy = Math.sin(a) * s * 0.95;
    g.save(); g.translate(hx, hy); g.rotate(a);
    g.fillStyle = '#1e3a6a'; g.beginPath(); for (let j = 0; j < 6; j++) { const b2 = (j / 6) * TAU + Math.PI / 6; const px = Math.cos(b2) * s * 0.5, py = Math.sin(b2) * s * 0.5; if (j) g.lineTo(px, py); else g.moveTo(px, py); } g.closePath(); g.fill();
    g.strokeStyle = '#d9b060'; g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = 'rgba(140,190,255,0.5)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(-s * 0.4, 0); g.lineTo(s * 0.4, 0); g.moveTo(0, -s * 0.4); g.lineTo(0, s * 0.4); g.stroke();
    const gl = Math.max(0, Math.cos(time * 0.7 + k)) ** 12;
    if (gl > 0.05) { g.fillStyle = `rgba(255,255,255,${gl * 0.7})`; g.beginPath(); g.arc(0, 0, s * 0.2, 0, TAU); g.fill(); }
    g.restore();
  }
  g.restore();
  wheelWith(g, x, y, s * 0.42, spin * 1.4, style, speed, (fx, fy) => hamster(g, fx, fy, s * 0.32, spin * 6, { fur: FURS.gerald, noShadow: true, sleep: !running }, time), false);
}

/** Mercury mid-disassembly: a cratered world with a molten bite, a debris stream and a mining tug. */
export function mercury(g: G, x: number, y: number, r: number, tx: number, ty: number, time: number, running: boolean, crews: number) {
  const bite = 0.85;
  // debris stream toward the swarm
  for (let k = 0; k < 26 && running; k++) {
    const p = (time * 0.12 + k / 26) % 1, q = 1 - p, mx = (x + tx) / 2, my = Math.min(y, ty) - r * 3;
    const px = q * q * x + 2 * q * p * mx + p * p * tx, py = q * q * y + 2 * q * p * my + p * p * ty;
    g.fillStyle = k % 3 ? `rgba(190,170,150,${0.9 * q})` : `rgba(255,160,80,${0.9 * q})`;
    g.fillRect(px + (hash(k) - 0.5) * 6, py + (hash(k + 1) - 0.5) * 6, 2 + hash(k + 2) * 2, 2);
  }
  g.save(); g.translate(x, y);
  g.save(); g.globalCompositeOperation = 'lighter'; glow(g, r * 0.5, -r * 0.2, r * 1.1, 'rgba(255,130,50,A)', 0.4); g.restore();
  const mg = g.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r); mg.addColorStop(0, '#d8ccc0'); mg.addColorStop(0.7, '#8a7a6e'); mg.addColorStop(1, '#4a3e38');
  g.fillStyle = mg; g.beginPath(); g.moveTo(0, 0);
  g.arc(0, 0, r, -bite * 0.5 + 0.0, TAU - bite * 0.5 - bite);
  // jagged bite edge
  for (let i = 0; i <= 8; i++) { const t = i / 8, a = TAU - bite * 1.5 + t * bite, d = r * (0.35 + (i % 2) * 0.18 + Math.sin(t * Math.PI) * 0.2); g.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
  g.closePath(); g.fill();
  g.save(); g.clip();
  for (let k = 0; k < 7; k++) { const px = (hash(k * 3 + 50) - 0.6) * r * 1.4, py = (hash(k * 5 + 50) - 0.5) * r * 1.6, cr = r * (0.08 + hash(k) * 0.1); g.fillStyle = 'rgba(40,30,30,0.3)'; g.beginPath(); g.arc(px, py, cr, 0, TAU); g.fill(); }
  g.restore();
  // molten interior in the bite
  const ig = g.createRadialGradient(r * 0.25, -r * 0.2, 1, r * 0.25, -r * 0.2, r * 0.6); ig.addColorStop(0, '#fff0a0'); ig.addColorStop(0.5, '#ff8a30'); ig.addColorStop(1, 'rgba(160,40,10,0)');
  g.fillStyle = ig; g.beginPath(); g.arc(r * 0.25, -r * 0.2, r * 0.55, 0, TAU); g.fill();
  g.restore();
  // mining tugs with tractor beams
  for (let k = 0; k < crews; k++) {
    const a = -0.9 + k * 0.55 + Math.sin(time * 0.5 + k) * 0.05, sx = x + Math.cos(a) * r * 1.9, sy = y + Math.sin(a) * r * 1.9;
    if (running) {
      g.save(); g.globalCompositeOperation = 'lighter';
      const bg = g.createLinearGradient(sx, sy, x, y); bg.addColorStop(0, 'rgba(140,255,200,0.4)'); bg.addColorStop(1, 'rgba(140,255,200,0)');
      g.fillStyle = bg; g.beginPath(); g.moveTo(sx, sy); g.lineTo(x + Math.cos(a + 0.3) * r * 0.6, y + Math.sin(a + 0.3) * r * 0.6); g.lineTo(x + Math.cos(a - 0.3) * r * 0.6, y + Math.sin(a - 0.3) * r * 0.6); g.closePath(); g.fill();
      g.restore();
    }
    g.save(); g.translate(sx, sy); g.rotate(a + Math.PI);
    g.fillStyle = '#c99a4a'; rr(g, -7, -4, 14, 8, 3); g.fill();
    g.fillStyle = '#7ad0ff'; g.beginPath(); g.arc(3, 0, 2.4, 0, TAU); g.fill();
    g.fillStyle = '#5a5e6c'; g.fillRect(-9, -5, 3, 10);
    g.restore();
  }
}

// ---------- galaxy ----------
/** A face-on spiral galaxy painted once into a sprite, then drawn tilted and turning. */
export function spiralGalaxy(g: G, cx: number, cy: number, R: number, ang: number, squash: number) {
  const S = Math.ceil(R * 2.2);
  g.save(); g.translate(cx, cy); g.scale(1, squash); g.rotate(ang);
  g.globalCompositeOperation = 'lighter';
  blit(g, 'galaxy', -S / 2, -S / 2, S, S, (c) => {
    const o = S / 2;
    c.globalCompositeOperation = 'lighter';
    const halo = c.createRadialGradient(o, o, 0, o, o, R); halo.addColorStop(0, 'rgba(255,220,170,0.5)'); halo.addColorStop(0.25, 'rgba(200,170,220,0.18)'); halo.addColorStop(1, 'rgba(60,60,140,0)');
    c.fillStyle = halo; c.beginPath(); c.arc(o, o, R, 0, TAU); c.fill();
    const arms = 2, wind = 2.6;
    // diffuse arm glow
    for (let k = 0; k < 900; k++) {
      const arm = k % arms, d = 0.08 + 0.92 * Math.pow(hash(k * 1.7), 0.8), a = arm * (TAU / arms) + Math.log(1 + d * 6) * wind + (hash(k + 1) - 0.5) * 0.5;
      const px = o + Math.cos(a) * d * R, py = o + Math.sin(a) * d * R, r = R * (0.05 + 0.06 * (1 - d));
      const gr = c.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, d < 0.3 ? 'rgba(255,210,150,0.06)' : 'rgba(140,160,255,0.05)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gr; c.fillRect(px - r, py - r, r * 2, r * 2);
    }
    // stars
    for (let k = 0; k < 9000; k++) {
      const arm = k % arms, d = 0.04 + 0.96 * Math.pow(hash(k * 2.3 + 1), 0.75), spread = (hash(k * 3.1 + 2) + hash(k * 4.7 + 3) - 1) * (0.18 + 0.5 * (1 - d));
      const inArm = hash(k * 5.9) > 0.18, a = inArm ? arm * (TAU / arms) + Math.log(1 + d * 6) * wind + spread : hash(k * 6.1) * TAU;
      const px = o + Math.cos(a) * d * R, py = o + Math.sin(a) * d * R, t = hash(k * 7.7);
      c.fillStyle = d < 0.22 ? `rgba(255,230,190,${0.5 + t * 0.5})` : t > 0.8 ? 'rgba(170,200,255,0.9)' : t > 0.65 ? 'rgba(255,190,230,0.8)' : `rgba(220,215,255,${0.35 + t * 0.4})`;
      const sz = t > 0.97 ? 1.8 : 1; c.fillRect(px, py, sz, sz);
    }
    // pink star-forming knots along the arms
    for (let k = 0; k < 40; k++) {
      const arm = k % arms, d = 0.3 + hash(k + 90) * 0.6, a = arm * (TAU / arms) + Math.log(1 + d * 6) * wind + (hash(k + 91) - 0.5) * 0.2;
      const px = o + Math.cos(a) * d * R, py = o + Math.sin(a) * d * R, r = R * 0.025;
      const gr = c.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, 'rgba(255,120,200,0.55)'); gr.addColorStop(1, 'rgba(255,120,200,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(px, py, r, 0, TAU); c.fill();
    }
    // bulge
    const bg = c.createRadialGradient(o, o, 0, o, o, R * 0.24); bg.addColorStop(0, 'rgba(255,250,230,0.95)'); bg.addColorStop(0.4, 'rgba(255,210,140,0.55)'); bg.addColorStop(1, 'rgba(255,170,90,0)');
    c.fillStyle = bg; c.beginPath(); c.arc(o, o, R * 0.24, 0, TAU); c.fill();
    // dust lanes on the inner edge of each arm
    c.globalCompositeOperation = 'source-over';
    for (let k = 0; k < 500; k++) {
      const arm = k % arms, d = 0.12 + 0.75 * hash(k * 8.3), a = arm * (TAU / arms) + Math.log(1 + d * 6) * wind - 0.22 + (hash(k * 9.1) - 0.5) * 0.08;
      c.fillStyle = 'rgba(10,4,16,0.22)'; c.beginPath(); c.arc(o + Math.cos(a) * d * R, o + Math.sin(a) * d * R, R * 0.012 + hash(k) * R * 0.01, 0, TAU); c.fill();
    }
  });
  g.restore();
}
/** Point on the galaxy's arm `arm` at fraction `d`, in screen space (matches `spiralGalaxy`). */
export function armPoint(cx: number, cy: number, R: number, ang: number, squash: number, arm: number, d: number) {
  const a = arm * Math.PI + Math.log(1 + d * 6) * 2.6 + ang;
  return { x: cx + Math.cos(a) * d * R, y: cy + Math.sin(a) * d * R * squash };
}

/** Kerr black hole: lensed back disk, shadow, photon ring, Doppler-bright front disk and a wheel riding the ergosphere. */
export function blackHole(g: G, x: number, y: number, r: number, spin: number, speed: number, time: number, running: boolean, style: WheelStyle = STEEL) {
  const tilt = -0.18, k = 0.26;
  const wheelAt = (front: boolean) => {
    const a = spin * 0.08, sa = Math.sin(a); if ((sa > 0) !== front) return;
    const wx = x + Math.cos(a) * r * 3.3, wy = y + sa * r * 3.3 * k;
    wheelWith(g, wx, wy, r * 0.42, spin * 1.5, { ...style, glow: 'rgba(255,170,80,1)' }, speed, (fx, fy) => hamster(g, fx, fy, r * 0.32, spin * 6, { fur: FURS.gerald, noShadow: true, sleep: !running }, time), false);
  };
  wheelAt(false);
  g.save(); g.translate(x, y); g.rotate(tilt);
  g.save(); g.globalCompositeOperation = 'lighter';
  glow(g, 0, 0, r * 4.5, 'rgba(255,140,60,A)', 0.25);
  // back of the disk, lensed up over the top of the shadow
  for (const [lw, col] of [[r * 0.9, 'rgba(255,120,40,0.25)'], [r * 0.45, 'rgba(255,190,110,0.55)'], [r * 0.16, 'rgba(255,240,200,0.8)']] as Array<[number, string]>) {
    g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.ellipse(0, 0, r * 1.55, r * 1.35, 0, Math.PI * 1.04, Math.PI * 1.96); g.stroke();
  }
  // far half of the flat disk
  for (let i = 0; i < 5; i++) { g.strokeStyle = `rgba(255,${160 + i * 18},${80 + i * 25},${0.18 + i * 0.05})`; g.lineWidth = r * 0.35; g.beginPath(); g.ellipse(0, 0, r * (1.5 + i * 0.4), r * (1.5 + i * 0.4) * k, 0, Math.PI, TAU); g.stroke(); }
  g.restore();
  g.fillStyle = '#000'; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  g.save(); g.globalCompositeOperation = 'lighter';
  g.strokeStyle = 'rgba(255,230,180,0.9)'; g.lineWidth = Math.max(1, r * 0.06); g.beginPath(); g.arc(0, 0, r * 1.04, 0, TAU); g.stroke();
  // near half of the disk: Doppler-bright on the approaching (left) side, with streaming knots
  for (let i = 0; i < 5; i++) {
    const rr2 = r * (1.5 + i * 0.4), gr = g.createLinearGradient(-rr2, 0, rr2, 0);
    gr.addColorStop(0, `rgba(255,245,220,${0.55 - i * 0.07})`); gr.addColorStop(0.5, `rgba(255,170,80,${0.4 - i * 0.05})`); gr.addColorStop(1, `rgba(200,70,30,${0.25 - i * 0.03})`);
    g.strokeStyle = gr; g.lineWidth = r * 0.35; g.beginPath(); g.ellipse(0, 0, rr2, rr2 * k, 0, 0, Math.PI); g.stroke();
  }
  for (let j = 0; j < 14 && running; j++) {
    const d = r * (1.6 + hash(j) * 1.6), a = (time * (2.2 / Math.sqrt(d / r)) + hash(j + 4) * TAU) % TAU;
    if (Math.sin(a) < 0) continue;
    glow(g, Math.cos(a) * d, Math.sin(a) * d * k, r * 0.18, 'rgba(255,240,210,A)', 0.7);
  }
  // relativistic jets
  for (const s of [-1, 1]) {
    const jg = g.createLinearGradient(0, 0, 0, s * r * 6); jg.addColorStop(0, 'rgba(160,200,255,0.5)'); jg.addColorStop(1, 'rgba(160,200,255,0)');
    g.fillStyle = jg; g.beginPath(); g.moveTo(-r * 0.12, 0); g.lineTo(-r * 0.5, s * r * 6); g.lineTo(r * 0.5, s * r * 6); g.lineTo(r * 0.12, 0); g.closePath(); g.fill();
  }
  g.restore(); g.restore();
  wheelAt(true);
}

/** The Big Spin: the universe's own wheel around everything, with a ghostly Gerald on the tread. */
export function bigSpin(g: G, cx: number, cy: number, R: number, spin: number, time: number, running: boolean, rgb: boolean, hue: number) {
  const col = (a: number) => rgb ? `hsla(${hue % 360},90%,70%,${a})` : `rgba(255,220,150,${a})`;
  // ghost Gerald, enormous and faint, running behind the galaxy: eight cached frames of his stride
  const gs = R * 1.15, frame = running ? Math.floor((spin * 0.5) % 8 + 8) % 8 : 0;
  g.save(); g.globalAlpha = 0.13;
  blit(g, `ghost-${frame}`, cx - gs * 0.8, cy + R * 0.62 - gs * 0.9, gs * 1.6, gs, (c) => hamster(c, gs * 0.8, gs * 0.92, gs, (frame / 8) * TAU, { fur: FURS.golden, noShadow: true, sleep: !running }, 0));
  g.restore();
  g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  // spokes from the galactic core
  for (let k = 0; k < 12; k++) {
    const a = spin * 0.03 + (k / 12) * TAU, gr = g.createLinearGradient(cx, cy, cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    gr.addColorStop(0, col(0)); gr.addColorStop(0.4, col(0.04)); gr.addColorStop(1, col(0.22));
    g.strokeStyle = gr; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke();
  }
  // the rim: twin rails with rungs between them, like Gerald's
  for (const [rr2, lw, a] of [[R, 6, 0.18], [R * 1.07, 6, 0.14], [R, 1.5, 0.6], [R * 1.07, 1.5, 0.5]] as Array<[number, number, number]>) {
    g.strokeStyle = col(a); g.lineWidth = lw; g.beginPath(); g.arc(cx, cy, rr2, 0, TAU); g.stroke();
  }
  g.strokeStyle = col(0.35); g.lineWidth = 1.5;
  for (let k = 0; k < 72; k++) { const a = spin * 0.03 + (k / 72) * TAU; g.beginPath(); g.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.lineTo(cx + Math.cos(a) * R * 1.07, cy + Math.sin(a) * R * 1.07); g.stroke(); }
  g.restore();
}
