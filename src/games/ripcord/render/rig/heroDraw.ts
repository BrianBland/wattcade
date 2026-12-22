// RIPCORD v4 hero compositor (owner: Blade): poses the skeleton, steps the secondary motion, blits the cutout sprites
// into a small pixel buffer in depth order, adds the pixel-art smear, paints the soul glow on the blade (heroBlade.ts),
// outlines and rim-lights the silhouette, and draws the result into the low-res stage at whole art pixels. Sparks and
// impact puffs go straight to the stage.
import { heroFace, type HeroPose, type RunFrame, type Strike } from '../run/types';
import { heroPhase } from '../run/strikes';
import { HeroAnimator, RIG, near, solve, type Skeleton, type StrikeForm, type StrikeView } from './heroPose';
import { BladeAnim, SOUL_RGB, bladeInput, pack, soulsOf } from './heroBlade';
import { HeroSecondary } from './heroSecondary';
import { drawFx, fxAtlas, type FxName, type FxPivot } from './fxAtlas';
import { HERO_DRAW } from '../run/tune';
import { MJ_SCALE, blitMj, composeMj, mjAtlas, mjDensity, stampMj } from './heroMj';

type G = CanvasRenderingContext2D;
/** Run sets these: motion scale (reduced motion → 0), the key light's direction (screen, toward the light) and the
 *  warm gold of the rim it puts on his lit edge. */
export const rigOptions: {
  motion: number;
  light: [number, number];
  rim: readonly [number, number, number];
  /** The deck's soul tease (the name is the v3 halo's): the blade's glow and its bright bevel lean toward `c` by `k`
   *  (0..1), so a crawling reel shows on the sword. */
  haloTint: { c: readonly [number, number, number]; k: number } | null;
  /** Bump to light the next glow segment of the blade for a moment (one per rune the deck shows). */
  haloTick: number;
} = { motion: 1, light: [-0.7, -0.7], rim: [255, 196, 104], haloTint: null, haloTick: 0 };

/** Where the hero's hood was drawn last frame, in stage pixels, and a focus radius (for a painter that wants to cut
 *  haze around him or aim a focal light; nobody should draw a glow disc on him: review iter 2, #6). */
export const heroFocus = { x: 0, y: 0, r: 0 };

const sec = new HeroSecondary();
const SOUL: Record<string, readonly [number, number, number]> = SOUL_RGB;
/** Plain steel smears take a warm ivory-gold (the hero's trim), never a flat cream. */
const SMEAR_BASE: [number, number, number] = [242, 200, 120];

const anim = new HeroAnimator();
const blade = new BladeAnim();
let st = { lastT: -1, impactId: -1, scrapeX: 0, move: '', air: false, haloTick: -1, landed: false };

/** Short-lived FX sprites in the secondary sim's world space (they stay put while the hero runs on). */
type Puff = { name: FxName; x: number; y: number; at: number; life: number; scale: number; angle: number; pivot: FxPivot };
const puffs: Puff[] = [];
function puff(name: FxName, at: readonly [number, number], life: number, scale: number, angle = 0, pivot: FxPivot = 'c') {
  if (puffs.length >= 24) puffs.shift();
  puffs.push({ name, x: at[0], y: at[1], at: sec.shown, life, scale, angle, pivot });
}

/** Load the painted hero and the strike FX (call from ready()). */
export async function heroReady(): Promise<void> {
  await Promise.all([mjAtlas.load(), fxAtlas.load()]);
}
const dripColour = (): [number, number, number] => [SOUL_RGB.Blood[0], SOUL_RGB.Blood[1], SOUL_RGB.Blood[2]];

/** Rig coordinates are in hero heights about his feet; the stage draws him HERO_DRAW world units tall. */
let feet: [number, number] = [0, 0];
const toWorld = (x: number, yUp: number): [number, number] => [feet[0] + (x - feet[0]) * HERO_DRAW, feet[1] + (yUp - feet[1]) * HERO_DRAW];
/** World point (x, y up) where the rig's spine chain ends as of the last drawn frame (Rite hangs the kill chain on it). */
export function heroChainTip(): [number, number] | null {
  const r = sec.chain;
  return r.n ? toWorld(r.x[r.n - 1], -r.y[r.n - 1]) : null;
}
/** The blade as of the last drawn frame, world (x, y up): grip and tip, and the frame time (Rite casts from it). */
const bladeAt = { grip: [0, 0] as [number, number], tip: [0, 0] as [number, number], t: -Infinity };
export function heroBlade(): Readonly<typeof bladeAt> | null {
  return Number.isFinite(bladeAt.t) ? bladeAt : null;
}

