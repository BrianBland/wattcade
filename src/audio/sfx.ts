// Tiny WebAudio synth for game sound effects. No assets; every sound is a short recipe.
// Renderers import this (browser-only). Safe to import in Node: nothing runs until play().
import { loadFlag, saveFlag } from '../debug/flag';


/** `atk`: fade-in seconds (swells); `vib`: frequency modulation (FM chirps, warbles) as LFO Hz and depth in Hz; noise `f1` sweeps its filter. */
interface Tone { type: OscillatorType | 'noise'; f0: number; f1?: number; dur: number; vol: number; delay?: number; q?: number; atk?: number; vib?: { hz: number; depth: number } }
const R = {
  shoot: [{ type: 'square', f0: 880, f1: 440, dur: 0.06, vol: 0.12 }],
  shootHeavy: [{ type: 'sawtooth', f0: 300, f1: 90, dur: 0.12, vol: 0.16 }, { type: 'noise', f0: 1200, dur: 0.08, vol: 0.12 }],
  zap: [{ type: 'sawtooth', f0: 1800, f1: 300, dur: 0.09, vol: 0.1 }],
  flame: [{ type: 'noise', f0: 700, dur: 0.12, vol: 0.08 }],
  hit: [{ type: 'square', f0: 220, f1: 110, dur: 0.05, vol: 0.1 }],
  crit: [{ type: 'square', f0: 1320, f1: 660, dur: 0.07, vol: 0.12 }, { type: 'noise', f0: 3000, dur: 0.05, vol: 0.08 }],
  kill: [{ type: 'triangle', f0: 520, f1: 130, dur: 0.14, vol: 0.18 }, { type: 'noise', f0: 900, dur: 0.1, vol: 0.08 }],
  explode: [{ type: 'noise', f0: 400, dur: 0.35, vol: 0.3 }, { type: 'sine', f0: 120, f1: 40, dur: 0.3, vol: 0.3 }],
  hurt: [{ type: 'sawtooth', f0: 180, f1: 70, dur: 0.15, vol: 0.2 }],
  coin: [{ type: 'square', f0: 1568, dur: 0.05, vol: 0.07 }, { type: 'square', f0: 2093, dur: 0.08, vol: 0.07, delay: 0.05 }],
  pickup: [{ type: 'triangle', f0: 660, f1: 990, dur: 0.1, vol: 0.15 }],
  equip: [{ type: 'triangle', f0: 523, dur: 0.08, vol: 0.18 }, { type: 'triangle', f0: 784, dur: 0.12, vol: 0.18, delay: 0.08 }],
  unique: [523, 659, 784, 1047, 1319].map((f, i) => ({ type: 'triangle' as const, f0: f, dur: 0.25, vol: 0.2, delay: i * 0.09 })),
  levelup: [523, 659, 784, 1047].map((f, i) => ({ type: 'square' as const, f0: f, dur: 0.12, vol: 0.12, delay: i * 0.07 })),
  potion: [{ type: 'sine', f0: 400, f1: 900, dur: 0.25, vol: 0.18 }],
  door: [{ type: 'square', f0: 110, f1: 80, dur: 0.18, vol: 0.15 }, { type: 'noise', f0: 500, dur: 0.12, vol: 0.1 }],
  bossStart: [{ type: 'sawtooth', f0: 70, f1: 55, dur: 1.0, vol: 0.25 }, { type: 'sawtooth', f0: 104, f1: 82, dur: 1.0, vol: 0.18 }],
  bossDie: [{ type: 'noise', f0: 300, dur: 0.8, vol: 0.3 }, ...[392, 523, 659, 784].map((f, i) => ({ type: 'triangle' as const, f0: f, dur: 0.3, vol: 0.2, delay: 0.3 + i * 0.1 }))],
  stairs: [784, 659, 523, 392, 262].map((f, i) => ({ type: 'triangle' as const, f0: f, dur: 0.14, vol: 0.15, delay: i * 0.08 })),
  shrine: [{ type: 'sine', f0: 330, f1: 660, dur: 0.6, vol: 0.18 }, { type: 'sine', f0: 495, f1: 990, dur: 0.6, vol: 0.12 }],
  reward: [659, 784, 988, 1319].map((f, i) => ({ type: 'square' as const, f0: f, dur: 0.15, vol: 0.12, delay: i * 0.06 })),
  select: [{ type: 'square', f0: 660, dur: 0.04, vol: 0.08 }],
  buy: [{ type: 'square', f0: 784, dur: 0.06, vol: 0.12 }, { type: 'square', f0: 1175, dur: 0.1, vol: 0.12, delay: 0.06 }],
  deny: [{ type: 'square', f0: 140, dur: 0.12, vol: 0.12 }],
  build: [
    ...[0, 0.16, 0.32, 0.5].map((d) => ({ type: 'noise' as const, f0: 900, dur: 0.07, vol: 0.18, delay: d, q: 2 })),
    { type: 'triangle', f0: 523, dur: 0.15, vol: 0.12, delay: 0.62 }, { type: 'triangle', f0: 784, dur: 0.25, vol: 0.12, delay: 0.72 },
  ],
  horn: [{ type: 'sawtooth', f0: 147, dur: 0.9, vol: 0.12 }, { type: 'sawtooth', f0: 185, dur: 0.9, vol: 0.08 }, { type: 'sine', f0: 147, dur: 0.9, vol: 0.2 }],
  foghorn: [{ type: 'sawtooth', f0: 82, f1: 78, dur: 2.2, vol: 0.2 }, { type: 'sine', f0: 82, f1: 78, dur: 2.2, vol: 0.3 }, { type: 'sawtooth', f0: 123, f1: 117, dur: 2.2, vol: 0.08 }],
  bell: [{ type: 'sine', f0: 660, dur: 2.2, vol: 0.16 }, { type: 'sine', f0: 1584, dur: 1.2, vol: 0.06 }, { type: 'sine', f0: 990, dur: 1.6, vol: 0.05 }],
  thunder: [{ type: 'noise', f0: 160, dur: 2.2, vol: 0.5, q: 0.5 }, { type: 'noise', f0: 600, dur: 0.25, vol: 0.25, delay: 0.05 }, { type: 'sine', f0: 55, f1: 35, dur: 1.5, vol: 0.3 }],
  wreck: [{ type: 'sawtooth', f0: 90, f1: 60, dur: 0.8, vol: 0.15 }, { type: 'noise', f0: 350, dur: 0.6, vol: 0.25, delay: 0.1 }, { type: 'triangle', f0: 392, f1: 196, dur: 0.6, vol: 0.12, delay: 0.5 }],
  splash: [{ type: 'noise', f0: 1200, dur: 0.5, vol: 0.25, q: 0.4 }, { type: 'noise', f0: 500, dur: 0.6, vol: 0.15, delay: 0.15 }],
  chime: [784, 988, 1175].map((f, i) => ({ type: 'sine' as const, f0: f, dur: 0.6, vol: 0.1, delay: i * 0.1 })),
  surge: [{ type: 'sawtooth', f0: 220, f1: 880, dur: 0.6, vol: 0.12 }, { type: 'noise', f0: 2400, dur: 0.4, vol: 0.12, delay: 0.1 }],
  lampOut: [{ type: 'triangle', f0: 440, f1: 110, dur: 1.0, vol: 0.2 }, { type: 'noise', f0: 300, dur: 0.4, vol: 0.12 }],
  upgrade: [392, 523, 659, 784, 1047].map((f, i) => ({ type: 'triangle' as const, f0: f, dur: 0.22, vol: 0.14, delay: i * 0.08 })),
  unlock: [{ type: 'sine', f0: 262, dur: 1.2, vol: 0.15 }, { type: 'sine', f0: 330, dur: 1.2, vol: 0.12, delay: 0.15 }, { type: 'sine', f0: 392, dur: 1.2, vol: 0.12, delay: 0.3 }, { type: 'triangle', f0: 523, dur: 1.4, vol: 0.12, delay: 0.45 }],
  rescue: [{ type: 'square', f0: 880, dur: 0.15, vol: 0.08 }, { type: 'square', f0: 660, dur: 0.15, vol: 0.08, delay: 0.2 }, { type: 'square', f0: 880, dur: 0.15, vol: 0.08, delay: 0.4 }, { type: 'square', f0: 660, dur: 0.15, vol: 0.08, delay: 0.6 }],
  roar: [{ type: 'sawtooth', f0: 95, f1: 70, dur: 0.9, vol: 0.18 }, { type: 'sawtooth', f0: 142, f1: 100, dur: 0.8, vol: 0.1 }, { type: 'noise', f0: 260, dur: 0.8, vol: 0.2, q: 1.2 }],
  screech: [{ type: 'sawtooth', f0: 2400, f1: 1500, dur: 0.35, vol: 0.06 }, { type: 'triangle', f0: 2900, f1: 1800, dur: 0.4, vol: 0.06, delay: 0.05 }],
  whoosh: [{ type: 'noise', f0: 600, dur: 0.45, vol: 0.2, q: 0.6 }, { type: 'sine', f0: 300, f1: 700, dur: 0.35, vol: 0.08 }],
  croak: [{ type: 'square', f0: 160, f1: 120, dur: 0.07, vol: 0.06 }, { type: 'square', f0: 170, f1: 125, dur: 0.07, vol: 0.06, delay: 0.1 }, { type: 'noise', f0: 300, dur: 0.15, vol: 0.05, q: 2 }],
  plop: [{ type: 'sine', f0: 900, f1: 260, dur: 0.12, vol: 0.12 }, { type: 'noise', f0: 1400, dur: 0.12, vol: 0.06, delay: 0.03 }],
  gull: [{ type: 'triangle', f0: 1500, f1: 1100, dur: 0.18, vol: 0.05 }, { type: 'triangle', f0: 1600, f1: 1200, dur: 0.2, vol: 0.05, delay: 0.24 }],
  rail: [{ type: 'sawtooth', f0: 2400, f1: 120, dur: 0.45, vol: 0.16 }, { type: 'sine', f0: 90, f1: 40, dur: 0.5, vol: 0.3 }, { type: 'noise', f0: 3000, dur: 0.25, vol: 0.15 }],
  railReady: [{ type: 'sine', f0: 660, f1: 1320, dur: 0.18, vol: 0.1 }, { type: 'triangle', f0: 1320, dur: 0.2, vol: 0.08, delay: 0.15 }],
  swap: [{ type: 'square', f0: 330, f1: 220, dur: 0.06, vol: 0.08 }, { type: 'noise', f0: 1500, dur: 0.05, vol: 0.06, delay: 0.05 }, { type: 'square', f0: 440, f1: 660, dur: 0.08, vol: 0.08, delay: 0.1 }],
  lens: [{ type: 'sine', f0: 1800, f1: 900, dur: 0.22, vol: 0.08 }, { type: 'triangle', f0: 900, f1: 450, dur: 0.2, vol: 0.06 }],
  emp: [{ type: 'sine', f0: 60, f1: 30, dur: 1.2, vol: 0.4 }, { type: 'sawtooth', f0: 200, f1: 2000, dur: 0.4, vol: 0.1 }, { type: 'noise', f0: 800, dur: 1.0, vol: 0.25, q: 0.4 }],
  siren: [{ type: 'triangle', f0: 440, f1: 660, dur: 0.3, vol: 0.09 }, { type: 'triangle', f0: 660, f1: 440, dur: 0.3, vol: 0.09, delay: 0.3 }],
  alarm: [0, 0.18, 0.36].map((d) => ({ type: 'square' as const, f0: 880, f1: 660, dur: 0.12, vol: 0.07, delay: d })),
  overdrive: [{ type: 'sawtooth', f0: 110, f1: 440, dur: 0.5, vol: 0.14 }, { type: 'square', f0: 220, f1: 880, dur: 0.5, vol: 0.06 }],
  // menu UI: quiet and short so they never fight the ride
  uiMove: [{ type: 'triangle', f0: 1046, dur: 0.035, vol: 0.05 }],
  uiSelect: [{ type: 'triangle', f0: 784, dur: 0.05, vol: 0.09 }, { type: 'triangle', f0: 1175, dur: 0.08, vol: 0.09, delay: 0.045 }],
  uiBack: [{ type: 'triangle', f0: 784, dur: 0.05, vol: 0.08 }, { type: 'triangle', f0: 523, dur: 0.08, vol: 0.08, delay: 0.045 }],
  uiTick: [{ type: 'square', f0: 1568, dur: 0.02, vol: 0.035 }],
  uiWake: [{ type: 'sine', f0: 392, f1: 784, dur: 0.25, vol: 0.08 }],
  count: [{ type: 'square', f0: 660, dur: 0.12, vol: 0.12 }],
  go: [{ type: 'square', f0: 1320, dur: 0.35, vol: 0.14 }, { type: 'triangle', f0: 660, dur: 0.35, vol: 0.1 }],
  gameOver: [523, 415, 349, 262].map((f, i) => ({ type: 'triangle' as const, f0: f, dur: 0.3, vol: 0.14, delay: i * 0.16 })),
  milestone: [{ type: 'triangle', f0: 880, dur: 0.12, vol: 0.1 }, { type: 'triangle', f0: 1320, dur: 0.2, vol: 0.1, delay: 0.1 }],
  countTick: [{ type: 'square', f0: 2093, dur: 0.015, vol: 0.025 }],
  // scenery one-shots for the warm-up biomes: synthesised, very quiet (the menu UI sounds are 2-3x louder)
  birdTrill: [{ type: 'sine', f0: 3100, f1: 3500, dur: 0.5, vol: 0.03, vib: { hz: 28, depth: 700 } }],
  birdWhistle: [{ type: 'sine', f0: 1900, f1: 2700, dur: 0.22, vol: 0.035 }, { type: 'sine', f0: 2700, f1: 2100, dur: 0.3, vol: 0.035, delay: 0.26 }],
  birdChirp: [0, 0.11, 0.24].map((d, i) => ({ type: 'sine' as const, f0: 3600 - i * 200, f1: 4400 - i * 300, dur: 0.07, vol: 0.028, delay: d })),
  monkeyHoot: [{ type: 'triangle', f0: 380, f1: 520, dur: 0.22, vol: 0.05, vib: { hz: 14, depth: 40 } }, { type: 'triangle', f0: 520, f1: 330, dur: 0.35, vol: 0.05, delay: 0.25, vib: { hz: 14, depth: 40 } }, { type: 'triangle', f0: 400, f1: 560, dur: 0.18, vol: 0.04, delay: 0.7 }],
  songbird: [0, 0.14, 0.28, 0.5, 0.64].map((d, i) => ({ type: 'sine' as const, f0: 2400 + (i % 3) * 450, f1: 2900 + ((i * 2) % 3) * 400, dur: 0.1, vol: 0.026, delay: d, vib: { hz: 18, depth: 160 } })),
  cow: [{ type: 'sawtooth', f0: 150, f1: 105, dur: 1.1, vol: 0.03, atk: 0.2, vib: { hz: 5, depth: 8 } }, { type: 'noise', f0: 350, dur: 1.0, vol: 0.02, q: 2, atk: 0.2 }],
  waveWash: [{ type: 'noise', f0: 300, f1: 1100, dur: 2.6, vol: 0.05, q: 0.5, atk: 1.2 }],
  windGust: [{ type: 'noise', f0: 400, f1: 900, dur: 3.2, vol: 0.05, q: 0.7, atk: 1.4 }],
  hawk: [{ type: 'sawtooth', f0: 3000, f1: 1700, dur: 0.7, vol: 0.022, atk: 0.04, vib: { hz: 9, depth: 120 } }, { type: 'triangle', f0: 3300, f1: 1900, dur: 0.7, vol: 0.02, atk: 0.04 }],
  bubblePop: [{ type: 'sine', f0: 500, f1: 1400, dur: 0.07, vol: 0.05 }, { type: 'sine', f0: 700, f1: 1700, dur: 0.06, vol: 0.04, delay: 0.1 }],
  whale: [{ type: 'sine', f0: 90, f1: 150, dur: 3.2, vol: 0.09, atk: 1.0, vib: { hz: 2.2, depth: 12 } }, { type: 'sine', f0: 140, f1: 70, dur: 2.4, vol: 0.05, delay: 0.8, atk: 0.8 }],
  rumble: [{ type: 'noise', f0: 90, f1: 60, dur: 2.4, vol: 0.12, q: 0.8, atk: 0.9 }, { type: 'sine', f0: 48, f1: 38, dur: 2.2, vol: 0.1, atk: 0.8 }],
  lavaBubble: [{ type: 'sine', f0: 140, f1: 320, dur: 0.14, vol: 0.07 }, { type: 'noise', f0: 500, dur: 0.1, vol: 0.03, q: 2, delay: 0.1 }],
  windHowl: [{ type: 'noise', f0: 700, f1: 1300, dur: 3.6, vol: 0.05, q: 6, atk: 1.6 }, { type: 'sine', f0: 520, f1: 640, dur: 3.4, vol: 0.012, atk: 1.6, vib: { hz: 0.7, depth: 40 } }],
  ufoWarble: [{ type: 'sine', f0: 900, f1: 1300, dur: 1.4, vol: 0.03, atk: 0.3, vib: { hz: 7, depth: 220 } }, { type: 'sine', f0: 1350, f1: 800, dur: 1.2, vol: 0.02, delay: 0.5, atk: 0.2, vib: { hz: 9, depth: 160 } }],
  cricket: [0, 0.07, 0.14, 0.21, 0.28].map((d) => ({ type: 'square' as const, f0: 4300, dur: 0.035, vol: 0.008, delay: d })),
  // jungle cliff falls: a low rush plus a bright sheet. Not a loop — the lobby's noise bed sounded like static.
  waterfall: [{ type: 'noise', f0: 180, f1: 280, dur: 3.4, vol: 0.045, q: 0.7, atk: 0.8 }, { type: 'noise', f0: 1400, f1: 900, dur: 3.2, vol: 0.018, q: 1.4, atk: 0.6 }],
  // drive-in channel flip: a click then a burst of static
  chStatic: [{ type: 'square', f0: 220, f1: 90, dur: 0.04, vol: 0.07 }, { type: 'noise', f0: 3000, dur: 0.4, vol: 0.06, q: 0.3, delay: 0.02 }],
  // island village (Keeper's Light)
  shoreBreak: [
    { type: 'noise', f0: 280, f1: 850, dur: 3.8, vol: 0.07, q: 0.4, atk: 1.1 },
    { type: 'noise', f0: 1800, f1: 650, dur: 3.0, vol: 0.045, q: 0.4, atk: 0.65, delay: 0.8 },
    { type: 'noise', f0: 3600, f1: 1400, dur: 2.6, vol: 0.018, q: 0.5, atk: 0.35, delay: 1.6 },
  ],
  thunderRoll: [
    { type: 'noise', f0: 190, f1: 65, dur: 5.2, vol: 0.23, q: 0.5, atk: 0.18 },
    { type: 'noise', f0: 380, f1: 100, dur: 3.8, vol: 0.12, q: 0.6, atk: 0.4, delay: 0.55 },
    { type: 'noise', f0: 120, f1: 55, dur: 3.2, vol: 0.1, q: 0.5, atk: 0.6, delay: 1.7 },
  ],
  festival: [523, 659, 784, 659, 784, 1047].map((f, i) => ({ type: 'triangle' as const, f0: f, dur: i === 5 ? 0.6 : 0.16, vol: 0.13, delay: [0, 0.14, 0.28, 0.5, 0.64, 0.8][i] })),
  cheer: [
    ...[0, 0.05, 0.12, 0.2].map((d, i) => ({ type: 'noise' as const, f0: 900 + i * 350, f1: 1400 + i * 300, dur: 0.9, vol: 0.05, q: 1.6, delay: d, atk: 0.12 })),
    { type: 'triangle', f0: 520, f1: 700, dur: 0.45, vol: 0.035, delay: 0.1, vib: { hz: 6, depth: 25 } }, { type: 'triangle', f0: 640, f1: 860, dur: 0.4, vol: 0.03, delay: 0.25, vib: { hz: 7, depth: 30 } },
  ],
  giggle: [0, 0.09, 0.18, 0.27, 0.36].map((d, i) => ({ type: 'sine' as const, f0: 1250 - i * 60, f1: 1050 - i * 60, dur: 0.07, vol: 0.03, delay: d })),
  baa: [{ type: 'sawtooth', f0: 330, f1: 300, dur: 0.6, vol: 0.022, atk: 0.04, vib: { hz: 9, depth: 18 } }, { type: 'sawtooth', f0: 660, f1: 600, dur: 0.55, vol: 0.008, atk: 0.04, vib: { hz: 9, depth: 30 } }],
  puffin: [{ type: 'sawtooth', f0: 140, f1: 110, dur: 0.5, vol: 0.03, atk: 0.05, vib: { hz: 24, depth: 20 } }, { type: 'sawtooth', f0: 150, f1: 120, dur: 0.4, vol: 0.025, delay: 0.55, vib: { hz: 22, depth: 18 } }],
  // Dynamo Defense (layered synth: a transient, a body and a tail per sound)
  teslaCrack: [{ type: 'noise', f0: 5200, f1: 2600, dur: 0.06, vol: 0.12, q: 0.6 }, { type: 'sawtooth', f0: 2600, f1: 380, dur: 0.11, vol: 0.06, vib: { hz: 90, depth: 500 } }, { type: 'noise', f0: 1600, dur: 0.18, vol: 0.04, q: 3, delay: 0.02 }],
  mortarThump: [{ type: 'sine', f0: 120, f1: 45, dur: 0.22, vol: 0.32 }, { type: 'noise', f0: 380, dur: 0.12, vol: 0.18, q: 0.7 }, { type: 'sine', f0: 1500, f1: 650, dur: 0.45, vol: 0.02, delay: 0.12, atk: 0.1 }],
  prismBeam: [{ type: 'sine', f0: 880, f1: 1760, dur: 0.12, vol: 0.06, atk: 0.04 }, { type: 'triangle', f0: 1320, f1: 990, dur: 0.35, vol: 0.06, delay: 0.08, vib: { hz: 30, depth: 40 } }, { type: 'sine', f0: 440, dur: 0.4, vol: 0.05, delay: 0.08 }],
  railShot: [{ type: 'noise', f0: 6000, dur: 0.05, vol: 0.2, q: 0.4 }, { type: 'sawtooth', f0: 3200, f1: 90, dur: 0.38, vol: 0.14 }, { type: 'sine', f0: 70, f1: 32, dur: 0.6, vol: 0.38 }, { type: 'noise', f0: 900, f1: 200, dur: 0.7, vol: 0.12, q: 0.5, delay: 0.04 }],
  chitinCrunch: [{ type: 'noise', f0: 2400, f1: 900, dur: 0.07, vol: 0.09, q: 2.2 }, { type: 'square', f0: 240, f1: 110, dur: 0.05, vol: 0.04, delay: 0.01 }],
  chitinCrunchBig: [{ type: 'noise', f0: 1800, f1: 500, dur: 0.16, vol: 0.16, q: 1.8 }, { type: 'noise', f0: 3200, dur: 0.05, vol: 0.08, q: 3, delay: 0.06 }, { type: 'sine', f0: 140, f1: 55, dur: 0.25, vol: 0.18 }, { type: 'noise', f0: 600, f1: 250, dur: 0.35, vol: 0.06, q: 0.8, delay: 0.08 }],
  rivetBuild: [
    ...[0, 0.11, 0.22, 0.36].map((d, i) => ({ type: 'noise' as const, f0: 2600 - i * 200, dur: 0.035, vol: 0.14, delay: d, q: 4 })),
    ...[0, 0.11, 0.22, 0.36].map((d) => ({ type: 'square' as const, f0: 180, f1: 120, dur: 0.04, vol: 0.05, delay: d })),
    { type: 'sine', f0: 90, f1: 60, dur: 0.3, vol: 0.2, delay: 0.46 }, { type: 'triangle', f0: 523, dur: 0.12, vol: 0.08, delay: 0.5 }, { type: 'triangle', f0: 784, dur: 0.22, vol: 0.08, delay: 0.6 },
  ],
  boltOn: [{ type: 'noise', f0: 900, f1: 300, dur: 0.18, vol: 0.12, q: 1, atk: 0.12 }, { type: 'square', f0: 200, f1: 95, dur: 0.08, vol: 0.1, delay: 0.18 }, { type: 'noise', f0: 3000, dur: 0.06, vol: 0.12, q: 3, delay: 0.18 }, { type: 'sine', f0: 110, f1: 70, dur: 0.25, vol: 0.18, delay: 0.18 }, ...[659, 880, 1175].map((f, i) => ({ type: 'triangle' as const, f0: f, dur: 0.16, vol: 0.07, delay: 0.32 + i * 0.07 }))],
  hiveHorn: [{ type: 'sawtooth', f0: 73, f1: 69, dur: 1.4, vol: 0.14, atk: 0.25, vib: { hz: 5, depth: 2 } }, { type: 'sawtooth', f0: 110, f1: 104, dur: 1.4, vol: 0.08, atk: 0.25 }, { type: 'noise', f0: 260, dur: 1.2, vol: 0.06, q: 2, atk: 0.3 }, { type: 'triangle', f0: 1400, f1: 900, dur: 0.6, vol: 0.02, delay: 0.5, vib: { hz: 22, depth: 120 } }],
  waveClearTd: [{ type: 'noise', f0: 1200, f1: 200, dur: 0.5, vol: 0.05, q: 0.6 }, ...[523, 659, 784, 1047].map((f, i) => ({ type: 'triangle' as const, f0: f, dur: 0.3, vol: 0.09, delay: 0.05 + i * 0.08 })), { type: 'sine', f0: 1568, dur: 0.6, vol: 0.04, delay: 0.4 }],
  clank: [{ type: 'square', f0: 1900, f1: 1400, dur: 0.05, vol: 0.05 }, { type: 'noise', f0: 4200, dur: 0.04, vol: 0.06, q: 5 }, { type: 'triangle', f0: 2800, f1: 2500, dur: 0.18, vol: 0.025, delay: 0.01 }],
  payoffSting: [{ type: 'sine', f0: 55, f1: 30, dur: 0.6, vol: 0.32 }, { type: 'noise', f0: 300, f1: 2400, dur: 0.35, vol: 0.12, q: 0.6 }, ...[523, 784, 1047, 1568].map((f, i) => ({ type: 'triangle' as const, f0: f, dur: 0.45 - i * 0.05, vol: 0.09, delay: 0.06 + i * 0.05 })), { type: 'sawtooth', f0: 262, f1: 523, dur: 0.3, vol: 0.05, delay: 0.05 }],
  ignite: [{ type: 'noise', f0: 600, f1: 2200, dur: 0.18, vol: 0.14, q: 0.7, atk: 0.04 }, { type: 'noise', f0: 300, f1: 120, dur: 0.45, vol: 0.1, q: 0.6, delay: 0.1 }, { type: 'sine', f0: 90, f1: 50, dur: 0.3, vol: 0.12 }],
  curse: [{ type: 'sawtooth', f0: 220, f1: 110, dur: 0.9, vol: 0.18 }, { type: 'sawtooth', f0: 233, f1: 116, dur: 0.9, vol: 0.18 }, { type: 'noise', f0: 300, dur: 0.6, vol: 0.12 }],
} satisfies Record<string, Tone[]>;
export type SfxName = keyof typeof R;

