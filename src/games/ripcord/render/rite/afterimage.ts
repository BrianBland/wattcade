// RIPCORD v3 Rite: the Afterimage (the R-paddle sacrifice), performed by the hero. On the `shadow` fx the world freezes
// (the run director holds: `Rite.holding`) and drains to ink; the hero takes an iaido stance, then flash-steps to every
// foe on screen (HOP_MIN–HOP_MAX s a hop), cutting each one; where he stood an ink-shadow afterimage of him stays frozen
// mid-cut (Grok's 50-afterimage poses, re-lit with a soul rim: `inkAtlas`), an ink slash marks the victim, and an ink
// streak joins the hops. The last step takes him home into a kneel with the sword planted, back to his victims, and
// nothing moves for the iaido beat. On SPLIT every victim splits at once, colour floods back out of the kneel as a
// ring, and the afterimages shatter into ink and ash as the ring passes them. Per soul:
//   Blood = a vermilion moon behind it all, blood rain and a vermilion crescent across each victim on the split.
//   Storm = thunderheads over the frozen sky; a lightning pillar strikes each afterimage as it shatters.
//   Wolf  = a pale moon; a ghost hound bursts from each afterimage at the split and bites its victim.
//   Bell  = the flood's edge is the toll: three rings from the kneel that shatter the afterimages and ring the bells.
// A Quartet (power ≥ 5: four of one soul) leaves an echo afterimage mid-way along every streak, a bigger moon and a
// heavier flood edge.
// The hero's place, pose and strikes come from `heroOverride` (index.ts wires it into the frame Run draws).
import { drawFx } from '../rig/fxAtlas';
import type { HeroPose, Strike, StrikeKind } from '../run/types';
import { FOLLOW, HERO_HITSTOP } from '../run/strikes';
import { bake, dith, line, px, releaseCanvas, hasCanvas, ring, type Baked, type Material } from './pix';
import { drawInk, drawPose, inkAtlas, type InkSprite, type PoseLook, type PoseName } from './inkAtlas';
import { boltPath, drawGhostHound } from './spells';
import { SPECS, lookOf } from '../rig/foeKinds';
import type { Kind } from '../../sim/types';
import { S, clamp01, easeOut, floorAt, foeById, hash, soulOf, step3, type Ctx, type G, type RiteFrame } from './ctx';

/** The stance before the first step (at least), the per-hop time, the iaido beat, and the split (from the fx). */
export const DRAW = 0.12,
  HOP_MIN = 0.06,
  HOP_MAX = 0.1,
  KNEEL_MIN = 0.3,
  KNEEL_MAX = 0.42,
  SPLIT = 0.92;
/** Hops at most (more victims share a hop: one cut takes all within its reach). */
export const MAX_HOPS = 7;
/** The director holds the world until the hero rises out of the kneel. */
export const RELEASE = SPLIT + 0.16;
/** The flood crosses the stage's diagonal in this long. */
const FLOOD_S = 0.3;
/** How long a sacrifice plays (the rite keeps it until then). */
export const FINISHER_S = 1.6;
/** Juice: the sacrifice's impact lands on the split. */
export const CUT = SPLIT;
/** Death time of the rank-th victim: all at once on the split (a frame's stagger at most, left to right). */
export const cutDeath = (at: number, rank: number) => at + SPLIT + Math.min(0.04, rank * 0.008);

/** Cut kinds the hero strikes with, in order (never the same twice running), the afterimage pose and the split angle. */
const CYCLE: StrikeKind[] = ['cleave', 'sweep', 'uppercut', 'spin', 'thrust', 'cleave', 'uppercut'];
const POSE_OF: Partial<Record<StrikeKind, PoseName>> = { cleave: 'cleave', sweep: 'dash', thrust: 'dash', uppercut: 'rise', spin: 'spin' };
/** Blade travel at contact (radians, +x forward, +y up): Bestiary splits the victim along it. */
export const DIR_OF: Partial<Record<StrikeKind, number>> = { cleave: -0.85, sweep: 0, thrust: 0.05, uppercut: 0.95, spin: 0.25 };
/** The ink cut's screen angle on the victim (per kind, for a hero facing +x). */
const SLASH_ANG: Partial<Record<StrikeKind, number>> = { cleave: 0.95, sweep: 0.12, thrust: 0.05, uppercut: -0.9, spin: -0.3 };

type Hop = { at: number; ids: number[]; x: number; y: number; face: 1 | -1; kind: StrikeKind; pose: PoseName; grounded: boolean; fx: number; fy: number };
/** The world span the camera showed last frame (the director holds it through the sacrifice). */
type Span = { x0: number; x1: number; y0: number; y1: number };
type Run = {
  at: number;
  soul?: string;
  power: number;
  quad: boolean;
  victims: Array<{ id: number; at: number }>;
  planned: boolean;
  /** Where the hero stood when the world froze (x, y), and the kneel: on the floor under him (kx, floor). */
  home: { x: number; y: number; kx: number; floor: number; grounded: boolean };
  hops: Hop[];
  hopS: number;
  draw: number;
  /** Render time the hero is home in the kneel, and the way he faces there (away from his victims). */
  K: number;
  kneelFace: 1 | -1;
  /** Stage px of the flood's centre (the kneel), the moon's disc (for the ink wash's hole) this frame. */
  flood: [number, number];
  moon: [number, number, number] | null;
  shards: Map<number, Shard[]>;
  drops: number;
};
type Shard = { sx: number; sy: number; w: number; h: number; x: number; y: number; vx: number; vy: number; spin: number };

