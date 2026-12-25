# HAMSTERGRID (hamster)

CONTRACT-REQUESTs: none. Also touched `src/games/registry.ts` (added the module).

## Layout
- `sim/data.ts`: content (24 generators in 8 eras, 5 upgrades each, legs, boredom upgrades, specials, peptides, vibes, news, units).
- `sim/econ.ts`: pure math: generator i outputs `out0·outStep^i` W and costs `cost0·costStep^i·growth^owned`. Also `fmtJ/fmtW`, Kardashev rating `(log10 W − 6)/10`, and "≈ N toasters".
- `sim/sim.ts`: `createHamsterSim(ctx, { autopilot?, preset?: { gens, bank } })`. The renderer gets `send({type:'tab'|'row'|'accept'|'inject', i})`.
- `render/draw.ts`: primitives (rounded rects, shaded hamster with run cycle, 3D-ish wheel). `render/scenes.ts`: one scene per era plus Gerald Cam; the Startup office lives in `render/startup.ts` (window wall, treadmill desks, Gerald Capital glass room, influencer set, kombucha bar) and late-era hardware in `render/utility.ts` (dam, turbines, substation, pylons), `render/mega.ts` (Alps, cooling towers, glass-tube collider, tokamak, crane, crew) and `render/cosmos.ts` (rotating globe, core cutaway, Moon colony, Sun, Dyson swarm, Mercury, spiral galaxy, black hole, Big Spin). `render/backdrop.ts` caches static layers (`layer`) and transformable sprites (`blit`) in offscreen canvases; `clearLayers()` runs on unmount. `render/renderer.ts`: glass HUD cards, shop panel (icons, cost pills, ETA, afford bars), events, toasts, ticker, particles, vibes, sfx cues.

## Rules (all numbers are `hamster.*` tunables)
- Output = (hamsters × zoneEff × union gate + your watts × 2^legs) × Mind-Numbing × milestones (+1% each) × karmic seeds (+5% each) × active effects.
- Union rule: hamsters produce nothing when your cadence < `unionCadence` (35 rpm). There is no offline progress.
- Mind-Numbing: builds `monoGainPerMin` in steady Z2 (40% rate if cadence wobbles more than `steadyRpm`). Decays below or above Z2. Frozen during events and BPC-157. Cap is 2 plus boredom upgrades (max 10).
- Golden hamster every 150–300 s, 25 s window, 6 s at Z4+ to catch → frenzy ×7, lucky lump, quad storm (legs ×777), or a free vial.
- Short events (golden, strike, rage) use `max(effortZone, powerZone)` because HR lags too much, and their `hud().targetZone` has `source: 'power'` so the shell bar switches to power and shows the watts needed.
- Spin class (unlocks at 5 hamsters, every 6–10 min): 45 s window, 20 s at ≥ `spinRpm` (95) → hamsters ×3 for 90 s. `targetCadence` drives the HUD rpm chip (also 50 rpm during trials; none otherwise).
- Strikes (era ≥ 2, every 15–25 min): 20 s warning, then 60 s with hamsters at 10% and +3% grade (`strike` effect). 35 s at Z3+ breaks the strike → ×3 hamsters for 3 min plus a lump.
- Clinical trials (era ≥ 3, every 20–30 min): offer (Z to accept) → 180 s ERG at 0.8 FTP (`trial` effect, priority 2) → lump + free peptide.
- Peptides: costs scale with the current rate. Tolerance (+1 per use, −1 per 8 min) shrinks the bonus. Trenbalone has a 30% chance of roid rage (hamsters at −25%; sprint Z4+ for 8 s).
- Resistance: sim mode, `inertia` effect adds +0.15% grade per era, virtual gears on both hoods.
- Reincarnation: seeds = floor(cbrt(lifeEnergy / 1e27)). Requires a double press. Keeps vibes, milestones and unlocks.
- Autobuyers (specials): HR buys upgrades, spending ≤ 25% of the bank. Wholesale Seed Contract (era 1) makes B (×10) generator buys 10% cheaper; single buys stay full price. Legacy saves may still contain `sp:manager` (the retired Middle Manager autobuyer); it is dropped on load with no refund.
- Controls: ◀▶ tab, ▲▼ row, A buy/toggle, B buy ×10, Y re-dose the last peptide, Z accept trial; shifters are gears. Tap a tab or row (tap again to buy).
- Save `HamsterSave` v1 via ctx.save: every 30 s, 3 s after a purchase, and on dispose.