const KEY = 'wattcade.sound';
const MAX_NORMAL_VOICES = 20;
const MAX_PRIORITY_VOICES = 32;
const PRIORITY_SFX = new Set<SfxName>([
  'bossStart', 'bossDie', 'gameOver', 'levelup', 'unique', 'unlock',
  'milestone', 'uiSelect', 'uiBack', 'uiWake', 'go', 'count', 'payoffSting', 'waveClearTd',
]);
const JITTER_SFX = new Set<SfxName>([
  'shoot', 'shootHeavy', 'zap', 'flame', 'hit', 'crit', 'kill', 'hurt',
  'coin', 'pickup', 'plop', 'croak', 'splash', 'teslaCrack', 'mortarThump',
  'chitinCrunch', 'chitinCrunchBig', 'clank', 'rivetBuild',
]);

let ac: AudioContext | null = null, master: GainNode | null = null, noise: AudioBuffer | null = null;
let enabled = loadFlag(KEY, true);
const lastPlayed = new Map<SfxName, number>();
const voiceReleaseTimes: number[] = [];

function ctx(): AudioContext | null {
  if (ac) return ac;
  const AC = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!AC) return null;
  ac = new AC();
  master = ac.createGain(); master.gain.value = 0.6;
  // Soft master limiter so dense swarms / multi-tower salvos never clip or distort!
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 12;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.12;
  master.connect(limiter);
  limiter.connect(ac.destination);
  noise = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  keepAwake(ac, () => enabled);
  return ac;
}

