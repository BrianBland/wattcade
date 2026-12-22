// RIPCORD v3 Bestiary: gore in world space. Every kill plays as three beats: the struck body freezes in a white flash
// for the victim's hitstop (shaking, with the blood spray hanging in the air), recoils away from the blade with a
// squash, THEN comes apart: light foes cleave into two halves that keep the swing's momentum, spurt from the cut,
// tumble, bounce and lie on the platform; heavies (templars, brutes) are launched whole into the geometry, bounce off
// walls, tumble off ledges into chasms and split open when a chop slams them into stone. Every body, piece and drop
// collides with the real solids (tops and sides). Corpses at rest draw behind the actors and stay until they scroll
// far behind. Blood/oil lands as decals keyed by solid id + world x (walls get vertical smears), so the mess scrolls
// with the level. Everything is bounded; the physics is render-side only.
import type { FoePlace, Level, RunFrame, Solid, Strike, StrikeKind } from '../run/types';
import { DIR, foeHold } from '../run/strikes';
import { BIT_R, cutOf, HEAVY, procOf, RECIPES, ROLLS, type PieceName } from './foeBits';
import { artEntry, bodyArt, flashMode, hasArt, holdMode, isBig, rawArt } from './foeArt';
import { drawFx, type FxName, type FxPivot } from './fxAtlas';
import { lookOf, SPECS, type Look, type Pose } from './foeKinds';
import { M } from './foePix';
import { artBit, artHalf, artParts, artSprite, bitSprite, foeHalf, foeSprite, partSprite, type Sprite } from './foeSprites';
import { drawPuppet, flailPose, hurtPose, splayPose } from './foePuppet';

type G = CanvasRenderingContext2D;
export type ToStage = (x: number, y: number) => [number, number];

const GRAV = 20;
const MAX_BODIES = 40,
  MAX_BITS = 170,
  MAX_DROPS = 320,
  MAX_DECALS = 280,
  /** Wall smears: merged within this many units of each other, at most this many on one face. */
  VERT_NEAR = 0.8,
  VERT_MAX = 3,
  MAX_PUFFS = 32;
/** Recoil seconds after the flash (light → huge): pushed away from the blade with a squash before the split. */
const RECOIL = [0, 0.09, 0.11, 0.14] as const;
/** Foes the blow launches whole into the geometry. */
const HEAVIES = new Set<Look>(['knight', 'brute']);
/** Chops: a launched heavy struck by one of these splits open when it slams into stone. */
const CHOPS = new Set<StrikeKind | undefined>(['cleave', 'execute', 'plunge', 'aerial', undefined]);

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
  /** pivot (half centroid, or the body's mid for a whole body) from the feet in sprite units, unflipped, y up */
  px: number;
  py: number;
  /** whole-sprite flash pop (shatter kinds) */
  pop?: boolean;
  /** tearing apart in glitch bands (phantoms, holo panels) */
  glitch?: boolean;
  /** a whole launched body (heavies), not a half */
  whole?: boolean;
  /** a whole body splits open when it slams into stone this hard */
  chop?: boolean;
  /** seconds since the last impact effect (debounce) */
  bump: number;
  dir: 1 | -1;
  weight: number;
  armor: boolean;
  /** a launched heavy already shed its plates on a big hit */
  shed?: boolean;
  /** a loose puppet part (dismembered): the cutout it came from and the part's index */
  art?: string;
  part?: number;
  /** bloodless (porcelain, bone, wax, wood): no spurt, no smear where it lands */
  dry?: boolean;
};
type Piece = { bit: PieceName; r: number; rolls: boolean; heavy: boolean; v: number; x: number; y: number; vx: number; vy: number; a: number; va: number; age: number; rest: boolean; drift?: boolean };
type Drop = { x: number; y: number; vx: number; vy: number; c: string; fluid: number; age: number; big: boolean };
type Decal = { solid: number; x: number; y: number; w: number; c: string; drip: number; vert?: boolean };
type Puff = { name: FxName; x: number; y: number; age: number; life: number; scale: number; angle: number; pivot: FxPivot; flip: boolean };
/** A body between the blow and coming apart: the flash (frame time, through the victim's hitstop), then the recoil. */
type Dying = {
  id: number;
  look: Look;
  pose: Pose;
  armor: boolean;
  x: number;
  y: number;
  facing: 1 | -1;
  /** +1 when the blade came from the left (the body is thrown toward +x). */
  dir: 1 | -1;
  kind?: StrikeKind;
  weight: number;
  start: number;
  /** the white silhouette frames end here; the hurt pose holds until `flashUntil` */
  whiteUntil: number;
  flashUntil: number;
  mode: 'split' | 'launch' | 'shatter' | 'dismember';
  mom: { x: number; y: number };
  /** Rite's iaido cut (`Strike.sever`): one flash frame, no recoil, apart where it stands. */
  sever?: boolean;
};

const FLUID: readonly (readonly string[])[] = [
  ['#ff3054', '#d41a40', '#8a0a2a', '#ff5a74'],
  ['#2c2440', '#1c1628', '#100c1a', '#5a5078'],
  // 2 glitch blocks (a phantom or a holo panel tearing apart): cyan, magenta, white, black
  ['#5ff8ff', '#ff4fd8', '#ffffff', '#141018'],
  ['#887d98', '#5c5272', '#b8aec6', '#3c344e'],
  ['#fff1a6', '#ebb853', '#ffffff', '#ffd27a'],
  // 5 wax (a candle imp): splashes and sets on the floor
  ['#f4e6c4', '#e0c890', '#fff6dc', '#c9a86a'],
  // 6 relic motes (a reliquary bursting): drift down slowly and go out
  ['#ffe9a6', '#d6bbff', '#ffffff', '#a68cff'],
  // 7 coolant (machines bleed it with their oil): mint, never the Volt soul's cyan
  ['#c6ffe0', '#7af2b4', '#34b884', '#eafff4'],
];
/** Fluid indices beyond blood/oil (FLUID rows). */
export const WAX = 5,
  MOTES = 6,
  COOLANT = 7,
  GLITCH = 2;
/** Machines (they bleed oil and coolant and spark where they are cut) and cyborgs (blood, plus sparks and cables). */
const MACHINE = new Set<Look>(['hound', 'brute', 'cage', 'masonry']);
const CYBORG = new Set<Look>(['monk', 'acolyte', 'knight']);
/** Tear apart in glitch bands instead of a flash pop. */
const GLITCHES = new Set<Look>(['wraith', 'mirror']);
const GLITCH_S = 0.5;

/** A boss room (`Gore.room`): its shut doors are solid (these ids), and its bodies break up and go after ROOM_KEEP s,
 *  the last ROOM_FADE s fading (nothing scrolls away in there). */
const DOOR_IDS = [-101, -102] as const;
/** `walls`: a tower's floor instead (run/tower.ts): its ends are solid, and its dead lie where they fell. */
const WALL_IDS = [-103, -104] as const;
const ROOM_KEEP = 2.4,
  ROOM_FADE = 0.5;
export type GoreRoom = { x0: number; x1: number; y: number; walls?: boolean };
const withDoors = (level: Level, r: GoreRoom): Level => {
  const door = (id: number, x0: number): Solid => ({ id, x0, x1: x0 + 3, top: r.y + 40, bottom: r.y - 1 }) as Solid;
  const ids = r.walls ? WALL_IDS : DOOR_IDS;
  const doors = [door(ids[0], r.x0 - 3), door(ids[1], r.x1)];
  const end = { solids: doors } as ReturnType<Level['span']>[number];
  // (floorUnder and wallAt read `span(x, x)` and the solids in it, nothing else)
  return { span: (a: number, b: number) => (a > r.x0 && b < r.x1 ? level.span(a, b) : [...level.span(a, b), end]) } as Level;
};

