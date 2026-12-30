// The street built into the level (owner: Paint; the rider: the stages "are pretty cool but a bit monochrome", and the
// approved concept art "had lots of color pops"). Every concept painting is the same recipe: neutral air and
// near-black steel, and on it small, bright lights in several colours. So a ground mass's face is a building here: lit
// rooms, shopfronts, stacked-glyph signs, screens, bay doors, furnace grates and work lamps in the district's `signs`
// (its lead first, then the colours that set it off), over neutral stone. Baked once per chunk with the rest of the
// level (solids.ts); only the lights it returns cost anything per frame. No readable words: the glyphs are invented.
import { disc, irange, line, mix, oval, poly, rect, rng, type G } from './kit';
import type { Look } from './palette';
import type { Ctx } from './solids';

/** Invented glyphs, 5 x 5 (strokes of no real script). */
const GLYPHS = [
  '11111 00100 11111 00100 01010',
  '10101 11111 10001 11111 00100',
  '01110 00010 11111 00100 01000',
  '11111 10101 11111 00100 11111',
  '10010 11111 10010 10110 10001',
  '00100 11111 01010 11111 10001',
  '11101 00101 11101 10001 11111',
  '01110 01010 11011 00100 11111',
  '11111 00001 01110 01000 11111',
  '10001 10101 10101 11111 01010',
  '11011 01010 11111 00100 11111',
  '11111 10001 10111 10000 11110',
].map((s) => s.split(' '));

/** One glyph, `k` art px per stroke. */
function glyph(g: G, col: string, x: number, y: number, k: number, n: number) {
  const rows = GLYPHS[n % GLYPHS.length];
  for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) if (rows[j][i] === '1') rect(g, col, x + i * k, y + j * k, k, k);
}

type SignStyle = 'panel' | 'tube' | 'duo';
/** The boldest stroke a sign is written in (art px): a bigger board carries more writing, never bigger writing. */
const STROKE = 2;
/** A sign, `w` x `h` art px, written down (a tall one) or across, in as many columns as it holds: a bold first line,
 *  the rest small. 'panel': a backlit colour with dark glyphs; 'tube': neon strokes in a dark box; 'duo': a panel that
 *  ends in its second colour. */
export function sign(g: G, look: Look, x: number, y: number, w: number, h: number, col: string, col2: string, style: SignStyle, seed: number) {
  const r = rng(seed * 131 + 7);
  const dark = mix(col, look.abyss, 0.86),
    lit = mix(col, '#ffffff', 0.18),
    deep = mix(col, look.abyss, 0.55),
    face = mix(col, look.abyss, 0.16);
  const tall = h > w,
    side = Math.min(w, h),
    long = Math.max(w, h);
  rect(g, look.abyss, x - 1, y - 1, w + 2, h + 2);
  if (style === 'tube') {
    rect(g, dark, x, y, w, h);
    for (const [a, b, c, d] of [
      [x, y, w, 1],
      [x, y + h - 1, w, 1],
      [x, y, 1, h],
      [x + w - 1, y, 1, h],
    ])
      rect(g, deep, a, b, c, d);
  } else {
    // backlit: hotter toward the middle, a dark frame
    rect(g, deep, x, y, w, h);
    rect(g, face, x + 1, y + 1, w - 2, h - 2);
    const m = Math.max(1, Math.round(side * 0.3));
    if (tall) rect(g, col, x + m, y + 2, w - m * 2, h - 4);
    else rect(g, col, x + 2, y + m, w - 4, h - m * 2);
  }
  // `line`: a row of glyphs along the long side, `at` px in from its near edge
  const line = (at: number, k: number, from: number, to: number, ink: string, hot: boolean) => {
    const cell = k * 5,
      step = cell + Math.max(2, k),
      n = Math.max(1, Math.floor((to - from + step - cell) / step));
    const off = from + Math.floor((to - from - (n * step - (step - cell))) / 2);
    for (let i = 0; i < n; i++) {
      const gx = tall ? x + at : x + off + i * step,
        gy = tall ? y + off + i * step : y + at;
      const q = Math.floor(r() * 97);
      glyph(g, ink, gx, gy, k, q);
      if (hot && k > 1) glyph(g, lit, gx, gy, 1, q + 5); // (a hot corner: the tube's own glare)
    }
  };
  const k = Math.max(1, Math.min(STROKE, Math.floor((side - 4) / 5))),
    cell = k * 5;
  // its last stretch in the second colour
  const cut = style === 'duo' && long > cell * 3 ? long - cell - 4 : long;
  if (cut < long) {
    if (tall) rect(g, col2, x + 1, y + cut, w - 2, h - cut - 1);
    else rect(g, col2, x + cut, y + 1, w - cut - 1, h - 2);
  }
  const ink = style === 'tube' ? col : dark;
  const small = side - cell - 4; // (room beside the bold line)
  const rest = Math.max(0, Math.floor(small / 7));
  const near = rest ? Math.floor((side - cell - rest * 7) / 2) : Math.floor((side - cell) / 2);
  line(near, k, 2, cut - 2, ink, style === 'tube');
  if (cut < long) line(near, k, cut + 1, long - 2, mix(col2, look.abyss, 0.86), false);
  for (let i = 0; i < rest; i++) line(near + cell + 2 + i * 7, 1, 3, Math.round((cut - 4) * (0.55 + 0.45 * r())), mix(ink, style === 'tube' ? dark : col, 0.3), false);
}

