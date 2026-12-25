// Bespoke layered procedural Foley, combat SFX, and adaptive music controller for Purgatour.
// Shares a single DungeonAudioBus with DungeonMusic so every sword clang, bowstring twang, coin clink,
// and boss war-horn sits inside the same warm stone-hall acoustic space (zero stock 8-bit square beeps).
// Respects global mute, ambient ducking, and disposes cleanly on unmount. Safe to import in Node.
import { audioOut, claimAudioVoice, setAmbient, sfxGraph, stopAmbient } from '../../../audio/sfx';
import type { Element, WeaponStyle } from '../sim/loot';
import { STRIKE_SHAPE } from '../sim/strike';
import type { DungeonSnapshot } from '../sim/types';
import { DungeonAudioBus, makePanner, prebuildDungeonAudio } from './audioBus';
import type { Work } from '../../kit/sliced';
import { DungeonMusic, oneShot, type OneShot } from './music';
import { mtof, musicFor } from './musicScore';

const ZONE_BED: ReadonlyArray<{ freq: number; q: number; vol: number }> = [
  { freq: 210, q: 1.3, vol: 0.022 }, // Keep: stone hall draft + distant torch warmth
  { freq: 340, q: 2.1, vol: 0.020 }, // Crypt: hollow damp cathedral echo
  { freq: 480, q: 2.4, vol: 0.018 }, // Catacombs: dry bone-corridor breeze
  { freq: 135, q: 1.0, vol: 0.028 }, // Deep: subterranean volcanic rumble
];

// Pentatonic semitone offsets for musical coin & kill streaks
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

const clampF = (c: OneShot, hz: number) => Math.max(24, Math.min(c.sampleRate * 0.44, hz));

/** Small organic pitch/filter jitter so repeated shots, hits, and footsteps never sound robotic. */
const jitter = (amount = 0.06) => 1 + (Math.random() * 2 - 1) * amount;

/** Cues that must cut through a crowded fight: they claim from the priority voice ceiling. */
const PRIORITY_SFX = new Set([
  'hurt', 'deny', 'select', 'levelup', 'unique', 'curse', 'stairs', 'wardUp', 'rally', 'secondWind', 'fall',
  'strike', 'spinup', 'bossStart', 'bossWindup', 'bossExposed', 'bossStagger', 'bossDie', 'victory',
]);
/** Rough audible length (s) of the longer recipes for the shared voice budget; the rest are short bursts. */
const SFX_DUR: Readonly<Record<string, number>> = {
  explode: 0.6, strike: 0.6, levelup: 0.9, unique: 0.9, curse: 1.2, stairs: 0.7, shrine: 0.6, reward: 0.6, wardUp: 0.5,
  rally: 0.6, secondWind: 1.1, fall: 1.3, spinup: 0.6, bossStart: 1.2, bossWindup: 0.8, bossExposed: 0.7,
  bossStagger: 0.6, bossDie: 1.4, victory: 1.6,
};

interface SfxOpts {
  pan?: number;
  vol?: number;
  streak?: number;
  weapon?: WeaponStyle;
  element?: Element;
  parried?: boolean;
}

export class DungeonSound {
  private rack: DungeonAudioBus | null = null;
  private music = new DungeonMusic();
  private lastCue = -1;
  private lastPlayed = new Map<string, number>();
  private prevBossCycle = '';
  private prevBossPhase = 0;
  private prevSeg = '';
  private prevWarded = false;
  private prevRallied = false;
  private prevRolling = false;
  private prevSecondWindFlash = 0;
  private prevPhase = '';
  private coinStreak = 0;
  private lastCoinT = -9;
  private killStreak = 0;
  private lastKillT = -9;
  private lastShotSfxT = -9;
  private nextDetailAt = 0;

  /** Build the audio rack (impulse responses, pluck bank) now rather than on the first frame, a piece at a time. */
  *warm(): Work {
    const a = audioOut();
    if (!a) return;
    yield* prebuildDungeonAudio(a.ctx);
    this.ensureRack();
  }

  private ensureRack(): DungeonAudioBus | null {
    const a = audioOut(), sg = sfxGraph();
    if (!a || !sg) return null;
    if (this.rack && this.rack.ctx === a.ctx) return this.rack;
    this.rack?.dispose();
    this.rack = new DungeonAudioBus(a.ctx, a.out, sg.noise);
    this.music.attachBus(this.rack);
    return this.rack;
  }

