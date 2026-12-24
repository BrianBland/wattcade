// ===== Basics =====
export type Seconds = number; export type Watts = number; export type Rpm = number; export type Bpm = number;
export const FIXED_DT: Seconds = 1 / 30;

export interface Clock { now(): Seconds; timeScale: number; }

// ===== Profiles & progression =====
export type ZoneSource = 'auto' | 'power' | 'hr'; // auto = HR if connected & fresh (<5s), else power
export type UnitSystem = 'imperial' | 'metric';
export type AimMode = 'auto' | 'rotate' | 'axes' | 'buttons';
export interface ProfileSettings {
  debugStats?: boolean; // per-player opt-in for diagnostic stats across the app; absent means off
  liveUpdates?: boolean; // per-player opt-in: follow new versions of games pushed to main and apply them mid-ride (src/live); absent means off
  reducedMotion?: boolean; // per-player motion comfort: soften camera shake, impact flashes, and aggressive transitions across games
  units?: UnitSystem;      // absent on older profiles: imperial
  difficulty: number;      // 0.5..1.5, default 1.0
  zoneSource: ZoneSource;
  aimMode: AimMode;        // default 'rotate' (paddles) with auto-aim fallback when paddles idle
  paddleDeadzone: number;  // 0..100, default 15
  maxGradePct: number;     // safety cap, default 12
  ergCapFtpFraction: number; // default 1.5
  /** Game id -> controls signature the rider last saw on the full controls card (shell-owned; absent = never seen). */
  controlsSeen?: Record<string, string>;
  /** In-game tips from the shell's Coach (src/shell/coach): 'fewer' = only cues that cost the run now (priority 3). Absent = 'on'. */
  tips?: TipsLevel;
  /** Coach memory, keyed `<gameId>/<cueId>` (shell-owned; absent = nothing shown or learned yet). */
  coach?: Record<string, CoachRecord>;
}
export type TipsLevel = 'on' | 'fewer' | 'off';
/** How often a rider has seen a Coach cue and done the right thing (mastered at 3 learned); `last` = epoch ms. */
export interface CoachRecord { shown: number; learned: number; last: number }
export interface Profile {
  id: string; name: string; color: string;           // color = hex, used for the player avatar in all games
  ftp: Watts; maxHr: Bpm; weightKg: number;
  xp: number; level: number; achievements: string[];
  lifetime: { kj: number; seconds: number; sessions: number; sprints: number };
  gameData: Record<string, unknown>;                  // per-game persistent saves, keyed by game id
  lastPlayed: Record<string, number>;                 // game id -> epoch ms
  settings: ProfileSettings;
  createdAt: number;
  /** Lifetime/best counters for achievements, keyed `<scope>.<name>` (progression-owned; absent on old profiles). */
  counters?: Record<string, number>;
  /** Local calendar days ridden (days since 1970-01-01 in local time), sorted, recent ones only (progression-owned). */
  rideDays?: number[];
  /**
   * Cosmetics (see src/cosmetics): `loadout` = equipped item id per slot (missing = the slot's default);
   * `picks` = level → the item chosen at that level's reward pick. Ownership follows the current catalog's level, achievement and pick rules; `rotation` versions reward-choice migration.
   */
  cosmetics?: { loadout?: Record<string, string>; picks?: Record<string, string>; rotation?: number };
  /** Best mean power per standard duration, from every real ride in any game (progression-owned; absent until the first one). Read it with `powerCurve()` in `src/progression/powerProfile.ts`. */
  power?: PowerProfile;
}

/** One best effort: mean watts over a duration, when (epoch ms) and in which game. */
export interface PowerEffort { w: Watts; at: number; gameId: string }
/**
 * The rider's power profile, shared by every game. Keys of `bests` are durations in seconds (`POWER_DURATIONS`).
 * `recent` holds the efforts that can still be the best of a recent window: oldest first, each higher than every later
 * one (a newer, higher effort removes the older ones). `lastRideAt` is the time "recent" is measured from, so sims that
 * read it stay deterministic.
 */
