// RIPCORD v4 Rite: the Afterimage (the R-paddle sacrifice), performed by the hero. On the `shadow` fx the world freezes
// (the run director holds: `Rite.holding`) and drains to ink in DRAIN_S (a geometric ramp: every frame darkens by the
// same fraction, inside the photosensitivity step); the hero snaps into an iaido stance for a frame or two and then never
// stops: HOPS flash-steps of HOP_S each fill the time to the kneel. He crosses from foe to foe (the first pass stops
// short of each one, facing it; every later pass cuts through to its far side, every second one up in the air over it),
// gliding the first third of each hop and holding the cut for the rest; where he stood an afterimage of him stays
// frozen mid-cut for AFTER_S (his own rig frame stamped as he held the cut, `heroStamp`, in one flat soul colour with a
// brighter rim: three or four at a time), the victim lights up in the soul's colour, an ink slash marks it, an ink
// streak joins the hops. One foe in view takes all seven cuts (a criss-cross flurry); none takes them in the air.
// The last step takes him home into a kneel, sword planted, back to his victims: the iaido beat, KNEEL (≤ 0.25 s), is
// tension, not a wait: a glint runs down the blade from the guard to the tip, ink ash drifts off him and the
// afterimages, and two heartbeats (`BEATS`) darken the stage a tenth and swell the kneel's light (the audio thumps on
// them). On SPLIT every victim splits at once (Bestiary's gore along the cut he gave it) with a bright cut line, blood
// and ink bursting out, colour floods back out of the kneel in three stepped bands with ink motes riding its front (no
// rings). A Rite riding on it (`rite` fx) burns its sigil on the floor round the kneel and casts its form on every
// victim at the split (spells.ts `makeSpells` with the victims named: both parents for a compound). Per soul:
//   Blood = the blood moon (Grok's 54-sky-moons, `skyAtlas`) rises behind it all; blood rain, a crescent on each victim.
//   Volt = the storm-cloud bank rolls in over the frozen sky while it drains; a forked bolt strikes each afterimage as he
//           leaves it, and on the split a barrage: a bolt onto every victim (forks, scorch on the floor), the veins of
//           the clouds lit, a pillar where each afterimage stood.
//   Maw  = the gold moon rises; spectral jaws gape round every victim and snap shut on the split.
//   Siren  = no sky; the flood rings the bells as it passes them (`kick`).
// A Quartet (power ≥ 5: four of one soul) leaves an echo afterimage mid-way along every streak, a bigger moon and a
// wider flood front. The hero's place, pose and strikes come from `heroOverride` (index.ts wires it into the frame Run
// draws). Every light is a dithered pixel pool (`pool.ts`).
import { drawFx, ditherLevel } from '../rig/fxAtlas';
import { heroSkeleton } from '../rig/heroPose';
import type { HeroPose, Strike, StrikeKind } from '../run/types';
import { FOLLOW, HERO_HITSTOP, heroPhase } from '../run/strikes';
import { dith, hex, line, px } from './pix';
import { drawInk, inkAtlas } from './inkAtlas';
import { heroBlade, heroLast, heroStamp, type HeroStamp } from '../rig/heroDraw';
import { HERO_DRAW } from '../run/tune';
/** Heights on him (in his heights) → world units: he is drawn HERO_DRAW tall. */
const HU = HERO_DRAW;
import { isRune, soulsOf } from '../rig/heroBlade';
import { lightField, lightPool } from './pool';
import { skyAtlas } from './skyAtlas';
import { boltPath, makeSpells, type Scorch, type Spell } from './spells';
import { ring } from './pix';
import { SPECS, lookOf } from '../rig/foeKinds';
import type { Kind } from '../../sim/types';
import { S, clamp01, easeOut, floorAt, foeById, hash, mix, rise, soulOf, step3, type Ctx, type G, type RiteFrame } from './ctx';

/** The stance before the first step, the iaido beat (home and still before the split), and the split (from the fx). */
export const DRAW = 0.05,
  KNEEL = 0.22,
  SPLIT = 0.92;
/** Flash-steps in every sacrifice (more foes than this share a cut; fewer take several), and the time each one takes. */
export const HOPS = 7;
export const HOP_S = (SPLIT - DRAW - KNEEL) / HOPS;
/** Foes in view merge into at most this many cut targets. */
export const MAX_HOPS = HOPS;
/** The share of a hop he spends crossing from his last spot (the rest he holds the cut). */
const GLIDE = 0.35;
/** The director holds the world until the hero rises out of the kneel. */
export const RELEASE = SPLIT + 0.16;
/** The ink drain's length (geometric: the same fraction darker every frame) and the flood's (out of the kneel). */
const DRAIN_S = 0.2;
const FLOOD_S = 0.3;
const FLOOD_N = 30;
/** Heartbeats in the iaido beat (s after the kneel) and how long each darkens the stage (one or two frames). */
export const BEATS = [0.02, 0.14] as const;
const BEAT_S = 0.05;
/** The least time between two strikes of the Volt's barrage (s). */
const STRIKE_GAP = 0.05;
/** The moon's rise and the clouds' roll (s from the fire). */
const RISE_S = 0.5;
const ROLL_S = 0.25;
/** How long a sacrifice plays (the rite keeps it until then). */
export const FINISHER_S = 1.6;
/** Juice and audio: the sacrifice's impact lands on the split. */
export const CUT = SPLIT;
/** Death time of the rank-th victim: all at once on the split (a frame's stagger at most, left to right). */
export const cutDeath = (at: number, rank: number) => at + SPLIT + Math.min(0.04, rank * 0.008);

/** Cut kinds the hero strikes with, in order (never the same twice running), the afterimage pose and the split angle. */
const CYCLE: StrikeKind[] = ['cleave', 'sweep', 'uppercut', 'spin', 'thrust', 'cleave', 'uppercut'];
/** Blade travel at contact (radians, +x forward, +y up): Bestiary splits the victim along it. */
export const DIR_OF: Partial<Record<StrikeKind, number>> = { cleave: -0.85, sweep: 0, thrust: 0.05, uppercut: 0.95, spin: 0.25 };
/** The ink cut's screen angle on the victim (per kind, for a hero facing +x). */
const SLASH_ANG: Partial<Record<StrikeKind, number>> = { cleave: 0.95, sweep: 0.12, thrust: 0.05, uppercut: -0.9, spin: -0.3 };
const INK = '#1a1029';
/** Where each visit to one foe stands: [height over its feet in its heights (≥ 1: clear over its head), extra
 *  distance from its body (world units)]. */
const VISIT: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.55, 0.6],
  [1.15, 0.2],
  [0, 1.6],
  [0.55, 2],
  [1.15, 1.4],
];

