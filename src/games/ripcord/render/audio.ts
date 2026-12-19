// RIPCORD's bespoke synth: impacts, rising roll, cash-out stings and a restrained gothic drum backing.
// Call tick() every render. Everything is one-shot and locked to the sim state: no timers, no loops.
// Nothing but the countdown sounds unless the rider is pedaling.
import { ambientDucked, claimAudioVoice, sfxGraph } from '../../../audio/sfx';
import type { State } from '../sim/game';
import {
  downbeat,
  freshFx,
  hiss,
  holeFor,
  planGrid,
  score,
  stepAt,
  thud,
  timeOf,
  toll,
  type Grid,
  type MusicView,
  type Note,
} from './music';
import { jackpotNotes, reelNotes, setSize } from './reelAudio';
import { BEATS, CUT, KNEEL } from './rite/afterimage';

type Effect = State['fx'][number];
type Bus = {
  ctx: AudioContext;
  act: GainNode;
  cue: GainNode;
  mus: GainNode;
  noise: AudioBuffer;
};
type Live = { src: AudioScheduledSourceNode; gain: GainNode; cue: boolean };
/** Snapshot fields later waves add; read defensively. */
type Extra = {
  mixHole?: number;
  seg?: { pace?: string; left?: number };
  offer?: { kind?: string } | null;
};

const AHEAD = 0.1;
const ROLL = [293.66, 349.23, 440, 587.33];

/** The landing soul's family voice (howl, wet thump, zap or toll) on top of the reel's clunk (reelAudio.ts). */
function roll(f: Effect): Note[] {
  const slot = Math.max(1, Math.min(4, Math.round(f.power)));
  const pitch = ROLL[slot - 1]!;
  const land: Note[] =
    f.soul === 'Wolf'
      ? [
          {
            wave: 'sawtooth',
            filter: 'lowpass',
            f: pitch / 4,
            to: pitch / 2.6,
            dur: 0.12,
            vol: 0.05,
            atk: 0.03,
            q: 3,
          },
          {
            wave: 'sawtooth',
            filter: 'lowpass',
            f: pitch / 2.6,
            to: pitch / 5,
            dur: 0.2,
            vol: 0.045,
            at: 0.11,
            q: 3,
          },
        ]
      : f.soul === 'Blood'
        ? [thud(95, 0.1, 0.16), { ...hiss(420, 0.07, 0.12, 0.01, 140, 2.5), filter: 'lowpass' }]
        : f.soul === 'Storm'
          ? [
              {
                wave: 'square',
                filter: 'highpass',
                f: pitch * 6,
                to: pitch * 2,
                dur: 0.07,
                vol: 0.022,
              },
              hiss(6200, 0.05, 0.04, 0.03, 2600, 1),
            ]
          : toll(pitch, 0.04, 0.5);
  return [
    {
      wave: 'triangle',
      f: pitch * 0.94,
      to: pitch,
      dur: 0.12 + slot * 0.03,
      vol: 0.05 + slot * 0.006,
      at: 0.02,
    },
    ...land.map((n) => ({ ...n, at: (n.at ?? 0) + 0.05 })),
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
        {
          wave: 'sawtooth',
          filter: 'lowpass',
          f: 138,
          to: 67,
          dur: 0.24,
          vol: 0.085,
          atk: 0.018,
        },
        hiss(850, 0.09, 0.19, 0, 270, 1.8),
        hiss(2600, 0.09, 0.035, 0.11, undefined, 4), // jaw snap
      ];
    case 'Blood':
      return [
        hiss(1300, 0.12, 0.2, 0, 230, 2.5),
        thud(185, 0.11, 0.16, 0.02),
        { f: 520, to: 115, dur: 0.14, vol: 0.05 },
      ];
    case 'Storm':
      return [
        hiss(6500, 0.15, 0.045, 0, 2400, 0.7),
        {
          wave: 'sawtooth',
          filter: 'highpass',
          f: 2400,
          to: 190,
          dur: 0.14,
          vol: 0.055,
        },
        hiss(3300, 0.065, 0.1, 0.065, 900, 3),
      ];
    default:
      return [thud(120, 0.09, 0.12), ...toll(392, 0.06, 0.65)];
  }
}

/** The hand is sacrificed: an inward breath through the flash-steps, one rising voice per rank, two heartbeats in the
 *  kneel (the stage darkens on them: rite/afterimage.ts `BEATS`), then the blow on the split (`land`). */