/** What `heroOverride` returns: where the hero is, how he stands, and the swing the rig poses him in. */
export type HeroOverride = { hero: HeroPose; strikes: Strike[] };
/** Ids of the swings the Afterimage poses the hero with (frozen mid-cut: not hits, so no juice beats). */
const POSE_ID = 1_000_000;
export const isRitePose = (st: Pick<Strike, 'id'>) => st.id <= -POSE_ID;

/** A strike whose phase at `now` is frozen at `part` k (the rig poses the hero from it; same id → no crossfade). */
function frozen(id: number, kind: StrikeKind, weight: 1 | 2 | 3, now: number, part: 'wind' | 'follow', k: number, motion: number, victims: number[], reach: number): Strike {
  const c = 0.2;
  const tau = part === 'wind' ? k * c : c + k * FOLLOW[weight] + HERO_HITSTOP[weight] * clamp01(motion);
  const startAt = now - tau;
  return { id, kind, startAt, contactAt: startAt + c, endAt: startAt + c + 2, weight, victims, dead: [], reach, dir: DIR_OF[kind] ?? 0 };
}

/** Soul look of the shadows: rim (lit edge), eyes, ink tint for the drained world. */
function inkLook(soul: string | undefined) {
  const s = soulOf(soul);
  if (soul === 'Blood') return { rim: '#ff6a3d', eye: '#ffd6b8', wash: '#5a3a46', hot: '#ff6a3d' };
  if (soul === 'Storm') return { rim: '#9ff8ff', eye: '#ffffff', wash: '#363e5e', hot: s.c };
  if (soul === 'Wolf') return { rim: '#ffe39a', eye: '#e8fbff', wash: '#463e4c', hot: s.c };
  return { rim: '#e7c4ff', eye: '#fff1ce', wash: '#413857', hot: s.c };
}

export class Afterimage {
  private plates = new Map<string, Baked[]>();
  private runs: Run[] = [];
  private span: Span | null = null;
  private warmed = new Set<string>();

  /** A sacrifice fired at `at` (the shadow fx). `victims` die at `cutDeath`; `setCut` names each one's cut. */
  start(at: number, soul: string | undefined, power: number, victims: Array<{ id: number; at: number }>, setCut: (id: number, kind: StrikeKind, dir: number) => void) {
    if (this.runs.some((r) => r.at === at)) return;
    const quad = power >= 5;
    const run: Run = {
      at,
      soul,
      power,
      quad,
      victims,
      planned: false,
      home: { x: 0, y: 0, kx: 0, floor: 0, grounded: true },
      hops: [],
      hopS: HOP_MAX,
      draw: DRAW,
      K: at + DRAW,
      kneelFace: -1,
      flood: [0, 0],
      moon: null,
      shards: new Map(),
      drops: 0,
    };
    (run as Run & { setCut: typeof setCut }).setCut = setCut;
    this.runs.push(run);
    if (this.runs.length > 3) this.runs.shift();
  }
  reset() {
    this.runs = [];
  }
  active(t: number) {
    return this.runs.filter((r) => t >= r.at - 0.05 && t < r.at + FINISHER_S);
  }
  /** True while a sacrifice holds the world (the run director freezes the camera, foes and hero). */
  holding(t: number) {
    return this.runs.some((r) => t >= r.at && t < r.at + RELEASE);
  }
  /** The window a sacrifice holds the world for, if one holds at `t` (render/sim seconds). */
  held(t: number): { at: number; split: number; release: number } | null {
    const r = this.runs.find((q) => t >= q.at && t < q.at + RELEASE);
    return r ? { at: r.at, split: r.at + SPLIT, release: r.at + RELEASE } : null;
  }
  /** True while the hero is flash-stepping (the kill chain hides: it would whip across the stage). */
  stepping(t: number) {
    return this.runs.some((r) => t >= r.at && t < r.at + RELEASE + 0.05);
  }

