// Megaproject hardware: the Alps, fission cooling towers, the Large Hadron Wheel (a glass tube with hamsters in it),
// a tokamak with D-coils and a plasma window, a tower crane and a hard-hat crew. Same workshop materials as the garage.
import { FONT, FURS, TAU, glow, hamster, hash, rr, shadow } from './draw';
import { gerbil } from './critters';
import { haze, layer, puff, ridge, type Rect } from './backdrop';
type G = CanvasRenderingContext2D;



/** Mountains, valley fields, hedgerows and village lights; static, so it is cached. */
export function alps(g: G, b: Rect, hz: number) {
  layer(g, b, 'mega-alps', (c) => {
    const { x, w, h } = b, bottom = b.y + h;
    // dawn glow behind the range
    const dg = c.createRadialGradient(x + w * 0.62, hz, 0, x + w * 0.62, hz, w * 0.75);
    dg.addColorStop(0, 'rgba(255,170,110,0.55)'); dg.addColorStop(0.35, 'rgba(200,110,120,0.22)'); dg.addColorStop(1, 'rgba(80,60,120,0)');
    c.fillStyle = dg; c.fillRect(x, b.y, w, hz - b.y + 2);
    // far range with snow caps
    const far = c.createLinearGradient(0, hz - h * 0.2, 0, hz); far.addColorStop(0, '#4a5878'); far.addColorStop(1, '#2c3650');
    const peaks: Array<[number, number]> = [];
    c.fillStyle = far; c.beginPath(); c.moveTo(x, hz + 2);
    for (let i = 0; i <= 14; i++) {
      const px = x + (i / 14) * w, up = i % 2 === 1, py = up ? hz - h * (0.1 + hash(i + 3) * 0.09) : hz - h * (0.03 + hash(i + 8) * 0.04);
      c.lineTo(px + (hash(i) - 0.5) * w * 0.03, py); if (up) peaks.push([px, py]);
    }
    c.lineTo(x + w, hz + 2); c.closePath(); c.fill();
    // snow: a lit cap on each peak, shaded on the right flank
    for (const [px, py] of peaks) {
      const d = h * 0.045;
      c.fillStyle = '#e8eef8'; c.beginPath(); c.moveTo(px, py); c.lineTo(px - d * 0.9, py + d); c.lineTo(px - d * 0.45, py + d * 0.75); c.lineTo(px - d * 0.15, py + d * 1.05); c.lineTo(px + d * 0.2, py + d * 0.7); c.lineTo(px + d * 0.75, py + d * 0.95); c.closePath(); c.fill();
      c.fillStyle = 'rgba(120,140,190,0.55)'; c.beginPath(); c.moveTo(px, py); c.lineTo(px + d * 0.2, py + d * 0.7); c.lineTo(px + d * 0.75, py + d * 0.95); c.closePath(); c.fill();
      c.fillStyle = 'rgba(255,200,160,0.35)'; c.beginPath(); c.moveTo(px, py); c.lineTo(px - d * 0.9, py + d); c.lineTo(px - d * 0.45, py + d * 0.75); c.closePath(); c.fill();
    }
    haze(c, x + w * 0.5, hz - h * 0.01, w * 0.6, h * 0.025, '255,190,160', 0.18, 8, 3);
    // nearer foothills
    const near = c.createLinearGradient(0, hz - h * 0.08, 0, hz + 4); near.addColorStop(0, '#22304a'); near.addColorStop(1, '#1a2636');
    ridge(c, x, w, hz + 2, h * 0.06, hz + 6, 4.2, near, 40, 0.25);
    // valley floor
    const vg = c.createLinearGradient(0, hz, 0, bottom); vg.addColorStop(0, '#1e3036'); vg.addColorStop(0.35, '#22382e'); vg.addColorStop(1, '#2a4630');
    c.fillStyle = vg; c.fillRect(x, hz + 3, w, bottom - hz - 3);
    // receding field patches
    const vx = x + w * 0.55;
    for (let r = 0; r < 9; r++) {
      const d0 = r / 9, d1 = (r + 1) / 9, y0 = hz + 3 + Math.pow(d0, 1.7) * (bottom - hz), y1 = hz + 3 + Math.pow(d1, 1.7) * (bottom - hz);
      const cols = 7;
      for (let k = -cols; k < cols; k++) {
        const s0 = 0.2 + d0 * 1.6, s1 = 0.2 + d1 * 1.6, u0 = k / cols, u1 = (k + 1) / cols;
        const tone = hash(r * 31 + k * 7);
        c.fillStyle = tone < 0.33 ? 'rgba(70,110,60,0.16)' : tone < 0.6 ? 'rgba(120,130,70,0.1)' : 'rgba(20,40,30,0.14)';
        c.beginPath(); c.moveTo(vx + u0 * w * s0, y0); c.lineTo(vx + u1 * w * s0, y0); c.lineTo(vx + u1 * w * s1, y1); c.lineTo(vx + u0 * w * s1, y1); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(10,24,18,0.16)'; c.lineWidth = 0.5 + d1 * 0.6; c.stroke();
      }
    }
    for (let i = 0; i < 160; i++) {
      const d = hash(i * 9 + 4), ty = hz + 6 + Math.pow(d, 0.7) * (bottom - hz - 6), tx = x + hash(i * 13 + 1) * w, sz = 1 + d * 4;
      c.strokeStyle = hash(i) > 0.5 ? 'rgba(120,170,100,0.22)' : 'rgba(10,30,20,0.3)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(tx - sz, ty); c.lineTo(tx - sz * 0.4, ty - sz * 1.6); c.moveTo(tx, ty); c.lineTo(tx + sz * 0.2, ty - sz * 2); c.moveTo(tx + sz, ty); c.lineTo(tx + sz * 0.6, ty - sz * 1.4); c.stroke();
    }
    // a road to the horizon
    c.fillStyle = 'rgba(40,40,48,0.8)'; c.beginPath(); c.moveTo(vx - 2, hz + 3); c.lineTo(vx + 2, hz + 3); c.lineTo(x + w * 0.98, bottom); c.lineTo(x + w * 0.86, bottom); c.closePath(); c.fill();
    // tree lines and village lights along the horizon
    for (let i = 0; i < 90; i++) {
      const tx = x + hash(i * 3 + 1) * w, ty = hz + 3 + hash(i * 5 + 2) * h * 0.05, tr = 2 + hash(i) * 3.5;
      c.fillStyle = i % 3 ? '#152420' : '#1b2c22'; c.beginPath(); c.ellipse(tx, ty, tr, tr * 1.3, 0, 0, TAU); c.fill();
    }
    for (let i = 0; i < 26; i++) {
      const tx = x + w * (0.05 + hash(i + 70) * 0.9), ty = hz + 4 + hash(i + 71) * h * 0.04;
      c.fillStyle = 'rgba(255,210,130,0.85)'; c.fillRect(tx, ty, 1.6, 1.6);
    }
  });
}