export interface PowerProfile {
  v: 1;
  bests: Record<string, { allTime: PowerEffort; recent: PowerEffort[] }>;
  rides: number;
  lastRideAt: number;
}

/**
 * An achievement. Two shapes:
 * - a **goal** on a number: `value(profile)` (derived from the profile) or `count` (accumulated into
 *   `profile.counters[count.key]` from each ride: `sum` adds, `max` keeps the best, `bits` ORs flags and counts the set bits). Unlocks at `>= goal`; the shell
 *   shows a progress bar. Achievements sharing a `count.key` must share `of` and `agg` (tiers).
 * - a one-ride **feat**: `check(profile, record, earned)` with the profile already updated for this ride
 *   (lifetime, lastPlayed, counters, rideDays); `earned` = ids unlocked earlier in this same award.
 */
export interface AchievementDef {
  id: string; name: string; desc: string; bonusXp: number;
  /** Hidden ("???") until unlocked. */
  secret?: boolean;
  goal?: number; unit?: string;
  value?(p: Readonly<Profile>): number;
  count?: { key: string; of(r: Readonly<SessionRecord>, p: Readonly<Profile>): number; agg?: 'sum' | 'max' | 'bits' };
  check?(p: Readonly<Profile>, r: Readonly<SessionRecord>, earned: readonly string[]): boolean;
}

// ===== Bike state =====
export type TrainerMode = 'sim' | 'erg' | 'resistance' | 'none';
export interface DeviceSample { power?: Watts; cadence?: Rpm; speedKph?: number; hr?: Bpm; resistanceLevel?: number; }
export interface BikeState {
  t: Seconds;
  connected: { trainer: boolean; hr: boolean; controller: boolean; fake: boolean };
  raw: { power: Watts; cadence: Rpm; speedKph: number; hr: Bpm | null; resistanceLevel: number | null; lastPacketAgeS: number };
  power3s: Watts; power10s: Watts; cadence3s: Rpm; hr5s: Bpm | null;
  crankRevs: number;         // cumulative, integrated from cadence (fractional)
  powerZone: 1|2|3|4|5|6|7;  // Coggan: <55,56-75,76-90,91-105,106-120,121-150,>150 %FTP (power3s)
  hrZone: 1|2|3|4|5 | null;  // %maxHr: <60,60-70,70-80,80-90,>=90
  effortZone: 1|2|3|4|5;     // per profile.zoneSource; power zones 6/7 clamp to 5
  ftpFraction: number;       // power3s / ftp
  sprinting: boolean;        // power3s >= sprintFtp × FTP for >= 2s
  /** FTP fraction (power3s) that counts as a sprint for this rider: personal from the power profile (`core.sprintProfile*`), else `core.sprintFtp` (1.2). Optional for hand-built test states. */
  sprintFtp?: number;
  sprintCount: number;
  kj: number; activeSeconds: number; // active = cadence > 20
  gear: number;              // virtual gear index, 1..11, neutral 6
  trainerMode: TrainerMode;  // mode of the last applied command
}

// ===== Input =====
export type Button = 'up'|'down'|'left'|'right'|'a'|'b'|'y'|'z'
  |'shiftUpL'|'shiftDnL'|'shiftUpR'|'shiftDnR'|'powerUpL'|'powerUpR'|'onOffL'|'onOffR';
export interface InputState {
  held: ReadonlySet<Button>;
  pressed: ReadonlySet<Button>;   // went down since previous sim tick
  released: ReadonlySet<Button>;
  paddleL: number; paddleR: number; // -1..1 after deadzone/invert
  paddleIdleS: number;              // seconds since either paddle was outside deadzone
  source: 'ride' | 'keyboard' | 'gamepad' | 'touch' | 'script';
}
export type SystemAction = 'pause' | 'toggleDebug' | 'panic';

