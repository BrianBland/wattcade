// Utility-era hardware: dusk backdrop, the Hamster Dam, ridge wind turbines, the Gerbil-to-Grid substation and lattice pylons.
import { FONT, FURS, TAU, glow, hamster, hash, rr, shadow } from './draw';
import { haze, layer, puff, ridge, type Rect } from './backdrop';
type G = CanvasRenderingContext2D;

/** Dusk clouds, hills and a lit skyline; static per `lit` state, so it is cached. */
export function duskBackdrop(g: G, b: Rect, hz: number, lit: boolean) {
  layer(g, b, `util-dusk-${lit ? 1 : 0}`, (c) => {
    const { x, y, w, h } = b;
    // sunset band and lit cloud banks
    const sg = c.createRadialGradient(x + w * 0.45, hz, 0, x + w * 0.45, hz, w * 0.8);
    sg.addColorStop(0, 'rgba(255,150,90,0.55)'); sg.addColorStop(0.4, 'rgba(220,90,120,0.2)'); sg.addColorStop(1, 'rgba(60,40,110,0)');
    c.fillStyle = sg; c.fillRect(x, y, w, hz - y + 4);
    for (let i = 0; i < 7; i++) {
      const cy = y + h * (0.22 + hash(i + 2) * 0.2), cx = x + w * hash(i * 3 + 1), L = w * (0.14 + hash(i + 9) * 0.22), th = h * (0.008 + hash(i + 5) * 0.01);
      for (let k = 0; k < 3; k++) {
        const ox = (hash(i * 7 + k) - 0.5) * L * 0.5, oy = (k - 1) * th * 1.1, rx = L * (0.5 - k * 0.1);
        c.fillStyle = 'rgba(60,40,100,0.5)'; c.beginPath(); c.ellipse(cx + ox, cy + oy, rx, th, 0, 0, TAU); c.fill();
        c.fillStyle = 'rgba(255,150,130,0.25)'; c.beginPath(); c.ellipse(cx + ox, cy + oy + th * 0.5, rx * 0.85, th * 0.45, 0, 0, TAU); c.fill();
      }
    }
    // rolling hills for the turbines
    const hg = c.createLinearGradient(0, hz - h * 0.14, 0, hz); hg.addColorStop(0, '#3a2c58'); hg.addColorStop(1, '#251e40');
    ridge(c, x, w, hz - h * 0.02, h * 0.12, hz + 4, 1.3, hg, 30, 0.12);
    haze(c, x + w * 0.5, hz - h * 0.02, w * 0.6, h * 0.03, '255,160,150', 0.14, 6, 5);
    // skyline in two depths
    for (const [depth, n, col, maxH, seed] of [[0, 16, '#211c3c', 0.22, 1], [1, 22, '#15122a', 0.16, 7]] as Array<[number, number, string, number, number]>) {
      for (let i = 0; i < n; i++) {
        const bw = (w / n) * (0.75 + hash(i + seed) * 0.5), bh = h * maxH * (0.3 + hash(i * 3 + seed) * 0.7), bx = x + (i / n) * w - bw * 0.1, top = hz + 4 - bh;
        c.fillStyle = col; c.fillRect(bx, top, bw, bh + 2);
        if (hash(i + seed * 5) > 0.6) { c.fillRect(bx + bw * 0.4, top - h * 0.03, 2, h * 0.03); }
        if (hash(i + seed * 3) > 0.7) { c.beginPath(); c.moveTo(bx, top); c.lineTo(bx + bw / 2, top - bw * 0.35); c.lineTo(bx + bw, top); c.fill(); }
        const on = lit ? 0.42 - depth * 0.08 : 0.05;
        for (let r = 0; r < bh / 9 - 1; r++) for (let k = 0; k < bw / 7 - 1; k++) {
          if (hash(i * 31 + r * 7 + k * 3 + seed) > on) continue;
          c.fillStyle = hash(r + k + i) > 0.8 ? 'rgba(170,220,255,0.75)' : 'rgba(255,214,130,0.8)'; c.fillRect(bx + 3 + k * 7, top + 5 + r * 9, 3, 4);
        }
      }
    }
    // ground: a dark embankment with a lit road
    const gg = c.createLinearGradient(0, hz, 0, y + h); gg.addColorStop(0, '#1a1528'); gg.addColorStop(1, '#0c0a14');
    c.fillStyle = gg; c.fillRect(x, hz + 3, w, y + h - hz);
    c.fillStyle = 'rgba(255,200,120,0.08)'; c.fillRect(x, hz + 3, w, 3);
    for (let i = 0; i < 22; i++) { c.fillStyle = 'rgba(255,200,120,0.5)'; c.fillRect(x + (i / 22) * w + 4, hz + 6, 6, 1.5); }
  });
}