let rngState = 1;
const rnd = () => {
  rngState = (Math.imul(rngState ^ (rngState >>> 15), 2246822519) + 0x9e3779b9) | 0;
  return ((rngState >>> 0) % 100000) / 100000;
};
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The gore world. One per renderer (module default in foe.ts). */
export class Gore {
  bodies: Body[] = [];
  pieces: Piece[] = [];
  drops: Drop[] = [];
  decals: Decal[] = [];
  puffs: Puff[] = [];
  dying: Dying[] = [];
  private lastT = NaN;
  motion = 1;
  /** v8: the boss room the fight is in (run/arena.ts), while its doors are shut. */
  room: GoreRoom | null = null;
  /** Frame time of the last `advance` (lets drawFoe know whether the fx layer runs). */
  ranAt = -1;
  /** The stage scale sprites are cut at (kept current by kill/draw: the sprite cache is per scale). */
  private u = 32;

  reset() {
    this.bodies.length = this.pieces.length = this.drops.length = this.decals.length = this.puffs.length = this.dying.length = 0;
    this.lastT = NaN;
  }

  /** Reflect the whole gore world about world x `c`: a boss room turned round (run/arena.ts) and the actors' layer is
   *  mirrored from now on, so what lies on the floor stays where it is on screen. */
  mirror(c: number) {
    const m = (x: number) => 2 * c - x;
    for (const b of this.bodies) Object.assign(b, { x: m(b.x), vx: -b.vx, a: -b.a, va: -b.va, facing: -b.facing, dir: -b.dir });
    for (const p of this.pieces) Object.assign(p, { x: m(p.x), vx: -p.vx, a: -p.a, va: -p.va });
    for (const d of this.drops) Object.assign(d, { x: m(d.x), vx: -d.vx });
    for (const d of this.decals) d.x = m(d.x);
    for (const p of this.puffs) Object.assign(p, { x: m(p.x), angle: -p.angle, flip: !p.flip });
    for (const d of this.dying) Object.assign(d, { x: m(d.x), facing: -d.facing, dir: -d.dir, mom: { x: -d.mom.x, y: d.mom.y } });
  }

  /**
   * A foe died at this frame (its swing's contact). The body flashes white through the victim's hitstop with the
   * first spray hanging in the air, recoils away from the blade, then comes apart (`resolve`, from `advance`).
   */
  kill(foe: FoePlace, frame: RunFrame, armor: boolean, u: number) {
    this.u = u;
    const look = lookOf(foe.kind, foe.id);
    const spec = SPECS[look];
    const rec = RECIPES[look];
    const st = strikeFor(foe.id, frame.strikes, frame.t);
    const w = st?.weight ?? 1;
    const dir = foe.x >= frame.hero.x ? 1 : -1;
    rngState = (foe.id * 2654435761) | 1;
    const motion = clamp01(this.motion);
    const hold = st && !st.sever ? Math.max(0, st.contactAt + foeHold(st, motion) - frame.t) : 0;
    const flashUntil = frame.t + (motion > 0 ? Math.max(hold, 1 / 30) : 0);
    // one white frame on a light cut (and on the rite's iaido cut), two on a heavy one; the rest of the hold is the
    // hurt pose
    const whiteUntil = frame.t + (motion > 0 ? (w >= 2 && !st?.sever ? 0.066 : 0.034) : 0);
    // light cuts cleave in two; heavier blows take the body apart at its joints; heavies are launched whole (not by
    // the rite's iaido cut: everything comes apart where it stands)
    const parts = !!artParts(bodyArt(look, armor));
    const mode = !rec.halves ? 'shatter' : HEAVIES.has(look) && !st?.sever ? (w >= 3 && parts ? 'dismember' : 'launch') : w >= 2 && parts ? 'dismember' : 'split';
    this.dying.push({
      id: foe.id,
      look,
      pose: { anim: 'dead', f: 0, armor, id: foe.id },
      armor,
      x: foe.x,
      y: foe.y,
      facing: foe.facing,
      dir,
      kind: st?.kind,
      weight: w,
      start: frame.t,
      whiteUntil,
      flashUntil,
      mode,
      mom: { x: (foe.vx ?? 0) * 0.6, y: (foe.vy ?? 0) * 0.6 },
      ...(st?.sever ? { sever: true } : {}),
    });
    // The blade's spray: a fan of drops along the swing that hangs in the air through the hitstop.
    const sd = DIR[st?.kind ?? 'cleave'] ?? 0;
    const metal = armor || look === 'knight';
    const nSpray = 6 + w * 4;
    for (let i = 0; i < nSpray; i++) {
      const ang = sd * 0.6 + 0.35 + (rnd() - 0.5) * 1.3;
      const sp = 3 + rnd() * 5;
      this.addDrop(foe.x - dir * 0.05, foe.y + spec.mid + (rnd() - 0.3) * 0.3, dir * Math.cos(ang) * sp, Math.sin(ang) * sp + 1.2, rec.fluid, false);
    }
    // A pixel impact star where the blade bites (metal throws a spark spray too); never a vector reticle.
    if (motion > 0) {
      // a sparkle cluster at a jittered angle (an axis-aligned star reads as a targeting reticle at this size)
      const at: [number, number] = [foe.x - dir * 0.12, foe.y + spec.mid + 0.08];
      this.puff('sparks2', at, 0.07, (metal ? 0.3 : 0.22) + 0.05 * w, (rnd() - 0.5) * 0.9, 'c', dir < 0);
    }
  }

  /** A non-lethal hit: a spray of blood (sparks off armor) and a pixel impact star. */
  hit(foe: FoePlace, frame: RunFrame, armor: boolean) {
    const look = lookOf(foe.kind, foe.id);
    const spec = SPECS[look];
    const st = strikeFor(foe.id, frame.strikes, frame.t);
    const w = st?.weight ?? 1;
    const dir = foe.x >= frame.hero.x ? 1 : -1;
    rngState = (foe.id * 7919 + Math.round(frame.t * 100)) | 1;
    const metal = armor || look === 'knight' || look === 'hound' || look === 'masonry' || look === 'cage' || look === 'mirror';
    const fluid = GLITCHES.has(look) ? GLITCH : metal ? 4 : RECIPES[look].fluid;
    const n = 6 + w * 4;
    for (let i = 0; i < n; i++) {
      const ang = (rnd() - 0.5) * 1.8 + 0.4;
      const sp = 1.5 + rnd() * 4;
      this.addDrop(foe.x - dir * 0.08, foe.y + spec.mid + 0.1, dir * Math.cos(ang) * sp, Math.sin(ang) * sp + 1, fluid, false);
    }
    if (armor && look === 'knight') this.addPiece({ ...pieceClass('plate2'), v: 1, x: foe.x, y: foe.y + spec.mid, vx: dir * 3, vy: 4, a: 0, va: 20, age: 0, rest: false });
    if (this.motion > 0) {
      const at: [number, number] = [foe.x - dir * 0.12, foe.y + spec.mid + 0.1];
      this.puff('sparks2', at, 0.07, (metal ? 0.28 : 0.2) + 0.04 * w, (rnd() - 0.5) * 0.9, 'c', dir < 0);
    }
  }

  /** A blade turned on armour off the cue (`clang`): a hot spark spray off the plate facing the hero, a white contact
   *  pip and a few sparks skittering to the floor. No blood (nothing went in). */
  clang(foe: FoePlace, frame: RunFrame) {
    const spec = SPECS[lookOf(foe.kind, foe.id)];
    const dir = foe.x >= frame.hero.x ? 1 : -1;
    rngState = (foe.id * 15485863 + Math.round(frame.t * 100)) | 1;
    const at: [number, number] = [foe.x - dir * spec.w * 0.42, foe.y + spec.mid + 0.15];
    for (let i = 0; i < 9; i++) {
      const ang = (rnd() - 0.5) * 2.2 + 0.5;
      const sp = 2.5 + rnd() * 4.5;
      this.addDrop(at[0], at[1], -dir * Math.cos(ang) * sp, Math.sin(ang) * sp + 1.5, 4, false);
    }
    if (this.motion > 0) {
      this.puff('sparks2', at, 0.09, 0.34, Math.PI + (rnd() - 0.5) * 0.8, 'c', dir > 0);
      this.puff('sparks2', at, 0.06, 0.2, (rnd() - 0.5) * 2, 'c', dir < 0);
    }
  }

