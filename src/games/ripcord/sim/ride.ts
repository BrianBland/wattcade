import type { GameContext } from '../../../contracts';
import { fastCadence } from '../../../core/feel';
import { priorK, canObserve, observeK, levelForTarget } from '../../../core/resistanceCal';
import { PACES, PUSH, PYRAMID_STEPS, RAMP_TO, RECOVERY, TRANSIENT } from './archetypes';
import type { CourseAt, Cue, Pace, Segment, Stage, SurgeKind } from './types';

/** The road view of a course position: the current segment and the change after it. */
export function section(at: CourseAt) {
  const { stage, sec, seg, next } = at;
  return {
    start: seg.at,
    pace: seg.pace,
    name: seg.label,
    next: next?.seg.label,
    nextPace: next?.seg.pace,
    left: Math.max(0, seg.at + seg.len - sec),
    push: !!seg.surge,
    hunt: next?.stage === stage && !!next.seg.surge,
  };
}
/** The shared `Cue` plus the road view the renderer reads. `push` marks a surge segment (the
 * optional finish push against the current load); `kind` is always the segment's pace. */
export type RideCue = Cue & {
  road: ReturnType<typeof section>;
  seg: Segment;
  push: boolean;
  surge?: SurgeKind;
  /** v8 (sim/v8.ts): the plan's trainer load (×FTP, difficulty applied, unstrained) and the Strain sent on top. */
  plan?: { loadFtp: number; watts: number; strain: number };
};
/** v8 Strain on top of the plan (sim/v8.ts): a fraction of the plan's load and the notches it carries (SIM felt grade). */
export type StrainIn = { strain: number; notches: number };