  /** Plan the hops from the first frame of the sacrifice: the hero's spot, the victims where they stand. */
  private plan(r: Run, f: RiteFrame) {
    if (r.planned) return;
    r.planned = true;
    const h = f.hero;
    const sp = this.span ?? { x0: f.camera.x - 9, x1: f.camera.x + 9, y0: -Infinity, y1: Infinity };
    // The kneel plants the sword in the floor under him (caught mid-jump, he comes down to it), if that floor is in view.
    const fl = floorAt(f.level, h.x, h.y, 0.1);
    const onFloor = !!fl && fl.top >= sp.y0 - 0.3;
    r.home = { x: h.x, y: h.y, kx: h.x, floor: onFloor ? fl!.top : h.y, grounded: onFloor };
    // Victims where they stand, left to right, merged into at most MAX_HOPS cuts (neighbours share one).
    // Only foes in view take a step (he never leaves the frame); the rest die on the split all the same.
    type Pt = { ids: number[]; x: number; y: number; w: number };
    let pts: Pt[] = [];
    for (const v of r.victims) {
      const p = foeById(f, v.id);
      if (!p || p.x < sp.x0 + 0.9 || p.x > sp.x1 - 0.9 || p.y < sp.y0 - 0.5 || p.y > sp.y1 - 1) continue;
      pts.push({ ids: [v.id], x: p.x, y: p.y, w: SPECS[lookOf(p.kind as Kind, p.id)]?.w ?? 1.6 });
    }
    pts.sort((a, b) => a.x - b.x);
    while (pts.length > MAX_HOPS) {
      let k = 0;
      for (let i = 1; i < pts.length - 1; i++) if (pts[i + 1].x - pts[i].x < pts[k + 1].x - pts[k].x) k = i;
      const a = pts[k],
        b = pts[k + 1];
      pts = [...pts.slice(0, k), { ids: [...a.ids, ...b.ids], x: (a.x + b.x) / 2, y: Math.min(a.y, b.y), w: Math.max(a.w, b.w) }, ...pts.slice(k + 2)];
    }
    // The Archbishop takes a cut too (it doesn't die of it).
    if (f.boss && f.boss.x - 1.6 > sp.x0 + 0.9 && f.boss.x - 1.6 < sp.x1 - 0.9 && pts.length < MAX_HOPS) pts.push({ ids: [], x: f.boss.x - 1.6, y: f.boss.y, w: 1.6 });
    // Nobody in reach: he still draws and cuts the air a few strides ahead (an afterimage for the soul to strike).
    if (!pts.length) {
      const fwd: 1 | -1 = h.vx < -1 ? -1 : 1;
      const want = h.x + fwd * 2.6;
      const x = want > sp.x0 + 1.2 && want < sp.x1 - 1.2 ? want : h.x - fwd * 2.6;
      pts.push({ ids: [], x: x + (x > h.x ? 0.45 : -0.45), y: h.y, w: 0 });
    }
    pts.sort((a, b) => a.x - b.x);
    const n = pts.length;
    r.hopS = n ? Math.max(HOP_MIN, Math.min(HOP_MAX, (SPLIT - DRAW - KNEEL_MIN) / n)) : 0;
    r.draw = Math.max(DRAW, SPLIT - KNEEL_MAX - n * r.hopS);
    r.K = r.at + r.draw + n * r.hopS;
    let prev = h.x;
    const setCut = (r as Run & { setCut: (id: number, kind: StrikeKind, dir: number) => void }).setCut;
    r.hops = pts.map((p, i) => {
      const dir: 1 | -1 = p.x >= prev ? 1 : -1;
      // He appears just short of the victim (clear of its body), facing it, blade in it.
      const x = p.x - dir * (0.45 + 0.35 * p.w);
      const top = floorAt(f.level, x, p.y + 0.3, 0.1)?.top;
      const grounded = top !== undefined && Math.abs(top - p.y) < 0.35;
      const kind: StrikeKind = p.y - r.home.floor > 0.9 ? 'uppercut' : CYCLE[i % CYCLE.length];
      prev = x;
      for (const id of p.ids) setCut(id, kind, DIR_OF[kind] ?? 0);
      return { at: r.at + r.draw + i * r.hopS, ids: p.ids, x, y: grounded ? top! : p.y, face: dir, kind, pose: POSE_OF[kind] ?? 'dash', grounded, fx: p.x, fy: p.y };
    });
    const last = r.hops[r.hops.length - 1];
    // Over a chasm: he kneels a step back from his last grounded cut instead of in the air.
    const g = [...r.hops].reverse().find((q) => q.grounded);
    if (!onFloor && g) {
      const kx = g.x - g.face * 0.9;
      const top = floorAt(f.level, kx, g.y + 0.3, 0.1)?.top;
      r.home = { ...r.home, ...(top !== undefined && Math.abs(top - g.y) < 0.35 ? { kx, floor: top } : { kx: g.x, floor: g.y }), grounded: true };
    }
    r.kneelFace = last ? (r.home.kx >= last.x ? 1 : -1) : -1;
    // the stance faces the first victim; the kneel turns its back on them (iaido): face the way he came home
    if (last && Math.abs(r.home.kx - last.x) < 0.3) r.kneelFace = last.face === 1 ? -1 : 1;
  }

