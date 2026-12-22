// A tower in cross section (owner: Paint; run/tower.ts builds it): storeys open to the front, so he is seen running
// right along one and left along the next. Back to front: the back wall of each storey (tall windows cut clean through
// to the city behind, lit rooms and signs in the district's colours between them), its lamps, then the decks, ladders
// and stairs he uses, the outer walls, and a roof with a neon board on it. Baked once with its room (solids.ts); only
// the lights it returns cost anything per frame.
import type { Tower } from '../run/types';
import { bay, grate, pickFacade, rooms, screen, sets, shop, sign } from './facade';
import { archR, disc, irange, line, mix, poly, rect, rng, rgba, type Rng } from './kit';
import { fadeFill } from './light';
import type { Look } from './palette';
import type { Ctx, LightKind } from './solids';
import { tile, tilePattern } from './tiles';
import { DOOR, HATCH, LANDING, SHAFT, STAIR, WELL, type Door } from '../run/tower';

/** The outer walls (u). */
const WALL = 0.42;
/** How far the storeys' tiles are pulled into the dark: he, the mob and the lights read over them. */
const BACK = 0.62;

const seeded = (t: Tower) => rng(t.seed * 7919 + 17);
const lightAt = (c: Ctx, x: number, y: number, r: number, col: string, k: number, kind: LightKind, glow?: [number, number]) => {
  const wx = (x - c.ax) / c.uc,
    wy = (c.ay - y) / c.uc;
  c.out.lights.push({ x: wx, y: wy, r, c: col, k, kind, seed: Math.round(x + y) });
  if (glow) c.out.anims.push({ kind: 'candle', x: wx, y: wy, w: glow[0] / c.uc, h: glow[1] / c.uc, variant: 5, seed: Math.round(x) });
};
/** x of the end where floor `k` and the one over it meet, and -1 when that is the left one. */
const endOf = (t: Tower, k: number): [number, 1 | -1] => (t.side[k] > 0 ? [t.x1, 1] : [t.x0, -1]);
/** How far (u) the deck over a way up or down stays open. */
const OPEN = { stairs: WELL, ladder: HATCH, hook: SHAFT, drop: SHAFT };

/** What hangs on the roof's board: the way each district signs its towers. */
const BOARD: Record<Look['key'], 'tube' | 'panel' | 'duo' | 'screen'> = { bellyard: 'tube', kennel: 'duo', market: 'panel', foundry: 'tube', ossuary: 'screen', cathedral: 'tube', daybreak: 'panel' };

/** Everything behind the bodies. First on the canvas: the windows are holes in it. */
export function towerBack(c: Ctx, t: Tower) {
  if (t.open) return catwalks(c, t);
  const { g, look, uc } = c;
  const r = seeded(t);
  const L = c.X(t.x0),
    R = c.X(t.x1);
  const heart = look.key === 'cathedral';
  const top = t.y.length - 1;
  for (let k = 0; k < top; k++) {
    const Y0 = c.Y(t.y[k + 1] - t.slab),
      Y1 = c.Y(t.y[k]);
    const h = Y1 - Y0;
    // the back wall
    g.fillStyle = tilePattern(g, tile(look, heart ? 'membrane' : k % 2 ? 'corrugated' : 'plate', -1.5, BACK), c.ax + k * 9, c.ay);
    g.fillRect(L, Y0, R - L, h);
    const n = 5,
      w = (R - L) / n;
    let last = '';
    const doors = t.bays[k];
    // the bays between the doors look out over the city or are lived in, turn about
    let open = k % 2 === 0;
    for (let i = 0; i < n; i++) {
      const a = Math.round(L + i * w) + Math.round(uc * 0.14),
        b = Math.round(L + (i + 1) * w) - Math.round(uc * 0.14);
      if (doors.includes(i)) {
        const x = c.X(t.x0 + ((t.x1 - t.x0) / n) * i + DOOR.at),
          w2 = Math.round((uc * DOOR.w) / 2);
        door(c, x, Y1, heart, look.signs[(k + t.seed + i) % look.signs.length]);
        lived(c, r, x + w2 + Math.round(uc * 0.2), b, Y0 + Math.round(uc * 0.46), Y1, t.seed * 31 + k * 7 + i, '', r() < 0.7 ? 'blade' : 'rooms');
        last = 'blade';
      } else if (open) window_(c, r, a, b, Y0 + Math.round(uc * 0.5), Y1 - Math.round(uc * 0.62), heart);
      else last = lived(c, r, a, b, Y0 + Math.round(uc * 0.46), Y1, t.seed * 31 + k * 7 + i, last);
      if (!doors.includes(i)) open = !open;
      if (i) column(c, Math.round(L + i * w), Y0, Y1, heart);
    }
    // the ceiling's shadow, the skirting and the pipes under the deck above
    fadeFill(g, look.abyss, [[0, 0.75], [0.35, 0.2], [1, 0]], L, Y0, R - L, Math.round(h * 0.5), 5);
    rect(g, mix(look.trim[0], look.abyss, 0.45), L, Y1 - 4, R - L, 4);
    rect(g, mix(look.trim[1], look.abyss, 0.5), L, Y1 - 4, R - L, 1);
    const py = Y0 + Math.round(uc * 0.13);
    rect(g, mix(look.trim[0], look.abyss, 0.1), L, py, R - L, 4);
    rect(g, mix(look.trim[1], look.abyss, 0.2), L, py, R - L, 1);
    for (let x = L + 9; x < R; x += Math.round(uc * 0.9)) rect(g, look.trim[1], x, py - 1, 2, 6);
    // lamps on cables, one colour a floor
    const warm = k % 2 ? look.rooms[1] : look.rooms[0];
    for (let i = 0; i < 4; i++) {
      const x = Math.round(L + (i + 0.5 + 0.2 * (r() - 0.5)) * ((R - L) / 4)),
        y = Y0 + Math.round(uc * (0.42 + 0.12 * r()));
      line(g, look.trim[0], x, Y0, x, y - 3);
      rect(g, look.trim[1], x - 5, y - 2, 11, 2);
      rect(g, look.trim[0], x - 3, y - 4, 7, 2);
      rect(g, warm, x - 4, y, 9, 2);
      rect(g, mix(warm, '#ffffff', 0.6), x - 2, y, 5, 1);
      lightAt(c, x, y + uc * 0.35, 2.3, warm, 0.5, 'lamp');
    }
  }
  roof(c, t, r);
}

