// RIPCORD v3 Rite: the four soul strikes, drawn inside the pixel stage against the real level and the real victims.
//   Wolf  = 2–3 spectral hounds (Bestiary's hound as a solid soul-gold ghost, pale gold edge) running behind the
//           hero's plane into the foes and biting on the swing's contact.
//   Storm = pixel lightning from above the frame onto each victim, a scorch on the platform and a lit sky band.
//   Blood = crystal spikes from the platform top under each real victim, sized to it; they impale and lift it, and
//           break into shards when it dies, the hold runs out, or the hero runs into them.
//   Bell  = a pixel shockwave ring from the halo that rattles the hanging bells and chains and stuns what it passes.
// Each scales with the strike's power (count, size, reach); a sacrifice's (power ≥ 5) is bigger still. Victims are the
// hero's swing victims for this cast (Blade's planner: same soul, `hits` holds the cast) and die at its contact, so the
// strike lands on the frame the blade does. State is per instance and render-side only.
import { drawFx } from '../rig/fxAtlas';
import { artSprite } from '../rig/foeSprites';
import { SPECS, lookOf } from '../rig/foeKinds';
import type { Kind } from '../../sim/types';
import { beam, blit, bitmap, disc, dith, hasCanvas, line, makeCanvas, px, releaseCanvas, ring, type Bitmap, type Canvas } from './pix';
import { S, clamp01, easeOut, floorAt, foeById, hash, liveFoes, rise, soulOf, step3, type Ctx, type G } from './ctx';

export type Soul = 'Wolf' | 'Blood' | 'Storm' | 'Bell';
export type SpellFx = { id: number; at: number; soul: Soul; power: number };
/** A victim this cast reaches: sim id, the render time it dies (or is struck), and where it was last seen. */
export type Target = { id: number; at: number; x: number; y: number; dead: boolean; seen?: boolean };

export const SPELL_LIFE: Record<Soul, number> = { Wolf: 1.25, Storm: 0.95, Blood: 1.15, Bell: 1.05 };
export const lifeOf = (f: SpellFx) => SPELL_LIFE[f.soul] * (f.power >= 5 ? 1.35 : 1);

/** Ghost-pack fallback hound (until Bestiary's cutouts load), facing +x. */
const HOUND: Bitmap = bitmap([
  '..........kk..',
  '.........kgGk.',
  'kk......kgggkk',
  'kgkkkkkkggggyk',
  '.kgggggggggGk.',
  '..kgGGGGGgk...',
  '..kgk...kgk...',
  '..kk.....kk...',
]);
const BELL: Bitmap = bitmap([
  '....kkk....',
  '...kyllk...',
  '..kyllllk..',
  '..kyllllk..',
  '..kylllLk..',
  '.kyllllLLk.',
  'kyllllllLLk',
  'kkkkkkkkkkk',
  '.....k.....',
  '....kyk....',
]);
const STAR: Bitmap = bitmap(['.y.', 'yly', '.y.']);

/** Swing victims of this cast from Blade's plan (same soul, the cast's time in `hits`). */
function castVictims(c: Ctx, f: SpellFx): Array<{ id: number; at: number }> {
  const out: Array<{ id: number; at: number }> = [];
  for (const st of c.frame.strikes) {
    const hits = (st as { hits?: number[] }).hits;
    if (st.soul !== f.soul || !hits || !hits.some((h) => Math.abs(h - f.at) < 1e-6)) continue;
    for (const id of st.dead ?? []) out.push({ id, at: st.contactAt });
  }
  return out;
}

export abstract class Spell {
  targets: Target[];
  protected init = false;
  readonly huge: boolean;
  /** `forced` = victims named up front (a sacrifice's), instead of the cast's swing victims. */
  readonly forced: boolean;
  constructor(
    readonly f: SpellFx,
    targets?: Target[],
  ) {
    this.huge = f.power >= 5;
    this.forced = !!targets;
    this.targets = targets ? targets.map((t) => ({ ...t })) : [];
  }
  get end() {
    return this.f.at + lifeOf(this.f);
  }
  /** Keep the victims' positions fresh while they are on stage. */
  protected track(c: Ctx) {
    if (!this.forced)
      for (const v of castVictims(c, this.f)) if (!this.targets.some((t) => t.id === v.id)) {
      const p = foeById(c.frame, v.id);
      if (p) this.targets.push({ id: v.id, at: v.at, x: p.x, y: p.y, dead: true, seen: true });
    }
    for (const t of this.targets) {
      const p = foeById(c.frame, t.id);
      if (p) {
        t.x = p.x;
        t.y = p.y;
        t.seen = true;
      }
    }
  }
  abstract draw(c: Ctx, layer: 'back' | 'front'): void;
  /** Additive light (soul glow) this frame: [world x, y, radius u, strength]. */
  lights(_c: Ctx): Array<[number, number, number, number, string]> {
    return [];
  }
}

