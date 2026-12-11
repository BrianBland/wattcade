// Era scenes. Pure Canvas 2D drawing; all state comes in via SceneState.
import { satellite, shippingLabel, cargoArrival } from './orbital';
import { switchboard, dispatchDesk, deliveryCrate } from './machinery';
import { duskBackdrop, hamsterDam, pylon, substation, windTurbine, wire } from './utility';
import { armPoint, bigSpin, blackHole, collector, continentalWheel, coreCutaway, deepSpace, globe, mercury, moonColony, spiralGalaxy, sun, swarm } from './cosmos';
import { alps, accessShaft, collider, cone, coolingTower, floodlight, magnetCrew, reactorBlock, signpost, steam, tokamak, tokamakSite, towerCrane } from './mega';
import { placard } from './art';
import type { HamsterSnapshot } from '../sim/sim';
import { gerbil, guineaPig, treadmill } from './critters';
import { gymStation, mirror, type GymKind } from './gym';
import { ferretRun } from './turbine';
import { garageStage, geraldStage, sceneFloorMaxY } from './layout';
import { quirk, varyFur } from './draw';
import { FONT, FURS, STEEL, TAU, glow, hamster, hash, rr, shadow, wheelWith, type Fur, type Look, type WheelStyle } from './draw';

export interface Box { x: number; y: number; w: number; h: number }
export interface SceneState {
  delivery?: number; s: HamsterSnapshot; time: number; spin: number; speed: number; vibes: Set<string>; strikeOn: boolean; stopped: boolean; hue: number;
}
type G = CanvasRenderingContext2D;

const own = (st: SceneState, i: number) => st.s.gens[i]?.owned ?? 0;
function style(st: SceneState, idx = 0, base: WheelStyle = STEEL): WheelStyle {
  if (!st.vibes.has('rgb')) return base;
  const h = (st.hue + idx * 37) % 360;
  return { ...base, rim: `hsl(${h},100%,70%)`, rimDark: `hsl(${h},80%,40%)`, glow: `hsl(${h},100%,60%)` };
}

// ---------- runners ----------
function geraldLook(st: SceneState): Look {
  const s = st.s;
  return {
    swole: Math.min(1, s.pepUses / 40), shades: st.vibes.has('shades'), rage: !!s.rage, halo: st.vibes.has('halo'), bigHead: st.vibes.has('bighead'),
    sleep: st.stopped || s.effects.some((e) => e.id === 'crash'), flip: !!s.rage, sign: st.strikeOn ? 'NO SEEDS NO WHEELS' : undefined,
    fur: s.rage ? FURS.rage : s.glow ? FURS.golden : FURS.gerald, sweat: st.speed > 1.4, noShadow: true,
  };
}
/** Gerald in his wheel; (x, y) is the wheel centre. */
export function geraldWheel(g: G, x: number, y: number, r: number, st: SceneState) {
  const dir = st.s.rage ? -1 : 1, giant = st.s.giant ? 2.1 : 1;
  if (st.s.glow) glow(g, x, y, r * 1.8, 'rgba(255,210,80,A)', 0.35);
  const run = (fx: number, fy: number) => hamster(g, fx - (giant > 1 ? r * 0.35 : 0), fy, r * 0.78 * giant, st.spin * 4 * dir, geraldLook(st), st.time);
  // a giant Gerald no longer fits inside the wheel, so he's drawn over it
  wheelWith(g, x, y, r, st.spin * dir, style(st, 0, { rim: '#f4f8ff', rimDark: '#8a94b0', motionDirection: dir }), st.speed, giant > 1 ? undefined : run);
  if (giant > 1) run(x, y + r * 0.94);
}
function minion(g: G, x: number, y: number, r: number, st: SceneState, idx: number, fur: Fur, extra: Look = {}, gen = 0) {
  const sign = st.strikeOn && idx % 3 === 0 ? 'STRIKE!' : undefined, q = quirk(idx);
  if (gen === 2) {
    const top = treadmill(g, x, y + r * 1.12, r * 1.9, st.time * st.speed + idx, st.stopped);
    guineaPig(g, x - r * 0.1, top, r * 1.05 * quirk(idx + 50).size, st.spin * 5 + idx, { sleep: st.stopped, noShadow: true, sweatband: true, sign }, st.time, idx);
    return;
  }
  if (gen === 1) {
    wheelWith(g, x, y, r, st.spin * 1.4 + idx, style(st, idx), st.speed * 1.4, (fx, fy) =>
      gerbil(g, fx + r * 0.08, fy, r * 0.8 * quirk(idx).size, st.spin * 5 + idx, { sleep: st.stopped, noShadow: true, hardhat: true, vest: true, sign }, st.time, idx));
    return;
  }
  wheelWith(g, x, y, r, st.spin * 1.4 + idx, style(st, idx), st.speed * 1.4, (fx, fy) =>
    hamster(g, fx, fy, r * 0.75 * q.size, st.spin * 5 + idx, { fur: varyFur(fur, q), mark: q.mark, ear: q.ear, sleep: st.stopped, noShadow: true, sign, ...extra }, st.time));
}

