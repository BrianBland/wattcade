import type { ControlHint, GameContext, GameEvent, GameHud, GameSim } from '../../../contracts';
import { createSim as createRide, type Checkpoint, type RideOpts } from './game';
import { buildCourse } from './course';
import { sockets } from './build';
import {
  awards,
  beginRide,
  codexTomes,
  grant,
  isTomeId,
  readMeta,
  readyOaths,
  sight,
  unlockList,
  type MetaSave,
  type OathId,
} from './meta';

// The pre-ride lobby and the meta layer around one ride (game.ts). `inMenu()` is true only here,
// before the first pedal stroke of the ride; once the ride starts it never returns.
// Headless runs that pass simOpts.minutes (or a resume) skip the lobby.

type Minutes = 12 | 20 | 32 | 45;
type Ride = ReturnType<typeof createRide>;
export type RideMeta = { rideId: number; minutes: Minutes; oath: OathId; firstRide: boolean; scars: string[] };
/** What `checkpoint()` hands to the next sim: the lobby (start fresh) or a ride at a district boundary. */
export type Resume = { lobby: true } | { meta: RideMeta; ride: Checkpoint };
type Opts = Omit<RideOpts, 'resume'> & { autopilot?: unknown; resume?: Resume };

/** Ride lengths the course can build today. W1-A adds 20/32/45; until then the lobby offers 12. */
export function lengths(): Minutes[] {
  const built = ([20, 32, 45] as const).filter((minutes) => {
    try {
      buildCourse({ minutes, rng: () => 0.5, unlocks: [] });
      return true;
    } catch {
      return false;
    }
  });
  return built.length ? [...built] : [12];
}

export type LobbyView = {
  phase: 'lobby';
  t: number;
  lengths: Minutes[];
  choice: number;
  rang: number; // sim time the chosen bell was last rung
  oaths: Array<{ id: OathId; name: string; rule: string }>;
  oath: number;
  start: number; // 0..1 spin-to-start meter
  firstRide: boolean;
  rides: number;
  bestDistrict: number;
  bossesSlain: number;
  scars: string[];
  /** Tomes in the persistent codex (read in earlier rides). */
  codex: number;
};

