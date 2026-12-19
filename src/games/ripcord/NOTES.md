# RIPCORD

CONTRACT-REQUEST: render (W1-D/W2-C) — draw the new foe kinds `cage`, `mirror` and `masonry` (they fall back to monks today) and draw `ally: true` hounds facing right; consume fx `knock` (hero tumble), `objective` (`power` = unit number, weight 3 on the win) and `detonate` (`order` = detonation index).
CONTRACT-REQUEST: HUD (W1-E) — snapshot `objective` (verb, progress, count, state) is live; `knocked` and `combo` are on the snapshot too.
CONTRACT-REQUEST: build (W1-B) — game.ts should pass `tithe: (n) => build.earn(n)` in the `createCombat` host; strikes can go straight to `combat.apply(strikes)` (armor honours `weakness`, the `armor` tag, and `sacrifice`/`trial` sources).
CONTRACT-REQUEST: `SnapshotV3Extra.timeline` entries could carry the stage's trial (`trial?: true` on the segment holding `trialAt`) so the effort strip can flag trials beyond the 7 s preview. Today it flags only the live `trial`.
CONTRACT-REQUEST (game.ts, with W1-B's three-option offers): accept `'up'` from taps and the D-pad, and list it in `hud().controls`. The renderer sends `'left' | 'up' | 'right'` by card position (two options: left, right).

Twelve-minute WIP. Each minute brings a different route through a clockwork cathedral. The executioner runs, swings and vaults on crank turns. The ground scrolls under the enemies and their blood trails. Scenery and short jumps never send trainer commands.

## Ride

- Follow the top-center cue. Stages set the sustained load. Resistance mode learns from steady real riding, ERG-only keeps the previous load during a finish, SIM-only enables virtual gears. Each checks actual cadence and watts. The plan runs to 12 minutes even after a missed goal.
- Five times a ride, the most common soul offers a bonus. Ties break in Y, Z, A, B order. Change the hand during the seven-second preview to change the offer. It locks at the bell. Wolf asks for a faster band, Storm a sprint, Bell precision and Blood extra watts (a cadence lift in ERG). A stronger hand asks for a longer hold, from six to eight seconds, within a fixed twelve-second window. Win a free blast, a cutting frenzy and a reroll if there is space.
- Each 15-second finish asks for nine seconds on cue after settling. Shield line and Last chase capture a copy of the leading soul advertised at the warning. Bell foundry reveals a legendary mutation. Ease into the next recovery to cash out the kill chain.
- The Archbishop needs broken armor, sustained work during the final two fights and a successful final chase. A missed kill still leads to cooldown and Summary.

## Combat

- Foes arrive on stage time (`spawnS`) while the rider moves, so spinning faster doesn't farm. Easy, float and vo2off segments never field armor.
- Off cue, cuts deal `offCueCutPower` (0.35) and never break armor. On cue (or inside the ride's settle grace) they do, and shove armor back `staggerX`. A soul breaks armor only on its kind's weakness (knight Bell, brute Blood, shield monk Storm), with the `armor` tag, or from a sacrifice or trial.
- A foe that reaches the hero barges through and knocks him back (`knockPushX`, combo reset, `knockCooldownS` 3 s). Never a game over and never a load change. Cages and mirrors roll past. Masonry is vaulted on cue.
- The chain threads kills made on cue in finish and boss stages, plus monks whose shields were split, up to `chainCap` 24. The Rip detonates them in order and then hits the screen for `ripDamage`.
- Objectives: bell yard rings 4 bells, procession splits 5 shields (each needs unbroken effort), kennel opens 3 cages that free allied hounds, foundry swings 5 floors (spinning above the cap slips the clutch), organ charges a pipe per ON half that fires in the OFF, rooftops leaps each sprint, counterweight hauls each over/under, mirror hall shatters 6 mirrors, censer 4 swings, nave 4 spans, choir 5 panes held. A win pays `objectiveScore` and calls `host.tithe`. Boss stages keep the HUD's boss meters as their objective until W2-A (the `elite`/`archbishop` specs are on-cue stubs). Seed 3, 12 min: follow-cue 7/7 objectives and 531 kills with 0 knocks; z2 0/7, 336 kills, 86 knocks; spin 3/7, 404 kills; idle 0.

## Hand

- Pedaling fires the four held souls. Bank up to three rerolls, one per 20 seconds on cue with slower progress off cue. Tap a socket, its letter or the corresponding D-pad direction to replace only that soul. The draw pool excludes every copy of the discard. Local enemies and mutations weight the remaining teeth.
- Y is top, Z left, A right and B bottom. A capture waits as a wild chip and never blocks rerolls. The left paddle or a tap on the capture panel arms it, and the next socket press places it free. An identical socket is disabled while armed. Hold a matching set for repeated attacks or fire the Afterimage: the right paddle sacrifices the hand for a finisher and four fresh souls once it charges (50 s on cue, `chargeS`). No automatic spending.
- Use left or right, a paddle or a tap on the two mutation cards. The highlighted option wins on timeout.

## Lobby and meta (W2-D)

- `sim/lobby.ts` wraps one ride (`createRipcord`, the module's `createSim`). The belfry lobby is the only `inMenu()` phase: ring a bell (left/right, paddles, tap) for the length, ▲/tap the oath plate, start with A, a tap on the meter or `lobbyStartS` (10 s) at `lobbyStartRpm`. Last length and oath are remembered, 32 is the default. Bells list only the lengths `buildCourse` builds (12 until W1-A lands 20/32/45). `simOpts.minutes`, a resume or tunable `lobby` = 0 skip it; every scenario passes `minutes: 12`.
- `sim/meta.ts` (pure) is `profile.gameData.ripcord`: rides, finished, best district, bosses slain, codex (cards seen in drafts enter the pool), unlocks (`archbishop-slain` on the first kill → Hubcap Halo), scars (an escaped Archbishop returns scarred: `snapshot.scars`; W2-A draws/plays it), last length/oath and the ride's award ledger. ride.ts's `{ k }` lives in the same record (the ride gets a merged `load/save`). Awards go through `grant(meta, rideId, key)` so a resumed sim never grants twice. Unlocks reach the course/build as strings (`unlocks`, `seen:<id>`, `oath:<id>`), never as numbers.
- Oaths are rules: Wolves (start with Kennel, no Blood teeth; after one finished ride), Gallows (no reroll regen, captures ×2; after an Archbishop kill or three rides). Penitent and Glass are listed, never ready (stubs).
- `checkpoint()` opens for 4 s after a district boundary (every fourth room on the one-district cathedral), never during a draft, a pending Rip or a trial; the lobby checkpoints as `{ lobby: true }`. It carries the clock, hand, mods, captures, counters and kills; enemies on screen, the chain and the trainer level rebuild. `liveCheckpoint: 'at the next district'`.
- First-ever ride (`firstRide`, or the lobby with 0 rides): a Wolf pair opens, the Coach lists `ripcord.first-reroll` until the first reroll, and from 150 s the next off-lead reroll of a lone pair completes a triple. Nothing waits on it (`cathedral-first-ride`).
- The ending recap (`Renderer.ending`, 9 s) draws the build card from `card.ts` (`drawBuildCard`): name from `buildName` (latest mutation adjective + lead soul noun, e.g. "Electrified Pack"), final hand, mutations, kills, score, the halo or the escape.
- Undone: Heat, feast day, Penitent/Glass, Fenrir's Collar and district set-piece variants; the summary record itself is unchanged (golden).

## HUD

- Chrome is a 56 u header, a 24 u effort strip and a 100 u deck: 27.5 % of the landscape height (`layout().chrome`, tested ≤ 0.28; it was 40 %). Portrait scales by width (720 u), stacks the deck in two rows and gives the world the rest. No text is drawn under 18 CSS px (`minFont`).
- Header: stage name and stage time left (the only clock), the ask and its target, live W and rpm. The strip draws `snapshot.timeline` (else `cathedralCourse.window(t, 120)`) as pace-coloured blocks with surge pennants and the trial flag. Deck: reroll bank, the wild chip (tap = `store`), the socket diamond with odds studs, the hand as icon ×N plus up to five badges, and the Afterimage medallion (ten halo teeth fill over `chargeS`; it glows only when ready; tap = `cast`).
- Wave-1 fields (`timeline`, `seg`, `objective`, `build`, `offer`, `coach`) are read when present. `draft`, `mods`, `wheel` and the boss meters fill in otherwise (`offerOf`, `buildOf`, `objectiveOf` in `render/hud.ts`).
- `render/coach.ts`: one chip (≤ 24 characters) at a time, top left, triggered by state: the first release, the first full charge, the first capture, and rerolls until the first one. A sim `coach` string wins. Timed rule banners are gone. On a first ride the shell Coach's `ripcord.first-reroll` may also pulse the Y button; both stop at the first reroll.
- `render/icons.ts` matches IconIds by keyword (rosary, halo, tithe/box, shovel, die, nail, reliquary, dog, censer, vane, lantern, ledger, collar, wound, thunder, soul names). Unknown ids draw the family rune and the first letter.
- The world keeps its original framing through a virtual height (`layout().world.H`), so terrain and effects did not change. `test/layout.test.ts` runs the real overlay through a recording context at 1180×820 and 820×1180.

## Architecture

- `sim/game.ts` is **integration-owned**: the clock, input, hand, prizes and snapshot. Wave packages change only their own modules and send call-site changes as a short patch in this file.
- `sim/types.ts`: the shared types from the 9/10 plan (§7), including ones not used yet. Changes go through the orchestrator. `Stage.name` was added for the snapshot's stage title.
- `sim/course.ts`: the twelve rooms as `Stage[]` data and a `Course` (`at`, `window`). `buildCourse({ minutes: 12 })` is today's ride. Other lengths throw until W1-A builds them. Finishes are stages with a `surge` segment, and `stage.boss` marks the Archbishop.
- `sim/ride.ts`: cue and trainer load. Course paces borrow today's bands (tempo = pace, threshold = fight, under = chase), so the tunable names are unchanged. The cue still uses `kind: 'push'` and `road` (`RideCue`) until W1-A moves it to `types.Cue`.
- `sim/combat.ts`: rosters per piece, damage, threat, the chain and the boss. `step()` runs `tick` (move, spawn, threat, objective) → `blade` → boss clock. `apply(strikes)` takes soul strikes and `release()` cashes the chain. Combat never touches the load.
- `sim/setpieces.ts`: the 13 objectives as pure state machines keyed on `stage.piece`. They read only the ride cue (`on`, `settling`, `fix`) and the course segment. Units come from the spec's paces, else the fallback (`any`, or `hard` = not easy/warm/float/vo2off). A unit never asks for more than `objectiveFill` of the eligible time net of the ride's `settleS`, so riding on cue always wins. `elite` and `archbishop` are on-cue pools until W2-A.
- `sim/build.ts`: souls, teeth (local faction from `stage.faction`), hands, strikes and draft options. `sim/wheel.ts` re-exports it for one wave.
- `sim/trial.ts`: soul trials at `stage.trialAt`.
- `sim/autopilot.ts`: `simOpts.autopilot` (`'triples' | 'random' | 'sacrifice'`) presses through the tap path from a fork of `ctx.rng`, so rides without it keep the same stream. While a trial is live, its rider rides the trial band through hooks. It never changes load.
- `render/scene.ts`: maps `stage.theme` to one of the twelve looks (sky, scenery, terrain). Newer themes borrow one (organ → archbishop, choir → censer, counterweight → kennel, elite → foundry). It also holds `outdoor`, `rideProgress` (stage.index/count), `pieceProgress` (objective.progress, else stage time) and `districtTint` (keyed on districtName).
- `render/scenes/`: per-piece scenery split out of `world.ts`. `god.ts` draws the dead god reclining on every outdoor horizon. It grows and pales with ride progress. `crash.ts` replaces cuts between pieces for the first 1.4 s of a stage: a wall bursts into masonry, a pane into shards, or elevator doors part for counterweight and elite. Scenery never sends trainer commands.
- `test/golden.test.ts` pins every original scenario's summary, trainer commands and events (`golden.json`). Regenerate it only on purpose with `RIPCORD_GOLDEN=write` and explain the diff in the test comment.

## Checks

Run `npm run sim -- --all --game ripcord` and `npx vitest run src/games/ripcord`. `cathedral-autopilot` and `cathedral-trial-taker` cover the hand and won trials. For visual inspection use `/dev/capture.html?game=ripcord&script=follow-cue&sec=153&insetB=92&seed=7&opts={"minutes":12}` (no `minutes` opens the lobby), and add `"autopilot":"triples"` to the opts to see a played hand. Try 188 for a draft, 293 for the hunt, 302 for release, 490 for a legendary, 657 for the boss death. The 2D renderer caps resolution at 1.5× and clips scenery beneath the deck. Audio uses the shared graph and a disposable, sim-timed drum score.

The first hardware pass should check timing on the heavy grind, how naturally the release follows each sprint, whether the bonus cue reads from the saddle and whether keeping a triple tempts a last push. Browser checks cannot validate trainer feel, speaker levels or sustained iPad performance.
