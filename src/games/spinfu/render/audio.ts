// Procedural Japanese game-show audio + announcer voice + crowd reactions for Spin-Fu.
// Routed exclusively through wattcade's shared audioOut() / sfxGraph() (never creates its own AudioContext).
import { ambientDucked, audioOut, claimAudioVoice, sfxGraph, soundEnabled } from '../../../audio/sfx';
import type { AudioCue, CrowdReaction, HitStyle, LocaleId, ShowPhase, WaveMode, WaveRank, WeightClass } from '../sim/types';

// Pentatonic scale ratios for combo-climbing pops & slices!
const PENTA = [1, 1.125, 1.25, 1.5, 1.667, 2, 2.25, 2.5];

type BgmMood = WeightClass | 'lounge' | 'circus';

const BGM_PATTERNS: Record<
  BgmMood,
  { bpm: number; bass: readonly number[]; lead: readonly number[]; leadWave: OscillatorType }
> = {
  feather: {
    bpm: 112,
    bass: [130.81, 0, 196, 0, 146.83, 0, 196, 0],
    lead: [523.25, 0, 659.25, 783.99, 0, 659.25, 880, 0],
    leadWave: 'triangle',
  },
  lounge: {
    bpm: 96,
    bass: [110, 0, 164.81, 0, 130.81, 0, 146.83, 0],
    lead: [329.63, 0, 392, 493.88, 0, 440, 392, 0],
    leadWave: 'sine',
  },
  circus: {
    bpm: 128,
    bass: [130.81, 196, 130.81, 196, 146.83, 196, 164.81, 196],
    lead: [523.25, 659.25, 783.99, 659.25, 880, 783.99, 659.25, 587.33],
    leadWave: 'triangle',
  },
  cruise: {
    bpm: 124,
    bass: [130.81, 130.81, 164.81, 196, 146.83, 146.83, 174.61, 196],
    lead: [523.25, 659.25, 0, 783.99, 880, 0, 783.99, 659.25],
    leadWave: 'sawtooth',
  },
  swarm: {
    bpm: 142,
    bass: [146.83, 0, 146.83, 220, 164.81, 0, 196, 220],
    lead: [587.33, 739.99, 880, 739.99, 987.77, 880, 739.99, 587.33],
    leadWave: 'square',
  },
  sprint: {
    bpm: 152,
    bass: [164.81, 164.81, 196, 164.81, 220, 220, 246.94, 196],
    lead: [659.25, 783.99, 987.77, 1318.5, 987.77, 783.99, 880, 987.77],
    leadWave: 'sawtooth',
  },
  heavy: {
    bpm: 114,
    bass: [98, 0, 98, 116.54, 130.81, 0, 116.54, 98],
    lead: [392, 0, 466.16, 0, 523.25, 466.16, 392, 0],
    leadWave: 'sawtooth',
  },
  boss: {
    bpm: 138,
    bass: [110, 110, 130.81, 146.83, 110, 110, 164.81, 146.83],
    lead: [440, 523.25, 587.33, 659.25, 587.33, 523.25, 440, 392],
    leadWave: 'sawtooth',
  },
};

export class SpinFuAudio {
  private lastSeq = 0;
  private lastHitAt = 0;
  private lastStyleHitAt = new Map<HitStyle, number>();
  private lastVoiceAt = 0;
  private preferredVoice: SpeechSynthesisVoice | null = null;
  private voicesBound = false;
  private bgmNextNoteTime = 0;
  private bgmStep = 0;
  private ambNextTime = 0;
  private ambStep = 0;

  constructor() {
    this.initSpeechVoice();
  }

  /** Delegate to Wattcade's shared global audio voice-budget guard so custom synths & sfx never saturate! */
  private claimVoice(_now: number, durS: number, priority = false): boolean {
    return claimAudioVoice(durS, priority);
  }

  private randJitter(spread: number): number {
    return 1 + (Math.random() * 2 - 1) * spread;
  }

