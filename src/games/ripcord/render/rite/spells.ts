// RIPCORD v3 Rite: the four soul strikes, drawn inside the pixel stage against the real level and the real victims.
//   Wolf  = a pack of spectral gold hounds (Bestiary's hound, ally-gilded) bounding along the platforms into the foes.
//   Storm = pixel lightning from above the frame onto each victim, a scorch on the platform and a flash in the light.
//   Blood = spikes erupting from the platform top under each victim (the bleed kills while they are impaled).
//   Bell  = a pixel shockwave ring from the halo that rattles the hanging bells and chains and stuns what it passes.
// Each scales with the strike's power (count, size, reach); a sacrifice's (power ≥ 5) is bigger still. Victims are the
// hero's swing victims for this cast (Blade's planner: same soul, `hits` holds the cast) and die at its contact, so the
// strike lands on the frame the blade does. State is per instance and render-side only.
import { drawFx } from '../rig/fxAtlas';
import { artSprite } from '../rig/foeSprites';
import { beam, blit, bitmap, disc, dith, line, px, ring, type Bitmap } from './pix';
import { S, clamp01, easeOut, floorAt, foeById, hash, liveFoes, soulOf, step3, type Ctx, type G } from './ctx';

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
export class WolfSpell extends Spell {
  hounds: Hound[] = [];
  draw(c: Ctx, layer: 'back' | 'front') {
    if (layer !== 'front') return;
    this.track(c);
    const { frame, t, v, g } = c;
    if (!this.init) {
      this.init = true;
      const n = this.huge ? 7 : Math.max(2, Math.min(5, 1 + Math.round(this.f.power)));
      const h = frame.hero;
      const gy = h.grounded ? h.y : (floorAt(frame.level, h.x, h.y)?.top ?? h.y);
      for (let j = 0; j < n; j++) {
        const x0 = h.x - 1.1 - 0.95 * j - hash(this.f.id + j) * 0.3;
        const born = this.f.at + 0.05 * j;
        const seen = this.targets.filter((q) => q.seen);
        const tg = seen.length ? seen[j % seen.length] : null;
        // The lead hounds reach their victim on the swing's contact; the rest pour past.
        const v0 = tg && tg.at > born + 0.05 ? (tg.x + 0.25 - x0) / (tg.at - born) : Math.max(0, h.vx) + 10;
        this.hounds.push({ x0, v: Math.max(8, Math.min(34, v0)), born, y: gy, vy: 0, last: born, target: tg ? tg.id : -1, bit: false });
      }
    }
    for (let j = this.hounds.length - 1; j >= 0; j--) {
      const d = this.hounds[j];
      const age = t - d.born;
      if (age < 0 || age > 1.05) continue;
      const x = d.x0 + d.v * age;
      // Run the platforms: climb onto what is underfoot (spectral hounds take a 1.4 u step in a bound), fall off edges.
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
      const gait = age * 15 + j * 1.7;
      const bob = c.m ? Math.abs(Math.sin(gait)) * 0.24 : 0;
      const tg = this.targets.find((q) => q.id === d.target);
      const biting = !!tg && t >= tg.at - 0.04 && t < tg.at + 0.12;
      if (tg && t >= tg.at && !d.bit) d.bit = true;
      const fade = step3(clamp01((1.05 - age) / 0.25) * clamp01(age / 0.05));
      const [sx, sy] = S(v, x, d.y + bob);
      if (sx < -40 || sx > c.W + 40) continue;
      const lunge = biting || Math.sin(gait) > 0.35;
      // Stepped ghost trail, then the hound.
      if (c.m) for (let k = 2; k >= 1; k--) this.hound(c, sx - Math.round(k * 0.32 * v.u), sy + k, lunge, 0.33 * fade);
      this.hound(c, sx, sy, lunge, fade);
      if (biting && tg) {
        // Claw rakes across the victim, and blood from Blade's atlas.
        const [vx, vy] = S(v, tg.x, tg.y + 0.55);
        const k = clamp01((t - tg.at + 0.04) / 0.16);
        for (let r = 0; r < 3; r++) line(g, vx - 4 + r * 3, vy - 5 + Math.round(k * 2), vx + r * 3, vy + 3 + Math.round(k * 2), r === 1 ? '#fff1ce' : '#ffd576');
        if (t >= tg.at) drawFx(g, 'blood2', vx, vy, v.u, { scale: 0.5, alpha: 1 - (t - tg.at) / 0.12 });
      }
    }
  }
  private hound(c: Ctx, sx: number, sy: number, lunge: boolean, alpha: number) {
    if (alpha <= 0) return;
    const g = c.g;
    const prev = g.globalAlpha;
    g.globalAlpha = prev * alpha;
    const spr = artSprite(lunge ? 'hound-attack' : 'hound-idle', c.v.u, 'ally');
    if (spr) g.drawImage(spr.c, sx - spr.ax, sy - spr.ay);
    else blit(g, HOUND, sx - 7, sy - 8);
    g.globalAlpha = prev;
  }
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    for (const d of this.hounds) {
      const age = c.t - d.born;
      if (age < 0 || age > 1) continue;
      out.push([d.x0 + d.v * age, d.y + 0.4, 1.3, 0.35 * (1 - age), '#ffd576']);
    }
    return out;
  }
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
    // Spare bolts: the strike's power reaches foes the blade didn't, else it scorches the platforms ahead.
    const spare = this.forced ? 0 : Math.max(0, Math.min(this.huge ? 7 : 4, Math.round(this.f.power) + 1) - this.targets.length);
    const others = liveFoes(c).filter((p) => !this.targets.some((t) => t.id === p.id) && p.x > frame.hero.x);
    for (let k = 0; k < spare; k++) {
      const p = others[k];
      const at = this.f.at + 0.05 + 0.07 * k;
      if (p) this.bolts.push({ at, x: p.x, y: p.y, top, seed: this.f.id * 17 + k, ground: false, id: p.id });
      else {
        const x = frame.hero.x + 2.2 + k * 1.7 + hash(this.f.id + k) * 1.2;
        const fl = floorAt(frame.level, x, frame.hero.y + 3);
        if (fl) this.bolts.push({ at, x, y: fl.top, top, seed: this.f.id * 13 + k, ground: true, id: -1 });
      }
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
      if (a < 0 || a > 0.2) continue;
      out.push([b.x, b.y + 0.4, this.huge ? 4.2 : 3.2, (1 - a / 0.2) * 0.9, '#9ff8ff']);
    }
    return out;
  }
  /** 0..1 sky flash this frame (the light pass brightens the stage on a strike). */
  flash(t: number) {
    let k = 0;
    for (const b of this.bolts) {
      const a = t - b.at;
      if (a >= 0 && a < 0.07) k = Math.max(k, 1 - a / 0.07);
    }
    return k * (this.huge ? 0.3 : 0.18);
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
type Bed = { id: number; x: number; top: number; at: number; spikes: Spike[]; rubble: boolean };
export class BloodSpell extends Spell {
  beds: Bed[] = [];
  draw(c: Ctx, layer: 'back' | 'front') {
    if (layer !== 'front') return;
    this.track(c);
    const { frame, t, v, g } = c;
    if (!this.init) {
      this.init = true;
      // Blood opens every foe on the stage (the sim bleeds them); the closest ones first.
      const n = this.huge ? 11 : 4 + Math.min(4, Math.round(this.f.power));
      const hx = frame.hero.x;
      const named = this.forced ? this.targets.map((q) => foeById(frame, q.id)).filter((p) => !!p) : [];
      const list = (this.forced ? named : liveFoes(c))
        .filter((p) => this.forced || p.x > hx - 1)
        .sort((a, b) => Math.abs(a.x - hx) - Math.abs(b.x - hx))
        .slice(0, this.forced ? 32 : n);
      const k = (this.huge ? 1.7 : 1 + 0.1 * Math.min(4, this.f.power)) * (0.9 + 0.1 * Math.min(4, this.f.power));
      list.forEach((p, rank) => {
        const fl = floorAt(frame.level, p.x, p.y);
        if (!fl) return;
        const count = this.huge ? 5 : this.f.power >= 3 ? 4 : 3;
        const spikes: Spike[] = [];
        for (let j = 0; j < count; j++) {
          const r = hash(this.f.id * 7 + p.id * 3 + j);
          spikes.push({
            dx: (j - (count - 1) / 2) * 0.3 + (r - 0.5) * 0.12,
            h: (j === Math.floor(count / 2) ? 1.35 : 0.75 + r * 0.45) * k,
            lean: (j - (count - 1) / 2) * 0.12 + (r - 0.5) * 0.08,
            w: 0.17 + r * 0.06,
          });
        }
        const tg = this.targets.find((q) => q.id === p.id);
        const at = this.forced && tg ? tg.at - 0.05 : this.f.at + 0.05 + 0.045 * rank;
        this.beds.push({ id: p.id, x: p.x, top: fl.top, at, spikes, rubble: true });
      });
      // Nothing to impale: the floor ahead still splits.
      if (!this.beds.length) {
        for (let j = 0; j < 3; j++) {
          const x = hx + 1.8 + j * 1.3;
          const fl = floorAt(frame.level, x, frame.hero.y + 1);
          if (fl) this.beds.push({ id: -1, x, top: fl.top, at: this.f.at + 0.05 + 0.05 * j, spikes: [{ dx: 0, h: 0.9 * k, lean: 0.05, w: 0.19 }, { dx: 0.26, h: 0.55 * k, lean: 0.2, w: 0.15 }], rubble: true });
        }
      }
    }
    for (const b of this.beds) {
      const a = t - b.at;
      // a bed follows its victim until it erupts under it
      if (a < 0 && b.id >= 0) {
        const p = foeById(frame, b.id);
        const fl = p && floorAt(frame.level, p.x, p.y);
        if (p && fl) {
          b.x = p.x;
          b.top = fl.top;
        }
      }
      if (a < 0 || a > 0.78) continue;
      const rise = a < 0.06 ? easeOut(a / 0.06) * 1.15 : a < 0.1 ? 1.15 - 0.15 * ((a - 0.06) / 0.04) : a < 0.58 ? 1 : 1 - clamp01((a - 0.58) / 0.2);
      const [bx, by] = S(v, b.x, b.top);
      // Cracks in the platform top, and rubble kicked up by the eruption.
      const crack = Math.round(v.u * 0.55);
      for (let x = -crack; x <= crack; x++) if (hash(b.x * 5 + x) < 0.55) px(g, bx + x, by + ((x * 7) & 1), '#1a0c18');
      if (a < 0.45 && c.m)
        for (let k = 0; k < 5; k++) {
          const ang = -Math.PI / 2 + (hash(b.id * 9 + k) - 0.5) * 2.2;
          const sp = v.u * (5 + 4 * hash(k + b.x));
          const rx = bx + Math.cos(ang) * sp * a,
            ry = by + Math.sin(ang) * sp * a + 0.5 * 30 * v.u * a * a;
          if (ry < by + 2) px(g, rx, ry, k % 2 ? '#3a2a44' : '#5c4868', 2, 2);
        }
      // The spikes: faceted blood crystal, a lit face toward the light, a dark one away, a pale tip, an ink rim.
      for (const s of b.spikes) {
        const h = s.h * rise * v.u;
        if (h < 2) continue;
        const w = Math.max(2.5, s.w * v.u);
        const x = bx + Math.round(s.dx * v.u);
        const ang = -Math.PI / 2 + Math.atan(s.lean);
        beam(
          g,
          x + 0.5,
          by + 1,
          ang,
          h,
          (q) => w * (1 - q) ** 0.85,
          (q, sd, xx, yy) => (q > 0.84 ? (sd > -0.3 ? '#ffe0e6' : '#ff8a9c') : sd > 0.45 ? '#ff7088' : sd > -0.15 ? (q < 0.18 && dith(xx, yy, 0.5) ? '#9c1030' : '#c8173d') : sd > -0.6 || !dith(xx, yy, 0.5) ? '#7a0c24' : '#4a0616'),
          '#1a0610',
        );
      }
      // Once its victim is down, blood runs down the tallest spike.
      const p = b.id >= 0 ? foeById(frame, b.id) : undefined;
      if ((!p || p.reaction === 'dead') && a > 0.12 && rise > 0.5) {
        const s = b.spikes[Math.floor(b.spikes.length / 2)];
        const h = s.h * rise * v.u;
        for (let k = 0; k < 3; k++) {
          const q = ((a * 1.8 + k * 0.33) % 1) * 0.8;
          const yy = by - Math.round(h * (0.85 - q));
          px(g, bx + Math.round(s.dx * v.u + s.lean * h * (0.85 - q)), yy, '#ff3054');
        }
      }
    }
  }
  /** True while foe `id` stands impaled (its bleed death should split upward). */
  impaled(id: number, t: number) {
    return this.beds.some((b) => b.id === id && t >= b.at && t < b.at + 0.6);
  }
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    for (const b of this.beds) {
      const a = c.t - b.at;
      if (a < 0 || a > 0.5) continue;
      out.push([b.x, b.top + 0.6, 1.4, 0.5 * (1 - a / 0.5), '#ff4869']);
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
