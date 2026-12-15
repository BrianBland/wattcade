# Spin-Fu: promotion to a complete game

Status (2026-12-14): Phases 0–3 and the Studio Wall are done in the working tree; §7 items 1–5 are done (registry move,
`WIP_ITEMS` → `ITEMS`, card clip, summary order, NOTES). Open: §7.6 real-hardware pass, the in-game cyclist and salmon
weapon art rounds (§8), and §7.8–9. Proposal dated 2026-12-11; owner decisions are marked **Decide**.
Spin-Fu already has plenty of content: 36 acts, 10 modes, 19 locales, a director, live checkpoints and a card. What's
missing for promotion is that the game doesn't grade effort yet. That gap undercuts every achievement and reward, so it comes first.

## 1. Where it stands (measured)

Headless rides, 30 min, `runHeadless`, seeds 1–4 (the 60-min cue probe gave the same picture):

| Rider (script) | Waves | S ranks | S % | Bosses KO'd | Best combo |
|---|---|---|---|---|---|
| `idle` (0 W) | 38 | 0 | 0 % | 0 | 0 |
| `z2` (flat 0.65 FTP, 85–95 rpm) | 38–40 | 36–37 | **95 %** | 3 / 3 | 600–1,600 |
| `grind` (0.7 FTP at 65 rpm) | 39–41 | 30–33 | 80 % | 3 / 3 | 230–330 |
| `spin` (0.7 FTP at 105 rpm) | 40–41 | 37–38 | 93 % | 3 / 3 | ~900 |
| `mash` (random 0.4–1.6 FTP) | 40–41 | **40** | 98 % | 3 / 3 | 1,000–1,800 |
| `target-follow` (wave target + 5 %) | 39–40 | 37–38 | 95 % | 3 / 3 | 970–1,280 |

Findings:
- **G1: S rank means "you pedalled."** A flat zone-2 rider gets the same grade as one who answers every cue. That
  includes heavy waves asking for 1.02–1.08 FTP, sprint waves asking for 0.96–1.12 FTP and bosses asking for 1.14–1.22 FTP.
  Random mashing scores best. Grinding at 65 rpm through 100+ rpm swarm waves still earns 80 % S. This breaks the
  `src/games/AGENTS.md` rule "make target cadence/power real, not decorative".
- **G2: bosses always fall.** A z2 rider KOs every boss.
- **G3: combo is meaningless.** It runs into the thousands at z2, because only rare bonks reset it.
- **G4: the placeholder achievements don't fit the arcade curve.** `src/games/spinfu/achievements.ts` (5 entries) all
  unlock on the first z2 ride: 5 waves, 3 S ranks, a 50 combo, a boss, and 500 KOs (≈2,100 per ride).