function shadow(power: number, land: number): Note[] {
  const n = Math.max(1, Math.min(5, Math.round(power)));
  const kneel = land - KNEEL;
  return [
    { ...hiss(240, 0.11, kneel, 0, 3600, 1.2), atk: kneel * 0.8 },
    ...Array.from({ length: n }, (_, i): Note => ({
      wave: 'triangle',
      f: [293.66, 349.23, 440, 554.37, 587.33][i]!,
      dur: 0.22,
      vol: 0.05,
      at: (i * kneel) / (n + 1),
    })),
    ...BEATS.map((b, i) => thud(i ? 52 : 58, i ? 0.16 : 0.2, 0.14, kneel + b)),
    thud(88 + n * 5, 0.3 + n * 0.015, 0.7, land),
    { f: 46, to: 33, dur: 0.9, vol: 0.2, at: land },
    hiss(2100, 0.14, 0.38, land, 160, 0.6),
    ...toll(146.83, 0.075, 1.3, land),
  ];
}

/** Cash-out: the chain tears link by link through the hole into a resolving chord. */
function rip(chain: number, end: number): Note[] {
  const links = Math.max(3, Math.min(8, chain));
  const gap = end / links;
  return [
    ...Array.from({ length: links }, (_, i): Note[] => [
      hiss(1600 + i * 340, 0.09, 0.03, i * gap, undefined, 7),
      {
        wave: 'square',
        filter: 'lowpass',
        f: 220 * 2 ** (i / 6),
        dur: 0.05,
        vol: 0.022,
        at: i * gap,
      },
    ]).flat(),
    thud(110, 0.32, 0.55, end),
    { f: 49, to: 36, dur: 0.8, vol: 0.18, at: end },
    hiss(4200, 0.12, 0.32, end, 320, 0.7),
    ...[293.66, 440, 587.33, 739.99].map((f, i): Note => ({
      wave: 'triangle',
      f,
      dur: 0.6,
      vol: 0.05,
      at: end + i * 0.025,
    })),
  ];
}

/** A short rising fanfare: relics, objectives and won trials. `big` adds a bell and a fifth above. */
function stinger(big: boolean): Note[] {
  const line = big ? [293.66, 440, 587.33, 880] : [293.66, 440, 587.33];
  return [
    ...line.map((f, i): Note => ({
      wave: 'triangle',
      f,
      dur: 0.42,
      vol: 0.05,
      at: i * 0.07,
    })),
    ...(big ? [...toll(587.33, 0.05, 1.4, 0.21), hiss(6000, 0.05, 0.6, 0.21, 3000, 0.7)] : []),
  ];
}

