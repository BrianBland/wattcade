/** Calls `tick` on every animation frame with the seconds since the last one (at most `max`, so a hidden tab does not jump). */
export function everyFrame(tick: (dt: number, now: number) => void, max = 0.1): void {
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(max, (now - last) / 1000); last = now;
    tick(dt, now);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