// ===== Trainer =====
export type TrainerCommand =
  | { mode: 'sim'; gradePct: number; windMps?: number; crr?: number; cw?: number; virtualGear?: number }
  | { mode: 'erg'; watts: Watts }
  | { mode: 'resistance'; levelPct: number }  // 0..100 of supported range
  | { mode: 'none' };
export interface TrainerCapabilities { sim: boolean; erg: boolean; resistance: boolean; nativeShifting?: boolean; resistanceRange?: [number, number, number]; powerRange?: [number, number, number] }
export interface TrainerDevice {
  readonly kind: 'ftms' | 'fake';
  readonly capabilities: TrainerCapabilities;
  apply(cmd: TrainerCommand): Promise<{ ok: boolean; result?: number; detail?: string }>;
  onSample(cb: (s: DeviceSample) => void): () => void;
  onStatus(cb: (s: { connected: boolean; detail?: string }) => void): () => void;
  disconnect(): Promise<void>;
}
export interface HrDevice { onSample(cb: (s: DeviceSample) => void): () => void; onStatus(cb: (s: { connected: boolean }) => void): () => void; disconnect(): Promise<void>; }
export interface ControllerRawState { buttons: ReadonlySet<Button>; paddleL: number; paddleR: number } // paddles raw -100..100
export interface ControllerDevice {
  onState(cb: (s: ControllerRawState) => void): () => void;
  onStatus(cb: (s: { connected: boolean; firmware?: string; battery?: number; warning?: string }) => void): () => void;
  disconnect(): Promise<void>;
}

// ===== Resistance =====
export interface ResistanceEffect {
  id: string;                 // re-setting the same id replaces it
  mode: 'sim' | 'erg' | 'resistance';
  priority?: number;          // default 0; the mode of the highest-priority active effect wins
  gradePct?: number;          // sim: additive
  watts?: Watts;              // erg: absolute target
  ftpFraction?: number;       // erg: target = ftpFraction × FTP (used if watts absent)
  levelPct?: number;          // resistance: additive, 0..100
  ttl?: Seconds;              // auto-expire after ttl sim-seconds
}
export interface ResistanceController {
  set(effect: ResistanceEffect): void;
  clear(id: string): void;
  clearAll(): void;
  useVirtualGears(enabled: boolean, side?: 'L' | 'R'): void; // shifters change gear (only that hood's if `side` is given); applies in sim mode only
  /** Optional: the rider's live difficulty (0.5..1.5, changeable mid-ride from Pause). The mixer already scales every
   *  grade, ERG watt and resistance level by it, so a game judging watts against its own targets divides power by it. */
  difficulty?(): number;
}

// ===== Tuning =====
export interface Tuning {
  num(key: string, def: number, min: number, max: number, step?: number, help?: string): () => number;
  bool(key: string, def: boolean, help?: string): () => boolean;
  choice<T extends string>(key: string, def: T, options: readonly T[], help?: string): () => T;
}

// ===== Games =====
export type GameEvent = { type: string; data?: Record<string, number | string | boolean> };
export interface GameContext {
  clock: Clock;
  profile: Readonly<Profile>;
  bike(): Readonly<BikeState>;
  /** Available trainer modes; variant pickers can disable an unsupported craft before launch. */
  trainerCapabilities?(): Readonly<TrainerCapabilities> | null;
  input(): Readonly<InputState>;
  resistance: ResistanceController;
  tuning: Tuning;
  rng(): number;                                   // seeded, [0,1)
  emit(e: GameEvent): void;                        // → session log, achievements, sfx hook
  debug(key: string, value: number | string | boolean): void; // shown in debug overlay "game" section
  save(data: unknown): void;                       // persist into profile.gameData[gameId]
  load<T>(): T | undefined;
  /** Present when the game was started with music (GameModule.requires.media). */
  media?: MediaContext;
}
/** What a control does right now, for the shell's on-screen controller legend. */
export type ControlTarget = Button | 'dpad' | 'paddles' | 'shiftersL' | 'shiftersR';
/** Optional cooldown shown on the overlay key itself: fills bottom-to-top, greyed until ready, glows when ready. */
export interface ControlCooldown { fill: number; ready: boolean; tint?: string; flourish?: number }
/** A contextual controller status. Cooldowns appear automatically; other controls opt in explicitly. */
export interface ControlIndicator { label?: string; status?: string; fill?: number; ready?: boolean }
/** Optional semantic pointer commands for held actions. The HUD adds `pointer` and preserves the down-time quote/epoch through release or cancel. */
export interface ControlTouch { down: Record<string, unknown>; up?: Record<string, unknown>; cancel?: Record<string, unknown> }
export interface ControlHint {
  button: ControlTarget; label: string;
  /** Optional order within the same control family, e.g. left lane before right lane. */
  displayOrder?: number;
  /** Short on-screen button name; label remains the full help/accessibility description. */
  shortLabel?: string;
  active?: boolean; cooldown?: ControlCooldown; touch?: ControlTouch;
  indicator?: ControlIndicator | false;
}
/**
 * A zone band. `source: 'power'` = judged on min(5, powerZone): use it for any effort shorter than ~2 min,
 * because HR lags 30–60 s and can't follow a sprint. Default 'effort' = effortZone (HR-aware), for long holds.
 */
