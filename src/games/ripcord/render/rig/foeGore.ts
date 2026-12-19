// RIPCORD v3 Bestiary: gore in world space. A death cleaves the foe into two halves that keep the swing's momentum,
// spurt from the cut, tumble, bounce on the platform they hit and fall into chasms; its recipe throws mask halves,
// teeth, springs, gears, plates or glass; blood/oil confetti lands as decals keyed by solid id + world x, so the
// mess scrolls with the level and stays where it fell. Everything is bounded; the physics is render-side only.
import type { FoePlace, Level, RunFrame, Strike } from '../run/types';
import { BIT_R, cutOf, HEAVY, procOf, RECIPES, ROLLS, type PieceName } from './foeBits';
import { artEntry, hasArt } from './foeArt';
import { lookOf, SPECS, type Look, type Pose } from './foeKinds';
import { M } from './foePix';
import { artBit, artHalf, artSprite, bitSprite, foeHalf, foeSprite } from './foeSprites';

type G = CanvasRenderingContext2D;
export type ToStage = (x: number, y: number) => [number, number];

const GRAV = 20;
const MAX_BODIES = 40,
  MAX_BITS = 170,
  MAX_DROPS = 420,
  MAX_DECALS = 280;

type Body = {
  look: Look;
  pose: Pose;
  angle: number; // sprite-space cut angle
  side: 1 | -1;
  midY: number;
  face: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  va: number;
  facing: 1 | -1;
  r: number;
  age: number;
  spurt: number;
  rest: boolean;
  /** pivot (half centroid) from the feet in sprite units, unflipped, y up */
  px: number;
  py: number;
  /** whole-sprite flash pop (shatter kinds) */
  pop?: boolean;
};
type Piece = { bit: PieceName; r: number; rolls: boolean; heavy: boolean; v: number; x: number; y: number; vx: number; vy: number; a: number; va: number; age: number; rest: boolean };
type Drop = { x: number; y: number; vx: number; vy: number; c: string; fluid: number; age: number; big: boolean };
type Decal = { solid: number; x: number; y: number; w: number; c: string; drip: number };
type Spark = { x: number; y: number; age: number; size: number; a: number };

const FLUID: readonly (readonly string[])[] = [
  ['#ff3054', '#d41a40', '#8a0a2a', '#ff5a74'],
  ['#2c2440', '#1c1628', '#100c1a', '#5a5078'],
  ['#8af8fb', '#ff8cbc', '#ffd86a', '#a68cff'],
  ['#887d98', '#5c5272', '#b8aec6', '#3c344e'],
  ['#fff1a6', '#ebb853', '#ffffff', '#ffd27a'],
];

let rngState = 1;
const rnd = () => {
  rngState = (Math.imul(rngState ^ (rngState >>> 15), 2246822519) + 0x9e3779b9) | 0;
  return ((rngState >>> 0) % 100000) / 100000;
};

/** The gore world. One per renderer (module default below). */
export class Gore {
  bodies: Body[] = [];
  pieces: Piece[] = [];
  drops: Drop[] = [];
  decals: Decal[] = [];
  sparks: Spark[] = [];
  private lastT = NaN;
  motion = 1;
  /** Frame time of the last `advance` (lets drawFoe know whether the fx layer runs). */
  ranAt = -1;

  reset() {
    this.bodies.length = this.pieces.length = this.drops.length = this.decals.length = this.sparks.length = 0;
    this.lastT = NaN;
  }