/** Catwalks: lift shafts of wire mesh from the street to the top one, cables, hung signs and strings of bulbs, and
 *  between them nothing but the city. */
function catwalks(c: Ctx, t: Tower) {
  const { g, look, uc } = c;
  const r = seeded(t);
  const heart = look.key === 'cathedral';
  const L = c.X(t.x0),
    R = c.X(t.x1),
    top = t.y.length - 1,
    head = c.Y(t.y[top]) - Math.round(uc * 1.7);
  const steel = mix(look.stone[3], look.abyss, 0.3),
    dim = mix(look.trim[1], look.abyss, 0.25);
  // the stays, from the pylons' heads down to the decks
  for (let k = 1; k <= top; k++)
    for (const q of [0.22, 0.44]) {
      const y = c.Y(t.y[k] - t.slab);
      line(g, look.trim[0], L, head, L + (R - L) * q, y, 2);
      line(g, look.trim[0], R, head, R - (R - L) * q, y, 2);
    }
  // the lift shafts
  const bw = (t.x1 - t.x0) / 5,
    hw = Math.round(uc * (DOOR.w / 2 + 0.24));
  for (const i of new Set(t.bays.flat())) {
    const x = c.X(t.x0 + bw * i + DOOR.at),
      last = t.bays.reduce((b, l, k) => (l.includes(i) ? k : b), 0);
    const y0 = c.Y(t.y[last]) - (last < top ? Math.round(uc * (DOOR.h + 0.35)) : 0),
      y1 = c.Y(t.y[0]);
    g.fillStyle = rgba(look.abyss, 0.62);
    g.fillRect(x - hw, y0, hw * 2, y1 - y0);
    const cell = Math.round(uc * 0.5);
    for (let y = y1; y > y0; y -= cell) {
      const h = Math.min(cell, y - y0);
      line(g, dim, x - hw, y, x + hw, y - h, 1);
      line(g, dim, x + hw, y, x - hw, y - h, 1);
      rect(g, look.trim[1], x - hw, y - 1, hw * 2, 1);
    }
    for (const o of [-1, 1]) {
      rect(g, steel, x + o * hw - 2, y0, 4, y1 - y0);
      rect(g, look.trim[2], x + o * hw - 2, y0, 1, y1 - y0);
      rect(g, look.trim[0], x + o * Math.round(uc * 0.12), y0, 1, y1 - y0);
    }
    // its winding gear, or the car on its way between two floors
    if (last < top) {
      rect(g, steel, x - hw - 4, y0 - Math.round(uc * 0.3), hw * 2 + 8, Math.round(uc * 0.3));
      rect(g, look.trim[3], x - hw - 4, y0 - Math.round(uc * 0.3), hw * 2 + 8, 1);
      disc(g, look.trim[1], x, y0 - Math.round(uc * 0.3), Math.round(uc * 0.2));
    }
    const cy = c.Y(t.y[Math.floor(r() * top)] + 2.35),
      warm = look.rooms[0];
    rect(g, look.trim[0], x - hw + 5, cy, hw * 2 - 10, Math.round(uc * 0.95));
    rect(g, mix(warm, look.abyss, 0.25), x - hw + 8, cy + 4, hw * 2 - 16, Math.round(uc * 0.55));
    rect(g, warm, x - hw + 8, cy + 4, hw * 2 - 16, 2);
    lightAt(c, x, cy + uc * 0.3, 1.2, warm, 0.55, 'lamp');
  }
  for (let k = 0; k < top; k++) {
    const Y0 = c.Y(t.y[k + 1] - t.slab),
      Y1 = c.Y(t.y[k]);
    // the rail along the back
    const ry = Y1 - Math.round(uc * 0.62);
    for (let x = L + 4; x < R; x += Math.round(uc * 0.7)) rect(g, steel, x, ry, 2, Y1 - ry);
    rect(g, look.trim[1], L, ry, R - L, 2);
    rect(g, look.trim[2], L, ry, R - L, 1);
    rect(g, steel, L, ry + Math.round(uc * 0.3), R - L, 1);
    // bulbs on a slack wire under the deck above
    const warm = k % 2 ? look.rooms[1] : look.rooms[0],
      col = look.signs[(k + t.seed) % look.signs.length];
    const spans = 4,
      sw = (R - L) / spans;
    for (let i = 0; i < spans; i++) {
      let px = L + i * sw,
        py = Y0 + 2;
      const n = 6;
      for (let j = 1; j <= n; j++) {
        const q = j / n,
          x = L + (i + q) * sw,
          y = Y0 + 2 + Math.sin(q * Math.PI) * uc * 0.34;
        line(g, look.trim[0], px, py, x, y);
        if (j < n) {
          const b = (i + j) % 3 ? warm : col;
          rect(g, b, Math.round(x) - 1, Math.round(y) + 1, 3, 4);
          rect(g, mix(b, '#ffffff', 0.6), Math.round(x), Math.round(y) + 2, 1, 2);
        }
        [px, py] = [x, y];
      }
      lightAt(c, L + (i + 0.5) * sw, Y0 + uc * 0.5, 1.9, warm, 0.45, 'lamp');
    }
    // a sign or a screen slung in the middle bay
    const [a, b] = [look.signs[Math.floor(r() * look.signs.length)], look.signs[Math.floor(r() * look.signs.length)]];
    const w = Math.round(uc * (1.5 + 0.5 * r())),
      h = Math.round(uc * 0.62),
      x = Math.round(c.X(t.x0 + bw * 2.5 + 0.35) - w / 2),
      y = Y0 + Math.round(uc * (0.5 + 0.25 * r()));
    for (const o of [0.15, 0.85]) rect(g, look.trim[1], Math.round(x + w * o), Y0, 1, y - Y0);
    if (r() < 0.4 && !heart) screen(g, look, x, y, w, Math.round(uc * 0.95), a, b, t.seed * 5 + k);
    else sign(g, look, x, y, w, h, a, b === a ? look.signs[0] : b, r() < 0.5 ? 'tube' : 'panel', t.seed * 5 + k);
    lightAt(c, x + w / 2, y + h / 2, 2, a, 0.65, 'lamp', [w, h]);
    for (const i of t.bays[k]) door(c, c.X(t.x0 + bw * i + DOOR.at), Y1, heart, look.signs[(k + t.seed + i) % look.signs.length]);
  }
  roof(c, t, r);
}

