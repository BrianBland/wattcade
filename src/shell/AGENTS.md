# Shell, HUD & Accessibility Guide

Follow root `AGENTS.md` and `src/shell/NOTES.md`. This guide covers recurring pitfalls when editing `src/shell/`, `src/styles/main.css`, or shared UI chrome.

## Architecture Seam
- `src/shell/services.ts` is the **only** file in `src/shell/` that imports runtime singletons from `core`, `input`, `progression`, or `devices`. Screens, HUD components, and hooks consume props or `services`.
- UI styling uses `src/ui/` tokens/primitives (`docs/UI_STYLE_GUIDE.md`) and American English in visible copy (`Color`, `Center`, `gray`, `pedaling`).

## HUD Contracts
- **Preserve compact `.textContent` contracts:** HUD tests (`ZoneWidget.test.tsx`, `HudLayer.test.tsx`, `compactGames.test.ts`) assert exact compact text (e.g., `'90–100'` when cadence is on-target). Add decorative icons as inline `aria-hidden="true"` SVGs rather than injecting extra characters into text nodes.
- **Insets & responsive widths:** Verify both phone portrait/compact (`<=700px`) and desktop/iPad landscape layouts, and keep `src/games/insets.test.ts` + `src/shell/hud/` tests green after any HUD height or geometry change.

- **Games without the bar (`chrome: { hud: 'mark' }`):** drop a game's bar only once its own art shows the live value against the target in both grade and ERG. Read the chrome through `activeChrome` (`hud/barPref.ts`), never `game.chrome`: riders can bring the bar back in Pause.

## Interface & Responsiveness
- **Hick & Fitts while pedaling:** one main action per decision, few choices per screen (progressive disclosure for the rest), ≥ 44×44 CSS px touch targets and bigger for anything tapped mid-ride.
- **Every screen is controller-navigable:** a visible focus state on every focusable item (`docs/UI_STYLE_GUIDE.md`), D-pad order matching visual order, and the same button meaning the same thing on every screen (recognition over recall: show the glyph).
- **Instant, honest feedback:** acknowledge a press in the same frame (selection sound + pressed state) and show optimistic/busy states while async work (device connect, chunk load, save) finishes; mask loads with placeholders, previews or the portal rather than blank frames. Prefetch a game's chunk when its card gains focus.
- **Graceful degradation:** every flow works with no HR, no controller (touch), an ERG-only trainer, no audio/TTS, and the fake bike; a missing device is a status, never a dead end.

## Adding Per-Player `ProfileSettings` Toggles
Whenever you add a new per-rider preference (like `debugStats`, `liveUpdates`, or `reducedMotion`), wire all five touchpoints together:
1. `src/contracts.ts` — add the optional property to `ProfileSettings` (older saved profiles omit it; document its absent/default meaning).
2. `src/progression/defaults.ts` — add the safe default in `defaultSettings()`.
3. `src/shell/editorFields.ts` & `src/shell/editorFields.test.ts` — add the editor row and a unit test verifying default, per-player isolation, and toggle/adjust behavior.
4. `src/shell/App.tsx` (and `src/shell/warmup/WarmupStage.tsx` if the lobby renderer reads it) — sync any document/runtime side effect in `useEffect` (e.g., `document.documentElement.dataset.reducedMotion`), and **always clean up** when switching profiles or returning to the picker (`profile = null`).
5. **Reduced motion CSS parity:** Any new `@media (prefers-reduced-motion: reduce)` rule in `src/styles/main.css`, `src/ui/`, `src/shell/chrome/`, or `src/shell/hud/` should also have a matching `[data-reduced-motion="true"]` selector in `src/styles/main.css` so the per-rider toggle and OS setting behave identically.