  /** A foe died: cleave it along the killing strike, burst its recipe and blood. */
  kill(foe: FoePlace, frame: RunFrame, armor: boolean, u: number) {
    const look = lookOf(foe.kind, foe.id);
    const spec = SPECS[look];
    const rec = RECIPES[look];
    const st = strikeFor(foe.id, frame.strikes, frame.t);
    const w = st?.weight ?? 1;
    const dir = foe.x >= frame.hero.x ? 1 : -1;
    const cut = cutOf(st?.kind, w);
    rngState = (foe.id * 2654435761) | 1;
    const facing = foe.facing;
    const mom = { x: (foe.vx ?? 0) * 0.6, y: (foe.vy ?? 0) * 0.6 };
    const mid = spec.mid;
    const pose: Pose = { anim: 'dead', f: 0, armor, id: foe.id };
    // hounds lie along the cut: their halves split front/back
    let angle = look === 'hound' ? Math.PI / 2 - 0.25 : cut.angle;
    // world cut normal (pointing into the upper/forward half), from a line rising toward the travel direction
    const wx = -Math.sin(angle) * dir,
      wy = Math.cos(angle);
    // sprite-space angle: world rising-toward-travel → screen (y down) → sprite (x flips with facing)
    const sa = look === 'hound' ? angle : -angle * dir * facing;
    angle = sa;
    if (rec.halves) {
      for (const side of [1, -1] as const) {
        const up = side === 1;
        const k = up ? 1 : 0.25;
        const [px, py] = pivotOf(look, pose, u, angle, mid, side, rec.fluid === 1 ? M.oil : M.blood);
        this.bodies.push({
          px,
          py,
          look,
          pose,
          angle,
          side,
          midY: mid,
          face: rec.fluid === 1 ? M.oil : M.blood,
          x: foe.x + px * facing,
          y: foe.y + py,
          vx: mom.x + dir * cut.launch * k + wx * side * 0.8 + (rnd() - 0.5) * 0.6,
          vy: mom.y + (up ? cut.lift : 0.6) + wy * side * 0.6 + rnd() * 0.5,
          a: 0,
          va: -dir * cut.spin * (up ? 1 : 0.35) * (0.8 + rnd() * 0.4),
          facing,
          r: up ? (spec.h - mid) * 0.4 : mid * 0.45,
          age: 0,
          spurt: up ? 0.45 : 0.75,
          rest: false,
        });
      }
    } else if (this.motion) {
      this.bodies.push({ look, pose, angle: 0, side: 1, midY: mid, face: M.blood, x: foe.x, y: foe.y, vx: 0, vy: 0, a: 0, va: 0, facing, r: 0.3, age: 0, spurt: 0, rest: true, pop: true, px: 0, py: 0 });
    }
    while (this.bodies.length > MAX_BODIES) {
      const i = this.bodies.findIndex((q) => q.rest);
      this.bodies.splice(i >= 0 ? i : 0, 1);
    }
    // pieces
    const scale = 1 + (w - 1) * 0.35;
    for (const [bit, n] of armor && rec.armorBits ? [...rec.bits, ...rec.armorBits] : rec.bits) {
      const count = Math.max(1, Math.round(n * (bit === 'glass' ? scale : 1)));
      for (let i = 0; i < count; i++) {
        const hy = bit.startsWith('mask') || bit === 'helm' || bit === 'halo' || bit === 'cyanHalo' || bit === 'skull' || bit === 'jaw' ? spec.h * 0.8 : mid + (rnd() - 0.3) * spec.h * 0.5;
        const sp = (2 + rnd() * 4.5) * scale;
        const ang = (rnd() - 0.5) * 2.1 + (bit === 'halo' || bit === 'cyanHalo' ? 0.9 : 0.25);
        this.addPiece({
          ...pieceClass(bit),
          v: i + foe.id,
          x: foe.x + (rnd() - 0.5) * 0.3,
          y: foe.y + hy,
          vx: mom.x + dir * Math.cos(ang) * sp + (bit === 'maskL' ? -1.2 : bit === 'maskR' ? 1.2 : 0),
          vy: mom.y + Math.abs(Math.sin(ang)) * sp + 2.5,
          a: rnd() * 6.28,
          va: (rnd() - 0.5) * 30,
          age: 0,
          rest: false,
        });
      }
    }
    // the burst: confetti fanned along the swing
    const nDrops = Math.round(rec.drops * (1 + 0.6 * (w - 1)));
    for (let i = 0; i < nDrops; i++) {
      const ang = (rnd() - 0.5) * 2.4 + 0.35;
      const sp = (1.5 + rnd() * 6) * (1 + (w - 1) * 0.3);
      this.addDrop(foe.x + (rnd() - 0.5) * 0.2, foe.y + mid + (rnd() - 0.5) * 0.3, dir * Math.cos(ang) * sp + mom.x, Math.sin(ang) * sp + 1.5, rec.fluid, rnd() < 0.3);
    }
    if (rec.fluid === 1) for (let i = 0; i < 12; i++) this.addDrop(foe.x, foe.y + mid, dir * (1 + rnd() * 5), 1 + rnd() * 5, 0, false);
    if (this.motion) this.sparks.push({ x: foe.x - dir * 0.05, y: foe.y + mid + 0.05, age: 0, size: 2 + w, a: angle });
  }