/** A pylon the catwalks hang from: a lattice mast with a lamp on its head. */
function pylon(c: Ctx, x: number, y0: number, y1: number, k: number) {
  const { g, look, uc } = c;
  const w = Math.round(uc * 0.5),
    a = Math.round(x - w / 2),
    steel = mix(look.stone[3], look.trim[1], 0.35);
  const cell = Math.round(uc * 0.62);
  for (let y = y1; y > y0; y -= cell) {
    const h = Math.min(cell, y - y0);
    line(g, look.trim[1], a, y, a + w, y - h, 2);
    line(g, look.trim[0], a + w, y, a, y - h, 2);
    rect(g, steel, a, y - 2, w, 2);
  }
  for (const s of [a - 2, a + w - 2]) {
    rect(g, steel, s, y0, 5, y1 - y0);
    rect(g, look.trim[3], s, y0, 1, y1 - y0);
    rect(g, look.abyss, s + 4, y0, 1, y1 - y0);
  }
  rect(g, steel, a - 5, y1 - 6, w + 10, 6);
  rect(g, steel, a - 4, y0 - 3, w + 8, 4);
  const lamp = look.signs[k % look.signs.length];
  rect(g, lamp, a + w / 2 - 2, y0 - 8, 5, 5);
  rect(g, mix(lamp, '#ffffff', 0.6), a + w / 2 - 1, y0 - 7, 2, 2);
  lightAt(c, x, y0 - 6, 1.6, lamp, 0.85, 'torch');
}

/** A catwalk: grating on a truss you can see through, a tube of neon along its lower edge. */
function grating(c: Ctx, a: number, b: number, y: number, S: number, col: string) {
  const { g, look, uc } = c;
  const w = b - a;
  if (w < 3) return;
  const steel = mix(look.stone[3], look.trim[1], 0.35);
  rect(g, steel, a, y, w, 5);
  rect(g, look.trim[3], a, y, w, 1);
  for (let x = a + 1; x < b - 2; x += 4) rect(g, look.abyss, x, y + 2, 2, 2);
  const cell = Math.round(uc * 0.36);
  for (let x = a; x < b - 2; x += cell) {
    const e = Math.min(b, x + cell);
    line(g, look.trim[1], x, y + 5, e, y + S - 2);
    line(g, look.trim[0], x, y + S - 2, e, y + 5);
    rect(g, steel, x, y + 5, 2, S - 6);
  }
  rect(g, steel, a, y + S - 3, w, 3);
  rect(g, col, a + 3, y + S, w - 6, 2);
  rect(g, mix(col, '#ffffff', 0.45), a + 5, y + S, w - 10, 1);
  for (let x = a + uc; x < b; x += uc * 2.4) lightAt(c, x, y + S + 3, 1.4, col, 0.4, 'lamp');
}

function window_(c: Ctx, r: Rng, a: number, b: number, y0: number, y1: number, heart: boolean) {
  const { g, look, uc } = c;
  const w = b - a,
    h = y1 - y0;
  const frame = mix(look.trim[0], look.abyss, 0.15),
    lit = mix(look.trim[1], look.abyss, 0.1);
  rect(g, frame, a - 3, y0 - 3, w + 6, h + 6);
  rect(g, lit, a - 3, y0 - 3, w + 6, 1);
  if (heart) {
    // an arch grown in the wall
    g.save();
    g.globalCompositeOperation = 'destination-out';
    archR(g, '#000', a, y1, w, h);
    g.restore();
  } else {
    g.clearRect(a, y0, w, h);
    // the glass: a breath of the street's haze, a reflection, broken panes
    g.fillStyle = rgba(look.fog, 0.16);
    g.fillRect(a, y0, w, h);
  }
  const cols = Math.max(2, Math.round(w / (uc * 0.72))),
    rows = 2;
  for (let i = 1; i < cols; i++) {
    const x = Math.round(a + (w * i) / cols);
    rect(g, frame, x - 1, y0, 3, h);
    rect(g, lit, x - 1, y0, 1, h);
  }
  for (let j = 1; j < rows; j++) {
    const y = Math.round(y0 + (h * j * 0.42) / 1);
    rect(g, frame, a, y - 1, w, 3);
    rect(g, lit, a, y - 1, w, 1);
  }
  if (!heart) {
    g.save();
    g.beginPath();
    g.rect(a, y0, w, h);
    g.clip();
    g.fillStyle = rgba(mix(look.fog, '#ffffff', 0.4), 0.09);
    const s = Math.round(w * (0.1 + 0.5 * r()));
    g.beginPath();
    g.moveTo(a + s, y0);
    g.lineTo(a + s + w * 0.22, y0);
    g.lineTo(a + s + w * 0.22 - h * 0.5, y1);
    g.lineTo(a + s - h * 0.5, y1);
    g.fill();
    g.restore();
  }
  // the sill
  rect(g, look.trim[1], a - 4, y1 + 2, w + 8, 2);
  rect(g, look.trim[2], a - 4, y1 + 2, w + 8, 1);
  rect(g, look.abyss, a - 4, y1 + 4, w + 8, 2);
}