/** Hyperboloid cooling tower with banding, a red beacon and (from `steam`) a drifting plume. Base at (x, base). */
export function coolingTower(g: G, x: number, base: number, tw: number, th: number) {
  const top = base - th, waist = tw * 0.34, rim = tw * 0.4, foot = tw * 0.52;
  shadow(g, x, base, foot * 1.25, foot * 0.18, 0.35);
  const body = () => { g.beginPath(); g.moveTo(x - foot, base); g.bezierCurveTo(x - waist * 0.9, base - th * 0.45, x - waist, top + th * 0.2, x - rim, top); g.lineTo(x + rim, top); g.bezierCurveTo(x + waist, top + th * 0.2, x + waist * 0.9, base - th * 0.45, x + foot, base); g.closePath(); };
  const tg = g.createLinearGradient(x - foot, 0, x + foot, 0);
  tg.addColorStop(0, '#6b7180'); tg.addColorStop(0.3, '#d9dde4'); tg.addColorStop(0.55, '#b8bec8'); tg.addColorStop(1, '#4d5260');
  g.fillStyle = tg; body(); g.fill();
  g.save(); body(); g.clip();
  // warm under-light from the plant, cool sky light up top
  const lg = g.createLinearGradient(0, top, 0, base); lg.addColorStop(0, 'rgba(160,180,230,0.15)'); lg.addColorStop(0.7, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(255,170,90,0.25)');
  g.fillStyle = lg; g.fillRect(x - foot, top, foot * 2, th);
  g.fillStyle = 'rgba(190,60,60,0.75)'; g.fillRect(x - foot, top + th * 0.06, foot * 2, th * 0.05);
  g.fillStyle = 'rgba(240,240,240,0.7)'; g.fillRect(x - foot, top + th * 0.11, foot * 2, th * 0.03);
  g.strokeStyle = 'rgba(40,44,56,0.18)'; g.lineWidth = 1;
  for (let i = 1; i < 9; i++) { const yy = top + th * (0.2 + i * 0.09); g.beginPath(); g.moveTo(x - foot, yy); g.lineTo(x + foot, yy); g.stroke(); }
  // inlet arches at the base
  g.fillStyle = '#24262e'; for (let i = -3; i <= 3; i++) { const ax = x + i * foot * 0.27; g.beginPath(); g.moveTo(ax - foot * 0.1, base); g.lineTo(ax, base - th * 0.05); g.lineTo(ax + foot * 0.1, base); g.fill(); }
  g.restore();
  g.fillStyle = '#3a3e48'; g.beginPath(); g.ellipse(x, top, rim, rim * 0.18, 0, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,190,120,0.35)'; g.beginPath(); g.ellipse(x, top + 1, rim * 0.8, rim * 0.1, 0, 0, TAU); g.fill();
}
/** Billowing plume: puffs rise, swell, drift right and fade; lit warm from below. */
export function steam(g: G, x: number, top: number, tw: number, time: number, seed: number, running: boolean) {
  const n = 7, rate = running ? 0.11 : 0.03;
  for (let i = n - 1; i >= 0; i--) {
    const p = (time * rate + i / n + hash(seed) ) % 1, r = tw * (0.3 + p * 0.65);
    const px = x + p * tw * 1.4 + Math.sin(p * 5 + seed) * tw * 0.12, py = top - tw * 0.1 - p * tw * 2.6;
    puff(g, px, py, r, `rgba(250,246,240,0.95)`, `rgba(150,160,185,0.9)`, (running ? 0.85 : 0.45) * (1 - p) * Math.min(1, p * 6 + 0.3));
  }
}

/** Reactor building: a containment dome, turbine hall and a counter of hamsters split today. */
export function reactorBlock(g: G, x: number, base: number, s: number, split: number, running: boolean, time: number) {
  shadow(g, x + s * 0.3, base, s * 1.2, s * 0.12, 0.35);
  // turbine hall
  const hg = g.createLinearGradient(0, base - s * 0.5, 0, base); hg.addColorStop(0, '#8b8f9c'); hg.addColorStop(1, '#5a5e6c');
  g.fillStyle = hg; g.fillRect(x - s * 0.1, base - s * 0.42, s * 1.1, s * 0.42);
  g.fillStyle = '#4a4e5c'; g.fillRect(x - s * 0.1, base - s * 0.46, s * 1.1, s * 0.05);
  for (let i = 0; i < 6; i++) { g.fillStyle = running && hash(i + 3) > 0.25 ? 'rgba(255,214,130,0.9)' : 'rgba(60,64,80,0.9)'; g.fillRect(x + s * (0.38 + i * 0.1), base - s * 0.34, s * 0.06, s * 0.08); }
  // dome
  const dx = x + s * 0.1, dr = s * 0.36;
  g.fillStyle = '#9da2ae'; g.fillRect(dx - dr, base - s * 0.48, dr * 2, s * 0.48);
  const dg = g.createRadialGradient(dx - dr * 0.4, base - s * 0.62, dr * 0.1, dx, base - s * 0.48, dr * 1.1);
  dg.addColorStop(0, '#f2f4f8'); dg.addColorStop(0.6, '#b8bdc8'); dg.addColorStop(1, '#6a6f7c');
  g.fillStyle = dg; g.beginPath(); g.arc(dx, base - s * 0.48, dr, Math.PI, TAU); g.fill();
  g.strokeStyle = 'rgba(60,64,80,0.25)'; g.lineWidth = 1; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(dx - dr, base - s * 0.48 + i * s * 0.11); g.lineTo(dx + dr, base - s * 0.48 + i * s * 0.11); g.stroke(); }
  // Cherenkov glow leaking from the dome hatch
  if (running) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, dx, base - s * 0.08, s * 0.4, 'rgba(80,170,255,A)', 0.35 + 0.1 * Math.sin(time * 3)); g.restore(); }
  g.fillStyle = running ? '#7ad0ff' : '#3a4a5a'; rr(g, dx - s * 0.07, base - s * 0.2, s * 0.14, s * 0.2, s * 0.04); g.fill();
  g.fillStyle = '#ffd84a'; g.beginPath(); g.arc(dx, base - s * 0.66, s * 0.07, 0, TAU); g.fill();
  g.fillStyle = '#1a1a1a'; for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + k * TAU / 3; g.beginPath(); g.moveTo(dx, base - s * 0.66); g.arc(dx, base - s * 0.66, s * 0.06, a - 0.5, a + 0.5); g.fill(); }
  // the counter
  const bx = x + s * 0.32, by = base - s * 0.92, bw = s * 0.82, bh = s * 0.3;
  g.strokeStyle = '#3a3e48'; g.lineWidth = 2; g.beginPath(); g.moveTo(bx + bw * 0.2, by + bh); g.lineTo(bx + bw * 0.2, base - s * 0.46); g.moveTo(bx + bw * 0.8, by + bh); g.lineTo(bx + bw * 0.8, base - s * 0.46); g.stroke();
  g.fillStyle = '#1a1c24'; rr(g, bx, by, bw, bh, 3); g.fill(); g.strokeStyle = '#c9a967'; g.lineWidth = 1; g.stroke();
  g.textAlign = 'center'; g.fillStyle = '#ffd86a'; g.font = `900 ${Math.max(7, s * 0.075)}px ${FONT}`; g.fillText('HAMSTERS SPLIT TODAY', bx + bw / 2, by + bh * 0.36, bw - 6);
  g.fillStyle = running ? '#ff7a5a' : '#8a5a50'; g.font = `900 ${Math.max(9, s * 0.13)}px ${FONT}`; g.fillText(String(split), bx + bw / 2, by + bh * 0.82, bw - 6); g.textAlign = 'left';
}