// ---------- shared backgrounds ----------
function stars(g: G, b: Box, n: number, time: number, seed = 1) {
  for (let i = 0; i < n; i++) {
    const x = b.x + hash(i * 3 + seed) * b.w, y = b.y + hash(i * 7 + seed) * b.h, tw = 0.5 + 0.5 * Math.sin(time * (1 + hash(i) * 3) + i);
    const sz = hash(i + 50) > 0.92 ? 2.2 : 1.3;
    g.fillStyle = `rgba(255,255,255,${0.25 + 0.7 * tw * hash(i + 9)})`; g.fillRect(x, y, sz, sz);
  }
}
function vapor(g: G, b: Box, time: number) {
  const gr = g.createLinearGradient(0, b.y, 0, b.y + b.h);
  gr.addColorStop(0, '#2b0a4a'); gr.addColorStop(0.5, '#ff4fa3'); gr.addColorStop(0.62, '#ffb36b'); gr.addColorStop(0.62, '#1a0630'); gr.addColorStop(1, '#0a0220');
  g.fillStyle = gr; g.fillRect(b.x, b.y, b.w, b.h);
  const cx = b.x + b.w / 2, hy = b.y + b.h * 0.62, sr = b.h * 0.22;
  const sg = g.createLinearGradient(0, hy - sr, 0, hy); sg.addColorStop(0, '#ffe66b'); sg.addColorStop(1, '#ff4f8a');
  g.fillStyle = sg; g.beginPath(); g.arc(cx, hy, sr, Math.PI, 0); g.fill();
  g.fillStyle = '#ff4fa3'; for (let i = 0; i < 5; i++) g.fillRect(cx - sr, hy - sr * 0.15 - i * sr * 0.17, sr * 2, sr * 0.04 + i * 0.6);
  g.strokeStyle = '#ff4fd8aa'; g.lineWidth = 1;
  for (let i = 0; i < 12; i++) { const y = hy + Math.pow((i + (time * 0.5) % 1) / 12, 2) * (b.y + b.h - hy); g.beginPath(); g.moveTo(b.x, y); g.lineTo(b.x + b.w, y); g.stroke(); }
  for (let i = -10; i <= 10; i++) { g.beginPath(); g.moveTo(cx + i * 8, hy); g.lineTo(cx + i * b.w * 0.15, b.y + b.h); g.stroke(); }
}
function hypno(g: G, b: Box, time: number) {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, R = Math.hypot(b.w, b.h) / 2;
  g.save(); g.globalAlpha = 0.16;
  for (let i = 0; i < 12; i++) {
    g.fillStyle = i % 2 ? '#ffffff' : '#7a2aff';
    g.beginPath(); g.moveTo(cx, cy);
    for (let r = 0; r < R; r += 8) { const a = time * 1.5 + (i / 12) * TAU + r * 0.02; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    for (let r = R; r > 0; r -= 8) { const a = time * 1.5 + ((i + 1) / 12) * TAU + r * 0.02; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    g.fill();
  }
  g.restore();
}
/** Sky gradient unless a vibe replaces it. Returns true when the vapor vibe took over. */
function sky(g: G, b: Box, stops: string[], st: SceneState): boolean {
  if (st.vibes.has('vapor')) { vapor(g, b, st.time); if (st.vibes.has('hypno')) hypno(g, b, st.time); return true; }
  const gr = g.createLinearGradient(0, b.y, 0, b.y + b.h);
  stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c));
  g.fillStyle = gr; g.fillRect(b.x, b.y, b.w, b.h);
  if (st.vibes.has('hypno')) hypno(g, b, st.time);
  return false;
}
function motes(g: G, b: Box, t: number, n: number, color = '255,240,200') {
  for (let i = 0; i < n; i++) {
    const x = b.x + ((hash(i) * b.w + t * (6 + hash(i + 3) * 10)) % b.w), y = b.y + b.h * (0.15 + 0.7 * hash(i + 7)) + Math.sin(t * 0.7 + i) * 12;
    g.fillStyle = `rgba(${color},${0.15 + 0.35 * hash(i + 11) * (0.5 + 0.5 * Math.sin(t + i))})`;
    g.beginPath(); g.arc(x, y, 1 + hash(i + 2) * 1.5, 0, TAU); g.fill();
  }
}
function crowd(g: G, list: Array<[number, Fur]>, st: SceneState, place: (k: number) => { x: number; y: number; r: number } | null, limit: number) {
  let k = 0;
  for (const [i, fur] of list) for (let n = 0; n < own(st, i); n++, k++) {
    if (k >= limit) return k;
    const p = place(k); if (!p) return k;
    minion(g, p.x, p.y, p.r, st, k, fur, {}, i);
  }
  return k;
}
function plusMore(g: G, x: number, y: number, n: number) {
  if (n <= 0) return;
  g.font = `800 14px ${FONT}`; const t = `+${n} more`, w = g.measureText(t).width + 16;
  g.fillStyle = 'rgba(0,0,0,0.5)'; rr(g, x - w / 2, y - 12, w, 22, 11); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(t, x, y + 4); g.textAlign = 'left';
}

