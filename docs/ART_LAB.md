# Art Lab: iterating on game art with variants

The Art Lab is a dev-only page (`/dev/art-lab.html`) plus a CLI (`npm run art -- …`) for one loop: **make a few
deliberately different variants → look at them side by side, in the game's light and context → record precise
feedback → make the next round**, until one variant is ready to ship. It works for 2D (Canvas draws or images) and 3D
(Three.js objects), on desktop and on a phone, for humans and for agents.

## Concepts
- **Study:** one asset or one backdrop being iterated: `dev/art-lab/studies/<scope>/<name>/study.ts` (`scope` = game
  id or area). It holds a **brief**, the **axes** the variants differ on, every **round**, and every **variant** ever
  made. Old rounds stay, so you can still compare r3 with r1. API and types: `dev/art-lab/api.ts`. Examples:
  `dev/art-lab/studies/_examples/` (3D beaver finishes, 2D ride sky).
- **Axes and attributes:** each variant states its value on every axis (`palette: "violet → amber"`, `edges: "dark ink
  hull"`). Captions (`a`) toggle these and the tile labels; off leaves a small id badge (plus the title in the grid). In compare the cards below the stage carry the labels, so the tiles have none. Tapping an attribute chip votes on the *quality* (👍 want → 👎 avoid →
  neutral), separately from the variant, so "I like r1c's ink but not its palette" is two taps.
- **Layer:** `background | object | fx | ui`. Context items (ground, neighbouring props, the rider, the HUD band) carry
  a layer and toggle in **Layers**, so you can judge a background with the foreground on or off, or an object alone.
- **Feedback log:** `feedback.jsonl` next to the study, append-only: verdicts (♥ love / ✓ keep / ✕ reject), attribute
  votes, notes (optionally **pinned** to a spot; in 3D the pin records the part that was hit), replies and resolves.
  Every note saves the **full view** (mode, light preset, exposure, tone mapping, shadows, hidden layers, camera,
  paused time, screen size), and **Restore this view** shows exactly what the reviewer saw.

## Viewer
`npm run art -- serve`, then open the printed URL (the LAN one on your phone; same Wi-Fi). Away from home, use
Tailscale (private) rather than a public tunnel: the dev server has no auth and accepts writes.
- **Grid** (all filtered variants tiled to fit the screen; tap one to focus), **Compare** (wipe slider between any
  two; one camera), **Focus** (one at a time, ‹ › or arrow keys), **Attrs** (axes × variants matrix with votes).
- Round filter: *Latest + keepers* (the newest round plus anything ♥/✓), *All rounds*, or one round; *Hide ✕*.
- **Look** (3D): Studio, Noon sun, Golden hour, Overcast, Night, Harsh (the "does it wash out" test) and Game (the
  study's copy of the game's lights), exposure, tone mapping (ACES/AgX/Neutral/none), backdrop, shadows. Orbit is
  shared by every tile. **Look** (2D): backdrop (study/checker/dark/light/mid) and nearest-neighbour pixel scaling.
- 📍 **Pin note**, then tap the spot: quick tags (*washed out*, *silhouette unclear*, *blends into bg*…) plus free text,
  optionally a verdict. 💬 **Notes** lists every note with replies; agents' replies show up live.
- **Animation:** pause (space or ❚❚) to get the scrubber: drag through time, step one frame (1/30 s) with ⏴ ⏵, jump
  to the study's `markers` ("blink", "raining"), or resume at 0.25×/0.5×/1×. A study's `duration` makes time loop so
  markers line up across variants. Notes written while paused save the exact time.
- **Camera views** (3D): a study's `stage.views` (the game's own camera, a close-up…) are chips under Look.
- Keys: `g`/`c`/`f` modes, `←`/`→` variants, `a` captions, `p` pin, space pause.
- Everything is in the URL, so a reload (a study file changed, a new round landed) keeps your view. Notes written while
  the server is unreachable queue on the device and sync later. An unsent note survives reloads and ✕ (Notes → Continue); only
  Cancel discards it.

