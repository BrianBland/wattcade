// RIPCORD v3 Bestiary: one foe per call, in the pixel stage (owner: Bestiary). Picks the pose frame for the foe's
// reaction, presents hit weight (white flash frame, recoil away from the blade with squash, ballistic tumble when
// launched) and hands deaths to the gore world, which draws the cleaved halves, pieces and decals in world space
// through `drawFoeFx` (back = decals, front = halves/pieces/confetti). Run calls both layers once per frame.
import type { FoePlace, RunFrame } from '../run/types';
import { foeHold } from '../run/strikes';
import { bodyArt, flashMode, hasArt, holdMode, isBig, rawArt } from './foeArt';
import type { Part } from './foeParts';
import { Gore, halfSprite, strikeFor, type ToStage } from './foeGore';
import { FRAMES, lookOf, SPECS, type Anim, type Look, type Pose } from './foeKinds';
import { artParts, artSprite, foeSprite, releaseFoeSprites, type Sprite } from './foeSprites';
import { drawPuppet, flailPose, hurtPose } from './foePuppet';
import { drawFodderRig, isFodder, Litter } from './foeFodder';

type G = CanvasRenderingContext2D;
/** Optional extras Run may attach to a placement (structural, no seam change needed). */
type Extra = { armor?: boolean; ally?: boolean };

export const gore = new Gore();
/** Fodder and breakable deaths (they feed the gore world). */
export const litter = new Litter(gore);
type Track = {
  reaction: FoePlace['reaction'];
  seen: number;
  armor?: boolean;
  /** when this reaction was first drawn */
  at?: number;
  /** when it was first drawn as a thrall (it climbs out of the ground) */
  allyAt?: number;
};
/** The sim's effects the bestiary stages (structural: Run passes `state.fx` to `drawFoeFx`). Their `x` is sim space,
 *  so they are matched to placed foes by kind and armour, not position. */
export type FoeFx = { readonly id: number; readonly kind: string; readonly at: number; readonly foe?: string };
/** Effects already staged (id → sim time), and fresh thrall risings (kind, time) for the foes to pick up. */
const staged = new Map<number, number>();
let thralls: { kind?: string; at: number }[] = [];
let fxFed = false;
/** Seconds a thrall takes to climb out of the ground. */
export const RISE_S = 0.45;
const tracks = new Map<number, Track>();
let motion = 1;

/** Motion comfort: 0 removes hit flashes, pops and hit sparks (reduced motion). */
export function setFoeMotion(m: number) {
  motion = m;
  gore.motion = m;
  litter.motion = m;
}

const fps: Partial<Record<string, number>> = { hound: 16, brute: 9, wraith: 8, cage: 10 };

function frameOf(foe: FoePlace, look: string): { anim: Anim; f: number } {
  const s = Math.max(0, foe.reactionS);
  switch (foe.reaction) {
    case 'idle':
      return { anim: 'idle', f: Math.floor(s * 5 + foe.id * 0.37) % FRAMES.idle };
    case 'advance':
      return { anim: 'walk', f: Math.floor(s * (fps[look] ?? 12) + foe.id) % FRAMES.walk };
    case 'attack':
      // three wind-up frames (the telegraph), a smear, the hit hold, then recovery
      return { anim: 'attack', f: s < 0.36 ? Math.floor(s / 0.12) : s < 0.42 ? 3 : s < 0.56 ? 4 : 5 };
    case 'flinch':
      return { anim: 'flinch', f: s < 0.12 ? 0 : 1 };
    case 'launched':
      return { anim: 'launched', f: Math.floor(s * 12) % FRAMES.launched };
    default:
      return { anim: 'dead', f: 0 };
  }
}

/** Snap the current translation to whole stage pixels when the transform is a plain translate. */
function snap(g: G) {
  const m = g.getTransform();
  if (m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1) g.setTransform(1, 0, 0, 1, Math.round(m.e), Math.round(m.f));
}