  private rateOk(key: string, minGapS: number): boolean {
    const c = this.rack?.ctx;
    if (!c) return false;
    const now = c.currentTime;
    const prev = this.lastPlayed.get(key) ?? -99;
    if (now - prev < minGapS) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  update(s: DungeonSnapshot): void {
    const a = audioOut();
    const rack = this.ensureRack();
    // 1. Adaptive multi-section music + subtle zone ambient bed (both auto-duck when external media plays)
    this.music.update(musicFor(s));
    if (s.phase === 'run' && !s.skillTree?.offer) {
      const bed = ZONE_BED[s.world.theme % ZONE_BED.length] ?? ZONE_BED[0];
      setAmbient('dungeon-zone', s.boss?.active ? bed.vol * 0.45 : bed.vol, bed.freq, bed.q);
    } else {
      setAmbient('dungeon-zone', 0.013, 175, 1.1); // gentle hearth air in Camp
    }

    // Subtle organic ambient detail accents (hearth crackle, crypt water drop, deep rumble)
    if (rack && a && !a.ducked) {
      const now = rack.ctx.currentTime;
      if (this.nextDetailAt <= 0) this.nextDetailAt = now + 2.5;
      if (now >= this.nextDetailAt) {
        this.nextDetailAt = now + (s.phase === 'camp' ? 1.4 + Math.random() * 2.2 : 3.2 + Math.random() * 4.5);
        if (s.phase === 'camp') playAmbientDetail(rack, 'ember');
        else if (!s.boss?.active && !s.skillTree?.offer) {
          const theme = s.world.theme % 4;
          playAmbientDetail(rack, theme === 1 ? 'drip' : theme === 2 ? 'chain' : theme === 3 ? 'magma' : 'ember');
        }
      }
    }

    // 2. Process sim cues (skip backlog on first mounted frame)
    if (this.lastCue < 0) this.lastCue = s.cues.length ? s.cues[s.cues.length - 1].id : 0;
    for (const c of s.cues) {
      if (c.id <= this.lastCue) continue;
      this.lastCue = c.id;
      if (rack) this.handleCue(rack, c.name, s);
    }

    // 3. Snapshot-transition audio matched to visual combat beats
    if (s.phase === 'run') {
      if (s.hooks.seg === 'ambush' && this.prevSeg && this.prevSeg !== 'ambush' && rack) {
        this.music.triggerStinger('ambushStart');
      }
      // The called spin-up is an effort telegraph: give it its own rising call, not just the sim's UI tap.
      if (s.hooks.seg === 'spinup' && this.prevSeg && this.prevSeg !== 'spinup' && rack) {
        playDungeonSfx(rack, 'spinup');
      }
      this.prevSeg = s.hooks.seg;

      const b = s.boss;
      if (b?.active) {
        if (b.cycle === 'windup' && this.prevBossCycle !== 'windup' && rack) {
          playDungeonSfx(rack, 'bossWindup');
        }
        if (b.cycle === 'exposed' && this.prevBossCycle !== 'exposed' && rack) {
          playDungeonSfx(rack, 'bossExposed', { parried: s.player.warded });
          this.music.triggerStinger('bossExposed');
          this.music.duck(0.68, 0.22);
        }
        if (b.phase > this.prevBossPhase && this.prevBossPhase > 0 && rack) {
          playDungeonSfx(rack, 'bossStagger');
          this.music.triggerStinger('bossPhase');
          this.music.duck(0.55, 0.32);
        }
        this.prevBossCycle = b.cycle;
        this.prevBossPhase = b.phase;
      } else {
        this.prevBossCycle = '';
        this.prevBossPhase = 0;
      }

      if (s.player.warded && !this.prevWarded && rack) playDungeonSfx(rack, 'wardUp');
      if (s.player.rallied && !this.prevRallied && rack) playDungeonSfx(rack, 'rally');
      if (s.player.rolling && !this.prevRolling && rack && this.rateOk('roll', 0.18)) {
        playDungeonSfx(rack, 'dodgeRoll');
      }
      if (s.player.secondWindFlash > 0.85 && this.prevSecondWindFlash <= 0.85 && rack) {
        playDungeonSfx(rack, 'secondWind');
        this.music.duck(0.45, 0.5);
      }
      this.prevWarded = s.player.warded;
      this.prevRallied = s.player.rallied;
      this.prevRolling = s.player.rolling;
      this.prevSecondWindFlash = s.player.secondWindFlash;

      // Fresh hero projectile sound matched to weapon style & element (rate-limited)
      if (rack && s.t - this.lastShotSfxT > 0.12) {
        const fresh = s.bullets.find((bl) => bl.friendly && bl.age < 0.05);
        if (fresh && this.rateOk('weapon', 0.085)) {
          this.lastShotSfxT = s.t;
          const pan = Math.max(-0.5, Math.min(0.5, (fresh.x - s.player.x) * 0.18));
          playWeaponSfx(rack, s.weapon.base, s.weapon.element, 0.72, pan);
        }
      }
    } else {
      if (this.prevPhase === 'run' && rack && s.camp?.lastRun) {
        if (s.camp.lastRun.won) playDungeonSfx(rack, 'victory');
        else { playDungeonSfx(rack, 'fall'); this.music.duck(0.4, 0.9); }
      }
      this.prevBossCycle = '';
      this.prevBossPhase = 0;
      this.prevWarded = false;
      this.prevRallied = false;
      this.prevRolling = false;
      this.prevSecondWindFlash = 0;
    }
    this.prevPhase = s.phase;
  }

  private nearestEnemyPan(s: DungeonSnapshot): number {
    if (!s.enemies?.length) return 0;
    let bestD = 999, dx = 0;
    for (const e of s.enemies) {
      const d = Math.hypot(e.x - s.player.x, e.y - s.player.y);
      if (d < bestD) { bestD = d; dx = e.x - s.player.x; }
    }
    return Math.max(-0.65, Math.min(0.65, dx * 0.11));
  }

  private handleCue(rack: DungeonAudioBus, name: string, s: DungeonSnapshot): void {
    const pan = this.nearestEnemyPan(s);
    const meant = cueMeaning(name, s, { seg: this.prevSeg, bossCycle: this.prevBossCycle, bossPhase: this.prevBossPhase, warded: this.prevWarded });
    if (meant === 'covered') return; // the snapshot transition below plays this beat's own recipe
    if (meant === 'ambush') {
      // Trap-shut, not a war-horn: the gate slams and the ambush stinger (section 3) takes the music.
      if (this.rateOk('ambush', 0.35)) { playDungeonSfx(rack, 'door', { vol: 1.15 }); this.music.duck(0.6, 0.3); }
      return;
    }
    switch (name) {
      case 'coin': {
        if (!this.rateOk('coin', 0.032)) return;
        this.coinStreak = s.t - this.lastCoinT < 0.55 ? Math.min(PENTA.length - 1, this.coinStreak + 1) : 0;
        this.lastCoinT = s.t;
        playDungeonSfx(rack, 'coin', { streak: this.coinStreak, pan: (Math.random() - 0.5) * 0.45 });
        return;
      }
      case 'shoot':
      case 'shootHeavy':
      case 'zap':
      case 'flame': {
        if (!this.rateOk('weapon', 0.075)) return;
        this.lastShotSfxT = s.t;
        playWeaponSfx(rack, s.weapon.base, s.weapon.element, 0.9, pan * 0.45);
        return;
      }
      case 'hit': {
        if (!this.rateOk('hit', 0.042)) return;
        if (s.player.warded && s.player.hurt < 0.05) {
          playDungeonSfx(rack, 'wardBlock', { pan: 0 });
        } else {
          playDungeonSfx(rack, 'hit', { element: s.weapon.element, pan });
        }
        return;
      }
      case 'crit': {
        if (!this.rateOk('crit', 0.05)) return;
        playDungeonSfx(rack, 'crit', { element: s.weapon.element, pan });
        return;
      }
      case 'kill': {
        if (!this.rateOk('kill', 0.045)) return;
        this.killStreak = s.t - this.lastKillT < 1.3 ? Math.min(8, this.killStreak + 1) : 0;
        this.lastKillT = s.t;
        playDungeonSfx(rack, 'kill', { streak: this.killStreak, pan });
        return;
      }
      case 'explode': {
        if (!this.rateOk('explode', 0.065)) return;
        playDungeonSfx(rack, 'explode', { pan: pan * 0.5 });
        this.music.duck(0.54, 0.28);
        return;
      }
      case 'strike': { // the weapon's own voice, big, over a thump that fits the shape
        const shape = STRIKE_SHAPE[s.weapon.base], shots = shape === 'spin' ? 3 : shape === 'blast' ? 2 : 1;
        playDungeonSfx(rack, 'strike', { pan: pan * 0.5, weapon: s.weapon.base });
        for (let i = 0; i < shots; i++) playWeaponSfx(rack, s.weapon.base, s.weapon.element, i ? 0.8 : 1.3, shots > 1 ? (i - (shots - 1) / 2) * 0.5 : pan * 0.4, i * 0.05);
        this.music.duck(0.54, 0.28);
        return;
      }
      case 'hurt': {
        if (!this.rateOk('hurt', 0.14)) return;
        playDungeonSfx(rack, 'hurt');
        this.music.duck(0.62, 0.22);
        return;
      }
      case 'bossStart': {
        if (!this.rateOk('bossStart', 0.35)) return;
        playDungeonSfx(rack, 'bossStart');
        this.music.duck(0.5, 0.45);
        return;
      }
      case 'bossDie': {
        playDungeonSfx(rack, 'bossDie');
        this.music.duck(0.38, 0.8);
        return;
      }
      case 'upgrade': { playDungeonSfx(rack, 'levelup'); return; }
      case 'boltOn': { playDungeonSfx(rack, 'equip'); playDungeonSfx(rack, 'wardBlock', { pan: 0 }); return; }
      case 'payoffSting':
      case 'unlock': { playDungeonSfx(rack, 'unique'); this.music.duck(0.55, 0.5); return; }
      case 'uiMove':
      case 'uiBack': { playDungeonSfx(rack, 'select'); return; }
      default: {
        if (!this.rateOk(name, 0.04)) return;
        playDungeonSfx(rack, name, { pan: 0, element: s.weapon.element, weapon: s.weapon.base });
      }
    }
  }

  dispose(): void {
    this.music.stop();
    this.rack?.dispose();
    this.rack = null;
    stopAmbient();
  }
}

/** Previous-frame snapshot state the cue meaning is judged against. */
export interface CuePrev { seg: string; bossCycle: string; bossPhase: number; warded: boolean }

/**
 * Some sim cue names are shared by beats that mean different things (the boss war-horn is also sent for an
 * ambush, a boss windup and a phase change; `crit` for a guard break; `pickup` for Ward). Decide what this
 * cue means right now: 'covered' when a snapshot transition already plays that beat's own recipe, 'ambush'
 * for the ambush trap, else 'plain' (play the cue's own recipe).
 */
export function cueMeaning(name: string, s: DungeonSnapshot, prev: CuePrev): 'plain' | 'covered' | 'ambush' {
  const b = s.boss?.active ? s.boss : null;
  const exposedNow = !!b && b.cycle === 'exposed' && prev.bossCycle !== 'exposed';
  switch (name) {
    case 'bossStart':
      if (b && b.cycle === 'windup' && prev.bossCycle !== 'windup') return 'covered'; // bossWindup tell
      if (b && b.phase > prev.bossPhase && prev.bossPhase > 0) return 'covered'; // bossStagger
      if (!b && s.hooks.seg === 'ambush' && prev.seg !== 'ambush') return 'ambush';
      return 'plain';
    case 'crit':
      return exposedNow ? 'covered' : 'plain'; // guard broken / parried: bossExposed
    case 'pickup':
      return s.player.warded && !prev.warded ? 'covered' : 'plain'; // Ward raised: wardUp
    default:
      return 'plain';
  }
}

// ---------- Routing helper ----------

function connectSfx(c: OneShot, rack: DungeonAudioBus, src: AudioNode, pan = 0, revAmt = 0.28): void {
  const out = pan ? c.own(makePanner(rack.ctx, pan)) : src;
  if (out !== src) src.connect(out);
  out.connect(rack.sfxIn);
  if (revAmt > 0.01) {
    const rg = c.createGain();
    rg.gain.value = revAmt;
    out.connect(rg);
    rg.connect(rack.sfxRevSend);
  }
}

/** A fixed value, or `[from, to, atS, to2, at2S, ...]`: exponential sweeps, seconds counted from the voice's start. */
type Sweep = number | readonly number[];
/** `[peak, silentAtS, attackS]`: full at once unless attackS is given, then an exponential fall to silence. */
type Envelope = readonly [number, number, number?];

function sweep(p: AudioParam, v: Sweep, at: number): void {
  if (typeof v === 'number') { p.value = v; return; }
  p.setValueAtTime(v[0], at);
  for (let i = 1; i < v.length; i += 2) p.exponentialRampToValueAtTime(v[i], at + v[i + 1]);
}
function play(c: OneShot, src: OscillatorNode | AudioBufferSourceNode, filter: BiquadFilterNode | null, out: AudioNode, [peak, silentAt, attack]: Envelope, at: number, stopS: number): void {
  const g = c.createGain();
  g.gain.setValueAtTime(attack ? 0.0001 : peak, at);
  if (attack) g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + silentAt);
  if (filter) { src.connect(filter); filter.connect(g); } else src.connect(g);
  g.connect(out); src.start(at); src.stop(at + stopS);
}
/** One oscillator voice, optionally through a lowpass. */
function tone(c: OneShot, out: AudioNode, type: OscillatorType, hz: Sweep, env: Envelope, at: number, stopS: number, lowpassHz?: number): void {
  const o = c.createOscillator(); o.type = type; sweep(o.frequency, hz, at);
  const lp = lowpassHz ? c.createBiquadFilter() : null;
  if (lp) { lp.type = 'lowpass'; lp.frequency.value = lowpassHz!; }
  play(c, o, lp, out, env, at, stopS);
}
/** One filtered noise burst. */
function noise(c: OneShot, out: AudioNode, buffer: AudioBuffer, type: BiquadFilterType, q: number, hz: Sweep, env: Envelope, at: number, stopS: number, loop = false): void {
  const s = c.createBufferSource(); s.buffer = buffer; s.loop = loop;
  const f = c.createBiquadFilter(); f.type = type; f.Q.value = q; sweep(f.frequency, hz, at);
  play(c, s, f, out, env, at, stopS);
}

