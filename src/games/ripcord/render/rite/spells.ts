// RIPCORD v4 Rite: the four soul strikes, cast off the hero's soul-glow blade (rig/heroBlade.ts) inside the pixel
// stage, against the real level and the real victims. Each is the blade's form let loose:
//   Maw   = spectral amber jaws gape round each victim and snap shut on the swing's contact (a second snap from power 3).
//   Blood = a serrated crimson saw line rips from the blade tip down the row of foes it bleeds, chest high, and its
//           teeth run along it while it hangs there.
//   Volt  = an arc leaps from the blade tip to a victim and chains victim to victim.
//   Siren = shockwave rings spread from the blade tip; they stun what they pass and rattle hanging bells and chains.
// A compound form (Frenzy, Grinder, Banshee, Feedback) casts both its parents' strikes at once (`makeSpells`). Each
// scales with the strike's power (count, size, reach); a sacrifice's (power ≥ 5) is bigger still. Victims are the
// hero's swing victims for this cast (Blade's planner: the cast's soul, `hits` holds the cast) and die at its contact,
// so the strike lands on the frame the blade does. State is per instance and render-side only.
import { drawFx } from '../rig/fxAtlas';
import { artSprite } from '../rig/foeSprites';
import { heroBlade } from '../rig/heroDraw';
import { isRune, soulsOf } from '../rig/heroBlade';
import { blit, bitmap, disc, dith, fillPoly, hasCanvas, line, makeCanvas, px, releaseCanvas, ring, shadePoly, type Bitmap, type Canvas } from './pix';
import { S, clamp01, floorAt, foeById, hash, liveFoes, rise, step3, type Ctx, type G } from './ctx';

export type Soul = 'Maw' | 'Blood' | 'Volt' | 'Siren';
/** A cast: `soul` is the strike drawn, `lead` the fx's own soul (a compound's other parent matches its swing by it). */
export type SpellFx = { id: number; at: number; soul: Soul; power: number; lead?: Soul };
/** A victim this cast reaches: sim id, the render time it dies (or is struck), and where it was last seen. */
export type Target = { id: number; at: number; x: number; y: number; dead: boolean; seen?: boolean };

export const SPELL_LIFE: Record<Soul, number> = { Maw: 1.0, Volt: 0.9, Blood: 1.0, Siren: 1.05 };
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
const STAR: Bitmap = bitmap(['.y.', 'yly', '.y.']);

/** Swing victims of this cast from Blade's plan (the cast's soul, the cast's time in `hits`). */
function castVictims(c: Ctx, f: SpellFx): Array<{ id: number; at: number }> {
  const out: Array<{ id: number; at: number }> = [];
  const soul = f.lead ?? f.soul;
  for (const st of c.frame.strikes) {
    const hits = (st as { hits?: number[] }).hits;
    if (st.soul !== soul || !hits || !hits.some((h) => Math.abs(h - f.at) < 1e-6)) continue;
    for (const id of st.dead ?? []) out.push({ id, at: st.contactAt });
  }
  return out;
}

/** The blade's tip (world, y up): the rig's drawn frame when it is this frame's hero, else ahead of his chest. */
export function tipOf(c: Ctx): [number, number] {
  const h = c.frame.hero;
  const b = heroBlade();
  if (b && Math.abs(b.t - c.frame.t) < 0.1 && Math.hypot(b.tip[0] - h.x, b.tip[1] - h.y) < 3) return [b.tip[0], b.tip[1]];
  return [h.x + (h.vx < -1 ? -1 : 1) * 1.1, h.y + 0.75];
}