## Balance (autopilot greedy buyer, z2 = 0.65 FTP of 200 W, no sprints/peptides)
- Era 1 at 12 min, era 2 at 1.15 h, era 3 at 2.49 h, era 4 at 3.63 h, era 5 at 5.08 h, era 6 (Star) at 6.94 h, Dyson Swarm Wheel at 8.59 h, galaxy at 9.56 h, Kardashev 2 at 11.45 h.
- After Middle Manager was removed, the same run reached Kardashev 2 in 5.24 h because autopilot no longer wasted spare energy on cheap generators. To restore a ~10–11 h climb without an autobuyer, the ladder was retuned: `cost0` 400 → 450, `costStep` 13 → 13.8, `growth` 1.15 → 1.22 (`outStep` stays 11). Era 1 is allowed to run to 12 min (up to 15 min was acceptable) so mid and late eras can stay close to the old `main` curve. Wholesale Seed Contract is still priced at 6× Ferret Turbine base cost; with the new `cost0`/`costStep` that is 97.9 MJ (was 68.5 MJ). The 10% ×10 discount is a little more valuable with the higher growth rate, and it still does not affect this autopilot run (one-at-a-time buys).
- Re-run: `npx tsx src/games/hamster/test/balance.ts 14 z2` (about 30 s).

## Testing
`npx vitest run src/games/hamster`: econ, buy/union/mono/save/market/rebirth via a scripted pad, and the 7 scenarios.

## Known gaps
- The illustrated industrial pass has retained Chromium captures and review instructions in `docs/visual-polish/hamster/README.md`. Shop/tab icons are custom Canvas illustrations; some HUD/event icons remain emoji. Physical iPad/Bluefy verification is pending. Font is ui-rounded (SF Pro Rounded on iOS), falling back to system-ui.
- No new sfx: it reuses `src/audio/sfx.ts` names.

- HUD insets: `render/layout.ts` lays scene + panel out above `insets.bottom` (tested); the last pixel rows are stretched under the HUD band so backgrounds stay full-bleed.
- Shared controller HUD opts Z into a Trial offer indicator during offers. Touch keeps Buy ×10 in generators and Re-dose when unlocked. Swipe/drag/wheel scroll the list; row taps buy on release and drags/cancel never buy. Controller selection re-centers the list; native tab/row/trial taps replace duplicate buttons.

- Completed visual pass: `render/art.ts` supplies custom inventory art, `render/machinery.ts` draws workshop equipment, and `render/orbital.ts` carries those materials into space. Current eight-era gallery and verification: `docs/visual-polish/hamster/README.md`.
- `render/ticker.ts` is a side-scrolling crawl (`TICKER_SPEED` px/s): each headline enters from the right and leaves on the left before the newest pending one starts; with nothing new it loops. Tap the 44 px news strip to pause/resume; this does not pause riding or event cards.
- Workforce art: `render/critters.ts` (gerbil with tail, tricolour guinea pig on a treadmill, bounding ferret; gerbils wear hard hats/vests, guinea pigs sweatbands), `render/gym.ts` (upright front-facing lifters: press/squat/deadlift/curl cycle per gym, mirror strip + 24H sign; bars rest on floor/rack when stopped), `render/turbine.ts` (full-width coiled glass pipes with brass collars and an inline turbine). Animals vary per slot via `quirk(seed)` in `draw.ts` (coat shade, size, ears, markings; guinea pig palettes, ferret coats). Smoke-tested in `test/art.test.ts`. Capture: `docs/visual-polish/hamster/complete/garage-workforce.png`.
- Power profile: golden hamster / roid rage count while `ftpFraction ≥ profileBurstShare` 0.55 × your best for `goldenCatchS`/`rageNeedS`, clamped 0.91–1.6 FTP; toasts and HUD show the watts. Without a hard effort near the length (or `profileBursts` off): power/effort Z4+ as before.