export interface ZoneTarget { min: 1|2|3|4|5; max: 1|2|3|4|5; label?: string; source?: 'power' | 'effort' }
/** A cadence band in rpm (cadence3s); `max` omitted = no upper limit. */
export interface CadenceTarget { min: Rpm; max?: Rpm; label?: string }
/** Optional per-tick HUD info the shell renders over every game (zone widget, gear chip, controller legend). */
export interface GameHud {
  targetZone?: ZoneTarget;         // zone band the game wants now
  targetCadence?: CadenceTarget;   // cadence band the game wants now (shown next to the rpm readout)
  controls?: ControlHint[];        // current button mapping; shown in the controller legend
  /** While a pre-game menu is open (`inMenu`): the gameplay mapping that follows it, for the controls card shown before the menu. */
  playControls?: ControlHint[];
  /** Primary touch buttons to show in the HUD when the controller legend is hidden; uses the same controls and cooldowns. */
  touchControls?: Button[];
  /** Keep a compact controller guide visible where there is no pregame controls popup. */
  persistentLegend?: boolean;
  gears?: boolean;                 // true if shifters change virtual gears in this game right now
  /** Teaching cues the sim detects (a repeated mistake, a stall). The shell's Coach shows at most one, rate-limited and remembered per rider. */
  cues?: CoachCue[];
}
/**
 * A teaching cue (src/shell/coach). The sim lists it in `hud().cues` while its condition holds and never decides
 * whether the rider sees it: the shell's Coach applies the budget (grace, gaps, cooldowns, mastery, hard efforts, the
 * rider's Tips setting). Show, don't tell: the shell pulses `show.button` / the zone rail and hands the cue to
 * `GameRenderer.coach` to draw in the world; `text` (8 words at most, naming no button letter) is a fallback caption
 * the Coach adds only once the cue has been ignored.
 */