// ---------- 10 Bespoke Weapon Foley Recipes + 5 Elemental Overlays ----------

function playWeaponSfx(
  rack: DungeonAudioBus,
  style: WeaponStyle,
  element: Element = 'normal',
  vol = 0.9,
  pan = 0,
  delay = 0,
): void {
  // Shots are the first thing to drop when a swarm fight fills the shared voice budget.
  if (!claimAudioVoice(0.22)) return;
  const c = oneShot(rack.ctx), t0 = rack.ctx.currentTime + delay, j = jitter(0.065);
  const sum = c.createGain();
  sum.gain.value = vol;

  switch (style) {
    case 'arrow': {
      // Taut bowstring twang + feathered air zip
      tone(c, sum, 'triangle', [240 * j, 118 * j, 0.08], [0.24, 0.095], t0, 0.11);

      noise(c, sum, rack.whiteNoise, 'bandpass', 1.8, [3400 * j, 1400 * j, 0.07], [0.22, 0.085, 0.012], t0, 0.1);
      break;
    }
    case 'bolt': {
      // Mechanical crossbow trigger latch click + heavy punchy release
      noise(c, sum, rack.whiteNoise, 'bandpass', 3.5, 4200 * j, [0.28, 0.02], t0, 0.025);

      tone(c, sum, 'sawtooth', [290 * j, 78 * j, 0.089], [0.26, 0.104], t0 + 0.006, 0.114, 1100);
      break;
    }
    case 'flame': {
      // Turbulent flame jet whoosh (low roar + mid flame sweep + bright ember crackle)
      noise(c, sum, rack.pinkNoise, 'bandpass', 0.7, [420 * j, 1150 * j, 0.07, 340 * j, 0.18], [0.28, 0.19, 0.025], t0, 0.21, true);

      tone(c, sum, 'sine', [115 * j, 52, 0.13], [0.16, 0.14], t0, 0.15);
      break;
    }
    case 'star': {
      // Metallic shuriken spin whirr + tight air slice
      noise(c, sum, rack.whiteNoise, 'bandpass', 3.2, [4800 * j, 2200 * j, 0.075], [0.18, 0.08], t0, 0.09);

      tone(c, sum, 'sine', [2650 * j, 1900 * j, 0.07], [0.11, 0.075], t0, 0.09);
      break;
    }
    case 'spark': {
      // Tesla arc crackle + rapid FM electric snap
      noise(c, sum, rack.whiteNoise, 'bandpass', 2.0, 4600 * j, [0.24, 0.065], t0, 0.075);

      const car = c.createOscillator(); car.type = 'sawtooth';
      car.frequency.setValueAtTime(1650 * j, t0); car.frequency.exponentialRampToValueAtTime(340 * j, t0 + 0.085);
      const mod = c.createOscillator(); mod.frequency.value = 95;
      const mg = c.createGain(); mg.gain.value = 380;
      mod.connect(mg); mg.connect(car.frequency);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
      const cg = c.createGain(); cg.gain.setValueAtTime(0.13, t0); cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
      car.connect(lp); lp.connect(cg); cg.connect(sum);
      car.start(t0); car.stop(t0 + 0.1); mod.start(t0); mod.stop(t0 + 0.1);
      break;
    }
    case 'orb': {
      // Arcane crystalline pulse (warm sub bloom + harmonic chime pair)
      for (const [hz, amp, d] of [[330 * j, 0.16, 0.14], [495 * j, 0.12, 0.12], [990 * j, 0.07, 0.1]] as const) {
        tone(c, sum, 'sine', [hz * 0.92, hz * 1.08, d], [amp, d, 0.014], t0, d + 0.02);
      }
      break;
    }
    case 'knife': {
      // Razor steel draw/swipe
      noise(c, sum, rack.whiteNoise, 'highpass', 1, 4200 * j, [0.22, 0.055], t0, 0.065);

      tone(c, sum, 'triangle', [3400 * j, 1600 * j, 0.06], [0.11, 0.065], t0, 0.075);
      break;
    }
    case 'axe': {
      // Heavy spinning cleaver whoosh + low weight thump
      noise(c, sum, rack.pinkNoise, 'bandpass', 1.2, [980 * j, 280 * j, 0.14], [0.3, 0.15, 0.02], t0, 0.16);

      tone(c, sum, 'sine', [155 * j, 55 * j, 0.11], [0.24, 0.12], t0, 0.13);
      break;
    }
    case 'spear': {
      // Clean piercing lance thrust
      noise(c, sum, rack.whiteNoise, 'bandpass', 2.4, [1600 * j, 3600 * j, 0.045, 1100 * j, 0.1], [0.22, 0.11], t0, 0.12);

      tone(c, sum, 'triangle', [360 * j, 135 * j, 0.06], [0.18, 0.07], t0, 0.08);
      break;
    }
    default: {
      // 'pellet' — crisp sling pop + punchy transient
      tone(c, sum, 'triangle', [340 * j, 98 * j, 0.065], [0.24, 0.075], t0, 0.085);

      noise(c, sum, rack.whiteNoise, 'bandpass', 1.6, 2200 * j, [0.16, 0.04], t0, 0.05);
      break;
    }
  }

  // Subtle elemental overlay tail
  if (element !== 'normal') addElementFlavor(c, rack, sum, element, t0, 0.55);
  connectSfx(c, rack, sum, pan, 0.22);
}

