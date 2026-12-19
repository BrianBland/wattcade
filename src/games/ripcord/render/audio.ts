// RIPCORD's bespoke synth: impacts, rising roll, cash-out stings and a restrained gothic drum backing.
// Call tick() every render. Everything is one-shot and locked to the sim state: no timers, no loops.
// Nothing but the countdown sounds unless the rider is pedaling.
import { ambientDucked, claimAudioVoice, sfxGraph } from '../../../audio/sfx';
import type { State } from '../sim/game';

type Effect = State['fx'][number];
type Bus = { ctx: AudioContext; act: GainNode; cue: GainNode; noise: AudioBuffer };
type Note = {
  f: number;
  to?: number;
  dur: number;
  vol: number;
  at?: number;
  /** fade-in seconds */ atk?: number;
  wave?: OscillatorType | 'noise';
  filter?: BiquadFilterType;
  q?: number;
};
type Live = { src: AudioScheduledSourceNode; gain: GainNode; cue: boolean };

const STEP = 0.11; // sixteenth note, about 136 BPM
const AHEAD = 0.1;
const BASS = [36.7, 36.7, 38.9, 36.7, 43.65, 36.7, 38.9, 34.65]; // D phrygian, one note per half bar
const ROLL = [293.66, 349.23, 440, 587.33];

/** Stacked inharmonic partials: a cracked church bell. */
const toll = (f: number, vol: number, dur: number, at = 0): Note[] =>
  [1, 2.01, 2.76, 4.07].map((m, i) => ({ f: f * m, dur: dur / (1 + i * 0.45), vol: vol / (1 + i), at }));
const thud = (f: number, vol: number, dur: number, at = 0): Note => ({ f, to: f * 0.35, dur, vol, at });
const hiss = (f: number, vol: number, dur: number, at = 0, to?: number, q = 1): Note => ({
  wave: 'noise',
  filter: 'bandpass',
  f,
  to,
  dur,
  vol,
  at,
  q,
});

function roll(f: Effect): Note[] {
  const slot = Math.max(1, Math.min(4, Math.round(f.power)));
  const pitch = ROLL[slot - 1]!;
  const flavour: Note =
    f.soul === 'Wolf'
      ? { wave: 'sawtooth', filter: 'lowpass', f: pitch / 3, to: pitch / 4, dur: 0.16, vol: 0.055, atk: 0.025 }
      : f.soul === 'Blood'
        ? hiss(pitch * 2.4, 0.07, 0.11, 0.015, pitch * 0.8, 4)
        : f.soul === 'Storm'
          ? { wave: 'square', filter: 'highpass', f: pitch * 6, to: pitch * 2, dur: 0.07, vol: 0.022 }
          : { f: pitch * 2.76, dur: 0.38, vol: 0.026 };
  return [
    hiss(1900 + slot * 450, 0.11, 0.028, 0, undefined, 6), // ratchet tooth
    { wave: 'triangle', f: pitch * 0.94, to: pitch, dur: 0.14 + slot * 0.035, vol: 0.075 + slot * 0.008 },
    thud(150 + slot * 22, 0.075, 0.08),
    hiss(2400, 0.07, 0.022, 0.08, undefined, 6),
    hiss(2900, 0.06, 0.022, 0.17, undefined, 6),
    { ...flavour, at: 0.28 },
  ];
}

function spell(f: Effect): Note[] {
  if (f.power >= 5)
    return [
      thud(105, 0.34, 0.75),
      hiss(5200, 0.17, 0.55, 0, 180, 0.5),
      ...[146.83, 174.61, 220].map((n): Note => ({
        wave: 'sawtooth',
        filter: 'lowpass',
        f: n,
        to: n * 0.985,
        dur: 0.9,
        vol: 0.045,
        atk: 0.035,
        at: 0.035,
      })),
      ...toll(293.66, 0.07, 1.2, 0.07),
    ];
  switch (f.soul) {
    case 'Wolf':
      return [
        { wave: 'sawtooth', filter: 'lowpass', f: 138, to: 67, dur: 0.24, vol: 0.085, atk: 0.018 },
        hiss(850, 0.09, 0.19, 0, 270, 1.8),
        hiss(2600, 0.09, 0.035, 0.11, undefined, 4), // jaw snap
      ];
    case 'Blood':
      return [hiss(1300, 0.12, 0.2, 0, 230, 2.5), thud(185, 0.11, 0.16, 0.02), { f: 520, to: 115, dur: 0.14, vol: 0.05 }];
    case 'Storm':
      return [
        hiss(6500, 0.15, 0.045, 0, 2400, 0.7),
        { wave: 'sawtooth', filter: 'highpass', f: 2400, to: 190, dur: 0.14, vol: 0.055 },
        hiss(3300, 0.065, 0.1, 0.065, 900, 3),
      ];
    default:
      return [thud(120, 0.09, 0.12), ...toll(392, 0.06, 0.65)];
  }
}

