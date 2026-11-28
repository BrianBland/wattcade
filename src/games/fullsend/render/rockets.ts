import type { G } from '../../warmup/render/biomes';
import type { RocketId } from '../rockets';

/**
 * Rocket art (`rockets.ts` lists them and their unlocks). Each rocket has its own body and its own exhaust; all of them
 * scale the plume with `power` (0..3: a weak puff when slow and easy, a roaring plume flat out or jetting).
 * Body coordinates are the road bike's (road at y = 0, saddle at (-3.6, -13.3), rear axle at (-8, -5.5)); `drawRocket`
 * moves the body to the actual bike's saddle and runs the rack from its rear axle.
 */
type Pt = [number, number];
const rect = (g: G, c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
const poly = (g: G, c: string, pts: Pt[]) => { g.fillStyle = c; g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fill(); };
const seg = (g: G, c: string, w: number, a: Pt, b: Pt) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.lineCap = 'butt'; };
const dot = (g: G, c: string, x: number, y: number, r: number) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
/** Deterministic 0..1 noise per (i, k) so sparks and embers don't need a random source. */
const n01 = (i: number, k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

/** Where the rocket mounts on a bike: its rear axle and the top of its seat post (rider-local). */
export interface RocketMount { axle: Pt; seat: Pt }
export const ROAD_MOUNT: RocketMount = { axle: [-8, -5.5], seat: [-3.6, -13.3] };
/** The mount for a bike from its rider geometry (hip ≈ saddle, hitch = rear axle x). */
export function mountFor(def: { hip: [number, number]; hitch?: number; bb?: [number, number] } | undefined): RocketMount {
  if (!def) return ROAD_MOUNT;
  const seat: Pt = [def.hip[0], def.hip[1] + 0.7];
  const axle: Pt = [def.hitch ?? seat[0] - 4.4, Math.min(-1.5, def.bb?.[1] ?? seat[1] + 7.8)];
  return { axle, seat };
}

interface Plume { outer: string; mid: string; core: string; tip: string; smoke: string | null; width?: number; reach?: number }
const FLAME: Plume = { outer: '#ff9020', mid: '#ff5a14', core: '#ffd23b', tip: '#ffffff', smoke: '#c8ccd6' };

/** Flame length (px) for a power. */
const flameLen = (P: number, t: number, v: number, reach = 1) => (P * (16 + Math.sin(t * 40) * 3) + P * P * 9 + (v > 1 ? 2 : 0)) * reach;

/** The common exhaust: smoke trail, glow, three-layer cone, shock diamonds when roaring. `xN` = nozzle exit, `cy` = centre line. */
function plume(g: G, P: number, t: number, v: number, xN: number, cy: number, pal: Plume, diamonds = 1.6) {
  const fl = flameLen(P, t, v, pal.reach), wob = Math.sin(t * 33) * 0.6;
  if (pal.smoke && P > 0.9) {
    g.globalAlpha = Math.min(0.5, (P - 0.9) * 0.4); g.fillStyle = pal.smoke;
    for (let i = 0; i < 8; i++) { const d = fl + i * 7 + ((t * 90) % 7); g.fillRect(Math.round(xN - 1 - d), Math.round(cy - 1 + Math.sin(t * 7 + i * 1.7) * (1 + i * 0.5)), 3 + (i >> 1), 2 + (i >> 2)); }
    g.globalAlpha = 1;
  }
  if (fl <= 1) return fl;
  const w = (1.6 + Math.min(4, P * 1.5)) * (pal.width ?? 1);
  g.globalAlpha = 0.3 + Math.min(0.3, P * 0.1); g.fillStyle = pal.outer; g.beginPath(); g.ellipse(xN - 1 - fl * 0.45, cy, fl * 0.6, w + 1.5, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  poly(g, pal.mid, [[xN, cy - w], [xN - 1 - fl, cy + wob], [xN, cy + w]]);
  poly(g, pal.core, [[xN, cy - w * 0.6], [xN - 1 - fl * 0.6, cy], [xN, cy + w * 0.6]]);
  poly(g, pal.tip, [[xN, cy - 0.5], [xN - 1 - fl * (0.15 + P * 0.06), cy], [xN, cy + 0.5]]);
  if (P > diamonds) { g.fillStyle = '#fff6c0'; for (let i = 1; i <= 3; i++) { const dx = xN - 1 - fl * (0.18 * i + 0.05); g.fillRect(Math.round(dx), Math.round(cy - 1), 2, 2); } }
  return fl;
}

// ---- the rockets (x0 = tail of the body, y0 = top of it) ----
const X0 = -18, Y0 = -15, LEN = 15;

function red(g: G, P: number, t: number, v: number) {
  const x0 = X0, y0 = Y0, len = LEN;
  plume(g, P, t, v, x0 - 1, y0 + 2, FLAME);
  poly(g, '#5e6678', [[x0 - 2, y0 - 0.8], [x0 + 1, y0 + 0.6], [x0 + 1, y0 + 3.4], [x0 - 2, y0 + 4.8]]);
  rect(g, '#2a2e3a', x0 - 2, y0 + 0.6, 1, 2.8);
  rect(g, '#b8323a', x0 + 1, y0, len - 4, 4); rect(g, '#ff6a5a', x0 + 1, y0, len - 4, 1); rect(g, '#7a1a22', x0 + 1, y0 + 3, len - 4, 1);
  rect(g, '#ffffff', x0 + 6, y0, 2, 4);
  poly(g, '#d8dde8', [[x0 + len - 3, y0], [x0 + len + 1, y0 + 2], [x0 + len - 3, y0 + 4]]);
  poly(g, '#e8463a', [[x0 + 1, y0], [x0 + 4, y0], [x0 - 0.5, y0 - 3]]);
  poly(g, '#e8463a', [[x0 + 1, y0 + 4], [x0 + 4, y0 + 4], [x0 - 0.5, y0 + 6.5]]);
  rect(g, '#2a2e3a', x0 + 3.5, y0 - 0.5, 1, 5); rect(g, '#2a2e3a', x0 + 10, y0 - 0.5, 1, 5);
}

/** Two slim white boosters strapped together (the top one longer), each with its own plume and a thick white smoke trail. */
function twin(g: G, P: number, t: number, v: number) {
  const smoke: Plume = { outer: '#ffb040', mid: '#ff7a1a', core: '#fff0a0', tip: '#ffffff', smoke: '#f2f4f8', width: 0.6, reach: 0.85 };
  const booster = (x0: number, y0: number, len: number, phase: number) => {
    plume(g, P, t + phase, v, x0 - 1, y0 + 1.5, smoke, 1.9);
    poly(g, '#3a3f4c', [[x0 - 2, y0 - 0.4], [x0 + 0.5, y0 + 0.3], [x0 + 0.5, y0 + 2.7], [x0 - 2, y0 + 3.4]]);
    rect(g, '#eef0f4', x0 + 0.5, y0, len, 3); rect(g, '#ffffff', x0 + 0.5, y0, len, 1); rect(g, '#b7bdc9', x0 + 0.5, y0 + 2, len, 1);
    rect(g, '#2a2e3a', x0 + 2.5, y0, 1, 3); rect(g, '#2a2e3a', x0 + len - 3, y0, 1, 3); // field joints
    poly(g, '#2a2e3a', [[x0 + len + 0.5, y0], [x0 + len + 3.5, y0 + 1.5], [x0 + len + 0.5, y0 + 3]]);
  };
  booster(X0 + 1, Y0 + 2.4, 10, 0.37); // the lower, shorter one behind
  rect(g, '#e8742a', X0 + 3, Y0 + 1.5, 9, 1.5); // the orange strap between them
  booster(X0, Y0 - 0.6, 12, 0);
  rect(g, '#e8742a', X0 + 5, Y0 - 0.6, 1, 6.2); rect(g, '#e8742a', X0 + 9, Y0 - 0.6, 1, 6.2);
}

/** A paper firework: spiral-wrapped tube and a gold cone. Its exhaust throws coloured sparks, and stars burst flat out. */
function firework(g: G, P: number, t: number, v: number) {
  const x0 = X0 + 1, y0 = Y0, len = 12, cy = y0 + 2;
  const pal: Plume = { outer: '#ff8a3a', mid: '#ff6a2a', core: '#ffe68c', tip: '#ffffff', smoke: '#d9c8b8', width: 0.7, reach: 0.7 };
  const fl = plume(g, P, t, v, x0 - 1, cy, pal, 9);
  const cols = ['#ff4d6d', '#4dc3ff', '#9dff5a', '#ffd23b', '#c77dff'], n = Math.round(4 + P * 10);
  for (let i = 0; i < n; i++) { // sparks fly back and fall, each in its own colour
    const life = (t * (1.6 + n01(i, 1)) + n01(i, 2)) % 1, d = 2 + life * (fl * 0.8 + 10 + P * 10);
    const x = x0 - 2 - d, y = cy + (n01(i, 3) - 0.5) * (2 + life * 8) + life * life * 6;
    g.globalAlpha = 1 - life; rect(g, cols[i % cols.length], x, y, 1, 1); if (life < 0.3) rect(g, '#ffffff', x + 1, y, 1, 1);
  }
  g.globalAlpha = 1;
  if (P > 1.6) { // star bursts popping behind you
    for (let k = 0; k < 2; k++) {
      const ph = (t * 1.3 + k * 0.5) % 1, bx = x0 - 30 - k * 14 - ph * 10, by = cy - 8 + k * 10, r = 2 + ph * 7;
      g.globalAlpha = (1 - ph) * 0.9;
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; rect(g, cols[(i + k * 2) % cols.length], bx + Math.cos(a) * r, by + Math.sin(a) * r, 1, 1); }
    }
    g.globalAlpha = 1;
  }
  rect(g, '#3a2a20', x0 - 1, y0 + 0.5, 1, 3); // clay plug
  rect(g, '#d8232f', x0, y0, len, 4);
  for (let i = 0; i < len; i += 3) poly(g, '#fff4e6', [[x0 + i, y0 + 4], [x0 + i + 1.4, y0 + 4], [x0 + i + 2.6, y0], [x0 + i + 1.2, y0]]); // spiral wrap
  rect(g, '#8a1a22', x0, y0 + 3, len, 1);
  poly(g, '#ffc83a', [[x0 + len, y0 - 0.6], [x0 + len + 4.5, y0 + 2], [x0 + len, y0 + 4.6]]);
  poly(g, '#c8961e', [[x0 + len, y0 + 2], [x0 + len + 4.5, y0 + 2], [x0 + len, y0 + 4.6]]);
  seg(g, '#8a6a3a', 0.6, [x0 + len + 4.5, y0 + 2], [x0 + len + 5.6, y0 + 1 + Math.sin(t * 6) * 0.4]); // fuse
  if (Math.sin(t * 50) > 0) rect(g, '#fff6c0', x0 + len + 5.4, y0 + 0.6, 1, 1);
  rect(g, '#2a2e3a', x0 + 2.5, y0 - 0.5, 1, 5); rect(g, '#2a2e3a', x0 + 8.5, y0 - 0.5, 1, 5);
}

/** A rough basalt casing with lava glowing through its cracks; its plume is molten and sheds embers and black smoke. */
function magma(g: G, P: number, t: number, v: number) {
  const x0 = X0, y0 = Y0, len = LEN, cy = y0 + 2;
  const pal: Plume = { outer: '#ff4a10', mid: '#c81e0a', core: '#ff8a1a', tip: '#ffd23b', smoke: '#3a3036', width: 1.1 };
  const fl = plume(g, P, t, v, x0 - 1, cy, pal, 9);
  for (let i = 0; i < Math.round(3 + P * 5); i++) { // embers that drop out of the plume
    const life = (t * (1.1 + n01(i, 4) * 0.6) + n01(i, 5)) % 1, x = x0 - 3 - life * (fl * 0.6 + 12), y = cy + (n01(i, 6) - 0.5) * 3 + life * life * 10;
    g.globalAlpha = 1 - life * 0.8; rect(g, life < 0.5 ? '#ffd23b' : '#ff5a14', x, y, 2 - Math.round(life), 2 - Math.round(life));
  }
  g.globalAlpha = 1;
  poly(g, '#2a2226', [[x0 - 2.5, y0 - 1], [x0 + 1, y0 + 0.4], [x0 + 1, y0 + 3.6], [x0 - 2.5, y0 + 5.2]]);
  rect(g, '#ff6a1a', x0 - 2, y0 + 1, 1, 2);
  poly(g, '#3b3034', [[x0 + 1, y0 + 0.4], [x0 + 3, y0 - 0.8], [x0 + 6, y0 - 0.2], [x0 + 9, y0 - 1], [x0 + 12, y0 - 0.2], [x0 + len - 2, y0 + 0.2], [x0 + len + 1.6, y0 + 2.2], [x0 + len - 2, y0 + 4.4], [x0 + 8, y0 + 4.6], [x0 + 4, y0 + 4.2], [x0 + 1, y0 + 4.4]]);
  rect(g, '#55474b', x0 + 3, y0, 3, 1); rect(g, '#55474b', x0 + 9, y0 - 0.4, 2, 1); rect(g, '#211a1d', x0 + 2, y0 + 3.5, len - 4, 1);
  const glow = 0.55 + 0.45 * Math.sin(t * 4 + P), hot = glow > 0.75 ? '#ffd23b' : '#ff6a1a';
  g.globalAlpha = 0.5 + glow * 0.5; // the cracks pulse
  seg(g, hot, 0.6, [x0 + 2, y0 + 2.6], [x0 + 4.5, y0 + 1.4]); seg(g, hot, 0.6, [x0 + 4.5, y0 + 1.4], [x0 + 7, y0 + 2.8]); seg(g, hot, 0.6, [x0 + 7, y0 + 2.8], [x0 + 10, y0 + 1.6]);
  seg(g, hot, 0.5, [x0 + 10, y0 + 1.6], [x0 + 12.5, y0 + 2.4]); seg(g, hot, 0.4, [x0 + 7, y0 + 2.8], [x0 + 7.6, y0 + 4.2]);
  g.globalAlpha = 1;
  poly(g, '#2a2226', [[x0 + 1, y0], [x0 + 4, y0 - 0.2], [x0 - 0.5, y0 - 3.4]]); poly(g, '#2a2226', [[x0 + 1, y0 + 4], [x0 + 4, y0 + 4.2], [x0 - 0.5, y0 + 7]]);
  rect(g, '#16121a', x0 + 3.5, y0 - 0.8, 1, 5.6); rect(g, '#16121a', x0 + 10, y0 - 0.8, 1, 5.6);
}

/** A fat 1950s moon rocket: checkered paint, a porthole, three swept fins and a silver nose; a cartoon flame with smoke puffs. */
function retro(g: G, P: number, t: number, v: number) {
  const x0 = X0 + 1, y0 = Y0 - 1, len = 13, cy = y0 + 3;
  const fl = plume(g, P, t, v, x0 - 1, cy, { ...FLAME, smoke: null, width: 1.2 }, 9);
  if (fl > 4) { // round tongues of flame and puffs of smoke
    for (let i = 0; i < 3; i++) { const f = Math.sin(t * 25 + i * 2.1) * 0.15 + 0.85; dot(g, i === 0 ? '#ffd23b' : '#ff7a1a', x0 - 3 - fl * (0.25 + i * 0.2) * f, cy + Math.sin(t * 17 + i) * 0.8, 1.4 + (2 - i) * 0.6 * Math.min(1.5, P)); }
    g.globalAlpha = 0.45;
    for (let i = 0; i < 4; i++) { const ph = (t * 1.4 + i / 4) % 1; dot(g, '#e8e4dc', x0 - 4 - fl - ph * 26, cy - ph * 4 + Math.sin(i * 3) * 2, 1 + ph * 3); }
    g.globalAlpha = 1;
  }
  poly(g, '#5e6678', [[x0 - 2, y0 + 0.6], [x0 + 1, y0 + 1.6], [x0 + 1, y0 + 4.4], [x0 - 2, y0 + 5.4]]);
  g.fillStyle = '#f4f0e6'; g.beginPath(); g.moveTo(x0 + 1, y0 + 0.5); g.lineTo(x0 + len - 2, y0); g.quadraticCurveTo(x0 + len + 3, y0 + 0.4, x0 + len + 4.5, y0 + 3);
  g.quadraticCurveTo(x0 + len + 3, y0 + 5.6, x0 + len - 2, y0 + 6); g.lineTo(x0 + 1, y0 + 5.5); g.closePath(); g.fill();
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) rect(g, '#d8232f', x0 + 1 + i * 2, y0 + j * 2, 2, 2); // checker band at the tail
  rect(g, '#b8b2a6', x0 + 1, y0 + 5, len - 2, 1);
  dot(g, '#c6ccd6', x0 + 13, y0 + 3, 1.6); dot(g, '#3a8fd8', x0 + 13, y0 + 3, 1.05); rect(g, '#bfe6ff', x0 + 12.5, y0 + 2.3, 1, 1); // porthole
  g.fillStyle = '#d6dbe4'; g.beginPath(); g.moveTo(x0 + len + 2, y0 + 1); g.quadraticCurveTo(x0 + len + 5.4, y0 + 1.8, x0 + len + 6, y0 + 3); g.quadraticCurveTo(x0 + len + 5.4, y0 + 4.2, x0 + len + 2, y0 + 5); g.closePath(); g.fill();
  poly(g, '#d8232f', [[x0 + 1, y0 + 0.5], [x0 + 6, y0 + 0.2], [x0 - 1, y0 - 4.5], [x0 - 2, y0 - 4.2]]); // swept fins, top and bottom
  poly(g, '#d8232f', [[x0 + 1, y0 + 5.5], [x0 + 6, y0 + 5.8], [x0 - 1, y0 + 10.5], [x0 - 2, y0 + 10.2]]);
  poly(g, '#8a1a22', [[x0 + 1, y0 + 2.4], [x0 + 5, y0 + 3], [x0 + 1, y0 + 3.6], [x0 - 2.6, y0 + 3]]); // the near fin, edge on
  rect(g, '#2a2e3a', x0 + 3.5, y0 + 0.2, 1, 5.6); rect(g, '#2a2e3a', x0 + 9.5, y0, 1, 6);
}

