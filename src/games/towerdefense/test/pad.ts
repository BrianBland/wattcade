import type { Button, InputState } from '../../../contracts';

/** Buttons and paddles a test sets by hand; a press shows for one tick. */
export class Pad {
  held = new Set<Button>(); private pressed = new Set<Button>(); private released = new Set<Button>();
  paddleL = 0; paddleR = 0;
  private st: InputState = { held: this.held, pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 99, source: 'script' };
  down(b: Button) { this.held.add(b); this.pressed.add(b); }
  up(b: Button) { this.held.delete(b); this.released.add(b); }
  tap(b: Button) { this.down(b); this.up(b); }
  beginTick() { this.st = { ...this.st, pressed: this.pressed, released: this.released, paddleL: this.paddleL, paddleR: this.paddleR }; this.pressed = new Set(); this.released = new Set(); }
  state() { return this.st; }
}