  /** A non-lethal hit: a spray of blood (sparks off armor). */
  hit(foe: FoePlace, frame: RunFrame, armor: boolean) {
    const look = lookOf(foe.kind, foe.id);
    const spec = SPECS[look];
    const st = strikeFor(foe.id, frame.strikes, frame.t);
    const w = st?.weight ?? 1;
    const dir = foe.x >= frame.hero.x ? 1 : -1;
    rngState = (foe.id * 7919 + Math.round(frame.t * 100)) | 1;
    const metal = armor || look === 'knight' || look === 'hound' || look === 'masonry' || look === 'cage' || look === 'mirror';
    const fluid = look === 'wraith' || look === 'mirror' ? 2 : metal ? 4 : RECIPES[look].fluid;
    const n = 8 + w * 5;
    for (let i = 0; i < n; i++) {
      const ang = (rnd() - 0.5) * 1.8 + 0.4;
      const sp = 1.5 + rnd() * 4;
      this.addDrop(foe.x - dir * 0.08, foe.y + spec.mid + 0.1, dir * Math.cos(ang) * sp, Math.sin(ang) * sp + 1, fluid, false);
    }
    if (armor && look === 'knight') this.addPiece({ ...pieceClass('plateC'), v: 1, x: foe.x, y: foe.y + spec.mid, vx: dir * 3, vy: 4, a: 0, va: 20, age: 0, rest: false });
    if (this.motion) this.sparks.push({ x: foe.x - dir * 0.1, y: foe.y + spec.mid + 0.1, age: 0, size: 1 + w, a: 0.6 });
  }

  private addPiece(p: Piece) {
    if (this.pieces.length >= MAX_BITS) {
      // recycle the oldest resting piece, else the oldest
      const i = this.pieces.findIndex((q) => q.rest);
      this.pieces.splice(i >= 0 ? i : 0, 1);
    }
    this.pieces.push(p);
  }
  private addDrop(x: number, y: number, vx: number, vy: number, fluid: number, big: boolean) {
    if (this.drops.length >= MAX_DROPS) this.drops.shift();
    const pal = FLUID[fluid];
    this.drops.push({ x, y, vx, vy, c: pal[Math.floor(rnd() * pal.length)], fluid, age: 0, big });
  }
  private splat(solid: number, x: number, y: number, c: string, big: boolean) {
    for (const d of this.decals)
      if (d.solid === solid && Math.abs(d.x - x) < 0.04) {
        d.w = Math.min(7, d.w + 1);
        if (big && d.drip < 4) d.drip++;
        return;
      }
    if (this.decals.length >= MAX_DECALS) this.decals.shift();
    this.decals.push({ solid, x, y, w: big ? 3 : 1 + Math.floor(rnd() * 2), c, drip: big && rnd() < 0.3 ? 1 : 0 });
  }