/** A row of rooms: tall panes in pairs, most dark, the lit ones in the district's lamp colours with blinds, a shelf or
 *  someone standing at the glass. `dim` 0..1: how far down the dark it is. */
export function rooms(g: G, look: Look, x: number, y: number, w: number, h: number, u: number, seed: number, dim = 0, share = 0.55) {
  const r = rng(seed * 37 + 5);
  const pw = Math.max(4, Math.round(u * 0.17)),
    ph = Math.max(6, Math.round(u * 0.25)),
    gap = Math.max(1, Math.round(u * 0.05));
  const [warm, cool, rare] = look.rooms;
  const frame = mix(look.trim[0], look.abyss, 0.35 + dim * 0.4),
    off = mix(look.stone[1], look.abyss, 0.45);
  for (let yy = y; yy + ph <= y + h; yy += ph + gap * 3) {
    let xx = x;
    while (xx + pw <= x + w) {
      const run = Math.min(irange(r, 2, 4), Math.floor((x + w - xx + gap) / (pw + gap)));
      if (run < 1) break;
      const rw = run * (pw + gap) - gap;
      const k = r();
      const col = k < share * 0.6 ? warm : k < share * 0.86 ? cool : k < share ? rare : null;
      rect(g, frame, xx - 1, yy - 1, rw + 2, ph + 2);
      for (let i = 0; i < run; i++) {
        const px = xx + i * (pw + gap);
        if (!col || r() < 0.14) {
          rect(g, off, px, yy, pw, ph);
          rect(g, mix(off, look.stone[4], 0.35), px, yy, pw, 1);
          continue;
        }
        const c = mix(col, look.abyss, 0.12 + dim * 0.6);
        rect(g, mix(c, look.abyss, 0.35), px, yy, pw, ph);
        rect(g, c, px, yy, pw, Math.round(ph * 0.6));
        rect(g, mix(c, '#ffffff', 0.4 * (1 - dim)), px, yy, pw, 1);
        const what = r();
        if (what < 0.22) rect(g, mix(c, look.abyss, 0.8), px + 1, yy + Math.round(ph * 0.4), Math.max(2, pw - 3), Math.ceil(ph * 0.6));
        else if (what < 0.45) for (let b = yy + 2; b < yy + ph; b += 2) rect(g, mix(c, look.abyss, 0.45), px, b, pw, 1);
      }
      rect(g, mix(look.trim[1], look.abyss, 0.3 + dim * 0.5), xx - 1, yy + ph + 1, rw + 2, 1);
      xx += rw + gap * irange(r, 3, 7);
    }
  }
}