/** Point on the collider ellipse and the glass tube's apparent radius there (fatter toward the viewer). */
function ringPt(cx: number, cy: number, rx: number, ry: number, a: number, t: number) {
  return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, r: t * (0.55 + 0.45 * (Math.sin(a) + 1) / 2) };
}
/** Draw half of the Large Hadron Wheel: back (`front=false`) before the infield, front after it. */
export function collider(g: G, cx: number, cy: number, rx: number, ry: number, t: number, spin: number, time: number, running: boolean, front: boolean, crew: number) {
  const from = front ? 0 : Math.PI, to = front ? Math.PI : TAU, N = 40;
  const seg = (k: number) => from + (k / N) * (to - from);
  // trench / berm the tube rests in
  for (let pass = 0; pass < 2; pass++) for (let k = 0; k < N; k++) {
    const a = seg(k), b2 = seg(k + 1), p = ringPt(cx, cy, rx, ry, a, t), q = ringPt(cx, cy, rx, ry, b2, t);
    g.lineCap = 'round';
    g.strokeStyle = pass ? '#5b5a52' : 'rgba(10,16,14,0.55)'; g.lineWidth = p.r * (pass ? 2.3 : 3.2);
    g.beginPath(); g.moveTo(p.x, p.y + p.r * (pass ? 0.75 : 1.05)); g.lineTo(q.x, q.y + q.r * (pass ? 0.75 : 1.05)); g.stroke();
  }
  // hamsters inside the front arc, running clockwise with the beam
  if (front) for (let k = 0; k < crew; k++) {
    const a = ((spin * 0.35 + k / crew) % 1) * Math.PI, p = ringPt(cx, cy, rx, ry, a, t);
    if (a < 0.12 || a > Math.PI - 0.12) continue;
    const tan = Math.atan2(Math.cos(a) * ry, -Math.sin(a) * rx);
    g.save(); g.translate(p.x, p.y + p.r * 0.72); g.rotate(tan + Math.PI);
    hamster(g, 0, 0, p.r * 1.9, spin * 7 + k, { fur: k % 3 ? FURS.gerald : FURS.white, noShadow: true, sleep: !running, flip: true }, time);
    g.restore();
  }
  // glass body, magnet sleeves and brass collars
  for (let k = 0; k < N; k++) {
    const a = seg(k), b2 = seg(k + 1), p = ringPt(cx, cy, rx, ry, a, t), q = ringPt(cx, cy, rx, ry, b2, t);
    g.lineCap = 'butt';
    g.strokeStyle = 'rgba(170,220,255,0.22)'; g.lineWidth = p.r * 2; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = Math.max(1, p.r * 0.18); g.beginPath(); g.moveTo(p.x, p.y - p.r * 0.62); g.lineTo(q.x, q.y - q.r * 0.62); g.stroke();
    g.strokeStyle = 'rgba(40,70,110,0.35)'; g.lineWidth = Math.max(1, p.r * 0.12); g.beginPath(); g.moveTo(p.x, p.y + p.r * 0.85); g.lineTo(q.x, q.y + q.r * 0.85); g.stroke();
  }
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * TAU + 0.07; if ((Math.sin(a) >= 0) !== front) continue;
    const p = ringPt(cx, cy, rx, ry, a, t); let tan = Math.atan2(Math.cos(a) * ry, -Math.sin(a) * rx);
    if (tan > Math.PI / 2) tan -= Math.PI; else if (tan < -Math.PI / 2) tan += Math.PI;
    g.save(); g.translate(p.x, p.y); g.rotate(tan);
    if (k % 3 === 0) {
      // blue dipole magnet sleeve
      const mg = g.createLinearGradient(0, -p.r, 0, p.r); mg.addColorStop(0, '#7ab0ff'); mg.addColorStop(0.45, '#2a5ab8'); mg.addColorStop(1, '#122a60');
      g.fillStyle = mg; rr(g, -p.r * 1.6, -p.r * 1.08, p.r * 3.2, p.r * 2.16, p.r * 0.5); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.8)'; g.font = `800 ${Math.max(5, p.r * 0.7)}px ${FONT}`; g.textAlign = 'center'; g.fillText('LHW', 0, p.r * 0.28); g.textAlign = 'left';
    } else {
      const bg2 = g.createLinearGradient(0, -p.r, 0, p.r); bg2.addColorStop(0, '#ffe2a0'); bg2.addColorStop(0.5, '#c99a4a'); bg2.addColorStop(1, '#7a5422');
      g.fillStyle = bg2; rr(g, -p.r * 0.22, -p.r * 1.12, p.r * 0.44, p.r * 2.24, p.r * 0.15); g.fill();
    }
    g.restore();
  }
  // beam: a glowing core and bright bunches racing round
  g.save(); g.globalCompositeOperation = 'lighter';
  g.strokeStyle = running ? 'rgba(120,220,255,0.55)' : 'rgba(80,120,160,0.2)'; g.lineWidth = Math.max(1.2, t * 0.25);
  g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, from, to); g.stroke();
  if (running) for (let k = 0; k < 6; k++) {
    const base = spin * 1.6 + (k * TAU) / 6;
    for (let tr = 0; tr < 5; tr++) {
      const a = ((base - tr * 0.05) % TAU + TAU) % TAU; if ((Math.sin(a) >= 0) !== front) continue;
      const p = ringPt(cx, cy, rx, ry, a, t);
      glow(g, p.x, p.y, p.r * (1.3 - tr * 0.18), 'rgba(170,240,255,A)', 0.7 - tr * 0.13);
    }
  }
  g.restore();
}
/** An access shaft above the tunnel: a squat drum with a beacon. */
export function accessShaft(g: G, x: number, y: number, s: number, n: number, time: number, running: boolean) {
  shadow(g, x, y, s * 0.9, s * 0.2, 0.4);
  const sg = g.createLinearGradient(x - s * 0.6, 0, x + s * 0.6, 0); sg.addColorStop(0, '#6a7080'); sg.addColorStop(0.4, '#c4c8d2'); sg.addColorStop(1, '#5a5e6c');
  g.fillStyle = sg; g.fillRect(x - s * 0.6, y - s * 0.7, s * 1.2, s * 0.7);
  g.beginPath(); g.ellipse(x, y, s * 0.6, s * 0.16, 0, 0, Math.PI); g.fill();
  g.fillStyle = '#2a5ab8'; g.beginPath(); g.ellipse(x, y - s * 0.7, s * 0.62, s * 0.17, 0, 0, TAU); g.fill();
  g.fillStyle = '#ffffffcc'; g.font = `800 ${Math.max(6, s * 0.32)}px ${FONT}`; g.textAlign = 'center'; g.fillText(`P${n}`, x, y - s * 0.22); g.textAlign = 'left';
  if (running && Math.sin(time * 2.4 + n * 1.7) > 0.3) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, x, y - s * 0.95, s * 0.6, 'rgba(255,80,60,A)', 0.8); g.restore(); }
  g.fillStyle = '#ff5a4a'; g.beginPath(); g.arc(x, y - s * 0.92, Math.max(1.2, s * 0.08), 0, TAU); g.fill();
}