export interface CoachCue {
  /** Stable lesson id, namespaced by game: 'td.weapon-match'. */
  id: string;
  kind: 'teach' | 'nudge' | 'praise';
  /** 3 = the mistake costs the run now (shown during the start grace and with Tips: fewer). */
  priority: 1 | 2 | 3;
  show?: { button?: ControlTarget; zone?: boolean; /** CSS colour for the pulse, e.g. the brood's. */ tint?: string; text?: string };
  /**
   * The rider just did the right thing. List the cue with `learned: true` for about a second after the action (the
   * Coach samples the HUD at ~10 Hz and counts each rising edge once); 3 learned retire the cue for good.
   */
  learned?: boolean;
}
/** Additional pause-menu action supplied by a game; the shell resumes after dispatching it. */
export interface GameMenuAction { id: string; label: string; action: unknown }
export interface GameSim {
  update(dt: Seconds): void;       // called with FIXED_DT
  hud?(): GameHud;                 // read by the shell each frame; keep it cheap and plain-data
  snapshot(): unknown;             // plain data view-model consumed by renderer and tests
  /** Optional: just `snapshot().hooks`, without building the rest. The fake rider's scripts read it every tick. */
  hooks?(): Readonly<Record<string, unknown>>;
  isOver(): boolean;
  /** Optional: true while the sim shows its own pre-game menu (camp, loadout). The shell runs the sim through it (trainer neutral) and says GO only after it ends. */
  inMenu?(): boolean;
  /** Extra pause actions available in the current game state. Never replaces the shell exit action. */
  menuActions?(): readonly GameMenuAction[];
  summary(): Record<string, number | string>;
  dispose?(): void;
  /** Optional: UI actions from the renderer (e.g. taps on a canvas menu); apply them on the next update(). */
  receive?(action: unknown): void;
  /**
   * Optional (live updates, src/live): at a natural break (between runs, waves, floors) return plain data a fresh sim
   * can carry on from via `createSim(ctx, { resume })`; null otherwise. Called after every update while a logic change
   * waits; the shell then disposes this sim and starts the new one. Everything else persistent goes through ctx.save.
   */
  checkpoint?(): unknown | null;
}
/** CSS px the shell's HUD covers on each edge of the (edge-to-edge) render surface. Draw backgrounds full-bleed; keep foreground UI and the play focus inside. */
/** Actual HUD bounds in CSS pixels relative to the render surface. */
export interface HudOcclusion { x: number; y: number; w: number; h: number }
export interface Insets {
  top: number; right: number; bottom: number; left: number;
  /** Optional occupied HUD rectangles. Renderers without shape support use the edge insets. */
  occlusions?: readonly HudOcclusion[];
}
export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
export interface GameRenderer {
  mount(container: HTMLElement, ctx: { profile: Readonly<Profile>; send?: (action: unknown) => void; insets?: Insets; musicFx?: (fx: MusicFx) => void; hudControls?: boolean }): void; // send -> GameSim.receive
  /** Called after mount and whenever the HUD size changes. */
  setInsets?(insets: Insets): void;
  /** Await after mount before advancing the simulation or countdown. */
  ready?(): Promise<void>;
  /** Optional: get everything the first frame of `snapshot` needs (scene built a piece per frame with
   *  `games/kit/sliced.ts`, shaders compiled with `games/kit/warmScene.ts`) without blocking the page for long, so the
   *  shell can load the game while the overworld keeps moving. Called after ready(), before the first render. */
  prepare?(snapshot: unknown): Promise<void>;
  /** frameFraction, when supplied, is the fixed-step accumulator remainder in ticks. */
  render(snapshot: unknown, bike: Readonly<BikeState>, input: Readonly<InputState>, frameFraction?: number): void;
  resize?(w: number, h: number): void;
  /** Optional: the ride just ended (quit or game over). Return seconds of the game's own recap to play before the
   *  rider rides back out to the overworld (capped at 15; A skips). The sim no longer steps, so animate on wall-clock time. */
  ending?(info: { over: boolean }): number | void;
  /** Optional: the Coach cue being shown now (null when it ends), so the game can point at it in the world. Draw only; never feed it back to the sim. */
  coach?(cue: CoachCue | null): void;
  unmount(): void;
}
export interface GameModule {
  id: string; title: string; blurb: string;
  tags: Array<'zone2' | 'sprint' | 'intervals' | 'erg'>;
  /** Optional: trainer features the game can't run without. The arcade blocks it when a connected trainer lacks them (the fake bike has all). */
  requires?: { erg?: boolean; media?: MediaNeed[] };
  createSim(ctx: GameContext, opts?: { seed?: number }): GameSim;
  loadRenderer(): Promise<GameRenderer>;           // must use dynamic import()
  /** Optional: version of the snapshot() shape the renderer reads (default 1). Bump it whenever a change to the
   *  snapshot would break an older renderer or a newer renderer drawing an older sim, so live updates (src/live) never pair them. */
  snapshotFormat?: number;
  /** Optional: where GameSim.checkpoint() lands, as a rider reads it ("in the Garage", "at the next wave"); live updates show it. */
  liveCheckpoint?: string;
  /** Optional: one short line for the arcade card from this rider's save (profile.gameData[id]), e.g. "Best floor 7". Pure. */
  progressLine?(save: unknown): string | null;
  /** Optional: animated banner art for the arcade card (Canvas 2D, ~16:7). `t` = seconds; `color` = rider colour. Keep it tiny. */
  drawCard?(g: CanvasRenderingContext2D, w: number, h: number, t: number, color: string): void;
  /** Optional: the game's signature colour (portal rim, entry chip). Default white. */
  accent?: string;
  /** Optional: how the overworld rider gets into (and back out of) this game. 'portal' (default) opens one on the road;
   *  'gate' is a start gate on the same road for games drawn in the overworld's own style, leaving with confetti. */
  entry?: 'portal' | 'gate';
  /** Optional: this game's achievements (ids are global and never change; see AchievementDef). Rides in other games never satisfy them unless `check`/`count` says so. */
  achievements?: AchievementDef[];
  /** Optional: how much shell chrome rides over the game (default: the full instrument bar). See GameChrome. */
  chrome?: GameChrome;
  /** Optional: a small preview of what this game makes of a queue (track profile, effort), drawn in the media picker. Pure Canvas 2D. */
  mediaPreview?(g: CanvasRenderingContext2D, w: number, h: number, timeline: MediaTimeline, profile: Readonly<Profile>): void;
}