/** Three-blade turbine; tower base at (x, base), hub height `H`. */
export function windTurbine(g: G, x: number, base: number, H: number, ang: number, time: number, seed = 0) {
  const top = base - H, L = H * 0.55;
  const tg = g.createLinearGradient(x - H * 0.03, 0, x + H * 0.03, 0); tg.addColorStop(0, '#9aa0b8'); tg.addColorStop(0.4, '#f4f6fc'); tg.addColorStop(1, '#8a90a8');
  g.fillStyle = tg; g.beginPath(); g.moveTo(x - H * 0.03, base); g.lineTo(x - H * 0.012, top); g.lineTo(x + H * 0.012, top); g.lineTo(x + H * 0.03, base); g.closePath(); g.fill();
  // nacelle
  g.fillStyle = '#e4e8f2'; rr(g, x - H * 0.05, top - H * 0.035, H * 0.11, H * 0.05, H * 0.02); g.fill();
  g.fillStyle = '#b0b6c8'; g.fillRect(x - H * 0.05, top - H * 0.002, H * 0.11, H * 0.012);
  // blades: tapered, with a shaded trailing edge
  for (let a = 0; a < 3; a++) {
    const an = ang + (a * TAU) / 3;
    g.save(); g.translate(x - H * 0.055, top - H * 0.012); g.rotate(an);
    g.fillStyle = '#f6f8ff'; g.beginPath(); g.moveTo(0, -H * 0.012); g.quadraticCurveTo(L * 0.3, -H * 0.03, L, -H * 0.002); g.lineTo(L, H * 0.004); g.quadraticCurveTo(L * 0.4, H * 0.016, 0, H * 0.012); g.closePath(); g.fill();
    g.fillStyle = 'rgba(120,130,170,0.5)'; g.beginPath(); g.moveTo(0, H * 0.002); g.quadraticCurveTo(L * 0.4, H * 0.016, L, H * 0.004); g.lineTo(0, H * 0.012); g.closePath(); g.fill();
    g.fillStyle = 'rgba(220,60,60,0.9)'; g.fillRect(L * 0.88, -H * 0.004, L * 0.1, H * 0.008);
    g.restore();
  }
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x - H * 0.055, top - H * 0.012, H * 0.018, 0, TAU); g.fill();
  if (Math.sin(time * 2.6 + seed) > 0.4) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, x, top - H * 0.045, H * 0.05, 'rgba(255,50,40,A)', 0.9); g.restore(); }
}

