/** How early a frame may be (ms). Safari's frame times are whole milliseconds, so on a 60 Hz screen some come up to 1 ms "too early" and used to be left out. */
const EARLY_MS = 2;

/** Limit drawing independently of the simulation/input cadence; preserve fractional intervals. */
export class FrameGate {
  private next = 0;
  ready(now: number): boolean {
    if (now + EARLY_MS < this.next) return false;
    const interval = 1000 / 60;
    this.next = this.next === 0 || now - this.next >= interval
      ? now + interval : this.next + interval;
    return true;
  }
}