/** Draw one foe at the origin (feet), `u` art px per world unit, y down. */
export function drawFoeRig(g: G, foe: FoePlace, frame: RunFrame, u: number): void {
  if (isFodder(foe)) {
    // Run's fodder and breakables: their own cutouts and deaths (a body first seen long dead is not replayed)
    const tr = tracks.get(foe.id);
    if (!tr || tr.reaction !== foe.reaction) {
      if (foe.reaction === 'dead' && (tr || foe.reactionS < 0.2)) litter.kill(foe, frame);
      tracks.set(foe.id, { reaction: foe.reaction, seen: frame.t });
    } else tr.seen = frame.t;
    if (foe.reaction === 'dead') return;
    if (drawFodderRig(g, foe, frame, u, motion)) return;
  }
  const look = lookOf(foe.kind, foe.id);
  const spec = SPECS[look];
  const ex = foe as FoePlace & Extra;
  const armor = ex.armor ?? (look === 'knight');
  // reaction transitions → gore
  const tr = tracks.get(foe.id);
  if (!tr || tr.reaction !== foe.reaction) {
    if (foe.reaction === 'dead') gore.kill(foe, frame, armor, u);
    else if (foe.reaction === 'flinch' || foe.reaction === 'launched') gore.hit(foe, frame, armor);
    // the templar's shield breaking (armor true → false while alive) knocks the kite off in two halves
    if (tr && tr.armor && !armor && look === 'knight' && foe.reaction !== 'dead') gore.shieldOff(foe, frame);
    tracks.set(foe.id, { reaction: foe.reaction, seen: frame.t, armor, at: frame.t });
  } else {
    if (tr.armor && !armor && look === 'knight' && foe.reaction !== 'dead') gore.shieldOff(foe, frame);
    tr.seen = frame.t;
    tr.armor = armor;
  }
  const tk = tracks.get(foe.id)!;
  if (ex.ally && tk.allyAt === undefined) {
    // a thrall first seen: it rises if it was just made (a fresh `thrall` fx near it; any first sighting without an fx
    // feed), else it is an old thrall walking into view
    const i = fxFed ? thralls.findIndex((r) => (!r.kind || r.kind === foe.kind) && frame.t - r.at < 0.6) : -2;
    tk.allyAt = i !== -1 ? frame.t : -Infinity;
    if (i >= 0) thralls.splice(i, 1);
    if (i !== -1) gore.rise(foe);
  }
  if (tracks.size > 256) for (const [id, t] of tracks) if (t.seen < frame.t - 3 || t.seen > frame.t + 1) tracks.delete(id);
  if (foe.reaction === 'dead') {
    // the fx layer owns the halves; draw them here only if Run has not wired `drawFoeFx`
    if (Math.abs(gore.ranAt - frame.t) > 0.25) drawLocalHalves(g, foe, frame, u);
    return;
  }
  // The struck body holds a white flash through the victim's whole hitstop (at least one frame), then recoils.
  const st = foe.reaction === 'flinch' ? strikeFor(foe.id, frame.strikes, frame.t) : undefined;
  const hold = st ? foeHold(st, motion) : 0;
  const flash = motion > 0 && foe.reaction === 'flinch' && foe.reactionS < Math.max(1 / 30, hold);
  const dir = foe.x >= frame.hero.x ? 1 : -1;
  if (hasArt(`${look}-idle`)) {
    const rs = ex.ally ? frame.t - (tk.allyAt ?? -Infinity) : Infinity;
    if (rs >= 0 && rs < RISE_S && motion > 0) {
      // climbing out of the ground: clipped at the floor, pushed up in three held steps
      const k = Math.min(1, Math.floor((rs / RISE_S) * 4 + 1) / 4);
      g.save();
      g.beginPath();
      g.rect(-u * 4, -u * 6, u * 8, u * 6);
      g.clip();
      g.translate(0, Math.round((1 - k) * spec.h * u));
      drawCutout(g, look, foe, frame, u, flash, true, dir, armor, false);
      g.restore();
      return;
    }
    drawCutout(g, look, foe, frame, u, flash, !!ex.ally, dir, armor, tk.at === frame.t);
    return;
  }
  const { anim, f } = frameOf(foe, look);
  const pose: Pose = { anim, f, armor, id: foe.id };
  const s = foeSprite(look, pose, u, flash, !!ex.ally);
  const w = strikeFor(foe.id, frame.strikes, frame.t)?.weight ?? 1;
  g.save();
  snap(g);
  g.imageSmoothingEnabled = false;
  // contact shadow
  {
    g.globalAlpha = 0.35;
    g.fillStyle = '#07040c';
    const sw = Math.round(spec.w * u * 0.32);
    g.fillRect(-sw, -1, sw * 2, 2);
    g.fillRect(-sw + 2, -2, sw * 2 - 4, 1);
    g.globalAlpha = 1;
  }
  if (foe.reaction === 'flinch') {
    // recoil away from the blade, squash on impact, spring back (the recoil starts when the hold lets go)
    const k = flash ? 1 : Math.max(0, 1 - Math.max(0, foe.reactionS - hold) / 0.28);
    const kick = k * k * (0.1 + 0.05 * w) * u * motion;
    g.translate(Math.round(dir * kick), 0);
    const sq = k * k * (0.1 + 0.04 * w) * motion;
    if (sq > 0.01) g.scale(1 + sq, 1 - sq);
  } else if (foe.reaction === 'launched') {
    const spin = foe.spin ?? foe.reactionS * 9 * dir;
    const my = spec.mid * u;
    g.translate(0, -my);
    g.rotate(-spin);
    g.translate(0, my);
  }
  g.scale(foe.facing, 1);
  g.drawImage(s.c, -s.ax, -s.ay);
  g.restore();
  telegraph(g, foe, spec.head, u);
}