// ---------------------------------------------------------------- Wolf
type Hound = { x0: number; v: number; born: number; y: number; vy: number; last: number; target: number; bit: boolean };
/** Spectral hounds for a cast: 2, 3 from power 3 (a sacrifice's ghost pack is the Afterimage's). */
export const houndsFor = (power: number) => (power >= 3 ? 3 : 2);
export class WolfSpell extends Spell {
  hounds: Hound[] = [];
  draw(c: Ctx, layer: 'back' | 'front') {
    this.track(c);
    const { frame, t, v, g } = c;
    if (!this.init) {
      this.init = true;
      const n = houndsFor(this.f.power);
      const h = frame.hero;
      const gy = h.grounded ? h.y : (floorAt(frame.level, h.x, h.y)?.top ?? h.y);
      for (let j = 0; j < n; j++) {
        const x0 = h.x - 0.9 - 0.8 * j - hash(this.f.id + j) * 0.3;
        const born = this.f.at + 0.06 * j;
        const seen = this.targets.filter((q) => q.seen);
        const tg = seen.length ? seen[j % seen.length] : null;
        // Each hound runs at its victim and arrives on the swing's contact; spare ones pour past.
        const v0 = tg && tg.at > born + 0.05 ? (tg.x - 0.2 - x0) / (tg.at - born) : Math.max(0, h.vx) + 9;
        this.hounds.push({ x0, v: Math.max(7, Math.min(30, v0)), born, y: gy, vy: 0, last: born, target: tg ? tg.id : -1, bit: false });
      }
    }
    for (let j = this.hounds.length - 1; j >= 0; j--) {
      const d = this.hounds[j];
      const age = t - d.born;
      const tg = this.targets.find((q) => q.id === d.target);
      // a hound that bit vanishes into wisps; one without a victim fades as it runs on
      const life = tg ? Math.min(1.05, tg.at - d.born + 0.16) : 0.9;
      if (age < 0 || age > life) continue;
      const x = Math.min(d.x0 + d.v * age, tg ? tg.x - 0.2 : Infinity);
      if (layer === 'back') {
        // Run the platforms: climb onto what is underfoot (a 1.4 u step in a bound), fall off edges.
        const dt = Math.max(0, Math.min(0.05, t - d.last));
        d.last = t;
        const fl = floorAt(frame.level, x, d.y, 1.4);
        if (fl && fl.top >= d.y - 0.02) {
          d.y += (fl.top - d.y) * Math.min(1, dt * 22 + 0.25);
          d.vy = 0;
        } else {
          d.vy -= 30 * dt;
          d.y += d.vy * dt;
          if (fl && d.y < fl.top) d.y = fl.top;
        }
        // Bounding: long low arcs, and a leap onto the victim for the bite.
        const gait = age * 11 + j * 1.7;
        const toBite = tg ? tg.at - t : 1;
        const leap = toBite > 0 && toBite < 0.16 ? Math.sin((1 - toBite / 0.16) * Math.PI) * 0.45 : 0;
        const bob = c.m ? Math.abs(Math.sin(gait)) * 0.3 + leap : 0;
        const fade = step3(clamp01((life - age) / 0.18) * clamp01(age / 0.06));
        const [sx, sy] = S(v, x, d.y + bob);
        if (sx < -40 || sx > c.W + 40) continue;
        drawGhostHound(c, sx, sy, false, toBite < 0.16 || Math.sin(gait) > 0.4, fade);
        continue;
      }
      // front: the bite lands on the victim (claw rakes, blood from Blade's atlas)
      if (tg && t >= tg.at - 0.04 && t < tg.at + 0.12) {
        if (t >= tg.at) d.bit = true;
        const [vx, vy] = S(v, tg.x, tg.y + 0.55);
        const k = clamp01((t - tg.at + 0.04) / 0.16);
        for (let r = 0; r < 3; r++) line(g, vx - 4 + r * 3, vy - 5 + Math.round(k * 2), vx + r * 3, vy + 3 + Math.round(k * 2), r === 1 ? '#e8fbff' : '#ffe39a');
        if (t >= tg.at) drawFx(g, 'blood2', vx, vy, v.u, { scale: 0.45, alpha: 1 - (t - tg.at) / 0.12 });
      }
    }
  }
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    for (const d of this.hounds) {
      const age = c.t - d.born;
      if (age < 0 || age > 0.9) continue;
      out.push([d.x0 + d.v * age, d.y + 0.35, 0.9, 0.3 * (1 - age / 0.9), '#ffd576']);
    }
    return out;
  }
}

