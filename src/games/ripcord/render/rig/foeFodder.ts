// RIPCORD v4 Bestiary: fodder and breakables (Run's presentation-only bodies, run/fodder.ts: negative ids with `fodder`
// or `prop` set). Ids stay, the looks are cyber-metal (bestiary.py, Grok sheets): rat = scrap rat-bot, crow = rotor
// drone, imp = spark gremlin, doll = walker drone, beetle = crawler mine, novice = scavenger kid; urn = oil drum,
// candelabra = neon lamp post, crate = hazard crate, reliquary = loot terminal, skulls = scrap heap, lantern = caged
// work lamp, pew = jersey barrier, gargoyle = auto-turret. Alive, a small cutout moves by its gait (two frames).
// Dead, it flashes its own silhouette white for one frame, holds a short hurt pose when a blade struck it, then dies
// its own way through the gore world: rat-bots burst into gears, springs and oil, drones drop out of the air in
// plates and sparks, gremlins short out, walkers lose their camera heads, mines pop, scavenger kids bleed; props
// shatter into their keyed pieces, lamps blow out in sparks, a loot terminal bursts with motes of data light.
import type { FodderKind, FoePlace, PropKind, RunFrame } from '../run/types';
import { foeHold } from '../run/strikes';
import { artEntry, hasArt, rawArt } from './foeArt';
import { COOLANT, MOTES, strikeFor, type Gore, type ToStage } from './foeGore';
import { artParts, artSprite } from './foeSprites';
import { drawPuppet, hurtPose } from './foePuppet';

type G = CanvasRenderingContext2D;
export type FodderBody = FoePlace & { fodder?: FodderKind; prop?: PropKind };

type Gait = 'scurry' | 'swoop' | 'hop' | 'waddle';
/** How each fodder kind moves (gait, cycle Hz) and dies (bleeds: blood, oil or nothing). */
export const FODDER: Record<FodderKind, { gait: Gait; hz: number; fluid: 'blood' | 'oil' | 'dry' }> = {
  rat: { gait: 'scurry', hz: 7, fluid: 'oil' },
  beetle: { gait: 'scurry', hz: 5.5, fluid: 'oil' },
  crow: { gait: 'swoop', hz: 4.5, fluid: 'oil' },
  imp: { gait: 'hop', hz: 2.6, fluid: 'dry' },
  doll: { gait: 'waddle', hz: 3.2, fluid: 'oil' },
  novice: { gait: 'waddle', hz: 2.6, fluid: 'blood' },
};
/** Keyed pieces a prop never throws (its candle flames: they snuff into smoke instead). */
const NO_PIECE: Partial<Record<PropKind, readonly number[]>> = {};
/** Props whose flame goes out in smoke, and the one that bursts with relic light. */
const FLAME = new Set<PropKind>(['candelabra', 'lantern']);

export const isFodder = (f: FoePlace): f is FodderBody => !!(f as FodderBody).fodder || !!(f as FodderBody).prop;
/** The cutout drawn for a live body this frame (idle or its hop/attack frame), by gait. */
export function fodderArt(f: FodderBody): string {
  if (f.prop) return f.prop;
  const k = f.fodder!;
  const s = Math.max(0, f.reactionS) + ((f.id * 0.37) % 1);
  const spec = FODDER[k];
  if (f.reaction === 'attack' && spec.gait !== 'hop') return `${k}-attack`;
  if (spec.gait === 'scurry') return Math.floor(s * spec.hz * 2) % 2 ? `${k}-attack` : `${k}-idle`;
  // a crow beats its wings: spread two beats, folded one
  if (spec.gait === 'swoop') return Math.floor(s * spec.hz * 3) % 3 === 2 ? `${k}-idle` : `${k}-attack`;
  // the imp's flame flickers between its two frames
  if (spec.gait === 'hop') return Math.floor(s * 8) % 2 ? `${k}-attack` : `${k}-idle`;
  return `${k}-idle`;
}

function shadow(g: G, w: number) {
  g.globalAlpha = 0.35;
  g.fillStyle = '#07040c';
  const sw = Math.max(2, Math.round(w * 0.32));
  g.fillRect(-sw, -1, sw * 2, 2);
  g.globalAlpha = 1;
}