/** Live foes on the stage, and in its play area top to bottom (a flier above the frame is no target). */
function onStage(c: Ctx) {
  return liveFoes(c).filter((p) => {
    const y = S(c.v, p.x, p.y + 0.5)[1];
    return y > 4 && y < c.ph - 2;
  });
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
      for (const v of castVictims(c, this.f))
        if (!this.targets.some((t) => t.id === v.id)) {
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

// ---------------------------------------------------------------- Maw
/** Seconds: the jaws gape in ahead of the contact, snap shut over the last SNAP of it, hold, then fade. A second snap
 *  (power 3+) worries the victim RESNAP later. */
export const GAPE = 0.2,
  SNAP = 0.05,
  RESNAP = 0.15,
  JAW_HOLD = 0.07,
  JAW_FADE = 0.15;
/** The spectral jaw: Maw amber, lit along its crest, its inside deep; bone-white teeth; a hot eye. */
const JAW = { body: '#ffa630', hi: '#ffd58a', lo: '#c46a12', deep: '#5a2604', tooth: '#fff4dc', eye: '#fffbe8' };
/** Jaw outlines (local: x forward from the hinge, y down, in jaw radii). */
const UPPER = [0, 0.06, 0.04, -0.3, 0.34, -0.44, 0.78, -0.36, 1.1, -0.18, 1.2, -0.02, 1.02, 0.03, 0.2, 0.05];
const LOWER = [0, -0.02, 1.0, -0.02, 1.1, 0.05, 0.92, 0.2, 0.42, 0.28, 0.06, 0.2];
type Bite = { id: number; at: number; x: number; y: number; dir: number; R: number; snaps: number };
export const bitesFor = (power: number) => (power >= 3 ? 2 : 1);
/** 0 shut .. 1 wide at `a` s from the (first) contact. */
export function jawOpen(a: number, snaps: number): number {
  if (a < -SNAP) return 0.6 + 0.4 * clamp01((a + GAPE) / (GAPE - SNAP));
  if (a < 0) return (-a / SNAP) ** 2;
  if (a < (snaps - 1) * RESNAP) {
    const q = a % RESNAP;
    if (q < 0.04) return 0;
    if (q < RESNAP - SNAP) return 0.5 * ((q - 0.04) / (RESNAP - SNAP - 0.04));
    return 0.5 * ((RESNAP - q) / SNAP) ** 2;
  }
  return 0;
}
export class MawSpell extends Spell {
  bites: Bite[] = [];
  draw(c: Ctx, layer: 'back' | 'front') {
    if (layer !== 'front') return;
    this.track(c);
    const { frame, t, v, g } = c;
    for (const tg of this.targets)
      if (tg.seen && !this.bites.some((b) => b.id === tg.id))
        this.bites.push({ id: tg.id, at: Math.max(this.f.at + 0.04, tg.at), x: tg.x, y: tg.y + 0.55, dir: tg.x >= frame.hero.x ? 1 : -1, R: this.huge ? 0.95 : 0.72, snaps: bitesFor(this.f.power) });
    if (!this.init && t >= this.f.at + 0.06) {
      this.init = true;
      // nothing to bite: the jaws snap shut on the air off the blade tip
      if (!this.bites.length) {
        const [x, y] = tipOf(c);
        this.bites.push({ id: -1, at: this.f.at + 0.12, x: x + (x >= frame.hero.x ? 0.3 : -0.3), y, dir: x >= frame.hero.x ? 1 : -1, R: 0.5, snaps: 1 });
      }
    }
    for (const b of this.bites) {
      if (b.id >= 0 && t < b.at) {
        const p = foeById(frame, b.id);
        if (p) {
          b.x = p.x;
          b.y = p.y + 0.55;
        }
      }
      const a = t - b.at;
      const shut = (b.snaps - 1) * RESNAP + JAW_HOLD;
      if (a < -GAPE || a > shut + JAW_FADE) continue;
      const alpha = step3(Math.min(clamp01((a + GAPE) / 0.06), 1 - clamp01((a - shut) / JAW_FADE)));
      if (alpha <= 0) continue;
      const Rp = b.R * v.u;
      // it lunges in from the hero's side as it gapes; after, it rises as it fades
      const lunge = c.m ? (1 - clamp01((a + GAPE) / (GAPE - SNAP))) * 0.5 * Rp : 0;
      const lift = c.m && a > shut ? (a - shut) * 2.2 * v.u : 0;
      const [sx, sy] = S(v, b.x, b.y);
      const hx = sx - b.dir * (0.58 * Rp + lunge),
        hy = sy - lift;
      const th = jawOpen(a, b.snaps) * 0.72;
      const prev = g.globalAlpha;
      g.globalAlpha = prev * alpha;
      jaw(g, hx, hy, b.dir, Rp, th * 0.85, LOWER, false);
      jaw(g, hx, hy, b.dir, Rp, -th, UPPER, true);
      g.globalAlpha = prev;
      // the bite: blood off a real victim on each snap, a star where it closes
      if (b.id >= 0)
        for (let k = 0; k < b.snaps; k++) {
          const q = a - k * RESNAP;
          if (q >= 0 && q < 0.14) drawFx(g, 'blood2', sx, sy, v.u, { scale: k ? 0.35 : 0.5, alpha: 1 - q / 0.14 });
        }
      if (a >= 0 && a < 0.08 && c.m) drawFx(g, 'star', sx + b.dir * Math.round(Rp * 0.2), sy, v.u, { scale: this.huge ? 0.55 : 0.38, alpha: 1 - a / 0.08 });
    }
  }
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    for (const b of this.bites) {
      const a = c.t - b.at;
      if (a < -0.06 || a > 0.3) continue;
      out.push([b.x, b.y, this.huge ? 1.6 : 1.2, Math.min(rise(a + 0.06), 1 - a / 0.3) * 0.55, '#ffa630']);
    }
    return out;
  }
}

/** One jaw (upper or lower) hinged at (hx, hy), opening by `rot` (rad, y down), mirrored for `dir` -1: an ink rim, the
 *  amber body banded from crest to gum, a row of teeth along the lip (a long fang at the front), the eye on the upper. */
function jaw(g: G, hx: number, hy: number, dir: number, Rp: number, rot: number, shape: readonly number[], upper: boolean) {
  const cs = Math.cos(rot),
    sn = Math.sin(rot);
  const to = (lx: number, ly: number): [number, number] => [hx + dir * (lx * cs - ly * sn) * Rp, hy + (lx * sn + ly * cs) * Rp];
  const pts: number[] = [];
  for (let i = 0; i < shape.length; i += 2) pts.push(...to(shape[i], shape[i + 1]));
  for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) fillPoly(g, pts.map((p, i) => p + (i & 1 ? oy : ox)), JAW.deep);
  shadePoly(g, pts, (x, y) => {
    const dx = ((x + 0.5 - hx) * dir) / Rp,
      dy = (y + 0.5 - hy) / Rp;
    const lx = dx * cs + dy * sn,
      ly = -dx * sn + dy * cs;
    if (upper) {
      if (Math.hypot(lx - 0.32, ly + 0.24) < 0.065) return JAW.eye;
      if (ly > -0.06) return JAW.deep;
      return ly < -0.3 ? JAW.hi : ly < -0.15 ? JAW.body : JAW.lo;
    }
    if (ly < 0.05) return JAW.deep;
    return ly > 0.19 ? JAW.lo : JAW.body;
  });
  // teeth along the lip, pointing into the mouth
  const s = upper ? 1 : -1;
  for (let lx = 0.34; lx < 1.0; lx += 0.16) {
    const fang = lx > 0.9;
    const L = (fang ? 0.24 : 0.13) * s,
      w = fang ? 0.06 : 0.045;
    const a = to(lx - w, upper ? 0.02 : -0.01),
      b = to(lx + w, upper ? 0.02 : -0.01),
      tip = to(lx, L);
    fillPoly(g, [a[0], a[1], b[0], b[1], tip[0], tip[1]], JAW.tooth);
  }
}