  /** The hero while a sacrifice moves him, else null (Run's director places him). */
  heroOverride(f: RiteFrame, t: number, m: number): HeroOverride | null {
    const r = this.runs.find((q) => t >= q.at && t < q.at + RELEASE);
    if (!r) return null;
    this.plan(r, f);
    const id = -(POSE_ID + (Math.round(r.at * 100) % 100000) * 4);
    const all = r.victims.map((v) => v.id);
    const base = f.hero;
    if (t < r.at + r.draw) {
      // The draw: everything stops, he plants his feet and settles into an iaido stance, blade back at the hip.
      const first = r.hops[0];
      const face = first ? first.face : 1;
      return {
        hero: { ...base, vx: face * 0.05, vy: 0, move: 'run', moveT: 0, moveS: 0, lean: 0.1, spin: 0 },
        strikes: [frozen(id, 'sweep', 2, t, 'wind', Math.min(0.7, 0.35 + (t - r.at) * 2), m, all, 0.9)],
      };
    }
    if (t < r.K) {
      const i = Math.min(r.hops.length - 1, Math.floor((t - r.at - r.draw) / r.hopS));
      const hp = r.hops[i];
      const k = clamp01((t - hp.at) / r.hopS);
      return {
        hero: { x: hp.x, y: hp.y, vx: hp.face * 12, vy: 0, move: 'dash', moveT: 0.5, moveS: 0.2, grounded: hp.grounded, lean: 0.3, spin: 0 },
        // the same strike id through the stance and every hop: each new cut snaps in, no crossfade
        strikes: [frozen(id, hp.kind, 2, t, 'follow', 0.1 + 0.4 * k, m, all, 0.85)],
      };
    }
    // Out of the kneel: when it isn't where his run goes on (he was caught mid-jump), he springs back up to it through
    // the flood, so the world lets go of him without a jump cut.
    const rise = r.at + SPLIT + 0.03;
    const dx = base.x - r.home.kx,
      dy = base.y - r.home.floor;
    if (t >= rise && Math.hypot(dx, dy) > 0.3) {
      const span = r.at + RELEASE - rise;
      const k = easeOut(clamp01((t - rise) / span));
      return {
        hero: { ...base, x: r.home.kx + dx * k, y: r.home.floor + dy * k, vx: dx / span, vy: Math.max(0, (2 * dy * (1 - k)) / span), move: 'jump', moveT: k * span, moveS: span, grounded: false, lean: 0.2, spin: 0 },
        strikes: [],
      };
    }
    // Home: the kneel, sword planted, back to the victims; he rises when the world lets go.
    return {
      hero: { x: r.home.kx, y: r.home.floor, vx: r.kneelFace * 1.5, vy: 0, move: 'land', moveT: 0, moveS: 0, grounded: true, lean: 0.4, spin: 0 },
      // (the hops' strike id: the rig has thrown this cut's sparks already, so the beat stays silent)
      strikes: [frozen(id, 'plunge', 3, t, 'follow', 0.85, m, [], 0.3)],
    };
  }

  private plate(key: string, w: number, h: number, draw: (g: G) => void, mats: Material[], ink: string | null): Baked[] | null {
    const hit = this.plates.get(key);
    if (hit) {
      this.plates.delete(key);
      this.plates.set(key, hit);
      return hit;
    }
    if (!hasCanvas()) return null;
    const b = bake(w, h, draw, mats, ink, []);
    this.plates.set(key, b);
    while (this.plates.size > 8) {
      const k = this.plates.keys().next().value as string;
      for (const p of this.plates.get(k)!) releaseCanvas(p.c);
      this.plates.delete(k);
    }
    return b;
  }

  /** Bake the soul's sky plate a coming sacrifice will need (the spin-up spreads the work). */
  warm(c: Ctx, soul: string, quad: boolean) {
    // one sprite a frame (each is a canvas readback), so the spin-up never hitches
    const look = this.look(soul),
      u = c.v.u;
    const jobs: Array<[string, () => unknown]> = [['plate', () => this.flavour(c.ph, c.W, soul, quad)]];
    if (inkAtlas.ready) {
      for (const p of ['dash', 'cleave', 'rise', 'spin'] as PoseName[])
        for (const flip of [false, true]) jobs.push([`${p}${flip}`, () => inkAtlas.pose(p, u, flip, look, 4)]);
      jobs.push(['splat1', () => inkAtlas.fx('splat1', u * 0.75, 0, 'c', false)], ['splat2', () => inkAtlas.fx('splat2', u * 0.75, 0, 'c', false)]);
      jobs.push(['ash', () => inkAtlas.fx('ash', u * 0.7, 0, 'c', false)], ['feathers', () => inkAtlas.fx('feathers', u * 0.6, 0, 'c', false)]);
      if (soul === 'Storm') jobs.push(['pillar', () => inkAtlas.fx('pillar', u * (quad ? 1.7 : 1.4), 0, 'b', false)]);
    }
    for (const [k, fn] of jobs) {
      const key = `${soul}|${quad}|${u}|${k}`;
      if (this.warmed.has(key)) continue;
      if (this.warmed.size > 256) this.warmed.clear();
      this.warmed.add(key);
      fn();
      return;
    }
  }

  private look(soul: string | undefined): PoseLook {
    const k = inkLook(soul);
    return { rim: k.rim, eye: k.eye, light: [-0.7, -0.7] };
  }

