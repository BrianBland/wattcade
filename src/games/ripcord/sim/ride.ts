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
export const climb = (room: number) => finishRooms.includes(room) || room === 9;

// The road, enemy waves and the trainer share a clock. Only these sustained
// sections can request load. Quick jumps, combat RNG and rerolls never do.
type Pace = 'easy' | 'warm' | 'pace' | 'fight' | 'spin' | 'grind' | 'chase';
type Section = [start: number, pace: Pace, name: string];
const course: Section[][] = [
  [[0, 'easy', 'Wake the bells']],
  [
    [0, 'warm', 'Puppet march'],
    [36, 'pace', 'Roof run'],
  ],
  [
    [0, 'pace', 'The kennels'],
    [22, 'spin', 'Hound rush'],
    [50, 'warm', 'Underpass'],
  ],
  [
    [0, 'warm', 'Red market'],
    [37, 'pace', 'Gate climb'],
  ],
  [
    [0, 'fight', 'Shield wall'],
    [45, 'fight', 'Soul hunt'],
  ],
  [[0, 'easy', 'Bone ferry']],
  [
    [0, 'pace', 'Mirrors'],
    [20, 'spin', 'Twin blades'],
    [50, 'pace', 'Broken glass'],
  ],
  [
    [0, 'grind', 'Iron ascent'],
    [45, 'grind', 'Sealed relic'],
  ],
  [[0, 'easy', 'Procession']],
  [
    [0, 'chase', 'Pursuit'],
    [23, 'fight', 'Siege'],
    [50, 'pace', 'Cross the nave'],
  ],
  [
    [0, 'chase', 'Last chase'],
    [45, 'chase', 'Soul hunt'],
  ],
  [[0, 'easy', 'Daybreak']],
];
export function section(room: number, sec: number) {
  const rows = course[room];
  let i = 0;
  while (rows[i + 1] && sec + 1e-6 >= rows[i + 1][0]) i++;
  const [start, pace, name] = rows[i];
  const next = rows[i + 1] ?? course[room + 1]?.[0];
  return {
    start,
    pace,
    name,
    next: next?.[2],
    nextPace: next?.[1],
    left: Math.max(0, (rows[i + 1]?.[0] ?? 60) - sec),
    push: finishRooms.includes(room) && start === 45,
    hunt: finishRooms.includes(room) && rows[i + 1]?.[0] === 45,
  };
}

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
    const road = section(room, sec);
    const { push } = road;
    const kind = push ? 'push' : road.pace;
    const nextRpm = road.hunt
      ? room === 7 && !erg
        ? heavyPushRpm()
        : bands.push.cadence()
      : road.nextPace
        ? bands[road.nextPace].cadence()
        : null;
    const band = bands[kind],
      cue = push && room === 7 && !erg ? heavyPushRpm() : band.cadence();
    // The optional surge never forces the trainer up. Spin faster against the current load.
    const base = bands[road.pace];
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
      road,
      nextRpm,
      erg,
      rpm,
      on,
      fix,
      low,
      high,
      minW,
      maxW,
      moving,
      settling,
      sim,
      kind,
      hooks: { powerFtp, cadence: cue },
    };
  }
  return {
    tick,
    save() {
      if (level && !ctx.bike().connected.fake) ctx.save({ k });
    },
  };
}
