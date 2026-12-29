// A finished ride is not lost, and does not stop the rider, when storage fails: iOS cuts a page that was in the background off
// from its database, and a full device refuses every write. The save is tried again; what still fails waits for the next one.
import type { Profile, SessionRecord } from '../contracts';
import type { AwardView } from './types';

/** Pauses between tries, about 2 s in all. A lost connection is back at the first or second. */
const PAUSES_MS = [50, 150, 300, 600, 900];

/** Runs storage steps. One that fails runs again after a pause; the pauses are for all steps together. */
export function patiently(pauses: readonly number[] = PAUSES_MS): <T>(step: () => Promise<T>) => Promise<T> {
  let failed = 0;
  return async (step) => {
    for (;;) {
      try { return await step(); } catch (e) {
        const ms = pauses[failed++];
        if (ms === undefined) throw e;
        await new Promise((r) => setTimeout(r, ms));
      }
    }
  };
}

export interface FinishedRide { record: SessionRecord; /** feeds the power profile */ real: boolean }
export interface Credit { record: SessionRecord; award: AwardView; profile: Profile }
/** Rides that could not be saved, oldest first, as long as the page is open. The next save takes them along (services.ts). */
export const waiting: FinishedRide[] = [];
/** Thrown for a ride that is now in `waiting`. */
export class RideWaits extends Error {}

const listeners = new Set<(c: Credit) => void>();
/** `cb` gets each ride that waited and is saved after all. Returns the unsubscribe. */
export function onLateRide(cb: (c: Credit) => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }
export const lateRide = (c: Credit): void => listeners.forEach((l) => l(c));