/** Tokamak: torus of steel with D-shaped field coils, a central solenoid and a cut-away plasma window. */
export function tokamak(g: G, cx: number, cy: number, R: number, spin: number, time: number, running: boolean) {
  const k = 0.38, tr = R * 0.32, N = 44;
  shadow(g, cx, cy + R * k + tr * 0.9, R * 1.55, R * 0.32, 0.45);
  // concrete plinth
  g.fillStyle = '#4a4c56'; g.beginPath(); g.ellipse(cx, cy + tr * 0.9, R * 1.45, R * 1.45 * k, 0, 0, TAU); g.fill();
  g.fillStyle = '#6a6c78'; g.beginPath(); g.ellipse(cx, cy + tr * 0.75, R * 1.45, R * 1.45 * k, 0, 0, TAU); g.fill();
  g.strokeStyle = '#ffc43a'; g.lineWidth = 2; g.setLineDash([6, 5]); g.beginPath(); g.ellipse(cx, cy + tr * 0.75, R * 1.38, R * 1.38 * k, 0, 0, TAU); g.stroke(); g.setLineDash([]);
  const pulse = running ? 0.75 + 0.25 * Math.sin(time * 6) : 0.15;
  const win = (a: number) => Math.abs(a - Math.PI * 0.5) < 0.62;
  const order = Array.from({ length: N }, (_, i) => (i / N) * TAU).sort((a, b) => Math.sin(a) - Math.sin(b));
  let soleDrawn = false;
  const solenoid = () => {
    const sw = R * 0.26, top = cy - R * 0.95;
    const sg = g.createLinearGradient(cx - sw, 0, cx + sw, 0); sg.addColorStop(0, '#5a5e6c'); sg.addColorStop(0.35, '#e2e6ee'); sg.addColorStop(1, '#4a4e5c');
    g.fillStyle = sg; g.fillRect(cx - sw, top, sw * 2, cy - top + tr * 0.2);
    g.fillStyle = '#c99a4a'; for (let i = 0; i < 5; i++) g.fillRect(cx - sw, top + R * 0.12 + i * R * 0.16, sw * 2, R * 0.04);
    g.fillStyle = '#8a8e9c'; g.beginPath(); g.ellipse(cx, top, sw, sw * k, 0, 0, TAU); g.fill();
    g.fillStyle = '#ffd86a'; g.beginPath(); g.arc(cx, top - 4, 3, 0, TAU); g.fill();
  };
  for (const a of order) {
    if (!soleDrawn && Math.sin(a) > -0.05) { solenoid(); soleDrawn = true; }
    const px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R * k, light = 0.5 + 0.5 * Math.cos(a + 2.2);
    if (win(a)) {
      g.fillStyle = '#1a0a20'; g.beginPath(); g.arc(px, py, tr, 0, TAU); g.fill();
    } else {
      const vg = g.createRadialGradient(px - tr * 0.35, py - tr * 0.45, tr * 0.1, px, py, tr);
      vg.addColorStop(0, `rgb(${Math.round(200 + light * 50)},${Math.round(205 + light * 45)},${Math.round(215 + light * 40)})`); vg.addColorStop(0.7, '#8a8f9e'); vg.addColorStop(1, '#4a4e5c');
      g.fillStyle = vg; g.beginPath(); g.arc(px, py, tr, 0, TAU); g.fill();
    }
    // a D-coil every fourth slice, seen face-on at the sides and edge-on at front/back
    const ci = Math.round((a / TAU) * N);
    if (ci % 4 === 0 && !win(a)) {
      const cw = tr * 1.05 * Math.abs(Math.cos(a)) + tr * 0.12;
      g.strokeStyle = '#232838'; g.lineWidth = tr * 0.22; g.beginPath(); g.ellipse(px, py - tr * 0.05, cw, tr * 1.22, 0, 0, TAU); g.stroke();
      g.strokeStyle = '#d9aa5a'; g.lineWidth = tr * 0.08; g.beginPath(); g.ellipse(px, py - tr * 0.05, cw, tr * 1.22, 0, Math.PI * 1.15, Math.PI * 1.65); g.stroke();
    }
  }
  if (!soleDrawn) solenoid();
  // plasma through the window: a hot pink core with hamsters jogging in it
  g.save(); g.globalCompositeOperation = 'lighter';
  for (let a = Math.PI * 0.5 - 0.6; a <= Math.PI * 0.5 + 0.6; a += 0.06) {
    const px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R * k;
    glow(g, px, py, tr * 0.9, 'rgba(255,90,230,A)', 0.35 * pulse);
    glow(g, px, py, tr * 0.4, 'rgba(255,220,255,A)', 0.45 * pulse);
  }
  glow(g, cx, cy, R * 1.6, 'rgba(255,80,220,A)', 0.12 * pulse);
  g.restore();
  for (let j = 0; j < 3; j++) {
    const a = Math.PI * 0.5 + 0.42 - (((spin * 0.25 + j / 3) % 1) * 0.84), px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R * k;
    hamster(g, px, py + tr * 0.4, tr * 0.95, spin * 7 + j, { fur: FURS.pink, noShadow: true, sleep: !running, flip: true, halo: false }, time);
  }
  // window frame
  g.strokeStyle = '#c99a4a'; g.lineWidth = Math.max(2, tr * 0.16);
  for (const a of [Math.PI * 0.5 - 0.62, Math.PI * 0.5 + 0.62]) { const px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R * k; g.beginPath(); g.ellipse(px, py, tr * 0.35, tr * 1.02, 0, 0, TAU); g.stroke(); }
  // warning sign on the plinth
  const sx = cx + R * 1.05, sy = cy + tr * 0.75 + R * k * 0.8;
  g.fillStyle = '#ffd84a'; g.beginPath(); g.moveTo(sx, sy - 13); g.lineTo(sx + 9, sy + 3); g.lineTo(sx - 9, sy + 3); g.closePath(); g.fill();
  g.fillStyle = '#1a1a1a'; g.font = `900 10px ${FONT}`; g.textAlign = 'center'; g.fillText('!', sx, sy + 1); g.textAlign = 'left';
}
/** Survey stakes and a dashed footprint where the tokamak will go. */
export function tokamakSite(g: G, cx: number, cy: number, R: number) {
  g.save(); g.strokeStyle = 'rgba(255,216,106,0.55)'; g.lineWidth = 2; g.setLineDash([6, 6]);
  g.beginPath(); g.ellipse(cx, cy, R * 1.3, R * 1.3 * 0.38, 0, 0, TAU); g.stroke(); g.restore();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, px = cx + Math.cos(a) * R * 1.3, py = cy + Math.sin(a) * R * 0.49;
    g.strokeStyle = '#d8c090'; g.lineWidth = 2; g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - 12); g.stroke();
    g.fillStyle = '#ff6a3a'; g.fillRect(px, py - 12, 7, 4);
  }
  g.fillStyle = 'rgba(20,18,30,0.82)'; rr(g, cx - 92, cy - 12, 184, 24, 6); g.fill();
  g.fillStyle = '#ffd86a'; g.font = `800 12px ${FONT}`; g.textAlign = 'center'; g.fillText('SITE OF FUTURE TOKAMAK', cx, cy + 4, 176); g.textAlign = 'left';
}

