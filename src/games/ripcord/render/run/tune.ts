// RIPCORD v3 run presentation constants (owner: Run). Pure numbers in one place so the feel can be tuned
// without hunting through the planner. World units: 1 u = hero height, +y up.

/** A room's width (u), and the height between tiers: one jump climbs a tier, walls and double jumps climb two. */
export const CHUNK = 28;
export const TIER = 1.8;
/** World units per sim screen of travel. Foes spawn 1.045 screens ahead, so this keeps them off-screen. */
export const U = 19;
/** The sim hero stands at x 0.09 screens (combat.ts HERO_X). */
export const SIM_HERO_X = 0.09;
/** Screen fraction the drawn hero stands for (the 2D overlays' HERO): 1.9 u ahead of the sim hero, so kills land
 *  in front of the blade and the old fraction-space effects line up with the world. */
export const HERO_Q = 0.19;
/** World x of a sim screen fraction `q` at `travel`. Foes stand still in the world; only the camera scrolls. */
export const worldX = (travel: number, q: number) => (travel + q) * U;
/** Where the sim says the drawn hero is (u). */
export const nominalX = (travel: number) => worldX(travel, HERO_Q);

/** Vertical scale of every arc (v5b): gravity and the take-off impulses both × LIFT, so each leap rises LIFT× higher
 *  in the same air time (the wider camera has the room; no more float). */
export const LIFT = 1.3;
/** Gravity (u/s²). Every air move uses it; dives and double jumps are impulses, never a second gravity. Heavy, so
 *  arcs rise fast and drop fast (34 read as drifting, iter3 #8); the impulses keep the same apex heights. */
export const GRAV = 46 * LIFT;
/** Strongest single jump take-off (u/s): apex ≈ 2.1 × LIFT u in 0.3 s. */
export const JUMP_V = 13.9 * LIFT;
/** Double-jump impulse (u/s): ≈ +1.6 × LIFT u. */
export const DOUBLE_V = 12.2 * LIFT;
/** Running take-off speed range (u/s) the planner may use for a jump. */
export const JUMP_VX_MIN = 5;
export const JUMP_VX_MAX = 13.5;
/** Wall-run: initial climb speed and the wall's own deceleration. */
export const WALL_V = 10.5 * LIFT;
export const WALL_G = 17 * LIFT;

/** The drawn hero is this many world units tall (v4: 1.25× the old 1 u, and the camera 1.2× closer, so he reads
 *  1.5× bigger than v3-iter4 at 2–3 m). Foes, props and the level keep their sizes: he out-scales the rank and file.
 *  His body box, the blade's reach and every rig coordinate scale with it (`bladeReach`). */
export const HERO_DRAW = 1.25;
/** Art px per hero height for a stage at `u` art px per world unit (whole, so his baked sprites blit 1:1). */
export const heroU = (u: number) => Math.round(u * HERO_DRAW);
/** The painted hero's rim light (render/rig/heroMj.ts), in fine px (CSS px; ×2 device px at dpr 2):
 *  a band on his lit edge in the district's key colour with a white-hot core, a faint light line just outside the lit
 *  silhouette and a dark ink line outside the shadow side (so he holds against neon and sky as well as a dark city). */
export const HERO_RIM = {
  /** Overall opacity of the rim bands (0..1). */
  strength: 1,
  /** Width of the tinted band and of its white-hot core. */
  band: 2,
  core: 1,
  /** How far the core leans from the district colour to white (0 = the tint, 1 = white). */
  hot: 0.6,
  /** The tinted band's share of the district colour against his own paint (0..1). */
  tint: 0.8,
  /** Opacity of the 1 px light line outside his lit edge, and of the dark line outside his shadow side. */
  glow: 0.6,
  ink: 0.55,
};
/** Hero collision: half width and height of the body box (feet at y). These stay at the v3 sizes although he is drawn
 *  HERO_DRAW tall: the level's clearances were built for them, and a wider box (0.22) or a taller one (0.92) costs
 *  long airs and watchdog hauls on the procession and foundry seeds. The drawn hood may graze a slide beam. */
export const HALF = 0.2;
export const BODY = 0.88;
/** Height under a beam a slide fits through. */
export const SLIDE_H = 0.5;

/** Sim velocity (screens/s) → hero speed (u/s) is ×U; easy paces flow lighter, work blocks go wild. */
export const SPEED_MIN = 0; // the hero idles when the rider stops
/** Seconds of planned motion kept ahead of the clock. */
export const HORIZON = 1.4;
/** Longest flat run (s) the planner allows before a flourish, by intensity: easy → work. */
export const MAX_RUN_EASY = 3.2;
export const MAX_RUN_WORK = 0.85;

/** Camera (v5b, zoomed out): world units of play-area height at rest, at least VIEW_W units of width (portrait),
 *  and a zoom-out of up to WIDE_STEPS art pixels per unit when a leap cannot be framed otherwise. VIEW_H 7.5 puts the
 *  1.25 u hero at 1/6 of the band and shows ~14 u across a 1180×820 landscape (v4: 4.5 → 8.4 u, the hero a third of
 *  the screen, mostly sky and haze). At px 2 that is u ≈ 41 art px per unit, the hero ≈ 52 art px. WIDE_STEPS 0: a
 *  step buys ~2 % more view but rebakes every chunk and sprite at the new u (90–160 ms hitches headless); the framing
 *  aims instead. */
export const VIEW_H = 7.5;
export const VIEW_W = 11.5;
export const WIDE_STEPS = 0;
/** v8's lean HUD (layout.leanLayout): the world has the whole screen, so the shot leans in a little and still shows
 *  more: about 10 u of height on a landscape iPad (7.5 before), with the road low and the skyline over it. */
export const LEAN = { viewH: 8, viewW: 10.8, focus: 0.7 } as const;
/** Camera ↔ Paint seam (v5b): the far city's horizon sits this many units above a grounded hero's feet at rest, so the
 *  city band shows above the level's dark strip (the play band core is 2.1 u over platform tops). See `framingOf`. */
export const HORIZON_RISE = 2.4;
/** Seconds ahead the camera frames the hero's plan. */
export const LOOK_S = 0.5;
/** A boss stands this far (u) past the hero's sim position, beyond its half width: close enough that the hero
 *  fights at its feet and both fit the frame (the sim's 0.81 screen fraction would be 12 u off, past the edge). */
export const BOSS_GAP = 2.4;
/** Screen pixels per art pixel of the low-resolution pixel stage. v5b: 3 → 2, so the stage holds 1.5× the art pixels:
 *  sprites keep their pixel counts and draw 2/3 the size, pixels are finer (closer to the MJ plates' 1–2 px look). */
export const PX = 2;

/** Blade reach (u) in front of the hero's feet at contact. */
export const REACH = 1.15 * HERO_DRAW;
/** A planned swing's reach in world units: Blade's `Strike.reach` is in hero heights (the rig draws it × HERO_DRAW). */
export const bladeReach = (st: { reach?: number }, fallback = 1.4) => (st.reach ?? fallback) * HERO_DRAW;

/** Presentation-only fodder and breakables (run/fodder.ts) on the run (Impact's foeFodder.ts draws the `fodder`/`prop`
 *  looks and deaths, planStrikes gives them light swings); tests can still set it per director. */
export const FODDER = true;
/** The reel tease (Deck's deciding reel crawling): the world's speed and the camera's push on the hero, at full
 *  motion (both × motionScale). */
export const TEASE_SLOW = 0.6;
export const TEASE_PUSH = 0.06;
