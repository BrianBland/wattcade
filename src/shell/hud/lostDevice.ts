// Pure: what to say when the trainer or heart rate monitor drops out mid-ride.
type Status = { connected: boolean; busy?: boolean };
/** Which devices have been connected, and when one was lost (ms). */
export interface Seen { trainer?: boolean; hr?: boolean; hrLostAt?: number }
/** The ride goes on without heart rate, so that message leaves by itself. The trainer's stays until it is back. */
export const HR_LOST_MS = 8000;

/** The message to show now ('' = none). Mutates `seen`; only devices connected earlier can be lost. */
export function lostDevice(status: { trainer: Status; hr: Status }, seen: Seen, now: number): string {
  if (status.trainer.connected) seen.trainer = true;
  if (status.hr.connected) { seen.hr = true; seen.hrLostAt = undefined; }
  if (seen.trainer && !status.trainer.connected) return status.trainer.busy ? 'Trainer lost, reconnecting…' : 'Trainer lost';
  if (seen.hr && !status.hr.connected) {
    seen.hrLostAt ??= now;
    if (now - seen.hrLostAt < HR_LOST_MS) return status.hr.busy ? 'Heart rate lost, reconnecting…' : 'Heart rate lost';
  }
  return '';
}
