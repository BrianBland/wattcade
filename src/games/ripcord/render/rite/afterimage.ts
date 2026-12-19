// RIPCORD v3 Rite: the Afterimage (the R-paddle sacrifice). A skyline-scale shadow executioner rises INSIDE the
// parallax (drawn between the far plate and the mid skyline, so the city, the level, the hero and the HUD all stay in
// front of it), raises a sword as long as the sky and delivers one decisive cut that splits every foe on screen.
// The body is authored as flat-keyed vector shapes and baked once into pixel art at the stage's own resolution (hard
// alpha, a shaded material per region, soul-coloured rim light, ink outline, three dissolve levels); the arm, sword
// and its smear are scanline-filled pixel polygons each frame. Per soul, a second plate and a world strike:
//   Blood = a blood moon behind the halo; spikes erupt under every victim and blood rains onto the platforms.
//   Wolf  = a gold moon; a spectral pack bounds along the platforms into every victim.
//   Storm = thunderheads roll in; a bolt finds every victim.
//   Bell  = a giant ghost bell tolls; the ring rattles every hanging bell and chain.
// A Quartet (power ≥ 5) is a size larger and ivory on the dark sky. Timeline from the `shadow` fx: rise 0–0.35 s,
// wind-up to 0.5, the cut at CUT (victims die CUT + up to 0.08 s along the cut), dissolve 1.25–1.75.
import { drawFx } from '../rig/fxAtlas';
import { bake, beam, dith, line, px, releaseCanvas, hasCanvas, shadePoly, type Baked, type Material } from './pix';
import { BellSpell, BloodSpell, StormSpell, WolfSpell, type Scorch, type Spell } from './spells';
import { S, clamp01, ease, easeOut, hash, mix, soulOf, type Ctx, type G } from './ctx';

export const RISE = 0.35,
  CUT = 0.62,
  FADE_AT = 1.25;
/** How long a sacrifice plays (the rite keeps it until then). */
export const FINISHER_S = 1.8;
/** Death time of a victim at world-x offset `dx` (u) from the first one along the cut. */
export const cutDeath = (at: number, rank: number) => at + CUT + Math.min(0.08, rank * 0.012);

const K = { body: '#ff0000', hood: '#00ff00', iron: '#0000ff', eye: '#ffff00', chain: '#ff00ff', fold: '#00ffff', tooth: '#ffffff', moon: '#ff8000', crater: '#8000ff' };
/** Authoring frame of the body: 100 units = the giant's height to the hood's shoulders line ×~1.1; foot at origin. */
const AX0 = -70,
  AX1 = 54,
  AY0 = -122,
  AY1 = 4;

type Look = { body: string; bodyD: string; hood: string; hoodD: string; iron: string; ironD: string; rim: string; hi: string; eye: string; ink: string; blade: string[]; guard: string[] };
function lookFor(soul: string | undefined, quad: boolean): Look {
  const s = soulOf(soul);
  if (quad)
    return {
      body: '#e6dac0',
      bodyD: '#b4a486',
      hood: '#f3ead2',
      hoodD: '#cdbf9f',
      iron: '#c8b89a',
      ironD: '#8a7e68',
      rim: s.c,
      hi: '#ffffff',
      eye: '#150c1f',
      ink: '#2a1d42',
      blade: ['#2a1d42', '#b4a486', '#e8dcc0', '#fff6dc', '#ffffff'],
      guard: ['#2a1d42', s.lo, s.c, s.hi],
    };
  return {
    body: '#1a1130',
    bodyD: '#0f091c',
    hood: '#261a40',
    hoodD: '#1a1130',
    iron: '#130b22',
    ironD: '#0a0614',
    rim: s.c,
    hi: s.hi,
    eye: '#050208',
    ink: '#0a0612',
    blade: ['#0a0612', '#3c3658', '#7d77a0', '#bcb4dc', '#f4f0ff'],
    guard: ['#0a0612', '#5a3c18', '#a8782e', '#f0c870'],
  };
}

/** The giant's height (art px): sized so the halo clears the top HUD band while the hem sinks below the skyline. */
const sizeOf = (ph: number, quad: boolean) => Math.max(40, Math.round(ph * (quad ? 0.8 : 0.74)));

/** Sword angle (radians, screen y down) at sacrifice time a. */
export function giantSword(a: number): number {
  const rest = 2.35,
    raise = 4.05,
    done = 7.0;
  if (a < 0.18) return rest;
  if (a < 0.5) return mix(rest, raise, ease((a - 0.18) / 0.32));
  if (a < CUT) return mix(raise, done, ((a - 0.5) / (CUT - 0.5)) ** 2);
  return done + 0.08 * Math.min(1, (a - CUT) * 3);
}