/** The hand is sacrificed: an inward breath, one rising voice per card rank, then the blow. */
function shadow(power: number): Note[] {
  const n = Math.max(1, Math.min(5, Math.round(power)));
  const land = 0.14 + n * 0.055;
  return [
    { ...hiss(240, 0.13, land, 0, 3600, 1.2), atk: land * 0.8 },
    ...Array.from({ length: n }, (_, i): Note => ({
      wave: 'triangle',
      f: [293.66, 349.23, 440, 554.37, 587.33][i]!,
      dur: 0.3,
      vol: 0.065,
      at: 0.05 + i * 0.055,
    })),
    thud(92 + n * 5, 0.27 + n * 0.015, 0.6, land),
    hiss(2100, 0.14, 0.38, land, 160, 0.6),
    ...toll(146.83, 0.075, 1.1, land),
  ];
}

/** Cash-out: the chain tears link by link into a resolving chord. */
function rip(chain: number): Note[] {
  const links = Math.max(3, Math.min(8, chain));
  const end = links * 0.042;
  return [
    ...Array.from({ length: links }, (_, i): Note[] => [
      hiss(1600 + i * 340, 0.1, 0.035, i * 0.042, undefined, 7),
      { wave: 'square', filter: 'lowpass', f: 220 * 2 ** (i / 6), dur: 0.055, vol: 0.026, at: i * 0.042 },
    ]).flat(),
    thud(115, 0.28, 0.48, end),
    hiss(4200, 0.12, 0.3, end, 320, 0.7),
    ...[293.66, 440, 587.33, 739.99].map((f, i): Note => ({
      wave: 'triangle',
      f,
      dur: 0.55,
      vol: 0.05,
      at: end + i * 0.025,
    })),
  ];
}

/** Notes, budget priority and minimum spacing for one sim effect. */
function voiceOf(f: Effect): { key: string; gap: number; priority: boolean; notes: Note[] } {
  const base = { key: f.kind as string, gap: 0, priority: false };
  switch (f.kind) {
    case 'roll':
      return { ...base, priority: true, notes: roll(f) };
    case 'spell': {
      const big = f.power >= 5;
      return { key: big ? 'finisher' : 'spell' + f.soul, gap: big ? 0.25 : 0.14, priority: big, notes: spell(f) };
    }
    case 'shadow':
      return { ...base, priority: true, notes: shadow(f.power) };
    case 'rip':
      return { ...base, priority: true, notes: rip(f.power) };
    case 'boss':
      return {
        ...base,
        priority: true,
        notes: [
          thud(82, 0.36, 1.2),
          hiss(900, 0.16, 1.1, 0, 70, 0.5),
          ...toll(110, 0.12, 2.2, 0.12),
          ...toll(146.83, 0.07, 1.8, 0.5),
        ],
      };
    case 'pick':
      return {
        ...base,
        priority: true,
        notes: [146.83, 220, 311.13].map((n, i): Note => ({
          wave: 'triangle',
          f: n,
          dur: 0.5,
          vol: 0.055,
          at: i * 0.06,
        })),
      };
    case 'break':
      return { ...base, gap: 0.14, notes: [hiss(2000, 0.1, 0.14, 0, 260, 3), thud(210, 0.09, 0.12)] };
    case 'kill':
      return {
        ...base,
        gap: 0.12,
        notes: [thud(f.power > 1 ? 130 : 180, 0.12, 0.11), hiss(f.power > 1 ? 1100 : 1700, 0.075, 0.075, 0, 500, 2)],
      };
    case 'slash':
      return {
        ...base,
        gap: 0.14,
        notes:
          f.power > 1
            ? [hiss(3800, 0.075, 0.055, 0, 1300, 2), thud(240, 0.07, 0.06), { f: 1760, to: 1500, dur: 0.09, vol: 0.018 }]
            : [{ ...hiss(900, 0.035, 0.11, 0, 2800, 1.4), atk: 0.04 }],
      };
    default:
      return { ...base, notes: [] }; // kinds the sim does not emit yet (W1-D voices them)
  }
}

