import type { ControlHint, GameContext, GameEvent, GameHud, GameSim } from '../../../contracts';
import { bountiesFor, bountyAt, type Bounty } from './bounties';
import { BOUNTY_ICHOR, DEPTH_PAY, DEPTHS, FINISH_ICHOR, forgeItem, ichorOf, patrons, stall, stallOffer, type ForgeItem, type Spoil } from './forge';
import { createSim as createRide, type Checkpoint, type RideOpts } from './game';
import { sockets } from './build';
import { awards, beginRide, codexTomes, forge, grant, isTomeId, readMeta, sight, unlockList, type MetaSave, type Spoils } from './meta';
import type { Soul } from './types';

// The pre-ride lobby and the meta layer around one ride (game.ts). `inMenu()` is true only here,
// before the first pedal stroke of the ride; once the ride starts it never returns.
// Headless runs that pass simOpts.minutes (or a resume) skip the lobby.

type Minutes = 20 | 32 | 45;
type Ride = ReturnType<typeof createRide>;
type RideMeta = { rideId: number; minutes: Minutes; patron: Soul | null; depth: number; firstRide: boolean };
/** What `checkpoint()` hands to the next sim: the lobby (start fresh) or a ride at a district boundary. */
export type Resume = { lobby: true } | { meta: RideMeta; ride: Checkpoint };
type Opts = Omit<RideOpts, 'resume' | 'forge'> & { autopilot?: unknown; resume?: Resume };

const LENGTHS: Minutes[] = [20, 32, 45];
/** The lobby's rows, top to bottom. A new rider sees only the ride; each of the others appears with its first choice. */
export type Row = 'ride' | 'patron' | 'depth' | 'forge';
export type BountyView = Bounty & { at: number };
type Stalled = ForgeItem & { afford: boolean };

export type LobbyView = {
  phase: 'lobby';
  t: number;
  rows: Row[];
  row: Row;
  lengths: Minutes[];
  choice: number;
  /** Sim time of the last change, and of the last purchase. */
  rang: number;
  bought: number;
  patrons: { soul: Soul | null; name: string; rule: string }[];
  patron: number;
  /** The Depth picked, the deepest open, and the rules it adds (newest last). */
  depth: number;
  depths: number;
  rules: string[];
  stall: Stalled[];
  /** The piece of the Forge under the cursor. */
  piece: number;
  ichor: number;
  bounties: BountyView[];
  start: number; // 0..1 spin-to-start meter
  firstRide: boolean;
  rides: number;
  bestDistrict: number;
  bossesSlain: number;
  scars: string[];
  best: MetaSave['best'];
  /** Tomes in the persistent codex (read in earlier rides). */
  codex: number;
};
/** The meta layer's part of a ride's snapshot: this ride's bounties, what it has bled and what the Forge makes next. */
export type RunView = { bounties: BountyView[]; spoils: Spoils; ichor: number; depth: number; opened: boolean; peak: number; record: boolean; next: Stalled | null };