type Run = { at: number; soul?: string; power: number; quad: boolean; camX0: number; spells: Spell[]; victims: Array<{ id: number; at: number }>; drops: number };

export class Afterimage {
  private plates = new Map<string, Baked[]>();
  private runs: Run[] = [];

  /** A sacrifice fired at `at` (the shadow fx). `victims` die at `cutDeath`. */
  start(at: number, soul: string | undefined, power: number, victims: Array<{ id: number; at: number }>, camX: number, scorch: (s: Scorch) => void) {
    if (this.runs.some((r) => r.at === at)) return;
    const quad = power >= 5;
    const f = { id: Math.round(at * 1000), at, soul: (soul ?? 'Bell') as 'Wolf', power: quad ? 6 : 5 };
    const targets = victims.map((v) => ({ id: v.id, at: v.at, x: 0, y: 0, dead: true }));
    const spells: Spell[] = [];
    if (soul === 'Wolf') spells.push(new WolfSpell({ ...f, at: at + RISE }, targets));
    else if (soul === 'Storm') spells.push(new StormSpell({ ...f, soul: 'Storm', at: at + CUT - 0.05 }, scorch, targets));
    else if (soul === 'Blood') spells.push(new BloodSpell({ ...f, soul: 'Blood', at: at + CUT - 0.1 }, targets));
    else spells.push(new BellSpell({ ...f, soul: 'Bell', at: at + CUT - 0.04 }, targets));
    this.runs.push({ at, soul, power, quad, camX0: camX, spells, victims, drops: 0 });
    if (this.runs.length > 3) this.runs.shift();
  }
  reset() {
    this.runs = [];
  }
  /** Bake the plates a coming sacrifice will need (one per call, so the spin-up spreads the work). */
  warm(c: Ctx, soul: string, quad: boolean) {
    const H = sizeOf(c.ph, quad);
    const key = `body|${H}|${soul}|${quad ? 1 : 0}`;
    if (!this.plates.has(key)) this.body(H, lookFor(soul, quad), soul, quad);
    else this.flavour(H, c.W, soul, quad);
  }
  active(t: number) {
    return this.runs.filter((r) => t >= r.at - 0.05 && t < r.at + FINISHER_S);
  }

  private plate(key: string, w: number, h: number, draw: (g: G) => void, mats: Material[], ink: string | null, cuts: number[] = []): Baked[] | null {
    const hit = this.plates.get(key);
    if (hit) {
      this.plates.delete(key);
      this.plates.set(key, hit);
      return hit;
    }
    if (!hasCanvas()) return null;
    const b = bake(w, h, draw, mats, ink, cuts);
    this.plates.set(key, b);
    while (this.plates.size > 16) {
      const k = this.plates.keys().next().value as string;
      for (const p of this.plates.get(k)!) releaseCanvas(p.c);
      this.plates.delete(k);
    }
    return b;
  }

  /** The body plate (+ dissolve levels) at `H` art px tall. */
  private body(H: number, look: Look, soul: string | undefined, quad: boolean) {
    const k = H / 100;
    const w = Math.round((AX1 - AX0) * k),
      h = Math.round((AY1 - AY0) * k);
    const mats: Material[] = [
      { key: K.body, base: look.body, dark: look.bodyD, rim: look.rim, shadeFrom: 0.35, shadeTo: 0.95 },
      { key: K.hood, base: look.hood, dark: look.hoodD, rim: look.hi, shadeFrom: 0.2, shadeTo: 0.5 },
      { key: K.iron, base: look.iron, dark: look.ironD, rim: look.rim, shadeFrom: 0.1, shadeTo: 0.35 },
      { key: K.eye, base: look.eye, dark: look.eye, rim: null },
      { key: K.chain, base: quad ? '#c84a5c' : '#5c0e22', dark: quad ? '#8a2a3a' : '#36081a', rim: quad ? '#ff8a96' : '#b3203e', shadeFrom: 0, shadeTo: 1 },
      { key: K.fold, base: look.bodyD, dark: look.bodyD, rim: null },
      { key: K.tooth, base: look.iron, dark: look.ironD, rim: look.hi, shadeFrom: 0.2, shadeTo: 0.3 },
    ];
    return this.plate(`body|${H}|${soul}|${quad ? 1 : 0}`, w, h, (g) => drawBody(g, k), mats, look.ink, [0.3, 0.55, 0.8]);
  }