export class RipAudio {
  private bus: Bus | null = null;
  private live = new Set<Live>();
  private recent = new Map<string, number>();
  private seen = -1;
  private t = -1;
  private step = -1;
  /** AudioContext time minus sim time, so drum hits keep an even grid between render frames. */
  private anchor = 0;
  private count = 0;
  private moving = false;
  private dead = false;

  tick(s: State): void {
    if (this.dead) return;
    // The first frame and any jump in sim time only mark history, so nothing replays.
    const seek = this.t < 0 || s.t < this.t || s.t - this.t > 0.5;
    this.t = s.t;
    const count = s.warning ? Math.ceil(s.countdown) : 0;
    const newCount = !seek && count > 0 && count <= 4 && count !== this.count;
    this.count = count;
    const after = this.seen;
    this.seen = s.fx.reduce((max, f) => Math.max(max, f.id), seek ? 0 : this.seen);

    const g = sfxGraph();
    if (!g) return this.silence(); // muted, locked or interrupted
    const bus = this.connect(g);
    const now = bus.ctx.currentTime;
    if (seek) {
      this.stop(true);
      this.recent.clear();
      this.step = -1;
    }
    const ducked = ambientDucked();
    bus.cue.gain.setTargetAtTime(ducked ? 0.55 : 1, now, 0.02);
    const moving = s.cue.moving;
    if (this.moving && !moving) this.stop(false);
    this.moving = moving;
    bus.act.gain.setTargetAtTime(moving ? (ducked ? 0.4 : 1) : 0, now, 0.015);

    if (newCount) {
      const push = s.warning === 'push';
      const f = (push ? [880, 659.25, 554.37, 440] : [587.33, 440, 440, 440])[count - 1]!;
      this.sound(
        [{ wave: 'triangle', f, dur: count === 1 ? 0.2 : 0.09, vol: 0.085 }, hiss(2500, 0.055, 0.025, 0, undefined, 8)],
        0,
        true,
        true,
      );
    }
    if (!moving) {
      this.step = -1;
      return;
    }
    if (!seek)
      for (const f of s.fx) {
        if (f.id <= after || s.t - f.at >= 0.2) continue;
        const v = voiceOf(f);
        if (!v.notes.length) continue;
        if (v.gap && now - (this.recent.get(v.key) ?? -1) < v.gap) continue;
        const jitter = v.priority ? 1 : 0.96 + Math.random() * 0.08;
        if (this.sound(v.notes, 0, v.priority, false, jitter)) this.recent.set(v.key, now);
      }
    if (!ducked && s.t < s.duration) this.backing(s, now);
    else this.step = -1;
  }

  dispose(): void {
    this.dead = true;
    this.silence();
  }

  private backing(s: State, now: number): void {
    const next = Math.floor(s.t / STEP) + 1;
    if (this.step < next - 1 || this.step > next + 2) {
      this.step = next;
      this.anchor = now - s.t;
    }
    if (Math.abs(now - s.t - this.anchor) > 0.07) this.anchor = now - s.t;
    while (this.step * STEP - s.t <= AHEAD) {
      const delay = Math.max(0, this.anchor + this.step * STEP - now);
      const notes = this.groove(s, this.step++);
      if (notes.length) this.sound(notes, delay, false, false);
    }
  }