/** A lit stall under the deck: a striped awning, a counter of wares against the light, a sign over it. */
export function shop(g: G, look: Look, x: number, y: number, w: number, u: number, col: string, col2: string, seed: number) {
  const r = rng(seed * 53 + 11);
  const sh = Math.max(9, Math.round(u * 0.26)),
    aw = Math.max(3, Math.round(u * 0.1)),
    ih = Math.round(u * 0.5);
  const inner = look.rooms[0];
  sign(g, look, x + 2, y, w - 4, sh, col, col2, r() < 0.6 ? 'panel' : 'tube', seed);
  const ay = y + sh + 2;
  rect(g, mix(look.trim[0], look.abyss, 0.4), x - 1, ay, w + 2, aw + ih + 2);
  const iy = ay + aw;
  for (let i = 0; i < ih; i++) rect(g, mix(inner, look.abyss, 0.1 + 0.55 * (i / ih)), x, iy + i, w, 1);
  // shelves and hanging wares, in every colour the street sells
  for (let k = 0; k < 2; k++) {
    const sy = iy + Math.round(ih * (0.36 + 0.34 * k));
    rect(g, mix(inner, look.abyss, 0.75), x, sy, w, 1);
    for (let i = x + 1; i < x + w - 2; i += irange(r, 3, 5)) {
      const c = r() < 0.55 ? mix(inner, look.abyss, 0.7) : mix(look.signs[Math.floor(r() * look.signs.length)], look.abyss, 0.2);
      const hh = irange(r, 2, 4);
      rect(g, c, i, sy - hh, 2, hh);
    }
  }
  // someone minding it
  if (r() < 0.6) {
    const px = x + irange(r, 4, Math.max(5, w - 10)),
      hd = Math.max(2, Math.round(u * 0.05));
    const ink = mix(look.abyss, look.stone[0], 0.5);
    disc(g, ink, px + 2, iy + ih - Math.round(u * 0.3), hd);
    rect(g, ink, px, iy + ih - Math.round(u * 0.25), 5, Math.round(u * 0.25));
  }
  rect(g, mix(look.wood[1], look.abyss, 0.2), x, iy + ih - 3, w, 4);
  rect(g, look.wood[2], x, iy + ih - 3, w, 1);
  for (let i = 0; i < w; i += 4) {
    rect(g, i % 8 ? mix(look.bone[2], look.abyss, 0.35) : mix(col2, look.abyss, 0.25), x + i, ay, Math.min(4, w - i), aw);
    rect(g, i % 8 ? mix(look.bone[2], look.abyss, 0.5) : mix(col2, look.abyss, 0.45), x + i, ay + aw - 1, Math.min(3, w - i), 2);
  }
  return sh + 2 + aw + ih;
}

