import type { GameContext } from '../../../contracts';
import { fastCadence } from '../../../core/feel';
import { priorK, canObserve, observeK, levelForTarget } from '../../../core/resistanceCal';
import type { CourseAt, Cue, Pace, Segment, SurgeKind } from './types';

// Bands keep today's tunable names (easyFtp, paceFtp, fightFtp…). Until W1-A adds the new
// archetypes, every course pace borrows the nearest band.
type Band = 'easy' | 'warm' | 'pace' | 'fight' | 'spin' | 'grind' | 'chase';
const band: Record<Pace, Band> = {
  easy: 'easy',
  warm: 'warm',
  tempo: 'pace',
  threshold: 'fight',
  vo2on: 'fight',
  vo2off: 'easy',
  sprint: 'spin',
  float: 'easy',
  grind: 'grind',
  spin: 'spin',
  over: 'fight',
  under: 'chase',
  ramp: 'pace',
  pyramid: 'spin',
};

/** Today's road view of a course position: the current section and the change after it. */
export function section(at: CourseAt) {
  const { stage, sec, seg, next } = at;
  return {
    start: seg.at,
    pace: band[seg.pace],
    name: seg.label,
    next: next?.seg.label,
    nextPace: next && band[next.seg.pace],
    left: Math.max(0, seg.at + seg.len - sec),
    push: !!seg.surge,
    hunt: next?.stage === stage && !!next.seg.surge,
  };
}
/** The shared `Cue` plus the road view the renderer reads. `push` marks a surge segment (the
 * optional finish push against the current load); `kind` is always the segment's pace. */
export type RideCue = Cue & { road: ReturnType<typeof section>; seg: Segment; push: boolean; surge?: SurgeKind };

export function ride(ctx: GameContext) {
  const num = ctx.tuning.num.bind(ctx.tuning);
  const target = (name: string, ftp: number, rpm: number) => ({
    power: num(name + 'Ftp', ftp, 0.4, 1.5, 0.01),
    cadence: num(name + 'Rpm', rpm, 55, 115, 1),
  });
  const bands = {
    easy: target('easy', 0.52, 75),
    warm: target('warm', 0.63, 81),
    pace: target('pace', 0.74, 86),
    fight: target('fight', 0.94, 87),
    spin: target('spin', 0.78, 96),
    grind: target('grind', 0.96, 73),
    chase: target('chase', 0.89, 85),
    push: target('push', 1.15, 101),
  };
  const heavyPushRpm = num('heavyPushRpm', 87, 76, 105, 1),
    staleS = num('staleS', 3, 1, 5, 0.1);
  const allowance = num('rpmTolerance', 8, 3, 18, 1),
    floor = num('powerFloor', 0.9, 0.7, 1, 0.01);
  const cap = num('easyCeiling', 1.23, 1, 1.5, 0.01),
    minRpm = num('movingRpm', 25, 10, 50, 1);
  const climbFactor = num('climbFactor', 1.7, 1, 3, 0.1);
  const gears = num('grade', 2, 0, 5, 0.1),
    lag = num('packetGraceS', 0.75, 0, 1.5, 0.05);
  const grace = num('settleS', 2.5, 1, 4, 0.1);
  let k = ctx.load<{ k: number }>()?.k || priorK(),
    rpm = 0,
    goodAt = -10,
    level = 0,
    steady = 0;
  let previous = '',
    gearMode = false;
  function tick(at: CourseAt, t: number, dt: number): RideCue {
    const sec = at.sec;
    const caps = ctx.trainerCapabilities?.();
    const erg = !!caps?.erg && !caps.resistance;
    const sim = !!caps?.sim && !caps.erg && !caps.resistance;
    if (sim !== gearMode) {
      gearMode = sim;
      ctx.resistance.useVirtualGears(sim);
    }
    const bike = ctx.bike(),
      scale = ctx.resistance.difficulty?.() ?? 1;
    rpm = fastCadence(rpm, bike.raw.cadence, dt);
    const road = section(at);
    const heavy = !erg && at.seg.surge === 'seal';
    const { push } = road;
    const kind: Pace = at.seg.pace;
    const key = push ? 'push' : road.pace;
    const nextRpm = road.hunt
      ? !erg && at.next?.seg.surge === 'seal'
        ? heavyPushRpm()
        : bands.push.cadence()
      : road.nextPace
        ? bands[road.nextPace].cadence()
        : null;
    const wanted = bands[key],
      cue = push && heavy ? heavyPushRpm() : wanted.cadence();
    // The optional surge never forces the trainer up. Spin faster against the current load.
    const base = bands[road.pace];
    const load = base.power();
    const powerFtp = erg
      ? Math.max(60 / ctx.profile.ftp, Math.min(ctx.profile.settings.ergCapFtpFraction, load * scale))
      : wanted.power() * scale;
    const easy = key === 'easy';
    const low = cue - allowance(),
      high = key === 'grind' || easy ? cue + allowance() : null;
    const moving = rpm >= minRpm() && bike.raw.lastPacketAgeS < staleS();
    const watts = Math.round(powerFtp * ctx.profile.ftp);
    const minW = Math.round(watts * floor()),
      maxW = Math.round(watts * cap());
    const shownRpm = Math.round(rpm),
      shownPower = Math.round(bike.power3s);
    const fix: Cue['fix'] = !moving
      ? 'Pedal'
      : high && shownRpm > high
        ? 'Slow spin'
        : shownRpm < low
          ? 'Spin up'
          : easy && shownPower > maxW
            ? 'Ease off'
            : !easy && shownPower < minW
              ? 'Push'
              : '';
    if (key !== previous) {
      goodAt = -10;
      previous = key;
    }
    if (!fix) goodAt = t;
    const on = moving && t - goodAt <= lag();
    const settling = sec - road.start < grace();
    if (dt > 0) {
      const id = 'ripcord';
      if (erg) ctx.resistance.set({ id, mode: 'erg', ftpFraction: load });
      else if (sim)
        ctx.resistance.set({
          id,
          mode: 'sim',
          gradePct: easy ? 0 : gears() * load ** 2 * (road.pace === 'grind' ? climbFactor() : 1),
        });
      else {
        if (
          !push &&
          !bike.connected.fake &&
          bike.trainerMode === 'resistance' &&
          moving &&
          canObserve(level, bike.cadence3s, bike.ftpFraction / scale, steady)
        )
          k = observeK(k, priorK(), level, bike.cadence3s, bike.ftpFraction / scale, dt);
        const goal = levelForTarget(load, base.cadence(), k);
        if (Math.abs(level - goal) >= 2) {
          level = goal;
          steady = 0;
        } else steady += dt;
        ctx.resistance.set({ id, mode: 'resistance', levelPct: level });
      }
    }
    return {
      kind,
      on,
      fix,
      rpm,
      low,
      high,
      minW,
      maxW,
      moving,
      settling,
      erg,
      sim,
      nextRpm,
      hooks: { powerFtp, cadence: cue },
      road,
      seg: at.seg,
      push,
      surge: at.seg.surge,
    };
  }
  return {
    tick,
    save() {
      if (level && !ctx.bike().connected.fake) ctx.save({ k });
    },
  };
}