// ---------- era 0: the shoebox ----------
function shoebox(g: G, b: Box, st: SceneState) {
  const { x, y, w, h } = b;
  g.fillStyle = '#140d10'; g.fillRect(x, y, w, h);
  const bw = { x: x + w * 0.1, y: y + h * 0.14, w: w * 0.8, h: h * 0.5 };
  const floorY = bw.y + bw.h;
  const wall = (pts: number[], c1: string, c2: string, gx0: number, gx1: number) => {
    const gr = g.createLinearGradient(gx0, 0, gx1, 0); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
    g.fillStyle = gr; g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fill();
  };
  wall([x - w * 0.05, y, bw.x, bw.y, bw.x, floorY, x - w * 0.05, y + h], '#8a5f34', '#b1824e', x, bw.x);
  wall([x + w * 1.05, y, bw.x + bw.w, bw.y, bw.x + bw.w, floorY, x + w * 1.05, y + h], '#8a5f34', '#a87a48', x + w, bw.x + bw.w);
  const back = g.createLinearGradient(0, bw.y, 0, floorY); back.addColorStop(0, '#d2a46c'); back.addColorStop(1, '#b8874f');
  g.fillStyle = back; g.fillRect(bw.x, bw.y, bw.w, bw.h);
  g.strokeStyle = 'rgba(90,55,20,0.12)'; g.lineWidth = 2; for (let i = 0; i < 40; i++) { const lx = bw.x + (i / 40) * bw.w; g.beginPath(); g.moveTo(lx, bw.y); g.lineTo(lx, floorY); g.stroke(); }
  // Cardboard fibers, folded seams and a strip of slightly optimistic packing tape.
  g.save(); g.beginPath(); g.rect(bw.x, bw.y, bw.w, bw.h); g.clip();
  for (let i = 0; i < 260; i++) {
    const px = bw.x + hash(i + 15) * bw.w, py = bw.y + hash(i + 333) * bw.h;
    g.strokeStyle = i % 2 ? 'rgba(90,52,23,.10)' : 'rgba(255,235,185,.18)'; g.lineWidth = .7;
    g.beginPath(); g.moveTo(px, py); g.lineTo(px + 2 + hash(i) * 7, py + 1); g.stroke();
  }
  g.fillStyle = 'rgba(237,196,121,.35)'; g.fillRect(bw.x + bw.w * .42, bw.y, 27, bw.h);
  g.strokeStyle = 'rgba(109,73,40,.3)'; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(bw.x + bw.w * .42 + 13, bw.y); g.lineTo(bw.x + bw.w * .42 + 13, floorY); g.stroke(); g.restore();
  // stamp
  g.save(); g.translate(bw.x + bw.w * 0.62, bw.y + bw.h * 0.2); g.rotate(-0.06);
  g.strokeStyle = 'rgba(120,40,20,0.45)'; g.lineWidth = 3; rr(g, -110, -22, 220, 44, 6); g.stroke();
  g.fillStyle = 'rgba(120,40,20,0.45)'; g.font = `900 18px ${FONT}`; g.textAlign = 'center'; g.fillText('GERALD ENERGY CO.', 0, -1); g.font = `700 11px ${FONT}`; g.fillText('THIS SIDE UP ↑  ·  FRAGILE  ·  KEEP PEDALING', 0, 14); g.textAlign = 'left';
  g.restore();
  // top flap
  g.fillStyle = '#d9ad74'; g.globalAlpha = 0.35; g.beginPath(); g.moveTo(bw.x, bw.y); g.lineTo(bw.x + bw.w * 0.1, y - h * 0.02); g.lineTo(bw.x + bw.w * 0.9, y - h * 0.02); g.lineTo(bw.x + bw.w, bw.y); g.closePath(); g.fill(); g.globalAlpha = 1;
  // floor bedding
  const fl = g.createLinearGradient(0, floorY, 0, y + h); fl.addColorStop(0, '#d8c08c'); fl.addColorStop(1, '#f2e2b8');
  g.fillStyle = fl; g.beginPath(); g.moveTo(bw.x, floorY); g.lineTo(bw.x + bw.w, floorY); g.lineTo(x + w * 1.05, y + h); g.lineTo(x - w * 0.05, y + h); g.closePath(); g.fill();
  for (let i = 0; i < 220; i++) {
    const k = hash(i * 5), fy = floorY + Math.pow(k, 0.8) * (y + h - floorY), fx = x + w * (0.5 + (hash(i * 3) - 0.5) * (0.8 + k * 0.4));
    g.fillStyle = hash(i) > 0.5 ? 'rgba(250,240,210,0.9)' : 'rgba(190,160,110,0.7)';
    g.save(); g.translate(fx, fy); g.rotate(hash(i + 1) * 3); g.fillRect(-3 - k * 3, -1, 6 + k * 6, 2 + k); g.restore();
  }
  g.save(); g.globalCompositeOperation = 'lighter'; glow(g, x + w * 0.45, y + h * 0.1, h * 0.9, 'rgba(255,200,120,A)', 0.18); g.restore();
  if (w > 480) placard(g, x + w * .30, y + h * .36, Math.min(170, w * .27), 'EMPLOYEE OF THE MONTH', 'Gerald. Again.', -.06);
  // A salvaged meter turns hamster power into visible, dubious infrastructure.
  if (w > 480) {
    const mx = x + w * .70, my = y + h * .42;
    g.strokeStyle = '#675143'; g.lineWidth = 5; g.beginPath(); g.moveTo(mx, my + 50); g.bezierCurveTo(mx + 55, my + 115, x + w * .2, floorY + 20, x + w * .26, y + h * .8); g.stroke();
    g.fillStyle = '#655c60'; rr(g, mx - 42, my - 27, 84, 78, 7); g.fill();
    g.strokeStyle = '#b9a790'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#e9d9ae'; rr(g, mx - 33, my - 18, 66, 36, 4); g.fill();
    g.strokeStyle = '#7a6450'; g.lineWidth = 1;
    for (let k = 0; k < 7; k++) { const a = Math.PI + .2 + k * (Math.PI - .4) / 6; g.beginPath(); g.moveTo(mx + Math.cos(a) * 23, my + 11 + Math.sin(a) * 23); g.lineTo(mx + Math.cos(a) * 27, my + 11 + Math.sin(a) * 27); g.stroke(); }
    const a = Math.PI + .3 + Math.min(1, st.speed / 2) * 2.4;
    g.strokeStyle = '#a94b44'; g.lineWidth = 2; g.beginPath(); g.moveTo(mx, my + 10); g.lineTo(mx + Math.cos(a) * 23, my + 10 + Math.sin(a) * 23); g.stroke();
    g.fillStyle = '#f2dfb2'; g.textAlign = 'center'; g.font = `800 9px ${FONT}`; g.fillText('SQUEAK-O-METER', mx, my + 33);
    g.fillStyle = st.stopped ? '#907367' : '#bfe0a1'; g.beginPath(); g.arc(mx, my + 43, 3, 0, TAU); g.fill(); g.textAlign = 'left';
  }
  // water bottle
  const wx = bw.x + bw.w * 0.9, wy = bw.y + bw.h * 0.12;
  g.fillStyle = 'rgba(200,230,255,0.35)'; rr(g, wx - 14, wy, 28, bw.h * 0.5, 10); g.fill();
  g.fillStyle = 'rgba(90,170,255,0.55)'; rr(g, wx - 12, wy + bw.h * 0.15, 24, bw.h * 0.34, 8); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(wx - 8, wy + 6, 3, bw.h * 0.42);
  g.fillStyle = '#9aa4b8'; g.fillRect(wx - 3, wy + bw.h * 0.5, 6, 26);
  const drip = (st.time * 0.7) % 1; g.fillStyle = `rgba(120,190,255,${1 - drip})`; g.beginPath(); g.arc(wx, wy + bw.h * 0.5 + 30 + drip * 20, 2.5, 0, TAU); g.fill();
  // food bowl
  const fx = x + w * 0.83, fy = y + h * 0.9;
  shadow(g, fx, fy + 10, 54, 10);
  g.fillStyle = '#2a50a8'; g.beginPath(); g.ellipse(fx, fy, 46, 14, 0, 0, Math.PI); g.lineTo(fx - 46, fy); g.fill();
  g.fillStyle = '#2a50a8'; rr(g, fx - 46, fy - 2, 92, 14, 6); g.fill();
  g.fillStyle = '#4a7ae0'; g.beginPath(); g.ellipse(fx, fy - 2, 46, 14, 0, 0, TAU); g.fill();
  g.fillStyle = '#5a3a20'; g.beginPath(); g.ellipse(fx, fy - 3, 40, 10, 0, 0, TAU); g.fill();
  for (let i = 0; i < 24; i++) { g.save(); g.translate(fx + (hash(i) - 0.5) * 70, fy - 4 + (hash(i + 4) - 0.5) * 12); g.rotate(hash(i + 9) * 3); g.fillStyle = '#2a2420'; g.beginPath(); g.ellipse(0, 0, 4, 2, 0, 0, TAU); g.fill(); g.fillStyle = '#ddd'; g.fillRect(-3, -0.5, 6, 1); g.restore(); }
  // the crew: two rows on the floor
  const crewList: Array<[number, Fur]> = [[0, FURS.gerald], [1, FURS.gerbil], [2, FURS.guinea]];
  const total = own(st, 0) + own(st, 1) + own(st, 2);
  const drawn = crowd(g, crewList, st, (k) => {
    const row = k < 6 ? 0 : 1, col = row ? k - 6 : k;
    if (col >= 6) return null;
    const r = row ? h * 0.05 : h * 0.04;
    return { x: x + w * (0.5 + col * (row ? 0.075 : 0.062) + (row ? -0.01 : 0.02)), y: row ? y + h * 0.84 - r * 1.12 : floorY + h * 0.03 - r * 1.12, r };
  }, 12);
  plusMore(g, x + w * 0.7, floorY - h * 0.1, total - drawn);
  const gw = geraldStage(b, 0);
  geraldWheel(g, gw.x, gw.y, gw.r, st);
  motes(g, b, st.time, 30);
}