// ---------------------------------------------------------------- Blood
/** The saw: a crimson strip lit on its upper edge, dark under, pale teeth along its top. */
const SAW = { core: '#e8203a', hi: '#ff8a96', lo: '#8a0a22', tooth: '#ffd6dc' };
const PROPS = new Set(['masonry', 'cage', 'mirror']);
/** The saw's head runs SAW_SPEED u/s from the blade tip down the row; the line hangs SAW_STAY s after it has run, then
 *  draws in from the hero's end over SAW_FADE s. */
export const SAW_SPEED = 40,
  SAW_STAY = 0.14,
  SAW_FADE = 0.16;
type SawNode = { id: number; x: number; y: number; d: number };
export class BloodSpell extends Spell {
  nodes: SawNode[] = [];
  t0 = Infinity;
  len = 0;
  private path: Array<[number, number]> = [];
  draw(c: Ctx, layer: 'back' | 'front') {
    if (layer !== 'front') return;
    this.track(c);
    const { frame, t, v, g } = c;
    if (!this.init && (t >= this.f.at - 0.02 || this.targets.length)) {
      this.init = true;
      this.plan(c);
    }
    if (!this.nodes.length) return;
    // until the head passes a foe, the line bends to where it stands (chest high)
    if (t < this.t0 + this.len / SAW_SPEED)
      for (const n of this.nodes) {
        if (t >= this.t0 + n.d / SAW_SPEED) continue;
        const p = foeById(frame, n.id);
        if (p) {
          n.x = p.x;
          n.y = p.y + 0.5;
        }
      }
    if (t < this.t0) {
      const h = frame.hero;
      const dir = h.vx < -1 ? -1 : 1;
      const [ox, oy] = tipOf(c);
      this.path[0] = (ox - h.x) * dir < 0.3 ? [h.x + dir * 0.6, h.y + 0.7] : [ox, oy];
    }
    this.relay();
    const a = t - this.t0;
    if (a < 0) return;
    const run = this.len / SAW_SPEED;
    const head = Math.min(this.len, a * SAW_SPEED);
    const tail = clamp01((a - run - SAW_STAY) / SAW_FADE) * this.len;
    if (tail >= this.len) return;
    const w = this.huge ? 3 : 2;
    const march = c.m ? Math.floor(t * 50) : 0;
    let d0 = 0;
    for (let i = 1; i < this.path.length; i++) {
      const [ax, ay] = this.path[i - 1],
        [bx, by] = this.path[i];
      const segL = Math.hypot(bx - ax, by - ay);
      const lo = Math.max(tail, d0),
        hi = Math.min(head, d0 + segL);
      if (hi > lo && segL > 1e-6) {
        const p0 = S(v, ax + ((bx - ax) * (lo - d0)) / segL, ay + ((by - ay) * (lo - d0)) / segL);
        const p1 = S(v, ax + ((bx - ax) * (hi - d0)) / segL, ay + ((by - ay) * (hi - d0)) / segL);
        sawStrip(g, p0, p1, w, march);
      }
      d0 += segL;
    }
    // the head: a hot burr while it runs
    if (head < this.len) {
      const [hx, hy] = this.at(head);
      const [sx, sy] = S(v, hx, hy);
      disc(g, sx, sy, Math.max(2, v.u * (this.huge ? 0.2 : 0.14)), SAW.hi);
      disc(g, sx, sy, Math.max(1, v.u * 0.07), '#fff4f4');
    }
    // each foe it passes bleeds
    for (const n of this.nodes) {
      const q = t - (this.t0 + n.d / SAW_SPEED);
      if (q < 0 || q > 0.16) continue;
      const [sx, sy] = S(v, n.x, n.y);
      drawFx(g, 'blood2', sx, sy, v.u, { scale: 0.5, alpha: 1 - q / 0.16 });
    }
  }
  /** Pick the row: the cast's victims, then every unarmoured foe ahead the sim bleeds, nearest first. */
  private plan(c: Ctx) {
    const { frame } = c;
    const h = frame.hero;
    const dir = h.vx < -1 ? -1 : 1;
    // from the blade tip, or from ahead of his chest while the blade is wound up behind him
    let [ox, oy] = tipOf(c);
    if ((ox - h.x) * dir < 0.3) [ox, oy] = [h.x + dir * 0.6, h.y + 0.7];
    const n = this.huge ? 11 : 4 + Math.min(4, Math.round(this.f.power));
    const named = this.forced ? this.targets.map((q) => foeById(frame, q.id)).filter((p) => !!p) : [];
    const cast = new Set(this.targets.map((q) => q.id));
    const list = (this.forced ? named : onStage(c).filter((p) => cast.has(p.id) || (!PROPS.has(p.kind) && (!(p as { armor?: boolean }).armor || p.kind === 'brute') && (p.x - h.x) * dir > -0.3)))
      .sort((a, b) => Math.abs(a.x - h.x) - Math.abs(b.x - h.x))
      .slice(0, this.forced ? 32 : n)
      .sort((a, b) => (a.x - b.x) * dir);
    if (!list.length) return;
    this.path = [[ox, oy]];
    for (const p of list) this.nodes.push({ id: p.id, x: p.x, y: p.y + 0.5, d: 0 });
    this.relay();
    // the head reaches the cast's first victim on its contact
    let t0 = this.f.at + 0.03;
    for (const tg of this.targets) {
      const nd = this.nodes.find((q) => q.id === tg.id);
      if (nd) t0 = Math.max(t0, tg.at - nd.d / SAW_SPEED);
    }
    this.t0 = Math.min(t0, this.f.at + 0.3);
  }
  /** Rebuild the polyline (tip → foes → a run past the last) and each foe's distance along it. */
  private relay() {
    if (!this.path.length || !this.nodes.length) return;
    const pts: Array<[number, number]> = [this.path[0]];
    let d = 0;
    for (const n of this.nodes) {
      const [px0, py0] = pts[pts.length - 1];
      d += Math.hypot(n.x - px0, n.y - py0);
      n.d = d;
      pts.push([n.x, n.y]);
    }
    const last = this.nodes[this.nodes.length - 1];
    const dir = last.x >= pts[0][0] ? 1 : -1;
    pts.push([last.x + dir * 0.9, last.y]);
    this.path = pts;
    this.len = d + 0.9;
  }
  private at(dist: number): [number, number] {
    let d0 = 0;
    for (let i = 1; i < this.path.length; i++) {
      const [ax, ay] = this.path[i - 1],
        [bx, by] = this.path[i];
      const L = Math.hypot(bx - ax, by - ay);
      if (dist <= d0 + L || i === this.path.length - 1) {
        const k = L > 1e-6 ? clamp01((dist - d0) / L) : 0;
        return [ax + (bx - ax) * k, ay + (by - ay) * k];
      }
      d0 += L;
    }
    return this.path[0];
  }
  /** When the saw's head passes foe `id` (render time), else undefined. */
  passAt(id: number): number | undefined {
    const n = this.nodes.find((q) => q.id === id);
    return n && Number.isFinite(this.t0) ? this.t0 + n.d / SAW_SPEED : undefined;
  }
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    const a = c.t - this.t0;
    if (!(a >= 0) || a > this.len / SAW_SPEED + 0.2) return out;
    const [x, y] = this.at(Math.min(this.len, a * SAW_SPEED));
    out.push([x, y, 1.1, 0.5 * Math.min(rise(a), 1 - clamp01((a - this.len / SAW_SPEED) / 0.2)), '#ff4869']);
    return out;
  }
}

