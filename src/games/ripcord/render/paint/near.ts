// Procedural near-background silhouettes (parallax ~0.55): dark architecture between the mid plate and the level,
// rim-lit by the sky, with sparse lit windows. Built once per (district style, height) into a seamless strip.
import type { Look } from './palette';
import type { NearStyle } from './scenery';
import {
  archR,
  ctx2d,
  disc,
  dither,
  irange,
  lancet,
  line,
  makeCanvas,
  mix,
  oval,
  rect,
  rng,
  spire,
  type Canvas,
  type G,
  type Rng,
} from './kit';
import { fadeFill } from './light';

export const NEAR_W = 1024;

type Ink = { body: string; dark: string; rim: string; rim2: string; lit: string; lit2: string; trim: string };

/** The near layer's body colour (also fills under it). */
export const nearInk = (look: Look) => mix(look.mid[0], look.abyss, 0.3);

function inks(look: Look): Ink {
  const body = nearInk(look);
  return {
    body,
    dark: mix(body, look.abyss, 0.6),
    rim: mix(look.mid[2], look.fog, 0.3),
    rim2: mix(look.mid[3], look.cloud[2], 0.4),
    lit: look.lit[0],
    lit2: look.lit[2],
    trim: mix(look.trim[1], body, 0.35),
  };
}

/** Draw f at x and its wrapped twins so the strip loops; every twin gets the same random stream. */
function wrap(x: number, w: number, r: Rng, f: (x: number, r: Rng) => void) {
  const seed = Math.floor(r() * 2147483647);
  f(x, rng(seed));
  if (x + w > NEAR_W) f(x - NEAR_W, rng(seed));
  if (x < 0) f(x + NEAR_W, rng(seed));
}

function chain(g: G, k: Ink, x: number, y0: number, len: number) {
  for (let y = y0, i = 0; y < y0 + len; y += 3, i++) {
    if (i % 2) rect(g, k.body, x, y, 1, 3);
    else {
      rect(g, k.body, x - 1, y, 3, 3);
      rect(g, k.dark, x, y + 1, 1, 1);
    }
  }
}

function column(g: G, k: Ink, x: number, w: number, top: number, base: number, r: Rng) {
  rect(g, k.body, x, top, w, base - top);
  // fluting: rim light down the lit side, a dark groove
  rect(g, k.rim, x, top + 6, 1, base - top - 10);
  for (let fx = x + 3; fx < x + w - 2; fx += 4) rect(g, k.dark, fx, top + 8, 1, base - top - 16);
  for (let y = top + 14; y < base - 8; y += 9) rect(g, k.dark, x, y, w, 1); // drums
  // capital and abacus
  rect(g, k.body, x - 3, top - 4, w + 6, 5);
  rect(g, k.rim2, x - 3, top - 4, w + 6, 1);
  rect(g, k.body, x - 2, top + 1, w + 4, 3);
  rect(g, k.rim, x - 2, top + 1, 1, 3);
  // plinth
  rect(g, k.body, x - 3, base - 6, w + 6, 6);
  rect(g, k.rim, x - 3, base - 6, w + 6, 1);
  if (r() < 0.3) rect(g, k.dark, x + 1, top + irange(r, 10, 40), w - 2, 1); // a crack band
}

function lancetWindow(g: G, k: Ink, x: number, base: number, w: number, h: number, lit: boolean) {
  lancet(g, k.dark, x - 1, base + 1, w + 2, h + 2);
  lancet(g, lit ? k.lit : k.dark, x, base, w, h);
  if (lit) {
    rect(g, k.lit2, x + Math.floor(w / 2) - 1, base - h + Math.round(w * 0.6), 2, 2);
    rect(g, k.body, x + Math.floor(w / 2), base - h + 2, 1, h - 2); // mullion
    rect(g, k.body, x, base - Math.round(h * 0.45), w, 1); // transom
  }
}