/** The last drawn frame's place (the Afterimage stamps him from it). */
const last = { t: -Infinity, x: 0, y: 0, face: 1 };
/** A flat silhouette of the hero as last drawn: `c` holds it in rig px (box at X0, Y0 from his feet, mirrored when
 *  `face` < 0), at world feet (x, y) and frame time `t`. */
export type HeroStamp = { c: HTMLCanvasElement | OffscreenCanvas; x: number; y: number; face: number; X0: number; Y0: number; t: number; /** canvas px per rig px (the screen's density) */ scale: number };
/** Stamp the last drawn frame as one flat `fill` colour with an `edge` rim (the Afterimage's afterimages: his own
 *  silhouette at his scale); null before a frame is drawn or without a canvas (node). */
export function heroStamp(fill: readonly [number, number, number], edge: readonly [number, number, number]): HeroStamp | null {
  const s = Number.isFinite(last.t) ? stampMj(fill, edge) : null;
  return s && { c: s.c, x: last.x, y: last.y, face: last.face, X0: s.X0, Y0: s.Y0, t: last.t, scale: s.scale };
}
/** Where and when the hero was last drawn (world feet), else null. */
export function heroLast(): { x: number; y: number; t: number } | null {
  return Number.isFinite(last.t) ? last : null;
}

/** Forget secondary motion (a new run, a teleport). */
export function resetHero() {
  sec.reset();
  anim.reset();
  blade.reset();
  bladeAt.t = -Infinity;
  last.t = -Infinity;
  puffs.length = 0;
  st = { lastT: -1, impactId: -1, scrapeX: 0, move: '', air: false, haloTick: -1, landed: false };
}

/** A boss room turned round (run/arena.ts): his cape, chain, sparks and puffs stay where they are on screen. */
export function mirrorHero(c: number) {
  sec.mirror(c);
  for (const p of puffs) p.x = 2 * c - p.x;
  st.scrapeX = 2 * c - st.scrapeX;
}

// ---------- pixel FX (the chain, thrust and kick streaks, the form's arcs and rings) ----------
type Plot = (x: number, y: number, c: number) => void;
/** Where the pixel FX draw: whole art pixels on the painted hero's canvas, set for each layer of a frame. */
let plot: Plot = () => {};

const lerp3 = (a: readonly [number, number, number], b: readonly [number, number, number], k: number) =>
  pack(Math.round(a[0] + (b[0] - a[0]) * k), Math.round(a[1] + (b[1] - a[1]) * k), Math.round(a[2] + (b[2] - a[2]) * k));

/** Speed streaks for the blows the painted trail doesn't fit: a thrust's straight lines along the blade and a kick's two
 *  short ones along the boot's arc, sized by the victim (a fodder flick is a short thin stroke). */