/** A round hole in the ink wash (stage px): centre, radius, and how ragged its edge is (px, optional). */
type Hole = [number, number, number, number?];
type Hop = { at: number; ids: number[]; x: number; y: number; face: 1 | -1; kind: StrikeKind; grounded: boolean; from: { x: number; y: number }; stamp?: HeroStamp };
/** The world span the camera showed last frame (the director holds it through the sacrifice). */
type Span = { x0: number; x1: number; y0: number; y1: number };
type Run = {
  at: number;
  soul?: string;
  power: number;
  quad: boolean;
  victims: Array<{ id: number; at: number }>;
  setCut: (id: number, kind: StrikeKind, dir: number) => void;
  planned: boolean;
  /** Where the hero stood when the world froze (x, y), and the kneel: on the floor under him (kx, floor). */
  home: { x: number; y: number; kx: number; floor: number; grounded: boolean };
  hops: Hop[];
  /** Render time the hero is home in the kneel, and the way he faces there (away from his victims). */
  K: number;
  kneelFace: 1 | -1;
  /** Stage px of the flood's centre (the kneel), the moon's disc (for the ink wash's hole) this frame. */
  flood: [number, number];
  moon: [number, number, number] | null;
  /** A Rite riding on this sacrifice: the rune it casts on the split (both parents for a compound). */
  rite?: string;
  /** The split's soul strikes on the victims (the Rite's form, or Maw's jaws), made once they gape in. */
  split?: Spell[];
  /** Victims' last seen place (the split's bolts and bursts find them after the gore takes over). */
  seen: Map<number, { x: number; y: number }>;
  scorched: Set<number>;
  /** The flood's pace: its front's radius (stage px) at FLOOD_N + 1 even steps of FLOOD_S, and its band width. */
  floodTab: { R: number[]; B: number } | null;
};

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