/** A saw strip from p0 to p1 (stage px): `w` px of crimson core, a lit line over it, a dark line under, and teeth on
 *  top every 4 px, a sawtooth leaning the way it runs, marching along it. */
function sawStrip(g: G, p0: [number, number], p1: [number, number], w: number, march: number) {
  const dx = p1[0] - p0[0],
    dy = p1[1] - p0[1];
  const L = Math.max(Math.abs(dx), Math.abs(dy));
  if (L < 1) return;
  const ux = dx / L,
    uy = dy / L;
  const fwd = dx >= 0 ? 1 : -1;
  for (let i = 0; i <= L; i++) {
    const x = Math.round(p0[0] + ux * i),
      y = Math.round(p0[1] + uy * i);
    px(g, x, y - 1, SAW.hi, 1, 1);
    px(g, x, y, SAW.core, 1, w);
    px(g, x, y + w, SAW.lo, 1, 1);
    const k = (((x * fwd + march) % 4) + 4) % 4;
    if (k === 0) px(g, x, y - 3, SAW.tooth, 1, 2);
    else if (k === 1) px(g, x, y - 2, SAW.tooth, 1, 1);
  }
}

// ---------------------------------------------------------------- Volt
/** Seconds between hops of the chain, and an arc's life (white-hot for ARC_HOT, then its channel flickers out). */
export const HOP_S = 0.04,
  ARC_LIFE = 0.3,
  ARC_HOT = 0.1;