- **G5: the achievement id prefix `sf_` is taken.** Sprocket Squadron already uses it (`sf_boss`, `sf_combo`, `sf_goldens`…).
  Spin-Fu has never awarded anything (it's in `wipGames`), so switch to `fu_` now, with no `RENAMED_ACHIEVEMENTS` entry.
- **G6: the summary is too thin to drive achievements.** It only has `score, waves, kos, bestCombo, sRanks, bosses, ratings`.
- **G7: there are no cosmetics.** `WIP_ITEMS` has no `spinfu` list.
- What's already good: the director's variety (a 30-min ride sees 34 of 36 acts), ERG fallback, live checkpoints between waves,
  and the save already tracks `pairingsCleared`, `caughtSpecies` and `discoveredSecrets`.

## 2. Difficulty standard we're aligning to

From `src/progression/NOTES.md`, the Dynamo Defense curve (#156/#179) and the Full Send and Penrose promotions (#266, #321):
- **Tiers:** easy / medium / hard / playtime, plus at most one secret. Sizes of shipped games: 7–16 achievements,
  660–1,480 bonus XP (Lighthouse 690, Penrose 850, Watershed 930, Hamster 980, Full Send 1,480).
- **Pacing:** a 30-min zone-2 ride ≈ 330 XP. A first ride unlocks about 1 item; later rides about 1 each. "First time you do X"
  is a lifetime tally. One-ride feats need a long or an excellent ride. **Nothing hard unlocks on zone 2.**
- **Check:** six consecutive 30-min z2 autopilot rides (seeds 1–6) should unlock roughly 2,1,0,1,1,0, with no hard ones.
  A rider following every cue earns the hard ones over weeks, not in one ride.
- **Rewards:** every achievement grants exactly one item. One title per game. New art for the flagship goals,
  recolours of existing art for the rest.
- **Rubber-banding** moves game difficulty, never the rider's watt target. ERG and Grade parity, plus touch-only liveness, apply to every rule.

## 3. Phase 0: make the show judge effort (required, ships first)

Ship in its own `feat(spinfu)` commits, behind tunables, before any achievement work.

### 3.1 On-cue meter
Each tick of a wave's active part (not the telegraph, count-in or curtains), the sim decides whether the rider is **on cue**. It uses
`fastCadence(bike.raw.cadence)` and `bike.ftpFraction` against the wave's band (`activeCadenceBand()`) and
`targetFtp × intensityScale`:

| Class | On cue in resistance / grade | On cue in ERG-only fallback |
|---|---|---|
| feather (recovery) | rpm in band **and** power ≤ target × `cueEasyCap` (1.25). This rewards easing off. | rpm in band |
| cruise | rpm in band **and** power ≥ target × `cuePowerFrac` (0.85) | rpm in band |
| swarm | rpm ≥ `rpmMin` **and** power ≥ target × 0.85 | rpm ≥ `rpmMin` |
| heavy | power ≥ target × `cueHeavyFrac` (0.9) **and** rpm ≤ `rpmMax` (grind, don't spin out) | rpm in band (ERG holds the watts) |
| sprint | power ≥ target × 0.9 **and** rpm ≥ `rpmMin` | rpm ≥ `sprintCueRpm` |
| boss | its sub-phase band (heavy or sprint rules) | as above |

- Forgiveness sized for BLE: ignore `cueGraceS` (2.5 s) after each cue change and a dropout under 1 s. `waveCuePct`
  is the on-cue share of the judged time.
- Publish it live: a rim gauge on the existing mode gauge (`hud()` + `overlay.ts`), green when on cue. Also show it on the
  rank stamp ("ON CUE 82 %"), so the grade explains itself (HUD honesty rule).

### 3.2 Rank = min(mode rank, cue rank)
Keep the per-mode thresholds (KOs/bonks, cuts, load %, tug rounds…). Then cap by cue: **S needs `waveCuePct` ≥ `rankCueS`
(0.8)**, A ≥ `rankCueA` (0.6), B ≥ `rankCueB` (0.35), otherwise C. There's no game over and no penalty beyond the grade,
the score bonus (`RANK_BONUS`) and the hype meter.

### 3.3 Bosses need the effort they ask for
Damage to the boss (and Counter Bomb swats) is multiplied by `clamp(effort, bossEffortMin 0.45, 1.2)`, where `effort` is
`ftpFraction / target` (ERG: `cadence / cue`). A boss still standing at the buzzer bows out ("SEE YOU NEXT ACT!"). The
wave clears normally with no KO and at most an A. Bosses never block progress.

### 3.4 Combo means clean riding
Off cue for more than `comboOffCueS` (3 s) breaks the combo, the same as a bonk. Then a combo of 150 means something.

### 3.5 Acceptance (sims, 30 min, seeds 1–6), new tunables only
Add a core script **`follow-cue`**: power = `hooks.powerFtp` + 3 %, rpm = `hooks.cadence`. It goes in its own
`feat(core)` commit; Spin-Fu already publishes both hooks.

| Rider | S % target | Boss KOs / ride | Heavy+sprint+boss S |
|---|---|---|---|
| `idle` | 0 | 0 | 0 |
| `z2` | 30–45 % (feather and on-band cruise only) | ≤ 1 | 0 |
| `grind`, `spin`, `z2-drift` | ≤ 50 % | ≤ 1 | ≤ 2 |
| `mash` | ≤ 40 % | ≤ 2 | ≤ 3 |
| `target-follow` (power, not cadence) | 55–75 % | 2–3 | most heavy, few spin |
| `follow-cue` | ≥ 85 % | 3 / 3 | ≥ 80 % of them |

Add these as `scenarios.ts` entries (z2 ceiling and follow-cue floor). Pair each with a positive baseline so neither
passes vacuously. `src/games/invariants.test.ts` stays green, including the ERG-only trainer: in ERG-only, `follow-cue`
still reaches ≥ 85 % S through cadence alone.

## 4. Phase 1: summary keys, events, save

| Key / event | Meaning | Used by |
|---|---|---|
| `sRankPct`, `cuePct` | share of waves S; mean on-cue share | Prime Time, summary |
| `heavyS`, `spinS` | S ranks on heavy waves; on sprint + swarm waves (one ride) | Heavyweight, Spin Doctor |
| `surgeKos` | Golden Surge Runners caught (outer rim, needs a surge) | Gold Rush Hour |
| `guardBreaks` | Factory Rival guards broken (`GUARD BROKEN!!`) | Guard Breaker |
| `bestEncoreS` | longest Tightrope encore | Encore! Encore! |
| `tugBestFoe` | 0–4: highest Rope Tug-of-War foe out-pulled (4 = golden Duckzilla) | Duckzilla Wrangler |
| event `boss-defeated {boss}` | normalise `boss` to the **pairing id** (today it's sometimes the enemy kind, e.g. `clutter_king` vs `boss_rival_mech`) | Quack Down!, Boss Rush |
| event `winch-catch {species, tier}` | every landed catch | Aquarium, secret |
| save `actsS: string[]`, `bossesBeaten: string[]` (+ existing `caughtSpecies`) | lifetime sets, carried into the summary as `actsSCount`, `bossesBeatenCount`, `speciesCount` (read with `tally(…, 'max')` like Dynamo's `campaignCleared`, so they count once and survive checkpoint/resume) | Showstopper, Boss Rush, Aquarium |

Achievements read only these. `progression/scenarios.test.ts` gets a Spin-Fu entry that fails if a key goes missing.

## 5. Phase 2: achievements (`fu_`, 14, 1,090 XP)

Goals are **provisional until Phase 0 lands**. Re-measure them with the six-ride z2 check and a `follow-cue` week, then
tune (rules from §2). The current five are replaced: First Act → Premiere Night (5 → 10 waves), Boss KO → Quack Down!,
500 KOs → Toybox Tornado (25,000). Combo 50 and 3 S ranks are cut: after Phase 0 those skills are judged by the
Heavyweight, Spin Doctor and Prime Time goals.

**Tuned (2026-12-13)** after Phase 0/1 landed (changes marked †; the old value is in brackets):

| Tier | id | Name | Needs | XP | Reward |
|---|---|---|---|---|---|
| easy | `fu_premiere` | Premiere Night | clear 10 waves in one show (≈ 8 min) | 40 | jersey **Showtime** (stars, `#ff3b7d`/`#ffd23b`) |
| medium† [easy] | `fu_quack_down` | Quack Down! | KO a boss before the buzzer (lifetime) | 60† [50] | feet **Duck slippers** (`ducks` kind, rubber yellow) |
| medium | `fu_surge` | Gold Rush Hour | catch 12† [60] Golden Surge Runners (lifetime) | 60 | paint **Golden Surge** (fade gold → pink) |
| medium | `fu_guard` | Guard Breaker | break the Factory Rival's guard 20† [30] times (lifetime) | 60 | hands **Rival's mitts** (`mitts`, red/white) |
| medium | `fu_boss_rush` | Boss Rush | KO all four bosses: Duckzilla, Clutter King, Rival Mech, Gator King (lifetime set) | 80 | ★ back **Salmon Katana** (new art) |
| hard | `fu_heavyweight` | Heavyweight | S-rank 4 heavy waves in one show | 80 | jersey **Title Belt** (band, purple/gold) |
| hard | `fu_spin_doctor` | Spin Doctor | S-rank 8† [4] sprint or swarm waves in one show, 3† of them sprints | 80 | eyewear **Spin shades** (`stars`, cyan/pink) |
| hard | `fu_encore` | Encore! Encore! | last 45† [30] s in a Tightrope encore | 80 | ★ hat **Teacup Tower** (new art) |
| hard | `fu_wrangler` | Duckzilla Wrangler | out-pull the golden Duckzilla in Rope Tug-of-War | 80 | ★ pet **Mini Duckzilla** (new art) |
| hard | `fu_prime_time` | Prime Time | one show of 45+ active minutes with S on 70 %+ of waves | 120 | ★ trail **Confetti** (new art) |
| playtime | `fu_aquarium` | Full Aquarium | land all 16† [14 common and uncommon] Harbor Winch catches, the two rares included (lifetime) | 80 | paint **Harbor** (fade blue → cyan) |
| playtime | `fu_kos` | Toybox Tornado | 25,000 KOs (≈ 11 rides at z2) | 80 | ★ bike **Spin-Fu bike** (new art, from the jam) |
| playtime | `fu_showstopper` | Showstopper | S-rank every one of the 36 acts on two different shows† [once] (lifetime set) | 150 | title **Showstopper** (the game's one title) |
| secret | `fu_ufo` | Close Encounter | reel in the Mystery UFO | 40 | jersey **Abducted** (galaxy, green) |

Every hard goal is a different effort skill: grinding (Heavyweight), spinning, sprints included (Spin Doctor), balance
reactions (Encore), held pull through the heaves (Wrangler) and a long, clean ride (Prime Time). Showstopper needs all of
them, across every act, twice.

### Mechanics tuned with the goals (2026-12-13)
The cue now asks for every surge an achievement needs (a **cue call**: `hooks.powerFtp` × the call, ERG-only riders
`hooks.cadence`; the dial sticker shows the call word), so riding on cue answers it and zone 2 doesn't:
- **Rope Tug-of-War (Wrangler, Showstopper):** BRACE/HEAVE is a judged `HEAVE!` call (power × `tugAnswerFtp` 1.3; ERG-only
  cue + `tugAnswerRpm` 14). Your pull is held effort (power / target, capped at `tugPullMax` 1.35, followed over
  `tugHoldS` 0.8 s on top of the 3 s power average); spinning out over the grind band slips the rope (`tugSlip` 0.6,
  "SLIPPING! GRIND!"). ERG-only: the band is a full pull, cadence over the cue only counts during the call
  (`tugErgGain` 1.6). `tugRate` 0.55 → 0.8 (`tugFoeStep` stays 0.05). Mash no longer wins rounds.
- **Duck Tug-of-War (Showstopper):** judged `PUSH!!` calls (`lanePushS` 6 s every `lanePushGapS` 7 + 0–3 s, power ×
  `lanePushFtp` 1.3; ERG-only rpm ≥ `sprintRpmMin`); mega ducks only stamp during a call. The tower is sturdier
  (`factoryLanePressureDps` 0.034 → 0.012), so z2 can't topple it before the buzzer.
- **Golden Surge Runners (Gold Rush Hour):** each runner is an optional `SURGE!` call (one every `surgeRunnerGapS` 35 +
  0–10 s, the first 8 s–one gap into an act). Grade/resistance riders catch them with power only, ERG-only riders with
  cadence (not past cue + 1.6 × `surgeRpmDelta`), so spinning off cue on heavy waves no longer catches them. GOLD RUSH!!
  in gold_rush acts brings them into reach for everyone.
- **Tightrope encore (Encore!):** the cadence cue now leans against the visible sway and gusts (`balanceCueTol` ± 8 rpm,
  `balanceCueGain` 1), the encore jitter the rider can't see grows faster (`balanceEncoreJitter` 0.012 → 0.034).
- **Harbor Winch (Aquarium, UFO):** the two rares weigh 1.0 (was 2.0), ≈ 1 % per catch each.
- **Showstopper:** the save keeps `actsS2` (acts S-ranked on two different shows; `actsSNewRide` rides in checkpoints) and the
  summary reports `actsS2Count`. New summary key `sprintS` (S on sprint waves) for Spin Doctor.
- Cue calls start or end with a short reaction window (`cueCallGraceS` 1.2 s) instead of the full cue grace.

### Measured (2026-12-13, carried save, 30 min unless noted)
| Rider | Unlocks per ride (1–6) |
|---|---|
| `z2` | premiere (+ UFO, luck) · — · surge · — · guard · — |
| `z2-drift` | premiere · — · surge · — · guard · — |
| `grind` | premiere · — · — · surge (+ UFO) · — · — |
| `spin` | premiere · — · — · surge, guard · — · — |
| `mash` | premiere, quack_down · surge · guard · — · UFO · boss_rush |
| `follow-cue` (7 × 30 + 1 × 50 min) | premiere, quack_down, surge, heavyweight, spin_doctor (+ UFO) · guard, wrangler · boss_rush, encore · aquarium, showstopper · — · — · — · prime_time (50 min) |
| `follow-cue`, ERG-only | premiere, quack_down, surge, heavyweight, spin_doctor · guard, boss_rush, wrangler, showstopper · encore · — · — · — · — · prime_time |

No hard achievement on `z2`, `z2-drift`, `grind`, `spin` or `mash`. Per encounter, follow-cue out-pulls the golden Duckzilla
in ≈ 17 % (grade) / 30 % (ERG-only) of tug acts and lasts 45 s in the encore on about half its rides (z2 16–29 s). A
30-min z2 ride lands the UFO ≈ 8 % of the time; a full Aquarium took 7–21 z2 rides (mean ≈ 13).

Decided (2026-12-11): the title is **Showstopper**. Open: whether the secret UFO should grant a pet UFO recolour instead
(pets have no recolour today, so it's a jersey).

## 6. Phase 3: cosmetics

**Done (2026-12-14):** recolours (r1a show palette) and the five flagships are ported; the 14 items are in `ITEMS`.

- `WIP_ITEMS.spinfu` in `src/cosmetics/catalog.ts` gets the 14 items above. On promotion they move into `ITEMS`
  (`cosmetics.test.ts` enforces one item per achievement, one title, and no shipped game left in `WIP_ITEMS`).
- **Flagships (new art, 5):** Teacup Tower (hat, `hats.ts`), Mini Duckzilla (pet runner, `pets.ts`), Salmon Katana (back,
  a new `kind` in `outfit.ts` `drawBack` + shelf art), Confetti (trail, `trails.ts`), Spin-Fu bike (`bikes.ts`).
  They're chosen in the Art Lab jam (§8). Each one must read at 24 px and pass `scripts/check-wardrobe.mjs` (worn, shelf,
  four crank phases).
- **Recolours (9):** existing kinds and patterns in the show palette (pink `#ff3b7d`, gold `#ffd23b`, cyan `#38e8ff`,
  stage purple `#2a1442`). Golden Surge must not duplicate Full Send's Gold Rush (`#ffd23b`/`#fff3a0` glow), hence the pink fade.
- Optional, after promotion: the rider's equipped flagship appears in the show (the teacup tower on the waiter, the
  Duckzilla pet cheering at the tug). That puts the rider's cosmetics in the world (GAME_POLISH, social presence).

## 7. Phase 4: promotion checklist (the "more things")

**Status (2026-12-14):** 1–5 and 7 done; 6 open (needs the rider); 8–9 not started.

Required:
1. Move `spinfu` from `wipGames` to `games` (`src/games/registry.ts`). Update `src/shell/arcade.test.ts` order,
   `cards.test.ts` fixture and `progression/scenarios.test.ts` (`unlocked('spinfu', …)`, `counted(…)`).
2. **Card clip:** add a `shell/cards/shots.ts` entry (a heavy-wave smash or the tug-of-war at ~4 min, `follow-cue`).
   Done: `follow-cue` seed 12 at 203 s, the 100t Mallet smashing a MEGA VENDER (clips stay deploy-time build output).
3. **Progress line:** it shows `cleared/36 acts`. Change it to `S/36 acts` (the Showstopper progress) and add `catches/14`.
   Done: `n/36 acts · n/16 catches` (acts S'd on two shows; the Aquarium grew to 16).
4. **Summary order:** score, S-rank %, on-cue %, waves, bosses KO'd, best encore / tug foe when played.
   Done via `module.summaryDisplay` (shell `summaryDisplay.ts`).
5. `NOTES.md`: drop "Under-construction", record the Phase 0 rules and the achievement curve, add `## Art direction` from the jam.
6. Real-hardware pass (KICKR CORE in resistance mode + ERG-only fallback): do heavy waves feel reachable at the
   calibrated level, and does the on-cue gauge read from 2–3 m?

Recommended, any order after promotion:
7. **Studio Wall:** the arcade card's detail (or a between-show panel) shows the 36 act posters, lit gold when S'd, plus
   the 16-catch Aquarium. These are the long-goal trackers for Showstopper and Aquarium; today the only feedback is a progress bar.
   Done (Art Lab r2a without the chasing bulbs), seen inside the game rather than from the overworld (2026-12-14):
   - **Before a run:** every fresh show opens backstage (sim phase `lobby`, `inMenu()` true only there): the curtains
     stay shut, the wall fills the screen above the HUD (`render/backstage.ts`) and a meter fills while the rider spins
     at `lobbyStartRpm` (50) for `lobbyStartS` (2 s; it drains when they stop), or A / the Start show touch button starts
     at once. No resistance backstage; the first act is already picked behind the curtain, so the seed's show is the same.
     A rider's first show gets a short welcome card instead of an empty wall (`lobbyFirstStartS` 1.2 s). Live resume skips it.
   - **After a run:** the shell's post-ride Summary shows the game's `detail` panel under the stats; Spin-Fu's wall
     highlights what the show added (`NEW S!` / `2ND S!` posters from `wave-clear.newSeal`, `NEW` catches from `winch-catch.first`).
   - The arcade's "Studio Wall ›" button / Y shortcut is gone.
8. **Coach tips** for the commonest miss (e.g. "Heavy act: shift up and grind under 80 rpm") through the shell Coach,
   at most once per ride.
9. **Intensity choice** (Easy / Normal / Hard → `intensityScale` 0.85 / 1.0 / 1.15) at the first curtain. This is what
   Dynamo Defense does. Achievements count on every intensity, because the targets already scale with FTP.

Decided (2026-12-11): the **Studio Wall (7) blocks promotion**. 8 and 9 follow after.

## 8. Art jam (flagships)

Studies (local scratch, gitignored): `dev/art-lab/studies/spinfu/{teacup-hat,duckzilla-pet,salmon-katana,confetti-trail,spin-cycle-bike}`,
sharing `studies/spinfu/kit.ts`. The kit draws the real rider pipeline on a game-show stage at 5× (portrait), 2× and 1×
(in-world) and in the Locker tile. Hats and bikes register into the real `HATS`/`BIKES` tables. Pets, trails and back
items draw at the exact rider anchors.
Recolours are in the jam too (study `spinfu/recolours`: palette directions applied to all 9 at once).
Fleet jam, round 1: three sketchers (Claude Haiku 5.5, Gemini 4 Neon, GPT-6.1 Terra), each aimed at a different corner
per item (`jam/r1-directions.json`). They're cross-reviewed, then the director builds 2 finals per item. Review with
`npm run art -- serve` → `?study=spinfu/<name>`. When an item gets a ♥, port it into `src/cosmetics/draw/*`.

**Picks (ported):** recolours r1a show palette; Teacup Tower r2o1, Mini Duckzilla r3o2 (golden pixel boss), Salmon Katana
r3o2 (greatsalmon), confetti r2s3, Spin-Fu bike r2s2 (buzz-prop rig); rank stamp r1b; Studio Wall r2a minus the chasing
bulbs. **Still in review:** the in-game cyclist and the in-game salmon weapon (`render/models.ts`).

## 9. Commit plan (straight to main, one area per commit)

Status (2026-12-14): all eight are prepared in the working tree, not yet committed.

1. `feat(core): add follow-cue headless script`
2. `feat(spinfu): grade waves on staying on cue` (on-cue meter, rank cap, gauge, rank-stamp line, scenarios)
3. `feat(spinfu): bosses take the effort they ask for` + `feat(spinfu): off-cue riding breaks the combo`
4. `feat(spinfu): report surge, guard, encore, tug and catch stats` (summary keys, events, save sets)
5. `feat(spinfu): achievements on the arcade curve` (ids `fu_`, still off while in `wipGames`)
6. `feat(cosmetics): spin-fu rewards` (recolours + flagship art, in `WIP_ITEMS`)
7. `feat(spinfu): studio wall backstage before each show` + `feat(shell): show a game's detail panel on the ride summary` (required before 8)
8. `feat(spinfu): open the show in the arcade` (registry move, `WIP_ITEMS` → `ITEMS`, card clip, tests)