/** A lattice transmission pylon with two cross-arms; returns the three insulator tips for stringing wire. */
export function pylon(g: G, x: number, base: number, H: number): Array<[number, number]> {
  const top = base - H, wb = H * 0.22, wt = H * 0.05;
  g.strokeStyle = '#5c5a70'; g.lineWidth = Math.max(1, H * 0.012); g.lineCap = 'round';
  g.beginPath(); g.moveTo(x - wb, base); g.lineTo(x - wt, top + H * 0.18); g.lineTo(x - wt * 0.6, top); g.moveTo(x + wb, base); g.lineTo(x + wt, top + H * 0.18); g.lineTo(x + wt * 0.6, top); g.stroke();
  g.lineWidth = Math.max(0.6, H * 0.006); g.beginPath();
  for (let i = 0; i < 6; i++) {
    const t0 = i / 6, t1 = (i + 1) / 6, y0 = base - t0 * H * 0.82, y1 = base - t1 * H * 0.82, w0 = wb + (wt - wb) * t0, w1 = wb + (wt - wb) * t1;
    g.moveTo(x - w0, y0); g.lineTo(x + w1, y1); g.moveTo(x + w0, y0); g.lineTo(x - w1, y1); g.moveTo(x - w1, y1); g.lineTo(x + w1, y1);
  }
  g.stroke();
  const arms: Array<[number, number]> = [];
  g.lineWidth = Math.max(1, H * 0.01);
  for (const [ay, span] of [[top + H * 0.18, 0.3], [top + H * 0.36, 0.38]] as Array<[number, number]>) {
    g.beginPath(); g.moveTo(x - H * span, ay); g.lineTo(x + H * span, ay); g.lineTo(x + wt, ay - H * 0.06); g.moveTo(x - H * span, ay); g.lineTo(x - wt, ay - H * 0.06); g.stroke();
    for (const s of [-1, 1]) {
      const ix = x + s * H * span * 0.92;
      g.fillStyle = '#8ab0c8'; for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(ix, ay + 3 + k * 3, 2.4, 1.1, 0, 0, TAU); g.fill(); }
      arms.push([ix, ay + 11]);
    }
  }
  return arms;
}

/** Sagging wire from a to b with optional glowing current pulses. */
export function wire(g: G, ax: number, ay: number, bx: number, by: number, sag: number, time: number, pulses: boolean, phase = 0) {
  const mx = (ax + bx) / 2, my = Math.max(ay, by) + sag;
  g.strokeStyle = 'rgba(30,26,46,0.9)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(mx, my, bx, by); g.stroke();
  if (!pulses) return;
  g.save(); g.globalCompositeOperation = 'lighter';
  const p = (time * 0.5 + phase) % 1, q = 1 - p;
  const px = q * q * ax + 2 * q * p * mx + p * p * bx, py = q * q * ay + 2 * q * p * my + p * p * by;
  glow(g, px, py, 6, 'rgba(120,190,255,A)', 0.9);
  g.restore();
}