type Link = { id: number; at: number; x: number; y: number; seed: number };
export class VoltSpell extends Spell {
  links: Link[] = [];
  private plan(c: Ctx) {
    const { frame } = c;
    const seen = this.targets.filter((q) => q.seen).sort((a, b) => a.at - b.at || Math.abs(a.x - frame.hero.x) - Math.abs(b.x - frame.hero.x));
    // the hops through the cast's victims land so the last lands on the contact
    const first = seen.length ? seen[0].at - HOP_S * (seen.length - 1) : this.f.at + 0.04;
    let at = Math.max(this.f.at + 0.02, first);
    for (const tg of seen) {
      this.links.push({ id: tg.id, at, x: tg.x, y: tg.y + 0.5, seed: this.f.id * 31 + tg.id });
      at += HOP_S;
    }
    // Spare hops: the strike's power arcs on to the nearest foes the blade didn't reach (the sim hits them). Never an
    // arc into empty air: no foe, no hop.
    const spare = this.forced ? 0 : Math.max(0, Math.min(this.huge ? 8 : 5, Math.round(this.f.power) + 2) - this.links.length);
    const left = onStage(c).filter((p) => !this.links.some((l) => l.id === p.id));
    const [tx, ty] = tipOf(c);
    for (let k = 0; k < spare && left.length; k++) {
      const from = this.links.length ? this.links[this.links.length - 1] : { x: tx, y: ty };
      let best = -1,
        bd = 7;
      left.forEach((p, i) => {
        const d = Math.hypot(p.x - from.x, p.y + 0.5 - from.y);
        if (d < bd) (bd = d), (best = i);
      });
      if (best < 0) break;
      const p = left.splice(best, 1)[0];
      this.links.push({ id: p.id, at, x: p.x, y: p.y + 0.5, seed: this.f.id * 17 + k });
      at += HOP_S;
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
    const tip = tipOf(c);
    for (let i = 0; i < this.links.length; i++) {
      const b = this.links[i];
      if (t < b.at) {
        const p = foeById(c.frame, b.id);
        if (p) {
          b.x = p.x;
          b.y = p.y + 0.5;
        }
      }
      const a = t - b.at;
      if (a < -0.035 || a > ARC_LIFE) continue;
      const from = i ? this.links[i - 1] : { x: tip[0], y: tip[1] };
      const [x0, y0] = S(v, from.x, from.y);
      const [x1, y1] = S(v, b.x, b.y);
      const flick = Math.floor(Math.max(0, a) * 15);
      const pts = arcPath(x0, y0, x1, y1, b.seed + flick * 7, v.u);
      if (a < 0) {
        // the leader: a thin flicker feeling out from the last link a frame before the hop
        const upto = Math.floor(pts.length * 0.55) & ~1;
        for (let k = 2; k < upto; k += 2) line(g, pts[k - 2], pts[k - 1], pts[k], pts[k + 1], '#75f5fa');
        continue;
      }
      if (a < ARC_HOT) {
        const w = this.huge ? 4 : 3;
        for (let k = 2; k < pts.length; k += 2) line(g, pts[k - 2], pts[k - 1], pts[k], pts[k + 1], '#3aa6e0', w);
        for (let k = 2; k < pts.length; k += 2) line(g, pts[k - 2], pts[k - 1], pts[k], pts[k + 1], '#ffffff', w - 2);
        // two short forks off the channel
        for (let f = 0; f < 2; f++) {
          const k = 2 + f * 4;
          if (k + 1 >= pts.length - 2) break;
          const fx = (hash(b.seed + f * 3 + flick) - 0.5) * v.u * 1.2,
            fy = (hash(b.seed + f * 5 + flick) - 0.5) * v.u * 1.2;
          line(g, pts[k], pts[k + 1], pts[k] + fx, pts[k + 1] + fy, '#75f5fa');
        }
        if (c.m) drawFx(g, 'star', x1, y1, v.u, { scale: this.huge ? 0.7 : 0.45 });
      } else {
        const cover = 1 - (a - ARC_HOT) / (ARC_LIFE - ARC_HOT);
        for (let k = 2; k < pts.length; k += 2) if (hash(k + flick) < cover) line(g, pts[k - 2], pts[k - 1], pts[k], pts[k + 1], k & 2 ? '#75f5fa' : '#2f8fc4');
        drawFx(g, 'sparks1', x1, y1, v.u, { scale: 0.5, alpha: cover });
      }
    }
  }
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    for (const b of this.links) {
      const a = c.t - b.at;
      if (a < 0 || a > ARC_LIFE) continue;
      out.push([b.x, b.y, this.huge ? 1.8 : 1.4, Math.min(rise(a), 1 - a / ARC_LIFE) * 0.7, '#9ff8ff']);
    }
    return out;
  }
}

