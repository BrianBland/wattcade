# RIPCORD

WIP (`wipGames`). A 2D side-scrolling roguelite whose stages are intervals: 20 (default), 32 or 45 minutes. A hunter runs a dying megacity on the rider's legs; four souls on slot reels arm his blade; each district ends in a race to its gate or a boss's room, and the War Temple decides the ending. Death never stops the workout. Scenery, jumps and fights never send a trainer command.

Balance numbers are `ctx.tuning` tunables with their own descriptions; this file says what the rules are for. The look of the world is in `render/paint/NOTES.md`.

## Rules (`sim/`)

A rider who presses nothing gets the plan's trainer commands exactly (`test/v8Paired.test.ts`, `test/golden.test.ts`).

- **Suits.** Maw, Blood, Volt, Siren. Opposites: Maw↔Siren, Blood↔Volt. Every stage demands one (`sim/v8.ts`): the district's home cult, a rival's incursion now and then, all four in the War Temple. Home: Maglev Kennels Volt, Night Market Blood, Bone Foundry Maw, Scrapyard Siren.
- **Edge** is how hard the hand hits: its rank × how well each soul fits the Demand (on suit full, neutral half, opposite a quarter, plus investment). **Strain** is what a mismatched hand costs the legs: 5 % of the load per notch (neutral 1, opposite 2), at most 25 % and never past the rider's own ceiling. It sits only on steady work and interval ONs, eases the same tick and climbs slowly. The left paddle is Slack: drop the Strain, lose the heat. Four seconds under the ask slips it for you.
- **Souls** (`souls.ts`, `forms.ts`): the hand's form changes what a cut does (Maw bites close, Blood a line, Volt arcs, Siren rings out). Tomes and two relics teach fusions (Frenzy Maw+Blood, Grinder Maw+Volt, Banshee Blood+Siren, Feedback Volt+Siren).
- **Reels** (`reel.ts`): Y top, Z left, A right, B bottom rerolls that socket; never empty, no refund, no queue. The outcome is drawn from `ctx.rng()` at the press; the strip and its teases come from a side rng, so looks never move the ride. The right paddle spends the hand on a finisher and spins four new souls. A captured wild waits for the next socket press.
- **Rites** are finishers whose recipe a tome taught; they charge from work on the cue (five minutes fill one), from work over the plan (twelve FTP-seconds of it), and from overkills and Quartets. A Rite also throws him 8 % of the gate.
- **Drafts** (`offers.ts`, `cards.ts`, `build.ts`): three cards over the running world, the gold one is taken on timeout. Card ids keep old names where only the text changed.
- **Power** is what one cut is worth with the whole build counted in: Edge plus every strike the hand throws (pulses, landed rolls, cards, thralls, Rites), each as hard as its soul fits the Demand. Strikes land on the heavy or the boss in his way (`v8.strike`), so a card that adds one is felt in the race. Shown ×10 as whole numbers (`render/hits.ts`). Heavies and bosses take `v8Growth` more per district (in steeper steps on a 20 min ride): the build has to keep up. `out/ripcord/cardlab.ts`-style runs (one card on a bare build) should never show a card at nothing.
- **Heavies**: a marked brute every 12 s of work holds him until his blows break its shield, or shoulders past.
- **Rips** throw him down the road: metres for every foe on the chain.
- **Gates and vaults** (`stakes.ts`): a district is a distance to cover in time. Missing its gate widens the War Temple's rooms. Past the gate stand two vaults (1.15× and 1.35× the gate): tithes, a wild and full rerolls, then more tithes and a relic.
- **Overkill** (`overkill.ts`): anything put on top of a surge or a sprint is paid, against the rider's own best for that long (66, 78, 90 %: Overkill, Massacre, Godslayer; ERG: rpm over the cue). Tithes, a share of a Rite, and a longer Rip.
- **Tithes and the market** (`build.ts`, `offers.ts`): gates, vaults, overkills, bosses, Rips and every Triple or Quartet he rolls pay tithes. Thirty seconds into every easy stage a market sells three cards he can afford; letting it pass keeps the tithes.
- **Boss rooms** (`arena.ts`, `boss.ts`): each fight is a race across a room, one per plate, then back the other way; the plate's suit is the Demand. Blows wind up `bossWindupS`, land, and leave the boss open. On cue he dodges; off cue it costs health and ground.
- **Health** falls only from a hit the rider can see land, never on cue. At zero he is hanged, the build is lost, a new hand is dealt; the load goes on. Read tomes stay in the codex.
- **Endings**: Fallen (all four plates and the last chase), Crippled (at least one plate), Whole.
- **Course** (`course.ts`, `archetypes.ts`, `ride.ts`): a seeded director draws stages under workout rules (zone budget, rest between hard stages) that `audit()` checks.
- **Ichor and the Forge** (`forge.ts`): gates, vaults, plates, overkills, bounties and a finished ride bleed ichor, kept between rides. The Forge opens 12 s into daybreak (and as a row in the lobby) with the next card, perk and patron. It holds back the strong half of the card pool, so every piece makes the drafts richer: over 16 rides matching the Demand fells the War Temple in 0 % with nothing forged and about a fifth with everything, holding Strain 69 % and 100 %. Measure any change to the list; locking weak cards makes the Forge a trap. Headless rides (`simOpts.minutes`) have every card.
- **Depths** (`forge.ts`): felling the War Temple at the deepest Depth opens the next. Each adds one rule by scaling tunables (`deepen`), never a watt, and pays 20 % more ichor. The same boosting pilot wins 100 % at Depth 0, 58 % at 4, 25 % at 8.
- **Patrons**: a soul to ride for. Its aspect from the start, its opposite off the wheel.
- **Bounties** (`bounties.ts`): three a ride, drawn from its number: one for the legs, one for the hand, one for the fight, judged from `summary()` counters.
- **Lobby and save** (`lobby.ts`, `meta.ts`): the only `inMenu()` phase, standing on the ride's real opening shot (`render/opening.ts`). Rows appear as they are earned; a new rider sees three lengths. `checkpoint()` opens for 4 s after a district boundary.
- **Side rngs**: combat, reels, heavies, stage suits and arenas fork their own from the seed, so a press never changes the next enemy and a render change never moves the golden.