  private initSpeechVoice(): void {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth) return;
    const pick = () => {
      const list = synth.getVoices?.() ?? [];
      if (!list.length) return;
      this.preferredVoice =
        list.find((v) => /en[-_]US/i.test(v.lang) && /samantha|alex|daniel|aaron|google/i.test(v.name)) ??
        list.find((v) => /^en/i.test(v.lang)) ??
        list[0] ??
        null;
    };
    pick();
    if (!this.voicesBound && 'onvoiceschanged' in synth) {
      this.voicesBound = true;
      synth.addEventListener?.('voiceschanged', pick);
    }
  }

  /** Advance the reactive game-show WebAudio BGM step-sequencer cleanly inside the render loop (zero timer leaks). */
  syncBgm(
    mood: WeightClass,
    phase: ShowPhase,
    fever: boolean,
    spinRpm: number,
    waveMode?: WaveMode,
    locale?: LocaleId,
  ): void {
    if (phase !== 'wave' || !soundEnabled() || ambientDucked()) {
      this.bgmNextNoteTime = 0;
      return;
    }
    const g = sfxGraph();
    if (!g || g.ctx.state !== 'running') return;
    const { ctx, out, noise } = g;
    const now = ctx.currentTime;
    if (this.bgmNextNoteTime < now - 0.1 || this.bgmNextNoteTime === 0) {
      this.bgmNextNoteTime = now + 0.04;
    }

    const effectiveMood: BgmMood =
      waveMode === 'loading'
        ? 'lounge'
        : waveMode === 'balance' || waveMode === 'launcher' || locale === 'bigtop'
          ? 'circus'
          : mood;
    const pat = BGM_PATTERNS[effectiveMood];
    const feverTempo = fever ? 1.07 : 1.0;
    const stepDur = 60 / (pat.bpm * feverTempo) / 2; // 8th notes

    while (this.bgmNextNoteTime < now + 0.16) {
      const st = this.bgmNextNoteTime;
      const idx = this.bgmStep % pat.bass.length;
      const bassF = pat.bass[idx] ?? 0;
      const leadF = pat.lead[idx] ?? 0;

      // Chunky arcade bass pulse
      if (bassF > 0) {
        const o = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(bassF, st);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(fever ? 950 : 620, st);
        gain.gain.setValueAtTime(0.036, st);
        gain.gain.exponentialRampToValueAtTime(0.0001, st + stepDur * 0.88);
        o.connect(filt);
        filt.connect(gain);
        gain.connect(out);
        o.start(st);
        o.stop(st + stepDur * 0.92);
      }

      // Playful marimba/brass/synth lead when actively pedaling!
      if (leadF > 0 && spinRpm >= 25) {
        const o = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        o.type = pat.leadWave;
        o.frequency.setValueAtTime(leadF * (fever ? 1.0 : 1.0), st);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(fever ? 2400 : 1650, st);
        gain.gain.setValueAtTime(fever ? 0.028 : 0.02, st);
        gain.gain.exponentialRampToValueAtTime(0.0001, st + stepDur * 0.72);
        o.connect(filt);
        filt.connect(gain);
        gain.connect(out);
        o.start(st);
        o.stop(st + stepDur * 0.78);
      }

      // Crisp kick on even beats, snappy hi-hat/taiko on odd beats!
      if (idx % 2 === 0) {
        const k = ctx.createOscillator();
        const kg = ctx.createGain();
        k.type = 'sine';
        k.frequency.setValueAtTime(mood === 'boss' || mood === 'heavy' ? 125 : 145, st);
        k.frequency.exponentialRampToValueAtTime(48, st + 0.09);
        kg.gain.setValueAtTime(0.055, st);
        kg.gain.exponentialRampToValueAtTime(0.0001, st + 0.1);
        k.connect(kg);
        kg.connect(out);
        k.start(st);
        k.stop(st + 0.11);
      } else {
        this.noiseBurst(ctx, out, noise, st, fever ? 6200 : 4800, 0.035, 0.022);
      }

      this.bgmStep = (this.bgmStep + 1) % 64;
      this.bgmNextNoteTime += stepDur;
    }
  }

  /** Subtle procedural per-locale ambience bed (sawmill breeze, office clicks, bayou crickets/water, harbor surf) routed cleanly through sfxGraph(). */
  syncAmbience(locale: LocaleId, phase: ShowPhase, fever: boolean): void {
    if ((phase !== 'wave' && phase !== 'intro') || !soundEnabled() || ambientDucked()) {
      this.ambNextTime = 0;
      return;
    }
    const g = sfxGraph();
    if (!g || g.ctx.state !== 'running') return;
    const { ctx, out, noise } = g;
    const now = ctx.currentTime;
    if (this.ambNextTime < now - 0.25 || this.ambNextTime === 0) {
      this.ambNextTime = now + 0.15;
    }

    while (this.ambNextTime < now + 0.25) {
      const st = this.ambNextTime;
      const step = this.ambStep++;
      const volScale = fever ? 0.65 : 1.0;

      if (this.claimVoice(now, 0.35, false)) {
        switch (locale) {
          case 'swamp': {
            // Soft marsh water lap + occasional gentle bayou cricket chirp
            this.noiseBurst(ctx, out, noise, st, 520 + (step % 3) * 110, 0.26, 0.014 * volScale);
            if (step % 3 === 0) {
              const cr = ctx.createOscillator();
              const cg = ctx.createGain();
              cr.type = 'sine';
              cr.frequency.setValueAtTime(3400 * this.randJitter(0.04), st + 0.05);
              cg.gain.setValueAtTime(0.008 * volScale, st + 0.05);
              cg.gain.exponentialRampToValueAtTime(0.0001, st + 0.16);
              cr.connect(cg);
              cg.connect(out);
              cr.start(st + 0.05);
              cr.stop(st + 0.17);
            }
            break;
          }
          case 'harbor':
          case 'poolside': {
            // Gentle rolling harbor surf / sunlit poolside shimmer
            this.noiseBurst(ctx, out, noise, st, 420 + (step % 2) * 160, 0.34, 0.016 * volScale);
            break;
          }
          case 'alpine': {
            // High mountain wind rushing past the gondola
            this.noiseBurst(ctx, out, noise, st, 640 + (step % 2) * 90, 0.42, 0.014 * volScale);
            break;
          }
          case 'sawmill': {
            // Soft woodshop air + subtle distant mill hum
            this.noiseBurst(ctx, out, noise, st, 980, 0.22, 0.011 * volScale);
            break;
          }
          case 'office': {
            // Subtle crisp mechanical keyboard / printer clicks in the background
            if (step % 2 === 0) {
              this.noiseBurst(ctx, out, noise, st + 0.04, 2900 * this.randJitter(0.1), 0.025, 0.012 * volScale);
              this.noiseBurst(ctx, out, noise, st + 0.14, 3200 * this.randJitter(0.1), 0.022, 0.01 * volScale);
            }
            break;
          }
          case 'carnival': {
            // Distant bright fairground air shimmer
            if (step % 2 === 1) {
              const bell = ctx.createOscillator();
              const bg = ctx.createGain();
              bell.type = 'triangle';
              bell.frequency.setValueAtTime([784, 987.77, 1174.66][step % 3]!, st);
              bg.gain.setValueAtTime(0.009 * volScale, st);
              bg.gain.exponentialRampToValueAtTime(0.0001, st + 0.22);
              bell.connect(bg);
              bg.connect(out);
              bell.start(st);
              bell.stop(st + 0.24);
            }
            break;
          }
          case 'loading_screen': {
            // Cheeky retro elevator / 8-bit buffering blips!
            const notes = [523.25, 659.25, 783.99, 659.25, 587.33, 698.46];
            const b = ctx.createOscillator();
            const bg = ctx.createGain();
            b.type = 'square';
            b.frequency.setValueAtTime(notes[step % notes.length]!, st);
            bg.gain.setValueAtTime(0.009 * volScale, st);
            bg.gain.exponentialRampToValueAtTime(0.0001, st + 0.14);
            b.connect(bg);
            bg.connect(out);
            b.start(st);
            b.stop(st + 0.16);
            break;
          }
          case 'laundry': {
            // Gentle sloshing soap suds & soft spin hum!
            this.noiseBurst(ctx, out, noise, st, 460 + (step % 2) * 140, 0.28, 0.013 * volScale);
            break;
          }
          case 'lounge': {
            // Warm vinyl crackle pop + mellow lo-fi Rhodes chord ping!
            if (step % 2 === 0) {
              this.noiseBurst(ctx, out, noise, st + 0.03, 4200, 0.015, 0.007 * volScale);
              const chord = [261.63, 329.63, 392.0, 493.88][step % 4]!;
              const rh = ctx.createOscillator();
              const rg = ctx.createGain();
              rh.type = 'sine';
              rh.frequency.setValueAtTime(chord, st);
              rg.gain.setValueAtTime(0.011 * volScale, st);
              rg.gain.exponentialRampToValueAtTime(0.0001, st + 0.36);
              rh.connect(rg);
              rg.connect(out);
              rh.start(st);
              rh.stop(st + 0.38);
            }
            break;
          }
          case 'factory': {
            // Rhythmic industrial steam hiss & distant piston thump!
            this.noiseBurst(ctx, out, noise, st, 1250 + (step % 3) * 180, 0.16, 0.012 * volScale);
            break;
          }
          case 'bigtop': {
            // Playful circus big-top calliope trill!
            if (step % 2 === 0) {
              const notes = [523.25, 659.25, 783.99, 1046.5];
              const cal = ctx.createOscillator();
              const cg = ctx.createGain();
              cal.type = 'triangle';
              cal.frequency.setValueAtTime(notes[step % notes.length]!, st);
              cg.gain.setValueAtTime(0.01 * volScale, st);
              cg.gain.exponentialRampToValueAtTime(0.0001, st + 0.24);
              cal.connect(cg);
              cg.connect(out);
              cal.start(st);
              cal.stop(st + 0.26);
            }
            break;
          }
          case 'range': {
            // Bright fairground breeze & carnival target bell!
            if (step % 3 === 1) {
              const b = ctx.createOscillator();
              const bg = ctx.createGain();
              b.type = 'sine';
              b.frequency.setValueAtTime(1174.66, st);
              bg.gain.setValueAtTime(0.009 * volScale, st);
              bg.gain.exponentialRampToValueAtTime(0.0001, st + 0.18);
              b.connect(bg);
              bg.connect(out);
              b.start(st);
              b.stop(st + 0.2);
            }
            break;
          }
          case 'tower': {
            // Crisp city breeze + occasional whimsical dangling grand-piano chord note!
            if (step % 3 === 0) {
              const keys = [261.63, 329.63, 392.0, 523.25];
              const p = ctx.createOscillator();
              const pg = ctx.createGain();
              p.type = 'triangle';
              p.frequency.setValueAtTime(keys[step % keys.length]!, st);
              pg.gain.setValueAtTime(0.011 * volScale, st);
              pg.gain.exponentialRampToValueAtTime(0.0001, st + 0.3);
              p.connect(pg);
              pg.connect(out);
              p.start(st);
              p.stop(st + 0.32);
            }
            break;
          }
          default: {
            // Light studio room-tone warmth
            if (step % 3 === 0) {
              this.noiseBurst(ctx, out, noise, st, 720, 0.28, 0.008 * volScale);
            }
            break;
          }
        }
      }

      this.ambNextTime += 0.48 + (step % 3) * 0.14;
    }
  }

  /** Consume new cues from the simulation snapshot. */
  process(cues: readonly AudioCue[]): void {
    for (const c of cues) {
      if (c.seq <= this.lastSeq) continue;
      this.lastSeq = c.seq;
      this.playCue(c);
    }
  }

  private playCue(cue: AudioCue): void {
    if (!soundEnabled()) return;
    switch (cue.kind) {
      case 'announce':
        this.playAnnouncerSting(cue.intensity ?? 0.8);
        if (cue.text) this.speakAnnouncer(cue.text, cue.intensity ?? 0.8);
        break;
      case 'hit':
      case 'ko':
        this.playHit(cue.hitStyle ?? 'clang', cue.combo ?? 0, cue.kind === 'ko', cue.rpm ?? 85);
        break;
      case 'golden':
        this.playGoldenJackpot();
        break;
      case 'mid_rush':
        this.playMidRushWhistle();
        if (cue.text) this.speakAnnouncer(cue.text, 0.95);
        break;
      case 'count_in':
        this.playCountInBeat(cue.beat ?? 1);
        break;
      case 'bonk':
        this.playBonk();
        break;
      case 'shockwave':
        this.playShockwave();
        break;
      case 'crowd':
        if (cue.crowd) this.playCrowd(cue.crowd);
        break;
      case 'curtain':
        this.playCurtainDrumroll();
        break;
      case 'weapon_drop':
        this.playWeaponDrop();
        break;
      case 'rank':
        this.playRankFanfare(cue.rank ?? 'A');
        break;
      case 'last_spurt':
        this.playLastSpurtSiren();
        break;
      case 'fever':
        this.playFeverChime();
        break;
      case 'boss_phase':
        this.playBossCrack();
        break;
    }
  }

  private speakAnnouncer(text: string, intensity: number): void {
    if (!soundEnabled() || ambientDucked()) return;
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
    const now = performance.now();
    if (now - this.lastVoiceAt < 650) return;
    this.lastVoiceAt = now;
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/!+/g, '!'));
      if (this.preferredVoice) u.voice = this.preferredVoice;
      u.rate = 1.18 + intensity * 0.14;
      u.pitch = 1.16 + intensity * 0.18;
      u.volume = 0.85;
      synth.speak(u);
    } catch {
      // Ignore speech restrictions on locked browsers
    }
  }

  /** Punchy Japanese game-show brass + taiko stinger behind every announcer shout. */
  private playAnnouncerSting(intensity: number): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    const notes = intensity > 0.9 ? [392, 523.25, 659.25, 783.99] : [330, 440, 554.37];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t0 + i * 0.045);
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(2200, t0 + i * 0.045);
      filt.frequency.exponentialRampToValueAtTime(700, t0 + i * 0.045 + 0.24);
      gain.gain.setValueAtTime(0.0001, t0 + i * 0.045);
      gain.gain.linearRampToValueAtTime(0.075, t0 + i * 0.045 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.045 + 0.26);
      o.connect(filt);
      filt.connect(gain);
      gain.connect(out);
      o.start(t0 + i * 0.045);
      o.stop(t0 + i * 0.045 + 0.28);
    });
    // Taiko thump
    const drum = ctx.createOscillator();
    const dg = ctx.createGain();
    drum.type = 'sine';
    drum.frequency.setValueAtTime(145, t0);
    drum.frequency.exponentialRampToValueAtTime(52, t0 + 0.18);
    dg.gain.setValueAtTime(0.22, t0);
    dg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
    drum.connect(dg);
    dg.connect(out);
    drum.start(t0);
    drum.stop(t0 + 0.22);
  }

  /** Synthesized studio audience reactions: oohs, ahs, cheers, boos, oofs, gasps, applause! */
  private playCrowd(reaction: CrowdReaction): void {
    const g = sfxGraph();
    if (!g) return;
    const { ctx, out, noise } = g;
    const t0 = ctx.currentTime;

    const formantChorus = (
      dur: number,
      f1Start: number,
      f1End: number,
      f2Start: number,
      f2End: number,
      pitchBase: number,
      pitchEnd: number,
      vol: number,
    ) => {
      // 4 slightly detuned crowd voices through dual vowel formant filters
      const detunes = [0.91, 0.99, 1.07, 1.19];
      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.Q.value = 3.2;
      f1.frequency.setValueAtTime(f1Start, t0);
      f1.frequency.exponentialRampToValueAtTime(f1End, t0 + dur);

      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.Q.value = 3.6;
      f2.frequency.setValueAtTime(f2Start, t0);
      f2.frequency.exponentialRampToValueAtTime(f2End, t0 + dur);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.12, dur * 0.25));
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      f1.connect(env);
      f2.connect(env);
      env.connect(out);

      for (const mult of detunes) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(pitchBase * mult, t0);
        o.frequency.exponentialRampToValueAtTime(pitchEnd * mult, t0 + dur);
        o.connect(f1);
        o.connect(f2);
        o.start(t0);
        o.stop(t0 + dur + 0.03);
      }

      // Breath noise layer for authentic crowd texture
      const n = ctx.createBufferSource();
      n.buffer = noise;
      n.loop = true;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.35, t0);
      n.connect(ng);
      ng.connect(f1);
      ng.connect(f2);
      n.start(t0);
      n.stop(t0 + dur + 0.03);
    };

    const claps = (count: number, spanS: number, vol: number) => {
      for (let i = 0; i < count; i++) {
        const dt = (i / Math.max(1, count)) * spanS + (i % 3) * 0.017;
        const n = ctx.createBufferSource();
        n.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1100 + (i % 5) * 280;
        bp.Q.value = 1.4;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(vol, t0 + dt);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.065);
        n.connect(bp);
        bp.connect(gain);
        gain.connect(out);
        n.start(t0 + dt);
        n.stop(t0 + dt + 0.07);
      }
    };

    switch (reaction) {
      case 'ooh':
        // Warm rising-then-falling "OOOOOH!"
        formantChorus(0.75, 430, 320, 960, 740, 210, 175, 0.14);
        break;
      case 'ah':
        // Bright delighted "AAAAH!"
        formantChorus(0.68, 720, 660, 1280, 1180, 240, 265, 0.13);
        break;
      case 'gasp':
        // Quick sharp studio intake "GASP!!"
        formantChorus(0.38, 620, 920, 1450, 2000, 260, 380, 0.14);
        break;
      case 'oof':
        // Sympathetic falling "OOOOF!"
        formantChorus(0.55, 460, 280, 900, 620, 205, 130, 0.16);
        break;
      case 'boo':
        // Playful game-show "BOOOO!" + mini sad trombone slide
        formantChorus(0.78, 360, 280, 820, 640, 165, 125, 0.15);
        this.playSadTrombone(t0 + 0.12);
        break;
      case 'applause':
        claps(14, 0.9, 0.085);
        break;
      case 'cheer':
        formantChorus(0.95, 650, 780, 1350, 1750, 230, 310, 0.13);
        claps(18, 1.05, 0.08);
        break;
    }
  }

  private playSadTrombone(t0: number): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    [311.13, 293.66].forEach((f, i) => {
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.type = 'sawtooth';
      const st = t0 + i * 0.22;
      o.frequency.setValueAtTime(f, st);
      if (i === 1) o.frequency.exponentialRampToValueAtTime(240, st + 0.32);
      gain.gain.setValueAtTime(0.06, st);
      gain.gain.exponentialRampToValueAtTime(0.0001, st + (i === 1 ? 0.34 : 0.2));
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 950;
      o.connect(lp);
      lp.connect(gain);
      gain.connect(out);
      o.start(st);
      o.stop(st + 0.36);
    });
  }

  private playHit(style: HitStyle, combo: number, isKo: boolean, rpm = 85): void {
    const g = sfxGraph();
    if (!g) return;
    const now = g.ctx.currentTime;
    const isPriority = isKo && (style === 'boss_blast' || style === 'strike' || style === 'smash' || style === 'fish');
    const lastStyleAt = this.lastStyleHitAt.get(style) ?? 0;
    // Rate-limit dense swarms & cap concurrent voices so Frenzy/Swarm hits stay sparkling & crisp
    if (!isPriority && (now - this.lastHitAt < 0.038 || now - lastStyleAt < 0.048)) return;
    if (!this.claimVoice(now, 0.22, isPriority)) return;
    this.lastHitAt = now;
    this.lastStyleHitAt.set(style, now);

    const { ctx, out, noise } = g;
    const pj = this.randJitter(0.065); // ±6.5% organic pitch variation
    const vj = this.randJitter(0.1); // ±10% organic volume variation
    const pitchMult = (PENTA[combo % PENTA.length] ?? 1) * pj;
    const rpmMult = (0.78 + Math.min(0.85, Math.max(0, rpm) / 115)) * pj;

    // Subtle Katamari/Mario pentatonic combo sparkle on streak KOs (combo >= 3)!
    if (isKo && combo >= 3) {
      const bell = ctx.createOscillator();
      const bg = ctx.createGain();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(523.25 * pitchMult, now);
      bg.gain.setValueAtTime(0.055 * vj, now);
      bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      bell.connect(bg);
      bg.connect(out);
      bell.start(now);
      bell.stop(now + 0.15);
    }

    switch (style) {
      case 'pop': {
        // Crisp balloon POP climbing a pentatonic scale!
        const o = ctx.createOscillator();
        const gain = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(360 * pitchMult, now);
        o.frequency.exponentialRampToValueAtTime(1180 * pitchMult, now + 0.045);
        gain.gain.setValueAtTime(0.18 * vj, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
        o.connect(gain);
        gain.connect(out);
        o.start(now);
        o.stop(now + 0.07);
        this.noiseBurst(ctx, out, noise, now, 2800 * pj, 0.045, 0.14 * vj);
        break;
      }
      case 'slice': {
        // Brisk kitchen knife SHING!
        this.noiseBurst(ctx, out, noise, now, 3600 * Math.min(1.5, pitchMult), 0.06, 0.12 * vj);
        const o = ctx.createOscillator();
        const gain = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(1400 * Math.min(1.5, pitchMult), now);
        o.frequency.exponentialRampToValueAtTime(620 * pj, now + 0.07);
        gain.gain.setValueAtTime(0.09 * vj, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
        o.connect(gain);
        gain.connect(out);
        o.start(now);
        o.stop(now + 0.085);
        break;
      }
      case 'slap': {
        // Hilarious rubber-glove SLAP + bouncy BOING!
        this.noiseBurst(ctx, out, noise, now, 1900 * pj, 0.055, 0.24 * vj);
        const o = ctx.createOscillator();
        const gain = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(190 * pj, now + 0.02);
        o.frequency.exponentialRampToValueAtTime(520 * pj, now + 0.13);
        o.frequency.exponentialRampToValueAtTime(280 * pj, now + 0.2);
        gain.gain.setValueAtTime(0.14 * vj, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        o.connect(gain);
        gain.connect(out);
        o.start(now + 0.02);
        o.stop(now + 0.24);
        break;
      }
      case 'clang': {
        // Cartoon cast-iron frying pan CLANG!
        const freqs = [415, 680, 1140, 1790];
        freqs.forEach((f, i) => {
          const o = ctx.createOscillator();
          const gain = ctx.createGain();
          o.type = i === 0 ? 'square' : 'triangle';
          o.frequency.setValueAtTime(f * (0.95 + (combo % 3) * 0.05) * pj, now);
          gain.gain.setValueAtTime((0.1 / (i + 1)) * vj, now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26 - i * 0.04);
          o.connect(gain);
          gain.connect(out);
          o.start(now);
          o.stop(now + 0.28);
        });
        break;
      }
      case 'strike': {
        // Wooden bowling pin CLACK-STRIKE!
        [0, 0.04, 0.09].forEach((d, i) => {
          this.noiseBurst(ctx, out, noise, now + d, (1400 + i * 500) * pj, 0.05, (0.18 - i * 0.04) * vj);
          const o = ctx.createOscillator();
          const gain = ctx.createGain();
          o.type = 'triangle';
          o.frequency.setValueAtTime((540 + i * 190) * pj, now + d);
          o.frequency.exponentialRampToValueAtTime(220 * pj, now + d + 0.08);
          gain.gain.setValueAtTime(0.16 * vj, now + d);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + d + 0.09);
          o.connect(gain);
          gain.connect(out);
          o.start(now + d);
          o.stop(now + d + 0.1);
        });
        break;
      }
      case 'fish': {
        // Icy frozen-salmon frost crunch + deep wet slap + coin sparkle on piggy-bank KO!
        const sub = ctx.createOscillator();
        const sg = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(165 * pj, now);
        sub.frequency.exponentialRampToValueAtTime(44, now + 0.22);
        sg.gain.setValueAtTime(0.32 * vj, now);
        sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
        sub.connect(sg);
        sg.connect(out);
        sub.start(now);
        sub.stop(now + 0.25);
        // High crispy ice-crystal crackle!
        this.noiseBurst(ctx, out, noise, now, 3400 * pj, 0.065, 0.2 * vj);
        this.noiseBurst(ctx, out, noise, now + 0.02, 1350 * pj, 0.09, 0.18 * vj);
        if (isKo) {
          [1568, 2093].forEach((f, i) => {
            const c = ctx.createOscillator();
            const cg = ctx.createGain();
            c.type = 'square';
            c.frequency.value = f * pj;
            cg.gain.setValueAtTime(0.055 * vj, now + 0.04 + i * 0.05);
            cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.14 + i * 0.05);
            c.connect(cg);
            cg.connect(out);
            c.start(now + 0.04 + i * 0.05);
            c.stop(now + 0.16 + i * 0.05);
          });
        }
        break;
      }
      case 'smash':
      case 'boss_blast': {
        // Heavy meaty THWACK + deep sub-bass punch + giant squeaky hammer tail!
        const sub = ctx.createOscillator();
        const sg = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime((style === 'boss_blast' ? 122 : 134) * pj, now);
        sub.frequency.exponentialRampToValueAtTime(36, now + 0.26);
        sg.gain.setValueAtTime((style === 'boss_blast' ? 0.36 : 0.33) * vj, now);
        sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        sub.connect(sg);
        sg.connect(out);
        sub.start(now);
        sub.stop(now + 0.29);
        this.noiseBurst(ctx, out, noise, now, 760 * pj, 0.1, 0.23 * vj);
        if (style === 'smash') {
          const sq = ctx.createOscillator();
          const sqg = ctx.createGain();
          sq.type = 'sine';
          sq.frequency.setValueAtTime(980 * pj, now + 0.02);
          sq.frequency.exponentialRampToValueAtTime(1750 * pj, now + 0.09);
          sq.frequency.exponentialRampToValueAtTime(840 * pj, now + 0.16);
          sqg.gain.setValueAtTime(0.1 * vj, now + 0.02);
          sqg.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
          sq.connect(sqg);
          sqg.connect(out);
          sq.start(now + 0.02);
          sq.stop(now + 0.18);
        }
        break;
      }
      case 'boing': {
        // Rubber duck squeak + boing!
        const o = ctx.createOscillator();
        const gain = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(760 * Math.min(1.4, pitchMult), now);
        o.frequency.exponentialRampToValueAtTime(1420 * Math.min(1.4, pitchMult), now + 0.07);
        o.frequency.exponentialRampToValueAtTime(640 * pj, now + 0.15);
        gain.gain.setValueAtTime(0.13 * vj, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        o.connect(gain);
        gain.connect(out);
        o.start(now);
        o.stop(now + 0.17);
        break;
      }
      case 'scrub': {
        this.noiseBurst(ctx, out, noise, now, 2200 * pj, 0.08, 0.14 * vj);
        const o = ctx.createOscillator();
        const gain = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(880 * pitchMult, now + 0.03);
        o.frequency.exponentialRampToValueAtTime(1320 * pitchMult, now + 0.11);
        gain.gain.setValueAtTime(0.08 * vj, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
        o.connect(gain);
        gain.connect(out);
        o.start(now + 0.03);
        o.stop(now + 0.13);
        break;
      }
      case 'gust': {
        // Sweeping breezy hand-fan wind whoosh + soft bamboo flute lift!
        const s = ctx.createBufferSource();
        s.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 2.4;
        bp.frequency.setValueAtTime(520 * pj, now);
        bp.frequency.exponentialRampToValueAtTime(1950 * pj, now + 0.13);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.001, now);
        ng.gain.linearRampToValueAtTime(0.16 * vj, now + 0.035);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        s.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        s.start(now);
        s.stop(now + 0.17);
        const fl = ctx.createOscillator();
        const fg = ctx.createGain();
        fl.type = 'sine';
        fl.frequency.setValueAtTime(587.33 * Math.min(1.5, pitchMult), now + 0.02);
        fl.frequency.exponentialRampToValueAtTime(880 * Math.min(1.5, pitchMult), now + 0.12);
        fg.gain.setValueAtTime(0.065 * vj, now + 0.02);
        fg.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        fl.connect(fg);
        fg.connect(out);
        fl.start(now + 0.02);
        fl.stop(now + 0.15);
        break;
      }
      case 'tickle': {
        // Playful fluttering feather-duster sparkle trill!
        [0, 0.038, 0.076].forEach((dt, i) => {
          const o = ctx.createOscillator();
          const gain = ctx.createGain();
          o.type = 'triangle';
          o.frequency.setValueAtTime((784 + i * 260) * Math.min(1.4, pitchMult), now + dt);
          gain.gain.setValueAtTime(0.08 * vj, now + dt);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + dt + 0.085);
          o.connect(gain);
          gain.connect(out);
          o.start(now + dt);
          o.stop(now + dt + 0.095);
        });
        break;
      }
      case 'stamp': {
        // Industrial pneumatic factory press: sharp steam hiss + heavy hydraulic metal thump!
        this.noiseBurst(ctx, out, noise, now, 3200 * pj, 0.06, 0.16 * vj);
        const thud = ctx.createOscillator();
        const tg = ctx.createGain();
        thud.type = 'triangle';
        thud.frequency.setValueAtTime(190 * pj, now + 0.015);
        thud.frequency.exponentialRampToValueAtTime(52, now + 0.14);
        tg.gain.setValueAtTime(0.24 * vj, now + 0.015);
        tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        thud.connect(tg);
        tg.connect(out);
        thud.start(now + 0.015);
        thud.stop(now + 0.17);
        break;
      }
      case 'plate_smash': {
        // Bright porcelain dinner-plate shatter clatter!
        this.noiseBurst(ctx, out, noise, now, 4400 * pj, 0.11, 0.2 * vj);
        [1820, 2490, 3120, 1460].forEach((f, i) => {
          const o = ctx.createOscillator();
          const gain = ctx.createGain();
          o.type = 'triangle';
          const st = now + i * 0.028;
          o.frequency.setValueAtTime(f * pj, st);
          o.frequency.exponentialRampToValueAtTime(f * 0.82 * pj, st + 0.09);
          gain.gain.setValueAtTime((0.09 - i * 0.015) * vj, st);
          gain.gain.exponentialRampToValueAtTime(0.0001, st + 0.1);
          o.connect(gain);
          gain.connect(out);
          o.start(st);
          o.stop(st + 0.11);
        });
        break;
      }
      case 'twang': {
        // Elastic carnival slingshot TWANG snap!
        const o = ctx.createOscillator();
        const gain = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(155 * pj, now);
        o.frequency.exponentialRampToValueAtTime(640 * pj, now + 0.065);
        o.frequency.exponentialRampToValueAtTime(290 * pj, now + 0.18);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2100, now);
        gain.gain.setValueAtTime(0.18 * vj, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        o.connect(lp);
        lp.connect(gain);
        gain.connect(out);
        o.start(now);
        o.stop(now + 0.24);
        break;
      }
      case 'piano_slip': {
        // Descending cartoon dangling-piano dissonance glissando!
        [523.25, 466.16, 415.3, 349.23].forEach((f, i) => {
          const o = ctx.createOscillator();
          const gain = ctx.createGain();
          o.type = 'triangle';
          const st = now + i * 0.042;
          o.frequency.setValueAtTime(f * pj, st);
          gain.gain.setValueAtTime(0.1 * vj, st);
          gain.gain.exponentialRampToValueAtTime(0.0001, st + 0.13);
          o.connect(gain);
          gain.connect(out);
          o.start(st);
          o.stop(st + 0.14);
        });
        break;
      }
      case 'bubble_pop': {
        // Aquatic soap-bubble bloop-pop!
        const o = ctx.createOscillator();
        const gain = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(290 * Math.min(1.5, pitchMult), now);
        o.frequency.exponentialRampToValueAtTime(980 * Math.min(1.5, pitchMult), now + 0.075);
        gain.gain.setValueAtTime(0.14 * vj, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
        o.connect(gain);
        gain.connect(out);
        o.start(now);
        o.stop(now + 0.105);
        break;
      }
      case 'vinyl_groove': {
        // Warm lo-fi vinyl needle chirp + mellow Rhodes bell ping!
        this.noiseBurst(ctx, out, noise, now, 3800 * pj, 0.025, 0.08 * vj);
        const o = ctx.createOscillator();
        const gain = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(440 * Math.min(1.6, pitchMult), now);
        gain.gain.setValueAtTime(0.11 * vj, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        o.connect(gain);
        gain.connect(out);
        o.start(now);
        o.stop(now + 0.24);
        break;
      }
      case 'chomp': {
        // Snappy animatronic wooden/toothy CHOMP clack + river splash!
        this.noiseBurst(ctx, out, noise, now, 1850 * pj, 0.05, 0.22 * vj);
        const clack = ctx.createOscillator();
        const cg = ctx.createGain();
        clack.type = 'square';
        clack.frequency.setValueAtTime(320 * Math.min(1.4, pitchMult), now);
        clack.frequency.exponentialRampToValueAtTime(95 * pj, now + 0.065);
        cg.gain.setValueAtTime(0.18 * vj, now);
        cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
        clack.connect(cg);
        cg.connect(out);
        clack.start(now);
        clack.stop(now + 0.08);
        if (isKo) {
          this.noiseBurst(ctx, out, noise, now + 0.035, 3200 * pj, 0.11, 0.12 * vj);
        }
        break;
      }
      case 'reel': {
        // Chunky brass winch ratchet click-clack + triumphant harbor catch splash!
        const click = ctx.createOscillator();
        const kg = ctx.createGain();
        click.type = 'triangle';
        click.frequency.setValueAtTime(720 * rpmMult, now);
        click.frequency.exponentialRampToValueAtTime(280 * pj, now + 0.055);
        kg.gain.setValueAtTime(0.15 * vj, now);
        kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
        click.connect(kg);
        kg.connect(out);
        click.start(now);
        click.stop(now + 0.07);
        if (isKo) {
          this.noiseBurst(ctx, out, noise, now, 1400 * pj, 0.18, 0.2 * vj);
          [523.25, 659.25, 1046.5].forEach((f, i) => {
            const b = ctx.createOscillator();
            const bg = ctx.createGain();
            b.type = 'triangle';
            b.frequency.value = f;
            bg.gain.setValueAtTime(0.11, now + i * 0.05);
            bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.24 + i * 0.05);
            b.connect(bg);
            bg.connect(out);
            b.start(now + i * 0.05);
            b.stop(now + 0.26 + i * 0.05);
          });
        }
        break;
      }
      case 'saw':
      case 'shred':
      case 'grate': {
        // RPM-reactive buzzsaw / shredder / grater zip (climbs sharply as you sprint!)
        this.noiseBurst(ctx, out, noise, now, (style === 'saw' ? 2500 : 3100) * rpmMult, 0.09, 0.16 * vj);
        const o = ctx.createOscillator();
        const gain = ctx.createGain();
        o.type = 'sawtooth';
        const baseF = (style === 'saw' ? 390 : style === 'shred' ? 620 : 480) * rpmMult;
        o.frequency.setValueAtTime(baseF, now);
        o.frequency.exponentialRampToValueAtTime(baseF * 1.85, now + 0.08);
        gain.gain.setValueAtTime(0.11 * vj, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
        o.connect(gain);
        gain.connect(out);
        o.start(now);
        o.stop(now + 0.12);
        break;
      }
      default: {
        // Fallback chime (exhaustive safeguard)
        const o = ctx.createOscillator();
        const gain = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(620 * pitchMult, now);
        o.frequency.exponentialRampToValueAtTime(980 * pitchMult, now + 0.1);
        gain.gain.setValueAtTime(0.08 * vj, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
        o.connect(gain);
        gain.connect(out);
        o.start(now);
        o.stop(now + 0.13);
      }
    }
  }

  /** Sparkling 4-note jackpot coin arpeggio for snagging Golden Surge Targets! */
  private playGoldenJackpot(): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    [987.77, 1318.51, 1567.98, 2093.0].forEach((f, i) => {
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.type = 'triangle';
      const st = t0 + i * 0.045;
      o.frequency.setValueAtTime(f, st);
      gain.gain.setValueAtTime(0.13, st);
      gain.gain.exponentialRampToValueAtTime(0.0001, st + 0.24);
      o.connect(gain);
      gain.connect(out);
      o.start(st);
      o.stop(st + 0.26);
    });
  }

  /** Punchy Japanese game-show double whistle for Mid-Wave Rushes! */
  private playMidRushWhistle(): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.type = 'sine';
      const st = t0 + i * 0.11;
      o.frequency.setValueAtTime(1180 + i * 320, st);
      o.frequency.exponentialRampToValueAtTime(1760 + i * 420, st + 0.09);
      gain.gain.setValueAtTime(0.11, st);
      gain.gain.exponentialRampToValueAtTime(0.0001, st + 0.11);
      o.connect(gain);
      gain.connect(out);
      o.start(st);
      o.stop(st + 0.12);
    }
  }

  private playBonk(): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const gain = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(260, now);
    o.frequency.exponentialRampToValueAtTime(95, now + 0.16);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    o.connect(gain);
    gain.connect(out);
    o.start(now);
    o.stop(now + 0.2);
  }

  private playShockwave(): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const gain = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, now);
    o.frequency.exponentialRampToValueAtTime(880, now + 0.24);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
    o.connect(gain);
    gain.connect(out);
    o.start(now);
    o.stop(now + 0.28);
  }

  private playCurtainDrumroll(): void {
    const g = sfxGraph();
    if (!g) return;
    const { ctx, out, noise } = g;
    const t0 = ctx.currentTime;
    for (let i = 0; i < 12; i++) {
      const dt = i * 0.085;
      this.noiseBurst(ctx, out, noise, t0 + dt, 650 + i * 45, 0.055, 0.08 + i * 0.008);
    }
  }

  private playWeaponDrop(): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    const gain = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(520, t0);
    o.frequency.exponentialRampToValueAtTime(140, t0 + 0.18);
    o.frequency.exponentialRampToValueAtTime(290, t0 + 0.28);
    gain.gain.setValueAtTime(0.2, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
    o.connect(gain);
    gain.connect(out);
    o.start(t0);
    o.stop(t0 + 0.32);
  }

  private playRankFanfare(rank: WaveRank): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    const notes =
      rank === 'S'
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
        : rank === 'A'
          ? [440, 554.37, 659.25, 880]
          : [392, 493.88, 587.33];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.type = 'triangle';
      const st = t0 + i * 0.075;
      o.frequency.setValueAtTime(f, st);
      gain.gain.setValueAtTime(0.14, st);
      gain.gain.exponentialRampToValueAtTime(0.0001, st + (i === notes.length - 1 ? 0.5 : 0.2));
      o.connect(gain);
      gain.connect(out);
      o.start(st);
      o.stop(st + 0.55);
    });
  }

  private playLastSpurtSiren(): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.type = 'square';
      const st = t0 + i * 0.14;
      o.frequency.setValueAtTime(740, st);
      o.frequency.exponentialRampToValueAtTime(1180, st + 0.11);
      gain.gain.setValueAtTime(0.065, st);
      gain.gain.exponentialRampToValueAtTime(0.0001, st + 0.12);
      o.connect(gain);
      gain.connect(out);
      o.start(st);
      o.stop(st + 0.13);
    }
  }

  private playFeverChime(): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    [587.33, 739.99, 880, 1174.66].forEach((f, i) => {
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.type = 'sine';
      const st = t0 + i * 0.05;
      o.frequency.setValueAtTime(f, st);
      gain.gain.setValueAtTime(0.1, st);
      gain.gain.exponentialRampToValueAtTime(0.0001, st + 0.22);
      o.connect(gain);
      gain.connect(out);
      o.start(st);
      o.stop(st + 0.24);
    });
  }

  private playBossCrack(): void {
    const g = sfxGraph();
    if (!g) return;
    const { ctx, out, noise } = g;
    const t0 = ctx.currentTime;
    this.noiseBurst(ctx, out, noise, t0, 1600, 0.22, 0.28);
    const o = ctx.createOscillator();
    const gain = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, t0);
    o.frequency.exponentialRampToValueAtTime(60, t0 + 0.35);
    gain.gain.setValueAtTime(0.22, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.38);
    o.connect(gain);
    gain.connect(out);
    o.start(t0);
    o.stop(t0 + 0.4);
  }

  /** Crisp Rhythm-Heaven 4-beat rising woodblock/cowbell count-in ("1 - 2 - 3 - GO!") before double-time sprints! */
  private playCountInBeat(beat: number): void {
    const g = audioOut();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    const freqs = [587.33, 659.25, 783.99, 1046.5];
    const baseF = freqs[Math.max(0, Math.min(3, beat - 1))]!;
    for (const [ratio, gainPeak] of [[1, 0.16], [1.505, 0.085]] as const) {
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.type = beat >= 4 ? 'square' : 'triangle';
      o.frequency.setValueAtTime(baseF * ratio, t0);
      o.frequency.exponentialRampToValueAtTime(baseF * ratio * 0.92, t0 + 0.11);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (beat >= 4 ? 0.18 : 0.11));
      o.connect(gain);
      gain.connect(out);
      o.start(t0);
      o.stop(t0 + (beat >= 4 ? 0.2 : 0.13));
    }
  }

  private noiseBurst(
    ctx: AudioContext,
    out: AudioNode,
    noise: AudioBuffer,
    t0: number,
    freq: number,
    dur: number,
    vol: number,
  ): void {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, t0);
    bp.Q.value = 1.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(bp);
    bp.connect(gain);
    gain.connect(out);
    s.start(t0);
    s.stop(t0 + dur + 0.01);
  }

  dispose(): void {
    try {
      typeof window !== 'undefined' && window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
  }
}