  /** A devoured foe rises as a thrall: amber embers lift off it and dust kicks from the ground it climbs out of. */
  rise(foe: FoePlace) {
    const spec = SPECS[lookOf(foe.kind, foe.id)];
    rngState = (foe.id * 7727 + 3) | 1;
    for (let i = 0; i < 10; i++) {
      const x = foe.x + (rnd() - 0.5) * spec.w;
      this.addDrop(x, foe.y + rnd() * 0.2, (rnd() - 0.5) * 1.2, 3 + rnd() * 3, 4, false);
    }
    if (this.motion > 0) {
      this.puff('dust1', [foe.x - spec.w * 0.3, foe.y], 0.4, 0.5, 0, 'b', true);
      this.puff('dust1', [foe.x + spec.w * 0.3, foe.y], 0.4, 0.5, 0, 'b', false);
    }
  }

  /** The enforcer's holo shield is shattered (its armor broke): the field tears into glitch blocks and sparks. */
  shieldOff(foe: FoePlace, frame: RunFrame) {
    const spec = SPECS[lookOf(foe.kind, foe.id)];
    const dir = foe.x >= frame.hero.x ? 1 : -1;
    rngState = (foe.id * 104729 + Math.round(frame.t * 100)) | 1;
    const x = foe.x + foe.facing * 0.3;
    for (let i = 0; i < 26; i++) {
      const ang = rnd() * Math.PI * 2;
      const sp = 1 + rnd() * 4;
      this.addDrop(x + (rnd() - 0.5) * 0.3, foe.y + spec.mid * (0.4 + rnd() * 1.1), dir * 1.5 + Math.cos(ang) * sp, Math.sin(ang) * sp + 1.5, GLITCH, rnd() < 0.5);
    }
    if (this.motion > 0) {
      this.puff('sparks2', [x, foe.y + spec.mid], 0.12, 0.42, 0, 'c', dir < 0);
      this.puff('sparks2', [x, foe.y + spec.mid * 1.4], 0.1, 0.3, 1.1, 'c', dir > 0);
    }
  }

  // ---- spawners for other dying things (fodder and breakables: foeFodder.ts) ----
  /** A gore piece: a procedural bit or a cutout name (prop shards), thrown from (x, y) (world units, y up). */
  spawnPiece(bit: PieceName, x: number, y: number, vx: number, vy: number, va: number, v = 0) {
    this.addPiece({ ...pieceClass(bit), v, x, y, vx, vy, a: rnd() * 6.28, va, age: 0, rest: false });
  }
  /** A drop of a FLUID row (0 blood, 1 oil, 2 glass, 3 dust, 4 gold, WAX, MOTES). */
  spawnDrop(x: number, y: number, vx: number, vy: number, fluid: number, big = false) {
    this.addDrop(x, y, vx, vy, fluid, big);
  }
  spawnPuff(name: FxName, at: readonly [number, number], life: number, scale: number, angle = 0, pivot: FxPivot = 'c', flip = false) {
    if (this.motion > 0) this.puff(name, at, life, scale, angle, pivot, flip);
  }
  /** A loose puppet part of a cutout, its centroid at (x, y), tumbling. `dry`: it does not bleed. */
  spawnPart(art: string, part: number, x: number, y: number, vx: number, vy: number, va: number, facing: 1 | -1, o: { oil?: boolean; dry?: boolean; r?: number; spurt?: number } = {}) {
    this.bodies.push({
      look: 'hound',
      pose: { anim: 'dead', f: 0, armor: false, id: 0 },
      angle: 0,
      side: 1,
      midY: 0,
      face: o.oil ? M.oil : M.blood,
      x,
      y,
      vx,
      vy,
      a: 0,
      va,
      facing,
      r: o.r ?? 0.08,
      age: 0,
      spurt: o.dry ? 0 : (o.spurt ?? 0.3),
      rest: false,
      bump: 0,
      dir: vx >= 0 ? 1 : -1,
      weight: 1,
      armor: false,
      px: 0,
      py: 0,
      art,
      part,
      ...(o.dry ? { dry: true } : {}),
    });
    this.trimBodies();
  }
  /** Seeds the gore's random stream (deterministic debris per body). */
  seed(n: number) {
    rngState = n | 1;
  }
  /** The gore's random stream in [0, 1). */
  rand() {
    return rnd();
  }

  /** True while this foe's body is still whole on screen (flashing or recoiling). */
  isDying(id: number) {
    return this.dying.some((d) => d.id === id);
  }

  private puff(name: FxName, at: readonly [number, number], life: number, scale: number, angle = 0, pivot: FxPivot = 'c', flip = false) {
    if (this.puffs.length >= MAX_PUFFS) this.puffs.shift();
    this.puffs.push({ name, x: at[0], y: at[1], age: 0, life, scale, angle, pivot, flip });
  }

  /** The flash and recoil are over: break the body apart (halves, a launched whole body, or a shatter). */
  private resolve(d: Dying) {
    const look = d.look;
    const spec = SPECS[look];
    const rec = RECIPES[look];
    const w = d.weight;
    const dir = d.dir;
    const cut = cutOf(d.kind, w);
    rngState = (d.id * 2654435761 + 7) | 1;
    const motion = clamp01(this.motion);
    const recoil = (0.12 + 0.06 * w) * (motion > 0 ? 1 : 0.5);
    const x = d.x + dir * recoil,
      y = d.y;
    const mom = { x: d.mom.x + dir * 1.2, y: d.mom.y };
    const mid = spec.mid;
    const facing = d.facing;
    const fluid = rec.fluid === 1 ? M.oil : M.blood;
    if (d.mode === 'launch') {
      // Heavies: the blow throws the whole body into the geometry (it splits open if a chop slams it into stone).
      const sd = DIR[d.kind ?? 'cleave'] ?? 0;
      const sp = (4.5 + 2.2 * w) * (look === 'brute' ? 0.85 : 1);
      this.bodies.push({
        look,
        pose: d.pose,
        angle: 0,
        side: 1,
        midY: mid,
        face: fluid,
        x,
        y: y + mid,
        vx: mom.x + dir * sp * Math.max(0.55, Math.cos(sd)),
        vy: Math.max(3 + w * 1.2, Math.sin(sd) * sp + 4),
        a: 0,
        va: -dir * (3 + w * 1.6),
        facing,
        r: mid * 0.75,
        age: 0,
        spurt: 0.35 + 0.1 * w,
        rest: false,
        px: 0,
        py: mid,
        whole: true,
        chop: CHOPS.has(d.kind),
        bump: 0,
        dir,
        weight: w,
        armor: d.armor,
      });
    } else if (d.mode === 'split') this.split(look, d.pose, x, y, 0, facing, dir, mom, w, cut, fluid, d.armor);
    else if (d.mode === 'dismember') this.dismember(look, d.pose, x, y, 0, facing, dir, { x: mom.x + dir * cut.launch * 0.5, y: mom.y + cut.lift * 0.4 }, w, fluid, d.armor);
    else if (GLITCHES.has(look)) {
      // glitch-out: the body tears into sliding bands that drop out over GLITCH_S (still on reduced motion: no flash)
      this.bodies.push({ look, pose: d.pose, angle: 0, side: 1, midY: mid, face: M.blood, x, y, vx: 0, vy: 0, a: 0, va: 0, facing, r: 0.3, age: 0, spurt: 0, rest: true, glitch: true, px: 0, py: 0, bump: 0, dir, weight: w, armor: d.armor });
    } else if (motion > 0) {
      this.bodies.push({ look, pose: d.pose, angle: 0, side: 1, midY: mid, face: M.blood, x, y, vx: 0, vy: 0, a: 0, va: 0, facing, r: 0.3, age: 0, spurt: 0, rest: true, pop: true, px: 0, py: 0, bump: 0, dir, weight: w, armor: d.armor });
    }
    this.trimBodies();
    // pieces (a launched heavy keeps its plates on until it hits something)
    if (d.mode !== 'launch') this.burst(look, x, y, dir, mom, w, d.armor);
  }