/** Ghost hounds (allies): Bestiary's hound at 3/4 size as a solid soul-gold body, lit from within (a lighter core),
 *  a pale gold edge where enemies have an ink outline, the art's inner lines kept as a deeper gold so legs, jaw and ribs
 *  read, and an ordered-dither fade only at the trailing end (the rear third and a few wisps behind it). Never brighter
 *  than the hero's ivory hood; its glow is a pixel light pool behind it (`lights`). Cached per pose, scale and look.
 *  (iter-3 review #4: the old hollow 1 px outline over checker dither read as a sprite that failed to load.) */
const ghosts = new Map<string, Canvas>();
const GHOST_SCALE = 0.74;
export function drawGhostHound(c: Ctx, sx: number, sy: number, flip: boolean, lunge: boolean, alpha: number) {
  if (alpha <= 0.05) return;
  const g = c.g;
  const name = lunge ? 'hound-attack' : 'hound-idle';
  const spr = artSprite(name, c.v.u, 'plain');
  const prev = g.globalAlpha;
  g.globalAlpha = prev * alpha;
  if (!spr || !hasCanvas()) {
    blit(g, HOUND, sx - 7, sy - 8, flip, '#ffd576');
    g.globalAlpha = prev;
    return;
  }
  const key = `${name}|${Math.round(c.v.u * 2)}|2`;
  let cv = ghosts.get(key);
  if (!cv) {
    cv = ghost(spr.c, spr.w, spr.h);
    ghosts.set(key, cv);
    while (ghosts.size > 8) {
      const k = ghosts.keys().next().value as string;
      releaseCanvas(ghosts.get(k));
      ghosts.delete(k);
    }
  }
  const ax = Math.round(spr.ax * GHOST_SCALE) + 1 + Math.max(2, Math.round(spr.w * GHOST_SCALE * 0.18)),
    ay = Math.round(spr.ay * GHOST_SCALE) + 1;
  if (flip) {
    g.save();
    g.translate(Math.round(sx), Math.round(sy));
    g.scale(-1, 1);
    g.drawImage(cv, -ax, -ay);
    g.restore();
  } else g.drawImage(cv, Math.round(sx) - ax, Math.round(sy) - ay);
  g.globalAlpha = prev;
}
export function releaseGhosts() {
  for (const cv of ghosts.values()) releaseCanvas(cv);
  ghosts.clear();
}
/** The ghost's ramp, darkest first: inner lines, body, lit body, core, the pale edge (luma ≤ 0.86, under the hood's). */
const GHOST = [
  [96, 58, 30],
  [150, 98, 44],
  [196, 142, 66],
  [226, 184, 104],
  [240, 212, 146],
] as const;
const GHOST_EDGE = [236, 214, 160] as const;
function ghost(src: CanvasImageSource, w: number, h: number): Canvas {
  // room behind the rear for the wisps
  const tail = Math.max(2, Math.round(w * GHOST_SCALE * 0.18));
  const bw = Math.max(2, Math.round(w * GHOST_SCALE)),
    bh = Math.max(2, Math.round(h * GHOST_SCALE));
  const W = bw + 2 + tail,
    H = bh + 2;
  const cv = makeCanvas(W, H);
  const gg = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  gg.imageSmoothingEnabled = false;
  gg.drawImage(src, 0, 0, w, h, 1 + tail, 1, bw, bh);
  const im = gg.getImageData(0, 0, W, H);
  const d = im.data;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && d[(y * W + x) * 4 + 3] > 100;
  // distance into the body (4-neighbour chamfer, capped): 1 = the edge
  const dist = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!solid(x, y)) continue;
      const up = y ? dist[(y - 1) * W + x] : 0,
        left = x ? dist[y * W + x - 1] : 0;
      dist[y * W + x] = Math.min(8, Math.min(solid(x, y - 1) ? up : 0, solid(x - 1, y) ? left : 0) + 1);
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (!dist[i]) continue;
      const down = y < H - 1 && solid(x, y + 1) ? dist[i + W] : 0,
        right = x < W - 1 && solid(x + 1, y) ? dist[i + 1] : 0;
      dist[i] = Math.min(dist[i], Math.min(down, right) + 1);
    }
  let x0 = W,
    x1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (dist[y * W + x]) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x));
  const span = Math.max(1, x1 - x0);
  const out = new Uint8ClampedArray(d.length);
  const put = (i: number, c: readonly number[]) => {
    out[i * 4] = c[0];
    out[i * 4 + 1] = c[1];
    out[i * 4 + 2] = c[2];
    out[i * 4 + 3] = 255;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const k = dist[i];
      // the trailing end (the rear third, facing +x) thins out in a 4×4 ordered dither
      const rear = (x - x0) / span;
      if (k && rear < 0.34 && !dith(x, y, Math.max(0.12, rear / 0.34))) continue;
      if (k) {
        if (k === 1) {
          put(i, GHOST_EDGE);
          continue;
        }
        // the art's own shading mapped onto the gold ramp (fur, legs and jaw stay legible), lit from within: the
        // deeper into the body, the lighter
        const lum = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.55 + d[i * 4 + 2] * 0.15) / 255;
        const tone = (lum < 0.14 ? 0 : lum < 0.3 ? 1 : lum < 0.5 ? 2 : 3) + (k >= 5 ? 2 : k >= 3 ? 1 : 0);
        put(i, GHOST[Math.min(4, tone)]);
        continue;
      }
      // wisps: a few pixels streaming off the rear, along the body's rows
      if (x < x0 + 2 && x > x0 - tail && dist[y * W + x0 + 1] && hash(x * 7.1 + y * 3.3) < 0.35 * (1 - (x0 - x) / tail) && dith(x, y, 0.5)) put(i, GHOST[2]);
    }
  im.data.set(out);
  gg.putImageData(im, 0, 0);
  return cv;
}