/** A bay somebody lives, sells or works in. Returns what it was, so two alike never stand next to each other. */
function lived(c: Ctx, r: Rng, a: number, b: number, y0: number, floor: number, seed: number, last: string, only?: 'blade' | 'rooms'): string {
  const { g, look, uc } = c;
  const w = b - a;
  const k = Math.floor(r() * look.signs.length),
    col = look.signs[k],
    col2 = look.signs[(k + 1 + Math.floor(r() * (look.signs.length - 1))) % look.signs.length];
  let kind = look.key === 'cathedral' ? (r() < 0.5 ? 'blade' : 'shrine') : pickFacade(look.key, r());
  if (kind === last || kind === 'bare') kind = r() < 0.5 ? 'blade' : 'rooms';
  if (only) kind = only;
  const mid = (a + b) / 2;
  switch (kind) {
    case 'shop': {
      const sw = Math.min(w, Math.round(uc * 1.9)),
        x = Math.round(mid - sw / 2),
        y = floor - Math.round(uc * 1.35);
      shop(g, look, x, y, sw, uc, col, col2, seed);
      lightAt(c, mid, y + uc * 0.6, 1.7, look.rooms[0], 0.6, 'window');
      break;
    }
    case 'bay': {
      const h = Math.round(uc * 1.5),
        bw = Math.min(w, Math.round(uc * 1.8)),
        x = Math.round(mid - bw / 2);
      bay(g, look, x, floor - h - 3, bw, h, col, seed);
      lightAt(c, mid, floor - h / 2, 2, col, 0.6, 'window');
      break;
    }
    case 'grate': {
      const h = Math.round(uc * 0.8),
        gw = Math.min(w, Math.round(uc * 1.4)),
        x = Math.round(mid - gw / 2),
        y = floor - Math.round(uc * 1.7);
      grate(g, look, x, y, gw, h, seed);
      lightAt(c, mid, y + h * 0.7, 1.9, look.hot?.[1] ?? col, 0.7, 'window');
      break;
    }
    case 'sets': {
      const h = Math.round(uc * 1.6),
        sw = Math.min(w, Math.round(uc * 1.7)),
        x = Math.round(mid - sw / 2);
      const lit = sets(g, look, x, floor - h - 4, sw, h, uc, seed);
      lightAt(c, mid, floor - h * 0.6, 1.8, lit, 0.55, 'lamp');
      break;
    }
    case 'screen': {
      const sw = Math.min(w, Math.round(uc * 1.7)),
        h = Math.round(sw * 0.62),
        x = Math.round(mid - sw / 2),
        y = y0 + Math.round(uc * 0.35);
      screen(g, look, x, y, sw, h, col, col2, seed);
      lightAt(c, mid, y + h / 2, 1.8, col, 0.6, 'lamp');
      rooms(g, look, a, y + h + Math.round(uc * 0.3), w, Math.round(uc * 0.34), uc, seed + 3, 0.25);
      break;
    }
    case 'shrine': {
      // the Heart: a lit niche with a skull in it
      const nw = Math.round(uc * 0.9),
        nh = Math.round(uc * 1.5),
        x = Math.round(mid - nw / 2),
        y = floor - nh - Math.round(uc * 0.4);
      archR(g, look.trim[0], x - 3, y + nh + 3, nw + 6, nh + 6);
      archR(g, mix(col, look.abyss, 0.45), x, y + nh, nw, nh);
      archR(g, mix(col, look.abyss, 0.2), x + 4, y + nh, nw - 8, nh - 7);
      disc(g, look.bone[2], mid, y + nh * 0.55, nw * 0.24);
      rect(g, look.bone[2], mid - nw * 0.13, y + nh * 0.62, nw * 0.26, nh * 0.14);
      rect(g, look.abyss, mid - nw * 0.14, y + nh * 0.52, 3, 3);
      rect(g, look.abyss, mid + nw * 0.06, y + nh * 0.52, 3, 3);
      lightAt(c, mid, y + nh * 0.5, 1.7, col, 0.6, 'window');
      break;
    }
    case 'blade':
    case 'sign': {
      const sw = Math.max(11, Math.round(uc * 0.46)),
        h = Math.round(uc * 1.75),
        x = Math.round(mid - sw / 2),
        y = y0 + Math.round(uc * 0.12);
      rect(g, look.trim[0], x + sw / 2 - 1, y - Math.round(uc * 0.3), 2, Math.round(uc * 0.3));
      sign(g, look, x, y, sw, h, col, col2, r() < 0.5 ? 'panel' : r() < 0.5 ? 'duo' : 'tube', seed);
      lightAt(c, mid, y + h / 2, 1.9, col, 0.62, 'lamp', [sw, h]);
      if (w > uc * 1.7) rooms(g, look, a, floor - Math.round(uc * 1.15), Math.round(w * 0.32), Math.round(uc * 0.75), uc, seed + 1, 0.2);
      break;
    }
    default: {
      const h = Math.round(uc * 1.55),
        y = floor - h - Math.round(uc * 0.5);
      rect(g, mix(look.stone[1], look.abyss, 0.4), a, y - 3, w, h + 4);
      rooms(g, look, a + 3, y, w - 6, h, uc, seed, 0.1, 0.7);
      lightAt(c, mid, y + h / 2, 1.7, look.rooms[0], 0.42, 'window');
    }
  }
  return kind;
}

/** A door's box on the canvas, from its middle on the floor. */
const doorBox = (x: number, floor: number, u: number) => {
  const w = Math.round((u * DOOR.w) / 2) * 2,
    h = Math.round(u * DOOR.h);
  return { x: Math.round(x) - w / 2, y: Math.round(floor) - h, w, h };
};