`snapshotFormat` 11. Bump it when an older or newer renderer could not read the snapshot.

### Names

Ids stay when the words change. Districts: Bell yard = Antenna Roofs, Kennel Line = Maglev Kennels, Red Quarter = Night Market, Foundry = Bone Foundry, Ossuary = Scrapyard, (Clockwork) cathedral = The Heart. Bosses: archbishop = War Temple, market-saint = The Broker, foundry-abbot = The Foreman, ossuary-queen = The Scrap Queen, kennelmaster. Foes: monk = cultist, knight = riot enforcer, brute = hydraulic. The player never reads "magick".

## Feel (`render/run/`)

The first ride on a bike called the old version "uncanny ping ponging". These are the rules that fixed it; the measures are per 10 s of riding.

- **One route** (`choreo.ts`). He follows the level's main route and leaves the ground only for a reason: a gap, a step, a crate, his cord, a heavy blow. Every act has a start, an end and a closed-form path, so nothing is corrected or hauled back, and `predict` is the same machine run ahead. Take-offs come from ground he has; he crosses small seams; he never leaps over what holds him. `run.test.ts` keeps the ride where he once stood for nine seconds at a lip.
- **Weight.** Only the two bodies in a blow freeze, never the world. A heavy blow kicks the camera the way it goes.
- **Camera** (`camera.ts`) rides with the rider's pace, not the hero, so his acts move him about the frame. Springs with a top speed, more road ahead the faster they ride, still through jumps, framed between him and a heavy that holds him.
- **Measured**: frozen 0 % (was 8), stop-and-go 0.7 (8.7), back-and-forth on screen 3.2 (7.6), sudden speed changes 1.4 (3.5), camera reversals 2.8 (6.5), no teleports.
- **Towers** (`tower.ts`): about a quarter of the road folds into three floors. The run stays one line; the view stacks it, and a floor that runs left is mirrored about the tower's middle.
- **Boss rooms** (`arena.ts`, `duel.ts`, `slam.ts`): the boss is always toward +x and `flip` mirrors the actors. A red floor shows the ground a blow takes while it winds up. The plate (`ward.ts`) is a ring on its chest that empties and bursts.
- **Bodies**: every victim is brought to the blade by `contactAt` (`place.ts`, `strikes.ts`); foes enter by a door, over a wall or from off screen, never in view.
- **In his way** (`crash.ts`, `gateDraw.ts`, `standDraw.ts`, `props.ts`): steel shutters between stages, a district gate whose ring lights when he makes it, the heavy's shield, the boss room's doors. All cut from the paintings, tinted with the suit they ask for.