// ---------------------------------------------------------------- Storm
type Bolt = { at: number; x: number; y: number; top: number; seed: number; ground: boolean; id: number };
/** A scorch mark left on a platform top (world). */
export type Scorch = { x: number; y: number; w: number; at: number };
export class StormSpell extends Spell {
  bolts: Bolt[] = [];
  constructor(
    f: SpellFx,
    private scorch: (s: Scorch) => void,
    targets?: Target[],
  ) {
    super(f, targets);
  }
  private plan(c: Ctx) {
    const { frame, v } = c;
    const top = v.y1 + 1;
    for (const tg of this.targets.filter((q) => q.seen)) this.bolts.push({ at: Math.max(this.f.at + 0.02, tg.at), x: tg.x, y: tg.y, top, seed: this.f.id * 31 + tg.id, ground: false, id: tg.id });
    // Spare bolts: the strike's power reaches foes the blade didn't (the sim hits the whole screen). Never a bolt
    // into empty ground: no foe, no strike.
    const spare = this.forced ? 0 : Math.max(0, Math.min(this.huge ? 7 : 4, Math.round(this.f.power) + 1) - this.targets.length);
    const others = liveFoes(c).filter((p) => !this.targets.some((t) => t.id === p.id) && p.x > frame.hero.x);
    for (let k = 0; k < Math.min(spare, others.length); k++) {
      const p = others[k];
      this.bolts.push({ at: this.f.at + 0.05 + 0.07 * k, x: p.x, y: p.y, top, seed: this.f.id * 17 + k, ground: false, id: p.id });
    }
  }
  draw(c: Ctx, layer: 'back' | 'front') {
    if (layer !== 'front') return;
    this.track(c);
    if (!this.init && (c.t >= this.f.at + 0.01 || this.targets.length)) {
      this.init = true;
      this.plan(c);
    }
    const { g, v, t } = c;
    for (const b of this.bolts) {
      if (b.id >= 0) {
        const p = foeById(c.frame, b.id);
        if (p && t < b.at) {
          b.x = p.x;
          b.y = p.y;
        }
      }
      const a = t - b.at;
      if (a < -0.04 || a > 0.32) continue;
      if (a >= 0 && !(b as { scorched?: boolean }).scorched) {
        (b as { scorched?: boolean }).scorched = true;
        const fl = floorAt(c.frame.level, b.x, b.y);
        if (fl) this.scorch({ x: b.x, y: fl.top, w: this.huge ? 1.5 : 1.1, at: b.at });
      }
      const [ex, ey] = S(v, b.x, b.y + (b.ground ? 0 : 0.5));
      const [, ty] = S(v, b.x, b.top);
      const flick = Math.floor(Math.max(0, a) * 15);
      const pts = boltPath(ex, ty, ey, b.seed + flick * 7, v.u);
      if (a < 0) {
        // The leader: a thin flicker feeling down from the sky one frame before the strike.
        const upto = Math.floor(pts.length * 0.55) & ~1;
        for (let i = 2; i < upto; i += 2) line(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], '#75f5fa');
        continue;
      }
      if (a < 0.11) {
        const w = this.huge ? 4 : 3;
        for (let i = 2; i < pts.length; i += 2) line(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], '#3aa6e0', w);
        for (let i = 2; i < pts.length; i += 2) line(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], '#ffffff', w - 2);
        // Two forks off the middle.
        for (let k = 0; k < 2; k++) {
          const i = 4 + k * 4;
          if (i + 1 >= pts.length) break;
          const dx = (hash(b.seed + k * 3 + flick) - 0.5) * v.u * 1.6;
          line(g, pts[i], pts[i + 1], pts[i] + dx, pts[i + 1] + v.u * 0.7, '#75f5fa');
        }
        // The strike point: a hot star and a flash along the ground.
        if (c.m) drawFx(g, 'star', ex, ey, v.u, { scale: this.huge ? 0.75 : 0.5 });
        const gy = S(v, b.x, (floorAt(c.frame.level, b.x, b.y)?.top ?? b.y))[1];
        const half = Math.round(v.u * (0.5 + 0.6 * (1 - a / 0.11)));
        px(g, ex - half, gy - 1, '#e8ffff', half * 2 + 1, 1);
      } else {
        // Afterglow: the channel fades out pixel by pixel.
        const cover = 1 - (a - 0.11) / 0.21;
        for (let i = 2; i < pts.length; i += 2) {
          if (hash(i + flick) < cover) line(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], i & 2 ? '#75f5fa' : '#2f8fc4');
        }
        drawFx(g, 'sparks1', ex, ey, v.u, { scale: 0.55, alpha: cover });
      }
    }
  }
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    for (const b of this.bolts) {
      const a = c.t - b.at;
      if (a < 0 || a > 0.3) continue;
      // the strike's foot lights its victim and the platform round it, not the stage (climbing in: `rise`)
      out.push([b.x, b.y + 0.4, this.huge ? 2 : 1.6, Math.min(rise(a), 1 - a / 0.3) * 0.75, '#9ff8ff']);
    }
    return out;
  }
  /** 0..1 sky light this frame: once per cast, on its first bolt, a step up and a step down over three frames (never
   *  a strobe per bolt: iter-3 review #9). */
  flash(t: number) {
    let first = Infinity;
    for (const b of this.bolts) first = Math.min(first, b.at);
    const a = t - first;
    if (!(a >= 0 && a < 0.1)) return 0;
    return (a >= 0.033 && a < 0.066 ? 1 : 0.5) * (this.huge ? 1 : 0.6);
  }
}