  /** The soul's second plate: a moon (Blood, Wolf), thunderheads (Storm), a ghost bell (Bell). */
  private flavour(H: number, W: number, soul: string | undefined, quad: boolean, swing = 0) {
    const s = soulOf(soul);
    if (soul === 'Blood' || soul === 'Wolf') {
      const d = Math.round(H * (quad ? 0.7 : 0.62));
      const mats: Material[] =
        soul === 'Blood'
          ? [
              { key: K.moon, base: '#c4163c', dark: '#701028', rim: '#ff8a9c', shadeFrom: 0.42, shadeTo: 1 },
              { key: K.crater, base: '#8e1030', dark: '#5c0a22', rim: null, shadeFrom: 0.5, shadeTo: 1 },
            ]
          : [
              { key: K.moon, base: '#ffd576', dark: '#c98a2c', rim: '#fff1ce', shadeFrom: 0.45, shadeTo: 1.05 },
              { key: K.crater, base: '#e8b050', dark: '#b0762a', rim: null, shadeFrom: 0.5, shadeTo: 1 },
            ];
      return this.plate(`moon|${d}|${soul}`, d, d, (g) => drawMoon(g, d), mats, null);
    }
    if (soul === 'Storm') {
      const w = Math.round(W * 1.15),
        h = Math.round(H * 0.42);
      const mats: Material[] = [{ key: K.moon, base: '#262c50', dark: '#12142c', rim: '#75f5fa', shadeFrom: 0.25, shadeTo: 0.9 }];
      return this.plate(`cloud|${w}|${h}`, w, h, (g) => drawClouds(g, w, h), mats, '#090a18');
    }
    const bh = Math.round(H * (quad ? 0.5 : 0.42));
    const q = Math.round(swing * 4) / 4;
    const mats: Material[] = [
      { key: K.moon, base: '#9a6ad0', dark: '#4a2c70', rim: '#fff1ce', shadeFrom: 0.3, shadeTo: 1 },
      { key: K.crater, base: s.hi, dark: s.c, rim: null },
    ];
    return this.plate(`bell|${bh}|${q}`, Math.round(bh * 1.4), Math.round(bh * 1.25), (g) => drawBell(g, bh, q * 0.25), mats, '#140a22');
  }

  /** Between the far plate and the mid skyline: the dimmed sky, the soul's plate and the giant. */
  drawPlate(c: Ctx) {
    const { g, t, W, ph } = c;
    for (const r of this.active(t)) {
      const a = t - r.at;
      const look = lookFor(r.soul, r.quad);
      const H = sizeOf(ph, r.quad);
      const k = H / 100;
      const out = 1 - clamp01((a - FADE_AT) / 0.5);
      // The sky darkens behind the shadow (only the far plate: the city and the level are drawn after this).
      const dim = ease(clamp01(a / 0.25)) * out;
      g.globalAlpha = (r.quad ? 0.6 : 0.42) * dim;
      g.fillStyle = r.soul === 'Blood' ? '#24040e' : r.soul === 'Storm' ? '#060818' : r.soul === 'Wolf' ? '#160c04' : '#120820';
      g.fillRect(0, 0, W, c.H);
      // The cut whitens the sky for a beat, so the giant and the whole skyline stand black against it (motion only).
      const fl = a - CUT;
      if (c.m && fl >= 0 && fl < 0.16) {
        // (the juice's one-frame stage flash lands on the first frame; the sky holds the light after it)
        g.globalAlpha = (fl < 0.04 ? 0.5 : 0.6 * (1 - (fl - 0.04) / 0.12)) * c.m;
        g.fillStyle = fl < 0.04 ? '#fff4e0' : soulOf(r.soul).hi;
        g.fillRect(0, 0, W, c.H);
      }
      g.globalAlpha = 1;
      // (camX0 is unknown when the run starts on a cold frame; the first drawn frame pins it)
      if (!Number.isFinite(r.camX0)) r.camX0 = c.frame.camera.x;
      const par = Math.round(-(c.frame.camera.x - r.camX0) * c.v.u * 0.1);
      const gx = Math.round(W * 0.36) + par;
      const rise = c.m ? (1 - easeOut(clamp01(a / RISE))) * H * 0.45 : 0;
      const sink = clamp01((a - FADE_AT) / 0.5) * H * 0.08;
      const gy = Math.round(ph + H * 0.1 + rise + sink);
      // --- the soul's plate, behind the giant ---
      this.drawFlavour(c, r, a, H, gx, gy, out);
      // --- the body ---
      const lv = a < FADE_AT ? 0 : Math.min(3, 1 + Math.floor(((a - FADE_AT) / 0.5) * 3));
      if (a >= FADE_AT + 0.5) continue;
      const body = this.body(H, look, r.soul, r.quad);
      if (body) g.drawImage(body[lv].c, gx + Math.round(AX0 * k), gy + Math.round(AY0 * k));
      // --- the arm, the sword and its smear ---
      if (lv >= 3) continue;
      this.drawSword(c, r, a, k, gx, gy, look, lv);
    }
  }

