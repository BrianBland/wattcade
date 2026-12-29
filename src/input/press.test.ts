import { expect, it, vi } from 'vitest';
import { InputHub } from './hub';

it('onPress reports each button going down at once, without a tick, and never a held button or a paddle', () => {
  const h = new InputHub(), pressed = vi.fn(), off = h.onPress(pressed);
  const ride = (buttons: string[], paddleL = 0) => h.setControllerState({ buttons: new Set(buttons) as never, paddleL, paddleR: 0 });
  ride([], 80); expect(pressed).toHaveBeenCalledTimes(0);
  ride(['a']); ride(['a'], 40); expect(pressed).toHaveBeenCalledTimes(1);
  ride(['a', 'b']); ride([]); expect(pressed).toHaveBeenCalledTimes(2);
  off(); ride(['a']); expect(pressed).toHaveBeenCalledTimes(2);
  h.beginTick(1 / 60); expect([...h.state().pressed].sort()).toEqual(['a', 'b']); // the hub's own presses are untouched
});