/** Yellow lattice tower crane; the hook carries a coil segment and sways with the work. */
export function towerCrane(g: G, x: number, base: number, top: number, jib: number, time: number, running: boolean, trolley = 0.62) {
  const mw = Math.max(8, jib * 0.05);
  g.strokeStyle = '#e8b030'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(x - mw / 2, base); g.lineTo(x - mw / 2, top); g.moveTo(x + mw / 2, base); g.lineTo(x + mw / 2, top); g.stroke();
  g.lineWidth = 1.2; g.beginPath();
  for (let yy = base, i = 0; yy > top; yy -= mw, i++) { g.moveTo(x - mw / 2, yy); g.lineTo(x + mw / 2, yy - mw); g.moveTo(x - mw / 2, yy); g.lineTo(x + mw / 2, yy); }
  g.stroke();
  // jib and counter-jib
  const jy = top;
  g.lineWidth = 2; g.beginPath(); g.moveTo(x - jib * 0.3, jy); g.lineTo(x + jib, jy); g.moveTo(x - jib * 0.3, jy + mw * 0.8); g.lineTo(x + jib, jy + mw * 0.5); g.stroke();
  g.lineWidth = 1; g.beginPath(); for (let i = 0; i < 18; i++) { const xx = x - jib * 0.3 + (i / 18) * jib * 1.3; g.moveTo(xx, jy); g.lineTo(xx + jib * 0.036, jy + mw * 0.65); } g.stroke();
  g.strokeStyle = '#c99030'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, jy - mw * 2.2); g.lineTo(x + jib * 0.9, jy); g.moveTo(x, jy - mw * 2.2); g.lineTo(x - jib * 0.28, jy); g.stroke();
  g.fillStyle = '#e8b030'; g.beginPath(); g.moveTo(x - mw / 2, jy); g.lineTo(x, jy - mw * 2.2); g.lineTo(x + mw / 2, jy); g.fill();
  g.fillStyle = '#6a6e7a'; g.fillRect(x - jib * 0.3, jy, jib * 0.12, mw * 1.3);
  // cab with a hamster operator
  g.fillStyle = '#3a3e48'; rr(g, x + mw / 2, jy + mw * 0.9, mw * 1.6, mw * 1.3, 2); g.fill();
  g.fillStyle = running ? 'rgba(255,220,150,0.9)' : 'rgba(90,100,120,0.9)'; g.fillRect(x + mw * 0.75, jy + mw * 1.05, mw * 1.1, mw * 0.7);
  // trolley + hook
  const tx = x + jib * (trolley + (running ? Math.sin(time * 0.25) * 0.04 : 0)), sway = running ? Math.sin(time * 1.3) * 0.06 : 0, L = (base - jy) * 0.55;
  g.fillStyle = '#4a4e5a'; g.fillRect(tx - 5, jy + mw * 0.55, 10, 4);
  const hx = tx + Math.sin(sway) * L, hy = jy + Math.cos(sway) * L;
  g.strokeStyle = '#2a2a30'; g.lineWidth = 1; g.beginPath(); g.moveTo(tx - 2, jy + mw * 0.6); g.lineTo(hx - 2, hy); g.moveTo(tx + 2, jy + mw * 0.6); g.lineTo(hx + 2, hy); g.stroke();
  // the load: a D-coil segment, brass-wrapped
  g.save(); g.translate(hx, hy + 10); g.rotate(sway * 0.7);
  g.strokeStyle = '#2a2e3a'; g.lineWidth = 6; g.beginPath(); g.ellipse(0, 10, 9, 13, 0, 0, TAU); g.stroke();
  g.strokeStyle = '#c99a4a'; g.lineWidth = 2; g.beginPath(); g.ellipse(0, 10, 9, 13, 0, Math.PI * 1.1, Math.PI * 1.8); g.stroke();
  g.strokeStyle = '#2a2a30'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -10); g.lineTo(-7, 0); g.moveTo(0, -10); g.lineTo(7, 0); g.stroke();
  g.restore();
  // aviation light
  if (Math.sin(time * 3) > 0) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, x + jib, jy - 2, 8, 'rgba(255,60,40,A)', 0.9); g.restore(); }
}