  private drawFlavour(c: Ctx, r: Run, a: number, H: number, gx: number, gy: number, out: number) {
    const { g, t, W } = c;
    const k = H / 100;
    if (r.soul === 'Blood' || r.soul === 'Wolf') {
      const p = this.flavour(H, W, r.soul, r.quad);
      if (!p) return;
      const d = p[0].w;
      const up = c.m ? (1 - easeOut(clamp01((a - 0.08) / 0.45))) * H * 0.5 : 0;
      const cx = gx + Math.round(4 * k),
        cy = gy + Math.round(-88 * k + up);
      const prev = g.globalAlpha;
      g.globalAlpha = prev * (out >= 1 ? 1 : out > 0.5 ? 0.66 : 0.33);
      g.drawImage(p[0].c, cx - (d >> 1), cy - (d >> 1));
      g.globalAlpha = prev;
      if (r.soul === 'Blood' && a >= CUT && a < CUT + 0.9) {
        // The cut opens the moon: a crack, and blood running off its lower rim.
        const q = a - CUT;
        for (let i = -d / 2; i < d / 2; i += 1) {
          const x = cx + i,
            y = cy + Math.round(Math.sin(i * 0.6) * 1.5 + i * 0.35);
          if (Math.abs(i) < (d / 2) * Math.min(1, q * 8)) px(g, x, y, i % 3 ? '#2a0410' : '#ff8a9c');
        }
        for (let j = 0; j < 7; j++) {
          const x = cx + Math.round((hash(j * 3.3) - 0.5) * d * 0.7);
          const y0 = cy + Math.round(Math.sqrt(Math.max(0, (d / 2) ** 2 - (x - cx) ** 2))) - 1;
          const len = Math.round(Math.min(H * 0.5, (q - j * 0.04) * H * 1.4));
          if (len > 0) px(g, x, y0, j % 2 ? '#c4163c' : '#8e1030', 1, len);
        }
      }
      return;
    }
    if (r.soul === 'Storm') {
      const p = this.flavour(H, W, r.soul, r.quad);
      if (!p) return;
      const slide = c.m ? (1 - easeOut(clamp01((a - 0.05) / 0.4))) * -p[0].h : 0;
      const x0 = Math.round(-W * 0.08 + Math.sin(t * 0.7) * 3 * c.m),
        y0 = Math.round(-p[0].h * 0.25 + slide);
      const prev = g.globalAlpha;
      g.globalAlpha = prev * (out >= 1 ? 1 : out > 0.5 ? 0.66 : 0.33);
      g.drawImage(p[0].c, x0, y0);
      g.globalAlpha = prev;
      // Bolts inside the storm, down to the skyline.
      for (let i = 0; i < 3; i++) {
        const tt = 0.35 + i * 0.27 + hash(r.at + i) * 0.1;
        const q = a - tt;
        if (q < 0 || q > 0.09 || (a > CUT && a < CUT + 0.05)) continue;
        const bx = Math.round(W * (0.55 + 0.35 * hash(r.at * 3 + i)));
        let x = bx,
          y = y0 + Math.round(p[0].h * 0.7);
        for (let s = 0; s < 8; s++) {
          const nx = x + Math.round((hash(i * 9 + s + r.at) - 0.5) * 9),
            ny = y + Math.round(H * 0.06);
          line(g, x, y, nx, ny, s % 2 ? '#75f5fa' : '#ffffff');
          x = nx;
          y = ny;
        }
      }
      return;
    }
    // Bell: the ghost bell swings into the sky and tolls on the cut.
    const sw = c.m ? Math.sin(Math.max(0, a - 0.3) * 7) * clamp01(a / 0.4) : 0;
    const p = this.flavour(H, W, r.soul, r.quad, sw);
    if (!p) return;
    const drop = c.m ? (1 - easeOut(clamp01(a / 0.4))) * -p[0].h : 0;
    // hung below the top HUD band, beside the giant's raised arm
    const bx = gx + Math.round(H * 0.62),
      by = Math.round(c.ph * 0.15 + drop);
    const prev = g.globalAlpha;
    g.globalAlpha = prev * (out >= 1 ? 1 : out > 0.5 ? 0.66 : 0.33);
    // the rope
    px(g, bx, 0, '#2a1a3a', 1, Math.max(0, by + 2));
    g.drawImage(p[0].c, bx - (p[0].w >> 1), by);
    g.globalAlpha = prev;
    if (a >= CUT && a < CUT + 0.6) {
      // the toll rolls out of the bell as pixel arcs
      const q = a - CUT;
      for (let j = 0; j < 3; j++) {
        const R = (q - j * 0.12) * H * 1.6;
        if (R <= 2) continue;
        const cy = by + p[0].h;
        for (let s = 0; s < 40; s++) {
          const ang = Math.PI * (0.15 + 0.7 * (s / 39));
          const x = Math.round(bx + Math.cos(ang) * R),
            y = Math.round(cy + Math.sin(ang) * R * 0.55);
          if (dith(x, y, 1 - R / (H * 1.2))) px(g, x, y, j ? '#dca4ff' : '#fff1ce');
        }
      }
    }
  }

