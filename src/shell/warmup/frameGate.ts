/** Limit drawing independently of the simulation/input cadence; preserve fractional intervals. */
export class FrameGate {
  private next = 0;
  ready(now: number): boolean {
    if (now + 0.01 < this.next) return false;
    const interval = 1000 / 60;
    this.next = this.next === 0 || now - this.next >= interval
      ? now + interval : this.next + interval;
    return true;
  }
}
