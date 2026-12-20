import type { GameContext } from '../../../contracts';
import type { RideCue as Cue } from './ride';
import type { Hand, Soul } from './build';
import type { Rune, Stage } from './types';
import { parentsOf } from './souls';

/** One leg of a trial: the band a soul asks for (rpm, and watts for Blood off ERG). */
export type TrialPhase = { soul: Soul; low: number; high: number | null };

export type Trial = {
  /** The soul of the leg being ridden (a compound's first parent, then its second). */
  soul: Soul;
  /** What picked the shape: the hand's form (a compound runs both parents' legs back to back). */
  rune: Rune;
  /** The legs, in order; `low`/`high`/`watts` show the current one (`phase`). Each leg is an even share of `required`. */
  phases: TrialPhase[];
  phase: number;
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

/** Seconds a trial runs from its bell (course.ts places `trialAt` with room for it). */
const WINDOW_S = 12;

// Every opportunity fits inside a steady road section. The next change of load is
// announced separately. Let the rider steer the preview, then lock the wager at the bell.
export function trials(ctx: GameContext) {
  const num = ctx.tuning.num.bind(ctx.tuning);
  const sprint = num('voltLiftRpm', 10, 6, 15, 1);
  const steady = num('sirenWindowRpm', 3, 2, 5, 1);
  const wolf = num('mawLiftRpm', 5, 3, 9, 1);
  const blood = num('bloodPower', 1.05, 1, 1.12, 0.01);
  const cap = num('bonusMaxRpm', 108, 98, 120, 1);
  const hold = num('bonusHoldS', 6, 4, 7, 0.25);
  const stake = num('bonusPerRankS', 0.5, 0, 0.75, 0.25);
  const grace = num('bonusSettleS', 2, 1, 3, 0.25);
  // A compound's two legs take longer in all than one soul's shape (both legs ride inside the 12 s window).
  const compound = num('compoundTrialMul', 1.25, 1, 1.6, 0.05);
  let trial: Trial | null = null;
  return {
    update(stage: Stage, sec: number, hand: Hand, cue: Cue, dt: number) {
      const start = stage.trialAt ?? 0;
      if (!start || sec < start - 7 || sec >= start + WINDOW_S) {
        trial = null;
        return null;
      }
      const rune: Rune = hand.form ?? hand.lead;
      if (!trial || (sec < start && (trial.rune !== rune || trial.strength !== hand.strength))) {
        const erg = cue.erg;
        const rpm = cue.hooks.cadence;
        const leg = (soul: Soul): TrialPhase => {
          const low =
            soul === 'Siren'
              ? rpm - steady()
              : soul === 'Blood' && !erg
                ? cue.low
                : Math.min(cap(), rpm + (soul === 'Volt' ? sprint() : wolf()));
          return { soul, low, high: soul === 'Siren' ? rpm + steady() : soul === 'Maw' ? low + steady() * 2 : null };
        };
        // The lead's leg first (a compound carrying the lead), then its partner's.
        const phases = [...parentsOf(rune)].sort((a, b) => +(b === hand.lead) - +(a === hand.lead)).map(leg);
        const base = hold() + stake() * (hand.strength - 1);
        trial = {
          soul: phases[0].soul,
          rune,
          phases,
          phase: 0,
          strength: hand.strength,
          start,
          end: start + WINDOW_S,
          low: phases[0].low,
          high: phases[0].high,
          watts: cue.minW,
          // Both legs still fit the window after the settle grace, with a second to spare.
          required: phases.length > 1 ? Math.min(base * compound(), WINDOW_S - grace() - 1) : base,
          progress: 0,
          won: false,
        };
      }
      // The leg being ridden: a compound's second parent takes over at half progress.
      const phase = Math.min(trial.phases.length - 1, Math.floor(trial.progress * trial.phases.length + 1e-9));
      if (phase !== trial.phase || trial.soul !== trial.phases[phase].soul) {
        const p = trial.phases[phase];
        trial.phase = phase;
        trial.soul = p.soul;
        trial.low = p.low;
        trial.high = p.high;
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
        // A leg fills only its own share: the next leg's band must be ridden to go on.
        const edge = (trial.phase + 1) / trial.phases.length;
        trial.progress = Math.min(edge, trial.progress + dt / trial.required);
        if (trial.progress >= 1 - 1e-9) {
          trial.progress = 1;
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
