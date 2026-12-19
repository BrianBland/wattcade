# RIPCORD

Twelve-minute WIP. Each minute brings a different route through a clockwork cathedral. The executioner runs, swings and vaults on crank turns. The ground scrolls under the enemies and their blood trails. Scenery and short jumps never send trainer commands.

## Ride

- Follow the top-center cue. Stages set the sustained load. Resistance mode learns from steady real riding, ERG-only keeps the previous load during a finish, SIM-only enables virtual gears. Each checks actual cadence and watts. The plan runs to 12 minutes even after a missed goal.
- Five times a ride, the most common soul offers a bonus. Ties break in Y, Z, A, B order. Change the hand during the seven-second preview to change the offer. It locks at the bell. Wolf asks for a faster band, Storm a sprint, Bell precision and Blood extra watts (a cadence lift in ERG). A stronger hand asks for a longer hold, from six to eight seconds, within a fixed twelve-second window. Win a free blast, a cutting frenzy and a reroll if there is space.
- Each 15-second finish asks for nine seconds on cue after settling. Shield line and Last chase capture a copy of the leading soul advertised at the warning. Bell foundry reveals a legendary mutation. Ease into the next recovery to cash out the kill chain.
- The Archbishop needs broken armor, sustained work during the final two fights and a successful final chase. A missed kill still leads to cooldown and Summary.

## Hand

- Pedaling fires the four held souls. Bank up to three rerolls, one per 20 seconds on cue with slower progress off cue. Tap a socket, its letter or the corresponding D-pad direction to replace only that soul. The draw pool excludes every copy of the discard. Local enemies and mutations weight the remaining teeth.
- Y is top, Z left, A right and B bottom. A capture waits as a wild chip and never blocks rerolls. The left paddle or a tap on the capture panel arms it, and the next socket press places it free. An identical socket is disabled while armed. Hold a matching set for repeated attacks or fire the Afterimage: the right paddle sacrifices the hand for a finisher and four fresh souls once it charges (50 s on cue, `chargeS`). No automatic spending.
- Use left or right, a paddle or a tap at the two mutation choices. The highlighted option wins on timeout. Each ride starts fresh. Only the trainer calibration persists. No campaign or mid-ride checkpoint yet.

## Architecture

- `sim/game.ts` is **integration-owned**: the clock, input, hand, prizes and snapshot. Wave packages change only their own modules and send call-site changes as a short patch in this file.
- `sim/types.ts`: the shared types from the 9/10 plan (§7), including ones not used yet. Changes go through the orchestrator. `Stage.name` was added for the snapshot's stage title.
- `sim/course.ts`: the twelve rooms as `Stage[]` data and a `Course` (`at`, `window`). `buildCourse({ minutes: 12 })` is today's ride. Other lengths throw until W1-A builds them. Finishes are stages with a `surge` segment, and `stage.boss` marks the Archbishop.
- `sim/ride.ts`: cue and trainer load. Course paces borrow today's bands (tempo = pace, threshold = fight, under = chase), so the tunable names are unchanged. The cue still uses `kind: 'push'` and `road` (`RideCue`) until W1-A moves it to `types.Cue`.
- `sim/combat.ts`: enemies, spawning per `stage.piece`, damage, the chain and the boss. `step()` keeps one frame's original order.
- `sim/build.ts`: souls, teeth (local faction from `stage.faction`), hands, strikes and draft options. `sim/wheel.ts` re-exports it for one wave.
- `sim/trial.ts`: soul trials at `stage.trialAt`.
- `sim/autopilot.ts`: `simOpts.autopilot` (`'triples' | 'random' | 'sacrifice'`) presses through the tap path from a fork of `ctx.rng`, so rides without it keep the same stream. While a trial is live, its rider rides the trial band through hooks. It never changes load.
- `render/scene.ts`: maps `stage.theme` to one of the twelve looks (sky, scenery, terrain). Room-specific details use piece names.
- `test/golden.test.ts` pins every original scenario's summary, trainer commands and events (`golden.json`). Regenerate it only on purpose with `RIPCORD_GOLDEN=write` and explain the diff in the test comment.

## Checks

Run `npm run sim -- --all --game ripcord` and `npx vitest run src/games/ripcord`. `cathedral-autopilot` and `cathedral-trial-taker` cover the hand and won trials. For visual inspection use `/dev/capture.html?game=ripcord&script=follow-cue&sec=153&insetB=92&seed=7`, and add `&opts={"autopilot":"triples"}` to see a played hand. Try 188 for a draft, 293 for the hunt, 302 for release, 490 for a legendary, 657 for the boss death. The 2D renderer caps resolution at 1.5× and clips scenery beneath the deck. Audio uses the shared graph and a disposable, sim-timed score (`render/music.ts`, pure, tested in `test/music.test.ts`). Its bar grid counts back from the next change of load and stretches per segment (≈120/128/142 BPM by tier), so every change lands on a downbeat after a four-tick count-in bar (rising and with a snare fill into harder work), then a crash. Layers: rest = bell drone + bass, drive = + kick/toms + eighth hats, hot (vo2on/sprint/spin) = + choir stabs + sixteenth hats; per-district bell motif every fourth bar, a tritone boss layer, a riser per beat while a surge or trial is held. The Rip and the Afterimage duck the music bus 180–300 ms (`holeFor`, or from `mixHole` when the sim sends it) and land on the hit. Each frame voices at most three new effects, by rank.

The first hardware pass should check timing on the heavy grind, how naturally the release follows each sprint, whether the bonus cue reads from the saddle and whether keeping a triple tempts a last push. Browser checks cannot validate trainer feel, speaker levels or sustained iPad performance.