/** A jet engine pod: intake up front, panel lines, a petal nozzle; its afterburner is pink-orange round a blue cone with diamonds. */
function afterburner(g: G, P: number, t: number, v: number) {
  const x0 = X0 + 1, y0 = Y0 - 0.5, len = 14, cy = y0 + 2.5;
  const pal: Plume = { outer: '#ff7ab8', mid: '#ff8a3a', core: '#6a8bff', tip: '#e8f6ff', smoke: null, width: 0.9, reach: 1.05 };
  const fl = plume(g, P, t, v, x0 - 2, cy, pal, 99);
  if (P > 0.5 && fl > 6) { // mach diamonds: more of them the harder you push
    const k = Math.min(5, Math.round(P * 2));
    for (let i = 1; i <= k; i++) {
      const dx = x0 - 3 - fl * (i / (k + 1.3)), r = Math.max(0.6, 1.8 - i * 0.2);
      poly(g, '#ffffff', [[dx + r * 1.6, cy], [dx, cy - r], [dx - r * 1.6, cy], [dx, cy + r]]);
    }
  }
  g.globalAlpha = 0.25; g.strokeStyle = '#ffffff'; g.lineWidth = 0.4; // heat shimmer
  for (let i = 0; i < 3; i++) { const yy = cy - 3 + i * 3, ox = (t * 60 + i * 9) % 12; g.beginPath(); g.moveTo(x0 - 4 - fl - ox, yy); g.quadraticCurveTo(x0 - 8 - fl - ox, yy + Math.sin(t * 20 + i), x0 - 12 - fl - ox, yy); g.stroke(); }
  g.globalAlpha = 1;
  for (let i = 0; i < 4; i++) poly(g, i % 2 ? '#4a5262' : '#6e778a', [[x0 + 1, y0 + 0.2 + i * 1.15], [x0 - 2.6, y0 + 0.9 + i * 0.85], [x0 - 2.6, y0 + 1.8 + i * 0.85], [x0 + 1, y0 + 1.4 + i * 1.15]]); // petals
  rect(g, '#8a92a4', x0 + 1, y0, len - 3, 5); rect(g, '#b8c0cf', x0 + 1, y0, len - 3, 1); rect(g, '#5a6274', x0 + 1, y0 + 4, len - 3, 1);
  for (const px of [x0 + 4, x0 + 7.5]) rect(g, '#6e778a', px, y0 + 1, 0.6, 3); // panel lines
  rect(g, '#ffd23b', x0 + 9, y0 + 1, 1, 3); rect(g, '#15151c', x0 + 9, y0 + 2, 1, 1);
  poly(g, '#a8b0bf', [[x0 + len - 2, y0 - 0.4], [x0 + len + 1, y0 + 0.4], [x0 + len + 1, y0 + 4.6], [x0 + len - 2, y0 + 5.4]]); // intake lip
  g.fillStyle = '#15151c'; g.beginPath(); g.ellipse(x0 + len + 1, y0 + 2.5, 0.9, 2, 0, 0, Math.PI * 2); g.fill();
  rect(g, '#2a2e3a', x0 + 3, y0 - 0.5, 1, 6); rect(g, '#2a2e3a', x0 + 10.5, y0 - 0.5, 1, 6);
}