  /** Step the world to `frame.t` (frozen during hitstop). Call once per frame. */
  advance(frame: RunFrame) {
    this.ranAt = frame.t;
    if (!(frame.t >= this.lastT) || frame.t - this.lastT > 2) this.lastT = frame.t;
    let dt = Math.min(0.05, frame.t - this.lastT);
    this.lastT = frame.t;
    if (frame.freeze > 0) dt = 0;
    const level = frame.level;
    const floorY = frame.camera.y - 30;
    const left = frame.camera.x - 40;
    while (dt > 1e-6) {
      const h = Math.min(1 / 60, dt);
      dt -= h;
      this.step(h, level);
    }
    // cull what fell out of the world or scrolled far behind
    this.bodies = this.bodies.filter((b) => b.y > floorY && b.x > left && !(b.pop && b.age > 0.09));
    this.pieces = this.pieces.filter((p) => p.y > floorY && p.x > left);
    this.drops = this.drops.filter((d) => d.y > floorY && d.age < 3 && !(d.fluid >= 2 && d.age > 0.9));
    this.decals = this.decals.filter((d) => d.x > left);
    this.sparks = this.sparks.filter((s) => s.age < 0.12);
  }

  private step(h: number, level: Level) {
    for (const b of this.bodies) {
      b.age += h;
      if (b.pop) continue;
      if (b.spurt > 0) {
        b.spurt -= h;
        // fountain out of the cut face, rotating with the half
        const n = rnd() < 0.9 ? 1 : 0;
        for (let i = 0; i < n; i++) {
          const [ox, oy, dx, dy] = this.cutFace(b);
          const sp = 2.5 + rnd() * 3;
          this.addDrop(b.x + ox, b.y + oy, b.vx * 0.5 + dx * sp + (rnd() - 0.5), b.vy * 0.5 + dy * sp + (rnd() - 0.5), b.face === M.oil ? 1 : 0, rnd() < 0.2);
        }
      }
      if (b.rest) continue;
      b.vy -= GRAV * h;
      const py = b.y;
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.a += b.va * h;
      const fl = floorUnder(level, b.x, py - b.r + 0.02);
      if (fl && b.y - b.r <= fl.top && b.vy < 0) {
        b.y = fl.top + b.r;
        if (b.vy < -2.5) {
          b.vy = -b.vy * 0.3;
          b.vx *= 0.6;
          b.va *= 0.5;
          for (let i = 0; i < 4; i++) this.addDrop(b.x, b.y - b.r + 0.02, (rnd() - 0.5) * 3, 1 + rnd() * 2, b.face === M.oil ? 1 : 0, true);
        } else {
          b.vy = 0;
          b.vx *= 0.82;
          b.va *= 0.8;
          // settle toward lying flat
          const flat = Math.round(b.a / (Math.PI / 2)) * (Math.PI / 2);
          b.a += (flat - b.a) * 0.2;
          if (Math.abs(b.vx) < 0.05 && Math.abs(b.va) < 0.3) b.rest = true;
        }
      }
    }
    for (const p of this.pieces) {
      if (p.rest) continue;
      p.age += h;
      p.vy -= GRAV * h;
      const py = p.y;
      const r = p.r * 0.6;
      p.x += p.vx * h;
      p.y += p.vy * h;
      p.a += p.va * h;
      const fl = floorUnder(level, p.x, py - r + 0.02);
      if (fl && p.y - r <= fl.top && p.vy < 0) {
        p.y = fl.top + r;
        const rolls = p.rolls;
        const e = p.heavy ? 0.25 : rolls ? 0.3 : 0.45;
        if (p.vy < -1.6) {
          p.vy = -p.vy * e;
          p.vx *= rolls ? 0.95 : 0.65;
          p.va = rolls ? -p.vx / Math.max(0.05, p.r) : p.va * 0.6;
        } else {
          p.vy = 0;
          p.vx *= rolls ? 0.985 : 0.8;
          p.va = rolls ? -p.vx / Math.max(0.05, p.r) : p.va * 0.7;
          if (Math.abs(p.vx) < (rolls ? 0.08 : 0.15)) {
            p.rest = true;
            if (rolls) p.a = Math.PI / 2; // rings fall flat
          }
        }
      }
    }
    for (const d of this.drops) {
      d.age += h;
      d.vy -= GRAV * h * (d.fluid === 3 ? 0.3 : d.fluid === 4 ? 0.6 : 1);
      if (d.fluid === 3) {
        d.vx *= 0.96;
        d.vy *= 0.96;
      }
      const py = d.y;
      d.x += d.vx * h;
      d.y += d.vy * h;
      if (d.vy < 0) {
        const fl = floorUnder(level, d.x, py + 0.01);
        if (fl && d.y <= fl.top) {
          if (d.fluid <= 1) this.splat(fl.id, d.x, fl.top, d.c, d.big);
          d.age = 99; // consumed
        }
      }
    }
    for (const s of this.sparks) s.age += h;
  }