/**
 * Shell chrome over a game. Without it the shell draws its full instrument bar.
 *
 * `hud: 'mark'` (new games: use this) is for a game whose own art shows every effort, live value next to target, in
 * both grade and ERG. The shell draws one plain pause mark in the game's colour and slant, a gear readout for a moment
 * after a shift, touch gear keys without a controller, and, with `sides`, steering by touching the sides of the screen.
 * No bar, no touch button rows, no status chips: the game draws charges itself and takes taps on its own art, menus
 * included. `insets.bottom` is only the device's safe area; `insets.occlusions` are the corner shapes to keep clear
 * (`games/kit/hudCorner.ts`). Riders can bring the bar back in Pause, so keep `hud()` complete and honor the insets.
 *
 * `hud: 'minimal'` keeps one corner Menu button (pause) styled by `menu`, plus any floating touch controls
 * (`hud().touchControls`), controller statuses and Coach captions, and reserves no bottom inset for a bar. The button
 * is not an inset: keep its corner (top-right by default, ~56 px square inside the safe area) clear.
 */
export type GameChrome = {
  hud: 'mark';
  mark: {
    /** CSS colors: the two bars, and the thin edge that keeps them readable over any background. */
    color: string; edge: string;
    /** Lean in degrees (negative leans right, like italics), corner radius in px, hard pixel edges. */
    slantDeg?: number; radius?: number; pixel?: boolean;
    /** CSS `font` shorthand for the gear readout. */
    font?: string;
    corner?: 'bottom-right' | 'top-right';
  };
  /** Without a controller, touching a side of the screen holds that side's button during play. With `edges` only the
   *  outer strips steer (for a game whose middle takes drags). A faint chevron at each edge says so. */
  sides?: { left: Button; right: Button; edges?: boolean };
} | {
  hud: 'minimal';
  menu?: {
    /** CSS colors: button face, text/icon, and the ink used for its outline and drop shadow. */
    background: string; color: string; ink?: string;
    /** CSS `font` shorthand for the label (a face the renderer already loads, with fallbacks). */
    font?: string;
    label?: string;
    /** Horizontal skew in degrees (a slanted sticker), and corner radius in px. */
    skewDeg?: number; radius?: number;
    corner?: 'top-right' | 'top-left';
  };
};