// ---------- cutout animation ----------
/**
 * raised: the blow comes down from overhead (the smear arcs high). wind/hit: the weapon part's angle (radians about
 * its joint, sprite space facing +x, y down: negative lifts it up and back) at the top of the wind-up and on the
 * blow. Every common is one cutout; its attack is a puppet swing of its `weapon` part, so a cultist really raises its
 * pole, a heavy really lifts its ram fist and a scavenger drives its chainsaw in.
 */
type Cut = { raised: boolean; legs: number; hz: number; float?: boolean; quad?: boolean; smear: string; wind: number; hit: number };
const CUT: Partial<Record<Look, Cut>> = {
  monk: { raised: true, legs: 0.24, hz: 1.6, smear: '#ffc8f0', wind: -1.15, hit: 0.75 },
  acolyte: { raised: false, legs: 0.24, hz: 1.4, smear: '#ffe2b0', wind: -0.55, hit: 0.3 },
  knight: { raised: false, legs: 0.32, hz: 1.4, smear: '#c8fff4', wind: -0.35, hit: 0.35 },
  hound: { raised: false, legs: 0.42, hz: 2.6, quad: true, smear: '#d8fbff', wind: -0.4, hit: 0.25 },
  wraith: { raised: true, legs: 0.3, hz: 0.9, float: true, smear: '#ffb0f0', wind: -1.3, hit: 0.9 },
  brute: { raised: true, legs: 0.28, hz: 1.1, smear: '#ffd2a8', wind: -1.4, hit: 0.65 },
  // the sim's props (falling scrap, kennel crate, holo panel) stand still
  masonry: { raised: false, legs: 0, hz: 0, smear: '#ffffff', wind: 0, hit: 0 },
  cage: { raised: false, legs: 0, hz: 0, smear: '#ffffff', wind: 0, hit: 0 },
  mirror: { raised: false, legs: 0, hz: 0, smear: '#ffffff', wind: 0, hit: 0 },
};
type CutPose = { swing: number; lean: number; sx: number; sy: number; dx: number; dy: number; legs: number; smear: number; shake: number };

