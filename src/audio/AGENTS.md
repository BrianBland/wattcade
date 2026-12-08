# Audio — Shared WebAudio Engine & Mix Discipline

All Wattcade audio flows through `src/audio/sfx.ts` (and shared voice helpers). Follow these rules whenever adding SFX presets or custom game synths.

## Core Rules
- **Single `AudioContext` + master soft limiter:** Never construct a standalone `AudioContext` in a game. Route all custom synths/music through `audioOut()` or `sfxGraph()` so global mute, external-media ducking (`ambientDucked()`), and the master `DynamicsCompressorNode` soft limiter always protect iPad/laptop speakers from clipping.
- **Global voice budget & priority:** `play()` automatically reserves a slot via `claimAudioVoice(durS, priority)`. Custom game synths must also call `claimAudioVoice(durS, priority)` before spawning oscillator/noise bursts:
  - Normal repetitive hits cap at the normal ceiling (`20` concurrent voices) so frantic swarm/frenzy moments drop excess low-priority hits cleanly instead of distorting.
  - High-priority cues (`priority: true` — boss slams, rank/milestone fanfares, warnings, UI actions) bypass the normal cap up to the priority ceiling (`32`).
- **Organic variation vs. musical tuning:** Repetitive impacts and pickups (`JITTER_SFX` or explicit `jitter` option) apply subtle randomized pitch/volume jitter (`±4%` pitch, `±6%` volume) to avoid robotic "machine-gunning". Keep `jitter: 0` on harmonic chimes, melodic combos, and UI tones so pitch intervals stay crisp and in tune.
- **Bespoke foley & TTS resilience:** When adding new game modes or setback states, synthesize distinct tactile cues (e.g., porcelain shatter, elastic twang, hydraulic hiss) rather than recycling unrelated hit presets. Never rely solely on `SpeechSynthesis` for critical gameplay callouts — iOS/Bluefy browsers may mute or throttle TTS, so always pair speech with distinct synthesized stings and bold visual cues.
- **Adaptive music follows the ride:** music intensity/layers track effort zone and game phase, and effort spikes get a musical count-in (on the beat, scheduled against `AudioContext.currentTime`, not frame time) that matches the visual telegraph.
- **Audio LOD & space:** skip sounds for off-screen or distant sources *before* calling `claimAudioVoice`, so the budget goes to what the rider sees. Custom synths may add a `StereoPannerNode` by screen x and a small Doppler pitch bend on pass-bys; keep pan subtle (±0.6) for speakers on a stand.
- **Ambience beds per locale:** a quiet looping bed per scene (wind, surf, crowd, machinery), crossfaded on scene changes and ducked under music; it makes the world feel alive for almost no voices.
- **No leaked timers or nodes:** Never leave `setInterval` or looping `AudioBufferSourceNode`/`OscillatorNode` instances running after `renderer.unmount()`. Stop, disconnect, and clear all timers/nodes cleanly in `unmount()`.
- **Node test safety:** `src/audio/sfx.ts` must remain a safe no-op when `AudioContext` is absent (headless Vitest runs in Node). Use `_resetAudioForTest()` in audio unit tests (`src/audio/sfx.test.ts`).