/** A lift door, shut: two leaves in a heavy frame, a lamp over it. (`drawDoors` opens it.) */
function door(c: Ctx, x: number, floor: number, heart: boolean, col: string) {
  const { g, look, uc } = c;
  const d = doorBox(x, floor, uc);
  const steel = mix(look.stone[3], look.abyss, 0.25);
  rect(g, look.trim[0], d.x - 5, d.y - 5, d.w + 10, d.h + 5);
  rect(g, look.trim[2], d.x - 5, d.y - 5, d.w + 10, 1);
  rect(g, look.trim[1], d.x - 5, d.y - 4, 1, d.h + 4);
  rect(g, look.abyss, d.x - 1, d.y - 1, d.w + 2, d.h + 1);
  if (heart) {
    g.save();
    g.beginPath();
    g.rect(d.x, d.y, d.w, d.h);
    g.clip();
    g.fillStyle = tilePattern(g, tile(look, 'membrane', 0, 0.3), c.ax, c.ay);
    g.fillRect(d.x, d.y, d.w, d.h);
    g.restore();
  } else
    for (const s of [0, 1]) {
      const lx = d.x + (s * d.w) / 2 + s,
        lw = d.w / 2 - 1;
      rect(g, steel, lx, d.y, lw, d.h);
      rect(g, mix(steel, look.trim[2], 0.5), lx, d.y, 1, d.h);
      // pressed panels, a stripe of the floor's colour across both leaves
      for (let y = d.y + 5; y < d.y + d.h - 8; y += Math.round(uc * 0.42)) {
        rect(g, mix(steel, look.abyss, 0.5), lx + 3, y, lw - 6, Math.round(uc * 0.3));
        rect(g, mix(steel, look.trim[2], 0.3), lx + 3, y + Math.round(uc * 0.3), lw - 6, 1);
      }
      rect(g, mix(col, look.abyss, 0.35), lx, d.y + Math.round(d.h * 0.42), lw, 3);
    }
  rect(g, look.abyss, d.x + d.w / 2 - 1, d.y, 2, d.h);
  // the lamp over it, and the call plate beside it
  rect(g, look.trim[1], d.x + d.w / 2 - 7, d.y - 10, 14, 4);
  rect(g, col, d.x + d.w / 2 - 5, d.y - 9, 10, 2);
  rect(g, look.trim[1], d.x + d.w + 7, d.y + Math.round(d.h * 0.45), 4, 7);
  rect(g, col, d.x + d.w + 8, d.y + Math.round(d.h * 0.45) + 1, 2, 2);
  lightAt(c, x, d.y - 6, 1.1, col, 0.5, 'lamp');
}

/** The doors standing open (stage px, over the painted level and under the bodies): light behind the leaves, and its
 *  spill on the deck. */
export function drawDoors(g: CanvasRenderingContext2D, doors: readonly Door[], u: number, toScreen: (x: number, y: number) => [number, number], look: Look) {
  for (const o of doors) {
    if (o.open <= 0.02) continue;
    const [sx, sy] = toScreen(o.x, o.y);
    const d = doorBox(sx, sy, u);
    const w = Math.max(2, Math.round((d.w * o.open) / 2) * 2),
      x = Math.round(sx) - w / 2;
    const warm = look.rooms[0],
      hot = mix(warm, '#ffffff', 0.62);
    rect(g, warm, x, d.y, w, d.h);
    rect(g, hot, x + 2, d.y + 3, w - 4, Math.round(d.h * 0.7));
    // the car's back wall: two dark rails
    rect(g, mix(warm, look.abyss, 0.45), x, d.y + Math.round(d.h * 0.55), w, 2);
    rect(g, mix(warm, look.abyss, 0.6), x, d.y, 1, d.h);
    rect(g, mix(warm, look.abyss, 0.6), x + w - 1, d.y, 1, d.h);
    g.fillStyle = rgba(warm, 0.3 * o.open);
    for (let i = 0; i < 4; i++) g.fillRect(x - 3 - i * 4, Math.round(sy) + i, w + 6 + i * 8, 1);
    g.fillStyle = rgba(hot, 0.16 * o.open);
    g.fillRect(d.x - 5, d.y - 5, d.w + 10, d.h + 5);
  }
}

function column(c: Ctx, x: number, y0: number, y1: number, heart: boolean) {
  const { g, look, uc } = c;
  const w = Math.max(5, Math.round(uc * 0.2)),
    a = x - Math.round(w / 2);
  if (heart) {
    g.save();
    g.beginPath();
    g.rect(a - 2, y0, w + 4, y1 - y0);
    g.clip();
    g.fillStyle = tilePattern(g, tile(look, 'vertebrae', -0.5, 0.4), c.ax, c.ay);
    g.fillRect(a - 2, y0, w + 4, y1 - y0);
    g.restore();
    return;
  }
  // a rivetted I-beam with a haunch under the deck
  rect(g, look.stone[2], a, y0, w, y1 - y0);
  rect(g, look.stone[4], a, y0, 1, y1 - y0);
  rect(g, look.abyss, a + w - 1, y0, 1, y1 - y0);
  poly(g, look.stone[2], [a - uc * 0.22, y0, a + w + uc * 0.22, y0, a + w, y0 + uc * 0.26, a, y0 + uc * 0.26]);
  for (let y = y0 + 8; y < y1; y += 12) rect(g, look.trim[1], a + 2, y, 1, 1);
  rect(g, look.stone[3], a - 2, y1 - 5, w + 4, 5);
}