function cutPose(c: Cut, foe: FoePlace, t: number): CutPose {
  const P: CutPose = { swing: 0, lean: 0, sx: 1, sy: 1, dx: 0, dy: 0, legs: 0, smear: 0, shake: 0 };
  const s = Math.max(0, foe.reactionS);
  switch (foe.reaction) {
    case 'idle': {
      const f = Math.floor(t * 4 + foe.id * 0.37) % 4;
      P.sy = 1 + [0, 0.015, 0.03, 0.015][f];
      P.sx = 1 - [0, 0.008, 0.015, 0.008][f];
      if (c.float) P.dy = -[0, 0.02, 0.04, 0.02][f];
      return P;
    }
    case 'advance': {
      // 8 drawn steps per stride (12 fps-ish), so the shear snaps like hand-drawn frames
      const ph = (Math.floor(s * c.hz * 8 + foe.id) / 8) * Math.PI * 2;
      if (c.float) {
        P.dy = -0.04 - Math.sin(ph) * 0.035;
        P.legs = Math.sin(ph) * 0.18;
        P.lean = 0.05;
      } else {
        P.legs = Math.sin(ph) * (c.quad ? 0.45 : 0.32);
        P.dy = -Math.abs(Math.cos(ph)) * (c.quad ? 0.05 : 0.03);
        P.lean = (c.quad ? 0.03 * Math.sin(ph * 2) : 0.07) + 0.02;
        P.sy = 1 + Math.abs(Math.cos(ph)) * 0.02;
      }
      return P;
    }
    case 'attack': {
      if (s < 0.36) {
        // the wind-up (the telegraph): the weapon comes up and back in three drawn steps, the body coils, and the
        // last beat trembles
        const k = Math.min(1, Math.floor((s / 0.36) * 3 + 1) / 3);
        const e = k * k * (3 - 2 * k);
        P.swing = c.wind * e;
        P.lean = -(c.raised ? 0.14 : 0.2) * e;
        P.sy = 1 - 0.07 * e;
        P.sx = 1 + 0.05 * e;
        P.dx = -0.06 * e;
        P.shake = s > 0.27 ? 1 : 0;
      } else if (s < 0.42) {
        // the blow: two frames, the weapon already through its arc
        P.swing = c.hit;
        P.lean = c.raised ? 0.3 : 0.16;
        P.sx = 1.12;
        P.sy = 0.91;
        P.dx = c.quad ? 0.34 : 0.14;
        P.smear = 1;
      } else if (s < 0.56) {
        P.swing = c.hit * 0.85;
        P.lean = c.raised ? 0.2 : 0.1;
        P.sx = 1.05;
        P.sy = 0.97;
        P.dx = c.quad ? 0.3 : 0.12;
        P.smear = s < 0.48 ? 0.5 : 0;
      } else {
        // recovery: the weapon drags back to rest
        const k = Math.max(0, 1 - (s - 0.56) / 0.25);
        P.swing = c.hit * 0.6 * k;
        P.lean = 0.06 * k;
        P.dx = 0.08 * k;
      }
      return P;
    }
    case 'flinch': {
      const k = Math.max(0, 1 - s / 0.3);
      P.lean = -0.3 * k * k;
      P.legs = 0.12 * k;
      return P;
    }
    case 'launched':
      P.legs = Math.sin(s * 30) * 0.3;
      return P;
    default:
      return P;
  }
}

/** The attack as a puppet: the weapon part (or the enforcer's shield while he has it; the hound's jaws) swings about
 *  its joint, the head follows a little. */
function attackPose(look: Look, swing: number, armor: boolean): (p: Part) => { a: number } {
  const arm = look === 'knight' && armor ? 'shield' : look === 'hound' ? 'head' : 'weapon';
  return (p) => {
    if (p.name === arm) return { a: swing };
    if (p.name === 'head') return { a: swing * 0.16 };
    if (look === 'hound' && p.name === 'legF') return { a: -swing * 0.8 };
    return { a: 0 };
  };
}