// ===== Media (music/video; see SPEC §5.6) =====
/** What a media source can do. Games list what they need in GameModule.requires.media. */
export interface MediaCaps {
  pcm: boolean;                     // decoded audio available → full analysis
  video: boolean;                   // has a picture
  pixels: boolean;                  // frames usable as a texture
  rate: 'free' | 'steps' | 'none';  // playback-rate control
  pitchShift: boolean;              // a rate change can bend pitch
  mix: boolean;                     // two decks can overlap (automix/crossfade)
}
export type MediaNeed = 'pcm' | 'video' | 'pixels' | 'rate' | 'pitchShift' | 'mix';
export type SectionKind = 'intro' | 'verse' | 'build' | 'drop' | 'break' | 'outro';
export interface MediaSection { t0: Seconds; t1: Seconds; kind: SectionKind; energy: number /* 0..1 within the song */ }
/** A detected hit. band 0 = low (< 150 Hz), 1 = mid, 2 = high (> 2 kHz); s = strength 0..1. */
export interface MediaOnset { t: Seconds; band: 0 | 1 | 2; s: number }
export interface MediaSongSpan {
  t0: Seconds; t1: Seconds;         // program time this song owns
  id: string; title: string; artist: string; bpm: number; key: string; palette: string[];
  credit?: { text: string; url: string };  // attribution (e.g. Creative Commons catalogue)
}
/**
 * One clock for a whole queue (songs mixed or back to back). Everything is in program seconds.
 * Curves are sampled at `hz` (10) and normalised 0..1. Games read only this.
 */
/** An analysed span of program time (rolling sources only) with separate 0..1 confidence in its rhythm (beat grid) and structure (sections/phrases). */
export interface MediaCoverage { t0: Seconds; t1: Seconds; rhythm: number; structure: number }
export interface MediaTimeline {
  durationS: Seconds; hz: number;
  intensity: number[];              // overall energy
  bands: [number[], number[], number[]]; // low / mid / high energy
  beats: Seconds[]; downbeats: Seconds[]; phrases: Seconds[];
  onsets: MediaOnset[]; sections: MediaSection[]; songs: MediaSongSpan[];
  confidence: 'full' | 'metadata';
  /** Rolling sources mutate this object; consumer clears updateFromS after applying the earliest pending revision. */
  revision?: number; updateFromS?: Seconds;
  /** Rolling sources: analysed spans in program time. Absent = the whole timeline is fully analysed. Time not covered is unanalysed (estimates). */
  coverage?: MediaCoverage[];
  /** Rolling sources: revisions never change events, sections or curves before this time (playhead + 3 s floor, and every announced cue). Absent = nothing will change. */
  frozenUntilS?: Seconds;
}
/** Effects a music game's renderer may put on the playing music (present in mount ctx only when music is playing). Reset on exit. */
export interface MusicFx {
  /** 0..1: muffle, sputter and crunch the music (a failing signal). */ degrade: number;
  /** Low / mid / high band levels 0..1 (1 = full; 0 = that band drops out). Absent = all full. */
  bands?: readonly [number, number, number];
}
export interface MediaContext {
  timeline: MediaTimeline;
  /** Program position. Advances with the sim clock once the music is running (not during a pre-game menu). */
  positionS(): Seconds;
  /** True once the program has started (after any pre-game menu). */
  started(): boolean;
  /** Register a cue the game has shown the rider (`t` = program time of the event it targets). Later revisions never move or remove events at or before it. Absent when the timeline can't change. */
  announce?(id: string, t: Seconds): void;
}

// ===== Sessions =====
export interface SessionSample { t: Seconds; power: Watts; cadence: Rpm; hr: Bpm | null; grade: number | null; mode: TrainerMode }
export interface SessionRecord {
  id: string; profileId: string; gameId: string; startedAt: number; durationS: number;
  samples: SessionSample[];                         // 1 Hz (kept for future FIT export)
  events: Array<{ t: Seconds } & GameEvent>;
  stats: { avgPower: number; maxPower: number; kj: number; avgHr: number | null; zoneSeconds: number[]; sprints: number };
  gameSummary: Record<string, number | string>;
}
