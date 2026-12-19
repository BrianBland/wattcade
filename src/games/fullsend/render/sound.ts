// Full Send's sound: continuous voices (rocket, wind, jet, re-entry), one-shots from `soundCues`, and a small generative
// music bed per layer (ground / sky / moon / sea / sprint). Thin glue on the shared graph (audio/sfx.ts, audio/voices.ts):
// nothing plays when sound is off.
import { audioOut, claimAudioVoice, play, sfxGraph, type SfxName } from '../../../audio/sfx';
import { setVoice, stopVoices } from '../../../audio/voices';
import type { FullSendSnapshot } from '../sim/sim';
import { layerSwitchNow, soundBeds, soundCues, type Cue, type MusicLayer } from './soundCues';

const STOCK: Partial<Record<Cue, [SfxName, number, number?]>> = {
  perfect: ['chime', 0.45, 1.2], clean: ['chime', 0.3, 0.9], crash: ['wreck', 0.55], launch: ['whoosh', 0.8, 0.6], moonShot: ['whoosh', 0.8, 0.45],
  arrive: ['reward', 0.4], edge: ['whoosh', 0.6, 1.4], reentry: ['rumble', 0.8], splash: ['splash', 0.9], breach: ['splash', 0.7, 1.3],
  ring: ['pickup', 0.5, 1.2], star: ['coin', 0.35, 1.4], smash: ['chitinCrunch', 0.45], roar: ['roar', 0.9], rumble: ['rumble', 0.8, 0.7],
  snap: ['screech', 0.4, 0.6], caught: ['hurt', 0.6], tick: ['count', 0.6], go: ['go', 0.7], medal: ['milestone', 0.6], miss: ['deny', 0.4],
  jetOn: ['ignite', 0.5], jetWeak: ['deny', 0.25, 0.8], fork: ['bell', 0.35], forkPick: ['uiTick', 0.5], menuMove: ['uiMove', 0.5], menuPick: ['uiSelect', 0.6],
  trick: ['whoosh', 0.35, 1.6], pace: ['chime', 0.4, 1.5], charge: ['ignite', 0.8, 0.8], pb: ['reward', 0.55, 1.1],
  flip: ['railReady', 0.6], megaRamp: ['surge', 0.5, 0.8], glide: ['windGust', 1, 1.2], scorch: ['flame', 0.6, 0.8],
};