function bell(g: G, k: Ink, x: number, y: number, s: number) {
  chain(g, k, x, 0, y);
  const w = Math.round(9 * s),
    h = Math.round(10 * s);
  for (let i = 0; i < h; i++) {
    const t = i / h;
    const ww = Math.round(w * (0.45 + 0.55 * t * t));
    rect(g, k.body, x - ww / 2, y + i, ww, 1);
  }
  rect(g, k.body, x - w / 2 - 1, y + h, w + 2, 2);
  rect(g, k.trim, x - w / 2 - 1, y + h, w + 2, 1);
  rect(g, k.rim, x - Math.round(w * 0.2), y + 2, 1, h - 3);
}

function lanternString(g: G, k: Ink, look: Look, x0: number, x1: number, y: number, sag: number, r: Rng) {
  const n = Math.max(2, Math.round((x1 - x0) / 7));
  let px = x0,
    py = y;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const x = x0 + (x1 - x0) * t,
      yy = y + Math.sin(Math.PI * t) * sag;
    line(g, k.body, px, py, x, yy);
    px = x;
    py = yy;
    if (i < n && i % 2 === 0) {
      rect(g, k.body, x - 1, yy + 1, 3, 1);
      if (look.lantern) {
        // a paper lantern: ember body, a hot core, its underside in shade
        rect(g, look.lantern[1], x - 1, yy + 2, 3, 3);
        rect(g, look.lantern[0], x - 1, yy + 4, 3, 1);
        rect(g, look.lantern[2], x, yy + 3, 1, 1);
        continue;
      }
      const c = look.hot ? look.hot[Math.floor(r() * look.hot.length)] : k.lit;
      rect(g, c, x - 1, yy + 2, 3, 3);
      rect(g, k.lit2, x, yy + 3, 1, 1);
    }
  }
}


function chimney(g: G, k: Ink, x: number, w: number, top: number, base: number) {
  rect(g, k.body, x, top, w, base - top);
  rect(g, k.body, x - 1, top, w + 2, 3);
  rect(g, k.rim, x - 1, top, w + 2, 1);
  rect(g, k.rim, x, top + 3, 1, base - top - 3);
  for (let y = top + 6; y < base; y += 5) rect(g, k.dark, x + 1, y, w - 2, 1);
}

function roofHouse(g: G, k: Ink, x: number, w: number, base: number, r: Rng) {
  const wallH = irange(r, 26, 50);
  const top = base - wallH;
  rect(g, k.body, x, top, w, wallH);
  const peak = top - irange(r, 14, 26);
  spire(g, k.body, x - 3, x + w + 3, top, x + w / 2, peak);
  line(g, k.rim2, x - 3, top, x + w / 2, peak);
  // windows in a grid
  for (let wy = top + 6; wy < base - 10; wy += 11)
    for (let wx = x + 3; wx < x + w - 5; wx += 8) {
      const lit = r() < 0.3;
      rect(g, lit ? k.lit : k.dark, wx, wy, 3, 5);
      if (lit) rect(g, k.lit2, wx + 1, wy + 1, 1, 1);
    }
  if (r() < 0.6) chimney(g, k, x + Math.round(w * 0.7), 4, peak + 4, top + 4);
}

function spireTower(g: G, k: Ink, x: number, w: number, base: number, r: Rng) {
  const h = irange(r, 70, 120);
  const top = base - h;
  rect(g, k.body, x, top, w, h);
  rect(g, k.rim, x, top, 1, h);
  spire(g, k.body, x - 2, x + w + 2, top, x + w / 2, top - irange(r, 28, 46));
  line(g, k.rim2, x - 2, top, x + w / 2, top - 30);
  rect(g, k.body, x - 2, top, w + 4, 3);
  for (let i = 0; i < 3; i++) lancetWindow(g, k, x + w / 2 - 2, top + 16 + i * 22, 4, 12, r() < 0.5);
}

function girder(g: G, k: Ink, x0: number, x1: number, y: number) {
  rect(g, k.body, x0, y, x1 - x0, 2);
  rect(g, k.body, x0, y + 9, x1 - x0, 2);
  rect(g, k.rim, x0, y, x1 - x0, 1);
  for (let x = x0, i = 0; x < x1 - 8; x += 8, i++) line(g, k.body, x, i % 2 ? y + 2 : y + 9, x + 8, i % 2 ? y + 9 : y + 2);
}