// ---------- era 1: the garage ----------
function garage(g: G, b: Box, st: SceneState) {
  const { x, y, w, h } = b;
  const wallH = h * 0.7;
  if (!sky(g, { x, y, w, h: wallH }, ['#3a3f4c', '#4a505e', '#555b68'], st)) {
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1;
    for (let r = 0; r < 14; r++) { const ly = y + r * wallH / 14; g.beginPath(); g.moveTo(x, ly); g.lineTo(x + w, ly); g.stroke(); for (let c = 0; c < 10; c++) { const lx = x + ((c + (r % 2) * 0.5) / 10) * w; g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx, ly + wallH / 14); g.stroke(); } }
  }
  // window with dusk
  const wx = x + w * 0.62, wy = y + h * 0.12, ww = w * 0.3, wh = h * 0.22;
  const dg = g.createLinearGradient(0, wy, 0, wy + wh); dg.addColorStop(0, '#2a2a6a'); dg.addColorStop(1, '#ff8a5a');
  g.fillStyle = '#20232c'; rr(g, wx - 6, wy - 6, ww + 12, wh + 12, 4); g.fill();
  g.fillStyle = dg; g.fillRect(wx, wy, ww, wh);
  g.fillStyle = '#20232c'; g.fillRect(wx + ww / 2 - 3, wy, 6, wh); g.fillRect(wx, wy + wh / 2 - 3, ww, 6);
  g.save(); g.globalCompositeOperation = 'lighter'; glow(g, wx + ww / 2, wy + wh, ww * 0.9, 'rgba(255,140,90,A)', 0.12); g.restore();
  // floor
  const fy = y + wallH;
  const fl = g.createLinearGradient(0, fy, 0, y + h); fl.addColorStop(0, '#4c525e'); fl.addColorStop(1, '#2c3038');
  g.fillStyle = fl; g.fillRect(x, fy, w, h - wallH);
  g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x, fy, w, 3);
  // Painted concrete, patched conduit and a workplace with unusually small regulations.
  for (let i = 0; i < 180; i++) { g.fillStyle = i % 2 ? 'rgba(240,231,211,.05)' : 'rgba(9,14,24,.08)'; g.fillRect(x + hash(i + 82) * w, y + hash(i + 92) * h, 1 + hash(i) * 4, 1); }
  g.strokeStyle = '#222832'; g.lineWidth = 7; g.beginPath(); g.moveTo(x + w * .57, y + 100); g.lineTo(x + w * .57, y + h * .58); g.lineTo(x + w * .91, y + h * .58); g.stroke();
  g.strokeStyle = '#909096'; g.lineWidth = 3; g.stroke();
  if (w > 480) {
    placard(g, x + w * .78, y + h * .44, Math.min(190, w * .30), '0 DAYS WITHOUT A SQUEAK', 'Management remains optimistic.', .025);
    if (!own(st, 3)) placard(g, x + w * .77, y + h * .65, Math.min(180, w * .29), 'PERMITS: PENDING', 'The inspector ate the paperwork.', -.025);
  }
  // shelves of small wheels (the shoebox crew moved in)
  const gs = garageStage(b);
  for (const sy of gs.shelfYs) { g.fillStyle = '#7a5a3a'; g.fillRect(x + w * 0.03, sy, w * 0.52, 8); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + w * 0.03, sy + 8, w * 0.52, 5); }
  const crewList: Array<[number, Fur]> = [[0, FURS.gerald], [1, FURS.gerbil], [2, FURS.guinea]];
  const total = own(st, 0) + own(st, 1) + own(st, 2);
  const drawn = crowd(g, crewList, st, (k) => {
    const row = Math.floor(k / 8), col = k % 8; if (row > 1) return null;
    const r = h * 0.035; return { x: x + w * (0.07 + col * 0.063), y: gs.shelfYs[row] - r * 1.12, r };
  }, 16);
  plusMore(g, x + w * 0.42, gs.shelfYs[1] + 28, total - drawn);
  // ferret turbines: full-width coiled pipes, each with an inline turbine
  const tw = Math.max(14, h * 0.025);
  for (let k = Math.min(4, own(st, 4)) - 1; k >= 0; k--) ferretRun(g, x - tw, w + tw * 2, y + h * (0.6 + k * 0.03), tw, st.time, st.speed > 0 ? Math.min(1.6, 0.6 + st.speed * 0.4) : 0, st.stopped, k);
  gymCorner(g, b, st, fy);
  // capybara hot tub
  const capys = Math.min(5, own(st, 5));
  if (capys) {
    const tx = x + w * 0.58, ty = y + h * 0.88, tw = w * 0.38;
    shadow(g, tx + tw / 2, ty + 18, tw * 0.6, 12);
    g.fillStyle = '#7a4f2a'; rr(g, tx, ty - 20, tw, 38, 8); g.fill();
    g.strokeStyle = '#5a3a1e'; g.lineWidth = 2; for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(tx + (i / 8) * tw, ty - 20); g.lineTo(tx + (i / 8) * tw, ty + 18); g.stroke(); }
    const wg = g.createLinearGradient(0, ty - 26, 0, ty - 14); wg.addColorStop(0, '#6ad0ff'); wg.addColorStop(1, '#2a8ad0');
    g.fillStyle = wg; g.beginPath(); g.ellipse(tx + tw / 2, ty - 20, tw / 2 - 4, 8, 0, 0, TAU); g.fill();
    for (let k = 0; k < capys; k++) {
      const cx = tx + 26 + k * (tw - 52) / Math.max(1, capys - 1), cy = ty - 22;
      g.fillStyle = '#9a6a40'; g.beginPath(); g.ellipse(cx, cy - 4, 20, 14, 0, Math.PI, TAU); g.fill();
      g.fillStyle = '#8a5a34'; g.beginPath(); g.ellipse(cx + 12, cy - 12, 11, 9, 0.2, 0, TAU); g.fill();
      g.fillStyle = '#111'; g.beginPath(); g.arc(cx + 16, cy - 14, 1.6, 0, TAU); g.fill();
      g.strokeStyle = '#111'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(cx + 12, cy - 15); g.lineTo(cx + 18, cy - 16); g.stroke();
      const og = g.createRadialGradient(cx + 8, cy - 26, 1, cx + 9, cy - 25, 7); og.addColorStop(0, '#ffc060'); og.addColorStop(1, '#ff8a1a');
      g.fillStyle = og; g.beginPath(); g.arc(cx + 9, cy - 25, 6.5, 0, TAU); g.fill(); g.fillStyle = '#3a8a2a'; g.fillRect(cx + 8, cy - 33, 3, 3);
    }
    for (let s2 = 0; s2 < 6; s2++) { const p = (st.time * 0.3 + s2 / 6) % 1; g.fillStyle = `rgba(255,255,255,${0.25 * (1 - p)})`; g.beginPath(); g.arc(tx + tw * (0.15 + hash(s2) * 0.7) + Math.sin(p * 6) * 6, ty - 30 - p * 60, 6 + p * 12, 0, TAU); g.fill(); }
  }
  geraldWheel(g, gs.wheelX, gs.wheelY, gs.wheelR, st);
  motes(g, b, st.time, 20, '220,230,255');
}