  /** World offset of a half's cut-face centre from its pivot, and the outward direction. */
  private cutFace(b: Body): [number, number, number, number] {
    const lx = -b.px * b.facing,
      ly = b.midY - b.py;
    const c = Math.cos(b.a),
      si = Math.sin(b.a);
    const ox = lx * c - ly * si,
      oy = lx * si + ly * c;
    // outward = minus the kept side's normal, sprite → world, rotated
    const nxs = Math.sin(b.angle) * -b.side,
      nys = -Math.cos(b.angle) * -b.side;
    const wx = nxs * b.facing,
      wy = -nys;
    return [ox, oy, wx * c - wy * si, wx * si + wy * c];
  }

  /** Decals (behind the actors). */
  drawBack(g: G, frame: RunFrame, u: number, toStage: ToStage) {
    void frame;
    for (const d of this.decals) {
      const [sx, sy] = toStage(d.x, d.y);
      const x = Math.round(sx - d.w / 2),
        y = Math.round(sy);
      g.fillStyle = d.c;
      g.fillRect(x, y, d.w, 1);
      if (d.w >= 3) g.fillRect(x + 1, y - 1, d.w - 2, 1);
      if (d.drip) g.fillRect(x + (d.w >> 1), y + 1, 1, d.drip + 1);
    }
    void u;
  }

  /** Halves, pieces, confetti and hit sparks (in front of the actors). */
  drawFront(g: G, frame: RunFrame, u: number, toStage: ToStage) {
    void frame;
    g.imageSmoothingEnabled = false;
    for (const b of this.bodies) {
      const [sx, sy] = toStage(b.x, b.y);
      if (b.pop) {
        const s = artSprite(`${b.look}-idle`, u, 'flash') ?? foeSprite(b.look, { ...b.pose, anim: 'flinch' }, u, true);
        g.save();
        g.translate(Math.round(sx), Math.round(sy));
        g.scale(b.facing, 1);
        g.drawImage(s.c, -s.ax, -s.ay);
        g.restore();
        continue;
      }
      const s = halfSprite(b, u);
      g.save();
      g.translate(Math.round(sx), Math.round(sy));
      if (b.a) g.rotate(-b.a);
      g.scale(b.facing, 1);
      g.drawImage(s.c, -Math.round(s.px), -Math.round(s.py));
      g.restore();
    }
    for (const p of this.pieces) {
      const s = (hasArt(p.bit) && artBit(p.bit, u, -p.a)) || bitSprite(procOf(p.bit), u, -p.a, p.v);
      const [sx, sy] = toStage(p.x, p.y);
      g.drawImage(s.c, Math.round(sx - s.ax), Math.round(sy - s.ay));
    }
    for (const d of this.drops) {
      const [sx, sy] = toStage(d.x, d.y);
      g.fillStyle = d.c;
      const sz = d.big ? 2 : 1;
      // stretch along fast motion: confetti streak
      const st = Math.min(3, Math.round(Math.hypot(d.vx, d.vy) / 4));
      g.fillRect(Math.round(sx), Math.round(sy), sz + (Math.abs(d.vx) > Math.abs(d.vy) ? st : 0), sz + (Math.abs(d.vy) >= Math.abs(d.vx) ? st : 0));
    }
    for (const s of this.sparks) {
      const [sx, sy] = toStage(s.x, s.y);
      const k = 1 - s.age / 0.12;
      const L = Math.round(s.size * 3 * (0.6 + k));
      const x = Math.round(sx),
        y = Math.round(sy);
      g.fillStyle = k > 0.5 ? '#ffffff' : '#ffd27a';
      g.fillRect(x - L, y, L * 2 + 1, 1);
      g.fillRect(x, y - L, 1, L * 2 + 1);
      g.fillRect(x - 1, y - 1, 3, 3);
      const D = Math.round(L * 0.6);
      for (let i = 1; i < D; i += 2) {
        g.fillRect(x + i, y + i, 1, 1);
        g.fillRect(x - i, y - i, 1, 1);
        g.fillRect(x + i, y - i, 1, 1);
        g.fillRect(x - i, y + i, 1, 1);
      }
    }
  }