function pipeRun(g: G, k: Ink, x: number, top: number, base: number, w: number, r: Rng) {
  // a round pipe: lit flank, body, shadowed flank; flanges, a valve wheel and a glowing gauge
  rect(g, k.body, x, top, w, base - top);
  rect(g, k.rim2, x + 1, top, 1, base - top);
  rect(g, k.rim, x + 2, top, 1, base - top);
  rect(g, k.dark, x + w - 2, top, 2, base - top);
  for (let y = top + 8; y < base; y += irange(r, 14, 26)) {
    rect(g, k.body, x - 2, y, w + 4, 3);
    rect(g, k.trim, x - 2, y, w + 4, 1);
    for (let bx = x - 1; bx < x + w + 1; bx += 3) rect(g, k.rim2, bx, y + 1, 1, 1);
  }
  if (r() < 0.6) {
    const vy = irange(r, top + 20, base - 30);
    const cx = x + w + 5;
    rect(g, k.body, x + w, vy, 5, 2);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      rect(g, k.trim, Math.round(cx + Math.cos(a) * 4), Math.round(vy + Math.sin(a) * 4), 1, 1);
    }
    line(g, k.trim, cx - 3, vy, cx + 3, vy);
    line(g, k.trim, cx, vy - 3, cx, vy + 3);
  }
  if (r() < 0.5) {
    const gy = irange(r, top + 10, base - 20);
    disc(g, k.body, x - 3, gy, 3);
    disc(g, k.lit, x - 3, gy, 1.5);
  }
  // the pipe turns into the wall at the top: a stepped elbow, lit on its crown
  if (top > 6) {
    for (let i = 0; i < 4; i++) {
      rect(g, k.body, x + i * 2, top - 2 - i, w, 2);
      rect(g, k.rim2, x + i * 2, top - 2 - i, w, 1);
    }
  }
}

function skullPillar(g: G, k: Ink, look: Look, x: number, w: number, top: number, base: number) {
  rect(g, k.body, x, top, w, base - top);
  const bone = mix(look.bone[1], k.body, 0.55),
    hi = mix(look.bone[2], k.body, 0.4);
  for (let y = top + 4, row = 0; y < base - 6; y += 6, row++)
    for (let sx = x + (row % 2 ? 3 : 1); sx < x + w - 3; sx += 5) {
      oval(g, bone, sx + 2, y + 2, 2.2, 2);
      rect(g, hi, sx + 1, y, 2, 1);
      rect(g, k.dark, sx + 1, y + 2, 1, 1);
      rect(g, k.dark, sx + 3, y + 2, 1, 1);
    }
  rect(g, k.body, x - 2, top - 3, w + 4, 4);
  rect(g, k.rim2, x - 2, top - 3, w + 4, 1);
  disc(g, bone, x + w / 2, top - 7, 4);
  rect(g, k.dark, x + w / 2 - 2, top - 8, 1, 2);
  rect(g, k.dark, x + w / 2 + 1, top - 8, 1, 2);
}

function organPipes(g: G, k: Ink, x: number, base: number, r: Rng) {
  const n = irange(r, 5, 9);
  for (let i = 0; i < n; i++) {
    const h = 60 + Math.round(40 * Math.sin((Math.PI * (i + 0.5)) / n)) + irange(r, -4, 4);
    const px = x + i * 6;
    rect(g, k.body, px, base - h, 5, h);
    rect(g, k.trim, px, base - h, 1, h);
    rect(g, k.dark, px + 1, base - h + Math.round(h * 0.25), 3, 2); // mouth
    rect(g, k.rim2, px, base - h, 5, 1);
  }
  rect(g, k.body, x - 3, base - 8, n * 6 + 6, 8);
  rect(g, k.trim, x - 3, base - 8, n * 6 + 6, 1);
}


