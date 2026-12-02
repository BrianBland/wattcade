// The Coach: games detect mistakes, the shell decides, the world shows. Pure (no DOM, no clock of its own) so the
// budget rules are unit-tested. GameHost ticks it ~10 times a second during play with the sim's `hud().cues`.
import type { CoachCue, CoachRecord, TipsLevel } from '../../contracts';

/** The anti-nag layer. Times are ride seconds (play time, pauses excluded). */
export interface CoachBudget {
  /** No cue this soon after GO, except priority 3. */
  graceS: number;
  /** Quiet time after any cue ends before another one shows. */
  gapS: number;
  /** The same cue again after its 1st, 2nd, 3rd+ showing this ride. */
  repeatS: readonly number[];
  /** Learned this many times (ever): the cue retires for good. */
  masteredAt: number;
  /** Shown this many times this ride without being learned: no more this ride. */
  ignoredAt: number;
  /** A cue comes down after this long even if its condition still holds. */
  maxShowS: number;
}
export const DEFAULT_BUDGET: CoachBudget = { graceS: 20, gapS: 45, repeatS: [60, 180, 600], masteredAt: 3, ignoredAt: 3, maxShowS: 10 };

export interface CoachTick {
  /** Ride seconds since GO (does not advance while paused). */
  t: number;
  /** Epoch ms, stored in the rider's record. */
  now: number;
  cues: readonly CoachCue[] | undefined;
  /** Zone 5 or a sprint: the body is busy, no new cue. */
  hard: boolean;
  tips: TipsLevel | undefined;
  /** The game draws cues in its world (GameRenderer.coach), so words can wait. */
  worldDraws: boolean;
}
/** What the HUD shows for the active cue. */
export interface CoachShow { cue: CoachCue; key: string; caption: boolean; since: number }
export type CoachEvent = { type: 'shown' | 'learned'; key: string; record: CoachRecord };

export const coachKey = (gameId: string, cueId: string) => `${gameId}/${cueId}`;

/** True once the rider has learned this cue often enough that it never shows again. */
export const mastered = (r: CoachRecord | undefined, b: CoachBudget = DEFAULT_BUDGET) => (r?.learned ?? 0) >= b.masteredAt;

export class Coach {
  private records: Record<string, CoachRecord>;
  private active: CoachShow | null = null;
  /** Ride time the last cue came down (-Infinity = none yet this ride). */
  private lastEnd = -Infinity;
  /** Per cue id, this ride: times shown, shows since it was last learned, when it last came down. */
  private ride = new Map<string, { shows: number; unlearned: number; endedAt: number }>();
  /** Cue ids reporting `learned: true` on the previous tick (edges count once). */
  private learnedNow = new Set<string>();

  constructor(private gameId: string, records: Record<string, CoachRecord> | undefined, private budget: CoachBudget = DEFAULT_BUDGET) {
    this.records = { ...records };
  }

  current(): CoachShow | null { return this.active; }
  record(cueId: string): CoachRecord | undefined { return this.records[coachKey(this.gameId, cueId)]; }

  tick(i: CoachTick): { active: CoachShow | null; events: CoachEvent[] } {
    const events: CoachEvent[] = [], cues = i.cues ?? [];
    // 1. learning: each rising edge of `learned` counts once, shown or not (riders who already know retire it unseen)
    const learning = new Set(cues.filter((c) => c.learned).map((c) => c.id));
    for (const id of learning) {
      if (this.learnedNow.has(id)) continue;
      const key = coachKey(this.gameId, id), r = this.bump(key, 'learned', i.now);
      events.push({ type: 'learned', key, record: r });
      const rd = this.rideOf(id); rd.unlearned = 0;
      if (this.active?.cue.id === id) this.end(i.t); // got it right: the cue fades at once
    }
    this.learnedNow = learning;
    // 2. the active cue stays while its condition holds, up to maxShowS; it follows the sim's latest wording
    if (this.active) {
      const live = cues.find((c) => c.id === this.active!.cue.id && !c.learned);
      if (!live || i.tips === 'off' || i.t - this.active.since >= this.budget.maxShowS) this.end(i.t);
      else this.active = { ...this.active, cue: live };
    }
    // 3. maybe show one
    if (!this.active) {
      const pick = this.pick(i);
      if (pick) {
        const key = coachKey(this.gameId, pick.id), rd = this.rideOf(pick.id);
        // words come only after the cue has been ignored once (or when nothing else can show it)
        const silent = !!pick.show?.button || !!pick.show?.zone || i.worldDraws;
        const caption = !!pick.show?.text && (!silent || rd.unlearned >= 1);
        rd.shows++; rd.unlearned++;
        this.active = { cue: pick, key, caption, since: i.t };
        events.push({ type: 'shown', key, record: this.bump(key, 'shown', i.now) });
      }
    }
    return { active: this.active, events };
  }

  private pick(i: CoachTick): CoachCue | null {
    if (i.tips === 'off' || i.hard || i.t - this.lastEnd < this.budget.gapS) return null;
    let best: CoachCue | null = null;
    for (const c of i.cues ?? []) {
      if (c.learned || !c.show) continue;
      if (i.tips === 'fewer' && c.priority < 3) continue;
      if (i.t < this.budget.graceS && c.priority < 3) continue;
      if (mastered(this.records[coachKey(this.gameId, c.id)], this.budget)) continue;
      const rd = this.ride.get(c.id);
      if (rd) {
        if (rd.unlearned >= this.budget.ignoredAt) continue;
        const wait = this.budget.repeatS[Math.min(rd.shows, this.budget.repeatS.length) - 1] ?? 0;
        if (i.t - rd.endedAt < wait) continue;
      }
      if (!best || c.priority > best.priority) best = c;
    }
    return best;
  }

  private end(t: number) {
    if (!this.active) return;
    this.rideOf(this.active.cue.id).endedAt = t;
    this.lastEnd = t; this.active = null;
  }
  private rideOf(id: string) {
    let r = this.ride.get(id);
    if (!r) { r = { shows: 0, unlearned: 0, endedAt: -Infinity }; this.ride.set(id, r); }
    return r;
  }
  private bump(key: string, field: 'shown' | 'learned', now: number): CoachRecord {
    const old = this.records[key] ?? { shown: 0, learned: 0, last: 0 };
    const r = { ...old, [field]: old[field] + 1, last: now };
    this.records[key] = r;
    return r;
  }
}

/** The profile with one Coach record replaced (App persists `settings.coach` through saveSettings, like controlsSeen). */
export function rememberCoach<P extends { settings: { coach?: Record<string, CoachRecord> } }>(profile: P, key: string, record: CoachRecord): P {
  return { ...profile, settings: { ...profile.settings, coach: { ...profile.settings.coach, [key]: record } } };
}