// ---------- era 2: the startup ----------
function skyline(g: G, x: number, w: number, base: number, h: number, n: number, color: string, lit: number, seed: number) {
  for (let i = 0; i < n; i++) {
    const bw2 = w / n * (0.7 + hash(i + seed) * 0.5), bh = h * (0.3 + hash(i * 3 + seed) * 0.7), bx = x + (i / n) * w;
    g.fillStyle = color; g.fillRect(bx, base - bh, bw2, bh);
    if (lit > 0) for (let k = 0; k < bh / 14 - 1; k++) for (let c = 0; c < bw2 / 9 - 1; c++) {
      if (hash(i * 31 + k * 7 + c * 3 + seed) > lit) continue;
      g.fillStyle = 'rgba(255,214,120,0.85)'; g.fillRect(bx + 4 + c * 9, base - bh + 6 + k * 14, 4, 6);
    }
  }
}
function startup(g: G, b: Box, st: SceneState) {
  const { x, y, w, h } = b;
  const vib = sky(g, b, ['#070a1a', '#141c3a', '#2a2050'], st);
  if (!vib) { stars(g, { x, y, w, h: h * 0.3 }, 40, st.time, 2); skyline(g, x, w, y + h * 0.62, h * 0.35, 14, '#10142a', 0, 3); skyline(g, x, w, y + h * 0.62, h * 0.25, 20, '#181c38', 0.35, 9); }
  g.fillStyle = 'rgba(160,200,255,0.06)'; g.fillRect(x, y, w, h * 0.62);
  g.fillStyle = '#0c0f1e'; for (let i = 0; i <= 5; i++) g.fillRect(x + (i / 5) * w - 4, y, 8, h * 0.62);
  const fy = y + h * 0.62;
  const fl = g.createLinearGradient(0, fy, 0, y + h); fl.addColorStop(0, '#2a2438'); fl.addColorStop(1, '#3a3050');
  g.fillStyle = fl; g.fillRect(x, fy, w, h - h * 0.62);
  g.fillStyle = 'rgba(255,79,216,0.07)'; g.fillRect(x, fy, w, h * 0.1);
  // neon sign
  g.save(); g.font = `900 ${Math.round(h * 0.075)}px ${FONT}`; g.textAlign = 'center';
  const flick = st.stopped ? 0.35 : hash(Math.floor(st.time * 8)) > 0.97 ? 0.4 : 1;
  g.shadowColor = '#ff4fd8'; g.shadowBlur = 24; g.fillStyle = `rgba(255,160,240,${flick})`; g.fillText('WheelWork™', x + w * 0.62, y + h * 0.3);
  g.shadowBlur = 0; g.font = `700 ${Math.round(h * 0.025)}px ${FONT}`; g.fillStyle = '#ffb0f0aa'; g.fillText('disrupting the circle since this morning', x + w * 0.62, y + h * 0.35);
  g.restore();
  // wall monitor with $GERALD chart
  const mx = x + w * 0.5, my = y + h * 0.39, mw = w * 0.3, mh = h * 0.17;
  g.fillStyle = '#05060c'; rr(g, mx - 6, my - 6, mw + 12, mh + 12, 6); g.fill();
  g.fillStyle = '#0a1a14'; g.fillRect(mx, my, mw, mh);
  g.strokeStyle = 'rgba(58,255,138,0.15)'; g.lineWidth = 1; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(mx, my + (i / 4) * mh); g.lineTo(mx + mw, my + (i / 4) * mh); g.stroke(); }
  g.beginPath(); const N = 40;
  for (let i = 0; i <= N; i++) { const px = mx + (i / N) * mw, py = my + mh * (0.9 - (i / N) * 0.7 - 0.08 * Math.sin(i * 1.3 + st.time * 2) * hash(i)); if (i) g.lineTo(px, py); else g.moveTo(px, py); }
  g.strokeStyle = '#3aff8a'; g.lineWidth = 2.5; g.stroke();
  g.lineTo(mx + mw, my + mh); g.lineTo(mx, my + mh); g.closePath(); const cg = g.createLinearGradient(0, my, 0, my + mh); cg.addColorStop(0, 'rgba(58,255,138,0.35)'); cg.addColorStop(1, 'rgba(58,255,138,0)'); g.fillStyle = cg; g.fill();
  g.fillStyle = '#3aff8a'; g.font = `800 ${Math.round(h * 0.03)}px ${FONT}`; g.fillText(`$GERALD ▲ ${420 + Math.floor(st.time * 7) % 600}%`, mx + 10, my + 24);
  // desks with wheels
  const n = Math.min(12, own(st, 6) * 2 + own(st, 7) + own(st, 8));
  for (let k = 0; k < n; k++) {
    const row = Math.floor(k / 6), col = k % 6, r = h * (row ? 0.055 : 0.045);
    const dx = x + w * (0.45 + col * 0.088), dy = row ? y + h * 0.93 : y + h * 0.73;
    g.fillStyle = '#624d5f'; g.fillRect(dx - r * 1.1, dy + 2, r * 2.2, 5);
    g.fillStyle = '#a78071'; g.fillRect(dx - r, dy + 7, 3, 13); g.fillRect(dx + r - 3, dy + 7, 3, 13);
    minion(g, dx, dy - r * 1.12, r, st, k, k % 3 === 1 ? FURS.white : k % 3 === 2 ? FURS.grey : FURS.gerald, { shades: k % 4 === 0 });
  }
  // plant
  const px = x + w * 0.95, py = Math.min(y + h * 0.93, sceneFloorMaxY(b, 2));
  for (let i = 0; i < 7; i++) { g.save(); g.translate(px, py - 30); g.rotate(-1.2 + i * 0.4 + Math.sin(st.time + i) * 0.05); g.fillStyle = i % 2 ? '#3a9a5a' : '#2a7a4a'; g.beginPath(); g.ellipse(0, -26, 7, 26, 0, 0, TAU); g.fill(); g.restore(); }
  g.fillStyle = '#c8b8e0'; rr(g, px - 16, py - 30, 32, 30, 4); g.fill();
  if (w > 480) {
    placard(g, x + w * .18, y + h * .28, w * .30, 'RUNWAY: 3 SEEDS', 'Our burn rate is mostly cardio.', -.025);
    dispatchDesk(g, x + w * .33, y + h * .46, Math.min(1, w / 650), st.spin, !st.stopped, st.delivery);
  }
  // influencer + ring light
  if (own(st, 7)) {
    const ix = x + w * 0.1, iy = y + h * 0.5;
    g.save(); g.globalCompositeOperation = 'lighter'; glow(g, ix, iy, 90, 'rgba(255,250,230,A)', 0.25); g.restore();
    g.save(); g.strokeStyle = '#fffbe8'; g.lineWidth = 7; g.shadowColor = '#fff'; g.shadowBlur = 18; g.beginPath(); g.arc(ix, iy, 34, 0, TAU); g.stroke(); g.restore();
    g.strokeStyle = '#555'; g.lineWidth = 3; g.beginPath(); g.moveTo(ix, iy + 34); g.lineTo(ix, fy + 10); g.stroke();
    hamster(g, ix - 8, iy + 18, 30, 0, { shades: true, fur: FURS.pink, noShadow: true }, st.time);
  }
  const gw = geraldStage(b, 2);
  geraldWheel(g, gw.x, gw.y, gw.r, st);
  deliveryCrate(g, x + w * .46, Math.min(y + h * .91, sceneFloorMaxY(b)), Math.min(1, w / 650), st.delivery ?? 0);
}