  /** The soul's sky plate: a vermilion (Blood) or pale (Wolf) moon, thunderheads (Storm); Bell has none. */
  private flavour(ph: number, W: number, soul: string | undefined, quad: boolean) {
    if (soul === 'Blood' || soul === 'Wolf') {
      const d = Math.max(16, Math.round(ph * (quad ? 0.46 : 0.4)));
      const mats: Material[] =
        soul === 'Blood'
          ? [
              { key: K.moon, base: '#ff5a36', dark: '#c4262a', rim: '#ffb08a', shadeFrom: 0.45, shadeTo: 1.05 },
              { key: K.crater, base: '#d8372e', dark: '#a41c26', rim: null, shadeFrom: 0.5, shadeTo: 1 },
            ]
          : [
              { key: K.moon, base: '#e6f4f0', dark: '#a9c4c8', rim: '#ffffff', shadeFrom: 0.45, shadeTo: 1.05 },
              { key: K.crater, base: '#c4dad8', dark: '#94b0b6', rim: null, shadeFrom: 0.5, shadeTo: 1 },
            ];
      return this.plate(`moon|${d}|${soul}`, d, d, (g) => drawMoon(g, d), mats, null);
    }
    if (soul === 'Storm') {
      const w = Math.round(W * 1.15),
        h = Math.max(12, Math.round(ph * 0.3));
      const mats: Material[] = [{ key: K.moon, base: '#262c50', dark: '#12142c', rim: '#75f5fa', shadeFrom: 0.25, shadeTo: 0.9 }];
      return this.plate(`cloud|${w}|${h}`, w, h, (g) => drawClouds(g, w, h), mats, '#090a18');
    }
    return null;
  }

  /** Between the far plate and the mid skyline: the soul's sky (a moon, thunderheads). */
  drawPlate(c: Ctx) {
    const { g, t, W, ph } = c;
    // the play area's world span (above the HUD): the next sacrifice plans its steps inside it
    this.span = { x0: c.v.x0, x1: c.v.x1, y0: (c.v.oy - ph) / c.v.u, y1: c.v.y1 };
    for (const r of this.active(t)) {
      if (!r.planned) this.plan(r, c.frame);
      const a = t - r.at;
      r.moon = null;
      const p = this.flavour(ph, W, r.soul, r.quad);
      if (!p) continue;
      const fl = a - SPLIT;
      const out = fl < 0 ? 1 : 1 - clamp01(fl / 0.5);
      if (out <= 0) continue;
      const prev = g.globalAlpha;
      g.globalAlpha = prev * step3(out);
      if (r.soul === 'Storm') {
        const x0 = Math.round(-W * 0.08),
          y0 = Math.round(-p[0].h * 0.35);
        g.drawImage(p[0].c, x0, y0);
        // A bolt lights the thunderheads' underside for a beat (no stage flash; × motion).
        if (c.m && fl >= 0 && fl < 0.2 && Math.floor(fl * 30) % 3 !== 2) {
          const yb = y0 + p[0].h - 2;
          for (let x = 0; x < W; x++) if (dith(x, yb, 0.55 * c.m)) px(g, x, yb - (x * 7 % 3), '#9ff8ff');
        }
      } else {
        const d = p[0].w;
        const [hx] = S(c.v, r.home.kx, r.home.floor);
        const cx = Math.max(d / 2 + 2, Math.min(W - d / 2 - 2, hx + Math.round(W * 0.08))),
          cy = Math.round(ph * 0.12 + d / 2);
        g.drawImage(p[0].c, Math.round(cx - d / 2), Math.round(cy - d / 2));
        r.moon = [cx, cy, d / 2];
      }
      g.globalAlpha = prev;
    }
  }

  /** Behind the actors: the drained world (an ink wash with holes for the moon and the returning colour), the
   *  afterimages and their shards. */
  drawBack(c: Ctx) {
    const { g, t, v } = c;
    for (const r of this.active(t)) {
      if (!r.planned) this.plan(r, c.frame);
      const a = t - r.at;
      const L = inkLook(r.soul);
      r.flood = S(v, r.home.kx, r.home.floor + 0.5);
      const fl = a - SPLIT;
      const diag = Math.hypot(c.W, c.H);
      const R = fl < 0 ? -1 : (fl / FLOOD_S) * diag;
      if (R < diag) {
        const k = c.m ? step3(clamp01((a + 0.02) / 0.1)) : 1;
        if (k > 0) this.wash(c, L.wash, k, r.moon, R >= 0 ? [r.flood[0], r.flood[1], R] : null);
      }
      // the flood's edge: a thin soul ring (Bell: the toll, three rings; a Quartet: a heavier edge)
      if (R >= 0 && R < diag) {
        const clip = [0, 0, c.W, c.ph];
        const [fx, fy] = r.flood;
        if (r.soul === 'Bell')
          for (let j = 0; j < 3; j++) {
            const rr = R - j * v.u * 0.9;
            if (rr > 2) ring(g, fx, fy, rr, rr * 0.92, j ? '#dca4ff' : '#fff1ce', j ? 1 : 2, 1 - j * 0.3, clip);
          }
        else if (r.quad)
          // four of one soul: a heavier flood edge, the soul's rim doubled with its highlight between
          for (let j = 0; j < 3; j++) ring(g, fx, fy, R - j * 2, R - j * 2, j === 1 ? L.eye : L.rim, j === 1 ? 1 : 2, 1 - j * 0.2, clip);
        else ring(g, fx, fy, R, R, L.rim, 1, 0.75, clip);
      }
      // The afterimages: where he stood, from the moment he left until the flood shatters them.
      const look = this.look(r.soul);
      r.hops.forEach((hp, i) => {
        const left = hp.at + r.hopS;
        if (t < left) return;
        const [sx, sy] = S(v, hp.x, hp.y);
        const brk = this.breakAt(r, sx, sy, diag);
        if (t < brk) {
          drawPose(g, hp.pose, sx, sy, v.u, hp.face < 0, look);
          // a Quartet leaves an echo half way along the streak
          if (r.quad) {
            const from = i ? r.hops[i - 1] : { x: r.home.x, y: r.home.y };
            const [ex, ey] = S(v, (from.x + hp.x) / 2, (from.y + hp.y) / 2);
            drawPose(g, 'dash', ex, ey, v.u, hp.face < 0, look, 0.5);
          }
        } else this.shatter(c, r, i, hp, sx, sy, t - brk);
      });
    }
  }