/** Draw a live fodder body or prop at the origin (feet), `u` art px per world unit, y down. False: art not loaded. */
export function drawFodderRig(g: G, f: FodderBody, frame: RunFrame, u: number, motion: number): boolean {
  const name = fodderArt(f);
  const spr = artSprite(name, u, 'plain');
  if (!spr) return false;
  const m = Math.max(0, Math.min(1, motion));
  g.save();
  const tm = g.getTransform();
  if (tm.a === 1 && tm.b === 0 && tm.c === 0 && tm.d === 1) g.setTransform(1, 0, 0, 1, Math.round(tm.e), Math.round(tm.f));
  g.imageSmoothingEnabled = false;
  if (f.prop) {
    shadow(g, spr.w);
    g.drawImage(spr.c, -spr.ax, -spr.ay);
    g.restore();
    return true;
  }
  const spec = FODDER[f.fodder!];
  const s = Math.max(0, f.reactionS) + ((f.id * 0.37) % 1);
  const ph = s * spec.hz * Math.PI * 2;
  if (spec.gait !== 'swoop') shadow(g, spr.w);
  let dy = 0,
    sx = 1,
    sy = 1,
    rot = 0;
  if (spec.gait === 'scurry') dy = Math.floor(s * spec.hz * 2) % 2 ? -1 : 0;
  else if (spec.gait === 'hop') {
    // hops: up on a sine arc, squashed where it lands
    const k = Math.abs(Math.sin(ph / 2));
    dy = -Math.round(k * 0.24 * u * m);
    if (k < 0.25) {
      sx = 1 + 0.12 * m;
      sy = 1 - 0.14 * m;
    }
  } else if (spec.gait === 'waddle') {
    rot = Math.sin(ph) * 0.1 * m;
    dy = Math.abs(Math.sin(ph)) > 0.7 ? -1 : 0;
    if (f.reaction === 'attack') rot = -0.12 * m;
  } else {
    // a swooping crow tilts along its flight path (nose down into the dive)
    const vx = Math.abs(f.vx ?? 4),
      vy = f.vy ?? -2;
    rot = Math.max(-0.55, Math.min(0.55, Math.atan2(-vy, Math.max(0.5, vx)))) * m;
    rot = Math.round(rot / 0.14) * 0.14;
    dy = Math.round(-Math.sin(ph) * 0.03 * u * m);
  }
  g.translate(0, dy);
  g.scale(f.facing, 1);
  if (rot) {
    const my = spr.ay * 0.5;
    g.translate(0, -my);
    g.rotate(rot);
    g.translate(0, my);
  }
  if (sx !== 1 || sy !== 1) g.scale(sx, sy);
  g.drawImage(spr.c, -spr.ax, -spr.ay);
  g.restore();
  return true;
}

// ---------- deaths ----------
type Dying = {
  id: number;
  name: string;
  fodder?: FodderKind;
  prop?: PropKind;
  x: number;
  y: number;
  facing: 1 | -1;
  /** +1: thrown toward +x */
  dir: 1 | -1;
  vx: number;
  vy: number;
  start: number;
  whiteUntil: number;
  breakAt: number;
  struck: boolean;
};
type Wisp = { x: number; y: number; age: number; life: number; seed: number };
/** A death pop: short spokes flying out of the body and thinning (sized to it, in its own colours). */
type Ray = { x: number; y: number; age: number; life: number; r: number; n: number; c: readonly [string, string, string] };
/** Each fodder kind's pop colours (core, body, fading) and the props' dust burst. */
const POP: Record<FodderKind | 'prop' | 'relic', readonly [string, string, string]> = {
  rat: ['#fff2c8', '#e8be5a', '#8a6a3a'], // brass and sparks
  beetle: ['#fff4dc', '#ffb24a', '#8c6a3a'], // the mine's amber flash
  crow: ['#e8f6ff', '#7ae8ff', '#3c4a58'], // drone plates and its lens
  imp: ['#fffbe0', '#ffe066', '#c89a40'], // a short circuit
  doll: ['#eef2f6', '#9ab4c4', '#4c5c6a'], // gunmetal
  novice: ['#fff0dc', '#e05a4a', '#7a2a2a'], // blood
  prop: ['#f6ead6', '#c8b496', '#6c5c4c'], // dust and splinters
  relic: ['#e8fff8', '#7af2ff', '#4cb8d8'], // data light
};

/** The fodder and breakable deaths (one per renderer, beside the gore world it feeds). */
export class Litter {
  dying: Dying[] = [];
  wisps: Wisp[] = [];
  rays: Ray[] = [];
  motion = 1;
  private lastT = NaN;
  constructor(private gore: Gore) {}