  /** Cleave a body into two halves. (x, y) = the feet; `a` = the body's current rotation (a launched heavy). */
  private split(look: Look, pose: Pose, x: number, y: number, a: number, facing: 1 | -1, dir: 1 | -1, mom: { x: number; y: number }, w: number, cut: ReturnType<typeof cutOf>, fluid: number, armor: boolean) {
    const spec = SPECS[look];
    const mid = spec.mid;
    // hounds lie along the cut: their halves split front/back
    let angle = look === 'hound' ? Math.PI / 2 - 0.25 : cut.angle;
    // world cut normal (pointing into the upper/forward half), from a line rising toward the travel direction
    const wx = -Math.sin(angle) * dir,
      wy = Math.cos(angle);
    // sprite-space angle: world rising-toward-travel → screen (y down) → sprite (x flips with facing)
    angle = look === 'hound' ? angle : -angle * dir * facing;
    const c = Math.cos(a),
      s = Math.sin(a);
    for (const side of [1, -1] as const) {
      const up = side === 1;
      const k = up ? 1 : 0.25;
      const [px, py] = pivotOf(look, pose, this.u, angle, mid, side, fluid);
      // the half's pivot relative to the body's mid, rotated with the body
      const ox = px * facing,
        oy = py - mid;
      this.bodies.push({
        px,
        py,
        look,
        pose,
        angle,
        side,
        midY: mid,
        face: fluid,
        x: x + ox * c - oy * s,
        y: y + mid + ox * s + oy * c,
        vx: mom.x + dir * cut.launch * k + wx * side * 0.8 + (rnd() - 0.5) * 0.6,
        vy: mom.y + (up ? cut.lift : 0.6) + wy * side * 0.6 + rnd() * 0.5,
        a,
        va: -dir * cut.spin * (up ? 1 : 0.35) * (0.8 + rnd() * 0.4),
        facing,
        r: up ? (spec.h - mid) * 0.4 : mid * 0.45,
        age: 0,
        spurt: up ? 0.45 : 0.75,
        rest: false,
        bump: 0,
        dir,
        weight: w,
        armor,
      });
    }
    // The cut opens: a blood burst sprite thrown along the upper half's flight for a few frames.
    if (this.motion > 0) {
      const bx = x,
        by = y + mid;
      const ang = Math.atan2(-(cut.lift + 1), dir * (cut.launch + 0.5)) + Math.PI / 2;
      this.puff(w >= 3 ? 'blood3' : w === 2 ? 'blood2' : 'blood1', [bx, by], 0.16 + 0.03 * w, 0.32 + 0.1 * w, ang, 'b', dir < 0);
    }
  }

  /**
   * Take a body apart at its puppet joints: every part flies off on its own (head popping up, limbs flung along the
   * swing), each with a bloody (or oily) stump that spurts, tumbles, bounces and lies on the platform.
   * (x, y) = the feet; `a` = the body's current rotation about its mid (a launched heavy).
   */
  private dismember(look: Look, pose: Pose, x: number, y: number, a: number, facing: 1 | -1, dir: 1 | -1, mom: { x: number; y: number }, w: number, fluid: number, armor: boolean) {
    const art = bodyArt(look, armor);
    const parts = artParts(art);
    const raw = rawArt(art);
    if (!parts || !raw) {
      this.split(look, pose, x, y, a, facing, dir, mom, w, cutOf('cleave', w), fluid, armor);
      return;
    }
    const mid = SPECS[look].mid;
    const root = parts.find((p) => p.parent < 0) ?? parts[0];
    const c = Math.cos(a),
      s = Math.sin(a);
    parts.forEach((p, i) => {
      if (p.n < 12) return;
      // centroid from the feet in units (x forward with facing, y up), then about the body's mid with its rotation
      const ox = ((p.cx - raw.ax) / raw.ref) * facing,
        oy = (raw.ay - p.cy) / raw.ref - mid;
      // fling outward from the torso, along the blow
      const rx = ((p.cx - root.cx) / raw.ref) * facing,
        ry = (root.cy - p.cy) / raw.ref;
      const rl = Math.max(0.05, Math.hypot(rx, ry));
      const out = p === root ? 0 : 2.2 + rnd() * 1.8 + w * 0.5;
      const head = p.name === 'head';
      const R = (Math.sqrt(p.n) / raw.ref) * 0.5;
      this.bodies.push({
        look,
        pose,
        angle: 0,
        side: 1,
        midY: mid,
        face: fluid,
        x: x + ox * c - oy * s,
        y: y + mid + ox * s + oy * c,
        vx: mom.x * (p === root ? 0.7 : 1) + (rx / rl) * out + (rnd() - 0.5) * 0.8,
        vy: mom.y + (ry / rl) * out + (head ? 3.5 + w : 1.2) + rnd() * 1.2,
        a,
        va: -dir * (head ? 12 : 5 + rnd() * 9) * (rnd() < 0.3 ? -1 : 1),
        facing,
        r: Math.max(0.06, R),
        age: 0,
        spurt: p === root ? 0.6 : 0.35,
        rest: false,
        bump: 0,
        dir,
        weight: w,
        armor,
        px: 0,
        py: 0,
        art,
        part: i,
      });
    });
    if (this.motion > 0) {
      const ang = Math.atan2(-(mom.y + 1), dir * (Math.abs(mom.x) + 0.5)) + Math.PI / 2;
      this.puff(w >= 3 ? 'blood3' : 'blood2', [x, y + mid], 0.18 + 0.03 * w, 0.36 + 0.1 * w, ang, 'b', dir < 0);
    }
    this.trimBodies();
  }

  /** The recipe's pieces and the main confetti burst, fanned along the swing. */
  private burst(look: Look, x: number, y: number, dir: 1 | -1, mom: { x: number; y: number }, w: number, armor: boolean) {
    const spec = SPECS[look];
    const rec = RECIPES[look];
    const mid = spec.mid;
    const scale = 1 + (w - 1) * 0.35;
    for (const [bit, n] of armor && rec.armorBits ? [...rec.bits, ...rec.armorBits] : rec.bits) {
      const count = Math.max(1, Math.round(n * (bit === 'glass' ? scale : 1)));
      for (let i = 0; i < count; i++) {
        const hy = bit.startsWith('mask') || bit.startsWith('visor') || bit.startsWith('skull') || bit.startsWith('lens') || bit === 'helm' || bit === 'halo' || bit === 'cyanHalo' || bit === 'skull' || bit === 'jaw' ? spec.h * 0.8 : mid + (rnd() - 0.3) * spec.h * 0.5;
        const sp = (2 + rnd() * 4.5) * scale;
        const ang = (rnd() - 0.5) * 2.1 + (bit === 'halo' || bit === 'cyanHalo' ? 0.9 : 0.25);
        this.addPiece({
          ...pieceClass(bit),
          v: i + look.length,
          x: x + (rnd() - 0.5) * 0.3,
          y: y + hy,
          vx: mom.x + dir * Math.cos(ang) * sp + (bit === 'maskL' ? -1.2 : bit === 'maskR' ? 1.2 : 0),
          vy: mom.y + Math.abs(Math.sin(ang)) * sp + 2.5,
          a: rnd() * 6.28,
          va: (rnd() - 0.5) * 30,
          age: 0,
          rest: false,
        });
      }
    }
    // Fewer, finer drops than v1 (the halves and the burst sprite are the read; confetti is texture).
    const nDrops = Math.round(rec.drops * 0.5 * (1 + 0.5 * (w - 1)));
    for (let i = 0; i < nDrops; i++) {
      const ang = (rnd() - 0.5) * 2.4 + 0.35;
      const sp = (1.5 + rnd() * 6) * (1 + (w - 1) * 0.3);
      this.addDrop(x + (rnd() - 0.5) * 0.2, y + mid + (rnd() - 0.5) * 0.3, dir * Math.cos(ang) * sp + mom.x, Math.sin(ang) * sp + 1.5, rec.fluid, rnd() < 0.12);
    }
    if (rec.fluid === 1) for (let i = 0; i < 8; i++) this.addDrop(x, y + mid, dir * (1 + rnd() * 5), 1 + rnd() * 5, 0, false);
    this.cyber(look, x, y, dir, mom, w);
  }

