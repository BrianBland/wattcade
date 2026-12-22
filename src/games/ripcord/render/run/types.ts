// RIPCORD v3 render seams (orchestrator-owned): the speedrun traversal, the hero rig, the world painter and the
// pixel stage are built in parallel against these types. Change them only with the orchestrator.
//
// World units: 1 u = the hero's standing height (hood tip to boots, sword excluded). +x is forward (right),
// +y is UP (the painter flips to screen space). The level is an endless deterministic function of
// (course seed, stage index, district) and world x. Everything here is pure: no DOM, no Canvas, no clock.
import type { Kind } from '../../sim/types';

/** Surface family; the world painter picks textures/props per district from it. */
export type SolidKind = 'floor' | 'ledge' | 'roof' | 'bridge' | 'pillar' | 'wall' | 'car' | 'scaffold' | 'stair' | 'slab';

/** A standable or kickable block. Top surface at `top`; the block extends down to `bottom` (or off-screen). */
export type Solid = {
  id: number;
  kind: SolidKind;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  /** Visual sub-style index the painter can use for variety (0..7). */
  variant: number;
  /** The top slopes linearly from `top` at x0 to `topR` at x1 when set (ramps, stairs, collapsing roofs). */
  topR?: number;
};

/** Things the hero interacts with or the painter dresses with: anchors, hazards, breakables. */
export type FeatureKind =
  | 'chain' // hanging chain/rope the hero swings from (x,y = anchor, h = length)
  // v8: what his cord catches. variant 0 hauls him up (x,y = anchor, w = how far past the lip it hangs, h = over the
  // top); variant 1 hangs over a chasm and he swings on it (h = the cord, from the anchor to his feet)
  | 'hook'
  | 'bell' // hanging bell (bellyard/foundry)
  | 'window' // stained-glass window on a wall (light source)
  | 'torch' // light source
  | 'spikes'
  | 'door' // breakable door/barricade the hero crashes through
  | 'rail' // grind rail
  | 'banner'
  | 'pipe'
  | 'gap'; // a chasm under [x, x + w]
export type Feature = { id: number; kind: FeatureKind; x: number; y: number; w: number; h: number; variant: number };

/** The way from one floor of a tower to the next, at the end he runs to: up a ladder or stairs, hauled up a shaft on his
 *  cord, or down through a hole in the floor. */
export type TowerClimb = 'ladder' | 'stairs' | 'hook' | 'drop';
/** v8: a tower as the painter draws it (run/tower.ts): floors stacked over [x0, x1], from the ground up. `y`: each
 *  floor's height, the last one the open roof; `climb[k]`: the way between floor k and the one over it, at its `side`
 *  (1 = the right end); `bays[k]`: which of its five bays hold a door, `doors[k]` the middle of each. `down`: he comes
 *  in over the roof and leaves by the street. `open`: catwalks slung between two pylons, no walls: the city shows
 *  through. `hooks`: what his cord catches. */
export type Tower = {
  x0: number;
  x1: number;
  y: readonly number[];
  climb: readonly TowerClimb[];
  side: ReadonlyArray<1 | -1>;
  h: number;
  slab: number;
  yL: number;
  yR: number;
  bays: ReadonlyArray<readonly number[]>;
  doors: ReadonlyArray<readonly number[]>;
  hooks: ReadonlyArray<{ x: number; y: number }>;
  down: boolean;
  open: boolean;
  seed: number;
};

/** One room-sized stretch of level. Chunks tile x without gaps; neighbours agree at their seams. */
export type LevelChunk = {
  x0: number;
  x1: number;
  solids: Solid[];
  features: Feature[];
  district: string;
  seed: number;
  /** v8: a fight's clear ground cut into the room after it was built (`RunLevel.clearing`): the painter re-bakes the
   *  room when `rev` changes, and nothing is dressed inside the `clear` spans. */
  rev?: number;
  clear?: readonly (readonly [number, number])[];
  /** v8: this room is a tower (its floors are 'slab' solids), and the stairs in it (the painter draws its own). */
  tower?: Tower;
  flights?: readonly Solid[];
};

export interface Level {
  /** Chunks overlapping [x0, x1], left to right. Pure and cached: the same args give the same objects. */
  span(x0: number, x1: number): readonly LevelChunk[];
  /** Highest standable top at x (for foe placement and landing tests); -Infinity over a chasm. */
  groundAt(x: number): number;
}