/** The scavenger's pack exhaust (fractions of its cutout): the two-stroke on his back puffs as he works. */
const EXHAUST: readonly [number, number] = [0.3, 0.06];
const SMOKE = ['#cfc8bc', '#9a948a', '#6a655e'];
/** Exhaust curling up off the pack and drifting back: stepped pixel puffs that thin out in a dither (no alpha). */
function exhaust(g: G, spr: Sprite, ax: number, u: number, t: number, id: number) {
  const raw = rawArt('acolyte-idle');
  if (!raw) return;
  const k = u / raw.ref;
  const x0 = EXHAUST[0] * raw.w * k + 1 - ax,
    y0 = EXHAUST[1] * raw.h * k + 1 - spr.ay;
  for (let i = 0; i < 5; i++) {
    const age = (t * 0.9 + i / 5 + id * 0.137) % 1;
    const r = 1 + Math.floor(age * 2.6);
    const x = Math.round(x0 - age * 0.26 * u + Math.sin(age * 7 + i * 1.9) * 0.04 * u),
      y = Math.round(y0 - age * 0.32 * u);
    g.fillStyle = SMOKE[Math.min(2, Math.floor(age * 3))];
    for (let py = -r; py < r; py++)
      for (let px = -r; px < r; px++) {
        if (px * px + py * py > r * r) continue;
        // thins out: half the pixels past 55 %, a quarter past 80 %
        if (age > 0.55 && (px + py + i) % 2 !== 0) continue;
        if (age > 0.8 && (px + 2 * py + i) % 4 !== 0) continue;
        g.fillRect(x + px, y + py, 1, 1);
      }
  }
}

function drawCutout(g: G, look: Look, foe: FoePlace, frame: RunFrame, u: number, flash: boolean, ally: boolean, dir: number, armor = true, first = false) {
  const c = CUT[look]!;
  const spec = SPECS[look];
  const P = cutPose(c, foe, frame.t);
  const st = strikeFor(foe.id, frame.strikes, frame.t);
  const w = st?.weight ?? 1;
  const hold = foe.reaction === 'flinch' && st ? foeHold(st, motion) : 0;
  // its own silhouette in white for one frame (two on a heavy blow), then the hurt pose in its own colours; a big
  // body never goes white: one lighter frame inside a white outline, then its own colours inside a pale one
  const big = isBig(look);
  const white = flash && (big ? first : foe.reactionS < (w >= 2 ? 0.066 : 0.034));
  const hurt = flash && !white;
  const name0 = bodyArt(look, armor);
  const mode = white ? flashMode(name0) : ally ? 'ally' : hurt ? holdMode(name0) : 'plain';
  const spr = artSprite(name0, u, mode) ?? artSprite(`${look}-idle`, u, mode)!;
  const ax = spr.ax;
  g.save();
  snap(g);
  g.imageSmoothingEnabled = false;
  // contact shadow (stays on the ground while floaters bob)
  g.globalAlpha = 0.35;
  g.fillStyle = '#07040c';
  const sw = Math.round(spr.w * 0.3);
  g.fillRect(-sw, -1, sw * 2, 2);
  g.fillRect(-sw + 2, -2, sw * 2 - 4, 1);
  g.globalAlpha = 1;
  // world-space reactions: recoil away from the blade with squash, ballistic tumble
  if (foe.reaction === 'flinch') {
    // squashed and shaking through the hold, then knocked back away from the blade
    const rs = Math.max(0, foe.reactionS - hold);
    const k = flash ? 1 : Math.max(0, 1 - rs / 0.28);
    const push = flash ? 0.02 : 1 - (1 - Math.min(1, rs / 0.12)) ** 3;
    const shake = hurt && motion ? (Math.floor(frame.t * 30) % 2 ? 1 : -1) : 0;
    g.translate(Math.round(dir * push * k * (0.14 + 0.06 * w) * u * motion) + shake, 0);
    // no squash on the white frame (a swollen white silhouette reads as a blob); compressed in the hurt pose
    const sq = white ? 0 : k * k * (0.1 + 0.04 * w) * motion;
    if (sq > 0.01) g.scale(1 + sq * 0.6, 1 - sq);
    if (hurt) g.transform(1, 0, dir * 0.16 * motion, 1, 0, 0);
  } else if (foe.reaction === 'launched') {
    const spin = foe.spin ?? foe.reactionS * 9 * dir;
    const my = spec.mid * u;
    g.translate(0, -my);
    g.rotate(-spin);
    g.translate(0, my);
  }
  g.scale(foe.facing, 1);
  // puppet poses: the hurt pose bends it back at the joints; a launched body flails its limbs
  const puppet = hurt && motion ? hurtPose(dir * foe.facing, 1) : foe.reaction === 'launched' ? flailPose(foe.reactionS, foe.id) : null;
  if (puppet && drawPuppet(g, name0, u, ally ? 'ally' : hurt ? holdMode(look) : 'plain', puppet)) {
    g.restore();
    telegraph(g, foe, spec.head, u);
    return;
  }
  // the attack: the weapon part swings on its joint (a puppet), feet planted, lunging and squashing as a whole
  if (P.swing && artParts(name0)) {
    const shake = P.shake && motion ? (Math.floor(frame.t * 30) % 2 ? 1 : -1) : 0;
    g.translate(Math.round(P.dx * u) + shake, Math.round(P.dy * u));
    g.scale(P.sx, P.sy);
    if (P.lean) g.transform(1, 0, -P.lean, 1, 0, 0);
    drawPuppet(g, name0, u, mode, attackPose(look, P.swing, armor));
    if (P.smear && motion) smearArc(g, c, spr, ax, P.smear);
    g.restore();
    telegraph(g, foe, spec.head, u);
    return;
  }
  // sprite-local (forward = +x): lunge, bob, tremble, squash about the feet, lean as a shear
  const shake = P.shake && motion ? (Math.floor(frame.t * 30) % 2 ? 1 : -1) : 0;
  g.translate(Math.round(P.dx * u) + shake, Math.round(P.dy * u));
  g.scale(P.sx, P.sy);
  if (P.lean) g.transform(1, 0, -P.lean, 1, 0, 0);
  const hipPx = Math.round(spr.h * c.legs);
  const split = spr.ay - hipPx;
  if (P.legs && hipPx > 2) {
    g.drawImage(spr.c, 0, 0, spr.w, split, -ax, -spr.ay, spr.w, split);
    // legs/hem swing as a shear pivoting at the hip; quadrupeds swing fore and hind legs in opposite phase
    const halves = c.quad ? [[0, ax, -1], [ax, spr.w - ax, 1]] : [[0, spr.w, 1]];
    for (const [x0, w, sgn] of halves) {
      const k = P.legs * sgn;
      g.save();
      g.transform(1, 0, -k, 1, -k * hipPx, 0);
      g.drawImage(spr.c, x0, split, w, spr.h - split, x0 - ax, -hipPx, w, spr.h - split);
      g.restore();
    }
  } else g.drawImage(spr.c, -ax, -spr.ay);
  if (P.smear && motion) smearArc(g, c, spr, ax, P.smear);
  if (look === 'acolyte') exhaust(g, spr, ax, u, frame.t, foe.id);
  g.restore();
  telegraph(g, foe, spec.head, u);
}

