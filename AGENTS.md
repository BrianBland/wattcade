# wattcade — Agent Guide Index

Read **`CLAUDE.md`** first for the canonical root ground rules, architecture invariants, and integration seams (plus `docs/SPEC.md` for full specifications and `src/contracts.ts` for shared types).

## Scoped Subdirectory Guides
Consult the guide matching the area you are editing:
- **`src/games/AGENTS.md`** — Cycling-first game design, cadence/power enforcement, meta-variance & telegraphing, cartoon game feel (`core/feel.ts`), FTMS resistance calibration (`core/resistanceCal.ts`), Three.js mobile/iPad pooling (`games/kit/threeFx.ts`), and property/endurance testing.
- **`src/shell/AGENTS.md`** — Shell `services.ts` seam, HUD text/accessibility contracts, per-player `ProfileSettings` plumbing, and `[data-reduced-motion="true"]` CSS parity.
- **`src/audio/AGENTS.md`** — Single `AudioContext` + master soft limiter, global voice budget (`claimAudioVoice`), organic pitch/volume jitter vs. musical pitch, and external-media ducking.

Each feature folder also maintains a concise `NOTES.md` documenting module-specific architecture and decisions; update it (and trim superseded entries) when changing behavior.

## Standard Verification Before Opening a PR
1. `npm run typecheck` (`tsc --noEmit -p .`)
2. `npx vitest run <touched folders> src/games/invariants.test.ts src/games/insets.test.ts`
3. `npm run build` (and `npm run sim:all` when changing game balance or core trainer/session behavior)