/** A shanty stack: boxy rooms piled on each other, lit windows behind blinds, AC units, a vertical neon sign. */
function shanty(g: G, k: Ink, look: Look, x: number, w: number, top: number, base: number, r: Rng) {
  let y = base;
  let bx = x,
    bw = w;
  while (y > top + 8) {
    const fh = irange(r, 14, 22);
    rect(g, k.body, bx, y - fh, bw, fh);
    rect(g, k.rim, bx, y - fh, bw, 1);
    rect(g, k.dark, bx, y - 2, bw, 1);
    for (let wx = bx + 3; wx + 5 < bx + bw - 2; wx += irange(r, 8, 12)) {
      const lit = r() < 0.4;
      rect(g, lit ? k.lit : k.dark, wx, y - fh + 5, 5, 6);
      if (lit) for (let yy = y - fh + 6; yy < y - fh + 11; yy += 2) rect(g, mix(k.lit, k.body, 0.4), wx, yy, 5, 1);
      if (r() < 0.25) rect(g, k.trim, wx, y - fh + 12, 5, 2);
    }
    y -= fh;
    const nx = bx + irange(r, -4, 6),
      nw = Math.max(16, bw - irange(r, -4, 10));
    bx = nx;
    bw = nw;
  }
  if (r() < 0.7) {
    // the vertical neon sign: a dark box with a tube frame and a few glyph bars
    const col = mix(look.glass[Math.floor(r() * look.glass.length)], k.body, 0.25);
    const sx = x + (r() < 0.5 ? -4 : w - 2),
      sy = irange(r, top + 10, base - 50),
      sh = irange(r, 22, 34);
    rect(g, k.dark, sx, sy, 7, sh);
    rect(g, col, sx, sy, 7, 1);
    rect(g, col, sx, sy + sh - 1, 7, 1);
    rect(g, col, sx, sy, 1, sh);
    rect(g, col, sx + 6, sy, 1, sh);
    for (let yy = sy + 3; yy < sy + sh - 4; yy += 6) rect(g, col, sx + 2, yy, 3, r() < 0.5 ? 1 : 3);
  }
}

/** A maglev guideway pylon: a T of concrete carrying the beam, a cyan guide strip lit along it. */
function pylon(g: G, k: Ink, x: number, base: number, beamY: number) {
  rect(g, k.body, x - 5, beamY, 10, base - beamY);
  rect(g, k.rim, x - 5, beamY, 1, base - beamY);
  rect(g, k.dark, x + 3, beamY, 2, base - beamY);
  poly2(g, k.body, x - 16, beamY, x + 16, beamY, x + 6, beamY + 10, x - 6, beamY + 10);
  for (let y = beamY + 16; y < base; y += 12) rect(g, k.dark, x - 4, y, 8, 1);
}

function poly2(g: G, c: string, x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) {
  g.fillStyle = c;
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.lineTo(x2, y2);
  g.lineTo(x3, y3);
  g.closePath();
  g.fill();
}

/** A junk tower: crushed car blocks stacked crooked, a tyre or two, rebar sticking out (the Scrapyard). */
function junkTower(g: G, k: Ink, x: number, w: number, top: number, base: number, r: Rng) {
  let y = base;
  while (y > top) {
    const bh = irange(r, 8, 13),
      off = irange(r, -3, 3);
    rect(g, k.body, x + off, y - bh, w, bh);
    rect(g, k.rim, x + off, y - bh, w, 1);
    for (let i = 3; i < w - 2; i += irange(r, 3, 6)) rect(g, k.dark, x + off + i, y - bh + 2, 1, bh - 3);
    if (r() < 0.2) rect(g, k.lit, x + off + irange(r, 2, w - 4), y - bh + 3, 2, 1); // a cracked tail light
    y -= bh;
  }
  if (r() < 0.6) line(g, k.body, x + w / 2, top, x + w / 2 + irange(r, -8, 8), top - irange(r, 8, 18));
  if (r() < 0.5) {
    disc(g, k.body, x - 4, base - 6, 6);
    disc(g, k.dark, x - 4, base - 6, 2.5);
  }
}

