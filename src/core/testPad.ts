import type { Button, InputState } from '../contracts';
import type { InputSource } from './inputs';

/** Test input: `press` a button (one press per tick, held for that tick) or set a paddle, then step the session. */
export class TestPad implements InputSource {
  paddleL = 0; paddleR = 0;
  private queue: Button[] = [];
  private down: ReadonlySet<Button> = new Set();
  press(b: Button): void { this.queue.push(b); }
  beginTick(): void { this.down = new Set(this.queue.splice(0, 1)); }
  state(): InputState { return { held: this.down, pressed: this.down, released: new Set(), paddleL: this.paddleL, paddleR: this.paddleR, paddleIdleS: 0, source: 'script' }; }
}
