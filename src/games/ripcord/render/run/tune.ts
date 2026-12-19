// RIPCORD v3 run presentation constants (owner: Run). Pure numbers in one place so the feel can be tuned
// without hunting through the planner. World units: 1 u = hero height, +y up.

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

/** Gravity (u/s²). Every air move uses it; dives and double jumps are impulses, never a second gravity. */
export const GRAV = 34;
/** Strongest single jump take-off (u/s): apex ≈ 2.1 u. */
export const JUMP_V = 12;
/** Double-jump impulse (u/s): ≈ +1.6 u. */
export const DOUBLE_V = 10.5;
/** Running take-off speed range (u/s) the planner may use for a jump. */
export const JUMP_VX_MIN = 5;
export const JUMP_VX_MAX = 13.5;
/** Wall-run: initial climb speed and the wall's own deceleration. */
export const WALL_V = 10.5;
export const WALL_G = 17;

/** Hero collision: half width and height of the body box (feet at y). */
export const HALF = 0.2;
export const BODY = 0.88;
/** Height under a beam a slide fits through. */
export const SLIDE_H = 0.5;

/** Sim velocity (screens/s) → hero speed (u/s) is ×U; easy paces flow lighter, work blocks go wild. */
export const SPEED_MIN = 0; // the hero idles when the rider stops
/** Seconds of planned motion kept ahead of the clock. */
export const HORIZON = 1.4;
/** Longest flat run (s) the planner allows before a flourish, by intensity: easy → work. */
export const MAX_RUN_EASY = 1.6;
export const MAX_RUN_WORK = 0.55;

/** Camera: world units of play-area height at rest; big leaps zoom out by WIDE_STEPS art pixels per unit. */
export const VIEW_H = 8.5;
export const WIDE_STEPS = 2;
/** Look-ahead seconds of speed (u) and its cap. */
export const LOOK_S = 0.42;
export const LOOK_MAX = 6;
/** Screen pixels per art pixel of the low-resolution pixel stage. */
export const PX = 3;

/** Blade reach (u) in front of the hero's feet at contact. */
export const REACH = 1.15;