/** Shared rolling voice-budget guard so custom game synths & sfx.play() never saturate the audio graph. */
export function claimAudioVoice(durS: number, priority = false): boolean {
  const c = ctx();
  if (!c) return false;
  const now = c.currentTime;
  let write = 0;
  for (let i = 0; i < voiceReleaseTimes.length; i++) {
    const end = voiceReleaseTimes[i]!;
    if (end > now) voiceReleaseTimes[write++] = end;
  }
  voiceReleaseTimes.length = write;
  const cap = priority ? MAX_PRIORITY_VOICES : MAX_NORMAL_VOICES;
  if (write >= cap) return false;
  voiceReleaseTimes.push(now + Math.max(0.02, durS));
  return true;
}

export function _resetAudioForTest(): void {
  ac = null;
  master = null;
  noise = null;
  lastPlayed.clear();
  voiceReleaseTimes.length = 0;
  beds.clear();
  duckers.clear();
  for (const k of kept) clearTimeout(k.timer);
  kept.clear();
  enabled = true;
}

/** The shared audio graph for game-made music (null until audio is unlocked, or when sound is off). Respects the ambient ducker. */
export function audioOut(): { ctx: AudioContext; out: AudioNode; ducked: boolean } | null {
  const c = ctx(); if (!c || !master || !enabled || c.state !== 'running') return null;
  return { ctx: c, out: master, ducked: duckers.size > 0 };
}

