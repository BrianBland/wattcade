import type { GameContext } from '../../../contracts';
import { fastCadence } from '../../../core/feel';
import { priorK, canObserve, observeK, levelForTarget } from '../../../core/resistanceCal';

export const rooms = [
  'Bell yard',
  'Puppet march',
  'Kennel car',
  'Red market',
  'Shield line',
  'Bone ferry',
  'Mirror hall',
  'Bell foundry',
  'Procession',
  'Archbishop',
  'Last chase',
  'Daybreak',
];
export const duration = rooms.length * 60;
export const finishRooms = [4, 7, 10];
export const effort = [
  'easy',
  'warm',
  'pace',
  'warm',
  'fight',
  'easy',
  'spin',
  'grind',
  'easy',
  'fight',
  'chase',
  'easy',
] as const;
export const climb = (room: number) => finishRooms.includes(room) || room === 9;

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
  function tick(room: number, sec: number, t: number, dt: number) {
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
    const push = finishRooms.includes(room) && sec >= 45;
    const kind = push ? 'push' : effort[room];
    const band = bands[kind],
      cue = push && room === 7 && !erg ? heavyPushRpm() : band.cadence();
    // The optional surge never forces the trainer up. Spin faster against the current load.
    const base = bands[effort[room]];
    const load = base.power();
    const powerFtp = erg
      ? Math.max(60 / ctx.profile.ftp, Math.min(ctx.profile.settings.ergCapFtpFraction, load * scale))
      : band.power() * scale;
    const easy = kind === 'easy';
    const low = cue - allowance(),
      high = kind === 'grind' || easy ? cue + allowance() : null;
    const moving = rpm >= minRpm() && bike.raw.lastPacketAgeS < staleS();
    const watts = Math.round(powerFtp * ctx.profile.ftp);
    const minW = Math.round(watts * floor()),
      maxW = Math.round(watts * cap());
    const shownRpm = Math.round(rpm),
      shownPower = Math.round(bike.power3s);
    const fix = !moving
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
    if (kind !== previous) {
      goodAt = -10;
      previous = kind;
    }
    if (!fix) goodAt = t;
    const on = moving && t - goodAt <= lag();
    const settling = (push ? sec - 45 : sec) < grace();
    if (dt > 0) {
      const id = 'ripcord';
      if (erg) ctx.resistance.set({ id, mode: 'erg', ftpFraction: load });
      else if (sim) ctx.resistance.set({ id, mode: 'sim', gradePct: easy ? 0 : gears() });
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
    return { rpm, on, fix, low, high, minW, maxW, moving, settling, sim, kind, hooks: { powerFtp, cadence: cue } };
  }
  return {
    tick,
    save() {
      if (level && !ctx.bike().connected.fake) ctx.save({ k });
    },
  };
}