  private drawSword(c: Ctx, r: Run, a: number, k: number, gx: number, gy: number, look: Look, lv: number) {
    const g = c.g;
    const ang = giantSword(c.m ? a : Math.max(a, CUT + 0.05));
    const sx = gx + 12 * k,
      sy = gy - 57 * k;
    // Upper arm swings with the blade (the shoulder leads it).
    const armA = ang - 0.35;
    const hx = sx + Math.cos(armA) * 22 * k,
      hy = sy + Math.sin(armA) * 22 * k;
    // dissolve: drop pixels on the same ordered pattern the body plate uses
    const keep = lv ? (x: number, y: number) => !dith(x * 3 + 1, y * 5 + 2, [0, 0.3, 0.55, 0.8][lv]) : null;
    type Shade = (q: number, s: number, x: number, y: number) => string | null;
    const cut = (f: Shade): Shade => (keep ? (q, s, x, y) => (keep(x, y) ? f(q, s, x, y) : null) : f);
    const cloth = cut((_q: number, s: number, x: number, y: number) =>
      s > 0.72 ? look.rim : s > 0.15 ? look.body : s > -0.4 ? (dith(x, y, (0.15 - s) / 0.55) ? look.bodyD : look.body) : look.bodyD,
    );
    const B = look.blade;
    const steel = cut((q: number, s: number, x: number, y: number) => {
      if (q > 0.9) return s > -0.25 ? B[4] : B[3];
      if (s > 0.7) return B[4];
      if (s > 0.28) return B[3];
      if (q < 0.8 && s > -0.26) return s > 0.02 ? (dith(x, y, 0.5) ? B[1] : B[2]) : B[1];
      if (s > -0.78) return dith(x, y, (-0.26 - s) / 0.52) ? B[1] : B[2];
      return look.rim;
    });
    const G4 = look.guard;
    const bronze = cut((_q: number, s: number, x: number, y: number) => (s > 0.6 ? G4[3] : s > 0 ? G4[2] : s > -0.55 ? (dith(x, y, -s / 0.55) ? G4[1] : G4[2]) : G4[1]));
    const run = (x0: number, y0: number, a0: number, len: number, hw: (q: number) => number, f: (q: number, s: number, x: number, y: number) => string | null) =>
      beam(g, x0, y0, a0, len, hw, f, look.ink);
    run(sx, sy, armA, 22 * k, (q) => mix(6, 4.6, q) * k, cloth);
    // The smear: the blade's swept crescent, thick at the leading end, ivory along the tip's path, dithering out behind.
    if (c.m && a > 0.48 && a < CUT + 0.14) {
      const a0 = giantSword(Math.max(0.45, a - 0.12)),
        a1 = ang;
      const fade = a < CUT ? 1 : 1 - (a - CUT) / 0.14;
      const R1 = 106 * k,
        R0 = 58 * k;
      const so = soulOf(r.soul);
      const outer: number[] = [];
      const inner: number[] = [];
      for (let i = 0; i <= 12; i++) {
        const q = mix(a0, a1, i / 12);
        outer.push(hx + Math.cos(q) * (R1 + 1), hy + Math.sin(q) * (R1 + 1));
        inner.push(hx + Math.cos(q) * R0, hy + Math.sin(q) * R0);
      }
      const span = a1 - a0 || 1e-3,
        mid = (a0 + a1) / 2;
      shadePoly(g, [...outer, ...inner.reverse()], (x, y) => {
        const ex = x + 0.5 - hx,
          ey = y + 0.5 - hy;
        let phi = Math.atan2(ey, ex);
        phi += Math.PI * 2 * Math.round((mid - phi) / (Math.PI * 2));
        const f = (phi - a0) / span;
        if (f < 0 || f > 1) return null;
        const rho = Math.hypot(ex, ey);
        const rin = R1 - (R1 - R0) * f ** 1.6;
        if (rho > R1 + 0.5 || rho < rin) return null;
        if (fade < 1 && !dith(x, y, fade)) return null;
        if (f < 0.4 && !dith(x * 2 + 1, y, f / 0.4)) return null;
        if (rho > R1 - 2.5 * k) return so.hi;
        if (rho < rin + 2 * k && f > 0.5) return so.lo;
        return so.c;
      });
    }
    // The sword: a blade as long as the sky, crossguard, grip, pommel; the fist closes over the grip.
    const dx = Math.cos(ang),
      dy = Math.sin(ang);
    const at = (al: number, side = 0): [number, number] => [hx + (dx * al - dy * side) * k, hy + (dy * al + dx * side) * k];
    const [bx, by] = at(3);
    run(bx, by, ang, 101 * k, (q) => (q < 0.84 ? mix(3.8, 2.7, q / 0.84) : 2.7 * (1 - (q - 0.84) / 0.16) ** 0.8) * k, steel);
    const [gx0, gy0] = at(1, -12);
    run(gx0, gy0, ang + Math.PI / 2, 24 * k, (q) => (1.6 + 0.9 * Math.sin(q * Math.PI)) * k, bronze);
    const [rx0, ry0] = at(-11);
    run(rx0, ry0, ang, 10 * k, () => 1.7 * k, cut((_q: number, s: number, x: number, y: number) => (s > 0.4 ? B[1] : (x + y) % 3 ? look.ink : B[1])));
    const [qx, qy] = at(-14);
    run(qx, qy, ang, 5 * k, (q) => Math.sin(Math.max(0.15, q) * Math.PI) * 2.8 * k, bronze);
    const [fx0, fy0] = at(-4, -5.2);
    run(fx0, fy0, ang + Math.PI / 2, 10.4 * k, (q) => (3.2 + 1.4 * Math.sin(q * Math.PI)) * k, cloth);
    // Eyes flare on the cut.
    if (a > CUT - 0.1 && a < CUT + 0.25) {
      const s = soulOf(r.soul);
      for (const [ex, ey] of [
        [4, -74],
        [13, -73],
      ])
        px(g, gx + Math.round(ex * k) - 1, gy + Math.round(ey * k) - 1, r.quad ? '#150c1f' : s.hi, 2, 2);
    }
  }

