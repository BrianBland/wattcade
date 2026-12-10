---
name: art-lab
description: Iterate on Wattcade game art (2D sprites/backdrops, 3D models/materials) with variant studies in the Art Lab, i.e. build several deliberately distinct variants, self-review headless captures under multiple lights, collect the user's verdicts, attribute votes and pinned notes, and run the next round. Use when asked to design, restyle, polish or explore art, a model, a sprite, a background, a material/lighting look, or "give me some options".
---

# Art Lab iteration

Full guide: `docs/ART_LAB.md` (read it first). API: `dev/art-lab/api.ts`. Examples: `dev/art-lab/studies/_examples/`.

## Checklist
1. `npm run art -- list`; continue an existing study for this asset if there is one (read its `digest` first).
   Otherwise `npm run art -- new <game>/<asset> --kind 2d|3d --layer object|background|fx|ui`.
2. Read the game's `NOTES.md` `## Art direction` (standing likes/dislikes) and its renderer to learn the real
   palette, lights (`stage.gameLight`, `tone`, `exposure`), camera (`stage.views`), scale, frame size, budgets,
   and animation (shared `duration` + `markers` timeline).
3. Brief + 3–4 axes + round 1 of 3–5 variants that differ deliberately on every axis (include "As shipped" when
   replacing art). Concrete attribute values. Context items for what surrounds the asset, tagged by layer.
4. `npx tsc --noEmit -p .`, then `npm run art -- capture <id> --each --light game,harsh,night --times <a,b> --sheet`
   and Read the sheet (add `--query view=<name>` for a named camera). After feedback exists, capture matches the
   reviewer's screen/light/settings by default. Fix and iterate (agent-only rounds are fine, label them).
5. Hand off to the user: `npm run art -- serve` (keep it running in the background), give the LAN URL with
   `?study=<id>` and 1–2 specific questions. Stop and wait for feedback.
6. `npm run art -- digest <id>` → new round of new variants (`r<n><letter>`, `from`, round brief citing note ids);
   never restyle old variants. Reproduce each note's view (its link) to check the fix, then
   `npm run art -- resolve <id> <noteId> "<what changed, which variant>"`.
7. When one variant is ♥ with no open notes: port it into the game, verify in the game, write the game's
   `NOTES.md` `## Art direction` (winner + lasting 👍/👎 preferences), commit `feat(<game>): …`. Never commit the
   study, feedback log or images to main (studies are gitignored; `git add -f` only on an `art/*` branch).

## Design jams (several agents/models)
When asked for a jam, or to explore cheaply with several models: give the study a shared scene helper and `anchors`, add
the round brief to `rounds`, then `npm run art -- jam <id> --agents a,b,c --round n` and start one child per brief file
(in T3 Code: `delegate_task` per brief with each model, shared checkout, not worktree). After builds: `--phase review`
and run those. Repeat for round 2, then read `digest`, check the top variants yourself with `capture`, and hand the human
a shortlist. Details: docs/ART_LAB.md "Design jams".

Fleet jam (preferred when you are the strong model): you direct and finish, cheap agents sketch and triage. Each round:
`digest <id> --coverage` → write `jam/r<n>-directions.json` giving every sketcher a different gap → `jam … --phase sketch
--directions <file>` and run them → `jam … --phase review` and run those → build 2–3 `tier: 'final'` variants
(`r<n>f<k>`, `from` the sketches whose parts you combined), checking measured cost from `capture --each`. Show the human
finals only. Details: docs/ART_LAB.md "Fleet jams".