- Energy values never animate their size (no bank-counter bounce on purchase, no grow-in on the `+J` popups): riders read it as flicker.
- Canvas labels on props pass `maxWidth` to `fillText` and sit on a plate at least that wide.

- Props that stand for a generator (turbines, towers, collider ring, Dyson panels, orbital ring, stations, dam, tokamak) are drawn only once it is owned; never pad a count with a baseline. A dashed `planned()` outline may mark the spot.

- Late-era art pass (2026-12-10): Utility through Galaxy redrawn. Static scenery (mountains, skyline, starfields, sun disk, galaxy) is painted once per size into an offscreen canvas, so the scenes carry more detail at the same frame cost as Garage/Startup. Every generator has its own prop, drawn only once owned: substation yard, Hamster Dam (hamsters tumble down the spillway), ridge turbines; cooling towers + reactor counter, the LHW glass tube with hamsters in it, the tokamak (plasma window); continental wheels on a real rotating globe, the core cutaway, Moon domes; Earth's orbital ring, chomped Mercury with tugs, hex Dyson collectors; arm stations, a Kerr black hole with a wheel on the ergosphere, and the Big Spin rim with ghost Gerald.
- Legs: `hamster()` and `gerbil()` use `rodentLeg()` in `draw.ts`: two-bone IK (hind knees forward, front elbows back, `LegSpec` proportions) from the bobbing body to a paw that pivots on its ball, peeling the heel up at push-off and landing flat. Outlines of both segments are drawn before fills so joints have no seam; the hind leg tucks under a `haunch()` filled with the body's own gradient. Guinea pigs keep stubby one-piece `limb()` legs. Gerbil coat hue variation is damped (×0.3) so none turn olive.
- `hamster()`, wheels and critters restore the caller's `globalAlpha` (they used to reset to 1), so faded runners stay faded.
- Generator rows show `×10 · price` under the single price once ten are affordable (`ShopItem.ten`, the same number B charges).

## Polish log
- **2026-12-08 (Loop 3)** — Lenses: Feel, Interface, Look, Audio, Resilience, Testing.
- **Shipped:** (1) Honest personal watt targets, live `X/Ys` progress & ON TARGET state on Golden/Rage event cards + distinct spin/trial/golden audio cues; (2) `fastCadence()` (`hamster.cadenceTauS`) wake-up & wheel feel, visible panel buy sparks (`uiParts`), `damp()`/`createSpring()`/`createTrauma().offset()`, and full `reducedMotion` parity (static ticker, crossfade era swap, steady rage vignette); (3) Clipped shop icon frames + `ferretRunIcon` framing, and ticker/shelf-safe `garageStage`/`geraldStage` geometry.
- **Backlog (top 3):** (1) Implement `checkpoint()`/`resume` (`liveCheckpoint`) for mid-ride live sim swaps; (2) Raise `Latest unlock ↓` hit target to ≥44 px and enlarge 2–3 m HUD subtitles; (3) Gate `ControlHint.active` for `b` (×10) and `y` (re-dose) on actual bank affordability.
- **Device pass:** Verify iPad/Bluefy 2–3 m legibility of event cards & HUD readouts while sprinting, tactile feel of fast-cadence wake-up on real KICKR CORE BLE cadence packets, and touch drag/tap scrolling at 120 Hz.