/** The Hamster Dam, seen from downstream: canyon walls, reservoir, an arch wall with gates; the spillway carries hamsters. */
export function hamsterDam(g: G, x0: number, x1: number, crest: number, foot: number, time: number, flow: number, running: boolean, tumblers: number) {
  const w = x1 - x0, H = foot - crest, mid = (x0 + x1) / 2;
  // reservoir glimpsed over the crest
  const rg = g.createLinearGradient(0, crest - H * 0.12, 0, crest); rg.addColorStop(0, '#5a7ab8'); rg.addColorStop(1, '#2a4a80');
  g.fillStyle = rg; g.fillRect(x0 + w * 0.05, crest - H * 0.1, w * 0.9, H * 0.12);
  g.fillStyle = 'rgba(255,190,160,0.35)'; for (let i = 0; i < 5; i++) g.fillRect(x0 + w * (0.15 + hash(i) * 0.6), crest - H * (0.08 - i * 0.012), w * 0.12, 1.2);
  // canyon walls
  // dir = -1 for the left wall (rock extends left of sx), +1 for the right wall
  const cliff = (sx: number, dir: number) => {
    const top = crest - H * 0.22, out = sx + dir * w * 0.16;
    const cg = g.createLinearGradient(sx, 0, out, 0); cg.addColorStop(0, '#6a4c56'); cg.addColorStop(1, '#2e2230');
    g.fillStyle = cg; g.beginPath(); g.moveTo(out, top - H * 0.05); g.lineTo(sx + dir * w * 0.04, top);
    for (let i = 1; i <= 6; i++) { const t = i / 6; g.lineTo(sx - dir * (hash(i * 3 + dir) * w * 0.03) + dir * t * w * 0.02, top + t * (foot - top + 4)); }
    g.lineTo(out, foot + 4); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,170,140,0.16)'; g.lineWidth = 1;
    for (let i = 0; i < 6; i++) { const yy = top + H * 0.1 + i * H * 0.2; g.beginPath(); g.moveTo(out, yy + H * 0.04); g.lineTo(sx + dir * w * 0.01, yy); g.stroke(); }
  };
  // arch wall: the crest bows toward us
  const face = () => { g.beginPath(); g.moveTo(x0, crest); g.quadraticCurveTo(mid, crest + H * 0.16, x1, crest); g.lineTo(x1 - w * 0.06, foot); g.quadraticCurveTo(mid, foot + H * 0.05, x0 + w * 0.06, foot); g.closePath(); };
  const fg = g.createLinearGradient(x0, 0, x1, 0); fg.addColorStop(0, '#8a8478'); fg.addColorStop(0.35, '#d8d0c0'); fg.addColorStop(0.7, '#bdb5a5'); fg.addColorStop(1, '#6e695f');
  g.fillStyle = fg; face(); g.fill();
  g.save(); face(); g.clip();
  const vg = g.createLinearGradient(0, crest, 0, foot); vg.addColorStop(0, 'rgba(255,170,120,0.18)'); vg.addColorStop(1, 'rgba(20,10,30,0.45)');
  g.fillStyle = vg; g.fillRect(x0, crest, w, H + 10);
  g.strokeStyle = 'rgba(60,50,50,0.25)'; g.lineWidth = 1;
  for (let i = 1; i < 9; i++) { const xx = x0 + (i / 9) * w; g.beginPath(); g.moveTo(xx, crest); g.lineTo(mid + (xx - mid) * 0.88, foot + 4); g.stroke(); }
  for (let i = 1; i < 6; i++) { const yy = crest + (i / 6) * H; g.beginPath(); g.moveTo(x0, yy); g.quadraticCurveTo(mid, yy + H * 0.12 * (1 - i / 6) + H * 0.03, x1, yy); g.stroke(); }
  g.restore();
  // crest walkway, railings, lamps
  g.strokeStyle = '#4a4450'; g.lineWidth = 3; g.beginPath(); g.moveTo(x0, crest); g.quadraticCurveTo(mid, crest + H * 0.16, x1, crest); g.stroke();
  for (let i = 0; i <= 6; i++) {
    const t = i / 6, lx = x0 + t * w, ly = crest + 4 * t * (1 - t) * H * 0.08 * 2 - 1;
    g.strokeStyle = '#3a3440'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx, ly - 9); g.stroke();
    if (running) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, lx, ly - 10, 7, 'rgba(255,210,140,A)', 0.8); g.restore(); }
  }
  // spillway: three falling curtains with hamsters tumbling in them
  const gates = [0.3, 0.5, 0.7];
  for (const [gi, gx] of gates.entries()) {
    const sx = x0 + gx * w, topY = crest + H * 0.16 * 4 * gx * (1 - gx) - 1, cw = w * 0.08;
    g.fillStyle = '#3a3440'; rr(g, sx - cw * 0.65, topY - 6, cw * 1.3, 8, 2); g.fill();
    if (flow <= 0) continue;
    const cg = g.createLinearGradient(0, topY, 0, foot); cg.addColorStop(0, 'rgba(200,230,255,0.85)'); cg.addColorStop(1, 'rgba(240,250,255,0.95)');
    g.fillStyle = cg; g.beginPath(); g.moveTo(sx - cw * 0.5, topY); g.lineTo(sx + cw * 0.5, topY); g.lineTo(sx + cw * 0.75, foot); g.lineTo(sx - cw * 0.75, foot); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(120,170,230,0.6)'; g.lineWidth = 1;
    for (let k = 0; k < 7; k++) { const p = (time * flow * 0.9 + k / 7 + gi * 0.3) % 1, yy = topY + p * (foot - topY), ww = cw * (0.5 + p * 0.25); g.beginPath(); g.moveTo(sx - ww + hash(k) * ww, yy); g.lineTo(sx - ww + hash(k) * ww, yy + 10); g.stroke(); }
  }
  for (let k = 0; k < tumblers && flow > 0; k++) {
    const gx = gates[k % 3], sx = x0 + gx * w, topY = crest + H * 0.16 * 4 * gx * (1 - gx), p = (time * flow * 0.35 + k * 0.37) % 1, yy = topY + p * (foot - topY - 6);
    g.save(); g.translate(sx + (hash(k) - 0.5) * w * 0.06, yy); g.rotate(time * 4 * flow + k);
    hamster(g, 0, 4, Math.max(8, w * 0.045), k, { fur: k % 2 ? FURS.gerald : FURS.white, noShadow: true }, time);
    g.restore();
  }
  // painted name, stencilled across the face below the gates
  g.save(); g.fillStyle = 'rgba(250,240,220,0.85)'; g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 3; g.font = `900 ${Math.max(9, w * 0.08)}px ${FONT}`; g.textAlign = 'center';
  g.fillText('HAMSTER DAM', mid, crest + H * 0.72, w * 0.78); g.restore();
  // plunge pool spray
  const pool = g.createLinearGradient(0, foot - 4, 0, foot + H * 0.12); pool.addColorStop(0, '#5a8ac8'); pool.addColorStop(1, '#1a2a50');
  g.fillStyle = pool; g.beginPath(); g.ellipse(mid, foot + 4, w * 0.42, H * 0.06, 0, 0, TAU); g.fill();
  if (flow > 0) for (let k = 0; k < 7; k++) { const p = (time * 0.5 + k / 7) % 1; puff(g, x0 + w * (0.25 + hash(k) * 0.5) + p * 8, foot - p * H * 0.14, w * (0.03 + p * 0.05), 'rgba(255,255,255,0.9)', 'rgba(180,200,230,0.6)', 0.6 * (1 - p)); }
  cliff(x0 + w * 0.03, -1); cliff(x1 - w * 0.03, 1);
}