export function createRipcord(ctx: GameContext, opts?: Opts): GameSim {
  const num = ctx.tuning.num.bind(ctx.tuning);
  const useLobby = num('lobby', 1, 0, 1, 1, 'Pre-ride lobby with the 20/32/45 bells (0 = straight into 20 minutes)');
  const startS = num('lobbyStartS', 10, 2, 20, 0.5, 'Lobby: seconds of spinning that start the ride');
  const startRpm = num('lobbyStartRpm', 50, 20, 90, 1, 'Lobby: cadence that fills the start meter');
  const paddle = num('paddle', 0.6, 0.3, 0.9, 0.05);

  let meta: MetaSave = readMeta(ctx.load());
  let rideMeta: RideMeta | null = null;
  let bounties: Bounty[] = [],
    /** His records and the Depths open when he set out. */
    before = { best: meta.best, depth: meta.depth };
  const persist = (next: MetaSave) => {
    if (next === meta) return;
    meta = next;
    ctx.save(meta);
  };
  const award = (key: string, rule: (m: MetaSave) => MetaSave) => {
    const had = meta;
    if (rideMeta) persist(grant(meta, rideMeta.rideId, key, rule));
    return meta !== had;
  };
  const bleed = (key: string, spoil: Spoil, n: number) => award(key, awards.ichor(spoil, n * (1 + DEPTH_PAY * rideMeta!.depth)));

  // The ride sees one merged save: ride.ts keeps its `{ k }` calibration inside the meta record.
  const rideCtx: GameContext = Object.create(ctx);
  rideCtx.load = <T>() => meta as T;
  rideCtx.save = (data: unknown) => {
    const k = (data as { k?: number } | null)?.k;
    if (typeof k === 'number' && k > 0) persist({ ...meta, k });
  };
  rideCtx.emit = (e: GameEvent) => {
    ctx.emit(e);
    const paid = ichorOf(e.type, e.data, () => Math.round(ride?.snapshot().t ?? 0));
    if (paid && rideMeta) bleed(paid.key, paid.spoil, paid.n);
    if (e.type === 'ripcord-boss') award('slain:archbishop', awards.slain('archbishop', rideMeta?.depth ?? 0));
    else if (e.type === 'ripcord-escaped') award('escaped:archbishop', awards.escaped('archbishop'));
    else if (e.type === 'ripcord-codex' && typeof e.data?.ids === 'string') persist(sight(meta, e.data.ids.split(','))); // read tomes (v4)
  };

  let ride: Ride | null = null;
  let sinceSight = 0;
  function start(minutes: Minutes, patron: Soul | null, depth: number, firstRide: boolean, resume?: { meta: RideMeta; ride: Checkpoint }) {
    if (resume) rideMeta = resume.meta;
    else {
      before = { best: meta.best, depth: meta.depth };
      persist(beginRide(meta, minutes, patron, depth));
      rideMeta = { rideId: meta.ride!.id, minutes, patron, depth, firstRide };
    }
    const m = rideMeta;
    bounties = bountiesFor(m.rideId, m.minutes);
    const { resume: _r, ...rest } = opts ?? {};
    // (a headless ride that skips the lobby has every card, no perks and no Forge)
    const kept = opts?.minutes ? {} : { forged: meta.forged, forge: { stall: () => stallOffer(meta.forged, meta.ichor), buy } };
    ride = createRide(rideCtx, { ...rest, minutes: m.minutes, patron: m.patron, depth: m.depth, firstRide: m.firstRide, unlocks: opts?.minutes ? (opts.unlocks ?? []) : unlockList(meta), ...kept, resume: resume?.ride });
  }
  function buy(id: string) {
    const had = meta;
    persist(forge(meta, id));
    return meta !== had;
  }

  // ---------- lobby ----------
  const open = patrons(meta.forged);
  let choice = Math.max(0, LENGTHS.indexOf(meta.lastMinutes as Minutes)),
    patron = meta.lastPatron ? open.indexOf(meta.lastPatron) + 1 : 0,
    depth = meta.lastDepth,
    row: Row = 'ride',
    piece = 0,
    t = 0,
    spin = 0,
    rang = -10,
    bought = -10,
    armed = false,
    tap: unknown;
  const firstRide = meta.rides === 0;

  const resume = opts?.resume;
  const given = opts?.minutes;
  if (resume && 'meta' in resume) start(resume.meta.minutes, resume.meta.patron ?? null, resume.meta.depth ?? 0, resume.meta.firstRide, resume);
  else if (given || !useLobby()) start(given ?? 20, opts?.patron ?? null, opts?.depth ?? 0, !!opts?.firstRide);

  const choices = () => [null, ...patrons(meta.forged)];
  function rows(): Row[] {
    const on: Row[] = ['ride'];
    if (choices().length > 1) on.push('patron');
    if (meta.depth) on.push('depth');
    if (meta.rides && stall(meta.forged).length) on.push('forge');
    return on;
  }
  const clamp = (n: number, top: number) => Math.max(0, Math.min(top, n));
  /** Move a row's choice to `to`. */
  function pick(r: Row, to: number) {
    const was = [choice, patron, depth, piece].join();
    if (r === 'ride') choice = clamp(to, LENGTHS.length - 1);
    else if (r === 'patron') patron = (to + choices().length) % choices().length;
    else if (r === 'depth') depth = clamp(to, meta.depth);
    else piece = clamp(to, stall(meta.forged).length - 1);
    row = r;
    if (was !== [choice, patron, depth, piece].join()) rang = t;
  }
  const at = () => ({ ride: choice, patron, depth, forge: piece })[row];
  function strike(i: number) {
    const item = stall(meta.forged)[i];
    if (!item || !buy(item.id)) return;
    bought = t;
    piece = clamp(piece, stall(meta.forged).length - 1);
    if (!rows().includes(row)) row = 'ride';
  }
  function lobby(dt: number) {
    t += dt;
    const { pressed, paddleL, paddleR } = ctx.input();
    const l = armed && Math.abs(paddleL) > paddle(),
      r = armed && Math.abs(paddleR) > paddle();
    if (l || r) armed = false;
    if (Math.max(Math.abs(paddleL), Math.abs(paddleR)) < paddle() / 2) armed = true;
    const action = (typeof tap === 'object' && tap ? tap : {}) as { row?: Row; to?: number; start?: boolean };
    tap = undefined;
    const on = rows(),
      k = on.indexOf(row);
    if (pressed.has('up')) row = on[clamp(k - 1, on.length - 1)];
    if (pressed.has('down')) row = on[clamp(k + 1, on.length - 1)];
    if (pressed.has('left') || l) pick(row, at() - 1);
    if (pressed.has('right') || r) pick(row, at() + 1);
    if (action.row && on.includes(action.row) && typeof action.to === 'number') {
      // (a tap on a piece of the Forge buys it once it is under the cursor)
      if (action.row === 'forge' && row === 'forge' && piece === action.to) strike(piece);
      else pick(action.row, action.to);
    }
    const cadence = ctx.bike().raw.cadence;
    spin = cadence >= startRpm() ? spin + dt : Math.max(0, spin - dt * 0.5);
    if (pressed.has('a') && row === 'forge') strike(piece);
    else if (pressed.has('a') || spin >= startS() || action.start) start(LENGTHS[choice], choices()[patron] ?? null, depth, firstRide);
  }
  const priced = (i: ForgeItem): Stalled => ({ ...i, afford: meta.ichor >= i.price });
  function lobbyView(): LobbyView {
    return {
      phase: 'lobby',
      t,
      rows: rows(),
      row,
      lengths: LENGTHS,
      choice,
      rang,
      bought,
      patrons: choices().map((soul) => {
        const item = soul && forgeItem('patron:' + soul);
        return { soul, name: item ? item.name : 'No patron', rule: item ? item.short : 'Every soul on your reels' };
      }),
      patron,
      depth,
      depths: meta.depth,
      rules: DEPTHS.slice(depth ? 1 : 0, depth + 1).map((d) => d.rule),
      stall: stall(meta.forged).map(priced),
      piece,
      ichor: Math.floor(meta.ichor),
      bounties: bountiesFor(meta.rides + 1, LENGTHS[choice]).map((b) => ({ ...b, at: 0 })),
      start: Math.min(1, spin / startS()),
      firstRide,
      rides: meta.rides,
      bestDistrict: meta.bestDistrict,
      bossesSlain: meta.bossesSlain,
      scars: meta.scars,
      best: meta.best,
      codex: codexTomes(meta).length,
    };
  }
  const playControls: ControlHint[] = [
    ...sockets.map(({ face }) => ({ button: face, label: 'Reroll a soul', active: true })),
    { button: 'paddles', label: 'L • Ease the load / R • Rite', active: true },
  ];

  // ---------- meta from the ride ----------
  let judged = bounties.map(() => 0),
    peak = 0;
  function watch(dt: number) {
    const r = ride!;
    sinceSight += dt;
    if (sinceSight < 1 && !r.isOver()) return;
    sinceSight = 0;
    const s = r.snapshot(),
      sum = r.summary();
    // Tomes enter the codex only once read (the `ripcord-codex` event), not when offered.
    if (s.offer && s.offer.kind !== 'forge') persist(sight(meta, s.offer.options.map((c) => c.id).filter((id) => id !== 'leave' && !isTomeId(id))));
    award('district:' + (s.stage.district + 1), awards.district(s.stage.district + 1));
    peak = Math.max(peak, Math.round(s.v8.power * 10));
    judged = bounties.map((b) => bountyAt(b, sum));
    bounties.forEach((b, i) => {
      if (judged[i] >= b.need && bleed('bounty:' + b.key, 'bounties', BOUNTY_ICHOR)) r.notice('Bounty paid • ' + b.text);
    });
    if (!r.isOver()) return;
    bleed('ride', 'ride', FINISH_ICHOR);
    award('finished', awards.finished());
    award('best', awards.best(peak, Number(sum.score)));
  }
  function runView(): RunView {
    const next = stall(meta.forged)[0];
    return {
      bounties: bounties.map((b, i) => ({ ...b, at: judged[i] ?? 0 })),
      spoils: meta.ride?.spoils ?? {},
      ichor: Math.floor(meta.ichor),
      depth: rideMeta!.depth,
      opened: meta.depth > before.depth,
      peak,
      record: before.best.power > 0 && peak > before.best.power,
      next: next ? priced(next) : null,
    };
  }

  return {
    update(dt) {
      if (!ride) return lobby(dt);
      ride.update(dt);
      watch(dt);
    },
    inMenu: () => !ride,
    snapshot: () => (ride ? { ...ride.snapshot(), run: runView() } : lobbyView()),
    hooks: () => (ride ? ride.hooks() : {}),
    isOver: () => !!ride && ride.isOver(),
    receive(action) {
      if (ride) ride.receive(action);
      else tap = action;
    },
    hud(): GameHud {
      if (ride) return ride.hud();
      const many = rows().length > 1;
      return {
        controls: [
          { button: 'left', label: 'Previous', active: true },
          { button: 'right', label: 'Next', active: true },
          ...(many ? [{ button: 'up' as const, label: 'Row up', active: true }, { button: 'down' as const, label: 'Row down', active: true }] : []),
          row === 'forge'
            ? { button: 'a', label: 'Forge it', active: !!stall(meta.forged)[piece] && meta.ichor >= stall(meta.forged)[piece].price }
            : { button: 'a', label: 'Start (or spin)', active: true },
        ],
        playControls,
        touchControls: [],
      };
    },
    summary: () =>
      ride
        ? { ...ride.summary(), ...(rideMeta ? { minutes: rideMeta.minutes, depth: rideMeta.depth } : {}), bounties: bounties.filter((b, i) => (judged[i] ?? 0) >= b.need).length + '/' + bounties.length, ichor: Math.round(Object.values(meta.ride?.spoils ?? {}).reduce((a, b) => a + (b ?? 0), 0)) }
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
