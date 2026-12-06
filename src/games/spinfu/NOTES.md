# spinfu (Spin-Fu)

CONTRACT-REQUEST: none. Under-construction game (`wipGames`, `snapshotFormat: 13`): zero-button 3D Katamari toybox × WarioWare cycling workout.

## Architecture
- `sim/`: deterministic, pure TypeScript (no DOM/Three/Preact).
  - `roster.ts`: data-driven catalog of 26 pairings across **9 distinct bike-powered gameplay modes** (`orbit`, `conveyor`, `chomp`, `winch`, `loading`, `factory`, `balance`, `launcher`, `climb`), 5 `WaveStructure` archetypes (`steady`, `gold_rush`, `double_time`, `mega_target`, `boss`), and 6 weight classes (`feather`, `swarm`, `cruise`, `sprint`, `heavy`, `boss`). Chill recovery breaks (`loading_buffer`, `laundry_spin`, `vinyl_dj`) sit right in the ordinary `feather` rotation; Inverted Factory Siege (`factory_ducks`, `factory_vending`) flips offense & defense; and PR D adds Waiter Tightrope Balance (`waiter_tightrope`), Bike Carnival Slingshot (`bike_slingshot`), and Bike Piano Hoist (`piano_hoist`).
  - `resistance.ts`: FTP-calibrated FTMS resistance curve (`ftpFraction ≈ k · level% · (rpm / 85)^alpha`), learned in log-space from `cadence3s` and persisted in `profile.gameData.spinfu.calK`. Falls back to ERG only when a trainer lacks resistance mode.
  - `director.ts`: endless workout director with progressive FTUE warmup pacing (`orbit` `steady`/`gold_rush` first before Episode 1+ weaves in chill recovery breaks, twists, factory siege, tightrope balance, slingshot, and piano hoist) and soft last-mode contrast so all 9 modes and 26 pairings rotate naturally.
  - `sim.ts`: point-in-time cadence (`bike.raw.cadence` fast-smoothed `liveRpm`), 1:1 crank-to-weapon spin mirroring, generous spin-up grace, synchronized curtain choreography, swept-arc orbit defense, front-wheel conveyor cutting, 2-act alligator chomping, 16-item weighted Harbor Winch fishing (`caughtSpecies[]`), chill recovery breaks, Inverted Factory Siege, Waiter Tightrope Balance (sweet-spot cadence platter stacking), Bike Carnival Slingshot (charge & auto-fire bowling/duck strikes), and Bike Piano Hoist (heavy-torque vertical climb with gravity slip).
- `render/`:
  - `locales.ts`: 19 living reactive Katamari diorama locales with **dual stagecraft** (circular turntables for orbit/boss acts + widescreen edge-to-edge linear dioramas for all linear stages including `laundry`, `lounge`, `factory`, `bigtop`, `range`, and `tower`).
  - `models.ts` + `renderer.ts`: inverted-hull cel-outline `ShaderMaterial`, 4-band cel shading + `PCFSoftShadowMap` + `ACESFilmicToneMapping`, stylized cyclist & bike rig (always starring the cyclist on their bike — including riding the circus high-wire balancing a wobbling silver platter, winding a carnival slingshot, and pedaling an apartment-tower grand-piano pulley!), allocation-free `FxGeoBank` + pools, and shader pre-warming in `prepare()`.
  - `overlay.ts` + `fonts.ts`: self-hosted `Barlow Condensed ExtraBold Italic`, seamless stage curtains, anime impact frames, weapon-matched hit VFX, spirit-level balance gauge, slingshot tension gauge, piano hoist floor gauge, factory charge bar, chill recovery marquees, and HUD-safe insets (`layout.ts`).
  - `audio.ts`: reactive 6-mood WebAudio Game-Show BGM step-sequencer + per-locale procedural ambience beds (`bigtop` calliope, `range` carnival bells, `tower` piano notes, etc.) routed exclusively through `audioOut()`/`sfxGraph()`.