/** The roof he leaps from: a rail, a tank, masts, and the tower's board in neon over it all. */
function roof(c: Ctx, t: Tower, r: Rng) {
  const { g, look, uc } = c;
  const top = t.y.length - 1;
  const y = c.Y(t.y[top]),
    L = c.X(t.x0),
    R = c.X(t.x1);
  const steel = mix(look.trim[0], look.abyss, 0.1),
    edge = mix(look.trim[1], look.abyss, 0.1);
  // the board on its frame, over the middle of the roof
  const bw = Math.round(uc * (3.4 + 1.4 * r())),
    bh = Math.round(uc * 0.74),
    bx = Math.round(L + (R - L) * (0.2 + 0.1 * r())),
    by = y - Math.round(uc * 3.05);
  for (let x = bx + 6; x < bx + bw; x += Math.round(uc * 1.15)) {
    rect(g, steel, x, by, 3, y - by);
    rect(g, edge, x, by, 1, y - by);
    line(g, steel, x + 1, y, x + Math.round(uc * 0.7), by + bh, 1);
  }
  rect(g, steel, bx, by + bh + 3, bw, 2);
  const [col, col2] = [look.signs[Math.floor(r() * look.signs.length)], look.signs[Math.floor(r() * look.signs.length)]];
  const kind = BOARD[look.key];
  if (kind === 'screen') screen(g, look, bx, by, bw, bh, col, col2, t.seed);
  else sign(g, look, bx, by, bw, bh, col, col2 === col ? look.signs[0] : col2, kind, t.seed);
  for (const f of [0.2, 0.5, 0.8]) lightAt(c, bx + bw * f, by + bh / 2, 2.2, col, 0.62, 'lamp', f === 0.5 ? [bw, bh] : undefined);
  // the stairhead: a hut with the roof's door in it, a water tank on top, and masts with their lamps
  for (const d of t.doors[top]) {
    const x = c.X(d),
      hw = Math.round(uc * 0.95),
      hh = Math.round(uc * 2.35);
    g.fillStyle = tilePattern(g, tile(look, look.key === 'cathedral' ? 'membrane' : 'corrugated', -1, 0.45), c.ax, c.ay);
    g.fillRect(x - hw, y - hh, hw * 2, hh);
    rect(g, look.trim[2], x - hw - 3, y - hh - 3, hw * 2 + 6, 1);
    rect(g, look.trim[1], x - hw - 3, y - hh - 2, hw * 2 + 6, 3);
    rect(g, edge, x - hw, y - hh, 1, hh);
    rect(g, look.abyss, x + hw - 1, y - hh, 1, hh);
    door(c, x, y, look.key === 'cathedral', look.signs[(t.seed + 1) % look.signs.length]);
    const tw = Math.round(uc * 1.05),
      th = Math.round(uc * 0.85),
      tx = Math.round(x - tw * 0.3),
      ty = y - hh - Math.round(uc * 0.3) - th;
    for (const lx of [tx + 3, tx + tw - 5]) rect(g, steel, lx, ty + th, 2, y - hh - ty - th);
    rect(g, look.wood[1], tx, ty, tw, th);
    for (let q = tx; q < tx + tw; q += 4) rect(g, look.wood[0], q, ty, 1, th);
    rect(g, look.wood[2], tx, ty, 1, th);
    poly(g, steel, [tx - 2, ty, tx + tw / 2, ty - uc * 0.3, tx + tw + 2, ty]);
  }
  for (const f of [0.08, 0.72]) {
    const mx = Math.round(L + (R - L) * f),
      mh = Math.round(uc * (1.9 + r()));
    rect(g, steel, mx, y - mh, 2, mh);
    for (let i = 1; i < 4; i++) line(g, steel, mx - 5 + i, y - mh + i * 6, mx + 6 - i, y - mh + i * 6);
    const lamp = look.signs[1];
    rect(g, lamp, mx - 1, y - mh - 3, 4, 3);
    rect(g, mix(lamp, '#ffffff', 0.6), mx, y - mh - 2, 2, 1);
    lightAt(c, mx, y - mh, 1, lamp, 0.7, 'torch');
  }
  // the rail along the back, open where he leaves
  const ry = y - Math.round(uc * 0.62),
    rw = R - L - Math.round(uc * (t.down ? SHAFT : 0.8));
  rect(g, edge, L, ry, rw, 2);
  rect(g, steel, L, ry + Math.round(uc * 0.28), rw, 1);
  for (let x = L; x < L + rw; x += Math.round(uc * 0.7)) rect(g, steel, x, ry, 2, y - ry);
}

/** What his cord catches: a crane's block over the roof's edge, or a pulley slung in the head of a shaft. */
function hoist(c: Ctx, t: Tower, q: { x: number; y: number }) {
  const { g, look, uc } = c;
  const x = c.X(q.x),
    y = c.Y(q.y);
  const col = look.signs[t.seed % look.signs.length];
  // (the floor he is hauled onto, and whether there is a deck over it to hang the pulley from)
  const k = t.y.reduce((b, f, i) => (f < q.y && f > t.y[b] ? i : b), 0),
    under = k + 1 < t.y.length;
  if (under) rect(g, look.trim[1], x - 1, c.Y(t.y[k + 1] - t.slab), 3, y - c.Y(t.y[k + 1] - t.slab));
  else {
    // the crane stands back from the edge, its jib reaching out over it
    const dir = q.x < (t.x0 + t.x1) / 2 ? 1 : -1,
      foot = c.Y(t.y[k]),
      post = x + dir * Math.round(uc * 0.95),
      jib = y - Math.round(uc * 0.34);
    const mw = Math.round(uc * 0.3),
      steel = mix(look.stone[3], look.trim[1], 0.5);
    for (let yy = jib + 4; yy < foot - 6; yy += Math.round(uc * 0.3)) {
      line(g, look.trim[1], post, yy, post + dir * mw, yy + Math.round(uc * 0.3), 1.5);
      rect(g, look.trim[1], Math.min(post, post + dir * mw), yy, mw, 1);
    }
    for (const o of [0, mw]) {
      rect(g, steel, post + dir * o - 2, jib, 4, foot - jib);
      rect(g, look.trim[3], post + dir * o - 2, jib, 1, foot - jib);
    }
    rect(g, steel, Math.min(post, post + dir * mw) - 6, foot - 5, mw + 12, 5);
    const tip = x - dir * Math.round(uc * 0.5),
      tail = post + dir * Math.round(uc * 0.8);
    const jx = Math.min(tip, tail),
      jw = Math.abs(tail - tip);
    rect(g, look.abyss, jx, jib - 4, jw, 9);
    rect(g, steel, jx, jib - 4, jw, 7);
    rect(g, look.trim[3], jx, jib - 4, jw, 1);
    for (let q = jx + 2; q < jx + jw - 6; q += 14) rect(g, '#d9a520', q, jib - 1, 7, 2);
    line(g, look.trim[1], post, jib + Math.round(uc * 0.7), x, jib, 1);
    line(g, look.trim[0], post, jib - Math.round(uc * 0.5), tip, jib - 3);
    line(g, look.trim[0], post, jib - Math.round(uc * 0.5), tail, jib - 3);
    rect(g, steel, post - 1, jib - Math.round(uc * 0.5), 4, Math.round(uc * 0.5));
    rect(g, look.stone[2], tail - (dir > 0 ? 12 : 0), jib + 3, 12, Math.round(uc * 0.4));
    rect(g, look.trim[1], tail - (dir > 0 ? 12 : 0), jib + 3, 12, 1);
    rect(g, look.trim[2], x - 1, jib, 2, y - jib);
  }
  // the block: a lit sheave
  const s = Math.max(4, Math.round(uc * 0.17));
  disc(g, look.trim[0], x, y, s + 1);
  disc(g, look.trim[2], x, y, s);
  disc(g, col, x, y, s - 2);
  disc(g, mix(col, '#ffffff', 0.65), x, y, Math.max(1, s - 4));
  lightAt(c, x, y, 1.5, col, 0.8, 'lamp');
}