type Layer = MusicLayer;
/** Per layer: beats per minute, a root (MIDI), a bass line and an arpeggio (scale degrees), waveforms and level. */
const SCORE: Record<Layer, { bpm: number; root: number; bass: number[]; arp: number[]; wave: OscillatorType; level: number; kick: boolean }> = {
  menu: { bpm: 96, root: 57, bass: [0, 0, 5, 7], arp: [0, 4, 7, 11, 7, 4], wave: 'triangle', level: 0.05, kick: false },
  ground: { bpm: 118, root: 52, bass: [0, 0, 8, 7, 5, 5, 3, 7], arp: [0, 7, 12, 7, 15, 12, 7, 3], wave: 'square', level: 0.035, kick: true },
  sprintGold: { bpm: 164, root: 55, bass: [0, 0, 0, 3, 5, 5, 7, 10], arp: [12, 19, 24, 19, 15, 19, 12, 15], wave: 'sawtooth', level: 0.05, kick: true },
  sprint: { bpm: 150, root: 52, bass: [0, 0, 0, 3, 5, 5, 7, 10], arp: [12, 15, 19, 15, 12, 10, 7, 10], wave: 'sawtooth', level: 0.04, kick: true },
  sky: { bpm: 100, root: 60, bass: [0, 5, 7, 5], arp: [0, 4, 7, 12, 16, 12, 7, 4], wave: 'triangle', level: 0.05, kick: false },
  moon: { bpm: 72, root: 50, bass: [0, 3, 7, 5], arp: [12, 19, 15, 22, 19, 15], wave: 'sine', level: 0.06, kick: false },
  sea: { bpm: 84, root: 48, bass: [0, 0, 5, 3], arp: [0, 3, 7, 10, 7, 3], wave: 'triangle', level: 0.045, kick: false },
  done: { bpm: 90, root: 55, bass: [0, 5, 7, 0], arp: [0, 4, 7, 12], wave: 'triangle', level: 0.04, kick: false },
};
/** Rings caught in a row climb this ladder (semitones, major pentatonic) so a clean line through them plays a rising run. */
const RING_LADDER = [0, 2, 4, 7, 9, 12], RING_RUN_S = 5;
const mtof = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class FullSendSound {
  private prev: FullSendSnapshot | null = null;
  private bus: GainNode | null = null; private lp: BiquadFilterNode | null = null; private layer: Layer | null = null; private step = 0; private nextAt = 0;

  private ringRun = 0; private ringT = -99; private noise: AudioBuffer | null = null;
  private idle: ReturnType<typeof setTimeout> | null = null;

  update(s: FullSendSnapshot, running: boolean): void {
    // no frames for a moment (paused, tab hidden, ride over): go quiet rather than drone
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => { // fade, not a hard step (a step to 0 mid-note clicks)
      stopVoices('fullsend.'); const a = audioOut();
      if (this.bus && a) { this.bus.gain.cancelScheduledValues(a.ctx.currentTime); this.bus.gain.setTargetAtTime(0, a.ctx.currentTime, 0.04); }
    }, 300);
    const cues = soundCues(this.prev, s);
    this.prev = s;
    if (!sfxGraph()) { stopVoices('fullsend.'); return; }
    const b = soundBeds(s), on = running ? 1 : 0, muff = b.muffled ? 0.35 : 1;
    setVoice('fullsend.rocket', { wave: 'sawtooth', freq: b.rocketHz, gain: 0.05 * b.rocket * on, glide: 0.12, filter: { type: 'lowpass', freq: (300 + 900 * b.rocket) * muff, q: 1.5 } });
    setVoice('fullsend.roar', { wave: 'noise', freq: 0, gain: 0.06 * b.rocket * on, glide: 0.12, filter: { type: 'bandpass', freq: (180 + 400 * b.rocket) * muff, q: 0.8 } });
    setVoice('fullsend.wind', { wave: 'noise', freq: 0, gain: 0.05 * b.wind * on, glide: 0.2, filter: { type: 'bandpass', freq: b.windHz * muff, q: 0.6 } });
    setVoice('fullsend.jet', { wave: 'noise', freq: 0, gain: 0.08 * b.jet * on, glide: 0.06, filter: { type: 'highpass', freq: 1400, q: 0.7 } });
    setVoice('fullsend.reentry', { wave: 'noise', freq: 0, gain: 0.12 * b.reentry * on, glide: 0.1, filter: { type: 'lowpass', freq: 500, q: 1 } });
    if (running) for (const c of cues) {
      const st = STOCK[c];
      if (c === 'ring') { // in tune (no jitter): each ring within a few seconds of the last steps up the ladder
        this.ringRun = s.t - this.ringT < RING_RUN_S && s.t >= this.ringT ? Math.min(this.ringRun + 1, RING_LADDER.length - 1) : 0;
        this.ringT = s.t;
        play('pickup', { vol: 0.5, pitch: 1.2 * Math.pow(2, RING_LADDER[this.ringRun] / 12), jitter: 0 });
      } else if (st) play(st[0], { vol: st[1], pitch: (st[2] ?? 1) * (b.muffled ? 0.8 : 1), minGapS: c === 'smash' ? 0.05 : c === 'star' ? 0.06 : undefined });
      if (c === 'land' || c === 'landHard') this.thud(c === 'landHard' ? 0.35 : 0.15);
      else if (c === 'scorch') this.sizzle();
    }
    this.music(b.music, running, b.musicLp);
  }

  private thud(vol: number) {
    const g = sfxGraph(); if (!g || !claimAudioVoice(0.22)) return;
    const c = g.ctx, t = c.currentTime, o = c.createOscillator(), e = c.createGain();
    const pj = 1 + (Math.random() * 2 - 1) * 0.06, vj = 1 + (Math.random() * 2 - 1) * 0.08; // no two landings thump alike
    o.type = 'sine'; o.frequency.setValueAtTime(110 * pj, t); o.frequency.exponentialRampToValueAtTime(40 * pj, t + 0.18);
    e.gain.setValueAtTime(vol * vj, t); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(e); e.connect(g.out); o.start(t); o.stop(t + 0.22);
  }

  /** A hiss that fizzles out under the flame burst: high-passed noise, falling cutoff, budgeted. */
  private sizzle() {
    const g = sfxGraph(); if (!g || !claimAudioVoice(0.6)) return;
    const c = g.ctx, t = c.currentTime;
    if (!this.noise || this.noise.sampleRate !== c.sampleRate) {
      this.noise = c.createBuffer(1, Math.floor(c.sampleRate * 0.6), c.sampleRate);
      const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain();
    src.buffer = this.noise; f.type = 'highpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(1800, t + 0.55);
    e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(0.18, t + 0.02); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.58);
    src.connect(f); f.connect(e); e.connect(g.out); src.start(t); src.stop(t + 0.6);
  }

  private music(layer: Layer, running: boolean, lpHz: number) {
    const a = audioOut(); if (!a) { this.stopMusic(); return; }
    const c = a.ctx, now = c.currentTime;
    if (!this.bus) {
      this.bus = c.createGain(); this.bus.gain.value = 0; this.nextAt = now + 0.1;
      this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = lpHz; this.lp.Q.value = 0.7;
      this.bus.connect(this.lp); this.lp.connect(a.out);
    }
    this.lp?.frequency.setTargetAtTime(lpHz, now, 0.25); // the bed brightens with effort in a sprint
    if (this.layer === null) { this.layer = layer; this.step = 0; }
    this.bus.gain.setTargetAtTime(running && !a.ducked ? 1 : 0, now, 0.5);
    if (!running || a.ducked) { this.nextAt = Math.max(this.nextAt, now + 0.1); return; }
    if (this.nextAt < now - 0.5) this.nextAt = now + 0.05; // the tab slept: don't burst
    while (this.nextAt < now + 0.3) {
      // a new layer (and its tempo) comes in on the next bar line, never mid-phrase
      if (layer !== this.layer && layerSwitchNow(this.step, this.layer, layer)) { this.layer = layer; this.step = 0; }
      const sc = SCORE[this.layer!], spb = 60 / sc.bpm / 2; // eighth notes
      const i = this.step, t = this.nextAt;
      if (i % 2 === 0) this.note(c, sc.wave === 'sine' ? 'sine' : 'triangle', mtof(sc.root - 12 + sc.bass[(i / 2) % sc.bass.length]), t, spb * 1.8, sc.level * 1.4);
      this.note(c, sc.wave, mtof(sc.root + 12 + sc.arp[i % sc.arp.length]), t, spb * 0.9, sc.level * 0.6);
      if (sc.kick && i % 4 === 0) this.kick(c, t);
      this.step++; this.nextAt += spb;
    }
  }
  private note(c: AudioContext, wave: OscillatorType, f: number, t: number, dur: number, vol: number) {
    if (!this.bus) return;
    const o = c.createOscillator(), e = c.createGain(); o.type = wave; o.frequency.value = f;
    e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(vol, t + 0.01); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(e); e.connect(this.bus); o.start(t); o.stop(t + dur + 0.02);
  }
  private kick(c: AudioContext, t: number) {
    if (!this.bus) return;
    const o = c.createOscillator(), e = c.createGain(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    e.gain.setValueAtTime(0.12, t); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(e); e.connect(this.bus); o.start(t); o.stop(t + 0.16);
  }
  private stopMusic() {
    for (const n of [this.bus, this.lp]) if (n) { try { n.disconnect(); } catch { /* gone */ } }
    this.bus = null; this.lp = null; this.layer = null;
  }

  dispose(): void { if (this.idle) clearTimeout(this.idle); stopVoices('fullsend.'); this.stopMusic(); this.noise = null; }
}