// ---------- era 3: the utility ----------
function city(g: G, b: Box, st: SceneState) {
  const { x, y, w, h } = b, run = !st.stopped;
  const hz = y + h * 0.6;
  const vib = sky(g, { x, y, w, h: hz - y + 6 }, ['#080a24', '#22194a', '#5e3266', '#c86a5a'], st);
  if (!vib) {
    stars(g, { x, y, w, h: h * 0.35 }, 70, st.time);
    const mx = x + w * 0.84, my = y + h * 0.2;
    glow(g, mx, my, 70, 'rgba(255,250,230,A)', 0.35);
    const mg = g.createRadialGradient(mx - 6, my - 6, 2, mx, my, 20); mg.addColorStop(0, '#fffdf0'); mg.addColorStop(1, '#e8dcb8');
    g.fillStyle = mg; g.beginPath(); g.arc(mx, my, 20, 0, TAU); g.fill();
    g.fillStyle = 'rgba(180,160,120,0.35)'; for (const [dx, dy, r] of [[-6, -4, 4], [5, 5, 3], [7, -7, 2]]) { g.beginPath(); g.arc(mx + dx, my + dy, r, 0, TAU); g.fill(); }
  }
  duskBackdrop(g, b, hz, run);
  // wind farm on the ridge behind the city
  const farms = Math.min(7, own(st, 11));
  for (let pass = 0; pass < 2; pass++) for (let k = 0; k < farms; k++) {
    const far = k % 2 === 1; if (far !== (pass === 0)) continue;
    const tx = x + w * (0.3 + k * 0.052), H = h * (far ? 0.12 : 0.17), base = hz - h * (far ? 0.12 : 0.07);
    g.save(); if (far) g.globalAlpha = 0.72;
    windTurbine(g, tx, base, H, st.spin * 1.1 + k * 0.9, st.time, k);
    g.restore();
  }
  // Hamster Dam across the gorge on the right
  const dam = own(st, 10), dx0 = x + w * 0.64, dx1 = x + w * 1.0, crest = hz - h * 0.17, foot = hz + h * 0.1;
  if (dam) hamsterDam(g, dx0, dx1, crest, foot, st.time, run ? Math.min(1.6, 0.5 + st.speed * 0.5) : 0, run, Math.min(9, dam * 2));
  else { g.save(); g.strokeStyle = 'rgba(232,238,248,0.28)'; g.lineWidth = 2; g.setLineDash([6, 7]); g.beginPath(); g.moveTo(dx0, crest); g.quadraticCurveTo((dx0 + dx1) / 2, crest + (foot - crest) * 0.16, dx1, crest); g.lineTo(dx1 - w * 0.02, foot); g.lineTo(dx0 + w * 0.02, foot); g.closePath(); g.stroke(); g.restore(); }
  // transmission line: Gerald's station → pylons → the grid
  const R = Math.min(w, h) * 0.155, floor = Math.min(y + h * 0.86, sceneFloorMaxY(b, 30)), cx = x + w * 0.22, cy = floor - R * 1.12;
  const p1 = pylon(g, x + w * 0.42, hz + h * 0.05, h * 0.27), p2 = pylon(g, x + w * 0.6, hz + h * 0.02, h * 0.22);
  // a wooden service pole behind Gerald takes his output up to the line
  const px0 = cx + R * 1.18, ptop = cy - R * 1.05;
  g.strokeStyle = '#4a3428'; g.lineWidth = 4; g.beginPath(); g.moveTo(px0, floor); g.lineTo(px0, ptop - 6); g.stroke();
  g.lineWidth = 3; g.beginPath(); g.moveTo(px0 - R * 0.28, ptop); g.lineTo(px0 + R * 0.28, ptop); g.moveTo(px0 - R * 0.22, ptop + 12); g.lineTo(px0 + R * 0.22, ptop + 12); g.stroke();
  g.strokeStyle = '#2a2638'; g.lineWidth = 2; g.beginPath(); g.moveTo(px0, floor - R * 0.4); g.quadraticCurveTo(cx + R * 0.6, floor - R * 0.1, cx + R * 0.2, floor - 6); g.stroke();
  const src: Array<[number, number]> = [[px0 - R * 0.24, ptop - 3], [px0 + R * 0.24, ptop - 3], [px0 - R * 0.18, ptop + 9], [px0 + R * 0.18, ptop + 9]];
  for (let i = 0; i < 4; i++) {
    wire(g, src[i][0], src[i][1], p1[i][0], p1[i][1], 16, st.time, run, i * 0.21);
    wire(g, p1[i][0], p1[i][1], p2[i][0], p2[i][1], 12, st.time, run, i * 0.17 + 0.4);
    wire(g, p2[i][0], p2[i][1], dam ? dx0 + w * 0.06 : x + w * 0.7, dam ? crest + 6 + i * 3 : hz - 6 + i * 2, 10, st.time, run, i * 0.13 + 0.7);
  }
  // substation in the foreground
  const sub = own(st, 9), sx = x + w * 0.38, sy = hz + h * 0.1, sw = w * 0.28, sh = h * 0.17;
  if (sub) substation(g, sx, sy, sw, sh, Math.min(3, sub), st.time, run);
  else { g.save(); g.strokeStyle = 'rgba(232,238,248,0.28)'; g.lineWidth = 2; g.setLineDash([6, 7]); g.strokeRect(sx, sy + sh * 0.35, sw, sh * 0.65); g.restore(); }
  // Gerald's generating station: plinth, wheel, neon
  g.fillStyle = '#2a2638'; rr(g, cx - R * 1.25, floor - 4, R * 2.5, 30, 6); g.fill();
  g.fillStyle = '#3a3448'; g.fillRect(cx - R * 1.25, floor - 4, R * 2.5, 4);
  g.save(); g.globalCompositeOperation = 'lighter'; glow(g, cx, cy, R * 1.6, 'rgba(120,170,255,A)', st.stopped ? 0.05 : 0.18); g.restore();
  geraldWheel(g, cx, cy, R, st);
  g.save(); g.font = `900 ${Math.round(Math.min(h * 0.026, w * 0.032))}px ${FONT}`; g.textAlign = 'center';
  g.shadowColor = '#ffd86a'; g.shadowBlur = st.stopped ? 0 : 12; g.fillStyle = st.stopped ? '#6a5a30' : '#ffd86a';
  g.fillText('GERALD GENERATING STATION', cx, floor + 17, R * 2.4); g.restore();
  if (w > 480) {
    switchboard(g, x + w * .9, y + h * .74, Math.min(.6, w / 900), st.spin, run);
    dispatchDesk(g, x + w * .74, Math.min(y + h * .89, sceneFloorMaxY(b, 44)), Math.min(.7, w / 900), st.spin, run, st.delivery);
    placard(g, x + w * .22, y + h * .24, Math.min(205, w * .33), 'RENEWABLE. QUESTIONABLE.', 'Please report unscheduled squeaks.', -.025);
  }
  deliveryCrate(g, x + w * .5, Math.min(y + h * .94, sceneFloorMaxY(b)), Math.min(.85, w / 700), st.delivery ?? 0);
}

/** Dashed outline where something not yet bought will go. */
function planned(g: G, cx: number, cy: number, rx: number, ry: number, from: number, to: number, color: string, tilt = 0) {
  g.save(); g.strokeStyle = color; g.lineWidth = 2; g.setLineDash([6, 8]);
  g.beginPath(); g.ellipse(cx, cy, rx, ry, tilt, from, to); g.stroke(); g.restore();
}
/** Earth wearing the Orbital Ring Wheel, seen from out by the star. */
function ringedEarth(g: G, cx: number, cy: number, r: number, st: SceneState) {
  const tilt = -0.32, band = (from: number, to: number, front: boolean) => {
    g.save(); g.translate(cx, cy); g.rotate(tilt);
    g.strokeStyle = front ? '#e8eef8' : '#6a7490'; g.lineWidth = Math.max(3, r * 0.16); g.beginPath(); g.ellipse(0, 0, r * 1.75, r * 0.5, 0, from, to); g.stroke();
    g.strokeStyle = front ? '#c99a4a' : '#4a4a5a'; g.lineWidth = 1;
    for (let k = 0; k < 36; k++) { const a = st.spin * 0.05 + (k / 36) * TAU; if ((Math.sin(a) > 0) !== front) continue; const px = Math.cos(a) * r * 1.75, py = Math.sin(a) * r * 0.5; g.beginPath(); g.moveTo(px, py - r * 0.08); g.lineTo(px, py + r * 0.08); g.stroke(); }
    if (front) { const a = st.spin * 0.4, px = Math.cos(a) * r * 1.75, py = Math.sin(a) * r * 0.5; if (Math.sin(a) > 0) hamster(g, px, py - r * 0.06, Math.max(7, r * 0.3), st.spin * 6, { fur: FURS.gerald, noShadow: true, sleep: st.stopped }, st.time); }
    g.restore();
  };
  band(Math.PI, TAU, false);
  globe(g, { cx, cy, R: r, rot: st.spin * 0.008, tilt: 0.35 }, st.time, 0.3);
  band(0, Math.PI, true);
}
/** Space backdrop unless a vibe replaces it; twinkling stars on top either way. */
function spaceSky(g: G, b: Box, st: SceneState, seed: number, tint: string, tint2: string) {
  if (st.vibes.has('vapor')) vapor(g, b, st.time); else deepSpace(g, b, seed, tint, tint2);
  if (st.vibes.has('hypno')) hypno(g, b, st.time);
  stars(g, b, 50, st.time, seed);
}
const SPACE_LABELS = [
  ['EARTH: NOW UNDER MANAGEMENT', 'Please keep all continents inside the wheel.'],
  ['THE SUN IS ON THE PAYROLL', 'Benefits include unlimited daylight.'],
  ['REGIONAL OFFICE: EVERYWHERE', 'Head office is still a cardboard box.'],
];
function spaceLabels(g: G, b: Box, st: SceneState, sat: 'station' | 'solar' | null) {
  const { x, y, w, h } = b;
  if (w <= 480) return;
  const [t, sub] = SPACE_LABELS[Math.max(0, Math.min(2, st.s.era - 5))];
  shippingLabel(g, x + w * .48, y + h * .79, w * .48 - 14, t, sub);
  const a = st.spin * .035;
  if (sat) satellite(g, x + w * (.2 + Math.cos(a) * .05), y + h * (.3 + Math.sin(a) * .03), 46, -.3, sat);
  cargoArrival(g, x + w * .60, y + h * .74, st.delivery ?? 0);
}