  /** When the flood reaches a point (stage px). */
  private breakAt(r: Run, sx: number, sy: number, diag: number) {
    return r.at + SPLIT + (Math.hypot(sx - r.flood[0], sy - r.flood[1]) / diag) * FLOOD_S;
  }

  /** The ink wash over everything drawn so far (the plates, the level), with round holes left in colour. */
  private wash(c: Ctx, tint: string, k: number, moon: [number, number, number] | null, flood: [number, number, number] | null) {
    const { g, W, H } = c;
    const holes = [moon, flood].filter((q): q is [number, number, number] => !!q && q[2] > 0.5);
    const op = g.globalCompositeOperation;
    const fill = (fn: (x: number, y: number, w: number, h: number) => void) => {
      if (!holes.length) return fn(0, 0, W, H);
      // rows outside every hole merge into one block; rows through a hole are filled around it
      let y = 0;
      while (y < H) {
        const cuts: Array<[number, number]> = [];
        for (const [hx, hy, hr] of holes) {
          const dy = y + 0.5 - hy;
          if (Math.abs(dy) >= hr) continue;
          const w = Math.sqrt(hr * hr - dy * dy);
          cuts.push([Math.round(hx - w), Math.round(hx + w)]);
        }
        if (!cuts.length) {
          let y1 = y + 1;
          while (y1 < H && !holes.some(([, hy, hr]) => Math.abs(y1 + 0.5 - hy) < hr)) y1++;
          fn(0, y, W, y1 - y);
          y = y1;
          continue;
        }
        cuts.sort((p, q) => p[0] - q[0]);
        let x = 0;
        for (const [a, b] of cuts) {
          if (a > x) fn(x, y, Math.min(a, W) - x, 1);
          x = Math.max(x, b);
        }
        if (x < W) fn(x, y, W - x, 1);
        y++;
      }
    };
    // drain the colour, then darken toward the soul's ink
    g.globalCompositeOperation = 'saturation';
    g.globalAlpha = 0.85 * k;
    g.fillStyle = '#808080';
    fill((x, y, w, h) => w > 0 && g.fillRect(x, y, w, h));
    g.globalCompositeOperation = 'multiply';
    g.globalAlpha = k;
    g.fillStyle = tint;
    fill((x, y, w, h) => w > 0 && g.fillRect(x, y, w, h));
    g.globalCompositeOperation = op;
    g.globalAlpha = 1;
  }

  /** An afterimage breaking up: tiles of its sprite fly apart, an ink splat, ash and feathers drift off. */
  private shatter(c: Ctx, r: Run, i: number, hp: Hop, sx: number, sy: number, q: number) {
    const { g, v } = c;
    if (q > 0.6) return;
    const look = this.look(r.soul);
    const spr = inkAtlas.pose(hp.pose, v.u, hp.face < 0, look, 4);
    if (!spr) return;
    let shards = r.shards.get(i);
    if (!shards) {
      shards = cut(spr, hash(r.at + i), c.m);
      r.shards.set(i, shards);
    }
    const x0 = Math.round(sx - spr.ox),
      y0 = Math.round(sy - spr.oy);
    const k = step3(1 - q / 0.6);
    const prev = g.globalAlpha;
    g.globalAlpha = prev * k;
    for (const s of shards) {
      const x = x0 + s.x + s.vx * q,
        y = y0 + s.y + s.vy * q + 0.5 * 9 * v.u * q * q * (c.m ? 1 : 0.3);
      g.drawImage(spr.c, s.sx, s.sy, s.w, s.h, Math.round(x), Math.round(y), s.w, s.h);
    }
    g.globalAlpha = prev;
    const cy = sy - Math.round(v.u * 0.5);
    if (q < 0.18) drawInk(g, i % 2 ? 'splat1' : 'splat2', sx, cy, v.u, { scale: 0.75, alpha: 1 - q / 0.18 });
    const up = Math.round(q * v.u * (c.m ? 1.6 : 0.6));
    drawInk(g, 'ash', sx + Math.round(hp.face * q * v.u * 0.5), cy - up, v.u, { scale: 0.7, alpha: 1 - q / 0.6 });
    if (r.soul !== 'Storm') drawInk(g, 'feathers', sx - Math.round(hp.face * q * v.u * 0.8), cy - up - 2, v.u, { scale: 0.6, alpha: 0.8 - q / 0.6 });
  }