/** A holo screen: a picture in two colours (a skyline, a signal, the dead god's skull) under scanlines. */
export function screen(g: G, look: Look, x: number, y: number, w: number, h: number, col: string, col2: string, seed: number) {
  const r = rng(seed * 71 + 3);
  rect(g, look.trim[0], x - 2, y - 2, w + 4, h + 4);
  rect(g, look.trim[1], x - 2, y - 2, w + 4, 1);
  const back = (i: number) => mix(mix(col, col2, i / h), look.abyss, 0.76);
  for (let i = 0; i < h; i++) rect(g, back(i), x, y + i, w, 1);
  const kind = Math.floor(r() * 3),
    hot = mix(col, look.abyss, 0.3),
    ink = mix(col2, look.abyss, 0.8);
  if (kind === 0) {
    // a skyline against the glow, a moon over it
    disc(g, hot, x + w * (0.3 + 0.4 * r()), y + h * 0.36, Math.max(2, h * 0.17));
    for (let i = 0; i < w; ) {
      const bw = irange(r, 2, 6),
        bh = Math.round(h * (0.15 + 0.4 * r()));
      rect(g, ink, x + i, y + h - bh, Math.min(bw, w - i), bh);
      i += bw;
    }
  } else if (kind === 1) {
    // a signal
    let py = y + h / 2;
    for (let i = 0; i < w; i += 2) {
      const ny = y + h / 2 + (r() - 0.5) * h * (i % 10 < 4 ? 0.7 : 0.2);
      line(g, hot, x + i, py, Math.min(x + w - 1, x + i + 2), ny);
      py = ny;
    }
  } else {
    // the dead god's skull, drawn in light: a line round it, burning sockets, a toothed jaw
    const R = Math.min(w * 0.33, h * 0.3),
      cx = x + w / 2,
      cy = y + h * 0.38,
      in_ = back(h * 0.4);
    rect(g, hot, cx - R * 0.6, cy + R * 0.4, R * 1.2, R * 0.72);
    oval(g, hot, cx, cy, R, R * 0.82);
    oval(g, in_, cx, cy, R - 1.5, R * 0.82 - 1.5);
    rect(g, in_, cx - R * 0.6 + 1, cy + R * 0.4, R * 1.2 - 2, R * 0.72 - 1);
    oval(g, hot, cx - R * 0.42, cy + R * 0.12, R * 0.26, R * 0.2);
    oval(g, hot, cx + R * 0.42, cy + R * 0.12, R * 0.26, R * 0.2);
    for (let i = -2; i <= 2; i++) rect(g, hot, cx + i * R * 0.24, cy + R * 0.72, 1, R * 0.36);
  }
  for (let i = 1; i < h; i += 2) {
    g.globalAlpha = 0.5;
    rect(g, ink, x, y + i, w, 1);
  }
  g.globalAlpha = 1;
  // a line of news running under it
  if (h > 26) {
    rect(g, ink, x, y + h - 8, w, 8);
    for (let gx = x + 3; gx + 5 < x + w; gx += 7) if (r() > 0.18) glyph(g, col, gx, y + h - 7, 1, Math.floor(r() * 97));
  }
  rect(g, mix(col, '#ffffff', 0.25), x, y, w, 1);
}

/** A freight bay standing open: light from inside in one colour, its ribbed shutter half up, a hazard sill. */
export function bay(g: G, look: Look, x: number, y: number, w: number, h: number, col: string, seed: number) {
  const r = rng(seed * 29 + 1);
  rect(g, look.trim[0], x - 2, y - 2, w + 4, h + 4);
  rect(g, mix(look.trim[1], look.abyss, 0.2), x - 2, y - 2, w + 4, 1);
  for (let i = 0; i < h; i++) rect(g, mix(col, look.abyss, 0.08 + 0.5 * Math.abs(i / h - 0.45)), x, y + i, w, 1);
  const sh = Math.round(h * (0.15 + 0.4 * r()));
  for (let i = 0; i < sh; i++) rect(g, i % 3 ? mix(look.trim[0], col, 0.12) : mix(look.trim[1], col, 0.2), x, y + i, w, 1);
  // a stack of cases in the way of the light
  const ink = mix(look.abyss, col, 0.12);
  for (let i = 0; i < 3; i++) {
    const bw = irange(r, 5, Math.max(6, Math.round(w * 0.35))),
      bh = irange(r, 4, Math.max(5, Math.round(h * 0.35)));
    rect(g, ink, x + Math.floor(r() * (w - bw)), y + h - bh, bw, bh);
  }
  for (let i = 0; i < w; i += 6) poly(g, '#c8962a', [x + i, y + h + 2, Math.min(x + w, x + i + 3), y + h + 2, Math.min(x + w, x + i + 5), y + h, Math.min(x + w, x + i + 2), y + h]);
}