  /** Cyber deaths (mj/08): machines vent a coolant jet and spark at the joints in a short stagger of bursts; cyborgs
   *  spark where their cables part; a phantom or holo panel throws glitch blocks. */
  private cyber(look: Look, x: number, y: number, dir: 1 | -1, mom: { x: number; y: number }, w: number) {
    const spec = SPECS[look];
    const motion = clamp01(this.motion);
    const machine = MACHINE.has(look),
      cyborg = CYBORG.has(look);
    if (machine) {
      // the coolant jet: a tight fan up and back along the blow
      const n = 14 + 6 * w;
      for (let i = 0; i < n; i++) {
        const ang = 1.05 + (rnd() - 0.5) * 0.55;
        const sp = 4 + rnd() * 4.5;
        this.addDrop(x, y + spec.mid, mom.x * 0.4 + dir * Math.cos(ang) * sp, Math.sin(ang) * sp, COOLANT, rnd() < 0.2);
      }
    }
    if (GLITCHES.has(look))
      for (let i = 0; i < 30 + 8 * w; i++) {
        const ang = rnd() * Math.PI * 2;
        const sp = 0.8 + rnd() * 3.5;
        this.addDrop(x + (rnd() - 0.5) * 0.4, y + spec.h * rnd(), dir * 0.8 + Math.cos(ang) * sp, Math.sin(ang) * sp + 0.8, GLITCH, rnd() < 0.4);
      }
    if (motion > 0 && (machine || cyborg)) {
      // spark bursts down the body, staggered so the death crackles for a beat after the cut
      const bursts = machine ? 3 : 1;
      for (let i = 0; i < bursts; i++) {
        this.puff('sparks2', [x + (rnd() - 0.5) * 0.4, y + spec.h * (0.25 + rnd() * 0.6)], 0.09, 0.2 + 0.05 * w, rnd() * 6.28, 'c', rnd() < 0.5);
        this.puffs[this.puffs.length - 1].age = -i * 0.07;
      }
    }
  }

  private trimBodies() {
    while (this.bodies.length > MAX_BODIES) {
      const i = this.bodies.findIndex((q) => q.rest);
      this.bodies.splice(i >= 0 ? i : 0, 1);
    }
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
  private splat(solid: number, x: number, y: number, c: string, big: boolean, vert = false) {
    // A wall face keeps a few short smears (VERT_NEAR apart, at most VERT_MAX): stacked streaks read as a red guide
    // line down the face (iter3 #10).
    let face = 0;
    for (const d of this.decals) {
      if (d.solid !== solid || !!d.vert !== vert || Math.abs(d.x - x) >= 0.04) continue;
      if (vert) face++;
      if (!vert || Math.abs(d.y - y) < VERT_NEAR) {
        d.w = Math.min(vert ? 5 : 7, d.w + 1);
        if (big && d.drip < (vert ? 2 : 4)) d.drip++;
        return;
      }
    }
    if (vert && face >= VERT_MAX) return;
    if (this.decals.length >= MAX_DECALS) this.decals.shift();
    this.decals.push({ solid, x, y, w: big ? 3 : 1 + Math.floor(rnd() * 2), c, drip: big && rnd() < 0.3 ? 1 : 0, ...(vert ? { vert: true } : {}) });
  }

  /** Step the world to `frame.t` (frozen during hitstop). Call once per frame. */
  advance(frame: RunFrame) {
    this.ranAt = frame.t;
    if (!(frame.t >= this.lastT) || frame.t - this.lastT > 2) {
      this.lastT = frame.t;
      this.dying = this.dying.filter((d) => d.start <= frame.t + 0.05 && frame.t - d.start < 2);
    }
    let dt = Math.min(0.05, frame.t - this.lastT);
    this.lastT = frame.t;
    if (frame.freeze > 0) dt = 0;
    const room = this.room;
    const level = room ? withDoors(frame.level, room) : frame.level;
    // bodies that finished flashing and recoiling come apart (frame time: the flash is the victim's own hold)
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      if (frame.t >= this.breakAt(d)) {
        this.dying.splice(i, 1);
        this.resolve(d);
      }
    }
    const floorY = frame.camera.y - 30;
    const left = frame.camera.x - 40;
    while (dt > 1e-6) {
      const h = Math.min(1 / 60, dt);
      dt -= h;
      this.step(h, level);
    }
    // cull what fell out of the world or scrolled far behind
    this.bodies = this.bodies.filter((b) => b.y > floorY && b.x > left && !(b.pop && b.age > 1 / 30) && !(b.glitch && b.age > GLITCH_S));
    if (room && !room.walls) this.bodies = this.bodies.filter((b) => b.age < ROOM_KEEP);
    // (an open door takes the blood on it up with it)
    else if (this.decals.some((d) => d.solid === DOOR_IDS[0] || d.solid === DOOR_IDS[1])) this.decals = this.decals.filter((d) => !DOOR_IDS.includes(d.solid as -101));
    this.pieces = this.pieces.filter((p) => p.y > floorY && p.x > left);
    this.drops = this.drops.filter((d) => d.y > floorY && d.age < 3 && !(d.fluid >= 2 && d.fluid !== WAX && d.age > (d.fluid === MOTES ? 1.4 : 0.9)));
    this.decals = this.decals.filter((d) => d.x > left);
    this.puffs = this.puffs.filter((p) => p.age < p.life);
  }

  /** Frame time at which a dying body comes apart: after its flash and its recoil. */
  private breakAt(d: Dying) {
    if (d.mode === 'launch' || d.mode === 'shatter' || d.sever) return d.flashUntil;
    return d.flashUntil + RECOIL[d.weight as 1 | 2 | 3] * (this.motion > 0 ? 1 : 0.5);
  }