/** Raw graph for in-house synth modules (voices.ts): null when sound is off, locked, or there is no WebAudio. */
export function sfxGraph(): { ctx: AudioContext; out: AudioNode; noise: AudioBuffer } | null {
  const c = ctx(); if (!c || !master || !noise || !enabled || c.state !== 'running') return null;
  return { ctx: c, out: master, noise };
}

/** Ask WebKit (Safari 16.4+) for the media-playback session so SFX play like the music does (through the silent switch). */
function playbackSession(): void {
  try { const s = (globalThis.navigator as { audioSession?: { type: string } } | undefined)?.audioSession; if (s && s.type !== 'playback') s.type = 'playback'; } catch { /* unsupported */ }
}

/** Drop a dead context (closed by the browser) so the next ctx() builds a fresh graph. */
function dropClosedContext(): void {
  for (const k of kept) if (k.ctx.state === 'closed') { clearTimeout(k.timer); kept.delete(k); }
  if (!ac || ac.state !== 'closed') return;
  ac = null; master = null; noise = null; beds.clear(); voiceReleaseTimes.length = 0;
}

/** Resume without a gesture (page shown again, app refocused). Works once the context has been unlocked; harmless otherwise. */
function resumeQuietly(): void {
  dropClosedContext();
  for (const k of kept) if (k.ctx.state !== 'running' && (k.ctx === ac || mayWake(k))) { k.tries = 0; askAndRetry(k); }
}
function tryResume(c: AudioContext): void {
  if (c.state === 'running') return;
  try { void c.resume()?.catch?.(() => {}); } catch { /* not allowed yet */ }
}