/** A furnace grate: bars over a hot throat. */
export function grate(g: G, look: Look, x: number, y: number, w: number, h: number) {
  const hot = look.hot ?? [look.glow, look.glow, look.rooms[0]];
  rect(g, look.trim[0], x - 2, y - 2, w + 4, h + 4);
  for (let i = 0; i < h; i++) rect(g, i > h * 0.55 ? hot[Math.min(hot.length - 1, 2)] : mix(hot[1], hot[0], 1 - i / (h * 0.55)), x, y + i, w, 1);
  for (let i = 0; i < w; i += 4) rect(g, mix(look.abyss, hot[0], 0.15), x + i, y, 2, h);
  rect(g, look.trim[1], x - 2, y - 2, w + 4, 1);
}

/** Dead broadcast sets, stacked: each still showing its own static. */
export function sets(g: G, look: Look, x: number, y: number, w: number, h: number, u: number, seed: number): string {
  const r = rng(seed * 43 + 9);
  const tw = Math.max(9, Math.round(u * 0.3)),
    th = Math.max(8, Math.round(u * 0.25));
  let first = '';
  for (let yy = y + h - th; yy >= y; yy -= th + 1)
    for (let xx = x + irange(r, 0, 4); xx + tw <= x + w; xx += tw + irange(r, 1, 3)) {
      if (yy < y + h - th && r() < 0.35) continue;
      rect(g, look.trim[0], xx, yy, tw, th);
      rect(g, look.trim[1], xx, yy, tw, 1);
      const on = r() < 0.6;
      const col = look.signs[Math.floor(r() * look.signs.length)];
      if (on && !first) first = col;
      rect(g, on ? mix(col, look.abyss, 0.3) : mix(look.stone[1], look.abyss, 0.5), xx + 1, yy + 2, tw - 4, th - 4);
      if (on) for (let i = 0; i < 5; i++) rect(g, mix(col, '#ffffff', 0.5), xx + 1 + Math.floor(r() * (tw - 6)), yy + 2 + Math.floor(r() * (th - 5)), irange(r, 1, 3), 1);
      rect(g, on ? col : look.trim[2], xx + tw - 2, yy + 3, 1, 1);
    }
  return first || look.signs[0];
}

type FacadeKind = 'shop' | 'rooms' | 'sign' | 'screen' | 'bay' | 'grate' | 'sets' | 'blade' | 'bare';
/** What each district hangs on its walls (weights), and how much of it. */
const STREET: Record<Look['key'], Partial<Record<FacadeKind, number>>> = {
  bellyard: { rooms: 5, sign: 2, blade: 3, screen: 2, shop: 2, bare: 2 },
  kennel: { bay: 4, rooms: 3, sign: 2, blade: 2, screen: 2, bare: 3 },
  market: { shop: 6, rooms: 3, sign: 2, blade: 4, screen: 1, bare: 1 },
  foundry: { grate: 5, bay: 2, rooms: 2, sign: 2, blade: 1, screen: 1, bare: 3 },
  ossuary: { sets: 6, rooms: 1, sign: 2, blade: 2, screen: 1, bare: 3 },
  cathedral: { bare: 1 },
  daybreak: { rooms: 5, sign: 1, blade: 2, shop: 1, bare: 4 },
};
export function pickFacade(key: Look['key'], r: number): FacadeKind {
  const w = Object.entries(STREET[key]) as Array<[FacadeKind, number]>;
  let k = r * w.reduce((a, [, n]) => a + n, 0);
  for (const [name, n] of w) if ((k -= n) < 0) return name;
  return 'bare';
}

/** Dress one face between its columns: `bays` are [x0, x1] in art px, `top` the deck's lip, `bot` the foot, `stand` a
 *  wall that stands on the floor (it does not fall away into the dark). */