/** A sleek white capsule with a glowing grille; its exhaust is a straight cyan beam with pulses running back along it. No smoke. */
function ion(g: G, P: number, t: number, v: number) {
  const x0 = X0 + 1, y0 = Y0, len = 14, cy = y0 + 2;
  const Pc = Math.max(0, Math.min(3, P)), beam = Pc * 20 + Pc * Pc * 8 + (v > 1 ? 3 : 0), w = 0.8 + Math.min(2.2, Pc * 0.8);
  if (beam > 1) {
    g.globalAlpha = 0.22 + Math.min(0.25, Pc * 0.08); g.fillStyle = '#2de2a6'; g.fillRect(Math.round(x0 - 1 - beam), Math.round(cy - w - 1.5), Math.round(beam), Math.round(w * 2 + 3));
    g.globalAlpha = 0.75; poly(g, '#7af0ff', [[x0 - 1, cy - w], [x0 - 1 - beam, cy - w * 0.35], [x0 - 1 - beam, cy + w * 0.35], [x0 - 1, cy + w]]);
    g.globalAlpha = 1; poly(g, '#e8fffb', [[x0 - 1, cy - 0.6], [x0 - 1 - beam * 0.8, cy - 0.2], [x0 - 1 - beam * 0.8, cy + 0.2], [x0 - 1, cy + 0.6]]);
    g.strokeStyle = '#bffcff'; g.lineWidth = 0.6;
    for (let i = 0; i < 4; i++) { // pulse rings travelling back down the beam
      const ph = (t * (1.8 + Pc * 0.6) + i / 4) % 1, x = x0 - 2 - ph * beam;
      g.globalAlpha = (1 - ph) * 0.9; g.beginPath(); g.ellipse(x, cy, 0.6, w + 1 + ph * 1.5, 0, 0, Math.PI * 2); g.stroke();
    }
    g.globalAlpha = 1;
  }
  rect(g, '#1a2a3a', x0 - 1, y0 + 0.4, 1.5, 3.2);
  const hum = 0.6 + 0.4 * Math.sin(t * 8);
  g.globalAlpha = hum; for (let i = 0; i < 3; i++) rect(g, '#2de2a6', x0 - 0.6 + i * 0.6, y0 + 0.8, 0.4, 2.4); g.globalAlpha = 1; // grille
  g.fillStyle = '#f2f6fa'; g.beginPath(); g.moveTo(x0 + 1, y0); g.lineTo(x0 + len - 3, y0); g.quadraticCurveTo(x0 + len + 2.5, y0 + 0.2, x0 + len + 2.6, y0 + 2);
  g.quadraticCurveTo(x0 + len + 2.5, y0 + 3.8, x0 + len - 3, y0 + 4); g.lineTo(x0 + 1, y0 + 4); g.closePath(); g.fill();
  rect(g, '#c6d2de', x0 + 1, y0 + 3, len - 3, 1);
  g.globalAlpha = 0.6 + hum * 0.4; rect(g, '#2de2a6', x0 + 2, y0 + 1.5, len - 2, 1); g.globalAlpha = 1; // glowing seam
  rect(g, '#1a2a3a', x0 + len - 3, y0 + 0.6, 2.4, 1.4); // a dark sensor window
  poly(g, '#c6d2de', [[x0 + 1, y0], [x0 + 5, y0], [x0 + 1.6, y0 - 2]]);
  poly(g, '#c6d2de', [[x0 + 1, y0 + 4], [x0 + 5, y0 + 4], [x0 + 1.6, y0 + 6]]);
  rect(g, '#2a2e3a', x0 + 3.5, y0 - 0.5, 1, 5); rect(g, '#2a2e3a', x0 + 9.5, y0 - 0.5, 1, 5);
}