/** Floodlight mast pouring a cone of light onto the works. */
export function floodlight(g: G, x: number, base: number, top: number, tx: number, ty: number, on: boolean) {
  g.strokeStyle = '#3a3e4a'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, base); g.lineTo(x, top); g.stroke();
  g.fillStyle = '#4a4e5a'; g.fillRect(x - 10, top - 6, 20, 8);
  for (let i = 0; i < 3; i++) { g.fillStyle = on ? '#fff6d0' : '#5a5e6a'; g.fillRect(x - 8 + i * 6, top - 4, 4, 4); }
  if (!on) return;
  g.save(); g.globalCompositeOperation = 'lighter';
  const ang = Math.atan2(ty - top, tx - x), d = Math.hypot(tx - x, ty - top), spread = 0.2;
  const cg = g.createLinearGradient(x, top, tx, ty); cg.addColorStop(0, 'rgba(255,240,200,0.22)'); cg.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = cg; g.beginPath(); g.moveTo(x, top); g.lineTo(x + Math.cos(ang - spread) * d, top + Math.sin(ang - spread) * d); g.lineTo(x + Math.cos(ang + spread) * d, top + Math.sin(ang + spread) * d); g.closePath(); g.fill();
  g.restore();
}

/** A hard-hat gerbil crew wheeling a spare magnet down the access road. Walks only while the rider pedals. */
export function magnetCrew(g: G, x0: number, x1: number, y: number, s: number, time: number, travel: number, running: boolean, seed: number) {
  const span = x1 - x0, cart = x0 + ((travel * s * 0.6) % (span + s * 6)) - s * 3;
  // cart with a blue dipole
  g.save(); g.beginPath(); g.rect(x0, y - s * 3, span, s * 4); g.clip();
  shadow(g, cart, y + 2, s * 1.4, s * 0.16, 0.35);
  g.fillStyle = '#3a3e4a'; g.fillRect(cart - s * 1.1, y - s * 0.42, s * 2.2, s * 0.16);
  for (const wx of [-0.8, 0.8]) { g.fillStyle = '#1a1a20'; g.beginPath(); g.arc(cart + wx * s, y - s * 0.12, s * 0.14, 0, TAU); g.fill(); }
  const mg = g.createLinearGradient(0, y - s * 1.1, 0, y - s * 0.42); mg.addColorStop(0, '#7ab0ff'); mg.addColorStop(1, '#1a3a80');
  g.fillStyle = mg; rr(g, cart - s, y - s * 1.08, s * 2, s * 0.66, s * 0.3); g.fill();
  g.fillStyle = '#fff'; g.font = `800 ${Math.max(6, s * 0.26)}px ${FONT}`; g.textAlign = 'center'; g.fillText('SPARE', cart, y - s * 0.66); g.textAlign = 'left';
  gerbil(g, cart - s * 1.75, y, s * 1.05, travel * 3, { hardhat: true, vest: true, sleep: !running }, time, seed);
  gerbil(g, cart + s * 1.85, y, s * 1.0, travel * 3 + 1.4, { hardhat: true, vest: true, sleep: !running }, time, seed + 1);
  g.restore();
}