// ----- sound the system took away (a call, Siri, an alarm, another app) -----
// WebKit says 'interrupted' while someone else has the sound, and resume() may then take it from them: only a page coming
// back, a tap, or a press in a ride that stands still without its music does that. A context that has played and says
// 'suspended' is free again, but the browser left the restart to us: that one we wake without being asked.
/** Seconds between tries when the browser refuses or does not answer. After the last only a press, a tap or the page coming back asks. */
const WAKE_AGAIN_S = [1, 2, 4, 8, 16, 30];
/** A context that stops again sooner than this gets no fresh set of tries. */
const PLAYED_ON_MS = 3000;
/** Presses ask at most this often. */
const PRESS_GAP_MS = 2000;
interface Kept { ctx: AudioContext; wants: () => boolean; takes: boolean; tries: number; playingSince: number; pressedAt: number; timer?: ReturnType<typeof setTimeout> }
const kept = new Set<Kept>();

/** Wake `c` by itself once the system gives the sound back, while `wants()`. `takes`: a press may take it back from another app. */
export function keepAwake(c: AudioContext, wants: () => boolean, takes = false): void {
  const k: Kept = { ctx: c, wants, takes, tries: 0, playingSince: Infinity, pressedAt: -Infinity };
  kept.add(k);
  c.onstatechange = () => {
    clearTimeout(k.timer);
    if (c.state === 'running') { k.playingSince = performance.now(); return; }
    if (performance.now() - k.playingSince > PLAYED_ON_MS) { k.tries = 0; k.playingSince = Infinity; }
    wakeIfFree(k);
  };
}
/** Never before its first sound (the browser wants a touch for that), nor while the page is hidden. */
function mayWake(k: Kept): boolean {
  return k.ctx.state !== 'closed' && k.ctx.currentTime > 0 && globalThis.document?.visibilityState !== 'hidden' && k.wants();
}
function wakeIfFree(k: Kept): void {
  if (k.ctx.state === 'suspended' && k.tries <= WAKE_AGAIN_S.length && mayWake(k)) askAndRetry(k);
}
function askAndRetry(k: Kept): void {
  const wait = WAKE_AGAIN_S[k.tries++]; // counted first: a context may start and stop again at once
  clearTimeout(k.timer);
  if (wait) k.timer = setTimeout(() => wakeIfFree(k), wait * 1000);
  tryResume(k.ctx); // not awaited: it may never settle
}
/** Call on a controller press. No browser counts one as a touch, but a context that has played may resume without. */
export function wakeOnPress(): void {
  const now = performance.now();
  for (const k of kept) {
    const stopped = k.ctx.state === 'suspended' || (k.takes && k.ctx.state !== 'running');
    if (stopped && now - k.pressedAt >= PRESS_GAP_MS && mayWake(k)) { k.pressedAt = now; tryResume(k.ctx); }
  }
}