const ART: Record<RocketId, (g: G, P: number, t: number, v: number) => void> = { red, twin, firework, magma, retro, afterburner, ion };

/** Just the rocket (body + exhaust) at road-bike coordinates, with no rack: for the setup sign's preview. */
export function drawRocketArt(g: G, id: RocketId | undefined, power: number, t: number, v: number) {
  (ART[id ?? 'red'] ?? red)(g, Math.max(0, Math.min(3, power)), t, v);
}

/**
 * The rocket on its rack over the back wheel (rider-local; draw it before the rider so the legs and saddle sit in front).
 * `power` 0..3 sets the plume, `mount` follows the bike the rider has on.
 */
export function drawRocket(g: G, power: number, t: number, v: number, id: RocketId = 'red', mount: RocketMount = ROAD_MOUNT) {
  const dx = mount.seat[0] - ROAD_MOUNT.seat[0], dy = mount.seat[1] - ROAD_MOUNT.seat[1], ax = mount.axle;
  // rack: stays from the rear axle and the seat post up to the rocket's clamps
  seg(g, '#3a4052', 1, ax, [-11 + dx, -11.5 + dy]); seg(g, '#3a4052', 1, ax, [-5 + dx, -11.5 + dy]); seg(g, '#3a4052', 1, [-3.4 + dx, -12.6 + dy], [-5 + dx, -11.5 + dy]);
  g.save(); g.translate(dx, dy); drawRocketArt(g, id, power, t, v); g.restore();
}
