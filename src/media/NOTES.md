# media — music core (SPEC §5.6)

CONTRACT-REQUEST: (#64) add optional `MediaCoverage {t0,t1,rhythm,structure}` and `MediaTimeline.coverage?: MediaCoverage[]` + `MediaTimeline.frozenUntilS?: Seconds`, and optional `MediaContext.announce?(id: string, t: Seconds): void`. Additive/optional; full-file timelines omit them (meaning fully analysed, nothing frozen). Needed so music games can tell unanalysed from weakly-analysed audio, skip mandatory cadence challenges on uncertain rhythm, and keep announced cues fixed across rolling revisions. — Approved by the owner and applied in this PR (#64 PR 3).

## Pure (Node + browser, tested)
- `analysis/`: `analyzePcm(pcm, sr)` → `SongAnalysis` (types.ts). Own FFT (2048/512 Hann) → per-frame band energy, log-flux, mel, peak chroma
  (`features.ts`); onsets (moving median + MAD + floor; low band drops peaks under `LOW_ONSET_FLOOR` 0.12 of its strong peaks, the faint bass/pad flux that is not a kick: low-band F 0.7 → 0.94–1 on synth truth, analysis v2), tempo (autocorr comb + 120 bpm prior, then fine comb), Ellis DP beats with
  anchor regularisation over quiet parts (`rhythm.ts`); downbeats (low flux + harmonic change), key (Krumhansl), intensity/band curves,
  sections (bar SSM Foote + energy novelty, prominence peaks ≥ 8 bars apart, labelled by energy tiers), phrases, preview spectrogram (`structure.ts`).
  Bump `ANALYSIS_VERSION` when output changes (cached analyses are recomputed).
- `synth/`: `makeScore(style, seed)` (edm/rock/ambient), `renderScore` (PCM), `scoreAnalysis` (exact truth), `synthQueue/synthTimeline(spec)`.
- `mix/plan.ts`: `planMix(items, 'continuous'|'automix'|'crossfade')` → entries (program→song segments, gain/EQ automation, echo) +
  transitions. Automix: out at a phrase in the last 25–90 s (outro preferred), in on the next song's first downbeat, tempo matched
  (≤ ±8 %, half/double allowed), bass swap at the midpoint, rate eased back over 16 bars; falls back to echo-out (tempo too far /
  no out point) or crossfade (no beat grid). `mix/timeline.ts`: `buildTimeline(plan, items)` → `MediaTimeline` (ownership switch at
  the bass swap / crossfade midpoint; curves gain-blended; near-duplicate beats merged).
- `clock.ts`: `ProgramSync` (trim: 1 ± 2 %, 0 = hold when the sim is ahead / audio stalled, 4 = catch up).
- `library/tags.ts` (ID3v2.2–2.4, MP4 ilst, FLAC), `library/palette.ts` (k-means art palette, key fallback), `rating.ts` (`rateQueue`).

- `online/freeze.ts`: rolling coverage and cue freezing (#64). `songCoverage` → `MediaTimeline.coverage` (one span per analysed window: `rhythm` = beat-grid regularity × tempo agreement × density, `structure` = least-seen share of the overlapped sections). `freezeMerge(prev, next, horizon)`: events/onsets/sections/curves before the horizon never change; `freezeHorizon` is monotonic, ≥ playhead + 3 s over analysed time, and past every `announce(id, t)` cue (first announcement of an id wins). `RollingQueue` applies both on every revision; whole-file timelines omit `coverage`/`frozenUntilS`.

## Browser
- `library/library.ts` `MediaLibrary`: import (sha256 dedupe, tags, art) → background analysis queue (decode → worker) → IndexedDB
  (`library/store.ts`: meta / analysis / blobs DBs; `MemoryStorage` for tests). Demo set: 6 synth songs ("Generated"), always ready.
  `library/samples.ts`: 9 curated Creative Commons tracks on archive.org (CORS-open), `sampleSongs()` / `downloadSample(id)` → stored
  and analysed like local files, with `credit` (shown in the picker, Music Lab and `MediaSongSpan.credit`).
- `analysis/worker.ts` + `client.ts`: analysis and synth→WAV off the main thread. `player/decode.ts`: 22.05 kHz mono decode for analysis.
- `analysis/long.ts`: an MP3 or WAV of 15 minutes or more is decoded and analysed a minute at a time (whole, an hour is 1.4 GB of raw sound), with the
  result of the whole song. `player/cut.ts` copies whole frames and gives up on any file it does not fully understand; the parts must sound like the file's
  own opening and like each other where they meet. In any doubt the song is decoded whole, as every shorter one is.
- `player/engine.ts` `MixEngine`: decoded AudioBuffers (current + next, ~85 MB each) on AudioBufferSourceNodes → low/mid/high EQ →
  gain (echo send). `player/schedule.ts` (pure, tested) turns a plan entry into sample-accurate start/offset, playbackRate ramps (pitch
  follows tempo, turntable-style), gain/EQ automation and echo. Program clock = AudioContext clock. Not <audio>: Safari is choppy at
  rate ≠ 1 through Web Audio (WebKit 240405). `preload()` decodes the first song during the countdown.
  `positionS()` subtracts output latency + `wattcade.media.latencyMs`. Call `unlock()` from a gesture (iOS).
- `player/songPieces.ts` `SongPieces`: a queue with a song of half an hour or more that was analysed in parts (`SongAnalysis.cut`) plays through the engine's ranges: that song in
  pieces of a minute, three minutes ahead on the audio clock, its file held in memory; the other songs whole, 40 s ahead. A piece that fails three times
  brings back the whole decode. Any other queue never makes one.

## Integration
- Core: `createGameSession({ media: { timeline } })` → `ctx.media` (position runs once the sim leaves `inMenu`); `session.media.setTrim()`.
  `runHeadless({ media: { synth: {...} } | { timeline } })`; media games default to one synth EDM song. Scenarios may set `media`.
- Shell: launching a game with `requires.media` opens `shell/media/MediaPicker` (queue persisted per profile); GameHost loads the plan,
  starts the music at GO, and locks the sim with ProgramSync (idles the session while music buffers). `/media-lab.html` = Music Lab.

`npx vitest run src/media src/core/media.test.ts src/shell/media`. Streaming clock/reserve behavior uses inert audio nodes in unit tests;
the engine's Web Audio scheduling is checked with Playwright in the Music Lab.
Online: ≤12 h, app-wide config; `RollingQueue` loads/merges overlapping 30s windows, evicts PCM, fixes estimated crossfades.
Every landed window rebuilds song structure, road and the timeline past the frozen point from scratch on the main thread, mid-ride. Keep each step in line with the music's length, never its square (`test/streamedCost.test.ts` counts), and keep no results between windows: kept ones go stale as soon as an event is edited in place.
The default analyzed buffer is 180s (120–240s); old shorter preferences migrate to 120s.
`MixEngine.load(plan, ranges)` schedules chunks, holds clocks below 90s analyzed lead, and resumes at 120s (clipped at queue end).
Game FX (`setFx`): smooth lowpass (`degrade`) and a band split (`bands`, `player/bandSplit.ts`: LR4 at 250 Hz / 3.5 kHz, −36 dB floor, dry bypass while all bands are full). Setup: docs/CADENZA_STREAMING.md.