/**
 * Call from any user gesture (iOS needs it before audio can start). Besides resume(), this starts a one-sample silent
 * buffer inside the gesture: WebKit can report a context created outside a gesture as unlocked yet keep it silent until
 * a source starts from one (after a Bluefy relaunch or tab reopen), and resume() alone also leaves an 'interrupted' one dead.
 */
export function unlockAudio(): void {
  playbackSession();
  dropClosedContext();
  const c = ctx(); if (!c) return;
  tryResume(c);
  try { const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, c.sampleRate); s.connect(c.destination); s.start(); } catch { /* not ready */ }
}

/**
 * Keeps the shared context alive for the page's lifetime: unlocks on every event iOS accepts as a gesture (touchend /
 * pointerup / click, not just pointerdown, which iOS does not count) and resumes when the page comes back.
 * `onGesture` runs too (e.g. the music engine's own unlock). Returns a detach function.
 */
export function installAudioUnlock(target: Window, onGesture?: () => void): () => void {
  const gesture = () => { unlockAudio(); onGesture?.(); };
  const back = () => { if (target.document?.visibilityState !== 'hidden') resumeQuietly(); };
  const gestures = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
  for (const e of gestures) target.addEventListener(e, gesture, { capture: true });
  target.addEventListener('pageshow', back); target.addEventListener('focus', back);
  target.document?.addEventListener('visibilitychange', back);
  return () => {
    for (const e of gestures) target.removeEventListener(e, gesture, { capture: true });
    target.removeEventListener('pageshow', back); target.removeEventListener('focus', back);
    target.document?.removeEventListener('visibilitychange', back);
  };
}
export function soundEnabled(): boolean { return enabled; }
export function setSoundEnabled(v: boolean): void { enabled = v; saveFlag(KEY, v); }

