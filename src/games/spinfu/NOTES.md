# spinfu (Spin-Fu)

CONTRACT-REQUEST: none. Under-construction game (`wipGames`, `snapshotFormat: 14`): zero-button 3D Katamari toybox × WarioWare cycling workout.

## Architecture
- `sim/`: deterministic, pure TypeScript (no DOM/Three/Preact).
  - `roster.ts`: data-driven catalog of 26 pairings across **9 distinct bike-powered gameplay modes** (`orbit`, `conveyor`, `chomp`, `winch`, `loading`, `factory`, `balance`, `launcher`, `climb`), 5 `WaveStructure` archetypes (`steady`, `gold_rush`, `double_time`, `mega_target`, `boss`), and 6 weight classes (`feather`, `swarm`, `cruise`, `sprint`, `heavy`, `boss`).
  - `resistance.ts`: FTP-calibrated FTMS resistance curve (`ftpFraction ≈ k · level% · (rpm / 85)^alpha`), learned in log-space from `cadence3s` and persisted in `profile.gameData.spinfu.calK`. Falls back to ERG only when a trainer lacks resistance mode.
  - `director.ts`: endless workout director with 2-Act boss cadence (boss every 12 waves), progressive FTUE warmup pacing, and a **true per-class least-played-first shuffle bag** (`playCounts` persisted in `checkpoint()`/`resume`) so every stage in a class plays before any repeats while contrasting modes on ties.
  - `sim.ts`: point-in-time cadence (`bike.raw.cadence` fast-smoothed `liveRpm`), 1:1 crank-to-weapon spin mirroring, generous spin-up grace, synchronized curtain choreography, swept-arc orbit defense, front-wheel conveyor cutting, 2-act alligator chomping, 16-item weighted Harbor Winch fishing (`caughtSpecies[]`), chill recovery breaks, Inverted Factory Siege, Waiter Tightrope Balance, Bike Carnival Slingshot, and Bike Piano Hoist with bespoke `HitStyle` foley emissions.
- `render/`:
  - `locales.ts` + `textures.ts`: 19 living reactive Katamari diorama locales with dual stagecraft (circular turntables + widescreen linear dioramas) and **100% procedural `CanvasTexture` floors** (including tiled `laundryTile`, `loungeWood`, `factoryFloor`, `bigtopFloor`, `rangeGrass`, `towerStreet`, `officeCarpet`, `sawmillYard`).
  - `models.ts` + `renderer.ts`: inverted-hull cel-outline `ShaderMaterial`, 4-band cel shading + `PCFSoftShadowMap` + `ACESFilmicToneMapping`, stylized cyclist & bike rig, allocation-free `FxGeoBank` + pools, and shader pre-warming in `prepare()`.
  - `overlay.ts` + `fonts.ts`: self-hosted `Barlow Condensed ExtraBold Italic`, seamless stage curtains, anime impact frames, weapon-matched hit VFX, mode gauges, and HUD-safe insets (`layout.ts`).
  - `audio.ts`: reactive 8-mood WebAudio Game-Show BGM step-sequencer (adding `lounge` for chill breaks and `circus` for tightrope/slingshot), bespoke WebAudio foley for every `HitStyle` (`gust`, `tickle`, icy `fish`, `stamp`, `plate_smash`, `twang`, `piano_slip`, `bubble_pop`, `vinyl_groove`), and per-locale procedural ambience routed exclusively through `audioOut()`/`sfxGraph()`.