function smear(sk: Skeleton, u: number, grounded: boolean) {
  const sm = sk.smear;
  if (!sm) return;
  const tint = sm.soul ? SOUL[sm.soul] : SMEAR_BASE;
  const hot = pack(255, 250, 232),
    body = pack(tint[0], tint[1], tint[2]),
    dim = lerp3(tint, [168, 92, 52], 0.5);
  const size = Math.max(0.2, Math.min(1.2, sm.size));
  if (sm.style === 'kick') {
    // The boot's last stretch of arc round the hip: two short hard streaks, hot at the boot.
    const hx = sk.hipN[0] * u,
      hy = sk.hipN[1] * u;
    const ax = sk.ankleN[0] * u - hx,
      ay = sk.ankleN[1] * u - hy;
    const R = Math.hypot(ax, ay) + 0.06 * u;
    const end = Math.atan2(ay, ax);
    for (const [dr, len, c] of [[0, 0.75, body], [-2, 0.45, dim]] as const)
      for (let d = 0; d < len; d += 0.6 / R) {
        const th = end - d;
        const x = Math.round(hx + Math.cos(th) * (R + dr)),
          y = Math.round(hy + Math.sin(th) * (R + dr));
        if (grounded && y > 0) continue;
        plot(x, y, d < 0.14 ? hot : c);
      }
    return;
  }
  const L = (RIG.blade + 0.05) * u;
  {
    // Thrust: straight speed streaks along the blade, more and longer for a bigger target; hot at the tip end, the
    // outer streaks shorter.
    const c = Math.cos(sm.to),
      s = Math.sin(sm.to);
    const gx = sk.grip[0] * u,
      gy = sk.grip[1] * u;
    const offs = size < 0.5 ? [-2, 1] : size < 0.85 ? [-3, 0, 3] : [-4, -2, 0, 2, 4];
    for (const off of offs) {
      const len = L * (0.35 + 0.45 * size) * (1 - Math.abs(off) * 0.09);
      const start = L * 0.92 - len;
      for (let d = start; d < L * 0.95; d += 1) {
        const x = Math.round(gx + c * d - s * off),
          y = Math.round(gy + s * d + c * off);
        if (grounded && y > 0) continue;
        plot(x, y, d > L * 0.8 ? hot : d < start + len * 0.35 || Math.abs(off) > 2 ? dim : body);
      }
    }
  }
}

/** The rim light by district (v6, review #9): the complement of the district's key, so he never melts into it. */
const RIM: Record<string, readonly [number, number, number]> = {
  bellyard: [255, 196, 104],
  kennel: [255, 178, 96],
  market: [116, 236, 228],
  foundry: [128, 222, 255],
  ossuary: [150, 232, 214],
  cathedral: [255, 222, 150],
  daybreak: [255, 204, 128],
};
export const heroRimFor = (district: string): readonly [number, number, number] => RIM[district] ?? RIM.bellyard;
/** The struck flash's length (on him, never the foe). */
const HURT_FLASH_S = 0.1;