/** Gerbil-to-Grid substation: gravel yard, chain-link fence, transformers with bushings, a gantry and the odd arc. */
export function substation(g: G, x: number, y: number, w: number, h: number, n: number, time: number, running: boolean) {
  shadow(g, x + w / 2, y + h, w * 0.6, h * 0.12, 0.45);
  g.fillStyle = '#2e2a36'; g.fillRect(x, y + h * 0.35, w, h * 0.65);
  for (let i = 0; i < 80; i++) { g.fillStyle = i % 2 ? 'rgba(200,190,210,0.12)' : 'rgba(0,0,0,0.2)'; g.fillRect(x + hash(i + 1) * w, y + h * 0.35 + hash(i + 2) * h * 0.65, 2, 1.5); }
  // gantry with busbars
  g.strokeStyle = '#7a7890'; g.lineWidth = 2;
  for (const gx of [0.08, 0.92]) { g.beginPath(); g.moveTo(x + w * gx - 6, y + h * 0.5); g.lineTo(x + w * gx, y); g.lineTo(x + w * gx + 6, y + h * 0.5); g.stroke(); }
  g.beginPath(); g.moveTo(x + w * 0.08, y + 2); g.lineTo(x + w * 0.92, y + 2); g.stroke();
  g.strokeStyle = '#c8a060'; g.lineWidth = 1.5;
  for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x + w * 0.08, y + 8 + k * 5); g.lineTo(x + w * 0.92, y + 8 + k * 5); g.stroke(); }
  // transformers
  for (let k = 0; k < n; k++) {
    const tx = x + w * (0.18 + k * (0.64 / Math.max(1, n - 1 || 1))), ty = y + h * 0.82, tw = w * 0.16, th = h * 0.42;
    shadow(g, tx, ty, tw * 0.7, 4, 0.4);
    const bg = g.createLinearGradient(tx - tw / 2, 0, tx + tw / 2, 0); bg.addColorStop(0, '#5a6a64'); bg.addColorStop(0.4, '#9ab0a6'); bg.addColorStop(1, '#4a5a54');
    g.fillStyle = bg; rr(g, tx - tw / 2, ty - th, tw, th, 3); g.fill();
    g.strokeStyle = 'rgba(30,40,36,0.5)'; g.lineWidth = 1; for (let f = 1; f < 6; f++) { const fx = tx - tw / 2 + (f / 6) * tw; g.beginPath(); g.moveTo(fx, ty - th * 0.85); g.lineTo(fx, ty - th * 0.1); g.stroke(); }
    for (let bI = -1; bI <= 1; bI++) {
      const bx = tx + bI * tw * 0.3, by = ty - th;
      g.fillStyle = '#8a5a3a'; for (let d = 0; d < 4; d++) { g.beginPath(); g.ellipse(bx, by - d * 4 - 2, 3.2, 1.6, 0, 0, TAU); g.fill(); }
      g.strokeStyle = '#c8a060'; g.lineWidth = 1; g.beginPath(); g.moveTo(bx, by - 16); g.lineTo(bx, y + 8 + (bI + 1) * 5); g.stroke();
    }
    g.fillStyle = '#ffd84a'; g.beginPath(); g.moveTo(tx, ty - th * 0.62); g.lineTo(tx + 6, ty - th * 0.4); g.lineTo(tx - 6, ty - th * 0.4); g.closePath(); g.fill();
    g.fillStyle = '#1a1a1a'; g.font = `900 7px ${FONT}`; g.textAlign = 'center'; g.fillText('⚡', tx, ty - th * 0.43); g.textAlign = 'left';
  }
  // the occasional arc between bushings
  if (running && n > 0 && Math.sin(time * 1.7) > 0.93) {
    const ax = x + w * 0.18 - w * 0.05, ay = y + h * 0.82 - h * 0.42 - 16;
    g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = 'rgba(170,210,255,0.95)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(ax, ay); for (let i = 1; i <= 6; i++) g.lineTo(ax + i * w * 0.017, ay - 4 + (hash(i + Math.floor(time * 30)) - 0.5) * 10); g.stroke();
    glow(g, ax + w * 0.05, ay - 4, 20, 'rgba(140,190,255,A)', 0.6); g.restore();
  }
  // chain-link fence
  g.save(); g.beginPath(); g.rect(x, y + h * 0.55, w, h * 0.45); g.clip();
  g.strokeStyle = 'rgba(170,170,190,0.35)'; g.lineWidth = 0.7;
  for (let i = -20; i < 40; i++) { g.beginPath(); g.moveTo(x + i * 7, y + h * 0.55); g.lineTo(x + i * 7 + h * 0.45, y + h); g.moveTo(x + i * 7, y + h); g.lineTo(x + i * 7 + h * 0.45, y + h * 0.55); g.stroke(); }
  g.restore();
  g.strokeStyle = '#8a889a'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y + h * 0.55); g.lineTo(x + w, y + h * 0.55); g.stroke();
  for (let i = 0; i <= 6; i++) { g.beginPath(); g.moveTo(x + (i / 6) * w, y + h * 0.5); g.lineTo(x + (i / 6) * w, y + h); g.stroke(); }
  // sign
  const sw = Math.min(w * 0.62, 150);
  g.fillStyle = '#f2ead6'; rr(g, x + w / 2 - sw / 2, y + h * 0.66, sw, 22, 3); g.fill(); g.strokeStyle = '#c0161a'; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = '#c0161a'; g.font = `900 9px ${FONT}`; g.textAlign = 'center'; g.fillText('GERBIL-TO-GRID · KEEP OUT', x + w / 2, y + h * 0.66 + 10, sw - 8);
  g.fillStyle = '#4a4050'; g.font = `600 7px ${FONT}`; g.fillText('unless you are a gerbil', x + w / 2, y + h * 0.66 + 19, sw - 8); g.textAlign = 'left';
}