/** A jagged bolt from the sky (y0) down to (x, y1): flat [x, y, …] stage px, jitter seeded. */
export function boltPath(x: number, y0: number, y1: number, seed: number, u: number): number[] {
  const n = 9;
  const pts: number[] = [];
  let drift = 0;
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    drift += (hash(seed + i * 1.37) - 0.5) * u * 0.55;
    drift *= 0.8;
    const jx = i === n ? 0 : drift * (1 - k * 0.6);
    pts.push(Math.round(x + jx), Math.round(y0 + (y1 - y0) * k));
  }
  return pts;
}

/** Scorch marks: a charred streak on the platform top with embers, fading out pixel by pixel over 3 s. */
export function drawScorch(c: Ctx, s: Scorch) {
  const a = c.t - s.at;
  if (a < 0 || a > 3) return;
  const { g, v } = c;
  const [x0, y] = S(v, s.x - s.w / 2, s.y);
  const [x1] = S(v, s.x + s.w / 2, s.y);
  const cover = 1 - clamp01((a - 1.6) / 1.4);
  for (let x = x0; x <= x1; x++) {
    const e = Math.min(x - x0, x1 - x) / Math.max(1, (x1 - x0) / 2);
    if (hash(x * 3.1 + s.at) > cover * (0.4 + e)) continue;
    px(g, x, y - 1, e > 0.35 ? '#120a10' : '#2a1a24');
    if (e > 0.6) px(g, x, y, '#120a10');
  }
  // embers
  if (a < 1.2)
    for (let k = 0; k < 4; k++) {
      const ex = Math.round(x0 + (x1 - x0) * hash(s.at * 7 + k));
      if ((Math.floor(c.t * 12) + k) % 3 === 0) continue;
      px(g, ex, y - 2 - (k & 1), k % 2 ? '#ffb050' : '#ff6a30');
    }
}

// ---------------------------------------------------------------- Blood
type Spike = { dx: number; h: number; lean: number; w: number };
type Bed = { id: number; x: number; top: number; at: number; spikes: Spike[]; size: number; lift: number; broke: number; foe: string };
/** Crystal ramp, darkest first: deep, dark, ridge, lit, lit edge, highlight; and the ink rim. */
const CRYSTAL = ['#4a0618', '#7a0c26', '#b5163a', '#e8304e', '#ff8fa0', '#ffd6dc'];
const CRYSTAL_INK = '#1a0610';
/** Central spike height (u) for a victim of each look: through the body, out at the chest, never taller. */
const SPIKE_H: Record<string, number> = { hound: 0.95, monk: 1.1, acolyte: 1.15, wraith: 1.1, knight: 1.25, brute: 1.4 };
const PROPS = new Set(['masonry', 'cage', 'mirror']);
/** Seconds: the spike shoots up, holds its victim at most this long, and its shards fly this long. */
const ERUPT = 0.06,
  HOLD = 0.55,
  SHARDS = 0.38;
