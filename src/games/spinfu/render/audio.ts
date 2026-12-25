// Procedural Japanese game-show audio + announcer voice + crowd reactions for Spin-Fu.
// Routed exclusively through wattcade's shared audioOut() / sfxGraph() (never creates its own AudioContext).
import { ambientDucked, claimAudioVoice, sfxGraph, soundEnabled } from '../../../audio/sfx';
import { Announcer, chooseCall } from './announcer';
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
  readonly announcer = new Announcer();
  private bgmNextNoteTime = 0;
  private bgmStep = 0;
  private ambNextTime = 0;
  private ambStep = 0;

  private mix?: GainNode;

  /** Only Spin-Fu's backing track and effects dip under the host. Leave the shared master alone. */
  private backing() {
    const g = sfxGraph();
    if (!g) return null;
    if (this.mix?.context !== g.ctx) {
      this.mix?.disconnect();
      this.mix = g.ctx.createGain();
      this.mix.connect(g.out);
    }
    return { ctx: g.ctx, out: this.mix, noise: g.noise };
  }

  private makeRoom(seconds: number): void {
    const g = this.backing();
    if (!g) return;
    const now = g.ctx.currentTime;
    const gain = g.out.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(0.48, now, 0.025);
    gain.setTargetAtTime(1, now + seconds - 0.16, 0.09);
  }

  private randJitter(spread: number): number {
    return 1 + (Math.random() * 2 - 1) * spread;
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
    const g = this.backing();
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

      if (bassF > 0) {
        this.tone(ctx, out, 'sawtooth', [[bassF, st]], [[0.036, st], [0.0001, st + stepDur * 0.88]], st + stepDur * 0.92, [[fever ? 950 : 620, st]]);
      }

      if (leadF > 0 && spinRpm >= 25) {
        this.tone(ctx, out, pat.leadWave, [[leadF, st]], [[fever ? 0.028 : 0.02, st], [0.0001, st + stepDur * 0.72]], st + stepDur * 0.78, [[fever ? 2400 : 1650, st]]);
      }

      // Crisp kick on even beats, snappy hi-hat/taiko on odd beats!
      if (idx % 2 === 0) {
        this.tone(ctx, out, 'sine', [[mood === 'boss' || mood === 'heavy' ? 125 : 145, st], [48, st + 0.09]], [[0.055, st], [0.0001, st + 0.1]], st + 0.11);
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
    const g = this.backing();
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

      if (claimAudioVoice(0.35, false)) {
        switch (locale) {
          case 'swamp': {
            // Soft marsh water lap + occasional gentle bayou cricket chirp
            this.noiseBurst(ctx, out, noise, st, 520 + (step % 3) * 110, 0.26, 0.014 * volScale);
            if (step % 3 === 0) {
              this.tone(ctx, out, 'sine', [[3400 * this.randJitter(0.04), st + 0.05]], [[0.008 * volScale, st + 0.05], [0.0001, st + 0.16]], st + 0.17);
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
              this.tone(ctx, out, 'triangle', [[[784, 987.77, 1174.66][step % 3]!, st]], [[0.009 * volScale, st], [0.0001, st + 0.22]], st + 0.24);
            }
            break;
          }
          case 'loading_screen': {
            // Cheeky retro elevator / 8-bit buffering blips!
            const notes = [523.25, 659.25, 783.99, 659.25, 587.33, 698.46];
            this.tone(ctx, out, 'square', [[notes[step % notes.length]!, st]], [[0.009 * volScale, st], [0.0001, st + 0.14]], st + 0.16);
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
              this.tone(ctx, out, 'sine', [[chord, st]], [[0.011 * volScale, st], [0.0001, st + 0.36]], st + 0.38);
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
              this.tone(ctx, out, 'triangle', [[notes[step % notes.length]!, st]], [[0.01 * volScale, st], [0.0001, st + 0.24]], st + 0.26);
            }
            break;
          }
          case 'range': {
            // Bright fairground breeze & carnival target bell!
            if (step % 3 === 1) {
              this.tone(ctx, out, 'sine', [[1174.66, st]], [[0.009 * volScale, st], [0.0001, st + 0.18]], st + 0.2);
            }
            break;
          }
          case 'tower': {
            // Crisp city breeze + occasional whimsical dangling grand-piano chord note!
            if (step % 3 === 0) {
              const keys = [261.63, 329.63, 392.0, 523.25];
              this.tone(ctx, out, 'triangle', [[keys[step % keys.length]!, st]], [[0.011 * volScale, st], [0.0001, st + 0.3]], st + 0.32);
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

  process(cues: readonly AudioCue[], phase: ShowPhase, remaining: number): void {
    this.announcer.sync();
    if (!cues.length || cues[cues.length - 1].seq <= this.lastSeq) return;
    const fresh = cues.slice(cues.findIndex(c => c.seq > this.lastSeq));
    this.lastSeq = fresh[fresh.length - 1].seq;
    if (!soundEnabled()) return;

    const call = chooseCall(fresh, phase, remaining);
    const seconds = call ? this.announcer.play(call.key, call.intensity) : 0;
    if (seconds) this.makeRoom(seconds);
    // A rank flourish, whistle, drumroll or final sprint already has its own musical punctuation.
    if (call && (seconds || !call.incidental)) {
      const hasSting = fresh.some(c => c.kind === 'rank' || c.kind === 'last_spurt' || c.kind === 'mid_rush' || c.kind === 'curtain');
      if (!hasSting) this.playAnnouncerSting(call.intensity);
    }
    for (const cue of fresh) this.playCue(cue, seconds > 0);
  }

  private playCue(cue: AudioCue, voiced: boolean): void {
    switch (cue.kind) {
      case 'hit':
      case 'ko':
        this.playHit(cue.hitStyle ?? 'clang', cue.combo ?? 0, cue.kind === 'ko', cue.rpm ?? 85);
        break;
      case 'golden':
        this.playGoldenJackpot();
        break;
      case 'mid_rush':
        this.playMidRushWhistle();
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
        if (voiced) this.playAnnouncerSting(1);
        else this.playLastSpurtSiren();
        break;
      case 'fever':
        this.playFeverChime();
        break;
      case 'boss_phase':
        this.playBossCrack();
        break;
    }
  }

  /** Punchy Japanese game-show brass + taiko stinger behind every announcer shout. */
  private playAnnouncerSting(intensity: number): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    if (!claimAudioVoice(0.42, true)) return;
    const notes = intensity > 0.9 ? [392, 523.25, 659.25, 783.99] : [330, 440, 554.37];
    notes.forEach((f, i) => {
      this.tone(ctx, out, 'sawtooth', [[f, t0 + i * 0.045]],
        [[0.0001, t0 + i * 0.045], [0.075, t0 + i * 0.045 + 0.015], [0.0001, t0 + i * 0.045 + 0.26]], t0 + i * 0.045 + 0.28, [[2200, t0 + i * 0.045], [700, t0 + i * 0.045 + 0.24]]);
    });
    // Taiko thump
    this.tone(ctx, out, 'sine', [[145, t0], [52, t0 + 0.18]], [[0.22, t0], [0.0001, t0 + 0.2]], t0 + 0.22);
  }

  /** Synthesized studio audience reactions: oohs, ahs, cheers, boos, oofs, gasps, applause! */
  private playCrowd(reaction: CrowdReaction): void {
    const g = this.backing();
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
    const g = this.backing();
    if (!g) return;
    const { ctx, out } = g;
    [311.13, 293.66].forEach((f, i) => {
      const st = t0 + i * 0.22;
      this.tone(ctx, out, 'sawtooth', i === 1 ? [[f, st], [240, st + 0.32]] : [[f, st]], [[0.06, st], [0.0001, st + (i === 1 ? 0.34 : 0.2)]], st + 0.36, [[950, st]]);
    });
  }

  private playHit(style: HitStyle, combo: number, isKo: boolean, rpm = 85): void {
    const g = this.backing();
    if (!g) return;
    const now = g.ctx.currentTime;
    const isPriority = isKo && (style === 'boss_blast' || style === 'strike' || style === 'smash' || style === 'fish');
    const lastStyleAt = this.lastStyleHitAt.get(style) ?? 0;
    // Rate-limit dense swarms & cap concurrent voices so Frenzy/Swarm hits stay sparkling & crisp
    if (!isPriority && (now - this.lastHitAt < 0.038 || now - lastStyleAt < 0.048)) return;
    if (!claimAudioVoice(0.22, isPriority)) return;
    this.lastHitAt = now;
    this.lastStyleHitAt.set(style, now);

    const { ctx, out, noise } = g;
    const pj = this.randJitter(0.065); // ±6.5% organic pitch variation
    const vj = this.randJitter(0.1); // ±10% organic volume variation
    const pitchMult = (PENTA[combo % PENTA.length] ?? 1) * pj;
    const rpmMult = (0.78 + Math.min(0.85, Math.max(0, rpm) / 115)) * pj;

    // Subtle Katamari/Mario pentatonic combo sparkle on streak KOs (combo >= 3)!
    if (isKo && combo >= 3) {
      this.tone(ctx, out, 'sine', [[523.25 * pitchMult, now]], [[0.055 * vj, now], [0.0001, now + 0.14]], now + 0.15);
    }

    switch (style) {
      case 'pop': {
        // Crisp balloon POP climbing a pentatonic scale!
        this.tone(ctx, out, 'sine', [[360 * pitchMult, now], [1180 * pitchMult, now + 0.045]], [[0.18 * vj, now], [0.0001, now + 0.065]], now + 0.07);
        this.noiseBurst(ctx, out, noise, now, 2800 * pj, 0.045, 0.14 * vj);
        break;
      }
      case 'slice': {
        // Brisk kitchen knife SHING!
        this.noiseBurst(ctx, out, noise, now, 3600 * Math.min(1.5, pitchMult), 0.06, 0.12 * vj);
        this.tone(ctx, out, 'triangle', [[1400 * Math.min(1.5, pitchMult), now], [620 * pj, now + 0.07]], [[0.09 * vj, now], [0.0001, now + 0.08]], now + 0.085);
        break;
      }
      case 'slap': {
        // Hilarious rubber-glove SLAP + bouncy BOING!
        this.noiseBurst(ctx, out, noise, now, 1900 * pj, 0.055, 0.24 * vj);
        this.tone(ctx, out, 'sine', [[190 * pj, now + 0.02], [520 * pj, now + 0.13], [280 * pj, now + 0.2]], [[0.14 * vj, now + 0.02], [0.0001, now + 0.22]], now + 0.24);
        break;
      }
      case 'clang': {
        // Cartoon cast-iron frying pan CLANG!
        const freqs = [415, 680, 1140, 1790];
        freqs.forEach((f, i) => {
          this.tone(ctx, out, i === 0 ? 'square' : 'triangle', [[f * (0.95 + (combo % 3) * 0.05) * pj, now]],
            [[(0.1 / (i + 1)) * vj, now], [0.0001, now + 0.26 - i * 0.04]], now + 0.28);
        });
        break;
      }
      case 'strike': {
        // Wooden bowling pin CLACK-STRIKE!
        [0, 0.04, 0.09].forEach((d, i) => {
          this.noiseBurst(ctx, out, noise, now + d, (1400 + i * 500) * pj, 0.05, (0.18 - i * 0.04) * vj);
          this.tone(ctx, out, 'triangle', [[(540 + i * 190) * pj, now + d], [220 * pj, now + d + 0.08]], [[0.16 * vj, now + d], [0.0001, now + d + 0.09]], now + d + 0.1);
        });
        break;
      }
      case 'fish': {
        // Icy frozen-salmon frost crunch + deep wet slap + coin sparkle on piggy-bank KO!
        this.tone(ctx, out, 'sine', [[165 * pj, now], [44, now + 0.22]], [[0.32 * vj, now], [0.0001, now + 0.24]], now + 0.25);
        // High crispy ice-crystal crackle!
        this.noiseBurst(ctx, out, noise, now, 3400 * pj, 0.065, 0.2 * vj);
        this.noiseBurst(ctx, out, noise, now + 0.02, 1350 * pj, 0.09, 0.18 * vj);
        if (isKo) {
          [1568, 2093].forEach((f, i) => {
            this.tone(ctx, out, 'square', [[f * pj, now + 0.04 + i * 0.05]],
              [[0.055 * vj, now + 0.04 + i * 0.05], [0.0001, now + 0.14 + i * 0.05]], now + 0.16 + i * 0.05);
          });
        }
        break;
      }
      case 'smash':
      case 'boss_blast': {
        // Heavy meaty THWACK + deep sub-bass punch + giant squeaky hammer tail!
        this.tone(ctx, out, 'sine', [[(style === 'boss_blast' ? 122 : 134) * pj, now], [36, now + 0.26]],
          [[(style === 'boss_blast' ? 0.36 : 0.33) * vj, now], [0.0001, now + 0.28]], now + 0.29);
        this.noiseBurst(ctx, out, noise, now, 760 * pj, 0.1, 0.23 * vj);
        if (style === 'smash') {
          this.tone(ctx, out, 'sine', [[980 * pj, now + 0.02], [1750 * pj, now + 0.09], [840 * pj, now + 0.16]],
            [[0.1 * vj, now + 0.02], [0.0001, now + 0.17]], now + 0.18);
        }
        break;
      }
      case 'boing': {
        // Rubber duck squeak + boing!
        this.tone(ctx, out, 'sine', [[760 * Math.min(1.4, pitchMult), now], [1420 * Math.min(1.4, pitchMult), now + 0.07], [640 * pj, now + 0.15]],
          [[0.13 * vj, now], [0.0001, now + 0.16]], now + 0.17);
        break;
      }
      case 'scrub': {
        this.noiseBurst(ctx, out, noise, now, 2200 * pj, 0.08, 0.14 * vj);
        this.tone(ctx, out, 'sine', [[880 * pitchMult, now + 0.03], [1320 * pitchMult, now + 0.11]], [[0.08 * vj, now + 0.03], [0.0001, now + 0.12]], now + 0.13);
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
        this.tone(ctx, out, 'sine', [[587.33 * Math.min(1.5, pitchMult), now + 0.02], [880 * Math.min(1.5, pitchMult), now + 0.12]],
          [[0.065 * vj, now + 0.02], [0.0001, now + 0.14]], now + 0.15);
        break;
      }
      case 'tickle': {
        // Playful fluttering feather-duster sparkle trill!
        [0, 0.038, 0.076].forEach((dt, i) => {
          this.tone(ctx, out, 'triangle', [[(784 + i * 260) * Math.min(1.4, pitchMult), now + dt]],
            [[0.08 * vj, now + dt], [0.0001, now + dt + 0.085]], now + dt + 0.095);
        });
        break;
      }
      case 'stamp': {
        // Industrial pneumatic factory press: sharp steam hiss + heavy hydraulic metal thump!
        this.noiseBurst(ctx, out, noise, now, 3200 * pj, 0.06, 0.16 * vj);
        this.tone(ctx, out, 'triangle', [[190 * pj, now + 0.015], [52, now + 0.14]], [[0.24 * vj, now + 0.015], [0.0001, now + 0.16]], now + 0.17);
        break;
      }
      case 'plate_smash': {
        // Bright porcelain dinner-plate shatter clatter!
        this.noiseBurst(ctx, out, noise, now, 4400 * pj, 0.11, 0.2 * vj);
        [1820, 2490, 3120, 1460].forEach((f, i) => {
          const st = now + i * 0.028;
          this.tone(ctx, out, 'triangle', [[f * pj, st], [f * 0.82 * pj, st + 0.09]], [[(0.09 - i * 0.015) * vj, st], [0.0001, st + 0.1]], st + 0.11);
        });
        break;
      }
      case 'twang': {
        // Elastic carnival slingshot TWANG snap!
        this.tone(ctx, out, 'sawtooth', [[155 * pj, now], [640 * pj, now + 0.065], [290 * pj, now + 0.18]],
          [[0.18 * vj, now], [0.0001, now + 0.22]], now + 0.24, [[2100, now]]);
        break;
      }
      case 'piano_slip': {
        // Descending cartoon dangling-piano dissonance glissando!
        [523.25, 466.16, 415.3, 349.23].forEach((f, i) => {
          const st = now + i * 0.042;
          this.tone(ctx, out, 'triangle', [[f * pj, st]], [[0.1 * vj, st], [0.0001, st + 0.13]], st + 0.14);
        });
        break;
      }
      case 'bubble_pop': {
        // Aquatic soap-bubble bloop-pop!
        this.tone(ctx, out, 'sine', [[290 * Math.min(1.5, pitchMult), now], [980 * Math.min(1.5, pitchMult), now + 0.075]],
          [[0.14 * vj, now], [0.0001, now + 0.095]], now + 0.105);
        break;
      }
      case 'vinyl_groove': {
        // Warm lo-fi vinyl needle chirp + mellow Rhodes bell ping!
        this.noiseBurst(ctx, out, noise, now, 3800 * pj, 0.025, 0.08 * vj);
        this.tone(ctx, out, 'sine', [[440 * Math.min(1.6, pitchMult), now]], [[0.11 * vj, now], [0.0001, now + 0.22]], now + 0.24);
        break;
      }
      case 'chomp': {
        // Snappy animatronic wooden/toothy CHOMP clack + river splash!
        this.noiseBurst(ctx, out, noise, now, 1850 * pj, 0.05, 0.22 * vj);
        this.tone(ctx, out, 'square', [[320 * Math.min(1.4, pitchMult), now], [95 * pj, now + 0.065]], [[0.18 * vj, now], [0.0001, now + 0.075]], now + 0.08);
        if (isKo) {
          this.noiseBurst(ctx, out, noise, now + 0.035, 3200 * pj, 0.11, 0.12 * vj);
        }
        break;
      }
      case 'reel': {
        // Chunky brass winch ratchet click-clack + triumphant harbor catch splash!
        this.tone(ctx, out, 'triangle', [[720 * rpmMult, now], [280 * pj, now + 0.055]], [[0.15 * vj, now], [0.0001, now + 0.065]], now + 0.07);
        if (isKo) {
          this.noiseBurst(ctx, out, noise, now, 1400 * pj, 0.18, 0.2 * vj);
          [523.25, 659.25, 1046.5].forEach((f, i) => {
            this.tone(ctx, out, 'triangle', [[f, now + i * 0.05]], [[0.11, now + i * 0.05], [0.0001, now + 0.24 + i * 0.05]], now + 0.26 + i * 0.05);
          });
        }
        break;
      }
      case 'saw':
      case 'shred':
      case 'grate': {
        // RPM-reactive buzzsaw / shredder / grater zip (climbs sharply as you sprint!)
        this.noiseBurst(ctx, out, noise, now, (style === 'saw' ? 2500 : 3100) * rpmMult, 0.09, 0.16 * vj);
        const baseF = (style === 'saw' ? 390 : style === 'shred' ? 620 : 480) * rpmMult;
        this.tone(ctx, out, 'sawtooth', [[baseF, now], [baseF * 1.85, now + 0.08]], [[0.11 * vj, now], [0.0001, now + 0.11]], now + 0.12);
        break;
      }
    }
  }

  private playGoldenJackpot(): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    [987.77, 1318.51, 1567.98, 2093.0].forEach((f, i) => {
      const st = t0 + i * 0.045;
      this.tone(ctx, out, 'triangle', [[f, st]], [[0.13, st], [0.0001, st + 0.24]], st + 0.26);
    });
  }

  /** Punchy Japanese game-show double whistle for Mid-Wave Rushes! */
  private playMidRushWhistle(): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const st = t0 + i * 0.11;
      this.tone(ctx, out, 'sine', [[1180 + i * 320, st], [1760 + i * 420, st + 0.09]], [[0.11, st], [0.0001, st + 0.11]], st + 0.12);
    }
  }

  private playBonk(): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;
    this.tone(ctx, out, 'triangle', [[260, now], [95, now + 0.16]], [[0.24, now], [0.0001, now + 0.18]], now + 0.2);
  }

  private playShockwave(): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;
    this.tone(ctx, out, 'sawtooth', [[220, now], [880, now + 0.24]], [[0.14, now], [0.0001, now + 0.26]], now + 0.28);
  }

  private playCurtainDrumroll(): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out, noise } = g;
    const t0 = ctx.currentTime;
    for (let i = 0; i < 12; i++) {
      const dt = i * 0.085;
      this.noiseBurst(ctx, out, noise, t0 + dt, 650 + i * 45, 0.055, 0.08 + i * 0.008);
    }
  }

  private playWeaponDrop(): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    this.tone(ctx, out, 'sine', [[520, t0], [140, t0 + 0.18], [290, t0 + 0.28]], [[0.2, t0], [0.0001, t0 + 0.3]], t0 + 0.32);
  }

  private playRankFanfare(rank: WaveRank): void {
    const g = this.backing();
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
      const st = t0 + i * 0.075;
      this.tone(ctx, out, 'triangle', [[f, st]], [[0.14, st], [0.0001, st + (i === notes.length - 1 ? 0.5 : 0.2)]], st + 0.55);
    });
  }

  private playLastSpurtSiren(): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const st = t0 + i * 0.14;
      this.tone(ctx, out, 'square', [[740, st], [1180, st + 0.11]], [[0.065, st], [0.0001, st + 0.12]], st + 0.13);
    }
  }

  private playFeverChime(): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    [587.33, 739.99, 880, 1174.66].forEach((f, i) => {
      const st = t0 + i * 0.05;
      this.tone(ctx, out, 'sine', [[f, st]], [[0.1, st], [0.0001, st + 0.22]], st + 0.24);
    });
  }

  private playBossCrack(): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out, noise } = g;
    const t0 = ctx.currentTime;
    this.noiseBurst(ctx, out, noise, t0, 1600, 0.22, 0.28);
    this.tone(ctx, out, 'sawtooth', [[220, t0], [60, t0 + 0.35]], [[0.22, t0], [0.0001, t0 + 0.38]], t0 + 0.4);
  }

  /** Crisp Rhythm-Heaven 4-beat rising woodblock/cowbell count-in ("1 - 2 - 3 - GO!") before double-time sprints! */
  private playCountInBeat(beat: number): void {
    const g = this.backing();
    if (!g) return;
    const { ctx, out } = g;
    const t0 = ctx.currentTime;
    const freqs = [587.33, 659.25, 783.99, 1046.5];
    const baseF = freqs[Math.max(0, Math.min(3, beat - 1))]!;
    for (const [ratio, gainPeak] of [[1, 0.16], [1.505, 0.085]] as const) {
      this.tone(ctx, out, beat >= 4 ? 'square' : 'triangle', [[baseF * ratio, t0], [baseF * ratio * 0.92, t0 + 0.11]],
        [[0.0001, t0], [gainPeak, t0 + 0.006], [0.0001, t0 + (beat >= 4 ? 0.18 : 0.11)]], t0 + (beat >= 4 ? 0.2 : 0.13));
    }
  }

  /** One oscillator: `hz`, `gain` and the optional low-pass `lp` are [value, time] points, ramped between (a rise in gain is a linear attack). */
  private tone(ctx: AudioContext, out: AudioNode, type: OscillatorType, hz: number[][], gain: number[][], stop: number, lp?: number[][]): void {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    const ramp = (p: AudioParam, pts: number[][]) => pts.forEach(([v, t], i) => {
      if (!i) p.setValueAtTime(v!, t!);
      else if (p === g.gain && v! > pts[i - 1]![0]!) p.linearRampToValueAtTime(v!, t!);
      else p.exponentialRampToValueAtTime(v!, t!);
    });
    ramp(o.frequency, hz); ramp(g.gain, gain);
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; ramp(f.frequency, lp); o.connect(f); f.connect(g); } else o.connect(g);
    g.connect(out);
    o.start(hz[0]![1]!); o.stop(stop);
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
    this.announcer.dispose();
    this.mix?.disconnect();
    this.mix = undefined;
  }
}