/** The hero for one frame, feet at the origin of `g` (art px, y down), facing +x. */
export function drawHeroRig(g: G, hero: HeroPose, strikes: readonly Strike[], frame: RunFrame, u: number): void {
  if (!mjAtlas.ready) {
    void mjAtlas.load();
    return;
  }
  const t = frame.t;
  const motion = rigOptions.motion;
  if (t < st.lastT - 1e-6 || t - st.lastT > 1) resetHero();
  const ph = heroPhase(strikes, t, motion);
  // The planner's hints ride on its strikes (run/strikes.ts PlannedStrike): a fodder kick or flick, the victim's size.
  const hint = ph ? (ph.strike as Strike & { form?: StrikeForm; size?: number }) : null;
  const phase: StrikeView | null = ph ? { ...ph, form: hint!.form, size: hint!.size } : null;
  let sk = anim.frame(hero, phase, t);
  // The blade's form and glow (the transform beat runs on the shown clock, so it holds in hitstop).
  blade.step(sec.shown, bladeInput);
  const beat = blade.beat(sec.shown);
  if (beat >= 0 && !phase) {
    // Transform flourish: free hands raise the blade upright beside him while it burns and changes, then settle.
    const k = Math.sin(Math.PI * Math.min(1, beat * 1.15)) * 0.85;
    const p = sk.pose;
    sk = solve(hero, { ...p, sword: p.sword + (near(-Math.PI / 2 - 0.35, p.sword) - p.sword) * k, gX: p.gX + (0.13 - p.gX) * k, gY: p.gY + (0.02 - p.gY) * k, hands: p.hands + (1 - p.hands) * k }, null, 0, sk.face);
  }
  // (a landed blow throws him back without turning him round)
  const face = (hero.slop?.kind === 'hurt' ? 1 : heroFace(hero)) * sk.face;
  const striking = phase ? (phase.part === 'recover' ? 1 - phase.k : 1) : 0;
  sec.step(t, hero, sk, face, frame.freeze > 0, striking);
  st.lastT = t;
  const hanged = hero.slop?.kind === 'hanged' ? hero.slop.k : 0;
  if (hanged > 0) {
    // The hanged beat: his own crimson ripcord runs taut straight up from his back into the dark.
    const r = sec.chain;
    const [ax, ay] = HeroSecondary.world(hero, face, sk.chainRoot);
    for (let i = 0; i < r.n; i++) {
      r.x[i] = r.px[i] = ax + Math.sin(i * 1.7) * 0.004;
      r.y[i] = r.py[i] = ay - r.seg * 1.6 * i;
    }
  }
  if (rigOptions.haloTick !== st.haloTick) {
    if (st.haloTick >= 0) blade.tick(sec.shown);
    st.haloTick = rigOptions.haloTick;
  }

  // Impact: sparks and blood fly once per strike at contact, from where the blade meets the victim.
  if (phase && phase.part !== 'wind' && st.impactId !== phase.strike.id) {
    st.impactId = phase.strike.id;
    const s = phase.strike;
    // No impact on air: a swing whose victims are all gone by contact (a spell or a hound got there first) only
    // smears. The boss and a cast with no victim keep their own sparks below.
    const landed = !s.victims.length || s.victims.some((id) => frame.foes.some((f) => f.id === id && (f.reaction !== 'dead' || f.reactionS < 0.12)));
    if (landed) impact(s);
  }
  function impact(s: Strike) {
    // A kick lands at the boot; a blade where it meets the victim.
    const kick = phase?.form === 'kick';
    const reach = Math.min(RIG.blade * 0.8, (s.reach ?? 2) - sk.grip[0]);
    const cx = kick ? sk.ankleN[0] + 0.06 : sk.grip[0] + Math.cos(sk.sword) * reach,
      cy = kick ? sk.ankleN[1] : Math.min(-0.05, sk.grip[1] + Math.sin(sk.sword) * reach);
    const [wx, wy] = HeroSecondary.world(hero, face, [cx, cy]);
    const dirW = face > 0 ? -(s.dir ?? 0) : Math.PI + (s.dir ?? 0);
    // Sized by the victim: a rat or an urn gets a pinch of sparks, a brute the full spray (review iter 3, #7).
    const size = Math.max(0.3, Math.min(1.2, phase?.size ?? sk.smear?.size ?? 0.7));
    sec.burst(wx, wy, Math.round((3 + s.weight * 3) * size), dirW, 1.6, (4 + s.weight * 2.5) * (0.5 + 0.5 * size), pack(255, 236, 170), 0.26 + 0.06 * s.weight);
    if (!kick) sec.burst(wx, wy, Math.round((2 + s.weight * 2) * size), dirW, 0.9, 3 + s.weight * 2, pack(255, 48, 84), 0.4);
    // Sprite FX: a spark spray on a blow with no foe under it (the boss, an empty cast); a struck foe throws its own
    // impact sparks (the gore layer). Never the big atlas star: its thin rays read as a targeting reticle at this
    // size. A cut across a real kill (none on fodder: its own death is the payoff), dust where a heavy blade bites.
    if (motion >= 0.5 && !s.victims.length) puff('sparks2', [wx, wy], 0.12 + 0.03 * s.weight, 0.26 + 0.08 * s.weight, -(s.dir ?? 0));
    if (s.dead?.length && size >= 0.5 && !kick) {
      const travel = sk.smear ? Math.sign(sk.smear.to - sk.smear.from) || 1 : 1;
      puff(s.weight >= 3 ? 'slash3' : s.weight === 2 ? 'slash2' : 'slash1', [wx, wy], 0.1, (0.55 + 0.1 * s.weight) * Math.min(1, size), sk.sword + travel * Math.PI * 0.5);
    }
    if (s.weight >= 2 && sk.scrape) puff('dust1', HeroSecondary.world(hero, face, [sk.tip[0] * 0.85 + sk.grip[0] * 0.15, 0]), 0.4, 0.3 + 0.1 * s.weight, 0, 'b');
    // The planted front foot stamps a puff of dust on a heavy grounded blow.
    if (s.weight >= 2 && sk.plant > 0.5 && hero.grounded) puff('dust3', HeroSecondary.world(hero, face, [sk.ankleN[0] + 0.04, 0]), 0.32, 0.3, 0, 'b');
  }
  // Landings kick up dust (and a ring on a hard landing).
  if (hero.move !== st.move) {
    if (st.air && hero.grounded && (hero.move === 'land' || hero.move === 'roll' || hero.move === 'run' || hero.move === 'sprint')) {
      const hard = hero.move === 'land';
      puff(hard ? 'dust2' : 'dust3', HeroSecondary.world(hero, face, [0.05, 0]), 0.38, hard ? 0.5 : 0.38, 0, 'b');
      if (hard && motion >= 0.5) puff('ring', HeroSecondary.world(hero, face, [0.02, -0.04]), 0.22, 0.42);
    }
    st.move = hero.move;
  }
  st.air = !hero.grounded;
  // A grounded blade scraping the floor throws sparks behind it.
  if (sk.scrape && hero.grounded) {
    const moved = Math.abs(hero.x - st.scrapeX);
    if (moved > 0.18 || (phase && phase.part === 'follow')) {
      st.scrapeX = hero.x;
      const [wx, wy] = HeroSecondary.world(hero, face, [sk.tip[0], -0.02]);
      sec.burst(wx, wy, 2, face > 0 ? -2.4 : -0.7, 0.9, 2.5 + Math.abs(hero.vx) * 0.15, pack(255, 200, 110), 0.25);
    }
  }

  // ---- place sprites in depth order ----
  const local = (x: number, y: number): [number, number] => [(x - hero.x) * face, y + hero.y];
  const ropeAngle = (r: { x: Float64Array; y: Float64Array }, i: number, j: number) => {
    const [ax, ay] = local(r.x[i], r.y[i]);
    const [bx, by] = local(r.x[j], r.y[j]);
    return { at: [ax, ay] as [number, number], a: Math.atan2(by - ay, bx - ax) };
  };
  // The transform beat shudders the burning blade (not under reduced motion).
  const shudder = beat >= 0 && beat < 0.45 && motion > 0 ? Math.sin(sec.shown * 90) * 0.05 * motion : 0;
  const swordA = sk.sword + sec.sword * (1 - striking) + shudder;
  const swordPart = blade.part(sec.shown, phase);
  const hk = hero.slop?.kind === 'hurt' ? hero.slop.k : 0;
  const hurtFlash = hk > 0 && hero.move === 'fall' && motion > 0 ? Math.max(0, 1 - hero.moveS / HURT_FLASH_S) : 0;
  const death = (frame as { death?: { phase: string; silhouette: number } }).death;
  const back = death?.phase === 'respawn' ? death.silhouette : 0;
  const tease = rigOptions.haloTint;
  const drip = (along: number) => {
    const [wx, wy] = HeroSecondary.world(hero, face, [sk.grip[0] + Math.cos(swordA) * RIG.blade * along, sk.grip[1] + Math.sin(swordA) * RIG.blade * along + 0.04]);
    sec.burst(wx, wy, 1, Math.PI / 2, 0.3, 0.6, pack(...dripColour()), 0.5);
  };
  // Astra's painted parts in full colour on their own canvas, drawn MJ_SCALE larger about his feet (blade, trail and FX
  // with him, so they stay on his hands).
  {
    const uFx = u * MJ_SCALE;
    const Lpx = RIG.blade * uFx;
    const sm = sk.smear;
    const art = !!sm && (sm.style === 'arc' || sm.style === 'ellipse');
    const span = sm ? Math.abs(sm.to - sm.from) : 0;
    const css = new Map<number, string>();
    const plotter = (pg: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, S: number, X0d: number, Y0d: number): Plot => (x, y, c) => {
      let s = css.get(c);
      if (!s) css.set(c, (s = `rgb(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255})`));
      pg.fillStyle = s;
      pg.fillRect(x * S - X0d, y * S - Y0d, S, S);
    };
    const S = mjDensity(g.getTransform().a);
    let x0 = Math.min(sk.grip[0], sk.tip[0]) - 0.5,
      y0 = Math.min(sk.grip[1], sk.tip[1]) - 0.5,
      x1 = Math.max(sk.grip[0], sk.tip[0]) + 0.5,
      y1 = Math.max(sk.grip[1], sk.tip[1]) + 0.5;
    for (let i = 0; i < sec.chain.n; i++) {
      const [cx, cy] = local(sec.chain.x[i], sec.chain.y[i]);
      x0 = Math.min(x0, cx - 0.05);
      x1 = Math.max(x1, cx + 0.05);
      y0 = Math.min(y0, cy - 0.05);
      y1 = Math.max(y1, cy + 0.05);
    }
    if (sm && !art) {
      const R = RIG.blade + 0.15;
      x0 = Math.min(x0, sk.grip[0] - R, sk.hip[0] - 0.6);
      x1 = Math.max(x1, sk.grip[0] + R, sk.hip[0] + 0.6);
      y0 = Math.min(y0, sk.grip[1] - R);
      y1 = Math.max(y1, sk.grip[1] + R);
    }
    const run = (pg: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, R: number, X0d: number, Y0d: number, f: () => void) => {
      plot = plotter(pg, R / uFx, X0d, Y0d);
      f();
    };
    composeMj(
      {
        sk,
        grounded: hero.grounded,
        extra: {
          tail: ropeAngle(sec.cape, 0, 4).a,
          lining: ropeAngle(sec.capeIn, 0, 4).a,
          swordA,
          sword: swordPart,
          hood: sec.hood,
          smear: art && span > 0.05 ? Math.min(1, span / 0.6) * (0.62 + 0.38 * Math.min(1, sm!.size)) : 0,
          smearDir: sm && sm.to < sm.from ? -1 : 1,
        },
        u: uFx,
        also: [x0, y0, x1, y1],
        blade,
        now: sec.shown,
        tease,
        rim: rigOptions.rim,
        light: rigOptions.light,
        hurt: hk,
        flash: hurtFlash,
        dark: Math.min(1, Math.max(hanged * 1.4, back)),
        layers: {
          under: (pg, R, X0d, Y0d) => run(pg, R, X0d, Y0d, () => chainPixels(local, uFx)),
          smear: sm && !art ? (pg, R, X0d, Y0d) => run(pg, R, X0d, Y0d, () => smear(sk, uFx, hero.grounded)) : undefined,
          over: (pg, R, X0d, Y0d) =>
            run(pg, R, X0d, Y0d, () => blade.overlay(plot, [sk.grip[0] * uFx, sk.grip[1] * uFx], swordA, Lpx, sec.shown, motion, drip)),
        },
      },
      S,
    );
  }
  if (blade.swapped) {
    // The swap: a burst of the new form's colours off the blade.
    const souls = blade.form ? soulsOf(blade.form) : [];
    for (let j = 0; j < 5; j++) {
      const along = 0.2 + j * 0.18;
      const [wx, wy] = HeroSecondary.world(hero, face, [sk.grip[0] + Math.cos(swordA) * RIG.blade * along, sk.grip[1] + Math.sin(swordA) * RIG.blade * along]);
      const c = souls.length ? SOUL_RGB[souls[j % souls.length]] : ([220, 220, 230] as const);
      sec.burst(wx, wy, motion > 0 ? 3 : 1, -Math.PI / 2, Math.PI * 1.6, 3.2, pack(c[0], c[1], c[2]), 0.32);
    }
  }
  feet = [hero.x, hero.y];
  {
    const [gx, gy] = HeroSecondary.world(hero, face, sk.grip);
    const [tx, ty] = HeroSecondary.world(hero, face, [sk.grip[0] + Math.cos(swordA) * RIG.blade, sk.grip[1] + Math.sin(swordA) * RIG.blade]);
    bladeAt.grip = toWorld(gx, -gy);
    bladeAt.tip = toWorld(tx, -ty);
    bladeAt.t = t;
  }
  // Hanged: he goes to silhouette as he is yanked away (only the eyes and the ripcord keep their colour); on the
  // respawn drop (Run's `frame.death`, phase 'respawn') he comes back out of it as the iris opens, and lands in a
  // burst of his blade's soul colour.
  if (death?.phase === 'respawn') {
    if (hero.grounded && !st.landed) {
      st.landed = true;
      const souls = blade.glow.length ? blade.glow : (['Blood'] as const);
      for (let j = 0; j < 6; j++) {
        const c = SOUL_RGB[souls[j % souls.length]];
        sec.burst(hero.x + (j - 2.5) * 0.12, -hero.y - 0.05, motion > 0 ? 3 : 1, -Math.PI / 2, Math.PI * 0.9, 3.4, pack(c[0], c[1], c[2]), 0.4);
      }
    }
  } else st.landed = false;
  g.save();
  const m = g.getTransform();
  if (Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6) g.setTransform(m.a, 0, 0, m.d, Math.round(m.e), Math.round(m.f));
  if (face < 0) g.scale(-1, 1);
  // Spin turn: the body narrows edge-on about the hip (never thinner than 40 %, so it stays a silhouette); the
  // mirror for its back view is already in `face`.
  const tw = Math.abs(turnScale(sk.turn));
  if (tw < 0.999) {
    const hx = sk.hip[0] * u;
    g.translate(hx, 0);
    g.scale(tw, 1);
    g.translate(-hx, 0);
  }
  g.imageSmoothingEnabled = false;
  // Focus point for painters (the hood, between neck and crown). No backlight disc: the rim separates him.
  {
    const fu = u * MJ_SCALE;
    const cx = Math.round((sk.neck[0] * 0.7 + sk.hip[0] * 0.3) * fu),
      cy = Math.round((sk.neck[1] - 0.06) * fu);
    const tm = g.getTransform();
    heroFocus.x = tm.e + tm.a * cx;
    heroFocus.y = tm.f + tm.d * (cy - 0.12 * fu);
    heroFocus.r = 0.8 * fu;
  }
  blitMj(g);
  g.imageSmoothingEnabled = false;
  Object.assign(last, { t, x: hero.x, y: hero.y, face });
  // sparks (rig px; already mirrored by the transform)
  for (const s of sec.sparks) {
    const [lx, ly] = local(s.x, s.y);
    const c = s.c;
    const fade = s.life / s.max;
    g.fillStyle = `rgb(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255})`;
    const sz = fade > 0.6 ? 2 : 1;
    g.fillRect(Math.round(lx * u), Math.round(ly * u), sz, sz);
  }
  // sprite FX (world-anchored puffs, then the dash's speed lines trailing the hero)
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i];
    const age = sec.shown - p.at;
    if (age < -0.05 || age > p.life) {
      puffs.splice(i, 1);
      continue;
    }
    const [lx, ly] = local(p.x, p.y);
    const fade = age > p.life * 0.55 ? 1 - (age - p.life * 0.55) / (p.life * 0.45) : 1;
    drawFx(g, p.name, lx * u, ly * u, u, { scale: p.scale, angle: p.angle, pivot: p.pivot, alpha: fade });
  }
  if (hero.move === 'dash' && motion > 0) drawFx(g, 'speed', -0.12 * u, -0.45 * u, u, { scale: 0.75, pivot: 'r', alpha: 1 - hero.moveT * 0.6 });
  g.restore();
}