/** The blow's arc: a pale crescent of art pixels sweeping down in front of the attacker. */
function smearArc(g: G, c: Cut, spr: Sprite, ax: number, k: number) {
  const h = spr.h;
  const cx = -ax + spr.w * 0.45,
    cy = -h * (c.quad ? 0.45 : 0.55);
  const R = h * (c.quad ? 0.5 : c.raised ? 0.75 : 0.55);
  const a0 = c.raised ? -1.9 : -0.5,
    a1 = c.raised ? 0.9 : 0.45;
  g.globalAlpha = k;
  const n = Math.ceil(R * (a1 - a0));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = a0 + (a1 - a0) * t;
    // thick in the middle of the swing, a white core and the weapon's colour on the trailing edge
    const th = Math.max(1, Math.round(Math.sin(t * Math.PI) * Math.max(4, R * 0.12)));
    for (let j = 0; j < th; j++) {
      g.fillStyle = j < th * 0.45 ? '#ffffff' : c.smear;
      const r = R - j;
      g.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1);
    }
  }
  g.globalAlpha = 1;
}

/** Wind-up telegraph: the eyes flare red on the last wind-up beat (a short bar, never a cross: a red plus reads as a
 *  targeting reticle). */
function telegraph(g: G, foe: FoePlace, head: [number, number], u: number) {
  if (!(motion > 0 && foe.reaction === 'attack' && foe.reactionS > 0.22 && foe.reactionS < 0.36)) return;
  const hx = Math.round(head[0] * u * foe.facing),
    hy = Math.round(-head[1] * u);
  const L = foe.reactionS > 0.29 ? 2 : 1;
  g.fillStyle = '#ff3054';
  g.fillRect(hx - L, hy, L * 2 + 1, 1);
  g.fillStyle = '#ffd0dc';
  g.fillRect(hx, hy, 1, 1);
}