export class BloodSpell extends Spell {
  beds: Bed[] = [];
  draw(c: Ctx, layer: 'back' | 'front') {
    if (layer !== 'front') return;
    this.track(c);
    const { frame, t, v, g } = c;
    if (!this.init) {
      this.init = true;
      // Blood opens every unarmoured foe on the stage (the sim bleeds them): a spike under each real victim, the
      // closest first. Nothing to impale, nothing erupts.
      const n = this.huge ? 11 : 4 + Math.min(4, Math.round(this.f.power));
      const hx = frame.hero.x;
      const named = this.forced ? this.targets.map((q) => foeById(frame, q.id)).filter((p) => !!p) : [];
      const list = (this.forced ? named : liveFoes(c).filter((p) => !PROPS.has(p.kind) && (!(p as { armor?: boolean }).armor || p.kind === 'brute')))
        .filter((p) => this.forced || p.x > hx - 0.5)
        .sort((a, b) => Math.abs(a.x - hx) - Math.abs(b.x - hx))
        .slice(0, this.forced ? 32 : n);
      list.forEach((p, rank) => {
        const fl = floorAt(frame.level, p.x, p.y);
        // a floating victim too far over the floor is bled without a spike
        if (!fl || p.y - fl.top > 0.6) return;
        const look = lookOf(p.kind as Kind, p.id);
        const H = SPIKE_H[look] ?? 1.1;
        const count = this.huge ? 5 : 3;
        const spikes: Spike[] = [];
        for (let j = 0; j < count; j++) {
          const r = hash(this.f.id * 7 + p.id * 3 + j);
          const mid = j === (count - 1) >> 1;
          const off = j - (count - 1) / 2;
          spikes.push({ dx: mid ? 0.02 : off * 0.26 + (r - 0.5) * 0.08, h: mid ? H : H * (0.42 + 0.22 * r), lean: mid ? (r - 0.5) * 0.12 : off * 0.32 + (r - 0.5) * 0.1, w: mid ? 0.15 : 0.09 + 0.03 * r });
        }
        const tg = this.targets.find((q) => q.id === p.id);
        const at = this.forced && tg ? tg.at - 0.05 : this.f.at + 0.05 + 0.045 * rank;
        const mid = SPECS[look]?.mid ?? 0.5;
        this.beds.push({ id: p.id, x: p.x, top: fl.top, at, spikes, size: H, lift: Math.max(0.25, H - mid - 0.15), broke: Infinity, foe: look });
      });
    }
    for (const b of this.beds) {
      const a = t - b.at;
      // a bed follows its victim until it erupts under it
      if (a < 0) {
        const p = foeById(frame, b.id);
        const fl = p && floorAt(frame.level, p.x, p.y);
        if (p && fl) {
          b.x = p.x;
          b.top = fl.top;
        }
        continue;
      }
      this.breakCheck(c, b, t);
      const q = t - b.broke;
      if (q > SHARDS) continue;
      const [bx, by] = S(v, b.x, b.top);
      // Cracks in the platform top, rubble kicked up by the eruption.
      const crack = Math.round(v.u * 0.4);
      for (let x = -crack; x <= crack; x++) if (hash(b.x * 5 + x) < 0.55) px(g, bx + x, by + ((x * 7) & 1), '#1a0c18');
      if (a < 0.3 && c.m)
        for (let k = 0; k < 4; k++) {
          const ang = -Math.PI / 2 + (hash(b.id * 9 + k) - 0.5) * 2.2;
          const sp = v.u * (4 + 3 * hash(k + b.x));
          const rx = bx + Math.cos(ang) * sp * a,
            ry = by + Math.sin(ang) * sp * a + 0.5 * 30 * v.u * a * a;
          if (ry < by + 2) px(g, rx, ry, k % 2 ? '#3a2a44' : '#5c4868', 2, 1);
        }
      if (q < 0) {
        const rise = a < ERUPT ? easeOut(a / ERUPT) : 1;
        for (const sp of b.spikes) this.spike(c, bx, by, sp, rise);
        // blood runs down the central spike once its victim is on it
        if (a > 0.1) {
          const sp = b.spikes[(b.spikes.length - 1) >> 1];
          const h = sp.h * v.u;
          for (let k = 0; k < 3; k++) {
            const f = ((a * 1.6 + k * 0.33) % 1) * 0.6;
            px(g, bx + Math.round(sp.dx * v.u + Math.tan(sp.lean) * h * (0.6 - f)), by - Math.round(h * (0.6 - f)), k ? '#ff3054' : '#8a0a2a');
          }
        }
      } else {
        // Broken: the crystal flies apart in shards and a little blood.
        for (const sp of b.spikes)
          for (let k = 0; k < 4; k++) {
            const f = 0.2 + k * 0.22;
            const r = hash(b.id * 13 + k * 3 + sp.dx * 50);
            const x0 = sp.dx + Math.tan(sp.lean) * sp.h * f,
              y0 = sp.h * f;
            const vx = (sp.dx >= 0 ? 1 : -1) * (1.2 + 2.6 * r) * (c.m ? 1 : 0.4),
              vy = (1.5 + 2.5 * hash(r * 7)) * (c.m ? 1 : 0.4);
            const x = bx + Math.round((x0 + vx * q) * v.u),
              y = by - Math.round((y0 + vy * q - 7 * q * q) * v.u);
            if (y > by + 1 || !dith(x, y, 1 - q / SHARDS)) continue;
            px(g, x, y, k === 3 ? CRYSTAL[5] : k % 2 ? CRYSTAL[3] : CRYSTAL[1], 2, k === 3 ? 1 : 2);
          }
      }
    }
  }