/** Horizontal draw scale through a spin turn (signed: negative = mirrored back view), clamped to ±0.4. */
const turnScale = (turn: number) => (turn < 0 ? -1 : 1) * Math.max(0.4, Math.abs(turn));
/** The red spine chain: alternating bright/dark links along the rope, an iron hook at the end. */
function chainPixels(local: (x: number, y: number) => [number, number], u: number) {
  const r = sec.chain;
  const red = pack(214, 38, 69),
    dark = pack(122, 20, 44),
    hi = pack(255, 120, 130),
    iron = pack(110, 100, 132);
  let k = 0;
  for (let i = 0; i < r.n - 1; i++) {
    const [ax, ay] = local(r.x[i], r.y[i]);
    const [bx, by] = local(r.x[i + 1], r.y[i + 1]);
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * u));
    for (let j = 0; j < n; j++, k++) {
      const x = Math.round((ax + ((bx - ax) * j) / n) * u),
        y = Math.round((ay + ((by - ay) * j) / n) * u);
      const link = (k >> 1) % 2;
      plot(x, y, link ? red : dark);
      if (link) plot(x, y - 1, hi);
    }
  }
  const [ex, ey] = local(r.x[r.n - 1], r.y[r.n - 1]);
  const x = Math.round(ex * u),
    y = Math.round(ey * u);
  plot(x, y, iron);
  plot(x + 1, y, iron);
  plot(x, y + 1, iron);
  plot(x - 1, y + 1, iron);
}