  private groove(s: State, step: number): Note[] {
    const i = step % 16;
    const bar = Math.floor(step / 16);
    const hot = s.cue.kind === 'push' || (!s.dead && !!s.stage.boss);
    const calm = !!s.draft || s.cue.kind === 'easy';
    const lift = s.cue.on ? 1 : 0.65;
    const notes: Note[] = [];
    if (calm ? i === 0 || i === 10 : hot ? i % 4 === 0 : i === 0 || i === 7 || i === 10)
      notes.push(thud(112, (calm ? 0.05 : 0.085) * lift, 0.13));
    if (!calm && (i === 4 || i === 12))
      notes.push(hiss(1500, 0.045 * lift, 0.09, 0, 800, 1.2), {
        wave: 'triangle',
        f: 185,
        to: 130,
        dur: 0.07,
        vol: 0.028 * lift,
      });
    if (!calm && (hot || i % 2 === 0))
      notes.push(hiss(7200, (i % 4 === 2 ? 0.024 : 0.012) * lift, 0.025, 0, undefined, 2));
    if (calm ? i === 0 : hot ? i % 2 === 0 : i % 4 === 2) {
      const f = BASS[(bar * 2 + (i >> 3)) % BASS.length]! * 2;
      notes.push({
        wave: 'sawtooth',
        filter: 'lowpass',
        f,
        dur: calm ? 0.7 : 0.18,
        vol: (calm ? 0.025 : 0.04) * lift,
        atk: 0.012,
      });
    }
    if (i === 0 && bar % 4 === 0) notes.push(...toll(hot ? 220 : 146.83, 0.022, 1.3));
    return notes;
  }

  private connect(g: { ctx: AudioContext; out: AudioNode; noise: AudioBuffer }): Bus {
    if (this.bus?.ctx === g.ctx) return this.bus;
    this.silence();
    const act = g.ctx.createGain(),
      cue = g.ctx.createGain();
    act.connect(g.out);
    cue.connect(g.out);
    return (this.bus = { ctx: g.ctx, act, cue, noise: g.noise });
  }

  /** One composite sound costs one slot of the shared voice budget. */
  private sound(notes: Note[], delay: number, priority: boolean, cue: boolean, pitch = 1): boolean {
    const bus = this.bus!;
    const length = delay + notes.reduce((max, n) => Math.max(max, (n.at ?? 0) + n.dur), 0);
    if (!claimAudioVoice(length, priority)) return false;
    const c = bus.ctx;
    for (const n of notes) {
      const t0 = c.currentTime + delay + (n.at ?? 0),
        end = t0 + n.dur;
      const gain = c.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(n.vol, t0 + Math.min(n.atk ?? 0.004, n.dur * 0.8));
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      let src: AudioScheduledSourceNode, freq: AudioParam | undefined;
      if (n.wave === 'noise') {
        const b = c.createBufferSource();
        b.buffer = bus.noise;
        b.loop = true; // the shared buffer is short; stop() below ends it
        src = b;
      } else {
        const o = c.createOscillator();
        o.type = n.wave ?? 'sine';
        freq = o.frequency;
        src = o;
      }
      let filter: BiquadFilterNode | undefined;
      if (n.filter) {
        filter = c.createBiquadFilter();
        filter.type = n.filter;
        filter.Q.value = n.q ?? 0.8;
        if (n.wave === 'noise') freq = filter.frequency;
        else filter.frequency.value = n.filter === 'lowpass' ? Math.max(420, n.f * 6) : n.f * 0.5;
        src.connect(filter);
        filter.connect(gain);
      } else src.connect(gain);
      freq?.setValueAtTime(n.f * pitch, t0);
      if (n.to) freq?.exponentialRampToValueAtTime(n.to * pitch, end);
      gain.connect(cue ? bus.cue : bus.act);
      const voice: Live = { src, gain, cue };
      this.live.add(voice);
      src.onended = () => {
        this.live.delete(voice);
        src.disconnect();
        filter?.disconnect();
        gain.disconnect();
      };
      src.start(t0);
      src.stop(end + 0.02);
    }
    return true;
  }

  /** Cut ringing and scheduled notes; `all` includes the countdown. */
  private stop(all: boolean): void {
    for (const v of this.live) {
      if (v.cue && !all) continue;
      try {
        v.gain.disconnect();
        v.src.stop();
      } catch {
        /* already stopped */
      }
      this.live.delete(v);
    }
  }

  private silence(): void {
    this.stop(true);
    this.bus?.act.disconnect();
    this.bus?.cue.disconnect();
    this.bus = null;
    this.step = -1;
    this.moving = false;
  }
}