/**
 * Play a named effect.
 * - `minGapS`: rate-limits spammy sounds (e.g. per-shot).
 * - `priority`: bypasses the normal concurrent-voice cap (auto-set on bosses/milestones/UI).
 * - `jitter`: random ±pitch (and ±1.5× volume) spread to avoid robotic repetition (defaults to 0.04 on combat/coin cues, 0 on musical chimes).
 */
export function play(
  name: SfxName,
  opts: { vol?: number; minGapS?: number; pitch?: number; priority?: boolean; jitter?: number } = {},
): void {
  if (!enabled) return;
  const c = ctx(); if (!c || !master || c.state !== 'running') return;
  const now = c.currentTime;
  if (opts.minGapS && now - (lastPlayed.get(name) ?? -1) < opts.minGapS) return;
  const tones: Tone[] = R[name];
  const priority = opts.priority ?? PRIORITY_SFX.has(name);
  const maxDur = tones.reduce((acc, tn) => Math.max(acc, (tn.delay ?? 0) + tn.dur), 0.05);
  if (!claimAudioVoice(maxDur, priority)) return;

  lastPlayed.set(name, now);
  const jitter = opts.jitter ?? (JITTER_SFX.has(name) ? 0.04 : 0);
  const pj = jitter > 0 ? 1 + (Math.random() * 2 - 1) * jitter : 1;
  const vj = jitter > 0 ? 1 + (Math.random() * 2 - 1) * Math.min(0.15, jitter * 1.5) : 1;
  const vol = (opts.vol ?? 1) * vj, p = (opts.pitch ?? 1) * pj;
  for (const tn of tones) {
    const t0 = now + (tn.delay ?? 0), g = c.createGain();
    if (tn.atk) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, tn.vol * vol), t0 + tn.atk); }
    else g.gain.setValueAtTime(Math.max(0.0002, tn.vol * vol), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + tn.dur);
    g.connect(master);
    if (tn.type === 'noise') {
      // The shared noise buffer is short; loop it for the entire envelope (surf and thunder have long tails).
      const s = c.createBufferSource(); s.buffer = noise; s.loop = true;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(tn.f0 * p, t0); f.Q.value = tn.q ?? 0.8;
      if (tn.f1) f.frequency.exponentialRampToValueAtTime(tn.f1 * p, t0 + tn.dur);
      s.connect(f); f.connect(g); s.start(t0); s.stop(t0 + tn.dur);
    } else {
      const o = c.createOscillator(); o.type = tn.type;
      o.frequency.setValueAtTime(tn.f0 * p, t0);
      if (tn.f1) o.frequency.exponentialRampToValueAtTime(tn.f1 * p, t0 + tn.dur);
      if (tn.vib) {
        const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = tn.vib.hz; lg.gain.value = tn.vib.depth * p;
        l.connect(lg); lg.connect(o.frequency); l.start(t0); l.stop(t0 + tn.dur + 0.02);
      }
      o.connect(g); o.start(t0); o.stop(t0 + tn.dur + 0.02);
    }
  }
}