export function createRipcord(ctx: GameContext, opts?: Opts): GameSim {
  const num = ctx.tuning.num.bind(ctx.tuning);
  const useLobby = num('lobby', 1, 0, 1, 1, 'Pre-ride lobby with the 20/32/45 bells (0 = straight into 12 minutes)');
  const startS = num('lobbyStartS', 10, 2, 20, 0.5, 'Lobby: seconds of spinning that start the ride');
  const startRpm = num('lobbyStartRpm', 50, 20, 90, 1, 'Lobby: cadence that fills the start meter');
  const paddle = num('paddle', 0.6, 0.3, 0.9, 0.05);

  let meta: MetaSave = readMeta(ctx.load());
  let rideMeta: RideMeta | null = null;
  const persist = (next: MetaSave) => {
    if (next === meta) return;
    meta = next;
    ctx.save(meta);
  };
  const award = (key: string, rule: (m: MetaSave) => MetaSave) => {
    if (rideMeta) persist(grant(meta, rideMeta.rideId, key, rule));
  };

  // The ride sees one merged save: ride.ts keeps its `{ k }` calibration inside the meta record.
  const rideCtx: GameContext = Object.create(ctx);
  rideCtx.load = <T>() => meta as T;
  rideCtx.save = (data: unknown) => {
    const k = (data as { k?: number } | null)?.k;
    if (typeof k === 'number' && k > 0) persist({ ...meta, k });
  };
  rideCtx.emit = (e: GameEvent) => {
    ctx.emit(e);
    if (e.type === 'ripcord-boss') award('slain:archbishop', awards.slain('archbishop'));
    else if (e.type === 'ripcord-escaped') award('escaped:archbishop', awards.escaped('archbishop'));
    else if (e.type === 'ripcord-mutation' && typeof e.data?.mod === 'string') persist(sight(meta, [e.data.mod]));
    else if (e.type === 'ripcord-codex' && typeof e.data?.ids === 'string') persist(sight(meta, e.data.ids.split(','))); // read tomes (v4)
  };

  let ride: Ride | null = null;
  let sinceSight = 0;
  function start(minutes: Minutes, oath: OathId, firstRide: boolean, resume?: { meta: RideMeta; ride: Checkpoint }) {
    if (resume) rideMeta = resume.meta;
    else {
      const scars = [...meta.scars];
      persist(beginRide(meta, minutes, oath));
      rideMeta = { rideId: meta.ride!.id, minutes, oath, firstRide, scars };
    }
    const m = rideMeta;
    const { resume: _r, ...rest } = opts ?? {};
    ride = createRide(rideCtx, {
      ...rest,
      minutes: m.minutes,
      oath: m.oath,
      firstRide: m.firstRide,
      scars: m.scars,
      unlocks: unlockList(meta, m.oath),
      resume: resume?.ride,
    });
  }

  // ---------- lobby ----------
  const offered = lengths();
  const ready = readyOaths(meta);
  let choice = Math.max(0, offered.indexOf(meta.lastMinutes as Minutes));
  if (!offered.includes(meta.lastMinutes as Minutes)) choice = Math.max(0, offered.indexOf(32));
  if (!offered.includes(32) && !offered.includes(meta.lastMinutes as Minutes)) choice = Math.floor(offered.length / 2);
  let oath = Math.max(0, ready.findIndex((o) => o.id === meta.lastOath));
  let t = 0,
    spin = 0,
    rang = -10,
    armed = false,
    tap: unknown;
  const firstRide = meta.rides === 0;

  const resume = opts?.resume;
  const given = opts?.minutes;
  if (resume && 'meta' in resume) start(resume.meta.minutes, resume.meta.oath, resume.meta.firstRide, resume);
  else if (given || !useLobby()) start(given ?? 12, opts?.oath ?? 'none', !!opts?.firstRide);

  function ring(next: number) {
    const i = Math.max(0, Math.min(offered.length - 1, next));
    if (i !== choice) rang = t;
    choice = i;
  }
  function lobby(dt: number) {
    t += dt;
    const { pressed, paddleL, paddleR } = ctx.input();
    const l = armed && Math.abs(paddleL) > paddle(),
      r = armed && Math.abs(paddleR) > paddle();
    if (l || r) armed = false;
    if (Math.max(Math.abs(paddleL), Math.abs(paddleR)) < paddle() / 2) armed = true;
    const action = tap as { bell?: number; oath?: boolean; start?: boolean } | string | undefined;
    tap = undefined;
    if (pressed.has('left') || l) ring(choice - 1);
    if (pressed.has('right') || r) ring(choice + 1);
    if (typeof action === 'object' && action?.bell !== undefined) ring(action.bell);
    if (ready.length > 1 && (pressed.has('up') || (typeof action === 'object' && action?.oath))) oath = (oath + 1) % ready.length;
    if (ready.length > 1 && pressed.has('down')) oath = (oath + ready.length - 1) % ready.length;
    const cadence = ctx.bike().raw.cadence;
    spin = cadence >= startRpm() ? spin + dt : Math.max(0, spin - dt * 0.5);
    if (pressed.has('a') || spin >= startS() || (typeof action === 'object' && action?.start))
      start(offered[choice], ready[oath]?.id ?? 'none', firstRide);
  }
  function lobbyView(): LobbyView {
    return {
      phase: 'lobby',
      t,
      lengths: offered,
      choice,
      rang,
      oaths: ready.map(({ id, name, rule }) => ({ id, name, rule })),
      oath,
      start: Math.min(1, spin / startS()),
      firstRide,
      rides: meta.rides,
      bestDistrict: meta.bestDistrict,
      bossesSlain: meta.bossesSlain,
      scars: meta.scars,
      codex: codexTomes(meta).length,
    };
  }
  const playControls: ControlHint[] = [
    ...sockets.map(({ face }) => ({ button: face, label: 'Reroll a soul', active: true })),
    { button: 'paddles', label: 'L • Place capture / R • Sacrifice', active: true },
  ];

  // ---------- meta from the ride ----------
  function watch(dt: number) {
    const r = ride!;
    sinceSight += dt;
    if (sinceSight < 1 && !r.isOver()) return;
    sinceSight = 0;
    const s = r.snapshot();
    // Tomes enter the codex only once read (the `ripcord-codex` event), not when offered.
    if (s.offer) persist(sight(meta, s.offer.options.map((c) => c.id).filter((id) => id !== 'leave' && !isTomeId(id))));
    award('district:' + (s.stage.district + 1), awards.district(s.stage.district + 1));
    if (r.isOver()) award('finished', awards.finished());
  }

  return {
    update(dt) {
      if (!ride) return lobby(dt);
      ride.update(dt);
      watch(dt);
    },
    inMenu: () => !ride,
    snapshot: () => (ride ? ride.snapshot() : lobbyView()),
    hooks: () => (ride ? ride.hooks() : {}),
    isOver: () => !!ride && ride.isOver(),
    receive(action) {
      if (ride) ride.receive(action);
      else tap = action;
    },
    hud(): GameHud {
      if (ride) return ride.hud();
      return {
        controls: [
          { button: 'left', label: 'Pick ' + (offered[choice - 1] ?? offered[0]) + ' min', active: choice > 0 },
          { button: 'right', label: 'Pick ' + (offered[choice + 1] ?? offered.at(-1)) + ' min', active: choice < offered.length - 1 },
          ...(ready.length > 1 ? [{ button: 'up' as const, label: 'Change oath', active: true }] : []),
          { button: 'a', label: 'Start (or spin)', active: true },
        ],
        playControls,
        touchControls: [],
      };
    },
    summary: () =>
      ride
        ? { ...ride.summary(), ...(rideMeta && rideMeta.minutes !== 12 ? { minutes: rideMeta.minutes } : {}) }
        : { score: 0, kills: 0 },
    checkpoint(): Resume | null {
      if (!ride) return { lobby: true };
      const c = ride.checkpoint();
      return c && rideMeta ? { meta: rideMeta, ride: c } : null;
    },
    dispose() {
      ride?.dispose();
      if (!ride) ctx.resistance.clear('ripcord');
    },
  };
}