  /** In front of the actors: the streaks, the ink cut on each victim, the split's soul strike, Blood's rain. */
  drawFront(c: Ctx) {
    const { g, v, t } = c;
    for (const r of this.active(t)) {
      if (!r.planned) this.plan(r, c.frame);
      const L = inkLook(r.soul);
      const a = t - r.at;
      const diag = Math.hypot(c.W, c.H);
      // Streaks: each step leaves a line of ink from where he was to where he is, gone in a few frames.
      const pts = [{ x: r.home.x, y: r.home.y }, ...r.hops.map((h) => ({ x: h.x, y: h.y })), { x: r.home.kx, y: r.home.floor }];
      for (let i = 1; i < pts.length; i++) {
        const at = i <= r.hops.length ? r.hops[i - 1].at : r.K;
        const q = t - at;
        if (q < 0 || q > 0.14) continue;
        const [x0, y0] = S(v, pts[i - 1].x, pts[i - 1].y + 0.55);
        const [x1, y1] = S(v, pts[i].x, pts[i].y + 0.55);
        const cover = 1 - q / 0.14;
        const skip = (x: number, y: number) => y > c.ph || !dith(x, y, cover);
        line(g, x0, y0, x1, y1, '#1a1029', 3, skip);
        line(g, x0, y0, x1, y1, q < 0.05 ? '#f4eaff' : L.rim, 1, skip);
      }
      // The ink cut on every victim, from his blow until the split opens it.
      for (const hp of r.hops)
        for (const id of hp.ids) {
          if (t < hp.at || t >= r.at + SPLIT + 0.02) continue;
          const p = foeById(c.frame, id);
          if (!p) continue;
          const [vx, vy] = S(v, p.x, p.y + 0.55);
          const ang = (SLASH_ANG[hp.kind] ?? 0.5) * hp.face;
          drawInk(g, t - hp.at < 0.06 ? 'slash3' : 'slash2', vx, vy, v.u, { scale: 0.8, angle: hp.face < 0 ? Math.PI - ang : ang });
          if (t - hp.at < 0.08 && c.m) drawFx(g, 'blood1', vx, vy, v.u, { scale: 0.45, alpha: 1 - (t - hp.at) / 0.08 });
        }
      const fl = a - SPLIT;
      if (fl < 0) continue;
      // The split: each victim's soul mark as it opens.
      for (const hp of r.hops)
        for (const id of hp.ids) {
          if (fl > 0.2) continue;
          const p = foeById(c.frame, id);
          if (!p) continue;
          const [vx, vy] = S(v, p.x, p.y + 0.55);
          const ang = (SLASH_ANG[hp.kind] ?? 0.5) * hp.face;
          if (r.soul === 'Blood') drawInk(g, 'crescent', vx, vy, v.u, { scale: 0.9, angle: (hp.face < 0 ? Math.PI - ang : ang) + Math.PI / 2, alpha: 1 - fl / 0.2 });
          else drawFx(g, 'slash2', vx, vy, v.u, { scale: 0.8, angle: (hp.face < 0 ? Math.PI - ang : ang) + Math.PI / 2, alpha: 1 - fl / 0.2 });
        }
      // Per soul, at each afterimage as the flood breaks it.
      r.hops.forEach((hp, i) => {
        const [sx, sy] = S(v, hp.x, hp.y);
        const q = t - this.breakAt(r, sx, sy, diag);
        if (q < -0.03 || q > 0.6) return;
        if (r.soul === 'Storm') {
          if (q < 0 || q > 0.3) return;
          // a lightning pillar onto the afterimage: the channel, then the ivory pillar at its feet
          const [, top] = S(v, hp.x, v.y1 + 1);
          const pth = boltPath(sx, top, sy - Math.round(v.u * 0.2), Math.round(r.at * 100) + i * 7 + Math.floor(q * 15) * 3, v.u);
          if (q < 0.1) {
            for (let j = 2; j < pth.length; j += 2) line(g, pth[j - 2], pth[j - 1], pth[j], pth[j + 1], '#3aa6e0', r.quad ? 4 : 3);
            for (let j = 2; j < pth.length; j += 2) line(g, pth[j - 2], pth[j - 1], pth[j], pth[j + 1], '#ffffff', 1);
          } else for (let j = 2; j < pth.length; j += 2) if (hash(j + Math.floor(q * 30)) < 1 - (q - 0.1) / 0.2) line(g, pth[j - 2], pth[j - 1], pth[j], pth[j + 1], j & 2 ? '#75f5fa' : '#2f8fc4');
          drawInk(g, 'pillar', sx, sy + 1, v.u, { scale: r.quad ? 1.7 : 1.4, pivot: 'b', alpha: 1 - q / 0.3 });
        } else if (r.soul === 'Wolf') {
          if (q < 0 || q > 0.5) return;
          // a ghost hound bursts out of the afterimage and lunges at its victim (or on along the floor)
          const tg = hp.ids.length ? foeById(c.frame, hp.ids[0]) : undefined;
          const tx = tg ? tg.x + hp.face * 0.3 : hp.x + hp.face * 2.5;
          const k = clamp01(q / 0.3);
          const x = hp.x + (tx - hp.x) * k,
            y = hp.y + Math.sin(k * Math.PI) * 0.6 * (c.m ? 1 : 0.4);
          const [hx, hy] = S(v, x, y);
          drawGhostHound(c, hx, hy, hp.face < 0, q < 0.32, 1 - clamp01((q - 0.3) / 0.2));
          if (tg && q > 0.28 && q < 0.4) {
            const [bx, by] = S(v, tg.x, tg.y + 0.55);
            for (let j = 0; j < 3; j++) line(g, bx - 4 + j * 3, by - 5, bx + j * 3, by + 3, j === 1 ? '#e8fbff' : '#ffe39a');
          }
        }
      });
      // Blood rain onto the platforms.
      if (r.soul === 'Blood') this.rain(c, r, fl);
    }
  }