function addElementFlavor(c: OneShot, rack: DungeonAudioBus, dest: AudioNode, element: Element, t0: number, level: number): void {
  const j = jitter(0.08);
  if (element === 'fire') {
    noise(c, dest, rack.pinkNoise, 'bandpass', 1.2, 1800 * j, [0.14 * level, 0.11], t0 + 0.01, 0.13);
  } else if (element === 'frost') {
    tone(c, dest, 'sine', 2850 * j, [0.09 * level, 0.14], t0, 0.16);
  } else if (element === 'storm') {
    noise(c, dest, rack.whiteNoise, 'highpass', 1, 5400, [0.15 * level, 0.05], t0, 0.06);
  } else if (element === 'venom') {
    tone(c, dest, 'sine', [280 * j, 640 * j, 0.09], [0.1 * level, 0.11], t0, 0.12);
  } else if (element === 'arcane') {
    tone(c, dest, 'triangle', 1175 * j, [0.08 * level, 0.15], t0, 0.17);
  }
}

// ---------- Bespoke Dungeon Combat, Loot, World & Boss SFX ----------

export function playDungeonSfx(rack: DungeonAudioBus, kind: string, opts: SfxOpts = {}): void {
  if (!claimAudioVoice(SFX_DUR[kind] ?? 0.25, PRIORITY_SFX.has(kind))) return;
  const c = oneShot(rack.ctx), t0 = rack.ctx.currentTime;
  const vol = opts.vol ?? 1, pan = opts.pan ?? 0, j = jitter(0.06);
  const sum = c.createGain();
  sum.gain.value = vol;

  switch (kind) {
    case 'hit': {
      // Meaty muted impact thud + crisp transient slap
      tone(c, sum, 'sine', [145 * j, 48 * j, 0.07], [0.28, 0.08], t0, 0.09);

      noise(c, sum, rack.whiteNoise, 'bandpass', 1.4, 1950 * j, [0.18, 0.032], t0, 0.04);

      if (opts.element && opts.element !== 'normal') addElementFlavor(c, rack, sum, opts.element, t0, 0.45);
      connectSfx(c, rack, sum, pan, 0.18);
      return;
    }

    case 'crit': {
      // Ringing steel clang + deep sub thump + crystalline ping
      tone(c, sum, 'sine', [170 * j, 46, 0.11], [0.32, 0.12], t0, 0.13);

      for (const [hz, amp, d] of [[1174.7 * j, 0.17, 0.22], [2349.3 * j, 0.11, 0.18], [3220 * j, 0.08, 0.11]] as const) {
        tone(c, sum, 'triangle', clampF(c, hz), [amp, d], t0, d + 0.02);
      }
      noise(c, sum, rack.whiteNoise, 'bandpass', 1.8, 3800, [0.2, 0.04], t0, 0.05);
      connectSfx(c, rack, sum, pan, 0.36);
      return;
    }

    case 'kill': {
      // Crunchy burst + musical pentatonic confirmation chime (climbs with streak)
      noise(c, sum, rack.pinkNoise, 'bandpass', 1.3, [2200 * j, 420, 0.12], [0.22, 0.13], t0, 0.14);

      tone(c, sum, 'sine', [160 * j, 42, 0.13], [0.26, 0.14], t0, 0.15);

      const st = opts.streak ?? 0;
      const noteF = mtof(69 + PENTA[st % PENTA.length]);
      tone(c, sum, 'triangle', noteF, [0.11, 0.18, 0.012], t0 + 0.02, 0.2);
      connectSfx(c, rack, sum, pan, 0.3);
      return;
    }

    case 'explode': {
      // Cinema-grade explosion: sub drop + shockwave sweep + crackling debris + hall tail
      tone(c, sum, 'sine', [140, 28, 0.34], [0.45, 0.38], t0, 0.42);

      noise(c, sum, rack.pinkNoise, 'lowpass', 1.4, [2800, 180, 0.42], [0.42, 0.46], t0, 0.5, true);

      noise(c, sum, rack.whiteNoise, 'bandpass', 1.0, 3400, [0.28, 0.06], t0, 0.07);
      connectSfx(c, rack, sum, pan, 0.52);
      return;
    }

    case 'strike': {
      // Under the weapon's own shot: a rising sweep (spin), a hard crack (pierce) or a deep blast (blast, burst)
      const shape = STRIKE_SHAPE[opts.weapon ?? 'bolt'], deep = shape === 'blast' || shape === 'burst';
      tone(c, sum, 'sine', [deep ? 150 : 190, deep ? 30 : 48, deep ? 0.34 : 0.18], [deep ? 0.45 : 0.36, deep ? 0.38 : 0.22], t0, 0.42);

      const n = c.createBufferSource(); n.buffer = shape === 'pierce' ? rack.whiteNoise : rack.pinkNoise; n.loop = true;
      const bp = c.createBiquadFilter(); bp.type = deep ? 'lowpass' : 'bandpass'; bp.Q.value = deep ? 1.2 : 1.6;
      const len = shape === 'spin' ? 0.42 : shape === 'pierce' ? 0.2 : 0.46, [f0, f1] = shape === 'spin' ? [420, 2600] : shape === 'pierce' ? [5200, 900] : [2800, 180];
      bp.frequency.setValueAtTime(f0 * j, t0); bp.frequency.exponentialRampToValueAtTime(f1 * j, t0 + len);
      const ng = c.createGain();
      ng.gain.setValueAtTime(0.0001, t0); ng.gain.linearRampToValueAtTime(shape === 'spin' ? 0.5 : 0.42, t0 + (shape === 'spin' ? 0.12 : 0.006)); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
      n.connect(bp); bp.connect(ng); ng.connect(sum); n.start(t0); n.stop(t0 + len + 0.02);
      connectSfx(c, rack, sum, pan, 0.45);
      return;
    }

    case 'hurt': {
      // Visceral body impact + metallic armor crunch
      tone(c, sum, 'sine', [125, 36, 0.18], [0.38, 0.2], t0, 0.22);

      tone(c, sum, 'sawtooth', [185, 68, 0.16], [0.22, 0.18], t0, 0.2, 620);

      noise(c, sum, rack.pinkNoise, 'bandpass', 1.2, 900, [0.22, 0.12], t0, 0.14);
      connectSfx(c, rack, sum, 0, 0.25);
      return;
    }

    case 'wardBlock': {
      // Crystalline runic shield deflection ping
      for (const [hz, amp, d] of [[987.8, 0.18, 0.22], [1480, 0.14, 0.18], [2960, 0.08, 0.12]] as const) {
        tone(c, sum, 'sine', hz * j, [amp, d], t0, d + 0.02);
      }
      connectSfx(c, rack, sum, 0, 0.42);
      return;
    }

    case 'coin': {
      // Authentic metallic gold coin clink (inharmonic partials climbing D-major pentatonic on streaks!)
      const st = opts.streak ?? 0;
      const baseF = mtof(81 + PENTA[Math.min(PENTA.length - 1, st)]);
      const partials: Array<[number, number, number]> = [[1.0, 0.15, 0.18], [1.68, 0.1, 0.11], [2.49, 0.07, 0.07]];
      for (const [ratio, amp, d] of partials) {
        const pf = baseF * ratio * jitter(0.02);
        if (pf > c.sampleRate * 0.44) continue;
        tone(c, sum, 'sine', pf, [amp, d], t0, d + 0.02);
      }
      // Second micro-clink bounce 42 ms later for real coin feel
      tone(c, sum, 'sine', clampF(c, baseF * 1.5), [0.11, 0.158], t0 + 0.042, 0.178);
      connectSfx(c, rack, sum, pan, 0.3);
      return;
    }

    case 'pickup': {
      for (const [hz, d] of [[587.3, 0], [880, 0.055], [1174.7, 0.11]] as const) {
        tone(c, sum, 'triangle', hz, [0.15, 0.18], t0 + d, 0.2);
      }
      connectSfx(c, rack, sum, pan, 0.35);
      return;
    }

    case 'equip': {
      // Steel buckle click + warm confirming fifth
      noise(c, sum, rack.whiteNoise, 'bandpass', 3.2, 3200, [0.2, 0.025], t0, 0.03);

      for (const [hz, d] of [[392, 0.02], [587.3, 0.08], [784, 0.14]] as const) {
        const o = c.createOscillator(); o.setPeriodicWave(rack.wave('lute')); o.frequency.value = hz;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
        const g = c.createGain(); g.gain.setValueAtTime(0.18, t0 + d); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.24);
        o.connect(lp); lp.connect(g); g.connect(sum); o.start(t0 + d); o.stop(t0 + d + 0.26);
      }
      connectSfx(c, rack, sum, 0, 0.38);
      return;
    }

    case 'unique': {
      // Sparkling harp glissando + cathedral bell glow
      const notes = [62, 66, 69, 74, 78, 81, 86];
      notes.forEach((m, i) => {
        const dt = i * 0.055;
        tone(c, sum, 'triangle', mtof(m), [0.16, 0.65, 0.008], t0 + dt, 0.7);
      });
      connectSfx(c, rack, sum, 0, 0.65);
      return;
    }

    case 'levelup': {
      // Heroic ascending brass + bell chord
      const chord = [62, 69, 74, 78, 81];
      chord.forEach((m, i) => {
        const dt = i * 0.05;
        const o = c.createOscillator(); o.setPeriodicWave(rack.wave('brass')); o.frequency.value = mtof(m);
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(600, t0 + dt);
        lp.frequency.exponentialRampToValueAtTime(2800, t0 + dt + 0.12);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0 + dt);
        g.gain.linearRampToValueAtTime(0.15, t0 + dt + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.55);
        o.connect(lp); lp.connect(g); g.connect(sum); o.start(t0 + dt); o.stop(t0 + dt + 0.6);
      });
      connectSfx(c, rack, sum, 0, 0.55);
      return;
    }

    case 'potion': {
      // Cork pop + bubbling liquid sweep + warm healing shimmer
      tone(c, sum, 'sine', [260, 720, 0.045], [0.22, 0.055], t0, 0.065);

      for (const [d, f0, f1] of [[0.06, 360, 620], [0.13, 440, 780], [0.21, 587, 1175]] as const) {
        tone(c, sum, 'sine', [f0, f1, 0.12], [0.14, 0.22], t0 + d, 0.24);
      }
      connectSfx(c, rack, sum, 0, 0.42);
      return;
    }

    case 'door': {
      // Heavy stone portcullis grind + low resonant latch thud
      noise(c, sum, rack.pinkNoise, 'bandpass', 1.6, [280, 140, 0.28], [0.28, 0.3, 0.04], t0, 0.33, true);

      tone(c, sum, 'sine', [98, 38, 0.14], [0.32, 0.16], t0 + 0.22, 0.18);
      connectSfx(c, rack, sum, 0, 0.55);
      return;
    }

    case 'stairs': {
      // 3 echoing stone footsteps + warm resolving descent chord
      [0, 0.13, 0.26].forEach((d, i) => {
        noise(c, sum, rack.pinkNoise, 'bandpass', 1.8, 520 - i * 80, [0.18 - i * 0.03, 0.07], t0 + d, 0.08);
      });
      [62, 57, 50].forEach((m, i) => {
        const d = 0.08 + i * 0.12;
        tone(c, sum, 'triangle', mtof(m), [0.14, 0.5], t0 + d, 0.55);
      });
      connectSfx(c, rack, sum, 0, 0.65);
      return;
    }

    case 'shrine': {
      // Mystical singing bowl + choral fifth bloom
      for (const [hz, amp] of [[293.7, 0.16], [440, 0.13], [587.3, 0.1], [880, 0.07]] as const) {
        tone(c, sum, 'sine', hz, [amp, 1.05, 0.16], t0, 1.1);
      }
      connectSfx(c, rack, sum, 0, 0.72);
      return;
    }

    case 'reward': {
      [62, 66, 69, 74].forEach((m, i) => {
        const d = i * 0.055;
        tone(c, sum, 'triangle', mtof(m), [0.16, 0.34], t0 + d, 0.38);
      });
      connectSfx(c, rack, sum, 0, 0.48);
      return;
    }

    case 'curse': {
      // Ominous detuned tritone cathedral bell + dark sub swell
      for (const [hz, amp] of [[146.8, 0.22], [207.7, 0.2], [211.0, 0.16], [415.3, 0.1]] as const) {
        const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1400, t0); lp.frequency.exponentialRampToValueAtTime(240, t0 + 1.1);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(amp, t0 + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.2);
        o.connect(lp); lp.connect(g); g.connect(sum); o.start(t0); o.stop(t0 + 1.25);
      }
      connectSfx(c, rack, sum, 0, 0.75);
      return;
    }

    case 'fall': {
      // Hero falls: slow falling brass minor line over a low stone thud
      for (const [hz, d] of [[293.7, 0], [233.1, 0.2], [174.6, 0.42]] as const) {
        const o = c.createOscillator(); o.setPeriodicWave(rack.wave('brass'));
        o.frequency.setValueAtTime(hz, t0 + d); o.frequency.exponentialRampToValueAtTime(hz * 0.94, t0 + d + 0.6);
        const lp = c.createBiquadFilter(); lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1500, t0 + d); lp.frequency.exponentialRampToValueAtTime(320, t0 + d + 0.6);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0 + d); g.gain.linearRampToValueAtTime(0.17, t0 + d + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.7);
        o.connect(lp); lp.connect(g); g.connect(sum); o.start(t0 + d); o.stop(t0 + d + 0.75);
      }
      tone(c, sum, 'sine', [92, 38, 0.35], [0.3, 0.45], t0, 0.5);
      connectSfx(c, rack, sum, 0, 0.7);
      return;
    }

    case 'spinup': {
      // Spin-up call: three quickening rising ticks into a bright held note ("legs faster")
      for (const [hz, d, dur] of [[587.3, 0, 0.07], [740, 0.11, 0.07], [880, 0.2, 0.07], [1174.7, 0.28, 0.3]] as const) {
        tone(c, sum, 'triangle', hz, [0.15, dur, 0.008], t0 + d, dur + 0.03);
      }
      connectSfx(c, rack, sum, 0, 0.4);
      return;
    }

    case 'select': {
      // Warm medieval wooden tap
      tone(c, sum, 'triangle', [520 * j, 340 * j, 0.035], [0.11, 0.045], t0, 0.055);
      connectSfx(c, rack, sum, 0, 0.12);
      return;
    }

    case 'buy': {
      playDungeonSfx(rack, 'coin', { streak: 3, vol: 0.75 * vol });
      for (const [hz, d] of [[587.3, 0.05], [880, 0.11]] as const) {
        tone(c, sum, 'triangle', hz, [0.14, 0.22], t0 + d, 0.24);
      }
      connectSfx(c, rack, sum, 0, 0.35);
      return;
    }

    case 'deny': {
      // Soft dull wooden double-thud
      for (const [hz, d] of [[170, 0], [135, 0.075]] as const) {
        tone(c, sum, 'triangle', hz, [0.18, 0.08], t0 + d, 0.09, 460);
      }
      connectSfx(c, rack, sum, 0, 0.12);
      return;
    }

    case 'dodgeRoll': {
      noise(c, sum, rack.pinkNoise, 'bandpass', 1.1, [520, 1600, 0.06, 420, 0.16], [0.22, 0.17, 0.03], t0, 0.19);
      connectSfx(c, rack, sum, 0, 0.2);
      return;
    }

    case 'wardUp': {
      // Shimmering runic barrier activation
      [587.3, 880, 1174.7, 1760].forEach((hz, i) => {
        const d = i * 0.035;
        tone(c, sum, 'triangle', hz, [0.14, 0.36, 0.015], t0 + d, 0.4);
      });
      connectSfx(c, rack, sum, 0, 0.55);
      return;
    }

    case 'rally': {
      // Energizing heroic brass horn call (D5 - A5)
      for (const [hz, d, dur] of [[293.7, 0, 0.22], [440, 0.14, 0.42], [587.3, 0.14, 0.42]] as const) {
        const o = c.createOscillator(); o.setPeriodicWave(rack.wave('brass')); o.frequency.value = hz;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass';
        lp.frequency.setValueAtTime(420, t0 + d); lp.frequency.exponentialRampToValueAtTime(2400, t0 + d + 0.08);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0 + d); g.gain.linearRampToValueAtTime(0.18, t0 + d + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + dur);
        o.connect(lp); lp.connect(g); g.connect(sum); o.start(t0 + d); o.stop(t0 + d + dur + 0.05);
      }
      connectSfx(c, rack, sum, 0, 0.58);
      return;
    }

    case 'secondWind': {
      // Soaring phoenix revival swell + bell burst
      [293.7, 440, 587.3, 740, 880, 1174.7].forEach((hz, i) => {
        const d = i * 0.048;
        const o = c.createOscillator(); o.setPeriodicWave(rack.wave('brass')); o.frequency.value = hz;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0 + d);
        g.gain.linearRampToValueAtTime(0.16, t0 + d + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.85);
        o.connect(lp); lp.connect(g); g.connect(sum); o.start(t0 + d); o.stop(t0 + d + 0.9);
      });
      connectSfx(c, rack, sum, 0, 0.72);
      return;
    }

    case 'bossStart': {
      // Deep war-horn blast + ominous timpani rumble
      for (const [hz, det, amp] of [[73.4, -6, 0.28], [73.4, 6, 0.24], [110, 0, 0.16]] as const) {
        const o = c.createOscillator(); o.setPeriodicWave(rack.wave('brass'));
        o.frequency.setValueAtTime(hz * 0.97, t0); o.frequency.exponentialRampToValueAtTime(hz, t0 + 0.12);
        o.detune.value = det;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass';
        lp.frequency.setValueAtTime(220, t0); lp.frequency.exponentialRampToValueAtTime(1150, t0 + 0.22);
        lp.frequency.exponentialRampToValueAtTime(340, t0 + 1.15);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(amp, t0 + 0.14);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.25);
        o.connect(lp); lp.connect(g); g.connect(sum); o.start(t0); o.stop(t0 + 1.3);
      }
      connectSfx(c, rack, sum, 0, 0.75);
      return;
    }

    case 'bossWindup': {
      // Rising ominous tension brass/strings swell with tremolo
      const o = c.createOscillator(); o.setPeriodicWave(rack.wave('brass'));
      o.frequency.setValueAtTime(110, t0); o.frequency.exponentialRampToValueAtTime(311, t0 + 0.75);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(360, t0); lp.frequency.exponentialRampToValueAtTime(2200, t0 + 0.75);
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.2, t0 + 0.65);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.82);
      o.connect(lp); lp.connect(g); g.connect(sum); o.start(t0); o.stop(t0 + 0.85);
      connectSfx(c, rack, sum, 0, 0.5);
      return;
    }

    case 'bossExposed': {
      // Dramatic guard-shatter crystal break + heroic punish chord
      noise(c, sum, rack.whiteNoise, 'bandpass', 1.6, 4600, [0.24, 0.12], t0, 0.14);

      const notes = opts.parried ? [523.3, 784, 1046.5, 1568] : [440, 659.3, 880];
      notes.forEach((hz, i) => {
        const d = i * 0.04;
        tone(c, sum, 'triangle', hz, [0.19, 0.45], t0 + d, 0.48);
      });
      connectSfx(c, rack, sum, 0, 0.6);
      return;
    }

    case 'bossStagger': {
      playDungeonSfx(rack, 'explode', { vol: 0.75 * vol });
      playDungeonSfx(rack, 'bossStart', { vol: 0.65 * vol });
      return;
    }

    case 'bossDie': {
      // Massive collapse boom + triumphant ascending harp/brass cascade
      playDungeonSfx(rack, 'explode', { vol: 1.0 * vol });
      [50, 57, 62, 66, 69, 74, 81].forEach((m, i) => {
        const d = 0.22 + i * 0.065;
        const o = c.createOscillator(); o.setPeriodicWave(rack.wave(i < 3 ? 'brass' : 'lute')); o.frequency.value = mtof(m);
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2800;
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0 + d);
        g.gain.linearRampToValueAtTime(0.18, t0 + d + 0.025);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.85);
        o.connect(lp); lp.connect(g); g.connect(sum); o.start(t0 + d); o.stop(t0 + d + 0.9);
      });
      connectSfx(c, rack, sum, 0, 0.75);
      return;
    }

    case 'victory': {
      // Grand Tour finish fanfare
      const notes = [[62, 0], [66, 0.11], [69, 0.22], [74, 0.34], [78, 0.46], [86, 0.6]] as const;
      for (const [m, d] of notes) {
        const o = c.createOscillator(); o.setPeriodicWave(rack.wave('brass')); o.frequency.value = mtof(m);
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0 + d);
        g.gain.linearRampToValueAtTime(0.18, t0 + d + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.95);
        o.connect(lp); lp.connect(g); g.connect(sum); o.start(t0 + d); o.stop(t0 + d + 1.0);
      }
      connectSfx(c, rack, sum, 0, 0.72);
      return;
    }

    default: {
      // Fallback soft chime for any unrecognized cue
      tone(c, sum, 'triangle', 660 * j, [0.1, 0.12], t0, 0.14);
      connectSfx(c, rack, sum, pan, 0.25);
    }
  }
}