  /** World layer, in front of the actors: the cut line through every victim and the soul's strike. */
  drawFront(c: Ctx) {
    const { g, v, t } = c;
    for (const r of this.active(t)) {
      const a = t - r.at;
      for (const sp of r.spells) for (const layer of ['back', 'front'] as const) sp.draw(c, layer);
      if (a < CUT - 0.02 || a > CUT + 0.12) continue;
      // The decisive cut: one straight pixel streak across the world through the victims, skipping the hero.
      const s = soulOf(r.soul);
      let mx = 0,
        my = 0,
        n = 0;
      for (const vi of r.victims) {
        const p = c.frame.foes.find((f) => f.id === vi.id);
        if (!p) continue;
        mx += p.x;
        my += p.y + 0.55;
        n++;
      }
      if (!n) {
        mx = c.frame.hero.x + 4;
        my = c.frame.hero.y + 1.2;
      } else {
        mx /= n;
        my /= n;
      }
      const [cx, cy] = S(v, mx, my);
      const dir = 0.55;
      const L = c.W * 1.4;
      const x0 = cx - Math.cos(dir) * L,
        y0 = cy - Math.sin(dir) * L,
        x1 = cx + Math.cos(dir) * L,
        y1 = cy + Math.sin(dir) * L;
      const [hx0, hy0] = S(v, c.frame.hero.x - 0.45, c.frame.hero.y + 1.4);
      const [hx1, hy1] = S(v, c.frame.hero.x + 0.55, c.frame.hero.y - 0.1);
      const q = (a - CUT + 0.02) / 0.14;
      const skip = (x: number, y: number) => (x >= hx0 && x <= hx1 && y >= hy0 && y <= hy1) || y > c.ph || (q > 0.5 && !dith(x, y, 1 - q));
      // a 3-px streak: soul-coloured body, a hot core that cools to the soul's highlight
      line(g, x0, y0, x1, y1, q < 0.5 ? s.c : s.lo, q < 0.5 ? 3 : 2, skip);
      line(g, x0, y0, x1, y1, q < 0.35 ? '#ffffff' : s.hi, 1, skip);
      // A crescent cut on each victim, from Blade's atlas, as it splits.
      for (const vi of r.victims) {
        const b = t - vi.at;
        if (b < 0 || b > 0.12) continue;
        const p = c.frame.foes.find((f) => f.id === vi.id);
        if (!p) continue;
        const [sx, sy] = S(v, p.x, p.y + 0.55);
        drawFx(g, 'slash2', sx, sy, v.u, { scale: r.quad ? 1 : 0.8, angle: dir + Math.PI / 2, alpha: 1 - b / 0.12 });
      }
    }
  }