export function dressFace(c: Ctx, bays: ReadonlyArray<readonly [number, number]>, top: number, bot: number, stand: boolean) {
  const { g, look, uc, r } = c;
  const lead = look.signs[0];
  const other = () => look.signs[1 + Math.floor(r() * (look.signs.length - 1))];
  const light = (x: number, y: number, rad: number, col: string, k: number, kind: 'window' | 'lamp', w = 0, h = 0) => {
    const wx = (x - c.ax) / uc,
      wy = (c.ay - y) / uc;
    c.out.lights.push({ x: wx, y: wy, r: rad, c: col, k, kind, seed: Math.round(x) });
    if (w) c.out.anims.push({ kind: 'candle', x: wx, y: wy, w: w / uc, h: h / uc, variant: 5, seed: Math.round(x) });
  };
  for (const [a, b] of bays) {
    const W = b - a;
    if (W < uc * 0.6) continue;
    // the first storey, right under the deck
    const y1 = top + Math.round(uc * 0.42);
    let kind = pickFacade(look.key, r());
    if (W < uc * 1.1 && (kind === 'shop' || kind === 'bay' || kind === 'sets')) kind = 'blade';
    const room = bot - y1;
    if (room < uc * 0.5) continue;
    const pad = Math.round(uc * 0.12);
    const col = r() < 0.45 ? lead : other(),
      col2 = col === lead ? other() : lead;
    const seed = Math.round(a * 7 + top);
    let used = Math.round(uc * 0.9);
    switch (kind) {
      case 'shop': {
        const w = Math.min(W - pad * 2, Math.round(uc * (1.3 + 0.8 * r())));
        const x = a + Math.round((W - w) * r());
        used = shop(g, look, x, y1, w, uc, col, col2, seed);
        light(x + w / 2, y1 + used * 0.6, 1.5, look.rooms[0], 0.55, 'window');
        light(x + w / 2, y1 + 5, 1.1, col, 0.45, 'lamp');
        break;
      }
      case 'rooms':
        used = Math.min(room, Math.round(uc * 0.98));
        rooms(g, look, a + pad, y1, W - pad * 2, used, uc, seed);
        light(a + W / 2, y1 + used / 2, 1.2, look.rooms[0], 0.3, 'window');
        break;
      case 'sign': {
        const h = Math.max(9, Math.round(uc * (0.26 + 0.14 * r()))),
          w = Math.min(W - pad * 2, Math.round(uc * (0.9 + 0.9 * r())));
        const x = a + Math.round((W - w) * r());
        sign(g, look, x, y1 + 2, w, h, col, col2, r() < 0.45 ? 'panel' : r() < 0.6 ? 'tube' : 'duo', seed);
        light(x + w / 2, y1 + h / 2, 1.4, col, 0.55, 'lamp', w, h);
        if (room > uc * 1.1) rooms(g, look, a + pad, y1 + h + Math.round(uc * 0.2), W - pad * 2, Math.round(uc * 0.34), uc, seed + 1, 0.1);
        break;
      }
      case 'blade': {
        const w = Math.max(9, Math.round(uc * (0.27 + 0.12 * r()))),
          h = Math.min(room - 4, Math.round(uc * (0.95 + 0.9 * r())));
        const x = a + pad + Math.round((W - w - pad * 2) * r());
        rect(g, look.trim[0], x + Math.round(w / 2) - 1, y1 - 5, 2, 6);
        sign(g, look, x, y1, w, h, col, col2, r() < 0.4 ? 'panel' : r() < 0.55 ? 'duo' : 'tube', seed);
        light(x + w / 2, y1 + h / 2, 1.5, col, 0.55, 'lamp', w, h);
        used = h;
        break;
      }
      case 'screen': {
        const h = Math.min(room - 6, Math.round(uc * (0.55 + 0.25 * r()))),
          w = Math.min(W - pad * 2, Math.round(h * 1.6));
        const x = a + Math.round((W - w) / 2);
        screen(g, look, x, y1 + 2, w, h, col, col2, seed);
        light(x + w / 2, y1 + h / 2, 1.5, col, 0.5, 'lamp');
        used = h + 4;
        break;
      }
      case 'bay': {
        const h = Math.min(room - 6, Math.round(uc * 0.85)),
          w = Math.min(W - pad * 2, Math.round(uc * (1 + 0.6 * r())));
        const x = a + Math.round((W - w) / 2);
        // (the painting's own: a doorway lit red against the cold steel)
        const c1 = r() < 0.6 ? look.signs[1] : other();
        bay(g, look, x, y1, w, h, c1, seed);
        light(x + w / 2, y1 + h / 2, 1.9, c1, 0.6, 'window');
        used = h + 4;
        break;
      }
      case 'grate': {
        const h = Math.min(room - 6, Math.round(uc * (0.4 + 0.3 * r()))),
          w = Math.min(W - pad * 2, Math.round(uc * (0.7 + 0.5 * r())));
        const x = a + Math.round((W - w) * r());
        grate(g, look, x, y1 + 3, w, h);
        light(x + w / 2, y1 + h * 0.7, 1.7, look.hot?.[1] ?? lead, 0.6, 'window');
        used = h + 6;
        break;
      }
      case 'sets': {
        const h = Math.min(room - 6, Math.round(uc * (0.55 + 0.3 * r()))),
          w = Math.min(W - pad * 2, Math.round(uc * (0.9 + 0.7 * r())));
        const x = a + Math.round((W - w) * r());
        const lit = sets(g, look, x, y1 + 2, w, h, uc, seed);
        light(x + w / 2, y1 + h / 2, 1.5, lit, 0.45, 'lamp');
        used = h + 4;
        break;
      }
      case 'bare':
        used = Math.round(uc * 0.6);
        break;
    }
    // the storeys under it: rooms and the odd sign, fainter the deeper they are
    let y = y1 + used + Math.round(uc * 0.32);
    for (let n = 1; n < (stand ? 9 : 4) && y + uc * 0.6 < bot; n++) {
      const deep = stand ? Math.min(0.4, 0.07 * n) : Math.min(1, (y - top) / (uc * 4.6));
      if (deep > 0.86) break;
      const k = r();
      if (k < 0.55) rooms(g, look, a + pad, y, W - pad * 2, Math.round(uc * 0.62), uc, seed + n * 13, deep, stand ? 0.55 : 0.42);
      else if (k < 0.74) {
        const s = other(),
          h = Math.max(9, Math.round(uc * 0.27)),
          w = Math.min(W - pad * 2, Math.round(uc * (0.6 + 0.6 * r())));
        const x = a + Math.round((W - w) * r());
        sign(g, look, x, y + 3, w, h, mix(s, look.abyss, deep * 0.75), mix(lead, look.abyss, deep * 0.75), 'tube', seed + n * 17);
        light(x + w / 2, y + h / 2, 1.2, s, 0.4 * (1 - deep), 'lamp');
      }
      y += Math.round(uc * 0.95);
    }
  }
}

/** Work lamps slung under a deck's lip: little hoods over a warm (or the district's cool) bulb. */
export function lipLamps(c: Ctx, x0: number, x1: number, top: number, seed: number) {
  const { g, look, uc } = c;
  const r = rng(seed * 17 + 3);
  const y = top + Math.round(uc * 0.24);
  for (let x = x0 + Math.round(uc * (0.5 + r())); x < x1 - uc * 0.4; x += Math.round(uc * (1.9 + 2.2 * r()))) {
    const col = r() < 0.7 ? look.rooms[0] : look.signs[Math.floor(r() * look.signs.length)];
    rect(g, look.trim[0], x, y - 4, 1, 3);
    rect(g, look.trim[1], x - 3, y - 1, 7, 1);
    rect(g, look.trim[0], x - 2, y - 2, 5, 1);
    rect(g, col, x - 2, y, 5, 1);
    rect(g, mix(col, '#ffffff', 0.5), x - 1, y, 3, 1);
    c.out.lights.push({ x: (x + 0.5 - c.ax) / uc, y: (c.ay - y - 3) / uc, r: 0.95, c: col, k: 0.5, kind: 'lamp', seed: x });
  }
}