  /** Pieces in play (tests/perf). */
  count() {
    return { bodies: this.bodies.length, pieces: this.pieces.length, drops: this.drops.length, decals: this.decals.length };
  }
}

/** Physics class of a piece: radius from the cutout size (or the procedural box), rolling, heavy. */
function pieceClass(bit: PieceName): { bit: PieceName; r: number; rolls: boolean; heavy: boolean } {
  const e = artEntry(bit);
  const pb = procOf(bit);
  const r = e ? (Math.max(e.w, e.h) / e.ref) * 0.5 : BIT_R[pb];
  return { bit, r, rolls: ROLLS.has(pb) && !bit.startsWith('bit'), heavy: HEAVY.has(pb) || bit.startsWith('shield') || bit === 'houndHead' };
}
/** The textured half when the cutout is loaded, else the procedural one. */
export function halfSprite(b: { look: Look; pose: Pose; angle: number; midY: number; side: 1 | -1; face: number }, u: number) {
  return (hasArt(`${b.look}-idle`) && artHalf(`${b.look}-idle`, u, b.angle, b.midY, b.side, b.face === M.oil)) || foeHalf(b.look, b.pose, u, b.angle, b.midY, b.side, b.face);
}

/** A half's spin pivot (its pixel centroid) from the feet, in units (x unflipped, y up). */
function pivotOf(look: Look, pose: Pose, u: number, angle: number, mid: number, side: 1 | -1, face: number): [number, number] {
  if (typeof document === 'undefined') return [Math.sin(angle) * 0.2 * side, mid + Math.cos(angle) * 0.25 * side];
  const s = halfSprite({ look, pose, angle, midY: mid, side, face }, u);
  return [(s.px - s.ax) / u, (s.ay - s.py) / u];
}

/** The newest strike that hits this foe at or before `t` (falls back to any strike naming it). */
export function strikeFor(id: number, strikes: readonly Strike[], t: number): Strike | undefined {
  let best: Strike | undefined;
  for (const s of strikes) {
    if (!s.victims.includes(id)) continue;
    if (!best || (s.contactAt <= t + 0.05 && s.contactAt > best.contactAt)) best = s;
  }
  return best;
}

/** Highest standable surface at x at or below y (null over a chasm). */
export function floorUnder(level: Level, x: number, y: number): { top: number; id: number } | null {
  let best: { top: number; id: number } | null = null;
  for (const c of level.span(x, x))
    for (const s of c.solids) {
      if (x < s.x0 || x > s.x1) continue;
      const top = s.topR === undefined ? s.top : s.top + ((s.topR - s.top) * (x - s.x0)) / Math.max(1e-6, s.x1 - s.x0);
      if (top <= y && (!best || top > best.top)) best = { top, id: s.id };
    }
  return best;
}