/** Fallback when the fx layer is not running: draw this foe's halves relative to its own origin. */
function drawLocalHalves(g: G, foe: FoePlace, frame: RunFrame, u: number) {
  void frame;
  g.save();
  snap(g);
  g.imageSmoothingEnabled = false;
  for (const b of gore.bodies) {
    if (b.pose.id !== foe.id || b.pop) continue;
    const s = halfSprite(b, u);
    g.save();
    g.translate(Math.round((b.x - foe.x) * u), Math.round(-(b.y - foe.y) * u));
    g.rotate(-b.a);
    g.scale(b.facing, 1);
    g.drawImage(s.c, -Math.round(s.px), -Math.round(s.py));
    g.restore();
  }
  g.restore();
}

/**
 * The gore layer in world space. Call with layer 'back' after the world's back plate (it also steps the physics,
 * frozen during hitstop) and 'front' after the actors. `toStage` maps world units to stage pixels.
 */
export function drawFoeFx(g: G, frame: RunFrame, u: number, toStage: ToStage, layer: 'back' | 'front', fx?: readonly FoeFx[]): void {
  if (layer === 'back') {
    if (fx) stageFx(frame, fx);
    gore.advance(frame);
    litter.advance(frame);
    gore.drawBack(g, frame, u, toStage);
  } else {
    gore.drawFront(g, frame, u, toStage);
    litter.drawFront(g, frame, u, toStage);
  }
}

/** The sim's fresh effects: a `clang` (or a parried `block`) sparks off the armoured foe nearest it; a `thrall` marks where one will rise. */
function stageFx(frame: RunFrame, fx: readonly FoeFx[]) {
  fxFed = true;
  for (const f of fx) {
    const age = frame.t - f.at;
    if (age < 0 || age > 0.3 || staged.has(f.id)) continue;
    if (f.kind === 'clang' || f.kind === 'block') {
      // the blade turned on the armoured foe nearest the hero (of the clang's kind when it says)
      staged.set(f.id, f.at);
      let best: FoePlace | undefined;
      const d = (p: FoePlace) => Math.abs(p.x - frame.hero.x) + (f.foe && p.kind !== f.foe ? 50 : 0);
      for (const p of frame.foes) {
        const ex = p as FoePlace & Extra;
        if (p.reaction === 'dead' || ex.ally || (f.kind === 'clang' && !(ex.armor ?? p.kind === 'knight'))) continue;
        if (!best || d(p) < d(best)) best = p;
      }
      if (best && Math.abs(best.x - frame.hero.x) < 4) gore.clang(best, frame);
    } else if (f.kind === 'thrall') {
      staged.set(f.id, f.at);
      thralls.push({ kind: f.foe, at: f.at });
    }
  }
  if (staged.size > 64) for (const [id, at] of staged) if (at < frame.t - 2 || at > frame.t + 1) staged.delete(id);
  thralls = thralls.filter((r) => frame.t - r.at < 1 && r.at <= frame.t + 1);
}

/** A boss room turned round (run/arena.ts): the gore stays where it lies on screen. */
export const mirrorFoes = (c: number) => gore.mirror(c);
/** The boss room the bodies fall in (its doors are shut) or the walls of a tower's floor, or null on the road. */
export const roomFoes = (r: { x0: number; x1: number; y: number; walls?: boolean } | null) => void (gore.room = r);

/** Free caches and the gore world (renderer unmount). */
export function releaseFoes(): void {
  releaseFoeSprites();
  gore.reset();
  litter.reset();
  tracks.clear();
  staged.clear();
  thralls = [];
  fxFed = false;
}