/** A magnet crane: a lattice jib off a mast, cable and the round magnet hanging over the heaps. */
function magnetCrane(g: G, k: Ink, x: number, base: number, h: number, r: Rng) {
  const top = base - h;
  rect(g, k.body, x, top, 6, h);
  for (let y = top + 4; y < base; y += 8) {
    line(g, k.dark, x, y, x + 6, y + 8);
    rect(g, k.rim, x, y, 1, 1);
  }
  const jw = irange(r, 60, 100),
    dir = r() < 0.5 ? -1 : 1;
  const x1 = x + 3 + dir * jw;
  rect(g, k.body, Math.min(x + 3, x1), top, jw, 4);
  rect(g, k.rim, Math.min(x + 3, x1), top, jw, 1);
  for (let i = 0; i < jw; i += 6) line(g, k.dark, x + 3 + dir * i, top + 1, x + 3 + dir * (i + 3), top + 3);
  line(g, k.body, x + 3, top - 10, x1, top);
  rect(g, k.body, x + 1, top - 10, 4, 10);
  const cy = top + irange(r, 30, Math.round(h * 0.5));
  rect(g, k.body, x1 - dir * 4, top + 4, 1, cy - top - 4);
  oval(g, k.body, x1 - dir * 4, cy + 3, 7, 3);
  rect(g, k.rim, x1 - dir * 4 - 6, cy + 1, 12, 1);
  rect(g, k.lit, x + 2, top - 11, 2, 1); // the beacon
}

/** A hanging flesh pod on a tendril (the Heart's stand-in for cages). */
function pod(g: G, k: Ink, look: Look, x: number, y: number, r: Rng) {
  for (let yy = 0; yy < y; yy += 2) rect(g, k.body, x + Math.round(Math.sin(yy * 0.15 + x) * 1.5), yy, 2, 2);
  const w = irange(r, 6, 9),
    h = irange(r, 10, 15);
  oval(g, k.body, x + 1, y + h / 2, w / 2, h / 2);
  oval(g, mix(look.glow, k.body, 0.55), x + 1, y + h / 2 + 1, w / 4, h / 4);
  rect(g, k.lit2, x + 1, y + h / 2, 1, 1);
}