// ---------- era 4: the megaproject ----------
function mega(g: G, b: Box, st: SceneState) {
  const { x, y, w, h } = b, run = !st.stopped;
  const hz = y + h * 0.4;
  const vib = sky(g, { x, y, w, h: hz - y + 6 }, ['#04070f', '#0c1730', '#262a4a', '#6a4a5e'], st);
  if (!vib) stars(g, { x, y, w, h: h * 0.3 }, 70, st.time, 4);
  alps(g, b, hz);
  const cx = x + w * 0.54, cy = y + h * 0.64, rx = w * 0.41, ry = h * 0.135, tube = Math.max(7, h * 0.026);
  // fission: towers along the far bank, the reactor and its counter in front of them
  const reactors = own(st, 12), towers = Math.min(4, reactors);
  const tw = w * 0.075, th = h * 0.2;
  const towerAt = (k: number) => ({ tx: x + w * (0.735 + k * 0.077), base: hz + h * (0.035 + (k % 2) * 0.012) });
  if (!towers) {
    const { tx, base } = towerAt(1);
    g.save(); g.strokeStyle = 'rgba(232,238,248,0.28)'; g.lineWidth = 2; g.setLineDash([6, 7]);
    g.beginPath(); g.moveTo(tx - tw * 0.52, base); g.bezierCurveTo(tx - tw * 0.3, base - th * 0.45, tx - tw * 0.34, base - th * 0.8, tx - tw * 0.4, base - th); g.lineTo(tx + tw * 0.4, base - th); g.bezierCurveTo(tx + tw * 0.34, base - th * 0.8, tx + tw * 0.3, base - th * 0.45, tx + tw * 0.52, base); g.stroke(); g.restore();
  }
  for (let k = 0; k < towers; k++) { const { tx, base } = towerAt(k); coolingTower(g, tx, base, tw, th); }
  for (let k = 0; k < towers; k++) { const { tx, base } = towerAt(k); steam(g, tx, base - th, tw, st.time, k, run); }
  if (reactors) reactorBlock(g, x + w * 0.6, hz + h * 0.06, h * 0.11, reactors * 2, run, st.time);
  // the crane is lowering another coil toward the tokamak
  towerCrane(g, x + w * 0.42, hz + h * 0.07, y + h * 0.2, w * 0.34, st.time, run, 0.36);
  // Large Hadron Wheel: shafts and back half, then the infield, then the near half with its runners
  const collider_ = own(st, 13);
  if (collider_) {
    [3.55, 4.25, 5.05, 5.85].forEach((a, i) => accessShaft(g, cx + Math.cos(a) * (rx + w * 0.03), cy + Math.sin(a) * (ry + h * 0.025), Math.max(10, w * 0.022), i + 1, st.time, run));
    collider(g, cx, cy, rx, ry, tube, st.spin, st.time, run, false, 0);
  } else planned(g, cx, cy, rx, ry, 0, TAU, 'rgba(168,240,255,0.22)');
  const kR = Math.min(w * 0.11, h * 0.12), ky = cy - h * 0.015;
  if (own(st, 14)) {
    tokamak(g, cx, ky, kR, st.spin, st.time, run);
    floodlight(g, cx - rx * 0.62, cy + ry * 0.2, cy - h * 0.14, cx - kR * 0.4, ky, run);
    floodlight(g, cx + rx * 0.64, cy + ry * 0.1, cy - h * 0.15, cx + kR * 0.3, ky, run);
  } else tokamakSite(g, cx, ky, kR);
  if (collider_) collider(g, cx, cy, rx, ry, tube, st.spin, st.time, run, true, Math.min(12, 4 + collider_));
  // the near road: a crew wheeling a spare magnet, cones, the visitor notice
  const road = Math.min(y + h * 0.9, sceneFloorMaxY(b, 10));
  if (w > 480) {
    if (collider_) {
      signpost(g, x + w * 0.46, road - 2, 118, 'LHW · 27 km OF WHEEL', 'Please do not tap the glass');
      magnetCrew(g, x + w * 0.52, x + w * 0.76, road, h * 0.03, st.time, st.spin * 2, run, 7);
    }
    cone(g, x + w * 0.38, road, 14); cone(g, x + w * 0.77, road, 14);
    switchboard(g, x + w * .86, y + h * .74, .66, st.spin, run);
  }
  const gw = geraldStage(b, 4);
  geraldWheel(g, gw.x, gw.y, gw.r, st);
  if (w > 480 && collider_) shippingLabel(g, x + w * .04, y + h * .18, Math.min(w * .36, 240), 'CERN HAS LEFT 14 MESSAGES', 'Gerald has put his phone on silent.');
  deliveryCrate(g, x + w * .52, road, .85, st.delivery ?? 0);
}

// ---------- era 5: the planet ----------
function planet(g: G, b: Box, st: SceneState) {
  const { x, y, w, h } = b, run = !st.stopped;
  spaceSky(g, b, st, 3, '90,120,255', '255,120,200');
  const o = { cx: x + w * 0.5, cy: y + h * 0.5, R: Math.min(w, h) * 0.27, rot: 0.4 + st.spin * 0.008, tilt: 0.38 };
  const ring = (front: boolean) => planned(g, o.cx, o.cy, o.R * 1.45, o.R * 0.36, front ? 0 : Math.PI, front ? Math.PI : TAU, front ? 'rgba(232,238,248,0.3)' : 'rgba(232,238,248,0.15)', -0.32);
  ring(false);
  globe(g, o, st.time);
  const wheels = Math.min(3, own(st, 15));
  for (let k = 0; k < wheels; k++) { const [lon, lat] = [[0.35, 0.62], [-1.75, 0.7], [2.3, -0.42]][k]; continentalWheel(g, o, lon, lat, 0.4, st.spin, st.time, run); }
  if (own(st, 16)) coreCutaway(g, o, st.spin, st.speed, st.time, run, style(st, 2));
  ring(true);
  const mr = o.R * 0.24, mx = x + w * 0.85, my = y + h * 0.3 + Math.sin(st.time * 0.2) * 4;
  moonColony(g, mx, my, mr, Math.min(4, own(st, 17)), st.spin, st.speed, st.time, run, style(st, 3));
  spaceLabels(g, b, st, 'station');
  gerCam(g, b, st);
}