  private rain(c: Ctx, r: Run, b: number) {
    const { g, W, ph } = c;
    if (b > 1.1) return;
    for (let i = 0; i < (r.quad ? 64 : 46); i++) {
      const d = hash(r.at * 7 + i) * 0.5;
      const q = b - d;
      if (q < 0) continue;
      const x = Math.round(W * hash(r.at + i * 1.9));
      const wx = c.v.x0 + (x / W) * (c.v.x1 - c.v.x0);
      const fl = floorOf(c, wx);
      const ground = fl === null ? ph + 4 : fl;
      const y = Math.round(-6 + q * ph * 1.9);
      if (y < ground - 3) px(g, x, y, i % 3 ? '#c4163c' : '#ff4869', 1, 3);
      else if (q < d + 0.7 && y < ground + 12) {
        px(g, x - 1, ground - 1, '#ff4869', 3, 1);
        if (c.m) px(g, x + ((i & 1) * 2 - 1) * 2, ground - 2, '#c4163c');
      }
    }
  }

  /** Additive light: the kneel's soul glow in the iaido beat, each pillar's foot, each hound. */
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    for (const r of this.active(c.t)) {
      const L = inkLook(r.soul);
      const a = c.t - r.at;
      if (c.t >= r.K && a < SPLIT + 0.2) out.push([r.home.kx, r.home.floor + 0.5, 1.2, a < SPLIT ? 0.22 : 0.45 * (1 - (a - SPLIT) / 0.2), L.hot]);
      if (r.soul === 'Storm' && c.m && a >= SPLIT && a < SPLIT + 0.4)
        for (const hp of r.hops) out.push([hp.x, hp.y + 0.3, r.quad ? 2.2 : 1.8, 0.7 * (1 - (a - SPLIT) / 0.4), '#9ff8ff']);
    }
    return out;
  }
  /** Extra swing for a hanging bell/chain at (x, y): the Bell's toll from the kneel passing it. */
  kick(x: number, y: number, t: number) {
    let k = 0;
    for (const r of this.runs) {
      if (r.soul !== 'Bell' && !r.quad) continue;
      const q = t - (r.at + SPLIT + Math.hypot(x - r.home.kx, y - r.home.floor) / 40);
      if (q < 0 || q > 2) continue;
      k += (r.quad ? 0.6 : 0.45) * Math.sin(q * 13) * Math.exp(-q * 2.4);
    }
    return k;
  }
  dispose() {
    for (const p of this.plates.values()) for (const b of p) releaseCanvas(b.c);
    this.plates.clear();
    this.warmed.clear();
    this.runs = [];
  }
  get cached() {
    return this.plates.size;
  }
}

/** Cut a sprite into small tiles that fly out from its middle (shatter). */
function cut(s: InkSprite, seed: number, m: number): Shard[] {
  const T = Math.max(3, Math.round(s.h / 9));
  const out: Shard[] = [];
  const cx = s.ox,
    cy = s.oy - s.h * 0.45;
  for (let y = 0; y < s.h; y += T)
    for (let x = 0; x < s.w; x += T) {
      const w = Math.min(T, s.w - x),
        h = Math.min(T, s.h - y);
      const dx = x + w / 2 - cx,
        dy = y + h / 2 - cy;
      const d = Math.hypot(dx, dy) || 1;
      const r = hash(seed * 31 + x * 7 + y * 13);
      const sp = (18 + 40 * r) * (m ? 1 : 0.35);
      out.push({ sx: x, sy: y, w, h, x, y, vx: (dx / d) * sp, vy: (dy / d) * sp - 20 * r * (m ? 1 : 0.4), spin: 0 });
    }
  return out;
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

// ---------------- authored sky shapes (flat key colours; the baker turns them into pixel art) ----------------
const K = { moon: '#ff8000', crater: '#8000ff' };
function ellipse(g: G, c: string, x: number, y: number, rx: number, ry: number) {
  g.fillStyle = c;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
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