  private step(h: number, level: Level) {
    for (const p of this.puffs) p.age += h;
    for (let bi = 0; bi < this.bodies.length; bi++) {
      const b = this.bodies[bi];
      b.age += h;
      b.bump += h;
      if (b.pop || b.glitch) continue;
      if (b.spurt > 0 && !b.dry) {
        b.spurt -= h;
        // fountain out of the cut face, rotating with the half (a launched heavy bleeds from its wound)
        if (rnd() < (b.whole ? 0.5 : 0.75)) {
          const [ox, oy, dx, dy] = b.whole ? [0, 0, -b.dir * 0.4, 1] : this.cutFace(b);
          const sp = 2.5 + rnd() * 3;
          const oil = b.face === M.oil;
          this.addDrop(b.x + ox, b.y + oy, b.vx * 0.5 + dx * sp + (rnd() - 0.5), b.vy * 0.5 + dy * sp + (rnd() - 0.5), oil ? (rnd() < 0.5 ? COOLANT : 1) : 0, rnd() < 0.12);
          // a severed machine (or a cyborg's cut cables) spits sparks from the wound
          if ((oil || CYBORG.has(b.look)) && !b.part && rnd() < (oil ? 0.07 : 0.03) && this.motion > 0) this.puff('sparks2', [b.x + ox, b.y + oy], 0.08, 0.16, rnd() * 6.28, 'c', rnd() < 0.5);
        }
      }
      if (b.rest) continue;
      b.vy -= GRAV * h;
      const px = b.x,
        py = b.y;
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.a += b.va * h;
      // sides: bounce off walls and the faces of higher blocks (a low step is climbed)
      const wall = wallAt(level, b.x + Math.sign(b.vx) * b.r * 0.7, b.y, b.y - b.r);
      if (wall && Math.abs(b.vx) > 0.05) {
        if (wall.top <= b.y - b.r + 0.22 && b.vy <= 0.5) {
          b.y = wall.top + b.r;
        } else {
          const face = b.vx > 0 ? wall.x0 : wall.x1;
          const speed = Math.abs(b.vx);
          b.x = px;
          b.vx = -b.vx * (b.whole ? 0.32 : 0.4);
          b.va = -b.va * 0.6 + b.vx * 2;
          if (speed > 2.5) this.impact(b, face, b.y, wall.id, true, speed);
          if (b.whole && b.chop && speed > 4) {
            this.breakWhole(b, bi);
            continue;
          }
        }
      }
      const fl = floorUnder(level, b.x, py - b.r + 0.02);
      if (fl && b.y - b.r <= fl.top && b.vy < 0) {
        b.y = fl.top + b.r;
        if (b.vy < -2.5) {
          const speed = -b.vy;
          b.vy = -b.vy * (b.whole ? 0.28 : 0.3);
          b.vx *= 0.6;
          b.va *= 0.5;
          if (speed > 3) this.impact(b, b.x, fl.top, fl.id, false, speed);
          else if (!b.dry) for (let i = 0; i < 3; i++) this.addDrop(b.x, b.y - b.r + 0.02, (rnd() - 0.5) * 3, 1 + rnd() * 2, b.face === M.oil ? 1 : 0, true);
          if (b.whole && b.chop && speed > 6) {
            this.breakWhole(b, bi);
            continue;
          }
        } else {
          b.vy = 0;
          b.vx *= 0.86;
          b.va *= 0.8;
          // settle toward lying flat (a whole corpse lies on its back or front)
          const flat = Math.round(b.a / (Math.PI / 2)) * (Math.PI / 2);
          const lie = b.whole && Math.abs(Math.sin(flat)) < 0.5 ? flat + (b.a > flat ? Math.PI / 2 : -Math.PI / 2) : flat;
          b.a += (lie - b.a) * 0.2;
          if (Math.abs(b.vx) < 0.05 && Math.abs(b.va) < 0.3 && Math.abs(lie - b.a) < 0.05) {
            b.a = lie;
            b.rest = true;
            // a corpse that comes to rest lies on the floor: its lowest opaque pixel touches the top
            if (b.whole) b.y = fl.top - lowest(b.look, b.facing, b.midY, b.a);
          }
        }
      }
    }
    for (const p of this.pieces) {
      if (p.rest) continue;
      p.age += h;
      if (p.drift) {
        // a feather: air drag, a slow sway down, rocking like a leaf
        p.vy = Math.max(-1.1, p.vy - GRAV * 0.14 * h);
        p.vx *= Math.exp(-2.6 * h);
        if (p.vy > 0) p.vy *= Math.exp(-3 * h);
        p.x += Math.sin(p.age * 6 + p.v) * 0.55 * h;
        p.va = Math.cos(p.age * 5 + p.v) * 3;
      } else p.vy -= GRAV * h;
      const px = p.x,
        py = p.y;
      const r = p.r * 0.6;
      p.x += p.vx * h;
      p.y += p.vy * h;
      p.a += p.va * h;
      const wall = wallAt(level, p.x + Math.sign(p.vx) * r, p.y, p.y - r);
      if (wall && Math.abs(p.vx) > 0.05 && wall.top > p.y - r + 0.08) {
        p.x = px;
        p.vx = -p.vx * (p.heavy ? 0.25 : 0.45);
        p.va = -p.va * 0.7;
      }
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
      d.vy -= GRAV * h * (d.fluid === 3 ? 0.3 : d.fluid === 4 ? 0.6 : d.fluid === MOTES ? 0.12 : 1);
      if (d.fluid === 3 || d.fluid === MOTES) {
        d.vx *= 0.96;
        d.vy *= 0.96;
      }
      const px = d.x,
        py = d.y;
      d.x += d.vx * h;
      d.y += d.vy * h;
      if (Math.abs(d.vx) > 1) {
        const wall = wallAt(level, d.x, d.y, d.y);
        if (wall && wall.top > d.y + 0.03) {
          // only a drop flying into the face smears it; one falling past it (into a gap) is gone without a mark
          if ((d.fluid <= 1 || d.fluid === WAX) && Math.abs(d.vx) >= 0.5 * Math.abs(d.vy)) this.splat(wall.id, d.vx > 0 ? wall.x0 : wall.x1, d.y, d.c, d.big, true);
          d.age = 99;
          continue;
        }
      }
      void px;
      if (d.vy < 0) {
        const fl = floorUnder(level, d.x, py + 0.01);
        if (fl && d.y <= fl.top) {
          if (d.fluid <= 1 || d.fluid === WAX) this.splat(fl.id, d.x, fl.top, d.c, d.big);
          d.age = 99; // consumed
        }
      }
    }
  }

  /** A body slammed into stone: a dust puff, a smear on the surface, a few drops, plates and sparks off armor. */
  private impact(b: Body, x: number, y: number, solid: number, wall: boolean, speed: number) {
    if (b.bump < 0.08) return;
    b.bump = 0;
    const big = b.whole || speed > 6;
    const fluid = b.face === M.oil ? 1 : 0;
    const c = FLUID[fluid][0];
    if (b.dry) {
      if (this.motion > 0 && (b.whole || speed > 6)) this.puff('dust1', [x, y], 0.3, 0.26, 0, 'b', b.dir < 0);
      return;
    }
    if (wall) {
      for (let i = 0; i < (big ? 4 : 2); i++) this.splat(solid, x, y + (rnd() - 0.5) * 0.4, c, i === 0);
      for (let i = 0; i < 4; i++) this.splat(solid, x, y + (rnd() - 0.3) * 0.5, FLUID[fluid][1], false, true);
    } else for (let i = 0; i < (big ? 4 : 2); i++) this.splat(solid, x + (rnd() - 0.5) * 0.5, y, c, i === 0);
    for (let i = 0; i < (big ? 6 : 3); i++) this.addDrop(x, y + 0.05, (rnd() - 0.5) * 4 + (wall ? -Math.sign(b.vx || 1) * 0 : 0), 1 + rnd() * 3, fluid, false);
    if (this.motion > 0 && big) {
      this.puff(wall ? 'dust2' : 'dust1', [x, wall ? y - 0.3 : y], 0.34, b.whole ? 0.42 + 0.06 * b.weight : 0.3, wall ? (b.vx < 0 ? -Math.PI / 2 : Math.PI / 2) : 0, 'b', b.dir < 0);
      if (b.armor || b.look === 'knight') this.puff('sparks2', [x, y + (wall ? 0 : 0.2)], 0.14, 0.3, 0, 'c', b.dir < 0);
    }
    // a heavy loses its plates and teeth on the first big hit
    if (b.whole && !b.chop && !b.shed) {
      b.shed = true;
      this.burst(b.look, b.x, b.y - b.midY, b.vx >= 0 ? 1 : -1, { x: b.vx * 0.3, y: 0 }, b.weight, b.armor);
    }
  }

  /** A launched heavy slammed into stone by a chop: it splits open where it hit. */
  private breakWhole(b: Body, i: number) {
    this.bodies.splice(i, 1);
    const dir: 1 | -1 = b.vx >= 0 ? 1 : -1;
    const cut = cutOf('cleave', b.weight);
    // the slam takes it apart at the joints (or, without parts, splits it about the body's mid, rotated with it)
    if (artParts(bodyArt(b.look, b.armor))) this.dismember(b.look, b.pose, b.x, b.y - b.midY, b.a, b.facing, dir, { x: b.vx * 0.4, y: Math.max(1.5, b.vy * 0.4) }, b.weight, b.face, b.armor);
    else this.split(b.look, b.pose, b.x, b.y - b.midY, b.a, b.facing, dir, { x: b.vx * 0.4, y: Math.max(1, b.vy * 0.4) }, b.weight, { ...cut, launch: cut.launch * 0.5, lift: cut.lift * 0.6 }, b.face, b.armor);
    this.burst(b.look, b.x, b.y - b.midY, dir, { x: b.vx * 0.3, y: 0 }, b.weight, b.armor);
    this.trimBodies();
  }

