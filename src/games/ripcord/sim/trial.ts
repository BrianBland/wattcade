import type { GameContext } from '../../../contracts';
import type { ride } from './ride';
import type { Hand, Soul } from './wheel';

type Cue = ReturnType<ReturnType<typeof ride>['tick']>;
export type Trial = {
  soul: Soul;
  start: number;
  end: number;
  low: number;
  high: number | null;
  watts: number;
  strength: number;
  progress: number;
  required: number;
  won: boolean;
};

// Every opportunity fits inside a steady road section. The next change of load is
// announced separately. Let the rider steer the preview, then lock the wager at the bell.
export function trials(ctx: GameContext) {
  const num = ctx.tuning.num.bind(ctx.tuning);
  const sprint = num('stormLiftRpm', 10, 6, 15, 1);
  const steady = num('bellWindowRpm', 3, 2, 5, 1);
  const wolf = num('wolfLiftRpm', 5, 3, 9, 1);
  const blood = num('bloodPower', 1.05, 1, 1.12, 0.01);
  const cap = num('bonusMaxRpm', 108, 98, 120, 1);
  const hold = num('bonusHoldS', 6, 4, 7, 0.25);
  const stake = num('bonusPerRankS', 0.5, 0, 0.75, 0.25);
  const grace = num('bonusSettleS', 2, 1, 3, 0.25);
  let trial: Trial | null = null;
  return {
    update(room: number, sec: number, hand: Hand, cue: Cue, dt: number) {
      const start = [2, 6, 9].includes(room) ? 30 : [4, 10].includes(room) ? 14 : 0;
      if (!start || sec < start - 7 || sec >= start + 12) {
        trial = null;
        return null;
      }
      if (!trial || (sec < start && (trial.soul !== hand.lead || trial.strength !== hand.strength))) {
        const soul = hand.lead;
        const erg = cue.erg;
        const rpm = cue.hooks.cadence;
        const low =
          soul === 'Bell'
            ? rpm - steady()
            : soul === 'Blood' && !erg
              ? cue.low
              : Math.min(cap(), rpm + (soul === 'Storm' ? sprint() : wolf()));
        const high = soul === 'Bell' ? rpm + steady() : soul === 'Wolf' ? low + steady() * 2 : null;

        trial = {
          soul,
          strength: hand.strength,
          start,
          end: start + 12,
          low,
          high,
          watts: cue.minW,
          required: hold() + stake() * (hand.strength - 1),
          progress: 0,
          won: false,
        };
      }
      trial.watts =
        trial.soul === 'Blood' && !cue.erg ? Math.round(cue.hooks.powerFtp * ctx.profile.ftp * blood()) : cue.minW;
      if (trial.won || sec < trial.start + grace()) return null;
      const rpm = Math.round(cue.rpm);
      if (
        cue.moving &&
        rpm >= trial.low &&
        (!trial.high || rpm <= trial.high) &&
        Math.round(ctx.bike().power3s) >= trial.watts
      ) {
        trial.progress = Math.min(1, trial.progress + dt / trial.required);
        if (trial.progress >= 1) {
          trial.won = true;
          return trial;
        }
      }
      return null;
    },
    get current() {
      return trial;
    },
  };
}