/** The hero's locomotion state. A choreographer picks moves like a speedrunner: never a flat jog for long. */
export type Move =
  | 'run'
  | 'sprint'
  | 'jump' // take-off and rise
  | 'flip' // forward somersault at the apex of a long jump
  | 'double' // second jump in the air
  | 'fall'
  | 'land' // hard landing squash (short)
  | 'roll' // landing roll that keeps the speed
  | 'slide' // under a low ceiling / through a door
  | 'wallrun'
  | 'walljump'
  | 'vault' // hand-plant over a low obstacle
  | 'ledge' // catch a ledge and pull up
  | 'swing' // on a chain
  | 'grind'
  | 'dive' // steep downward dash toward a target
  | 'plunge' // straight-down sword slam
  | 'dash'; // horizontal burst through foes

export type HeroPose = {
  x: number;
  y: number; // feet
  vx: number;
  vy: number;
  move: Move;
  /** 0..1 through the current move (rig keyframes key on it). */
  moveT: number;
  /** Seconds since the move began. */
  moveS: number;
  grounded: boolean;
  /** Body lean in radians (+ forward), from speed/slope/landing. */
  lean: number;
  /** Whole-body rotation for flips/rolls (radians, forward = +). */
  spin: number;
  /** The move that follows, if already planned (rig anticipation), and seconds until it starts. */
  next?: { move: Move; inS: number };
  /** Option C (v4): an off-cue blunder this move shows, and how far off the cue the rider is (`k` 0..1). The run
   *  already sells it with the move, lean, spin and timing; the rig may pose it too. `stumble`: a trip or a heavy,
   *  buckling landing (move `land`). `scramble`: a jump that fell short, hauling up a lip (move `ledge`). `flail`: an
   *  off-balance arc (air moves). `clipped`: a foe got through and threw him (`fall`, then `roll`). `recoil`: the blade
   *  turned on armour (a clang), arms jarred back. `hanged`: the death beat (see `RunFrame.death`). `hurt` (v6): an
   *  off-cue blow landed on him: a short knock-back hop and a stagger, no flip (`k` 1 → 0 through the stagger). */
  /** `dir` (hurt only): +1 thrown forward (struck from behind), -1 thrown back (struck from the front). */
  slop?: { kind: SlopKind; k: number; dir?: number };
  /** v8: his cord, out to what it has caught (`k` 0..1 of the way: thrown, or 1 while it holds him). */
  cord?: { x: number; y: number; k: number };
  /** Which way he faces when his speed doesn't say (v8 boss rooms: he hops back with his eyes on the boss). */
  face?: 1 | -1;
};
/** The way he faces: the pose's own word, else back only while he really runs back. */
export const heroFace = (h: Pick<HeroPose, 'vx' | 'face'>): 1 | -1 => h.face ?? (h.vx < -1 ? -1 : 1);
export type SlopKind = 'stumble' | 'scramble' | 'flail' | 'clipped' | 'recoil' | 'hanged' | 'hurt';

/** One attack the hero performs. The sim decides hits instantly; the renderer presents them with weight:
 *  wind-up before `contactAt`, impact (hitstop) at it, follow-through after. Victims die visually at contact. */
export type StrikeKind = 'cleave' | 'sweep' | 'uppercut' | 'thrust' | 'spin' | 'plunge' | 'aerial' | 'execute';
export type Strike = {
  id: number;
  kind: StrikeKind;
  /** Render clock seconds (sim t) when the wind-up starts, contact lands, and recovery ends. */
  startAt: number;
  contactAt: number;
  endAt: number;
  /** 1 light · 2 heavy · 3 huge; scales anticipation, hitstop, shake, knockback. */
  weight: 1 | 2 | 3;
  /** sim Enemy ids this swing connects with (dead ones get a death reaction, others a flinch). */
  victims: number[];
  soul?: 'Maw' | 'Blood' | 'Volt' | 'Siren';
  /** Optional hints from run/strikes.ts (Blade): the victims this swing kills (the rest flinch), where it connects
   *  (world units ahead of the hero's feet), the blade's travel at contact (radians, +x forward, +y up: where victims
   *  are thrown), how far the follow-through drags the hero forward, and its place in a combo string. */
  dead?: number[];
  reach?: number;
  dir?: number;
  lunge?: number;
  combo?: number;
  /** Rite (the Afterimage's iaido cut): every victim comes apart where it stands, heavies too (no launch). */
  sever?: boolean;
};

/** Presentation-only bodies the run places between sim foes so the blade connects about every 1.5 s: weak fodder
 *  that scurries or flies at the hero, and breakable props standing on platform tops. Never sim enemies: no score, no
 *  trainer effect, deterministic from the level seed and world x. */
export type FodderKind = 'rat' | 'crow' | 'imp' | 'doll' | 'beetle' | 'novice';
export type PropKind = 'urn' | 'candelabra' | 'crate' | 'reliquary' | 'skulls' | 'lantern' | 'pew' | 'gargoyle';