// ---------- era 6: the star ----------
function star(g: G, b: Box, st: SceneState) {
  const { x, y, w, h } = b, run = !st.stopped, rgb = st.vibes.has('rgb');
  spaceSky(g, b, st, 5, '255,120,80', '200,90,255');
  const cx = x + w * 0.5, cy = y + h * 0.48, R = Math.min(w, h) * 0.12;
  const dyson = own(st, 20);
  const n = dyson ? Math.min(520, 80 + (own(st, 18) + own(st, 19) + dyson * 4) * 4) : 0;
  const cols = Math.min(5, dyson);
  const col = (front: boolean) => {
    for (let k = 0; k < cols; k++) {
      const a = st.spin * 0.006 + (k / cols) * TAU + 0.5, sa = Math.sin(a); if ((sa > 0) !== front) continue;
      const px = cx + Math.cos(a) * R * 2.9, py = cy + sa * R * 0.9;
      g.save(); if (!front) g.globalAlpha = 0.55;
      collector(g, px, py, R * (front ? 0.3 : 0.22), a * 0.3, st.spin, st.speed, st.time, run, style(st, k));
      g.restore();
    }
  };
  swarm(g, cx, cy, R, n, st.time, false, rgb, st.hue); col(false);
  sun(g, cx, cy, R, st.time, run);
  swarm(g, cx, cy, R, n, st.time, true, rgb, st.hue);
  if (own(st, 19)) mercury(g, x + w * 0.82, y + h * 0.27, R * 0.32, cx + R * 1.7, cy - R * 0.4, st.time, run, Math.min(3, own(st, 19)));
  col(true);
  if (own(st, 18)) ringedEarth(g, x + w * 0.17, y + h * 0.33, Math.min(w, h) * 0.05, st);
  spaceLabels(g, b, st, dyson ? 'solar' : null);
  gerCam(g, b, st);
}

// ---------- era 7: the galaxy ----------
function galaxy(g: G, b: Box, st: SceneState) {
  const { x, y, w, h } = b, run = !st.stopped, rgb = st.vibes.has('rgb');
  spaceSky(g, b, st, 8, '120,60,220', '40,140,220');
  const cx = x + w * 0.5, cy = y + h * 0.47, R = Math.min(w, h) * 0.44, squash = 0.5, ang = st.spin * 0.02;
  if (own(st, 23)) bigSpin(g, cx, cy, R * 1.05, st.spin, st.time, run, rgb, st.hue);
  spiralGalaxy(g, cx, cy, R, ang, squash);
  if (rgb) { g.save(); g.globalCompositeOperation = 'color'; g.fillStyle = `hsla(${st.hue % 360},90%,60%,0.45)`; g.beginPath(); g.ellipse(cx, cy, R, R * squash, 0, 0, TAU); g.fill(); g.restore(); }
  // galactic arm wheels: stations along the arms, piped to the core
  const stations = Math.min(4, own(st, 22));
  for (let k = 0; k < stations; k++) {
    const p = armPoint(cx, cy, R, ang, squash, k % 2, 0.88 - Math.floor(k / 2) * 0.34);
    g.save(); g.strokeStyle = 'rgba(209,189,146,.35)'; g.lineWidth = 1; g.setLineDash([3, 5]); g.lineDashOffset = -st.spin * 2;
    g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo((cx + p.x) / 2, p.y, p.x, p.y); g.stroke(); g.restore();
    g.save(); g.globalCompositeOperation = 'lighter'; glow(g, p.x, p.y, 26, 'rgba(255,210,140,A)', run ? 0.35 : 0.1); g.restore();
    wheelWith(g, p.x, p.y, 11, st.spin * 1.4 + k, style(st, k), st.speed, (fx, fy) => hamster(g, fx, fy, 8, st.spin * 6, { fur: FURS.gerald, noShadow: true, sleep: st.stopped }, st.time), false);
  }
  if (own(st, 21)) blackHole(g, cx + R * 0.6, cy - R * 0.4, Math.max(10, R * 0.055), st.spin, st.speed, st.time, run, style(st, 5));
  spaceLabels(g, b, st, null);
  gerCam(g, b, st);
}

/** Picture-in-picture: Gerald is still down there, powering all of it. */
function gerCam(g: G, b: Box, st: SceneState) {
  const w = Math.min(190, b.w * 0.26), h = w * 0.72, x = b.x + 14, y = b.y + b.h - h - 46;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 16; g.fillStyle = '#000'; rr(g, x, y, w, h, 10); g.fill(); g.shadowBlur = 0;
  rr(g, x, y, w, h, 10); g.clip();
  const bg = g.createLinearGradient(0, y, 0, y + h); bg.addColorStop(0, '#c49762'); bg.addColorStop(1, '#8a6034');
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  g.fillStyle = '#e8d8b0'; g.fillRect(x, y + h * 0.82, w, h * 0.18);
  geraldWheel(g, x + w / 2, y + h * 0.45, h * 0.32, st);
  g.fillStyle = 'rgba(0,0,0,0.18)'; for (let ly = y; ly < y + h; ly += 3) g.fillRect(x, ly, w, 1);
  g.restore();
  g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1.5; rr(g, x, y, w, h, 10); g.stroke();
  g.fillStyle = Math.floor(st.time * 1.5) % 2 ? '#ff3a3a' : '#7a1a1a'; g.beginPath(); g.arc(x + 14, y + 14, 4, 0, TAU); g.fill();
  g.fillStyle = '#fff'; g.font = `800 10px ${FONT}`; g.fillText('GERALD CAM · LIVE', x + 24, y + 18);
  const tt = Math.floor(st.s.t); g.font = `600 9px ${FONT}`; g.fillStyle = 'rgba(255,255,255,0.7)';
  g.fillText(`${String(Math.floor(tt / 3600)).padStart(2, '0')}:${String(Math.floor(tt / 60) % 60).padStart(2, '0')}:${String(tt % 60).padStart(2, '0')}`, x + w - 52, y + h - 8);
}

export const SCENES = [shoebox, garage, startup, city, mega, planet, star, galaxy];

const KINDS: GymKind[] = ['press', 'squat', 'deadlift', 'curl', 'press'];
/** Hamster Gym: one lifting station per gym (up to five) in front of a mirror strip. */
function gymCorner(g: G, b: Box, st: SceneState, fy: number) {
  const { x, w, h } = b, ng = Math.min(5, own(st, 3));
  if (!ng) return;
  const s = h * 0.058, gy = fy + h * 0.08, gap = Math.min(w * 0.095, s * 2.1), startX = x + w * 0.57;
  const mx = startX - s * 1.1, mw = gap * (ng - 1) + s * 2.2, my = fy - h * 0.055;
  mirror(g, mx, my, mw, h * 0.055 + 3, () => { for (let k = 0; k < ng; k++) gymStation(g, startX + k * gap, my + h * 0.12, s * 0.9, KINDS[k], st.time, { stopped: st.stopped, phase: k * 1.3, mat: false, rack: false }); });
  g.save(); g.fillStyle = '#ff4fa3'; g.font = `900 ${Math.round(s * 0.42)}px ${FONT}`; g.textAlign = 'center'; g.shadowColor = '#ff4fa3'; g.shadowBlur = 10; g.fillText('24H', mx + mw - s * 0.45, my - 5); g.restore();
  for (let k = 0; k < ng; k++) gymStation(g, startX + k * gap, gy, s, KINDS[k], st.time, { stopped: st.stopped, phase: k * 1.3, fur: k % 2 ? FURS.gerald : FURS.grey });
}