/** The shaft he is hauled up: guide rails and a slack cable, hazard paint on the deck's edge. */
function shaft(c: Ctx, ex: number, dir: 1 | -1, y0: number, y1: number) {
  const { g, look, uc } = c;
  const a = c.Y(y0),
    b = c.Y(y1);
  for (const o of [0.16, SHAFT - 0.12]) {
    const x = c.X(ex - dir * o);
    rect(g, look.trim[0], x - 2, b, 4, a - b);
    rect(g, look.trim[2], x - 2, b, 1, a - b);
    for (let y = b + 6; y < a; y += Math.round(uc * 0.3)) rect(g, look.trim[1], x - 3, y, 6, 1);
  }
  for (const o of [0.8, 1.02]) line(g, mix(look.trim[1], look.abyss, 0.3), c.X(ex - dir * o), b - Math.round(uc * 0.4), c.X(ex - dir * (o + 0.06)), a - Math.round(uc * 0.1));
}

/** The edge of a hole broken through a deck: torn plate and bent bars hanging in it. */
function torn(c: Ctx, x: number, dir: 1 | -1, y: number, S: number, seed: number) {
  const { g, look, uc } = c;
  const r = rng(seed);
  for (let i = 0; i < 5; i++) {
    const w = Math.round(uc * (0.12 + 0.34 * r())),
      yy = y + Math.round((S * i) / 5);
    rect(g, i ? look.stone[2] : look.trim[1], dir > 0 ? x : x - w, yy, w, Math.ceil(S / 5));
    if (!i) rect(g, look.trim[3], dir > 0 ? x : x - w, yy, w, 1);
  }
  for (let i = 0; i < 4; i++) {
    const l = uc * (0.3 + 0.35 * r()),
      yy = y + 3 + Math.round((S - 5) * r()),
      mx = x + dir * l * 0.6;
    line(g, look.trim[1], x, yy, mx, yy + 2);
    line(g, look.trim[1], mx, yy + 2, mx + dir * l * 0.3, yy + l * (0.5 + 0.5 * r()));
  }
}

/** The decks, the ways up and the outer walls: over the back wall, under the bodies. */
export function towerFront(c: Ctx, t: Tower) {
  const { g, look, uc } = c;
  const L = c.X(t.x0),
    R = c.X(t.x1),
    W = Math.round(uc * WALL),
    S = Math.round(uc * t.slab);
  const top = t.y.length - 1;
  for (let k = 0; k < top; k++) {
    const [ex, dir] = endOf(t, k);
    if (t.climb[k] === 'stairs') stairs(c, ex, dir, t.y[k], t.y[k + 1], t.slab);
  }
  for (let k = 1; k <= top; k++) {
    const [ex, dir] = endOf(t, k - 1); // (its way up comes through at this end)
    const y = c.Y(t.y[k]);
    const way = t.climb[k - 1],
      open = OPEN[way];
    const a = dir > 0 ? L : c.X(ex + open),
      b = dir > 0 ? c.X(ex - open) : R;
    if (t.open) grating(c, a, b, y, S, look.signs[(k + t.seed) % look.signs.length]);
    else deck(c, a, b, y, S, look.signs[(k + t.seed) % look.signs.length], k === top);
    if (way === 'hook') {
      shaft(c, ex, dir, t.y[k - 1], t.y[k]);
      const p = dir > 0 ? b : a;
      for (let i = 0; i < 5; i++) rect(g, i % 2 ? look.abyss : look.trim[3], p + (dir > 0 ? -(i + 1) * 5 : i * 5), y + 1, 5, 3);
    } else if (way === 'drop') torn(c, dir > 0 ? b : a, dir, y, S, t.seed * 13 + k);
    else if (way === 'ladder') {
      // the hatch: a grating he comes up through
      const h0 = dir > 0 ? b : L,
        h1 = dir > 0 ? R : a;
      rect(g, look.trim[2], h0, y, h1 - h0, 1);
      rect(g, look.trim[1], h0, y + 1, h1 - h0, 2);
      for (let x = h0; x < h1; x += 5) rect(g, look.trim[0], x, y + 3, 2, 3);
      ladder(c, c.X(ex - dir * 0.34), c.Y(t.y[k - 1]), y - Math.round(uc * 0.7));
    } else {
      // the landing at the wall
      const l0 = dir > 0 ? c.X(ex - LANDING) : L,
        l1 = dir > 0 ? R : c.X(ex + LANDING);
      deck(c, l0, l1, y, Math.round(S * 0.7), look.signs[(k + t.seed) % look.signs.length], false);
    }
  }
  // outer walls: the way in on the left, the ways up at the ends, open sky over the roof
  const roofY = c.Y(t.y[top]),
    foot = c.Y(t.y[0]);
  const door = Math.round(uc * 2.5);
  if (t.open) {
    pylon(c, L, roofY - Math.round(uc * 1.7), c.Y(t.down ? Math.min(t.yL, t.y[0]) : t.y[0]), t.seed);
    pylon(c, R, roofY - Math.round(uc * 1.7), foot, t.seed + 1);
    for (const q of t.hooks) hoist(c, t, q);
    return;
  }
  if (t.down) {
    wall(c, L - W, W, roofY + 2, Math.max(foot, c.Y(t.yL)));
    wall(c, R, W, roofY - Math.round(uc * 0.35), foot - door);
  } else {
    wall(c, L - W, W, roofY - Math.round(uc * 0.35), foot - door);
    wall(c, R, W, roofY + 2, Math.max(foot, roofY + 2));
  }
  // the lintel over the way in (or out), with the tower's name on a blade above it
  const at = t.down ? R - 6 : L - W - 4;
  rect(g, look.trim[1], at, foot - door, W + 10, 4);
  rect(g, look.trim[2], at, foot - door, W + 10, 1);
  for (const q of t.hooks) hoist(c, t, q);
  const r = rng(t.seed * 53 + 3);
  const col = look.signs[Math.floor(r() * look.signs.length)],
    col2 = look.signs[Math.floor(r() * look.signs.length)];
  const sw = Math.round(uc * 0.62),
    sh = Math.round(uc * 2.5),
    sx = t.down ? R + W + 5 : L - W - sw - 5,
    sy = foot - door - sh - Math.round(uc * 0.1);
  for (const yy of [sy + 8, sy + sh - 10]) rect(g, look.trim[0], t.down ? sx - 6 : sx + sw, yy, 6, 2);
  sign(g, look, sx, sy, sw, sh, col, col2, r() < 0.5 ? 'panel' : 'duo', t.seed * 3);
  lightAt(c, sx + sw / 2, sy + sh / 2, 2.6, col, 0.7, 'lamp', [sw, sh]);
}