  /** Blood rain after the Blood Moon's cut (front, world): drops fall onto the platforms and splash. */
  drawRain(c: Ctx) {
    const { g, t, W, ph } = c;
    for (const r of this.active(t)) {
      if (r.soul !== 'Blood') continue;
      const b = t - r.at - CUT;
      if (b < 0 || b > 1.1) continue;
      for (let i = 0; i < 46; i++) {
        const d = hash(r.at * 7 + i) * 0.5;
        const q = b - d;
        if (q < 0) continue;
        const x = Math.round(W * hash(r.at + i * 1.9));
        const wx = c.v.x0 + (x / W) * (c.v.x1 - c.v.x0);
        const fl = c.frame.level ? floorOf(c, wx) : null;
        const ground = fl === null ? ph + 4 : fl;
        const y = Math.round(-6 + q * ph * 1.9);
        if (y < ground - 3) px(g, x, y, i % 3 ? '#c4163c' : '#ff4869', 1, 3);
        else if (q < d + 0.7 && y < ground + 12) {
          px(g, x - 1, ground - 1, '#ff4869', 3, 1);
          if (c.m) px(g, x + ((i & 1) * 2 - 1) * 2, ground - 2, '#c4163c');
        }
      }
    }
  }

  /** 0..1 flash for the light pass, and its colour. */
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    for (const r of this.active(c.t)) for (const sp of r.spells) out.push(...sp.lights(c));
    return out;
  }
  kick(x: number, y: number, t: number) {
    let k = 0;
    for (const r of this.runs) for (const sp of r.spells) if (sp instanceof BellSpell) k += sp.kick(x, y, t);
    return k;
  }
  impaled(id: number, t: number) {
    return this.runs.some((r) => r.spells.some((sp) => sp instanceof BloodSpell && sp.impaled(id, t)));
  }
  dispose() {
    for (const p of this.plates.values()) for (const b of p) releaseCanvas(b.c);
    this.plates.clear();
    this.runs = [];
  }
  get cached() {
    return this.plates.size;
  }
}

/** The screen y (art px) of the highest platform top under world x within the play band, or null. */
function floorOf(c: Ctx, wx: number): number | null {
  let best: number | null = null;
  for (const ch of c.frame.level.span(wx, wx))
    for (const s of ch.solids) {
      if (wx < s.x0 || wx > s.x1) continue;
      const top = s.topR === undefined ? s.top : s.top + ((s.topR - s.top) * (wx - s.x0)) / Math.max(1e-6, s.x1 - s.x0);
      const y = S(c.v, wx, top)[1];
      if (y > 0 && (best === null || y < best)) best = y;
    }
  return best;
}

// ---------------- authored shapes (flat key colours; the baker turns them into pixel art) ----------------
function shape(g: G, c: string, pts: number[]) {
  g.fillStyle = c;
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
  g.fill();
}
function ellipse(g: G, c: string, x: number, y: number, rx: number, ry: number, rot = 0) {
  g.fillStyle = c;
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  g.fill();
}