/** Build the strip: height h art px; ground (bottom) at h. */
export function buildNear(look: Look, style: NearStyle, h: number, seed: number): Canvas {
  const c = makeCanvas(NEAR_W, h),
    g = ctx2d(c);
  const k = inks(look);
  const r = rng(seed);
  const base = h;
  const W = NEAR_W;
  switch (style) {
    case 'arcade':
    case 'organ': {
      // an arcade of columns carrying arches, broken in places, chains and bells in the bays
      const bay = style === 'organ' ? 128 : 112;
      const colW = 12;
      const spring = base - Math.round(h * (style === 'organ' ? 0.72 : 0.55));
      for (let x = 0; x < W; x += bay) {
        const broken = r() < 0.25;
        wrap(x, bay + colW, r, (xx, r) => {
          const top = broken ? spring + irange(r, 20, 60) : spring;
          column(g, k, xx, colW, top, base, r);
          if (!broken) {
            // arch ring to the next column with voussoir ticks
            const ax = xx + colW,
              aw = bay - colW;
            archR(g, k.body, ax - 2, spring + 2, aw + 4, Math.round(aw * 0.55) + 6);
            // voussoirs: alternating stones around the ring, a lit intrados moulding
            const R0 = aw / 2 + 2,
              cxA = ax + aw / 2,
              cyA = spring + 2 - Math.round(aw * 0.55) - 6 + R0;
            for (let i = 0; i < 15; i++) {
              const a0 = Math.PI + (Math.PI * i) / 15,
                a1 = Math.PI + (Math.PI * (i + 1)) / 15;
              const col = i % 2 ? k.body : mix(k.body, k.rim, 0.3);
              for (let rr = R0 - 6; rr < R0; rr++) line(g, col, cxA + Math.cos(a0) * rr, cyA + Math.sin(a0) * rr, cxA + Math.cos(a1) * rr, cyA + Math.sin(a1) * rr);
            }
            g.globalCompositeOperation = 'destination-out';
            archR(g, '#000', ax + 3, spring + 3, aw - 6, Math.round(aw * 0.5));
            g.globalCompositeOperation = 'source-over';
            for (let i = 0; i <= 20; i++) {
              const a = Math.PI + (Math.PI * i) / 20;
              rect(g, i < 10 ? k.rim2 : k.rim, Math.round(cxA + Math.cos(a) * (aw / 2 - 3)), Math.round(cyA + 1 + Math.sin(a) * (aw / 2 - 3)), 1, 1);
            }
            rect(g, k.rim2, cxA - 2, cyA - R0 - 1, 4, 5); // keystone
            if (style === 'organ') {
              // a dim rose in the spandrel
              const sx = ax + aw + colW / 2,
                sy = spring - Math.round(aw * 0.3);
              disc(g, k.dark, sx, sy, 7);
              for (let i = 0; i < 8; i++) {
                const a = (i / 8) * Math.PI * 2;
                disc(g, mix(look.glass[i % look.glass.length], k.body, 0.55), sx + Math.cos(a) * 4, sy + Math.sin(a) * 4, 1.6);
              }
              disc(g, mix(look.lit[0], k.body, 0.4), sx, sy, 1.5);
            }
            // the entablature runs over both columns, so whole bays join up and only the broken ones gap
            const ey = spring - Math.round(aw * 0.55) - 10;
            rect(g, k.body, xx, ey, bay + colW, 10);
            rect(g, k.rim2, xx, ey, bay + colW, 1);
            for (let dx = 1; dx < bay + colW - 1; dx += 4) rect(g, k.dark, xx + dx, ey + 7, 2, 2); // dentils
            for (let i = 0; i < 9; i++) {
              const a = Math.PI * (i / 8);
              const rx = aw / 2;
              const ry = Math.round(aw * 0.5) - rx;
              line(
                g,
                k.dark,
                ax + aw / 2 + Math.cos(a) * (rx - 3),
                spring - ry - Math.sin(a) * (rx - 3),
                ax + aw / 2 + Math.cos(a) * (rx + 1),
                spring - ry - Math.sin(a) * (rx + 1),
              );
            }
          }
          if (style === 'organ' && r() < 0.6) organPipes(g, k, xx + colW + 18, base - 4, r);
          if (r() < 0.5) bell(g, k, xx + colW + Math.round(bay * 0.45), irange(r, 20, Math.round(h * 0.35)), 0.8 + r() * 0.5);
          else if (r() < 0.5) pod(g, k, look, xx + colW + Math.round(bay * 0.55), irange(r, 24, Math.round(h * 0.4)), r);
        });
      }
      break;
    }
    case 'spires': {
      for (let x = irange(r, 0, 30); x < W; ) {
        const w = irange(r, 22, 44);
        if (r() < 0.25) wrap(x, 30, r, (xx, r) => spireTower(g, k, xx, irange(r, 12, 18), base, r));
        else wrap(x, w + 6, r, (xx, r) => roofHouse(g, k, xx, w, base, r));
        x += w + irange(r, 4, 24);
      }
      break;
    }
    case 'rails': {
      // the maglev guideway: a beam on T-pylons with a guide strip, kennel crate cars parked on the low line
      const beamY = base - Math.round(h * 0.62);
      for (let x = 0; x < W; x += 128) wrap(x, 40, r, (xx) => pylon(g, k, xx + 60, base, beamY + 10));
      rect(g, k.body, 0, beamY, W, 10);
      rect(g, k.rim2, 0, beamY, W, 1);
      rect(g, mix(look.glass[0], k.body, 0.3), 0, beamY + 6, W, 1);
      for (let x = 0; x < W; x += 16) rect(g, k.dark, x, beamY + 2, 1, 4);
      for (let x = 10; x < W - 90; x += irange(r, 150, 260)) {
        const w = irange(r, 70, 110);
        wrap(x, w, r, (xx, r) => {
          rect(g, k.body, xx, base - 34, w, 30);
          rect(g, k.rim, xx, base - 34, w, 1);
          rect(g, k.body, xx + 3, base - 37, w - 6, 3);
          for (let i = xx + 5; i < xx + w - 6; i += 9) {
            rect(g, r() < 0.35 ? k.lit : k.dark, i, base - 28, 5, 10);
            for (let b = 0; b < 5; b += 2) rect(g, k.body, i + b, base - 28, 1, 10);
          }
          rect(g, mix(look.glass[0], k.body, 0.35), xx + 2, base - 8, w - 4, 1);
          rect(g, k.dark, xx + 4, base - 4, w - 8, 4); // the levitation skirt, no wheels
        });
      }
      break;
    }
    case 'stalls': {
      for (let x = 0; x < W; ) {
        const w = irange(r, 40, 70);
        wrap(x, w + 10, r, (xx, r) => {
          shanty(g, k, look, xx, w, base - irange(r, 60, 120), base, r);
          // an awning and a counter
          const ay = base - irange(r, 26, 36);
          for (let i = 0; i < w + 6; i++) rect(g, i % 6 < 3 ? mix(look.cloth[0], k.body, 0.55) : k.body, xx - 3 + i, ay, 1, 5 + (i % 3 === 0 ? 1 : 0));
          rect(g, k.body, xx + 2, ay + 5, 2, base - ay - 5);
          rect(g, k.body, xx + w - 4, ay + 5, 2, base - ay - 5);
          rect(g, k.body, xx, base - 10, w, 10);
        });
        if (r() < 0.8) lanternString(g, k, look, x - 10, x + w + 20, irange(r, 10, 40), irange(r, 8, 18), r);
        x += w + irange(r, 10, 30);
      }
      break;
    }
    case 'forge': {
      for (let x = 0; x < W; x += irange(r, 60, 110)) {
        const w = irange(r, 7, 12);
        wrap(x, w + 14, r, (xx, r) => pipeRun(g, k, xx, irange(r, 0, Math.round(h * 0.3)), base, w, r));
      }
      for (let i = 0; i < 4; i++) {
        const y = irange(r, 20, Math.round(h * 0.45));
        const x0 = irange(r, 0, W - 300);
        girder(g, k, x0, x0 + irange(r, 140, 300), y);
      }
      for (let x = 20; x < W; x += irange(r, 50, 90)) chain(g, k, x, 0, irange(r, 30, Math.round(h * 0.6)));
      // furnace mouths along the floor
      for (let x = 40; x < W - 40; x += irange(r, 160, 260)) {
        archR(g, k.body, x - 4, base, 34, 34);
        archR(g, look.hot?.[1] ?? k.lit, x, base, 26, 26);
        archR(g, look.hot?.[2] ?? k.lit2, x + 5, base, 16, 14);
      }
      break;
    }
    case 'bones': {
      // the Scrapyard: junk towers, magnet cranes over them, a few god-bones half buried among the wrecks
      for (let x = 0; x < W; x += irange(r, 60, 110)) {
        const w = irange(r, 16, 26);
        wrap(x, w + 10, r, (xx, r) => junkTower(g, k, xx, w, base - irange(r, 40, Math.round(h * 0.7)), base, r));
      }
      for (let x = 80; x < W - 80; x += irange(r, 260, 380)) wrap(x, 110, r, (xx, r) => magnetCrane(g, k, xx, base, Math.round(h * (0.8 + r() * 0.15)), r));
      for (let x = 40; x < W; x += irange(r, 180, 300)) wrap(x, 40, r, (xx, r) => skullPillar(g, k, look, xx, irange(r, 10, 14), base - irange(r, 24, 40), base));
      break;
    }
  }
  // depth: the strip fades into the haze toward its feet
  g.globalCompositeOperation = 'source-atop';
  fadeFill(
    g,
    mix(k.body, look.fog, 0.3),
    [
      [0, 0],
      [1, 0.6],
    ],
    0,
    Math.round(h * 0.5),
    W,
    Math.round(h * 0.5),
  );
  g.globalCompositeOperation = 'source-over';
  return c;
}