/** Notes, budget priority and minimum spacing for one sim effect. */
function voiceOf(f: Effect, legendary: boolean): { key: string; gap: number; priority: boolean; notes: Note[] } {
  const base = { key: f.kind as string, gap: 0, priority: false };
  switch (f.kind) {
    case 'roll':
      return { ...base, priority: true, notes: roll(f) };
    case 'spell': {
      const big = f.power >= 5;
      return {
        key: big ? 'finisher' : 'spell' + f.soul,
        gap: big ? 0.25 : 0.14,
        priority: big,
        notes: spell(f),
      };
    }
    case 'shadow':
      return {
        ...base,
        priority: true,
        notes: shadow(f.power, CUT),
      };
    case 'rip':
      return {
        ...base,
        priority: true,
        notes: rip(f.power, holeFor('rip', f.power)),
      };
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
      return { ...base, priority: true, notes: stinger(legendary) };
    case 'objective':
    case 'trial':
      return { ...base, priority: true, notes: stinger(f.power >= 2) };
    case 'knock':
      return {
        ...base,
        gap: 0.2,
        notes: [thud(78, 0.2, 0.3), hiss(600, 0.08, 0.16, 0, 180, 1.5), { f: 330, to: 290, dur: 0.12, vol: 0.02 }],
      };
    case 'card':
      return {
        ...base,
        gap: 0.1,
        notes: [hiss(3200, 0.05, 0.05, 0, 1800, 2), { f: 880, dur: 0.08, vol: 0.02 }],
      };
    case 'elite':
      return {
        ...base,
        priority: true,
        notes: [thud(70, 0.2, 0.6), ...toll(110, 0.06, 1.4, 0.05)],
      };
    case 'tithe':
      return { ...base, gap: 0.12, notes: toll(659.25, 0.035, 0.5) };
    case 'detonate': {
      const n = Math.max(0, Math.min(7, f.order ?? 0));
      return {
        ...base,
        key: 'detonate',
        gap: 0.05,
        notes: [thud(160 + n * 18, 0.1, 0.12), hiss(1800 + n * 260, 0.06, 0.06, 0, 700, 2)],
      };
    }
    case 'break':
      return {
        ...base,
        gap: 0.14,
        notes: [hiss(2000, 0.1, 0.14, 0, 260, 3), thud(210, 0.09, 0.12)],
      };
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
            ? [
                hiss(3800, 0.075, 0.055, 0, 1300, 2),
                thud(240, 0.07, 0.06),
                { f: 1760, to: 1500, dur: 0.09, vol: 0.018 },
              ]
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
  /** The bar grid, the next step to schedule and the change its count-in announces. */
  private grid: Grid | null = null;
  private step = Number.NaN;
  /** AudioContext time minus sim time, so the score keeps an even grid between render frames. */
  private anchor = 0;
  private count = 0;
  private moving = false;
  private dead = false;
  /** AudioContext time the current mix hole ends. */
  private holeEnd = -1;
  /** Newest reel id already voiced, and the jackpot already voiced (by its start). */
  private reelSeen = -1;
  private jackpotSeen = -1;

  tick(s: State): void {
    if (this.dead) return;
    const x = s as State & Extra;
    // The first frame and any jump in sim time only mark history, so nothing replays.
    const seek = this.t < 0 || s.t < this.t || s.t - this.t > 0.5;
    this.t = s.t;
    // Only the trial preview counts down in seconds; changes of load get the musical count-in.
    const count = s.warning === 'trial' ? Math.ceil(s.countdown) : 0;
    const newCount = !seek && count > 0 && count <= 4 && count !== this.count;
    this.count = count;
    const after = this.seen;
    this.seen = s.fx.reduce((max, f) => Math.max(max, f.id), seek ? 0 : this.seen);

    const g = sfxGraph();
    if (!g) return this.silence(); // muted, locked or interrupted
    const bus = this.connect(g);
    const now = bus.ctx.currentTime;
    const reels = (s.reels ?? []).filter((r): r is NonNullable<typeof r> => !!r);
    const newest = reels.reduce((m, r) => Math.max(m, r.id), 0);
    const jp = s.jackpot;
    if (seek) {
      this.reelSeen = newest;
      this.jackpotSeen = jp?.at ?? -1;
    }
    if (seek) {
      this.stop(true);
      this.recent.clear();
      this.grid = null;
      this.step = Number.NaN;
    }
    const ducked = ambientDucked();
    bus.cue.gain.setTargetAtTime(ducked ? 0.55 : 1, now, 0.02);
    const moving = s.cue.moving;
    if (this.moving && !moving) this.stop(false);
    this.moving = moving;
    bus.act.gain.setTargetAtTime(moving ? (ducked ? 0.4 : 1) : 0, now, 0.015);

    if (newCount) {
      const f = [587.33, 440, 440, 440][count - 1]!;
      this.sound(
        [{ wave: 'triangle', f, dur: count === 1 ? 0.2 : 0.09, vol: 0.085 }, hiss(2500, 0.055, 0.025, 0, undefined, 8)],
        0,
        true,
        true,
      );
    }
    if (!moving) {
      this.step = Number.NaN;
      return;
    }
    // The sim may open a hole ahead of the hit; hold the music down until the hit (at most 300 ms).
    const mixHole = typeof x.mixHole === 'number' ? x.mixHole : -1;
    if (mixHole >= 0 && s.t >= mixHole && s.t - mixHole < 0.3) this.hole(now, mixHole + 0.3 - s.t);
    if (!seek)
      for (const f of freshFx(s.fx, after, s.t)) {
        const v = voiceOf(f, x.offer?.kind === 'legendary');
        if (!v.notes.length) continue;
        if (v.gap && now - (this.recent.get(v.key) ?? -1) < v.gap) continue;
        const jitter = v.priority ? 1 : 0.96 + Math.random() * 0.08;
        if (this.sound(v.notes, 0, v.priority, false, jitter)) {
          this.recent.set(v.key, now);
          // (the sacrifice holds the music down through its whole freeze, to the blow on the split)
          if (f.kind === 'rip' || f.kind === 'shadow') this.hole(now, f.kind === 'shadow' ? CUT : holeFor(f.kind, f.power));
        }
      }
    if (!seek) {
      // Each new reel is one composite voice: its ticks, clunk, tension and chord, all scheduled now.
      for (const r of reels) {
        if (r.id <= this.reelSeen || s.t >= r.stop) continue;
        this.sound(reelNotes(r, s.t, setSize(s, r)), 0, true, false);
      }
      if (jp && jp.at !== this.jackpotSeen) {
        this.jackpotSeen = jp.at;
        this.sound(jackpotNotes(jp.at, jp.fire, s.t), 0, true, false);
      }
    }
    this.reelSeen = Math.max(this.reelSeen, newest);
    if (!ducked && s.t < s.duration) this.backing(s, now);
    else this.step = Number.NaN;
  }

  dispose(): void {
    this.dead = true;
    this.silence();
  }

  /** Carve the music out of the mix until `now + len`, then slam it back with the hit. */
  private hole(now: number, len: number): void {
    const end = now + len;
    if (end <= this.holeEnd + 0.01) return;
    const gain = this.bus!.mus.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(0.03, now, 0.012);
    gain.setTargetAtTime(1, end, 0.006);
    this.holeEnd = end;
  }

  private view(s: State): MusicView {
    const x = s as State & Extra;
    const trial = s.trial;
    const trialLive = !!trial && !trial.won && s.sec >= trial.start && s.sec < trial.end;
    const held = !!s.cue.push && !!s.cue.on;
    return {
      pace: x.seg?.pace ?? s.cue.seg?.pace ?? s.cue.kind,
      next: s.cue.road.hunt ? 'push' : (s.cue.road.nextPace ?? undefined),
      district: s.stage.district ?? 0,
      faction: (s.stage as { faction?: string }).faction ?? s.prey,
      boss: !!s.stage.boss && !s.dead,
      calm: !!s.offer,
      tension: trialLive ? trial.progress : held ? s.surge : -1,
      countIn: true,
    };
  }

  private backing(s: State, now: number): void {
    const left = (s as State & Extra).seg?.left ?? s.cue.road.left;
    const end = s.t + Math.max(0, left);
    const v = this.view(s);
    const prev = this.grid;
    // A new segment: keep the bar line continuous across the downbeat that just played.
    const from = prev && end - prev.end > 0.05 && s.t >= prev.end - 0.2 ? prev.end : s.t;
    const grid = planGrid(prev, from, end, v.pace);
    if (grid !== prev) {
      this.grid = grid;
      this.step = prev && from === prev.end && this.step > 0 ? stepAt(grid, prev.end) + 1 : Number.NaN;
    }
    if (Number.isNaN(this.step)) {
      this.step = stepAt(grid, s.t) + 1;
      this.anchor = now - s.t;
    }
    if (Math.abs(now - s.t - this.anchor) > 0.07) this.anchor = now - s.t;
    v.countIn = grid.end < s.duration - 0.05;
    while (this.step <= 0 && timeOf(grid, this.step) - s.t <= AHEAD) {
      const k = this.step++;
      const at = this.anchor + timeOf(grid, k);
      if (at < this.holeEnd) continue;
      const delay = Math.max(0, at - now);
      // The downbeat already belongs to the next segment: play its first step and a crash.
      const notes =
        k === 0
          ? [...score({ ...v, pace: v.next, tension: -1 }, grid, k), ...(v.countIn ? downbeat(v.next) : [])]
          : score(v, grid, k);
      const counting = v.countIn && (k === 0 || (k >= -16 && k % 4 === 0));
      if (notes.length) this.sound(notes, delay, counting, false, 1, true);
    }
  }

  private connect(g: { ctx: AudioContext; out: AudioNode; noise: AudioBuffer }): Bus {
    if (this.bus?.ctx === g.ctx) return this.bus;
    this.silence();
    const act = g.ctx.createGain(),
      cue = g.ctx.createGain(),
      mus = g.ctx.createGain();
    act.connect(g.out);
    cue.connect(g.out);
    mus.connect(act);
    return (this.bus = { ctx: g.ctx, act, cue, mus, noise: g.noise });
  }

  /** One composite sound costs one slot of the shared voice budget. */
  private sound(notes: Note[], delay: number, priority: boolean, cue: boolean, pitch = 1, music = false): boolean {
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
      gain.connect(cue ? bus.cue : music ? bus.mus : bus.act);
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
    this.bus?.mus.disconnect();
    this.bus = null;
    this.grid = null;
    this.step = Number.NaN;
    this.holeEnd = -1;
    this.moving = false;
  }
}