export function ride(ctx: GameContext) {
  const num = ctx.tuning.num.bind(ctx.tuning);
  const target = (name: string, ftp: number, rpm: number) => ({
    power: num(name + 'Ftp', ftp, 0.4, 1.5, 0.01),
    cadence: num(name + 'Rpm', rpm, 55, 115, 1),
  });
  const bands = Object.fromEntries(
    Object.entries(PACES).map(([pace, b]) => [pace, target(b.name, b.ftp, b.rpm)]),
  ) as Record<Pace, ReturnType<typeof target>>;
  const push = target(PUSH.name, PUSH.ftp, PUSH.rpm);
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
  // Interval archetypes. ERG holds the stage's watts, so its riders get a cadence lift instead of
  // extra load, and a sprint go keeps the float's watts and is judged on rpm alone.
  const rampTo = num('rampToFtp', RAMP_TO, 0.8, 1.2, 0.01),
    rampLift = num('rampErgLiftRpm', 15, 0, 20, 1);
  const vo2Lift = num('vo2ErgLiftRpm', 8, 0, 15, 1),
    overLift = num('overErgLiftRpm', 6, 0, 12, 1);
  const step = num('pyramidStepRpm', 10, 4, 14, 1),
    choir = num('choirBandRpm', 4, 2, 8, 1);
  const sprintCap = num('sprintCapFtp', 1.4, 1, 1.8, 0.01),
    sprintGrade = num('sprintGrade', 0.5, 0, 2, 0.1);
  // ERG makes the watts, so a surge is all cadence: a tighter floor keeps it a real lift.
  const ergPush = num('ergPushToleranceRpm', 4, 2, 8, 1);
  const ergStep = num('ergStepS', 8, 0, 15, 0.5, 'ERG: low power is not off cue this long into a segment (the trainer is still stepping up)');
  const notchGrade = num('v8NotchGrade', 0.4, 0, 1.5, 0.05, 'v8: SIM grade % added per notch of Strain, so it is felt');
  let k = ctx.load<{ k: number }>()?.k || priorK(),
    rpm = 0,
    goodAt = -10,
    level = 0,
    steady = 0;
  let previous = '',
    gearMode = false;
  /** The last trainer command's inputs, so an ease later in the same tick can resend it (v8). */
  let sent: { load: number; levelRpm: number; easy: boolean; kind: Pace; erg: boolean; sim: boolean; strain: number; notches: number } | null = null;

  /** What a segment asks for at `segSec`: the trainer's load, the cue's watts and rpm, and the
   * rpm the resistance level is set for. A surge asks for more against the same load. */
  function aim(stage: Stage, seg: Segment, segSec: number, erg: boolean, sprintFtp?: number) {
    const pace = seg.pace,
      band = bands[pace];
    const u = Math.min(1, Math.max(0, segSec / seg.len));
    let load = band.power(),
      rpm = band.cadence();
    const levelRpm = rpm;
    if (pace === 'ramp') load = Math.round((load + (rampTo() - load) * u) * 50) / 50;
    if (pace === 'pyramid') rpm += step() * (PYRAMID_STEPS[stage.segments.indexOf(seg)] ?? 0);
    let power = load;
    if (pace === 'sprint') {
      power = Math.min(sprintCap(), sprintFtp ?? load);
      load = erg ? bands.float.power() : power;
    }
    if (erg)
      rpm += pace === 'vo2on' ? vo2Lift() : pace === 'over' ? overLift() : pace === 'ramp' ? Math.round(rampLift() * (u - 1 / 3)) : 0;
    if (seg.surge) {
      rpm = !erg && seg.surge === 'seal' ? heavyPushRpm() : push.cadence();
      power = push.power();
    }
    return { load, power, rpm, levelRpm };
  }

  /** One trainer command. Strain (v8) multiplies the plan's load; with none, the plan exactly as before. */
  function send(
    c: NonNullable<typeof sent>,
    bike: ReturnType<GameContext['bike']>,
    scale: number,
    push: boolean,
    moving: boolean,
    easing = false,
  ) {
    const id = 'ripcord';
    const { kind, easy } = c;
    const load = c.strain > 0 ? c.load * (1 + c.strain) : c.load;
    if (c.erg) ctx.resistance.set({ id, mode: 'erg', ftpFraction: load });
    else if (c.sim)
      ctx.resistance.set({
        id,
        mode: 'sim',
        gradePct:
          (easy ? 0 : gears() * load ** 2 * (kind === 'grind' ? climbFactor() : kind === 'sprint' ? sprintGrade() : 1)) +
          (c.notches > 0 ? notchGrade() * c.notches : 0),
      });
    else {
      // Calibration never learns while Strain is on: the level no longer matches the plan's watts.
      if (
        !easing &&
        !(c.strain > 0) &&
        !push &&
        !TRANSIENT.has(kind) &&
        !bike.connected.fake &&
        bike.trainerMode === 'resistance' &&
        moving &&
        canObserve(level, bike.cadence3s, bike.ftpFraction / scale, steady)
      )
        k = observeK(k, priorK(), level, bike.cadence3s, bike.ftpFraction / scale, dt0);
      // The plan's level always evolves exactly as it would without Strain (a two-level deadband), so whenever
      // Strain is off the command is the plan's own. Strain rides on top as its own level; an ease lands at once.
      if (!easing) {
        const want = levelForTarget(c.load, c.levelRpm, k);
        if (Math.abs(level - want) >= 2) {
          level = want;
          steady = 0;
        } else steady += dt0;
      }
      if (c.strain > 0) {
        const want = levelForTarget(load, c.levelRpm, k);
        if (strainLevel < 0 || Math.abs(strainLevel - want) >= 2 || want < strainLevel) strainLevel = want;
      } else strainLevel = -1;
      ctx.resistance.set({ id, mode: 'resistance', levelPct: strainLevel >= 0 ? strainLevel : level });
    }
  }
  let dt0 = 0,
    /** v8: the strained resistance level (-1 without Strain). */
    strainLevel = -1;

  function tick(at: CourseAt, t: number, dt: number, extra?: StrainIn): RideCue {
    dt0 = dt;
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
    const { push } = road;
    const kind: Pace = at.seg.pace;
    const goal = aim(at.stage, at.seg, at.segSec, erg, bike.sprintFtp);
    const next = at.next;
    const nextRpm = next ? aim(next.stage, next.seg, 0, erg, bike.sprintFtp).rpm : null;
    const cue = goal.rpm,
      load = goal.load;
    const powerFtp = erg
      ? Math.max(60 / ctx.profile.ftp, Math.min(ctx.profile.settings.ergCapFtpFraction, load * scale))
      : goal.power * scale;
    // Recovery is judged against a ceiling. Grind, the censer and the choir also cap the cadence.
    const easy = !push && RECOVERY.has(kind);
    const tight = !push && at.stage.piece === 'choir';
    const low = cue - (tight ? choir() : erg && push ? ergPush() : allowance()),
      high = tight
        ? cue + choir()
        : easy || (!push && (kind === 'grind' || kind === 'pyramid'))
          ? cue + allowance()
          : null;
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
            : !easy && shownPower < minW && !(erg && sec - road.start < ergStep())
              ? 'Push'
              : '';
    // A new ask restarts the on-cue clock (the settle grace covers the switch).
    const key = push ? 'push' : kind === 'pyramid' ? kind + cue : kind;
    if (key !== previous) {
      goodAt = -10;
      previous = key;
    }
    if (!fix) goodAt = t;
    const on = moving && t - goodAt <= lag();
    const settling = sec - road.start < grace();
    if (dt > 0) {
      const strain = extra && extra.strain > 0 ? extra.strain : 0;
      sent = { load, levelRpm: goal.levelRpm, easy, kind, erg, sim, strain, notches: strain > 0 ? extra!.notches : 0 };
      send(sent, bike, scale, push, moving);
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
      ...(extra ? { plan: { loadFtp: erg ? Math.min(ctx.profile.settings.ergCapFtpFraction, load * scale) : load * scale, watts, strain: sent?.strain ?? 0 } } : {}),
    };
  }
  return {
    tick,
    /** v8: the plan's trainer load (×FTP, difficulty applied) at a course position. */
    planLoad(at: CourseAt) {
      const caps = ctx.trainerCapabilities?.();
      const erg = !!caps?.erg && !caps.resistance;
      return aim(at.stage, at.seg, at.segSec, erg, ctx.bike().sprintFtp).load * (ctx.resistance.difficulty?.() ?? 1);
    },
    /** v8: an ease later in the tick (a hot socket pressed, Slack) resends the command at the lower Strain at once. */
    ease(strain: number, notches: number) {
      if (!sent || !(strain < sent.strain)) return;
      sent = { ...sent, strain: Math.max(0, strain), notches: strain > 0 ? notches : 0 };
      const bike = ctx.bike();
      send(sent, bike, ctx.resistance.difficulty?.() ?? 1, false, true, true);
    },
    save() {
      if (level && !ctx.bike().connected.fake) ctx.save({ k });
    },
  };
}
