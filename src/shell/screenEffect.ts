import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

/**
 * `useEffect` for something only one screen may own at a time (a game, the input devices): its clean-up runs as the
 * screen is removed. Preact 11 leaves a removed screen's `useEffect` clean-up until after the next paint, and the
 * next screen's effects start before it when that screen renders twice first. The old game then stayed in memory
 * while the new one was built, and let go of the gamepad the new screen had just taken.
 */
export function useScreenEffect(effect: () => () => void, deps: readonly unknown[]): void {
  const down = useRef<(() => void) | null>(null);
  const takeDown = () => { const d = down.current; down.current = null; d?.(); }; // once, whichever clean-up comes first
  useEffect(() => { down.current = effect(); return takeDown; }, deps);
  useLayoutEffect(() => takeDown, []); // these clean-ups run at removal
}