  /** World offset of a half's cut-face centre from its pivot, and the outward direction. */
  private cutFace(b: Body): [number, number, number, number] {
    if (b.part !== undefined && b.art) {
      // a loose part bleeds from its joint (the stump), outward from its centroid
      const raw = rawArt(b.art),
        p = artParts(b.art)?.[b.part];
      if (raw && p) {
        const lx = ((p.jx - p.cx) / raw.ref) * b.facing,
          ly = (p.cy - p.jy) / raw.ref;
        const c = Math.cos(b.a),
          si = Math.sin(b.a);
        const ox = lx * c - ly * si,
          oy = lx * si + ly * c;
        const l = Math.max(0.02, Math.hypot(ox, oy));
        return [ox, oy, ox / l, oy / l];
      }
    }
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

  /** Decals and corpses at rest (behind the actors). */
  drawBack(g: G, frame: RunFrame, u: number, toStage: ToStage) {
    const q = gorePx(u);
    for (const d of this.decals) {
      const [sx, sy] = toStage(d.x, d.y);
      g.fillStyle = d.c;
      if (d.vert) {
        // a smear down the wall face, dripping
        const x = Math.round(sx) - (d.w > 2 ? q : 0),
          y = Math.round(sy - (d.w * q) / 2);
        g.fillRect(x, y, (d.w > 2 ? 2 : 1) * q, d.w * q);
        if (d.drip) g.fillRect(x, y + d.w * q, q, (d.drip * 2 + 1) * q);
        continue;
      }
      const x = Math.round(sx - (d.w * q) / 2),
        y = Math.round(sy);
      g.fillRect(x, y, d.w * q, q);
      if (d.w >= 3) g.fillRect(x + q, y - q, (d.w - 2) * q, q);
      if (d.drip) g.fillRect(x + (d.w >> 1) * q, y + q, q, (d.drip + 1) * q);
    }
    g.imageSmoothingEnabled = false;
    for (const b of this.bodies) if (b.rest && !b.pop) this.drawBody(g, b, u, toStage);
    void frame;
  }

  private drawBody(g: G, b: Body, u: number, toStage: ToStage) {
    const left = this.room && !this.room.walls ? ROOM_KEEP - b.age : ROOM_FADE;
    if (left < ROOM_FADE) g.globalAlpha = Math.max(0, left / ROOM_FADE);
    this.drawWhole(g, b, u, toStage);
    g.globalAlpha = 1;
  }
  private drawWhole(g: G, b: Body, u: number, toStage: ToStage) {
    const [sx, sy] = toStage(b.x, b.y);
    if (b.part !== undefined && b.art) {
      const ps = partSprite(b.art, b.part, u, 'plain', !b.dry, b.face === M.oil);
      if (ps) {
        g.save();
        g.translate(Math.round(sx), Math.round(sy));
        if (b.a) g.rotate(-b.a);
        g.scale(b.facing, 1);
        g.drawImage(ps.c, -Math.round(ps.cx), -Math.round(ps.cy));
        g.restore();
        return;
      }
    }
    if (b.whole) {
      // a launched heavy flails its limbs while it flies and lies splayed when it comes to rest
      const name = bodyArt(b.look, b.armor);
      const raw = rawArt(name);
      if (raw && artParts(name)) {
        g.save();
        g.translate(Math.round(sx), Math.round(sy));
        if (b.a) g.rotate(-b.a);
        g.scale(b.facing, 1);
        // the pivot is the body's mid above the feet
        g.translate(0, Math.round(b.midY * u));
        const ok = drawPuppet(g, name, u, 'plain', b.rest ? splayPose(b.pose.id) : flailPose(b.age, b.pose.id, Math.max(0.35, 1 - b.age * 0.5)));
        g.restore();
        if (ok) return;
      }
    }
    const s = b.whole ? wholeSprite(b.look, b.pose, u) : halfSprite(b, u);
    const px = b.whole ? s.ax : (s as Sprite & { px: number }).px,
      py = b.whole ? s.ay - b.midY * u : (s as Sprite & { py: number }).py;
    g.save();
    g.translate(Math.round(sx), Math.round(sy));
    if (b.a) g.rotate(-b.a);
    g.scale(b.facing, 1);
    g.drawImage(s.c, -Math.round(px), -Math.round(py));
    g.restore();
  }

  /** Dying bodies, flying halves and corpses, pieces, confetti and impact stars (in front of the actors). */
  drawFront(g: G, frame: RunFrame, u: number, toStage: ToStage) {
    this.u = u;
    g.imageSmoothingEnabled = false;
    // the struck: a white flash through the hitstop (shaking a pixel), then the recoil with a squash
    for (const d of this.dying) this.drawDying(g, d, frame, u, toStage);
    for (const b of this.bodies) {
      if (b.glitch) {
        this.drawGlitch(g, b, u, toStage);
        continue;
      }
      if (b.rest && !b.pop) continue;
      if (b.pop) {
        const [sx, sy] = toStage(b.x, b.y);
        const pn = bodyArt(b.look, b.pose.armor);
        const s = artSprite(pn, u, flashMode(pn)) ?? foeSprite(b.look, { ...b.pose, anim: 'flinch' }, u, true);
        g.save();
        g.translate(Math.round(sx), Math.round(sy));
        g.scale(b.facing, 1);
        g.drawImage(s.c, -s.ax, -s.ay);
        g.restore();
        continue;
      }
      this.drawBody(g, b, u, toStage);
    }
    for (const p of this.pieces) {
      const s = (hasArt(p.bit) && artBit(p.bit, u, -p.a)) || bitSprite(procOf(p.bit), u, -p.a, p.v);
      const [sx, sy] = toStage(p.x, p.y);
      g.drawImage(s.c, Math.round(sx - s.ax), Math.round(sy - s.ay));
    }
    const q = gorePx(u);
    for (const d of this.drops) {
      const [sx, sy] = toStage(d.x, d.y);
      g.fillStyle = d.c;
      if (d.fluid === GLITCH) {
        // glitch blocks: little horizontal bars that stutter in width
        g.fillRect(Math.round(sx), Math.round(sy), (1 + ((d.age * 20 + d.x * 7) & 3)) * q, (d.big ? 2 : 1) * q);
        continue;
      }
      // (on the fine layer a small drop is a single fine px: a finer spray; big ones and streaks keep their size)
      const sz = d.big && d.age < 0.4 ? 2 * q : q > 1 && d.big ? q : 1;
      // stretch along fast motion: a streak, not a square
      const st = Math.min(3, Math.round(Math.hypot(d.vx, d.vy) / 4)) * q;
      const horiz = Math.abs(d.vx) > Math.abs(d.vy);
      g.fillRect(Math.round(sx) - (horiz && d.vx > 0 ? st : 0), Math.round(sy), sz + (horiz ? st : 0), sz + (!horiz ? st : 0));
    }
    for (const p of this.puffs) {
      if (p.age < 0) continue;
      const [sx, sy] = toStage(p.x, p.y);
      const k = p.age / p.life;
      drawFx(g, p.name, sx, sy, u, { scale: p.scale * (p.name.startsWith('dust') ? 0.85 + 0.3 * k : 1), angle: p.angle, pivot: p.pivot, flip: p.flip, alpha: k < 0.5 ? 1 : 1 - (k - 0.5) * 2 });
    }
  }

  /** Glitch-out: the body in 2-px bands, each torn sideways by a stepped random offset that grows, the bands dropping
   *  out from the edges in, every other band tinted cyan or magenta (no flash, no translucency). */
  private drawGlitch(g: G, b: Body, u: number, toStage: ToStage) {
    const name = bodyArt(b.look, b.armor);
    const s = artSprite(name, u, 'plain');
    if (!s) return;
    const [sx, sy] = toStage(b.x, b.y);
    const k = clamp01(b.age / GLITCH_S);
    const step = Math.floor(b.age * 24);
    const tint = artSprite(name, u, 'flash');
    g.save();
    g.translate(Math.round(sx), Math.round(sy));
    g.scale(b.facing, 1);
    const band = 2;
    for (let y = 0; y < s.h; y += band) {
      const hsh = Math.sin((y * 12.9898 + step * 78.233 + b.pose.id) * 0.731) * 43758.5453;
      const r = hsh - Math.floor(hsh);
      if (r < k * 1.15 - 0.1) continue; // dropped out
      const off = Math.round((r - 0.5) * 2 * k * (6 + 0.4 * u) * Math.max(0.35, this.motion));
      const src = tint && r > 0.82 && step % 2 ? tint : s;
      g.drawImage(src.c, 0, y, s.w, band, -s.ax + off, y - s.ay, s.w, band);
      if (r > 0.9) {
        g.fillStyle = step % 2 ? '#5ff8ff' : '#ff4fd8';
        g.fillRect(-s.ax + off + Math.round(r * s.w * 0.6), y - s.ay, Math.round(s.w * 0.25), 1);
      }
    }
    g.restore();
  }

  private drawDying(g: G, d: Dying, frame: RunFrame, u: number, toStage: ToStage) {
    const [sx, sy] = toStage(d.x, d.y);
    const flashing = frame.t < d.flashUntil;
    const motion = clamp01(this.motion);
    // one or two frames of its own silhouette in white, then the hurt pose in its own colours for the rest of the hold
    const name = bodyArt(d.look, d.armor);
    // a big body's lighter hit frame is a single frame (it never goes white)
    const white = flashing && frame.t < (isBig(name) ? Math.min(d.whiteUntil, d.start + 0.03) : d.whiteUntil);
    const s = artSprite(name, u, white ? flashMode(name) : flashing ? holdMode(name) : 'plain') ?? foeSprite(d.look, { ...d.pose, anim: 'flinch' }, u, white);
    const rk = flashing ? 0 : clamp01((frame.t - d.flashUntil) / Math.max(1e-3, RECOIL[d.weight as 1 | 2 | 3] * (motion > 0 ? 1 : 0.5)));
    const e = 1 - (1 - rk) ** 3;
    const recoil = (0.12 + 0.06 * d.weight) * (motion > 0 ? 1 : 0.5) * e;
    // the white frames hold the body's own shape (no squash: a swollen white silhouette reads as a blob); the hurt
    // pose is compressed and bent back away from the blade, head snapped back, weapon flung, knees buckled
    const shake = flashing && !white && motion > 0 ? (Math.floor(frame.t * 30) % 2 ? 1 : -1) : 0;
    const hurt = white ? 0 : motion;
    const sq = white ? 0 : (flashing ? 0.1 : (1 - rk) * 0.12) * motion;
    g.save();
    g.translate(Math.round(sx + d.dir * recoil * u) + shake, Math.round(sy));
    if (sq > 0.01) g.scale(1 + sq * 0.6, 1 - sq);
    // lean back away from the blade (a shear about the feet)
    const lean = white ? 0.04 : 0.16 + 0.16 * e;
    g.transform(1, 0, d.dir * lean * motion, 1, 0, 0);
    g.scale(d.facing, 1);
    if (white || !hurt || !drawPuppet(g, name, u, flashing ? holdMode(name) : 'plain', hurtPose(d.dir * d.facing, 1))) g.drawImage(s.c, -s.ax, -s.ay);
    g.restore();
  }

  /** Pieces in play (tests/perf). */
  count() {
    return { bodies: this.bodies.length, pieces: this.pieces.length, drops: this.drops.length, decals: this.decals.length, dying: this.dying.length };
  }
}

/** Physics class of a piece: radius from the cutout size (or the procedural box), rolling, heavy. */
function pieceClass(bit: PieceName): { bit: PieceName; r: number; rolls: boolean; heavy: boolean; drift: boolean } {
  const e = artEntry(bit);
  const pb = procOf(bit);
  const r = e ? (Math.max(e.w, e.h) / e.ref) * 0.5 : BIT_R[pb];
  return { bit, r, rolls: ROLLS.has(pb) && !bit.startsWith('bit'), heavy: HEAVY.has(pb) || bit.startsWith('shield') || bit === 'houndHead', drift: pb === 'feather' };
}
/** The textured half when the cutout is loaded, else the procedural one. */
export function halfSprite(b: { look: Look; pose: Pose; angle: number; midY: number; side: 1 | -1; face: number }, u: number) {
  const name = bodyArt(b.look, b.pose.armor);
  return (hasArt(name) && artHalf(name, u, b.angle, b.midY, b.side, b.face === M.oil)) || foeHalf(b.look, b.pose, u, b.angle, b.midY, b.side, b.face);
}
/** Screen px per gore pixel: 2 on the fine sprite layer (u ≥ 56), so blood bands, smears and streaks keep their world
 *  size; the stage draws them 1 px. */
export const gorePx = (u: number) => (u >= 56 ? 2 : 1);

/** A whole launched body (the cutout, else the procedural tumble frame). */
function wholeSprite(look: Look, pose: Pose, u: number): Sprite {
  return artSprite(bodyArt(look, pose.armor), u, 'plain') ?? foeSprite(look, { ...pose, anim: 'launched', f: 1 }, u);
}

/** A half's spin pivot (its pixel centroid) from the feet, in units (x unflipped, y up). Cut at the stage scale: the
 *  sprite cache holds one scale at a time. */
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

/** Opaque box of a look's idle body in units from its feet (x forward, y up), from the cutout (else the spec box). */
const boxes = new Map<Look, [number, number, number, number]>();
function bodyBox(look: Look): [number, number, number, number] {
  const hit = boxes.get(look);
  if (hit) return hit;
  const spec = SPECS[look];
  let box: [number, number, number, number] = [-spec.ax, spec.w - spec.ax, 0, spec.h];
  const raw = rawArt(`${look}-idle`);
  if (raw) {
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (let y = 0; y < raw.h; y++)
      for (let x = 0; x < raw.w; x++)
        if (raw.data[(y * raw.w + x) * 4 + 3] > 127) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x + 1);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y + 1);
        }
    if (x1 > x0) box = [(x0 - raw.ax) / raw.ref, (x1 - raw.ax) / raw.ref, (raw.ay - y1) / raw.ref, (raw.ay - y0) / raw.ref];
    boxes.set(look, box);
  }
  return box;
}
/** How far below its mid (pivot) a whole body rotated by `a` reaches (units, negative = below). */
function lowest(look: Look, facing: 1 | -1, mid: number, a: number): number {
  const [x0, x1, y0, y1] = bodyBox(look);
  const s = Math.sin(a),
    c = Math.cos(a);
  let lo = Infinity;
  for (const x of [x0 * facing, x1 * facing]) for (const y of [y0 - mid, y1 - mid]) lo = Math.min(lo, x * s + y * c);
  // the box corners overstate a rotated silhouette a little: settle a touch into it
  return lo * 0.92;
}

