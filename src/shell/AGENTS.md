# Shell, HUD & Accessibility Guide

Follow root `CLAUDE.md` and `src/shell/NOTES.md`. This guide covers recurring pitfalls when editing `src/shell/`, `src/styles/main.css`, or shared UI chrome.

## Architecture Seam
- `src/shell/services.ts` is the **only** file in `src/shell/` that imports runtime singletons from `core`, `input`, `progression`, or `devices`. Screens, HUD components, and hooks consume props or `services`.
- UI styling uses `src/ui/` tokens/primitives (`docs/UI_STYLE_GUIDE.md`) and American English in visible copy (`Color`, `Center`, `gray`, `pedaling`).

## HUD Contracts & Color-Blind Readability
- **Never encode target state by color alone:** Pair green/yellow/red zone or cadence states with unmistakable shape/text cues (`↑`/`↓`, inline checkmark, icons, or numeric floors) readable from 2–3 meters.
- **Preserve compact `.textContent` contracts:** HUD tests (`ZoneWidget.test.tsx`, `HudLayer.test.tsx`, `compactGames.test.ts`) assert exact compact text (e.g., `'90–100'` when cadence is on-target). Add visual-only signifiers as inline `aria-hidden="true"` SVGs (e.g., `.zw-cad-ok-icon`) rather than injecting extra characters into text nodes.
- **Insets & responsive widths:** Verify both phone portrait/compact (`<=700px`) and desktop/iPad landscape layouts, and keep `src/games/insets.test.ts` + `src/shell/hud/` tests green after any HUD height or geometry change.

## Adding Per-Player `ProfileSettings` Toggles
Whenever you add a new per-rider preference (like `debugStats`, `liveUpdates`, or `reducedMotion`), wire all five touchpoints together:
1. `src/contracts.ts` — add the optional property to `ProfileSettings` (older saved profiles omit it; document its absent/default meaning).
2. `src/progression/defaults.ts` — add the safe default in `defaultSettings()`.
3. `src/shell/editorFields.ts` & `src/shell/editorFields.test.ts` — add the editor row and a unit test verifying default, per-player isolation, and toggle/adjust behavior.
4. `src/shell/App.tsx` — sync any document/runtime side effect in `useEffect` (e.g., `document.documentElement.dataset.reducedMotion`), and **always clean up** when switching profiles or returning to the picker (`profile = null`).
5. **Reduced motion CSS parity:** Any new `@media (prefers-reduced-motion: reduce)` rule in `src/styles/main.css`, `src/ui/`, `src/shell/chrome/`, or `src/shell/hud/` should also have a matching `[data-reduced-motion="true"]` selector in `src/styles/main.css` so the per-rider toggle and OS setting behave identically.