## Bosses (`render/rig/`)

- Every boss moves limb by limb, never as a whole painting. `tools/ripcord-art/limbs.py` cuts their paintings into limbs with their joints, mending what a painting hides; `limbs.ts` is the joint maths and the drawing (the outline goes under the whole body, so no line crosses a joint); `puppet.ts` is what they share (a blow's, hit's, leap's, walk's and beating's weight, falling apart); each boss's file (`broker`, `foreman`, `kennelmaster`, `queen`, `temple`) hangs it together and holds its key poses, and `foeBoss.ts` lists them in `DOLLS`. Angles are clockwise from how a limb was painted. Feet are placed and the legs bend to reach them, so they never slide. The Kennelmaster's whip is one line from his fist (`rope`: its art laid along it), sent down it from the fist, on the floor where it falls, to the wall. The Scrap Queen's throne moves by biting the floor with her blade and hauling. `puppets.test.ts` holds them all to the same rules: nothing jumps, nothing goes through the floor, limbs move by themselves between blows.
- The War Temple (`temple.ts`) has a painting, and a rig, per form: 1 to 3 walk on stilts, 4 kneels, 5 sits with its heart bared; `FORMS` holds each painting's joints, so cut one again and measure them again. Beaten down on its stilts it sinks to where form 4 kneels, so the change of form does not jump. `foeTemple.ts` is its eyes, heart, smoke and dust.
- A boss's limbs are cut to size on the road to the fight, a few every `WARM_GAP`, so no frame pays for them all.

## HUD (`leanHud.ts`, `layout.ts`, `v8View.ts`, `buildHud.ts`)

No bands: the world runs to every edge. It answers four questions: what do I do now, does my hand fit here, how is the race, what have I got.

- The ask: big watts, clock and cadence, with a word when one has to move. The word comes from the sim's `cue.fix`.
- The zone and the soul to avoid; BOOST, HEAVY or WEAK on every reel, never by colour alone.
- Every upgrade held is a badge, named as it is taken, listed from Pause or a tap.
- Nothing under 18 CSS px; the parts' share of the screen is capped by `test/v8Hud.test.ts`.
- `guard.ts` limits flashes on the finished canvas (3 a second); `scripts/check-ripcord-flash.mjs` measures it.

## Sound (`audio.ts`, `music.ts`, `reelAudio.ts`)

The score is a pure function of the snapshot: every change of load lands on a downbeat after a count-in. Missing: boss attacks, plate breaks, boss-room doors, tower doors, the cord.

## Art

Sources are gitignored under `dev/art-lab/studies/ripcord/`; only processed files ship. Run the tools with `uv run tools/ripcord-art/<name>.py`: `bestiary` (foes, bosses; `limbs` cuts the ones that move limb by limb), `hero_mj`, `props` (shield, doors, gate, shutter), `hires` then `lines` (city plates, far skylines), `gods`, `fronts` (walls, foreground structures), `icons` (cards, perks, patrons), `sigils`, `fx`, `rite`, `paint` (tiles).

## Checks

- `npx vitest run src/games/ripcord` and `npm run sim -- --all --game ripcord`.
- Endings by rider: `npx tsx scripts/ripcord-v8-sweep.ts --seeds 30 --riders demand,boost-slip --jobs 12`. At 32 min, 24 seeds: matching the Demand fells the War Temple in 29 % of rides, holding Strain in 96 %, no presses never.
- Look: `/dev/capture.html?manual=1&game=ripcord&script=follow-cue&sec=200&seed=3&opts={"minutes":32,"autopilot":"boost"}` (without `minutes` it opens the lobby; `simOpts.taps = [[t, action], …]` presses at a time). Seed 3: Roofs 0, Foundry 240 (The Foreman 480), Market 540, Scrapyard 840, Kennels 1140 (Kennelmaster 1380), Heart 1440 (War Temple 1740), Daybreak 1800. The Broker: seed 7 at 480; the Scrap Queen: seed 2 at 480. Rigs alone: `/dev/ripcord-rig.html`, `ripcord-foes.html`, `ripcord-world.html`.

## Open

- Never measured on an iPad: frame time, speaker levels. One ride so far on the KICKR.
- The bailing pilot can't slip in ERG, so that rider is untested there.
- The backdrop changes a few seconds after the district does; tower interiors are busier than the street.