/** Where a sim enemy stands in the world this frame and how it is reacting. A placement with a NEGATIVE id and
 *  `fodder` or `prop` set is presentation-only (Run places it; Impact draws it and may give it a light strike;
 *  `kind` is then only a fallback look for drawers that ignore the new fields). */
export type FoeReaction = 'idle' | 'advance' | 'attack' | 'flinch' | 'launched' | 'dead';
export type FoePlace = {
  id: number;
  kind: Kind;
  x: number;
  y: number;
  solidId: number;
  facing: -1 | 1;
  reaction: FoeReaction;
  /** Seconds since the reaction began; launched/dead bodies carry their own ballistic state. */
  reactionS: number;
  vx?: number;
  vy?: number;
  spin?: number;
  /** Presentation-only fodder (negative id): what scurries or flies at the hero. */
  fodder?: FodderKind;
  /** Presentation-only breakable prop (negative id) standing on a platform top. */
  prop?: PropKind;
  /** v8 towers: the door it came in by (run x and floor), and when (render time). */
  door?: { x: number; y: number; at: number };
};

export type Camera = {
  /** World point at the centre of the play area (above the HUD inset). */
  x: number;
  y: number;
  /** Screen pixels per world unit. */
  zoom: number;
  /** Shake offset in screen px (already scaled by motionScale). */
  shakeX: number;
  shakeY: number;
  roll: number;
};

/** Camera ↔ Paint seam (v5b): how the run camera frames the world this frame, in stage art px (y down from the stage
 *  top) and world units. Paint composes its plates to it: the far city's foot on `horizonY`, so the city band shows in
 *  the open part of the screen instead of behind the level strip. Pure numbers from `framingOf` (run/camera.ts). */
export type Framing = {
  /** Art px per world unit (the stage's `u`). */
  u: number;
  /** World units visible across the stage, and down the play band. */
  worldW: number;
  worldH: number;
  /** Stage art-px y of the play band's top (under the timeline strip) and bottom (the deck's top). */
  bandTop: number;
  bandBottom: number;
  /** Stage art-px y where a grounded hero's feet rest with the camera settled (the floor line of a flat run). */
  groundY: number;
  /** Stage art-px y of the horizon Paint aims the far city's foot at: HORIZON_RISE units above `groundY`. */
  horizonY: number;
};

/** Everything the painters need for one frame of the run. Produced by run/director.ts each render frame. */
export type RunFrame = {
  t: number;
  level: Level;
  hero: HeroPose;
  strikes: readonly Strike[];
  foes: readonly FoePlace[];
  camera: Camera;
  /** 0..1 speed feel for speed lines/parallax blur. */
  speed: number;
  /** Hitstop: >0 while the presentation is frozen on an impact (seconds left). */
  freeze: number;
  /** The camera's framing at the road's own zoom (Paint's horizon and backdrop scale: a wider shot for a boss shows more
   *  street, but the city behind it neither moves nor changes size). */
  framing?: Framing;
  /** Extra magnification the final blit gives the world while the shot eases to a new zoom (1 or absent: none). The
   *  backdrop takes it back out. */
  pull?: number;
};

/** The pixel stage: the world is drawn into a low-resolution buffer and scaled up with nearest-neighbour;
 *  the HUD draws at full resolution on top. `px` = screen pixels per art pixel (2..4, a tunable). */
export type Stage = { w: number; h: number; px: number; insetBottom: number };

/** The fine sprite layer (v6, Hero re-sprite seam): hero, foes and fx draw at 1 CSS px per art px (2 device px on an
 *  iPad) instead of the stage's `px`, with the same camera, straight onto the full-resolution canvas after the stage
 *  (the level, fog, weather and foreground stay on the coarse grid behind them). `g` carries present's transform (1
 *  unit = 1 stage px, with its shake, roll and zoom punch): draw relative to it, never `setTransform`. Renderer-only. */
export type SpriteLayer = {
  g: CanvasRenderingContext2D;
  /** Fine art px per stage art px (the stage's `px`: one fine px is one CSS px). */
  k: number;
  /** Fine art px per world unit (k × the stage's `u`). */
  u: number;
  /** Layer size in fine px. */
  w: number;
  h: number;
  /** World → fine px. The origin is k × the stage's snapped origin, so whole fine px never crawl against the level. */
  toScreen(x: number, y: number): [number, number];
  /** Draw at world (x, y): the context is translated to the whole fine px there (feet at the origin, y down), and
   *  `draw` paints in fine art px (art built at `u`). `coarse`: in stage px instead, so stage-density art (built at
   *  the stage's u) keeps its look while its position snaps to the fine grid. Bodies more than `margin` world units
   *  (default 6) off the layer's sides are skipped. Smoothing is off. */
  drawSprite(x: number, y: number, draw: (g: CanvasRenderingContext2D) => void, opts?: { coarse?: boolean; margin?: number }): void;
};