// ----- ambient beds (looping filtered noise; e.g. surf, wind, rain) -----
const beds = new Map<string, { gain: GainNode; filter: BiquadFilterNode; src: AudioBufferSourceNode; vol: number }>();
const duckers = new Set<string>();
/** True while something (music, the Drive-In) holds the ambient ducker: scenery one-shots stay quiet too. */
export function ambientDucked(): boolean { return duckers.size > 0; }
/** Silence every ambient bed while music plays (`on`), keyed so several owners can hold it (picker, player…). */
export function duckAmbient(owner: string, on: boolean): void {
  if (on) duckers.add(owner); else duckers.delete(owner);
  const c = ac; if (!c) return;
  for (const b of beds.values()) { b.gain.gain.cancelScheduledValues(c.currentTime); b.gain.gain.setTargetAtTime(enabled && !duckers.size ? b.vol : 0, c.currentTime, 0.3); }
}
/** Set a looping noise bed's level (0 = silent) and filter centre. Cheap to call every frame. */
export function setAmbient(id: string, vol: number, freq = 500, q = 0.7): void {
  const c = ctx(); if (!c || !master || !noise || c.state !== 'running') return;
  let b = beds.get(id);
  if (!b) {
    const src = c.createBufferSource(); src.buffer = noise; src.loop = true;
    const filter = c.createBiquadFilter(); filter.type = 'bandpass';
    const gain = c.createGain(); gain.gain.value = 0;
    src.connect(filter); filter.connect(gain); gain.connect(master); src.start();
    b = { gain, filter, src, vol }; beds.set(id, b);
  }
  b.vol = vol;
  const now = c.currentTime;
  b.gain.gain.cancelScheduledValues(now);
  b.gain.gain.setTargetAtTime(enabled && !duckers.size ? vol : 0, now, 0.3);
  b.filter.frequency.setTargetAtTime(freq, now, 0.3);
  b.filter.Q.value = q;
}
/** Stop and drop every ambient bed (call on unmount). */
export function stopAmbient(): void {
  for (const b of beds.values()) { try { b.src.stop(); } catch { /* already stopped */ } b.gain.disconnect(); }
  beds.clear();
}
