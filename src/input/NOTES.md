# Agent B notes: input, Ride controller, probe

CONTRACT-REQUESTs: none.

## Public API
- `src/input/index.ts`: `InputHub` (key maps, deadzone and expo live in `mapping.ts`). Exactly the AGENTS.md seam. Extras: `attachGamepad(getPads?)` (injectable for tests), `onDebugAdjust`.
- `RideControllerGroup` (group.ts): connects one or both Ride sides (they can appear as two "Zwift SF2" devices), merges buttons (union) and paddles (largest deflection). Service lookup tries 0xFC82, then 00000001-19ca-…, then scans all services.
- `src/devices/zwiftRide/index.ts`: exports `RideControllerGroup`; `controller.ts` has one side's `ZwiftRideController` (`static connectDevice()`, `onState/onStatus`, `stats()`, `disconnect()`), `codec.ts` the pure `parseRideMessage`, `buttonsFromMap`, `PolarityDetector`, `firmwareAtLeast`, `pickCharacteristics`.
- `probe.html` + `src/probe/main.ts` (+ pure `format.ts`): standalone page; Pick any/Ride/FTMS/HR, Send RideOn, live parsed buttons/paddles, hex log with Copy/Download.

## Behavior decisions
- `parseRideMessage` status: `buttonMapRaw` is `number | null` (null = field absent; consumers keep prior buttons). Missing paddle entry = 0 (proto3 omits zeros). Truncated/malformed -> `{kind:'other', malformed:true}`. Battery (0x19) field layout is unverified (field 2, fallback field 1); capture real bytes with the probe.
- Edges: every source change calls `recompute()`, which records pressed/released into pending sets; `beginTick` publishes and clears them, so sub-tick taps are never lost (a tap can be in pressed+released with held false).
- `onPress(cb)`: any button of any source went down, called at once and without a tick (the shell uses it to wake sound that a call or Siri stopped).
- Paddles: ride raw -100..100 -> optional full-pull scaling per side (setRideRange, default 100/100, raw() stays unchanged) -> deadzone (profile `paddleDeadzone`) then rescaled to -1..1, then response curve `paddleExpo` (default 2; also gamepad sticks), invert applied to ride only; the left paddle is always inverted (no setting). Keyboard/gamepad paddles are already -1..1; the largest magnitude across sources wins. `paddleIdleS` resets when either paddle is nonzero.
- `bindTuning(registry, namespace)` reads live game-specific `paddleCurve` / `paddleDeadzone` overrides (Ride + gamepad); missing keys use profile/default response. `applySettings` clears the binding; the keyboard bypasses curves.
- System combos (SPEC 3.1, evaluated on the merged held set of all sources, so they work while paused): powerUpL+powerUpR tapped (<1 s) -> pause; held >= 1 s -> toggleDebug (fires from beginTick/setControllerState, never also pause). powerUp buttons are hidden from state() while part of a combo. The Ride's light-up on/off buttons: a short press of either (<1 s) -> pause, also hidden from state(); a long hold (switches the Ride off) and the press that woke it (`controllerConnected()`) do nothing. No shifter combos. Keyboard: Esc pause, ` toggleDebug, 0 panic. Touch: triple-tap top-left 60x60 -> toggleDebug. `new InputHub({now})` injects the clock (default performance.now).
- `debugOpen=true`: shifters are removed from state() and emit `onDebugAdjust`: left shifters -> difficulty +/-0.05; right shifters -> timeScale +/-1 (a step; shell interprets).
- Keyboard map (SPEC 3.1): arrows dpad, L/K/I/J = a/b/y/z, Q/A shiftUp/DnL, P/; shiftUp/DnR, 1/2 powerUpL/R, N/M left paddle -/+, ,/. right paddle. Gamepad: d-pad 12-15, faces 1/0/3/2 = A/B/Y/Z, LB/RB shiftUp L/R, LT/RT shiftDn L/R, Select/Start powerUp L/R, stick x -> paddles. Ignored while typing in inputs.
- Controller: reconnects after 2, 4, 8 and 15 s on `gattserverdisconnected`, then waits for a tap; firmware >= 1.3.0 sets `warning` in status; polarity auto-flip logged via `onLog`.
- No new runtime deps.

## Testing
`npx vitest run src/input src/devices/zwiftRide src/probe` (touch test uses jsdom). Web Bluetooth itself needs real hardware.

## Known gaps
Real paddle rest values/direction unknown (deadzone + probe exist for this; the left paddle is always inverted, no setting). Touch overlay layout is basic.