const topOf = (s: Solid, x: number) => (s.topR === undefined ? s.top : s.top + ((s.topR - s.top) * (x - s.x0)) / Math.max(1e-6, s.x1 - s.x0));

/** Highest standable surface at x at or below y (null over a chasm). */
export function floorUnder(level: Level, x: number, y: number): { top: number; id: number } | null {
  let best: { top: number; id: number } | null = null;
  for (const c of level.span(x, x))
    for (const s of c.solids) {
      if (x < s.x0 || x > s.x1) continue;
      const top = topOf(s, x);
      if (top <= y && (!best || top > best.top)) best = { top, id: s.id };
    }
  return best;
}

/**
 * The solid whose body (between its bottom and top) holds the point (x, y), ignoring ones whose top is at or below
 * `feet` (the floor the thing is standing on). Returns its box and its top at x.
 */
export function wallAt(level: Level, x: number, y: number, feet: number): { id: number; x0: number; x1: number; top: number } | null {
  for (const c of level.span(x, x))
    for (const s of c.solids) {
      if (x <= s.x0 || x >= s.x1) continue;
      const top = topOf(s, x);
      if (top <= feet + 0.01 || y <= s.bottom || y >= top + 0.5) continue;
      return { id: s.id, x0: s.x0, x1: s.x1, top };
    }
  return null;
}