/** Orange traffic cone. */
export function cone(g: G, x: number, y: number, s: number) {
  g.fillStyle = '#ff7a2a'; g.beginPath(); g.moveTo(x - s * 0.35, y); g.lineTo(x - s * 0.1, y - s); g.lineTo(x + s * 0.1, y - s); g.lineTo(x + s * 0.35, y); g.closePath(); g.fill();
  g.fillStyle = '#fff'; g.fillRect(x - s * 0.22, y - s * 0.55, s * 0.44, s * 0.14);
  g.fillStyle = '#3a3a40'; g.fillRect(x - s * 0.45, y - s * 0.06, s * 0.9, s * 0.08);
}

/** A post with a small enamel sign (the collider's visitor notice). */
export function signpost(g: G, x: number, y: number, w: number, title: string, sub: string) {
  g.strokeStyle = '#6a5a48'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 34); g.stroke();
  const h = 30, bx = x - w / 2, by = y - 34 - h;
  g.fillStyle = '#f2ead6'; rr(g, bx, by, w, h, 4); g.fill(); g.strokeStyle = '#2a5ab8'; g.lineWidth = 2; g.stroke();
  g.fillStyle = '#2a5ab8'; g.font = `900 9px ${FONT}`; g.textAlign = 'center'; g.fillText(title, x, by + 12, w - 8);
  g.fillStyle = '#4a4050'; g.font = `600 8px ${FONT}`; g.fillText(sub, x, by + 24, w - 8); g.textAlign = 'left';
}