/** Soul look of the shadows: rim (lit edge), eyes, ink tint for the drained world, the light colour. */
function inkLook(soul: string | undefined) {
  const s = soulOf(soul);
  if (soul === 'Blood') return { rim: '#ff6a3d', eye: '#ffd6b8', wash: '#5a3a46', hot: '#ff6a3d' };
  // (a lighter ink under the storm: the bolts read against it without a big swing)
  if (soul === 'Volt') return { rim: '#9ff8ff', eye: '#ffffff', wash: '#4a5080', hot: s.c };
  if (soul === 'Maw') return { rim: '#ffe39a', eye: '#e8fbff', wash: '#463e4c', hot: s.c };
  return { rim: '#e7c4ff', eye: '#fff1ce', wash: '#413857', hot: s.c };
}
/** Rec. 709 luma of an sRGB colour (0..1): how much a multiply by it keeps. */
function lumaOf(c: string) {
  const [r, g, b] = hex(c);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** The ink wash's coverage `a` s into the drain: a geometric ramp, so the frame's light falls by the same fraction every
 *  frame (T = what the full wash keeps). Returns the multiply alpha. */
export function drainAlpha(a: number, T: number): number {
  const q = clamp01(a / DRAIN_S);
  return T >= 1 ? 1 : (1 - Math.pow(T, q)) / (1 - T);
}

/** How long each afterimage stays after he leaves it (a fade in three steps), so three or four show at a time. */
export const AFTER_S = 0.3;
/** The afterimage's flat soul colour and its rim (mid tones: under the hero's bone mask, never a white blot). */
function stampTone(soul: string | undefined): { fill: [number, number, number]; edge: [number, number, number] } {
  const s = soulOf(soul);
  return { fill: hex(s.lo), edge: hex(s.c) };
}
/** Draw a stamp at world feet (x, y), `k` alpha. */
function blitStamp(g: G, v: Ctx['v'], st: HeroStamp, x: number, y: number, k: number) {
  if (k <= 0) return;
  const [fx, fy] = S(v, x, y);
  const prev = g.globalAlpha;
  g.globalAlpha = prev * k;
  g.save();
  g.translate(fx, fy);
  if (st.face < 0) g.scale(-1, 1);
  // (the painted hero's stamp is at the screen's density: `scale` canvas px per rig px)
  const sc = st.scale ?? 1;
  if (sc !== 1) g.drawImage(st.c, 0, 0, st.c.width, st.c.height, st.X0, st.Y0, st.c.width / sc, st.c.height / sc);
  else g.drawImage(st.c, st.X0, st.Y0);
  g.restore();
  g.globalAlpha = prev;
}

export class Afterimage {
  private runs: Run[] = [];
  private span: Span | null = null;
  private warmed = new Set<string>();

  constructor(private scorch: (s: Scorch) => void = () => {}) {}

  /** A sacrifice fired at `at` (the shadow fx). `victims` die at `cutDeath`; `setCut` names each one's cut. */
  start(at: number, soul: string | undefined, power: number, victims: Array<{ id: number; at: number }>, setCut: (id: number, kind: StrikeKind, dir: number) => void, rite?: string) {
    if (this.runs.some((r) => r.at === at)) return;
    this.runs.push({
      at,
      soul,
      power,
      quad: power >= 5,
      victims,
      setCut,
      planned: false,
      home: { x: 0, y: 0, kx: 0, floor: 0, grounded: true },
      hops: [],
      K: at + SPLIT - KNEEL,
      kneelFace: -1,
      flood: [0, 0],
      moon: null,
      rite,
      seen: new Map(),
      scorched: new Set(),
      floodTab: null,
    });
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
    type Pt = { ids: number[]; x: number; y: number; w: number; h: number };
    let pts: Pt[] = [];
    for (const v of r.victims) {
      const p = foeById(f, v.id);
      if (p) r.seen.set(v.id, { x: p.x, y: p.y });
      if (!p || p.x < sp.x0 + 0.9 || p.x > sp.x1 - 0.9 || p.y < sp.y0 - 0.5 || p.y > sp.y1 - 1) continue;
      const spec = SPECS[lookOf(p.kind as Kind, p.id)];
      pts.push({ ids: [v.id], x: p.x, y: p.y, w: spec?.w ?? 1.6, h: spec?.h ?? 1.6 });
    }
    pts.sort((a, b) => a.x - b.x);
    while (pts.length > MAX_HOPS) {
      let k = 0;
      for (let i = 1; i < pts.length - 1; i++) if (pts[i + 1].x - pts[i].x < pts[k + 1].x - pts[k].x) k = i;
      const a = pts[k],
        b = pts[k + 1];
      pts = [...pts.slice(0, k), { ids: [...a.ids, ...b.ids], x: (a.x + b.x) / 2, y: Math.min(a.y, b.y), w: Math.max(a.w, b.w), h: Math.max(a.h, b.h) }, ...pts.slice(k + 2)];
    }
    // The Archbishop takes a cut too (it doesn't die of it).
    if (f.boss && f.boss.x - 1.6 > sp.x0 + 0.9 && f.boss.x - 1.6 < sp.x1 - 0.9 && pts.length < MAX_HOPS) pts.push({ ids: [], x: f.boss.x - 1.6, y: f.boss.y, w: 1.6, h: 3 });
    // Nobody in reach: he still cuts the air a few strides ahead (afterimages for the soul to strike).
    if (!pts.length) {
      const fwd: 1 | -1 = h.vx < -1 ? -1 : 1;
      const want = h.x + fwd * 2.6;
      const x = want > sp.x0 + 1.2 && want < sp.x1 - 1.2 ? want : h.x - fwd * 2.6;
      pts.push({ ids: [], x, y: h.y, w: 0, h: 1.2 });
    }
    pts.sort((a, b) => a.x - b.x);
    // The visiting order: from the hero's side across them all, then back, until every step is taken.
    const n = pts.length;
    const asc = h.x <= (pts[0].x + pts[n - 1].x) / 2;
    const order: number[] = [];
    for (let i = asc ? 0 : n - 1, d = asc ? 1 : -1; order.length < HOPS; ) {
      order.push(i);
      if (n === 1) continue;
      if (i + d < 0 || i + d >= n) d = -d;
      i += d;
    }
    const visits = new Array<number>(n).fill(0);
    const near = new Array<1 | -1>(n).fill(-1);
    let prev = { x: h.x, y: h.y };
    const xMin = sp.x0 + 0.6,
      xMax = sp.x1 - 0.6;
    r.hops = order.map((pi, i) => {
      const p = pts[pi];
      const v = visits[pi]++;
      // The first visit stops on the near side (where he comes from), facing it; every visit after goes round it:
      // far side, near side, ... at the heights of VISIT (on the ground, up level with its head, high over it), a
      // little wider each lap, so seven cuts on one foe never pile into one blot.
      if (v === 0) near[pi] = prev.x <= p.x ? -1 : 1;
      const [up, wide] = VISIT[v % VISIT.length];
      // (at least a hero's reach apart: small foes still spread his afterimages)
      const lift = up >= 1 ? Math.max(1.9, p.h + 0.3) : up > 0 ? Math.max(0.9, up * p.h) : 0;
      let side: 1 | -1 = v % 2 === 0 ? near[pi] : near[pi] === 1 ? -1 : 1;
      const gap = Math.max(0.9, 0.45 + 0.35 * p.w) + wide + 0.3 * Math.floor(v / VISIT.length);
      let x = p.x + side * gap;
      if (x < xMin || x > xMax) {
        side = side === 1 ? -1 : 1;
        x = p.x + side * gap;
      }
      x = Math.max(xMin, Math.min(xMax, x));
      const face: 1 | -1 = x <= p.x ? 1 : -1;
      const air = lift > 0;
      let y = p.y,
        grounded = false;
      if (air) y = Math.max(p.y, Math.min(p.y + lift, sp.y1 - 2.2));
      else {
        const top = floorAt(f.level, x, p.y + 0.3, 0.1)?.top;
        grounded = top !== undefined && Math.abs(top - p.y) < 0.35;
        if (grounded) y = top!;
      }
      const kind: StrikeKind = air ? (up >= 1 ? 'spin' : 'uppercut') : p.y - r.home.floor > 0.9 ? 'uppercut' : CYCLE[i % CYCLE.length];
      // (the last visit names the cut that splits it)
      for (const id of p.ids) r.setCut(id, kind, DIR_OF[kind] ?? 0);
      const hop: Hop = { at: r.at + DRAW + i * HOP_S, ids: p.ids, x, y, face, kind, grounded, from: prev };
      prev = { x, y };
      return hop;
    });
    r.K = r.at + SPLIT - KNEEL;
    const last = r.hops[r.hops.length - 1];
    // Over a chasm: he kneels a step back from his last grounded cut instead of in the air.
    const g = [...r.hops].reverse().find((q) => q.grounded);
    if (!onFloor && g) {
      const kx = g.x - g.face * 0.9;
      const top = floorAt(f.level, kx, g.y + 0.3, 0.1)?.top;
      r.home = { ...r.home, ...(top !== undefined && Math.abs(top - g.y) < 0.35 ? { kx, floor: top } : { kx: g.x, floor: g.y }), grounded: true };
    }
    // the kneel turns its back on them (iaido): face the way he came home
    r.kneelFace = r.home.kx >= last.x ? 1 : -1;
    if (Math.abs(r.home.kx - last.x) < 0.3) r.kneelFace = last.face === 1 ? -1 : 1;
  }

  /** The hero while a sacrifice moves him, else null (Run's director places him). */
  heroOverride(f: RiteFrame, t: number, m: number): HeroOverride | null {
    const r = this.runs.find((q) => t >= q.at && t < q.at + RELEASE);
    if (!r) return null;
    this.plan(r, f);
    const id = -(POSE_ID + (Math.round(r.at * 100) % 100000) * 4);
    const all = r.victims.map((v) => v.id);
    const base = f.hero;
    if (t < r.at + DRAW) {
      // The draw: everything stops, he plants his feet, blade back at the hip (a frame or two).
      const face = r.hops[0]?.face ?? 1;
      return {
        hero: { ...base, vx: face * 0.05, vy: 0, move: 'run', moveT: 0, moveS: 0, lean: 0.1, spin: 0 },
        strikes: [frozen(id, 'sweep', 2, t, 'wind', 0.7, m, all, 0.9)],
      };
    }
    if (t < r.K) {
      const i = Math.max(0, Math.min(r.hops.length - 1, Math.floor((t - r.at - DRAW) / HOP_S)));
      const hp = r.hops[i];
      const k = clamp01((t - hp.at) / HOP_S);
      // he crosses from his last spot in the first part of the hop (already a third of the way: a smear the streak
      // covers), then holds the cut
      const e = k < GLIDE ? 0.35 + 0.65 * easeOut(k / GLIDE) : 1;
      return {
        hero: { x: mix(hp.from.x, hp.x, e), y: mix(hp.from.y, hp.y, e), vx: hp.face * 12, vy: 0, move: 'dash', moveT: 0.5, moveS: 0.2, grounded: e >= 1 && hp.grounded, lean: 0.3, spin: 0 },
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

  /** Scale the soul's sky plates a coming sacrifice will need, one a frame (each is a canvas readback). */
  warm(c: Ctx, soul: string, quad: boolean) {
    if (!skyAtlas.ready && soul !== 'Siren') void skyAtlas.load();
    const u = c.v.u;
    const jobs: Array<[string, () => unknown]> = [];
    if (skyAtlas.ready) {
      if (soul === 'Blood' || soul === 'Maw') {
        const d = moonD(c.ph, quad);
        for (const lv of [4, 1, 2, 3]) jobs.push([`moon${lv}`, () => skyAtlas.plate(soul === 'Blood' ? 'moonBlood' : 'moonGold', d, d, lv)]);
      } else if (soul === 'Volt') {
        const [w, h] = cloudSize(c.W);
        for (const lv of [4, 1, 2, 3]) jobs.push([`cloud${lv}`, () => skyAtlas.plate('cloud', w, h, lv)]);
        for (const lv of [4, 2, 1]) jobs.push([`veins${lv}`, () => skyAtlas.plate('veins', w, h, lv)]);
      }
    }
    if (inkAtlas.ready) {
      jobs.push(['splat1', () => inkAtlas.fx('splat1', u * 0.75, 0, 'c', false)], ['splat2', () => inkAtlas.fx('splat2', u * 0.75, 0, 'c', false)]);
      jobs.push(['ash', () => inkAtlas.fx('ash', u * 0.7, 0, 'c', false)], ['feathers', () => inkAtlas.fx('feathers', u * 0.6, 0, 'c', false)]);
      if (soul === 'Volt') jobs.push(['pillar', () => inkAtlas.fx('pillar', u * (quad ? 1.7 : 1.4), 0, 'b', false)]);
    }
    for (const [k, fn] of jobs) {
      const key = `${soul}|${quad}|${u}|${c.W}|${c.ph}|${k}`;
      if (this.warmed.has(key)) continue;
      if (this.warmed.size > 256) this.warmed.clear();
      this.warmed.add(key);
      fn();
      return;
    }
  }

  /** Between the far plate and the mid skyline: the soul's sky (a rising moon, a rolling storm bank). */
  drawPlate(c: Ctx) {
    const { t, ph } = c;
    // the play area's world span (above the HUD): the next sacrifice plans its steps inside it
    this.span = { x0: c.v.x0, x1: c.v.x1, y0: (c.v.oy - ph) / c.v.u, y1: c.v.y1 };
    for (const r of this.active(t)) {
      if (!r.planned) this.plan(r, c.frame);
      const a = t - r.at;
      r.moon = null;
      const fl = a - SPLIT;
      // in over a few dithered frames (never a pop), out the same way after the split
      const vis = Math.min(clamp01((a + 0.02) / 0.16), fl < 0 ? 1 : 1 - clamp01(fl / 0.5));
      if (vis <= 0.08) continue;
      const level = ditherLevel(vis);
      // (the Volt's bank is drawn over the wash in drawBack: its own sky, not drained to black with the world)
      if (r.soul === 'Blood' || r.soul === 'Maw') this.moon(c, r, a, level);
    }
  }

  /** Blood's and Maw's moon: Grok's plate rising from behind the skyline into the upper sky, a soul light pool round it. */
  private moon(c: Ctx, r: Run, a: number, level: number) {
    const { g, W, ph } = c;
    const d = moonD(ph, r.quad);
    const img = skyAtlas.plate(r.soul === 'Blood' ? 'moonBlood' : 'moonGold', d, d, level);
    if (!img) return;
    // over the kneel (his silhouette under it), moved clear of the cuts when they crowd it
    const [hx] = S(c.v, r.home.kx, r.home.floor);
    const hop = r.hops.map((q) => S(c.v, q.x, q.y)[0]);
    const lo = Math.min(...hop) - c.v.u,
      hi = Math.max(...hop) + c.v.u;
    let cx = hx;
    if (cx + d / 2 > lo && cx - d / 2 < hi) cx = hx - lo < hi - hx ? Math.round(lo - d / 2) : Math.round(hi + d / 2);
    cx = Math.max(d / 2 + 2, Math.min(W - d / 2 - 2, cx));
    const top = Math.round(ph * 0.1 + d / 2),
      low = Math.round(ph * 0.62 + d / 2);
    const cy = Math.round(mix(low, top, c.m ? easeOut(clamp01(a / RISE_S)) : 1));
    const R = Math.round((d * 0.86) / 4) * 4;
    const halo = lightPool(r.soul === 'Blood' ? '#ff6a3d' : '#ffd576', R);
    if (halo) {
      const op = g.globalCompositeOperation;
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.18 * level;
      g.drawImage(halo, cx - R, cy - R);
      g.globalAlpha = 1;
      g.globalCompositeOperation = op;
    }
    g.drawImage(img, Math.round(cx - d / 2), Math.round(cy - d / 2));
    r.moon = [cx, cy, d / 2 + 1];
  }

  /** Volt's cloud bank: three of Grok's thunderheads rolling down over the top of the stage while it drains (over the
   *  wash, so the soul's sky keeps its colour like the moons do); their veins light only when a bolt strikes (a faint
   *  flicker per afterimage, full on the split's barrage). */
  private clouds(c: Ctx, r: Run, a: number) {
    const fl0 = a - SPLIT;
    const vis = Math.min(clamp01((a + 0.02) / 0.16), fl0 < 0 ? 1 : 1 - clamp01(fl0 / 0.5));
    if (vis <= 0.08) return;
    const level = ditherLevel(vis);
    const { g, W, ph } = c;
    const [w, h] = cloudSize(W);
    const cloud = skyAtlas.plate('cloud', w, h, level);
    if (!cloud) return;
    const base = Math.round(ph * 0.3) - h;
    const y = Math.round(mix(-h - 2, base, c.m ? easeOut(clamp01((a + 0.02) / ROLL_S)) : 1));
    const xs = [0, 1, 2].map((j) => Math.round(-W * 0.12 + j * W * 0.37));
    const wx = (sx: number) => c.v.x0 + (sx / W) * (c.v.x1 - c.v.x0);
    const lit = c.m ? stormLit(r, c.t, xs.map((x) => [wx(x), wx(x + w)] as const)) : [0, 0, 0];
    xs.forEach((x, j) => {
      const flip = j % 2 === 1;
      const yy = y + (j === 1 ? -Math.round(h * 0.08) : 0);
      blit(g, cloud, x, yy, flip);
      const veins = lit[j] ? skyAtlas.plate('veins', w, h, lit[j]) : null;
      if (veins) blit(g, veins, x, yy, flip);
    });
    // the barrage lights the bank's underside: a stepped band of storm light, brightest at the foot
    const fl = a - SPLIT;
    // (each part of the split's light starts on its own beat: veins 0.025 s, first strike 0.05 s, this band 0.075 s)
    if (c.m && fl >= 0.075 && fl < 0.175) {
      const band = lightField('#9ff8ff', W, 4, 0.05, 0.25);
      if (band) {
        const op = g.globalCompositeOperation;
        g.globalCompositeOperation = 'lighter';
        g.drawImage(band, 0, base + h - 6);
        g.globalCompositeOperation = op;
      }
    }
  }

  /** Behind the actors: the drained world (an ink wash with holes for the moon and the returning colour), the flood's
   *  front, the afterimages and their shards. */
  drawBack(c: Ctx) {
    const { g, t, v } = c;
    for (const r of this.active(t)) {
      if (!r.planned) this.plan(r, c.frame);
      const a = t - r.at;
      const L = inkLook(r.soul);
      const T = lumaOf(L.wash);
      r.flood = S(v, r.home.kx, r.home.floor + 0.5);
      const fl = a - SPLIT;
      const { R, B, done } = this.floodAt(c, r, fl);
      const moon = r.moon && r.moon[2] > 0.5 ? [r.moon] : [];
      const washed = fl < 0 || !done;
      if (fl < 0) {
        // the drain: one wash, deeper every frame by the same fraction
        const k = drainAlpha(a + 0.02, T);
        if (k > 0) this.wash(c, [{ tint: L.wash, sat: 0.85 * clamp01((a + 0.02) / (DRAIN_S * 0.7)), mul: k, holes: moon }]);
        // the heartbeats: the stage darkens a tenth for a frame or two
        if (beatAt(a)) this.wash(c, [{ tint: '#e6e6e6', sat: 0, mul: 1, holes: [] }]);
      } else if (!done) {
        // the flood: three stepped bands of colour coming back, each a third of the wash
        const per = (1 - Math.pow(T, 1 / 3)) / (1 - T);
        const layers = [0, 1, 2].map((j) => {
          const rr = R - ((2 - j) * B) / 3;
          return { tint: L.wash, sat: 0.47, mul: per, holes: rr > 0.5 ? [...moon, [r.flood[0], r.flood[1], rr, Math.min(rr, B / 5)] as Hole] : moon };
        });
        this.wash(c, layers);
        this.front(c, r, R, B, L);
      }
      if (r.soul === 'Volt' && washed) this.clouds(c, r, a);
      // The afterimages: his own silhouette (the rig's frame, stamped while he held the cut) in flat soul colour where
      // he stood, from the moment he left for AFTER_S (three or four at a time), victims lit as he cuts them.
      const tone = stampTone(r.soul);
      const seen = heroLast();
      r.hops.forEach((hp) => {
        const left = hp.at + HOP_S;
        if (t < left && seen && t >= hp.at + HOP_S * GLIDE && Math.abs(seen.x - hp.x) < 0.05 && Math.abs(seen.y - hp.y) < 0.05 && Math.abs(seen.t - c.frame.t) < 0.06)
          hp.stamp = heroStamp(tone.fill, tone.edge) ?? hp.stamp;
        const q = t - left;
        if (q < 0 || q >= AFTER_S || !hp.stamp) return;
        // (at most two thirds strong: an echo of him, never a solid blot over the drained stage)
        const k = 0.66 * step3(1 - q / AFTER_S);
        blitStamp(g, v, hp.stamp, hp.x, hp.y, k);
        // a Quartet leaves an echo half way along the streak
        if (r.quad && q < AFTER_S / 2) blitStamp(g, v, hp.stamp, (hp.from.x + hp.x) / 2, (hp.from.y + hp.y) / 2, k * 0.5);
      });
      // A Rite: its sigil burns on the floor round the kneel from the kneel through the split.
      if (r.rite && t >= r.K - 0.05 && fl < 0.35) this.sigil(c, r, t - (r.K - 0.05), fl);
    }
  }

  /** The flood's front: ink motes and soul sparks riding the outer band (never a drawn ring). */
  private front(c: Ctx, r: Run, R: number, B: number, L: ReturnType<typeof inkLook>) {
    const { g, W, ph } = c;
    const [fx, fy] = r.flood;
    const n = r.quad ? 72 : 44;
    for (let i = 0; i < n; i++) {
      const ang = hash(r.at * 3 + i * 3.7) * Math.PI * 2;
      const rr = R - B * (0.1 + 0.5 * hash(i * 1.3 + r.at));
      if (rr <= 2) continue;
      const x = Math.round(fx + Math.cos(ang) * rr),
        y = Math.round(fy + Math.sin(ang) * rr);
      if (x < 0 || x >= W || y < 0 || y >= ph) continue;
      const soul = i % 3 === 0;
      px(g, x, y, soul ? L.rim : INK, 1, 1);
      if (!soul && i % 4 === 1) px(g, x + 1, y, INK);
    }
  }

  /** The flood's pace, worked out once per sacrifice: the stage's distances from the kneel sorted, the front's middle
   *  reaching the share A(q) of them at q of FLOOD_S, where A grows so the stage's light (the colour coming back, from
   *  T of itself to all of it) climbs by the same ratio every frame. A disc growing at a steady speed would light a
   *  dark stage +40% in one frame once its area took off. */
  private floodTab(c: Ctx, r: Run) {
    if (r.floodTab) return r.floodTab;
    const [fx, fy] = S(c.v, r.home.kx, r.home.floor + 0.5);
    const T = Math.max(0.05, lumaOf(inkLook(r.soul).wash));
    const B = flowBand(Math.hypot(c.W, c.H), r.quad);
    const d: number[] = [];
    for (let j = 0; j < 20; j++) for (let i = 0; i < 32; i++) d.push(Math.hypot(((i + 0.5) / 32) * c.W - fx, ((j + 0.5) / 20) * c.ph - fy));
    d.sort((p, q) => p - q);
    const far = d[d.length - 1];
    const R = Array.from({ length: FLOOD_N + 1 }, (_, k) => {
      if (k === 0) return 0;
      const A = (Math.pow(1 / T, k / FLOOD_N) - 1) / (1 / T - 1);
      return k === FLOOD_N ? far + B + 2 : d[Math.min(d.length - 1, Math.floor(A * d.length))] + B / 2;
    });
    // (never shrinking)
    for (let k = 1; k <= FLOOD_N; k++) R[k] = Math.max(R[k], R[k - 1]);
    return (r.floodTab = { R, B });
  }
  /** The flood's front radius and band `fl` s after the split (stage px), and whether it has passed the whole stage. */
  private floodAt(c: Ctx, r: Run, fl: number): { R: number; B: number; done: boolean } {
    const tab = this.floodTab(c, r);
    if (fl < 0) return { R: -1, B: tab.B, done: false };
    const q = (fl / FLOOD_S) * FLOOD_N;
    if (q >= FLOOD_N) return { R: tab.R[FLOOD_N], B: tab.B, done: true };
    const k = Math.floor(q);
    return { R: mix(tab.R[k], tab.R[k + 1], q - k), B: tab.B, done: false };
  }
  /** The Volt barrage's schedule (key 'v<id>' per victim, 'p<hop>' per pillar → start time): every victim wants its
   *  bolt just after the split and every pillar (one where afterimages crowd) as the flood breaks its afterimage, but
   *  none starts within STRIKE_GAP of the one before, so the barrage lights the stage a strike at a time (a pile of
   *  bolts landing on one frame stepped the light past the photosensitivity limit). */
  private strikes(c: Ctx, r: Run): Map<string, number> {
    const ev: Array<[string, number]> = [];
    const done = new Set<number>();
    for (const hp of r.hops)
      for (const id of hp.ids)
        if (!done.has(id)) {
          done.add(id);
          ev.push(['v' + id, r.at + SPLIT + 0.05]);
        }
    r.hops.forEach((hp, i) => {
      if (r.hops.slice(0, i).some((o) => Math.hypot(o.x - hp.x, o.y - hp.y) < 1.4)) return;
      const [sx, sy] = S(c.v, hp.x, hp.y);
      ev.push(['p' + i, this.breakAt(c, r, sx, sy)]);
    });
    // (a stable sort: victims keep their order)
    ev.sort((x, y) => x[1] - y[1]);
    const out = new Map<string, number>();
    let last = -Infinity;
    for (const [k, t0] of ev) out.set(k, (last = Math.max(t0, last + STRIKE_GAP)));
    return out;
  }
  /** When the flood's front (its middle) reaches a point (stage px). */
  private breakAt(c: Ctx, r: Run, sx: number, sy: number) {
    const { R, B } = this.floodTab(c, r);
    const [fx, fy] = S(c.v, r.home.kx, r.home.floor + 0.5);
    const d = Math.hypot(sx - fx, sy - fy) + B / 3;
    for (let k = 1; k <= FLOOD_N; k++)
      if (R[k] >= d) return r.at + SPLIT + ((k - 1 + clamp01((d - R[k - 1]) / Math.max(1e-6, R[k] - R[k - 1]))) / FLOOD_N) * FLOOD_S;
    return r.at + SPLIT + FLOOD_S;
  }

  /** Ink wash layers over everything drawn so far (the plates, the level), each with round holes left alone: drain the
   *  colour (`sat`), then multiply toward the tint (`mul`). */
  private wash(c: Ctx, layers: Array<{ tint: string; sat: number; mul: number; holes: Hole[] }>) {
    const { g, W, H } = c;
    const op = g.globalCompositeOperation;
    for (const [li, ly] of layers.entries()) {
      const holes = ly.holes.filter((q) => q[2] > 0.5);
      const fill = (fn: (x: number, y: number, w: number, h: number) => void) => {
        if (!holes.length) return fn(0, 0, W, H);
        // rows outside every hole merge into one block; rows through a hole are filled around it
        let y = 0;
        while (y < H) {
          const cuts: Array<[number, number]> = [];
          for (const [hx, hy, hr, rag] of holes) {
            const dy = y + 0.5 - hy;
            if (Math.abs(dy) >= hr) continue;
            // a ragged edge (each row's half-width jittered up to `rag` px): the flood's bands dissolve, never a circle
            const w = Math.max(0, Math.sqrt(hr * hr - dy * dy) - (rag ? rag * hash(y * 1.37 + li * 9.1) : 0));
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
      if (ly.sat > 0) {
        g.globalCompositeOperation = 'saturation';
        g.globalAlpha = Math.min(1, ly.sat);
        g.fillStyle = '#808080';
        fill((x, y, w, h) => w > 0 && g.fillRect(x, y, w, h));
      }
      if (ly.mul > 0) {
        g.globalCompositeOperation = 'multiply';
        g.globalAlpha = Math.min(1, ly.mul);
        g.fillStyle = ly.tint;
        fill((x, y, w, h) => w > 0 && g.fillRect(x, y, w, h));
      }
    }
    g.globalCompositeOperation = op;
    g.globalAlpha = 1;
  }

  /** An afterimage breaking up: tiles of its sprite fly apart, an ink splat, ash and feathers drift off. */
  /** A Rite's sigil: rings on the floor round the kneel in its souls' colours (a compound alternates its parents),
   *  ticks between them, drawing in from the kneel and gone by the flood's end. */
  private sigil(c: Ctx, r: Run, q: number, fl: number) {
    const { g, v } = c;
    const souls = r.rite && isRune(r.rite) ? soulsOf(r.rite) : [(r.soul ?? 'Siren') as 'Siren'];
    const [cx, cy] = S(v, r.home.kx, r.home.floor);
    const grow = clamp01(q / 0.12);
    const cover = fl < 0 ? 1 : 1 - clamp01(fl / 0.35);
    const clip = [0, 0, c.W, c.ph];
    const R0 = v.u * (1.3 + 0.9 * grow);
    for (let k = 0; k < 3; k++) {
      const rx = R0 * (1 - k * 0.22);
      const col = soulOf(souls[k % souls.length]);
      ring(g, cx, cy, rx, Math.max(2, rx * 0.26), k ? col.c : col.hi, 1, cover, clip);
    }
    // ticks round the outer ring (runes), turning slowly
    const n = 8;
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2 + (c.m ? q * 1.5 : 0);
      const x = cx + Math.cos(ang) * R0 * 0.89,
        y = cy + Math.sin(ang) * R0 * 0.89 * 0.26;
      if (!dith(Math.round(x), Math.round(y), cover)) continue;
      px(g, x, y - 1, soulOf(souls[k % souls.length]).hi, 1, 3);
    }
  }

  /** In front of the actors: the streaks, the ink cuts, the iaido beat (glint, ash), the split's payoff, the Volt's
   *  bolts, Blood's rain. */
  drawFront(c: Ctx) {
    const { g, v, t } = c;
    for (const r of this.active(t)) {
      if (!r.planned) this.plan(r, c.frame);
      const L = inkLook(r.soul);
      const a = t - r.at;
      for (const vic of r.victims) {
        const p = foeById(c.frame, vic.id);
        if (p && p.reaction !== 'dead') r.seen.set(vic.id, { x: p.x, y: p.y });
      }
      // Streaks: each step leaves a line of ink from where he was to where he is, gone in a few frames.
      const legs = [...r.hops.map((h) => ({ at: h.at, from: h.from, to: { x: h.x, y: h.y } })), { at: r.K, from: r.hops[r.hops.length - 1] ?? r.home, to: { x: r.home.kx, y: r.home.floor } }];
      for (const leg of legs) {
        const q = t - leg.at;
        if (q < 0 || q > 0.14) continue;
        const [x0, y0] = S(v, leg.from.x, leg.from.y + 0.55 * HU);
        const [x1, y1] = S(v, leg.to.x, leg.to.y + 0.55 * HU);
        const cover = 1 - q / 0.14;
        const skip = (x: number, y: number) => y > c.ph || !dith(x, y, cover);
        line(g, x0, y0, x1, y1, INK, 3, skip);
        line(g, x0, y0, x1, y1, q < 0.05 ? '#f4eaff' : L.rim, 1, skip);
      }
      // The ink cut on every victim, from each blow until the split opens it (a foe cut twice wears both).
      for (const hp of r.hops)
        for (const id of hp.ids) {
          if (t < hp.at || t >= r.at + SPLIT + 0.02) continue;
          const p = foeById(c.frame, id);
          if (!p) continue;
          const [vx, vy] = S(v, p.x, p.y + 0.55);
          const ang = (SLASH_ANG[hp.kind] ?? 0.5) * hp.face;
          drawInk(g, t - hp.at < 0.06 ? 'slash3' : 'slash2', vx, vy, v.u, { scale: 0.8, angle: hp.face < 0 ? Math.PI - ang : ang });
          if (t - hp.at < 0.08 && c.m) {
            drawFx(g, 'blood1', vx, vy, v.u, { scale: 0.45, alpha: 1 - (t - hp.at) / 0.08 });
            drawFx(g, 'sparks1', vx, vy, v.u, { scale: 0.35, angle: ang, alpha: 1 - (t - hp.at) / 0.08 });
          }
        }
      if (t >= r.K && a < SPLIT + 0.1) this.beat(c, r, L);
      if (!r.split && a >= SPLIT - 0.3 && (r.rite || r.soul === 'Maw')) {
        const targets = r.victims.flatMap((vic) => {
          const p = r.seen.get(vic.id);
          return p ? [{ id: vic.id, at: vic.at, x: p.x, y: p.y, dead: true, seen: true }] : [];
        });
        const lead = (r.soul ?? 'Siren') as 'Maw' | 'Blood' | 'Volt' | 'Siren';
        // (a Volt sacrifice already has its barrage: its Rite adds only the other parent)
        const rune = r.rite && isRune(r.rite) ? r.rite : undefined;
        r.split = makeSpells({ id: -Math.round(r.at * 1000), at: r.at + SPLIT - 0.25, soul: lead, power: 5, rune }, targets).filter((sp) => !(r.soul === 'Volt' && sp.f.soul === 'Volt' && rune && soulsOf(rune).length > 1));
      }
      if (r.soul === 'Volt') this.barrage(c, r);
      const fl = a - SPLIT;
      if (fl < 0) continue;
      // The split: on every victim a bright cut line for two frames, blood and ink bursting out, the soul's mark.
      const ids = new Set<number>();
      for (const hp of [...r.hops].reverse())
        for (const id of hp.ids) {
          if (ids.has(id)) continue;
          ids.add(id);
          const p = r.seen.get(id);
          if (!p || fl > 0.3) continue;
          const [vx, vy] = S(v, p.x, p.y + 0.55);
          const ang0 = (SLASH_ANG[hp.kind] ?? 0.5) * hp.face;
          const ang = hp.face < 0 ? Math.PI - ang0 : ang0;
          if (fl < 0.07) {
            const dx = Math.round(Math.cos(ang) * v.u * 0.8),
              dy = Math.round(Math.sin(ang) * v.u * 0.8);
            line(g, vx - dx, vy - dy, vx + dx, vy + dy, INK, 3);
            line(g, vx - dx, vy - dy, vx + dx, vy + dy, '#fff6dc', 1);
          }
          // (bursting in over two frames: half the pixels, then all)
          const pop = fl < 0.033 ? 0.5 : 1;
          if (c.m || fl > 0.03) {
            drawFx(g, 'blood2', vx, vy, v.u, { scale: 0.9, angle: ang, alpha: Math.min(pop, 1 - fl / 0.3) });
            drawFx(g, 'blood3', vx + Math.round(hp.face * v.u * 0.3), vy - 2, v.u, { scale: 0.7, angle: ang + 1.2, alpha: Math.min(pop, 1 - fl / 0.24) });
          }
          if (fl < 0.16) drawInk(g, id % 2 ? 'splat1' : 'splat2', vx, vy, v.u, { scale: 0.75, alpha: 1 - fl / 0.16 });
          if (fl < 0.2) {
            if (r.soul === 'Blood') drawInk(g, 'crescent', vx, vy, v.u, { scale: 0.9, angle: ang + Math.PI / 2, alpha: Math.min(pop, 1 - fl / 0.2) });
            else drawFx(g, 'slash2', vx, vy, v.u, { scale: 0.8, angle: ang + Math.PI / 2, alpha: Math.min(pop, 1 - fl / 0.2) });
          }
        }
      // The split's strikes: a Rite casts its form on every victim (both parents for a compound); Maw's jaws close on
      // them all; they gape in before the split and land on it.
      for (const sp of r.split ?? []) sp.draw(c, 'front');
      // Blood rain onto the platforms.
      if (r.soul === 'Blood') this.rain(c, r, fl);
    }
  }

  /** The iaido beat: a glint running down the planted blade, ink ash drifting off him and his afterimages. */
  private beat(c: Ctx, r: Run, L: ReturnType<typeof inkLook>) {
    const { g, v, t } = c;
    const q = clamp01((t - r.K) / KNEEL);
    const h = c.frame.hero;
    if (t < r.at + SPLIT) {
      // the blade as the rig drew it (at his scale), else his skeleton's scaled to HERO_DRAW
      const b = heroBlade();
      let gx: number, gy: number, tx: number, ty: number;
      if (b && Math.abs(b.t - c.frame.t) < 0.06) {
        [gx, gy] = S(v, b.grip[0], b.grip[1]);
        [tx, ty] = S(v, b.tip[0], b.tip[1]);
      } else {
        const sk = heroSkeleton(h, heroPhase(c.frame.strikes, t, c.m));
        const face = (h.vx < -1 ? -1 : 1) * sk.face;
        const W = (p: readonly [number, number]) => S(v, h.x + p[0] * face * HU, h.y - p[1] * HU);
        [gx, gy] = W(sk.grip);
        [tx, ty] = W(sk.tip);
      }
      // the rig draws the planted blade only down to the floor line, so the glint stops there too (a glint run on
      // into the platform reads as a line tying him to the deck)
      const fy = S(v, h.x, h.y)[1] - 1;
      if (ty > fy && ty > gy) {
        const cut = clamp01((fy - gy) / (ty - gy));
        tx = gx + (tx - gx) * cut;
        ty = gy + (ty - gy) * cut;
      }
      const k = easeOut(clamp01(q / 0.85));
      const x = Math.round(mix(gx, tx, k)),
        y = Math.round(mix(gy, ty, k));
      // the light on the edge behind the glint, then the star itself (a pixel cross that pulses)
      line(g, gx, gy, x, y, L.rim, 1, (px0, py0) => !dith(px0, py0, 0.5));
      const arm = 1 + (Math.floor(q * 14) % 2);
      px(g, x - arm - 1, y, '#fff6dc', arm, 1);
      px(g, x + 2, y, '#fff6dc', arm, 1);
      px(g, x, y - arm - 1, '#fff6dc', 1, arm);
      px(g, x, y + 2, '#fff6dc', 1, arm);
      px(g, x - 1, y - 1, '#ffffff', 3, 3);
    }
    // ash: motes rising off the kneel and off every afterimage still standing
    const a = t - r.K;
    const src = [{ x: r.home.kx, y: r.home.floor + 0.6 * HU, n: 10 }, ...r.hops.map((hp) => ({ x: hp.x, y: hp.y + 1.1 * HU, n: 2 }))];
    let s = 0;
    for (const o of src)
      for (let i = 0; i < o.n; i++, s++) {
        const hs = hash(r.at + s * 1.7);
        const rise = a * (0.6 + 0.8 * hs) * (c.m ? 1 : 0.4);
        const sway = Math.sin(a * 9 + s) * 0.12 * c.m;
        const [mx, my] = S(v, o.x + (hash(s * 2.3) - 0.5) * 1.2 + sway, o.y + (hash(s * 4.1) - 0.5) * 0.8 + rise);
        if (my < c.ph) px(g, mx, my, s % 4 === 0 ? L.rim : INK, 1, s % 5 === 0 ? 2 : 1);
      }
    if (a < KNEEL + 0.1) drawInk(g, 'ash', ...S(v, r.home.kx - r.kneelFace * 0.3, r.home.floor + 0.9 * HU + a * 1.2 * c.m), v.u, { scale: 0.5, alpha: 1 - a / (KNEEL + 0.1) });
  }

  /** Volt: a forked bolt onto each afterimage as he leaves it, then on the split a barrage onto every victim (scorching
   *  the floor) and a pillar on each afterimage as the flood breaks it. Thin channels: the light pools carry the glow. */
  private barrage(c: Ctx, r: Run) {
    const { g, v, t, ph } = c;
    const top = Math.round(ph * 0.26);
    r.hops.forEach((hp, i) => {
      const q = t - (hp.at + HOP_S);
      if (q < 0 || q > 0.14) return;
      const [sx, sy] = S(v, hp.x, hp.y + 1.1 * HU);
      forkBolt(g, sx, top, sy, Math.round(r.at * 100) + i * 13, q, 0.14, v.u, 3, 2);
    });
    const when = this.strikes(c, r);
    for (const [key, tv] of when) {
      if (key[0] !== 'v') continue;
      const id = Number(key.slice(1));
      const q = t - tv;
      const p = r.seen.get(id);
      if (!p || q < -0.03 || q > 0.3) continue;
      if (q >= 0 && !r.scorched.has(id)) {
        r.scorched.add(id);
        const fl = floorAt(c.frame.level, p.x, p.y);
        if (fl) this.scorch({ x: p.x, y: fl.top, w: r.quad ? 1.5 : 1.2, at: tv });
      }
      const [ex, ey] = S(v, p.x, p.y + 0.5);
      forkBolt(g, ex, top, ey, id * 31 + Math.round(r.at * 10), q, 0.3, v.u, r.quad ? 4 : 3, 3);
      if (q >= 0 && q < 0.1 && c.m) drawFx(g, 'star', ex, ey, v.u, { scale: r.quad ? 0.7 : 0.5 });
    }
    r.hops.forEach((hp, i) => {
      const at = when.get('p' + i);
      if (at === undefined) return;
      const [sx, sy] = S(v, hp.x, hp.y);
      const q = t - at;
      if (q < 0 || q > 0.34) return;
      // (its leader feels down for a frame first)
      forkBolt(g, sx, top, sy - Math.round(v.u * 0.2), Math.round(r.at * 100) + i * 7 + 1, q - 0.04, 0.3, v.u, r.quad ? 4 : 3, 2);
      // (the pillar is the brightest thing on the stage: it dithers in over the first frames, like the split's light)
      drawInk(g, 'pillar', sx, sy + 1, v.u, { scale: r.quad ? 1.5 : 1.25, pivot: 'b', alpha: Math.min(1.2 * rise(q), 1 - q / 0.3) });
    });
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

  /** Light pools: the kneel's soul light (swelling on each heartbeat, bursting on the split), each victim as it splits,
   *  the Volt's strike feet. Every light the split lights climbs in over four frames (`rise`), so the payoff brightens
   *  the stage inside the photosensitivity step instead of leaning on the guard. */
  lights(c: Ctx) {
    const out: Array<[number, number, number, number, string]> = [];
    for (const r of this.active(c.t)) {
      const L = inkLook(r.soul);
      const a = c.t - r.at;
      const fl = a - SPLIT;
      // (the Volt's cyan is the brightest soul light: its pools burn lower)
      const s = r.soul === 'Volt' ? 0.65 : 1;
      if (c.t >= r.K && fl < 0.4) out.push([r.home.kx, r.home.floor + 0.5, fl < 0 ? 1.2 : 2, fl < 0 ? (beatAt(a) ? 0.5 : 0.25) * s : 0.6 * s * Math.min(rise(fl), clamp01((0.4 - fl) / 0.2)), L.hot]);
      // each victim lit in the soul's light as he cuts it
      for (const hp of r.hops) {
        const q = c.t - hp.at;
        if (q < 0 || q > AFTER_S || fl >= 0) continue;
        for (const id of hp.ids) {
          const p = r.seen.get(id);
          if (p) out.push([p.x, p.y + 0.6, 1.0, 0.4 * s * Math.min(rise(q), 1 - q / AFTER_S), L.hot]);
        }
      }
      for (const sp of r.split ?? []) out.push(...sp.lights(c));
      if (fl >= 0 && fl < 0.32)
        for (const vic of r.victims) {
          const p = r.seen.get(vic.id);
          // (a Volt victim lights up with its own bolt)
          const q = r.soul === 'Volt' ? c.t - (this.strikes(c, r).get('v' + vic.id) ?? c.t) : fl;
          if (p && q >= 0) out.push([p.x, p.y + 0.6, 1.3, 0.55 * s * Math.min(rise(q), clamp01((0.32 - q) / 0.12)), L.hot]);
        }
      if (r.soul === 'Volt' && c.m) {
        const when = this.strikes(c, r);
        r.hops.forEach((hp, i) => {
          const q = c.t - (hp.at + HOP_S);
          if (q >= 0 && q < 0.1 && c.t < r.K + 0.1) out.push([hp.x, hp.y + 0.8 * HU, 1.2, 0.4 * (1 - q / 0.1), '#9ff8ff']);
          // each pillar's foot as it strikes
          const at = when.get('p' + i);
          const qb = at === undefined ? -1 : c.t - at;
          if (qb >= 0 && qb < 0.4) out.push([hp.x, hp.y + 0.3, r.quad ? 2.2 : 1.8, 0.35 * Math.min(rise(qb), clamp01((0.4 - qb) / 0.2)), '#9ff8ff']);
        });
      }
    }
    // pools of one colour closer than their radius merge into the first (clustered cuts never stack into a white haze)
    const kept: typeof out = [];
    for (const p of out) if (!kept.some((q) => q[4] === p[4] && Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.max(q[2], p[2]) * 0.9)) kept.push(p);
    return kept;
  }
  /** Extra swing for a hanging bell/chain at (x, y): the flood passing it (Siren's toll; a Quartet rings any). */
  kick(x: number, y: number, t: number) {
    let k = 0;
    for (const r of this.runs) {
      if (r.soul !== 'Siren' && !r.quad) continue;
      const q = t - (r.at + SPLIT + Math.hypot(x - r.home.kx, y - r.home.floor) / 40);
      if (q < 0 || q > 2) continue;
      k += (r.quad ? 0.6 : 0.45) * Math.sin(q * 13) * Math.exp(-q * 2.4);
    }
    return k;
  }
  dispose() {
    this.warmed.clear();
    this.runs = [];
  }
  get cached() {
    return skyAtlas.size;
  }
}

/** A heartbeat darkens the stage now (`a` s after the fire). */
function beatAt(a: number) {
  const k = a - (SPLIT - KNEEL);
  return BEATS.some((b) => k >= b && k < b + BEAT_S);
}
/** The storm veins now: a dither level per cloud (0 = unlit) given each cloud's x span (world): a quarter of the
 *  struck cloud's veins as each afterimage is struck, half of every cloud's on the split (climbing in and out: the
 *  veins are the brightest pixels in the bank, so they stay inside the step limit). */
function stormLit(r: Run, t: number, spans: ReadonlyArray<readonly [number, number]>): number[] {
  const fl = t - r.at - SPLIT;
  if (fl >= 0.025 && fl < 0.25) return spans.map(() => (fl < 0.1 || fl >= 0.19 ? 1 : 2));
  const out = spans.map(() => 0);
  for (const hp of r.hops) {
    const q = t - (hp.at + HOP_S);
    if (q < 0 || q >= 0.04) continue;
    const j = spans.findIndex(([x0, x1]) => hp.x >= x0 && hp.x < x1);
    if (j >= 0) out[j] = 1;
  }
  return out;
}
const moonD = (ph: number, quad: boolean) => Math.max(16, Math.round(ph * (quad ? 0.46 : 0.4)));
function cloudSize(W: number): [number, number] {
  const w = Math.round(W * 0.56);
  return [w, Math.round(w * 0.6)];
}
/** Width of the flood's stepped front (stage px). */
const flowBand = (diag: number, quad: boolean) => Math.round(diag * (quad ? 0.3 : 0.22));

function blit(g: G, img: CanvasImageSource, x: number, y: number, flip: boolean) {
  if (!flip) return g.drawImage(img, x, y);
  const w = (img as { width: number }).width;
  g.save();
  g.translate(x + w, y);
  g.scale(-1, 1);
  g.drawImage(img, 0, 0);
  g.restore();
}

/** A bolt from the cloud base (y0) onto (x, y1), `life` s long: a leader the frame before, the channel (ivory core in its
 *  blue sheath) with `forks` branches for its first third, then fading out pixel by pixel. */
function forkBolt(g: G, x: number, y0: number, y1: number, seed: number, q: number, life: number, u: number, w: number, forks: number) {
  const flick = Math.floor(Math.max(0, q) * 15);
  const pts = boltPath(x, y0, y1, seed + flick * 7, u);
  if (q < 0) {
    const upto = Math.floor(pts.length * 0.55) & ~1;
    for (let i = 2; i < upto; i += 2) line(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], '#75f5fa');
    return;
  }
  const hot = life * 0.36;
  if (q < hot) {
    for (let i = 2; i < pts.length; i += 2) line(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], '#3aa6e0', w);
    for (let i = 2; i < pts.length; i += 2) line(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], '#ffffff', Math.max(1, w - 2));
    for (let k = 0; k < forks; k++) {
      const i = 2 * (2 + k * 2);
      if (i + 1 >= pts.length) break;
      const side = hash(seed + k * 5) < 0.5 ? -1 : 1;
      let fx = pts[i],
        fy = pts[i + 1];
      // (short and kinked: the middle segment jinks back, so a fork reads as a crack of light, not a straight ray)
      for (let s = 0; s < 3; s++) {
        const zig = s === 1 ? -0.5 : 1;
        const nx = Math.round(fx + side * zig * u * (0.14 + 0.18 * hash(seed + k * 7 + s + flick))),
          ny = Math.round(fy + u * (0.12 + 0.16 * hash(seed + k * 11 + s)));
        line(g, fx, fy, nx, ny, s ? '#3aa6e0' : '#75f5fa');
        fx = nx;
        fy = ny;
      }
    }
    return;
  }
  const cover = 1 - (q - hot) / (life - hot);
  for (let i = 2; i < pts.length; i += 2) if (hash(i + flick) < cover) line(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], i & 2 ? '#75f5fa' : '#2f8fc4');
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