  /** One crystal spike: faceted (kinks in its taper), four tones across the faces, a highlight line, an ink rim. */
  private spike(c: Ctx, bx: number, by: number, sp: Spike, rise: number) {
    const v = c.v;
    const h = sp.h * rise * v.u;
    if (h < 2) return;
    const w = Math.max(1.5, sp.w * v.u);
    const x = bx + Math.round(sp.dx * v.u);
    const ang = -Math.PI / 2 + sp.lean;
    const hw = (q: number) => w * (q < 0.38 ? 1 - 0.3 * (q / 0.38) : q < 0.74 ? 0.7 - 0.32 * ((q - 0.38) / 0.36) : 0.38 * (1 - (q - 0.74) / 0.26));
    beam(
      c.g,
      x + 0.5,
      by + 1,
      ang,
      h,
      hw,
      (q, s, xx, yy) => {
        if (q > 0.9) return s > -0.3 ? CRYSTAL[5] : CRYSTAL[3];
        // facet seams: a bright line across the lit face where the taper kinks
        if (s > 0.05 && (Math.abs(q - 0.38) < 0.025 || Math.abs(q - 0.74) < 0.025)) return CRYSTAL[5];
        if (s > 0.62) return q > 0.12 ? CRYSTAL[4] : CRYSTAL[3];
        if (s > 0.3 && s < 0.46 && q > 0.18 && q < 0.86) return CRYSTAL[5];
        if (s > 0.06) return q < 0.12 && dith(xx, yy, 0.5) ? CRYSTAL[2] : CRYSTAL[3];
        if (s > -0.12) return CRYSTAL[2];
        if (s > -0.62) return q < 0.12 ? CRYSTAL[0] : CRYSTAL[1];
        return dith(xx, yy, 0.5) ? CRYSTAL[0] : CRYSTAL[1];
      },
      CRYSTAL_INK,
    );
  }

  /** Decide when a bed breaks: its victim died (a beat later), the hold ran out, or the hero runs into it. */
  private breakCheck(c: Ctx, b: Bed, t: number) {
    if (b.broke !== Infinity) return;
    const a = t - b.at;
    const p = foeById(c.frame, b.id);
    const h = c.frame.hero;
    const near = Math.abs(h.x - b.x) < 0.6 && h.y < b.top + b.size;
    if (!p || near) b.broke = t;
    else if (p.reaction === 'dead') b.broke = Math.min(t + 0.12, b.at + HOLD);
    else if (a >= HOLD) b.broke = t;
  }

  /** How far (u) foe `id` is lifted on a spike at `t` (0 when it is not impaled). */
  lift(id: number, t: number) {
    for (const b of this.beds) {
      if (b.id !== id) continue;
      const a = t - b.at;
      if (a < 0 || t >= b.broke + 0.1) continue;
      const up = a < ERUPT ? easeOut(a / ERUPT) : 1;
      const down = t > b.broke ? 1 - (t - b.broke) / 0.1 : 1;
      return b.lift * up * Math.max(0, down);
    }
    return 0;
  }
  /** True while foe `id` stands impaled (its bleed death should split upward). */
  impaled(id: number, t: number) {
    return this.beds.some((b) => b.id === id && t >= b.at && t < Math.min(b.broke, b.at + HOLD) + 0.05);
  }
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    for (const b of this.beds) {
      const a = c.t - b.at;
      if (a < 0 || a > 0.4) continue;
      out.push([b.x, b.top + 0.5, 1.1, 0.45 * (1 - a / 0.4), '#ff4869']);
    }
    return out;
  }
}