## The loop (agents follow this; humans can too)
1. **Brief.** `npm run art -- new <scope>/<name> --kind 2d|3d --layer object|background|fx|ui`. Write the brief: what
   it is, where the rider sees it (size on screen or distance, motion, light, what's around it), what it must read
   as, and hard limits (palette, triangle/draw-call budget, texture size, pixel grid). Pick 3–4 axes that matter.
2. **Round 1 = spread.** 3–5 variants that differ *on purpose* on every axis (not four tweaks of one idea). When you
   replace shipped art, include it as `r1a "As shipped"`. Build variants from the game's real code and constraints:
   import its render helpers, use its palette, draw 2D at the in-game frame size. Add context items for what the
   asset sits with (for a background: the real foreground objects and HUD band; for an object: ground, neighbours, a
   scale reference) and, in 3D, copy the renderer's lights into `stage.gameLight`, its tone mapping/exposure into
   `stage.tone`/`stage.exposure`, and its camera into `stage.views` (scaled to the asset). For animated assets, put
   the moments that matter on a shared timeline (`duration`, `markers`) that every variant follows.
3. **Self-review before asking.** `npm run art -- capture <id> --each --light game,harsh,night --times 1,8 --sheet`
   gives one labelled contact sheet (rows: variants; columns: light × time × size) plus the single shots, under
   `.cache/art-lab/<id>/`. Other flags: `--size phone,tablet,WxH`, `--mode compare --variants r1a,r1c`,
   `--query view=game%20camera` (a named view) or any viewer URL setting. Once feedback exists, capture defaults to
   how the reviewer looked (their screen size, light, tone, exposure, pixel scaling, hidden layers; `--fresh` ignores
   it), so you check what they'll see. Read the sheet first. Fix broken ones; it's fine to run one or two agent-only rounds (say so in the round
   brief) before asking a human. Captures report page errors; fix them.
4. **Ask for feedback** with the link and what to judge ("r2b vs r2c under Game and Harsh; does the ink read at
   grid size?"). Don't continue the art until feedback arrives.
5. **Read it:** `npm run art -- digest <id>` gives how the reviewer looked ("Reviewed as"), verdicts, attribute 👍/👎
   (only each vote's final state counts), and every open note with its pinned part, the view in words, and a link
   that restores it. `--all` includes resolved notes; `--json` the raw log.
6. **Next round = new variants.** Add `r2a`, `r2b`… with `from: 'r1c'` and notes on what changed; add a round brief
   naming the notes it answers. Combine liked attribute values; drop avoided ones; reproduce each note's view to check
   your fix (Harsh light at exposure 1.6, camera from the note). Never restyle an old variant (fix only crashes), so
   comparisons stay honest. Then `npm run art -- resolve <id> <noteId> "r2b: roughness 0.6, value lifted"` (or
   `reply` to ask a question). Repeat from 3.
7. **Converge and ship.** When a variant is ♥ and no notes are open: move its code into the game (render code,
   tunables, assets wired into the build), verify in the real game (dev page / Playwright capture per root AGENTS.md),
   and add an `## Art direction` entry to the game's `NOTES.md`: the brief in a line, the winner, and the lasting
   preferences from the digest (👍/👎 values, "never washed out under harsh sun"). Those preferences are the brief
   for the next asset in that game. Commit as a normal one-game commit (`feat(<game>): …`).

## Design jams (several agents, several models)
Run a round with several agents in parallel (different models or harnesses), let them review each other, and only show
the human the best of two or more rounds.
- **One file per author:** each agent writes only `studies/<scope>/<name>/variants/<agent>.ts` (default export: a variant
  or an array). The viewer and CLI merge these files into the study, so nobody edits the same file. Ids are
  `r<round><agent letter><k>` (`r1s2` = sonnet's second round-1 variant) and every variant sets `by: '<agent>'`.
- **Shared scene:** the study file holds the brief, axes, stage, context and helpers (e.g. a `cloudletScene(make)` that
  stages and animates any cloudlet), so variants differ only in the asset itself. Scope-wide helpers can live in a
  scope `kit.ts` (e.g. `studies/watershed/kit.ts`).
- **Game style guide:** `digest` and `jam` briefs open with the `## Art direction` section of `src/games/<scope>/NOTES.md`
  (tracked). Update it whenever an asset is chosen, so every later study in that game follows the settled rules.
- **Show the latest picks:** judge a new asset next to the ones already chosen, not the shipped ones. A study exports its
  current pick (e.g. `latestForest` in `watershed/trees/variants/opus.ts`) and later studies use it in their context.
- **Anchors:** `anchors: ['watershed/main-cloud']` makes `digest` print that study's winner and 👍/👎 votes as
  "Settled direction to follow", so a prop family follows its hero asset. Show the anchor itself as a context item.
- **Briefs:** `npm run art -- jam <id> --agents sonnet,terra,neon [--round n] [--count 2] [--phase sketch|review|build]` writes one
  self-contained brief per agent to `<study>/jam/` (feedback so far, file it owns, ids, self-review with `capture`). The
  orchestrator (an agent with subagent or cross-provider delegation, e.g. T3 Code's `delegate_task`) adds the round's
  brief to the study, starts one child per brief in the shared checkout (studies are gitignored, so not in a worktree),
  waits, then runs the review phase.
- **Agent reviews are advice:** `npm run art -- vote <id> <variant> love|keep|reject --by <agent>` and
  `note <id> <variant> "<critique>" --by <agent>` are stored apart from the human's verdicts and votes. `digest` lists them
  under "Agent reviews"; the viewer hides who made what and the agents' tallies until **Notes → Show authors**, so the
  human can judge blind.
- A typical jam: round 1 build → cross-review → round 2 build (answering the reviews) → cross-review → the orchestrator
  curates a shortlist (round brief + the human's view link) for the human.

### Fleet jams (one director, many cheap sketchers)
Cheap models give range, a strong model gives taste and finish. Per round:
1. **Direct:** the director (strong model) reads `digest <id> --coverage` (every value tried per axis, with how it fared)
   and writes `<study>/jam/r<n>-directions.json`, `{ "<agent>": "<a different, specific corner of the design space>" }`,
   aimed at gaps, not repeats.
2. **Sketch:** `jam <id> --agents … --phase sketch --directions <file>` (4 per agent by default). Sketches set
   `tier: 'sketch'`, are rough, and must differ from everything tried on two axes. One child per brief, in parallel.
3. **Triage:** `jam … --phase review`: cheap reviewers vote and name the one part worth keeping in each sketch, using the
   measured cost that `capture --each` prints (and writes to the sheet and `cost.json`).
4. **Finish:** the director builds 2–3 `tier: 'final'` variants (`r<n>f<k>`, `by` the director) combining the best
   parts, with `from` naming the sketches. Under "Latest + keepers" a round with finals hides its sketches; All rounds
   and R<n> still show them.
5. Repeat while the favourites keep changing; then show the human the finals.

Measured cost is the variant's own meshes (context and ground excluded), the peak over the frames rendered: draw calls
(one per mesh material) and triangles (instancing counted). With captions on, the viewer shows it on each tile too.

## Where the work lives (trunk-based friendly)
- Studies are **local scratch**: `dev/art-lab/studies/*` is gitignored (only `_examples` is tracked), so iterating never
  touches `main` and nothing is lost by keeping every round on disk.
- Want history, or to move between machines? Put rounds on a short-lived branch: `git switch -c art/<game>-<asset>`,
  `git add -f dev/art-lab/studies/<scope>/<name>`, commit per round. The shipping commit on `main` takes only the game
  code (e.g. `git checkout art/<branch> -- src/games/<id>/render/…`), never the study, its feedback log or images.
- Raster variants (PNG/WebP from a script or a painting tool) live in the study folder and stay untracked; shipped
  images follow the root AGENTS.md "Generated media" rule (sources + generator tracked, outputs built).
- Study files are dev-only (never imported by a game), and the typecheck covers them while they exist locally.

## Extending
- Common features go in `dev/art-lab/` (viewer, stages) and `scripts/art-lab/` (middleware, CLI, store); keep the
  feedback model (`dev/art-lab/model.ts`) plain data and tested (`scripts/art-lab/artLab.test.ts`).
- Game-specific needs usually fit in the study: context items that reuse the game's own renderer pieces, a
  `gameLight`, animation in `tick(t)`/`draw(g, { t })`. If several studies in one game need the same setup, put it in
  `dev/art-lab/studies/<scope>/_shared.ts` (gitignored like the studies) or, if it's worth keeping, a tracked
  `dev/art-lab/kits/<game>.ts`.

## Shared Cloudflare lab

The hosted viewer gives each published revision its own review URL. R2 holds the built viewer, assets and editable source for that revision. D1 holds the revision history, votes and notes, including the revision and view where each note was made. Publishing a study is explicit. The game deployment and local iteration commands continue to work independently.

### Set up the private hostname once

For a new hostname, set the production environment variables `ART_LAB_HOSTNAME` and `ART_LAB_REVIEWER_EMAIL`, then run `gh workflow run art-lab.yml --ref main`. With an existing Zero Trust organization and R2 enabled, the workflow discovers the team domain, creates the Access application with an exact-email allow policy and then provisions the storage and Worker. This path requires the deployment token to read the Access organization and manage Access applications and policies. Agent publishing stays disabled until you configure service tokens.

To manage Access separately or enable agents:

1. In Cloudflare Zero Trust, create or open a self-hosted Access application covering the entire dedicated lab hostname. Add an **Allow** policy for the reviewers' email addresses and a **Service Auth** policy for the agents' selected service tokens. Use a separate token per agent so access can be revoked individually. Record the application's AUD, the team slug from the Access team domain, and the client IDs of agents allowed to publish. Publishers can ship JavaScript that runs in reviewers' browsers, so grant publishing only to trusted agents. [Cloudflare service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)
2. Set the GitHub repository or production environment variables `ART_LAB_HOSTNAME`, `ART_LAB_ACCESS_TEAM` (slug only), `ART_LAB_ACCESS_AUD`, and `ART_LAB_PUBLISHER_IDS` (comma-separated Access client IDs, including their suffix). A dedicated production environment secret named `ART_LAB_CLOUDFLARE_API_TOKEN` takes precedence for the lab. By default the workflow reuses the game's `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` secrets. The token needs permissions to create and deploy Workers, attach the custom domain in the chosen zone, and manage the lab's D1 database and R2 bucket. Enable R2 on the account first.
3. Run `gh workflow run art-lab.yml --ref main`. The workflow creates or reuses the dedicated resources, applies migrations and deploys the Worker. Leave the bucket private. Open the hostname in a private browser window and confirm it requires Access sign-in. Sign in as an allowed reviewer, then check the catalog with an agent token.

### Publish, review and resume

Set `ART_LAB_URL` to the HTTPS lab origin. Supply `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` through the agent's secret store. From the repository root:

```sh
npm run art:cloud -- list
npm run art:cloud -- publish watershed/beaver
npm run art:cloud -- feedback watershed/beaver
npm run art:cloud -- pull watershed/beaver /tmp/beaver-overlay
```

Open the URL printed by publish on a desktop or phone. Votes, pins and replies are shared with other reviewers. To migrate existing local feedback after publishing its matching art, run `npm run art:cloud -- import-feedback watershed/beaver`. Repeating an import preserves one copy of each entry.

Pull writes to a **new directory** and prints the Git base. Copy the overlay, including its hidden `.cache` directory, onto a clean checkout of that base. The overlay contains the editable study, its bundled dependencies, feedback and the parent revision for the next publish. Import media from the study code so Vite can package it. Each individual upload can be up to 64 MiB. If another agent publishes first, the CLI returns HTTP 409. Pull the latest overlay and reconcile the edits before publishing again.