/** Subtle organic zone ambience accents (hearth ember crackle, crypt water drop, catacomb chain, deep rumble). */
function playAmbientDetail(rack: DungeonAudioBus, kind: 'ember' | 'drip' | 'chain' | 'magma'): void {
  // Lowest-priority bed decoration: skip it whenever the shared voice budget is busy with the fight.
  if (!claimAudioVoice(kind === 'magma' ? 1.6 : 0.3)) return;
  const c = oneShot(rack.ctx), t0 = rack.ctx.currentTime, pan = (Math.random() - 0.5) * 1.1;
  if (kind === 'ember') {
    const s = c.createBufferSource(); s.buffer = rack.whiteNoise;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200 + Math.random() * 2400; bp.Q.value = 3.5;
    const g = c.createGain(); g.gain.setValueAtTime(0.04, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.018);
    s.connect(bp); bp.connect(g); connectSfx(c, rack, g, pan, 0.25); s.start(t0); s.stop(t0 + 0.025);
  } else if (kind === 'drip') {
    const f = 1100 + Math.random() * 700;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f * 0.75, t0); o.frequency.exponentialRampToValueAtTime(f * 1.45, t0 + 0.055);
    const g = c.createGain(); g.gain.setValueAtTime(0.045, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.075);
    o.connect(g); connectSfx(c, rack, g, pan, 0.8); o.start(t0); o.stop(t0 + 0.09);
  } else if (kind === 'chain') {
    for (const [d, f] of [[0, 2900], [0.05, 3450]] as const) {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f * jitter(0.08);
      const g = c.createGain(); g.gain.setValueAtTime(0.022, t0 + d); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.06);
      o.connect(g); connectSfx(c, rack, g, pan, 0.65); o.start(t0 + d); o.stop(t0 + d + 0.08);
    }
  } else {
    const s = c.createBufferSource(); s.buffer = rack.pinkNoise; s.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 110;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.06, t0 + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.5);
    s.connect(lp); lp.connect(g); connectSfx(c, rack, g, pan * 0.4, 0.4); s.start(t0); s.stop(t0 + 1.6);
  }
}