  reset() {
    this.dying.length = this.wisps.length = this.rays.length = 0;
    this.lastT = NaN;
  }

  /** A fodder body or prop died this frame: a white frame, a hurt hold if a blade struck it, then its death. */
  kill(f: FodderBody, frame: RunFrame) {
    const st = strikeFor(f.id, frame.strikes, frame.t);
    const m = Math.max(0, Math.min(1, this.motion));
    const hold = st ? Math.max(0, st.contactAt + foeHold(st, m) - frame.t) : 0;
    const flash = m > 0 ? 1 / 30 : 0;
    const vx = f.vx ?? 4,
      vy = f.vy ?? 3;
    const dir: 1 | -1 = st ? (f.x >= frame.hero.x ? 1 : -1) : vx >= 0 ? 1 : -1;
    // props crack at once (a white frame and a shake); struck fodder holds its hurt pose through the victim's hold
    const breakAt = frame.t + (f.prop ? Math.max(flash, Math.min(hold, 0.066)) : Math.max(flash, hold));
    this.dying.push({
      id: f.id,
      name: fodderArt(f),
      ...(f.fodder ? { fodder: f.fodder } : {}),
      ...(f.prop ? { prop: f.prop } : {}),
      x: f.x,
      y: f.y,
      facing: f.facing,
      dir,
      vx,
      vy,
      start: frame.t,
      whiteUntil: frame.t + flash,
      breakAt,
      struck: !!st,
    });
    if (st && m > 0) {
      const h = this.heightOf(fodderArt(f));
      this.gore.spawnPuff('sparks2', [f.x - dir * 0.08, f.y + h * 0.5], 0.07, 0.18, (this.gore.rand() - 0.5) * 0.9, 'c', dir < 0);
    }
  }

  isDying(id: number) {
    return this.dying.some((d) => d.id === id);
  }

  private heightOf(name: string) {
    const e = artEntry(name);
    return e ? e.h / e.ref : 0.5;
  }
  private widthOf(name: string) {
    const e = artEntry(name);
    return e ? e.w / e.ref : 0.5;
  }