/** A jagged arc from (x0, y0) to (x1, y1), stage px: flat [x, y, …], ends pinned, jitter across it seeded. */
export function arcPath(x0: number, y0: number, x1: number, y1: number, seed: number, u: number): number[] {
  const L = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(3, Math.min(16, Math.round(L / (u * 0.4))));
  const nx = L > 0 ? -(y1 - y0) / L : 0,
    ny = L > 0 ? (x1 - x0) / L : 1;
  const pts: number[] = [];
  let drift = 0;
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    drift += (hash(seed + i * 1.37) - 0.5) * u * 0.6;
    drift *= 0.75;
    const j = i === 0 || i === n ? 0 : drift * Math.sin(Math.PI * k) * 1.4;
    pts.push(Math.round(x0 + (x1 - x0) * k + nx * j), Math.round(y0 + (y1 - y0) * k + ny * j));
  }
  return pts;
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

// ---------------------------------------------------------------- Sacrifice bolts (afterimage.ts)
/** A scorch mark left on a platform top (world). */
export type Scorch = { x: number; y: number; w: number; at: number };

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

// ---------------------------------------------------------------- Siren
export const RING_SPEED = 15;
export class SirenSpell extends Spell {
  ox = 0;
  oy = 0;
  t0 = 0;
  reach = 7;
  draw(c: Ctx, layer: 'back' | 'front') {
    if (layer !== 'front') return;
    this.track(c);
    const { frame, t, v, g } = c;
    if (!this.init) {
      this.init = true;
      [this.ox, this.oy] = tipOf(c);
      const first = this.targets.reduce((m, q) => Math.min(m, q.at), Infinity);
      this.t0 = Number.isFinite(first) ? Math.max(this.f.at, first - 0.08) : this.f.at;
      this.reach = this.huge ? 12 : 6 + Math.min(4, this.f.power);
    }
    const a = t - this.t0;
    if (a < 0) return;
    const [ox, oy] = S(v, this.ox, this.oy);
    // the blade tip rings: a hot point that throbs out as the first ring leaves it
    if (a < 0.16) disc(g, ox, oy, Math.max(1.5, v.u * 0.16 * (1 - a / 0.16)), '#fff1ce');
    const rings = this.huge || this.f.power >= 3 ? 3 : 2;
    const clip = [0, 0, c.W, c.ph];
    for (let k = 0; k < rings; k++) {
      const r = RING_SPEED * (a - k * 0.09);
      if (r <= 0 || r > this.reach) continue;
      const R = r * v.u;
      const cover = 1 - (r / this.reach) ** 2;
      ring(g, ox, oy, R, R, k ? '#dca4ff' : '#fff1ce', 1, cover, clip);
      ring(g, ox, oy, R - 1, R - 1, '#b45cff', this.huge ? 2 : 1, cover, clip);
      ring(g, ox, oy, R - (this.huge ? 3 : 2), R - (this.huge ? 3 : 2), '#6a3a9c', 1, cover * 0.6, clip);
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
    return [[this.ox, this.oy, 2.2, 0.55 * Math.min(rise(a), 1 - a / 0.3), '#b45cff'] as [number, number, number, number, string]];
  }
}

function spellOf(f: SpellFx): Spell {
  switch (f.soul) {
    case 'Maw':
      return new MawSpell(f);
    case 'Volt':
      return new VoltSpell(f);
    case 'Blood':
      return new BloodSpell(f);
    default:
      return new SirenSpell(f);
  }
}
/** The strikes a cast lets loose: its form's (`rune`, the strike's form when it isn't the fx's soul), both parents'
 *  for a compound. (Sacrifices build theirs in afterimage.ts with their victims named.) */
export function makeSpells(f: SpellFx & { rune?: unknown }): Spell[] {
  const souls = isRune(f.rune) ? soulsOf(f.rune) : [f.soul];
  return souls.map((soul) => spellOf({ id: f.id, at: f.at, power: f.power, soul, lead: f.soul }));
}

/** A small star pop at a world point (pickups, trophy bursts) when the FX atlas is not up. */
export function pop(g: G, x: number, y: number, c = '#fff6dc') {
  px(g, x - 1, y, c, 3, 1);
  px(g, x, y - 1, c, 1, 3);
}
export { disc as pixDisc };