/** A steel deck: a bright lip he lands on, a strip of neon under it, its edge beam. */
function deck(c: Ctx, a: number, b: number, y: number, S: number, col: string, roof: boolean) {
  const { g, look, uc } = c;
  const w = b - a;
  if (w < 3) return;
  rect(g, look.stone[2], a, y, w, S);
  rect(g, look.trim[3], a, y, w, 1);
  rect(g, look.trim[1], a, y + 1, w, 2);
  rect(g, look.stone[1], a, y + 3, w, 1);
  rect(g, look.abyss, a, y + S - 1, w, 1);
  for (let x = a + 4; x < b - 3; x += Math.round(uc * 0.55)) {
    rect(g, look.stone[4], x, y + 5, 1, S - 8);
    rect(g, look.abyss, x + 1, y + 5, 1, S - 8);
  }
  if (!roof || S > 8) {
    // (a tube slung along the edge beam, broken here and there)
    const r = rng(a * 3 + y);
    for (let x = a + 5; x < b - 8; ) {
      const len = Math.min(b - 5 - x, irange(r, Math.round(uc * 0.9), Math.round(uc * 2.4)));
      rect(g, col, x, y + S - 5, len, 2);
      rect(g, mix(col, '#ffffff', 0.5), x + 1, y + S - 5, len - 2, 1);
      if (len > uc) lightAt(c, x + len / 2, y + S, 1.3, col, 0.42, 'lamp');
      x += len + irange(r, 4, Math.round(uc * 0.7));
    }
  }
  // its shadow on the wall behind
  fadeFill(g, look.abyss, [[0, 0.6], [1, 0]], a, y + S, w, Math.round(uc * 0.42), 4);
}

function ladder(c: Ctx, x: number, y0: number, y1: number) {
  const { g, look, uc } = c;
  const w = Math.round(uc * 0.42),
    a = Math.round(x - w / 2);
  for (let y = y0 - 4; y > y1; y -= Math.max(5, Math.round(uc * 0.2))) {
    rect(g, look.trim[1], a, y, w, 2);
    rect(g, look.trim[2], a, y, w, 1);
  }
  for (const s of [a, a + w - 2]) {
    rect(g, look.trim[1], s, y1, 3, y0 - y1);
    rect(g, look.trim[3], s, y1, 1, y0 - y1);
  }
}

/** An open flight from the floor to the landing at the wall. */
function stairs(c: Ctx, ex: number, dir: 1 | -1, y0: number, y1: number, slab: number) {
  const { g, look, uc } = c;
  const xa = ex - dir * (STAIR + LANDING - 0.1),
    xb = ex - dir * (LANDING - 0.1);
  const n = 11;
  const at = (k: number) => [c.X(xa + ((xb - xa) * k) / n), c.Y(y0 + ((y1 - y0) * k) / n)] as const;
  // the stringer, then the treads on it
  const [sx, sy] = at(0),
    [tx, ty] = at(n);
  const d = Math.round(uc * 0.24);
  poly(g, look.stone[1], [sx, sy, tx, ty + 2, tx, ty + 2 + d * 1.5, sx + dir * d * 1.4, sy]);
  line(g, look.trim[1], sx + dir * d * 1.4, sy, tx, ty + 2 + d * 1.5);
  for (let k = 0; k < n; k++) {
    const [ax, ay] = at(k),
      [bx, by] = at(k + 1);
    const x = Math.min(ax, bx) - 1,
      w = Math.abs(bx - ax) + 3;
    rect(g, look.stone[2], x, by, w, ay - by + 2);
    rect(g, look.trim[1], x, by, w, 3);
    rect(g, look.trim[3], x, by, w, 1);
  }
  // the rail behind him
  const h = Math.round(uc * 0.66);
  line(g, look.trim[1], sx, sy - h, tx, ty - h, 2);
  for (let k = 0; k <= n; k += 2) {
    const [px, py] = at(k);
    rect(g, mix(look.trim[0], look.trim[1], 0.4), px, py - h, 1, h);
  }
  void slab;
}

function wall(c: Ctx, x: number, w: number, y0: number, y1: number) {
  const { g, look } = c;
  if (y1 - y0 < 3) return;
  g.fillStyle = tilePattern(g, tile(look, look.key === 'cathedral' ? 'vertebrae' : 'concrete', -0.5, 0.4), c.ax, c.ay);
  g.fillRect(x, y0, w, y1 - y0);
  rect(g, look.stone[5], x, y0, 1, y1 - y0);
  rect(g, look.abyss, x + w - 1, y0, 1, y1 - y0);
  rect(g, look.trim[1], x - 2, y0 - 2, w + 4, 3);
  rect(g, look.trim[3], x - 2, y0 - 2, w + 4, 1);
}