  /** Step to the frame (wisps and rays freeze in hitstop; deaths resolve on frame time, like the gore world). */
  advance(frame: RunFrame) {
    if (!(frame.t >= this.lastT) || frame.t - this.lastT > 2) {
      this.lastT = frame.t;
      this.dying = this.dying.filter((d) => d.start <= frame.t + 0.05 && frame.t - d.start < 2);
    }
    let dt = Math.min(0.05, frame.t - this.lastT);
    this.lastT = frame.t;
    if (frame.freeze > 0) dt = 0;
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      if (frame.t >= d.breakAt) {
        this.dying.splice(i, 1);
        this.resolve(d);
      }
    }
    for (const w of this.wisps) {
      w.age += dt;
      w.y += (0.75 - w.age * 0.3) * dt;
      w.x += Math.sin(w.age * 4 + w.seed) * 0.28 * dt;
    }
    for (const r of this.rays) r.age += dt;
    if (this.wisps.length) this.wisps = this.wisps.filter((w) => w.age < w.life);
    if (this.rays.length) this.rays = this.rays.filter((r) => r.age < r.life);
  }

  private resolve(d: Dying) {
    const G = this.gore;
    G.seed(d.id * 2654435761 + 11);
    const r = () => G.rand();
    const h = this.heightOf(d.name),
      w = this.widthOf(d.name);
    const mx = d.vx * 0.45,
      my = Math.max(0.5, d.vy * 0.35);
    const cx = d.x,
      cy = d.y + h * 0.5;
    // the pop: spokes out of the body, as big as it is (every death lands as a beat, however small the body)
    if (this.motion > 0 && d.prop !== 'reliquary') this.rays.push({ x: cx, y: cy, age: 0, life: 0.22, r: Math.max(0.3, Math.max(h, w) * 0.7), n: d.prop ? 6 : 7, c: d.prop ? POP.prop : POP[d.fodder!] });
    if (d.prop) {
      const p = d.prop;
      const skip = NO_PIECE[p] ?? [];
      // its keyed pieces, flung out of its body along the blow and bouncing on the platforms (wood splinters twice)
      const twice = p === 'crate' || p === 'pew' || p === 'urn';
      for (let i = 0; i < 8; i++) {
        const bit = `${p}-p${i}`;
        if (!hasArt(bit) || skip.includes(i)) continue;
        for (let k = 0; k < (twice ? 2 : 1); k++) {
          const ox = (r() - 0.5) * w * 0.7,
            oy = (0.15 + r() * 0.7) * h;
          G.spawnPiece(bit, d.x + ox, d.y + oy, mx * 0.8 + d.dir * (0.8 + r() * 2) + ox * 3, my * 0.8 + 1.5 + r() * 2.6, (r() - 0.5) * 24, i);
        }
      }
      // the urn's own shards are small and dark: a few paler chips make the break read on a dark floor
      // the drum bursts its oil; the turret and scrap heap shed gears; terminals and lamps throw boards and glass
      if (p === 'urn') for (let i = 0; i < 14; i++) G.spawnDrop(cx, cy, mx * 0.5 + d.dir * (1 + r() * 4), 1 + r() * 4, 1, r() < 0.3);
      if (p === 'gargoyle' || p === 'skulls') for (let i = 0; i < 4; i++) G.spawnPiece(`gear${i}`, cx + (r() - 0.5) * w * 0.5, cy, mx + d.dir * r() * 3, my + 2 + r() * 3, (r() - 0.5) * 20, i);
      if (p === 'skulls') G.spawnPiece('skull1', cx, cy, mx + (r() - 0.5) * 5, my + 2 + r() * 3, (r() - 0.5) * 30, 0);
      if (p === 'reliquary' || p === 'lantern' || p === 'candelabra') for (let i = 0; i < 3; i++) G.spawnPiece(p === 'reliquary' ? `board${i}` : 'glass', cx, cy, mx + (r() - 0.5) * 6, my + 2 + r() * 4, (r() - 0.5) * 30, i + 1);
      if (p === 'gargoyle') G.spawnPuff('sparks2', [cx, cy], 0.1, 0.24, r() * 6, 'c', d.dir < 0);
      // dust out of the break
      const dust = p === 'gargoyle' || p === 'crate' || p === 'pew' || p === 'skulls';
      if (dust) {
        for (let i = 0; i < 10; i++) G.spawnDrop(cx + (r() - 0.5) * w * 0.5, cy, mx * 0.5 + (r() - 0.5) * 3, 1 + r() * 3, 3);
        G.spawnPuff(p === 'gargoyle' ? 'dust2' : 'dust1', [d.x, d.y], 0.34, 0.3 + w * 0.25, 0, 'b', d.dir < 0);
      }
      if (FLAME.has(p)) {
        // the lamp blows: sparks spit from the socket, a curl of smoke
        for (let i = 0; i < 8; i++) G.spawnDrop(cx, d.y + h * 0.85, (r() - 0.5) * 5, 2 + r() * 4, 4);
        this.smoke(d.x, d.y + h * 0.9, 5, d.id);
        G.spawnPuff('sparks2', [d.x, d.y + h * 0.8], 0.1, 0.22, 0, 'c', d.dir < 0);
      }
      if (p === 'reliquary') {
        // the relic's light: a burst of rays and motes that drift up and go out
        if (this.motion > 0) this.rays.push({ x: cx, y: cy, age: 0, life: 0.34, r: 0.5, n: 8, c: POP.relic });
        for (let i = 0; i < 22; i++) {
          const a = r() * Math.PI * 2;
          const sp = 1 + r() * 3;
          G.spawnDrop(cx, cy, Math.cos(a) * sp, Math.abs(Math.sin(a)) * sp + 1.5, MOTES, r() < 0.3);
        }
      }
      return;
    }
    const k = d.fodder!;
    const spec = FODDER[k];
    const oil = spec.fluid === 'oil',
      dry = spec.fluid === 'dry';
    const art = `${k}-idle`;
    const parts = artParts(art);
    const raw = rawArt(art);
    /** throw the cutout's parts (`only`: by name), each from where it sits, outward plus the blow */
    const fling = (only: readonly string[] | null, pop: Record<string, number> = {}) => {
      if (!parts || !raw) return;
      const root = parts.find((q) => q.parent < 0) ?? parts[0];
      parts.forEach((q, i) => {
        if (q.n < 6 || (only && !only.includes(q.name))) return;
        const ox = ((q.cx - raw.ax) / raw.ref) * d.facing,
          oy = (raw.ay - q.cy) / raw.ref;
        const rx = ((q.cx - root.cx) / raw.ref) * d.facing,
          ry = (root.cy - q.cy) / raw.ref;
        const l = Math.max(0.03, Math.hypot(rx, ry));
        const out = q === root ? 0 : 1.6 + r() * 1.6;
        G.spawnPart(art, i, d.x + ox, d.y + oy, mx + (rx / l) * out + (r() - 0.5), my + (ry / l) * out + (pop[q.name] ?? 1) + r(), (r() - 0.5) * 18, d.facing, {
          oil,
          dry,
          r: Math.max(0.05, (Math.sqrt(q.n) / raw.ref) * 0.5),
          spurt: 0.18,
        });
      });
    };
    const spray = (n: number, fluid: number, big = 0.1) => {
      for (let i = 0; i < n; i++) {
        const a = (r() - 0.5) * 2.4 + 0.5;
        const sp = 1.5 + r() * 4;
        G.spawnDrop(cx, cy, mx * 0.5 + d.dir * Math.cos(a) * sp, Math.sin(a) * sp + 1.2, fluid, r() < big);
      }
    };
    switch (k) {
      case 'rat': // the scrap rat-bot bursts into gears, springs, a cut cable and oil
        fling(null);
        for (let i = 0; i < 3; i++) G.spawnPiece(`gear${i + 2}`, cx, cy, mx + (r() - 0.5) * 5, my + 2 + r() * 3.5, (r() - 0.5) * 30, i);
        G.spawnPiece('spring0', cx, cy, mx + (r() - 0.5) * 4, my + 2.5 + r() * 3, (r() - 0.5) * 30, 0);
        G.spawnPiece('cable3', cx, cy, mx + (r() - 0.5) * 4, my + 2.5 + r() * 3, (r() - 0.5) * 30, 1);
        spray(8, 1);
        spray(6, COOLANT);
        G.spawnPuff('sparks2', [cx, cy], 0.1, 0.2, 0, 'c', d.dir < 0);
        break;
      case 'beetle': // the crawler mine pops: an amber flash of sparks, its shell plates kicked off
        fling(null);
        for (let i = 0; i < 3; i++) G.spawnPiece(`plate${i + 3}`, cx, cy, mx + (r() - 0.5) * 5, my + 1.5 + r() * 3.5, (r() - 0.5) * 30, i);
        spray(14, 4, 0.3);
        G.spawnPuff('sparks2', [cx, cy], 0.12, 0.3, r() * 6, 'c', d.dir < 0);
        G.spawnPuff('dust1', [d.x, d.y], 0.3, 0.26, 0, 'b', d.dir < 0);
        break;
      case 'crow': // the rotor drone drops out of the air: rotor off, lens out, plates and sparks
        fling(null, { rotor: 4, head: 2.5 });
        G.spawnPiece('lens0', cx, cy, mx + (r() - 0.5) * 4, my + 2 + r() * 3, (r() - 0.5) * 30, 0);
        for (let i = 0; i < 2; i++) G.spawnPiece(`plate${i}`, cx, cy, mx + (r() - 0.5) * 4, my + 2 + r() * 3, (r() - 0.5) * 30, i);
        spray(6, 1);
        G.spawnPuff('sparks2', [cx, cy], 0.1, 0.22, r() * 6, 'c', d.dir < 0);
        break;
      case 'imp': // the spark gremlin shorts out: a fizz of sparks, its spark snuffed, a curl of smoke
        fling(['body']);
        G.spawnPiece('cable1', cx, cy, mx + (r() - 0.5) * 4, my + 2 + r() * 3, (r() - 0.5) * 30, 0);
        spray(16, 4, 0.2);
        G.spawnPuff('sparks2', [cx, d.y + h * 0.85], 0.12, 0.26, r() * 6, 'c', d.dir < 0);
        this.smoke(d.x, d.y + h * 0.85, 7, d.id);
        break;
      case 'doll': // the walker loses its camera head: it pops up spinning, the legs fold, a board and oil
        fling(null, { head: 5.5 });
        G.spawnPiece('board1', cx, d.y + h * 0.8, mx + (r() - 0.5) * 4, my + 2 + r() * 3, (r() - 0.5) * 30, 0);
        spray(6, 1);
        G.spawnPuff('sparks2', [cx, d.y + h * 0.75], 0.08, 0.16, r() * 6, 'c', d.dir < 0);
        break;
      case 'novice': // the scavenger kid is taken apart: gas mask off, pipe spinning away, rag scraps
        fling(null, { head: 4, staff: 2.5 });
        for (let i = 0; i < 3; i++) G.spawnPiece('cloth', cx, cy, mx + (r() - 0.5) * 4, my + 1.5 + r() * 3, (r() - 0.5) * 20, 2 + i * 3);
        spray(14, 0, 0.15);
        G.spawnPuff('blood2', [cx, cy], 0.16, 0.26, 0, 'b', d.dir < 0);
        break;
    }
  }

  private smoke(x: number, y: number, n: number, seed: number) {
    if (this.motion <= 0) return;
    for (let i = 0; i < n; i++) this.wisps.push({ x: x + (i % 3) * 0.02, y: y + i * 0.04, age: -i * 0.05, life: 0.7 + (i % 4) * 0.1, seed: seed + i * 1.7 });
    if (this.wisps.length > 60) this.wisps.splice(0, this.wisps.length - 60);
  }

  /** Dying bodies (white frame, hurt hold, prop shake), smoke and relic rays, in front of the actors. */
  drawFront(g: G, frame: RunFrame, u: number, toStage: ToStage) {
    g.imageSmoothingEnabled = false;
    for (const d of this.dying) {
      const white = frame.t < d.whiteUntil;
      const spr = artSprite(d.name, u, white ? 'flash' : 'plain');
      if (!spr) continue;
      const [sx, sy] = toStage(d.x, d.y);
      const m = Math.max(0, Math.min(1, this.motion));
      const shake = !white && m > 0 ? (Math.floor(frame.t * 30) % 2 ? 1 : -1) : 0;
      g.save();
      g.translate(Math.round(sx) + shake, Math.round(sy));
      // the white frame swells a touch (the pop's wind-up); the hurt hold is squashed and bent back
      if (white && d.fodder && m > 0) g.scale(1 + 0.14 * m, 1 + 0.1 * m);
      if (!white && d.fodder) {
        // the hurt hold: squashed, bent back away from the blade
        g.scale(1 + 0.08 * m, 1 - 0.12 * m);
        g.transform(1, 0, d.dir * 0.18 * m, 1, 0, 0);
      }
      g.scale(d.facing, 1);
      if (white || !d.fodder || !m || !drawPuppet(g, `${d.fodder}-idle`, u, 'plain', hurtPose(d.dir * d.facing, 1))) g.drawImage(spr.c, -spr.ax, -spr.ay);
      g.restore();
    }
    for (const w of this.wisps) {
      if (w.age < 0) continue;
      const k = w.age / w.life;
      const [sx, sy] = toStage(w.x, w.y);
      g.globalAlpha = k < 0.4 ? 0.9 : k < 0.7 ? 0.6 : 0.3;
      g.fillStyle = k < 0.3 ? '#d8cce6' : '#9a8cb0';
      const s = k < 0.5 ? 2 : 1;
      g.fillRect(Math.round(sx), Math.round(sy), s, s);
    }
    g.globalAlpha = 1;
    for (const r of this.rays) {
      const k = r.age / r.life;
      const [sx, sy] = toStage(r.x, r.y);
      // a burst of relic light: eight short rays flying out and thinning (never a ring: a closed or dashed circle
      // hanging in the air reads as a reticle)
      const R0 = (0.16 + 0.84 * (1 - (1 - k) ** 2)) * r.r * u,
        len = Math.max(1, Math.round((1 - k) * 0.36 * r.r * u));
      g.globalAlpha = k < 0.5 ? 1 : k < 0.8 ? 0.66 : 0.33;
      g.fillStyle = r.c[k < 0.35 ? 0 : k < 0.7 ? 1 : 2];
      for (let i = 0; i < r.n; i++) {
        const a = (i / r.n) * Math.PI * 2 + 0.2 + r.x * 3;
        const c = Math.cos(a),
          sn = Math.sin(a);
        // a 2-px spoke while it is young, 1 px as it thins
        const t = k < 0.45 && r.r * u > 12 ? 2 : 1;
        for (let j = 0; j < len; j++) g.fillRect(Math.round(sx + c * (R0 + j)), Math.round(sy + sn * (R0 + j)), t, t);
      }
    }
    g.globalAlpha = 1;
  }
}