/** The executioner, foot at the origin, 100 units ≈ shoulders-to-hem plus hood; k px per unit. */
function drawBody(g: G, k: number) {
  g.setTransform(k, 0, 0, k, -AX0 * k, -AY0 * k);
  // Chain from the spine, sagging behind (drawn first: the coat overlaps its root).
  for (let i = 0; i < 12; i++) {
    const u = i / 11;
    const x = -14 - u * 50,
      y = -52 + u * 42 - Math.sin(u * Math.PI) * 6;
    ellipse(g, K.chain, x, y, 3.4, i % 2 ? 1.2 : 2.4, 0.75 - u * 0.5);
  }
  // A trailing cape flap (motion), then the coat: broad hunched shoulders flaring to a torn hem.
  shape(g, K.body, [-22, -56, -40, -44, -56, -22, -50, -18, -46, -8, -40, -14, -34, -30]);
  shape(g, K.body, [
    -26, -58, -18, -66, -6, -70, 8, -70, 20, -66, 27, -58, 31, -40, 35, -20, 38, -2, 31, 3, 25, -3, 17, 4, 9, -2, 0, 4, -9, -3, -18, 3, -26, -2, -34, 4,
    -42, -2, -37, -24, -31, -44,
  ]);
  // Folds.
  g.strokeStyle = K.fold;
  g.lineWidth = 1.8;
  g.lineCap = 'round';
  for (const [a, b, c2, d] of [
    [5, -54, 15, -6],
    [-6, -52, -14, -5],
    [13, -46, 28, -6],
    [-17, -46, -31, -8],
    [22, -52, 33, -18],
  ]) {
    g.beginPath();
    g.moveTo(a, b);
    g.lineTo(c2, d);
    g.stroke();
  }
  // Halo behind the hood: an iron ring with six teeth.
  const hx = -3,
    hy = -90;
  g.fillStyle = K.iron;
  g.beginPath();
  g.arc(hx, hy, 21, 0, Math.PI * 2);
  g.arc(hx, hy, 15.5, 0, Math.PI * 2, true);
  g.fill();
  for (let i = 0; i < 6; i++) {
    const t0 = (i / 6) * Math.PI * 2 + 0.26;
    shape(g, K.tooth, [
      hx + Math.cos(t0 - 0.2) * 19.5,
      hy + Math.sin(t0 - 0.2) * 19.5,
      hx + Math.cos(t0) * 33,
      hy + Math.sin(t0) * 33,
      hx + Math.cos(t0 + 0.2) * 19.5,
      hy + Math.sin(t0 + 0.2) * 19.5,
    ]);
  }
  // The cone hood over the collar, two eye holes.
  shape(g, K.hood, [-20, -52, -18, -70, -13, -88, -5, -112, 4, -92, 13, -74, 22, -52, 12, -48, 1, -47, -10, -48]);
  ellipse(g, K.eye, 4, -74, 3.6, 4.4, -0.1);
  ellipse(g, K.eye, 13, -73, 3.1, 4, 0.1);
  g.setTransform(1, 0, 0, 1, 0, 0);
}

function drawMoon(g: G, d: number) {
  const r = d / 2;
  ellipse(g, K.moon, r, r, r - 0.5, r - 0.5);
  for (const [x, y, rr] of [
    [-0.42, -0.32, 0.18],
    [0.38, -0.12, 0.12],
    [0.08, 0.36, 0.16],
    [-0.12, -0.02, 0.08],
    [0.52, 0.34, 0.07],
  ])
    ellipse(g, K.crater, r + x * r, r + y * r, rr * r, rr * r * 0.85);
}

function drawClouds(g: G, w: number, h: number) {
  const puffs = 16;
  for (let i = 0; i < puffs; i++) {
    const x = (i / (puffs - 1)) * w;
    const y = h * (0.42 + 0.18 * Math.sin(i * 1.7));
    const r = h * (0.26 + 0.16 * hash(i * 2.3));
    ellipse(g, K.moon, x, y, r * 1.4, r);
  }
  g.fillStyle = K.moon;
  g.fillRect(0, 0, w, h * 0.42);
}

function drawBell(g: G, h: number, rot: number) {
  const w = h * 1.4;
  g.translate(w / 2, 0);
  g.rotate(rot);
  const s = h / 100;
  g.scale(s, s);
  // crown loop, shoulder, flared lip
  ellipse(g, K.moon, 0, 8, 8, 7);
  shape(g, K.moon, [-14, 12, 14, 12, 22, 22, 28, 60, 40, 84, 44, 92, -44, 92, -40, 84, -28, 60, -22, 22]);
  shape(g, K.crater, [-44, 90, 44, 90, 42, 96, -42, 96]);
  ellipse(g, K.crater, 0, 99, 7, 6);
  g.setTransform(1, 0, 0, 1, 0, 0);
}