// ---------------------------------------------------------------- Bell
export const RING_SPEED = 15;
export class BellSpell extends Spell {
  ox = 0;
  oy = 0;
  t0 = 0;
  reach = 7;
  passed = new Map<number, number>();
  draw(c: Ctx, layer: 'back' | 'front') {
    if (layer !== 'front') return;
    this.track(c);
    const { frame, t, v, g } = c;
    if (!this.init) {
      this.init = true;
      this.ox = frame.hero.x;
      this.oy = frame.hero.y + 1.05;
      const first = this.targets.reduce((m, q) => Math.min(m, q.at), Infinity);
      this.t0 = Number.isFinite(first) ? Math.max(this.f.at, first - 0.08) : this.f.at;
      this.reach = this.huge ? 12 : 6 + Math.min(4, this.f.power);
    }
    const a = t - this.t0;
    // The ghost bell over the hood tolls.
    if (a > -0.1 && a < 0.5) {
      const [bx, by] = S(v, frame.hero.x, frame.hero.y + 1.45);
      const sw = c.m ? Math.round(Math.sin(Math.max(0, a) * 22) * 2 * (1 - clamp01(a / 0.5))) : 0;
      const prev = g.globalAlpha;
      g.globalAlpha = prev * step3(1 - clamp01((a - 0.3) / 0.2));
      blit(g, BELL, bx - 5 + sw, by - 10);
      g.globalAlpha = prev;
    }
    if (a < 0) return;
    const rings = this.huge || this.f.power >= 3 ? 2 : 1;
    const [ox, oy] = S(v, this.ox, this.oy);
    for (let k = 0; k < rings; k++) {
      const r = RING_SPEED * (a - k * 0.1);
      if (r <= 0 || r > this.reach) continue;
      const R = r * v.u;
      const cover = 1 - (r / this.reach) ** 2;
      const clip = [0, 0, c.W, c.ph];
      ring(g, ox, oy, R, R, k ? '#dca4ff' : '#fff1ce', 1, cover, clip);
      ring(g, ox, oy, R - 1, R - 1, '#dca4ff', this.huge ? 2 : 1, cover, clip);
      ring(g, ox, oy, R - (this.huge ? 3 : 2), R - (this.huge ? 3 : 2), '#8a5ac0', 1, cover * 0.6, clip);
    }
    // Whatever the ring passes is stunned: stars orbit its head.
    for (const p of frame.foes) {
      if (p.ally || p.reaction === 'dead') continue;
      const d = Math.hypot(p.x - this.ox, p.y + 0.6 - this.oy);
      if (d > this.reach) continue;
      const tp = this.t0 + d / RING_SPEED;
      if (t < tp || t > tp + 0.65) continue;
      const [hx, hy] = S(v, p.x, p.y + 1.1);
      const q = (t - tp) * 9;
      for (let k = 0; k < 2; k++) {
        const ang = q + k * Math.PI;
        blit(g, STAR, hx - 1 + Math.round(Math.cos(ang) * v.u * 0.3), hy - 1 + Math.round(Math.sin(ang) * v.u * 0.1));
      }
    }
    // Hanging bells clang where the ring reaches them.
    for (const ch of frame.level.span(v.x0, v.x1))
      for (const fe of ch.features) {
        if (fe.kind !== 'bell') continue;
        const by = fe.y - fe.h;
        const d = Math.hypot(fe.x - this.ox, by - this.oy);
        if (d > this.reach + 2) continue;
        const q = t - (this.t0 + d / RING_SPEED);
        if (q < 0 || q > 0.2) continue;
        const [bx, byy] = S(v, fe.x, by);
        const L = Math.round(2 + 3 * (1 - q / 0.2));
        for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 0.3], [1, 0.3]] as const) {
          const sx = bx + Math.round(dx * v.u * 0.45),
            sy = byy + Math.round(dy * v.u * 0.3);
          line(g, sx, sy, sx + Math.round(dx * L), sy + Math.round(dy * L), '#fff1ce');
        }
      }
  }
  /** Extra swing (radians) for a hanging bell/chain anchored at (x, y): the ring's knock, ringing down. */
  kick(x: number, y: number, t: number) {
    if (!this.init) return 0;
    const d = Math.hypot(x - this.ox, y - this.oy);
    if (d > this.reach + 3) return 0;
    const q = t - (this.t0 + d / RING_SPEED);
    if (q < 0 || q > 2) return 0;
    const amp = (this.huge ? 0.55 : 0.3 + 0.04 * Math.min(4, this.f.power)) * (1 - d / (this.reach + 3));
    return amp * Math.sin(q * 13) * Math.exp(-q * 2.6);
  }
  lights(c: Ctx) {
    const a = c.t - this.t0;
    if (!this.init || a < 0 || a > 0.3) return [];
    return [[this.ox, this.oy, 2.6, 0.6 * (1 - a / 0.3), '#dca4ff'] as [number, number, number, number, string]];
  }
}

export function makeSpell(f: SpellFx, scorch: (s: Scorch) => void): Spell {
  // (sacrifices build theirs in afterimage.ts with their victims named)
  switch (f.soul) {
    case 'Wolf':
      return new WolfSpell(f);
    case 'Storm':
      return new StormSpell(f, scorch);
    case 'Blood':
      return new BloodSpell(f);
    default:
      return new BellSpell(f);
  }
}

/** A small star pop at a world point (pickups, trophy bursts) when the FX atlas is not up. */
export function pop(g: G, x: number, y: number, c = '#fff6dc') {
  px(g, x - 1, y, c, 3, 1);
  px(g, x, y - 1, c, 1, 3);
}
export { disc as pixDisc };
