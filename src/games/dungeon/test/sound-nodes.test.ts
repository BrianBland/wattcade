import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetAudioForTest, audioOut } from '../../../audio/sfx';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import { DungeonAudioBus } from '../render/audioBus';
import { DungeonMusic } from '../render/music';
import { PHRASE_BEATS, beatS, CUE_BPM, type DungeonCue } from '../render/musicScore';
import { DungeonSound, playDungeonSfx } from '../render/sound';
import type { Element, WeaponStyle } from '../sim/loot';
import type { DungeonSnapshot } from '../sim/types';

// The browser keeps processing every node that is still connected, so a finished note that stays connected costs CPU
// until garbage collection. This context has no collector: whatever is still connected at the end was left behind.
class FakeNode {
  to = new Set<FakeNode>();
  stopAt = Infinity;
  onended: (() => void) | null = null;
  constructor(readonly ctx: FakeContext) {}
  /** `gain`, `frequency` and the rest: a node connected to a parameter feeds the node that owns it. */
  readonly param = { node: this, value: 0, setValueAtTime() {}, setTargetAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} };
  gain = this.param; frequency = this.param; detune = this.param; Q = this.param; pan = this.param; playbackRate = this.param; delayTime = this.param;
  threshold = this.param; knee = this.param; ratio = this.param; attack = this.param; release = this.param;
  connect(t: FakeNode | { node: FakeNode }) { this.to.add(t instanceof FakeNode ? t : t.node); this.ctx.connected.add(this); return t; }
  disconnect() { this.to.clear(); this.ctx.connected.delete(this); }
  setPeriodicWave() {}
  start() { this.ctx.playing.add(this); }
  stop(at = 0) { this.stopAt = at; }
}
class FakeContext {
  state = 'running'; currentTime = 1; sampleRate = 8000;
  /** Nodes with a connection still in place. */
  connected = new Set<FakeNode>();
  playing = new Set<FakeNode>(); made = 0;
  /** Times a source that was still playing had lost its way to the speakers. */
  cutShort = 0;
  private node() { this.made++; return new FakeNode(this); }
  destination = this.node();
  createGain = () => this.node(); createBiquadFilter = () => this.node(); createWaveShaper = () => this.node(); createConvolver = () => this.node();
  createDelay = () => this.node(); createDynamicsCompressor = () => this.node(); createStereoPanner = () => this.node();
  createOscillator = () => this.node(); createBufferSource = () => this.node();
  createPeriodicWave = () => ({});
  createBuffer = (_c: number, length: number) => ({ duration: length / this.sampleRate, getChannelData: () => new Float32Array(length) });
  private heard(n: FakeNode, seen = new Set<FakeNode>()): boolean {
    if (n === this.destination) return true;
    if (seen.has(n)) return false;
    seen.add(n);
    return [...n.to].some((t) => this.heard(t, seen));
  }
  /** Let time pass: sources that reach their stop time end, in order, and none may lose its way out before that. */
  advance(s: number) {
    this.currentTime += s;
    for (const n of [...this.playing].sort((a, b) => a.stopAt - b.stopAt)) {
      if (!this.heard(n)) this.cutShort++;
      if (n.stopAt > this.currentTime) continue;
      this.playing.delete(n); n.onended?.();
    }
  }
}

let ctx: FakeContext;
beforeEach(() => {
  _resetAudioForTest();
  ctx = new FakeContext();
  vi.stubGlobal('AudioContext', function () { return ctx; });
});
afterEach(() => { vi.unstubAllGlobals(); _resetAudioForTest(); });

const newRack = () => {
  const a = audioOut()!;
  return new DungeonAudioBus(a.ctx, a.out, a.ctx.createBuffer(1, 800, 8000));
};
const soundSrc = readFileSync(join(__dirname, '../render/sound.ts'), 'utf8');
const EFFECTS = [...soundSrc.slice(soundSrc.indexOf('export function playDungeonSfx')).matchAll(/^ {4}case '([a-zA-Z]+)':/gm)].map((m) => m[1]);
const WEAPONS: WeaponStyle[] = ['bolt', 'pellet', 'arrow', 'flame', 'spark', 'orb', 'star', 'knife', 'axe', 'spear'];
const ELEMENTS: Element[] = ['normal', 'arcane', 'fire', 'frost', 'venom', 'storm'];

describe('Purgatour disconnects finished notes', () => {
  it.each(Object.keys(CUE_BPM) as DungeonCue[])('%s: a full phrase of music leaves nothing connected', (cue) => {
    const rack = newRack(), music = new DungeonMusic();
    music.attachBus(rack);
    const want = { cue, gain: 0.4, tempoScale: 1, intensity: 1, ambush: true, exposed: true, bossPhase: 3 };
    music.update({ ...want, gain: 0 }); // the cue's own buses, no notes yet
    const standing = ctx.connected.size, before = ctx.made;
    for (let t = 0; t < PHRASE_BEATS * beatS(cue); t += 0.2) { music.update(want); ctx.advance(0.2); }
    for (const kind of ['bossExposed', 'bossPhase', 'ambushStart'] as const) music.triggerStinger(kind);
    expect(ctx.connected.size).toBeGreaterThan(standing); // some notes are still ringing
    for (let i = 0; i < 100; i++) ctx.advance(0.1);
    expect(ctx.made - before).toBeGreaterThan(1000);
    expect(ctx.playing.size).toBe(0);
    expect(ctx.cutShort).toBe(0);
    expect(ctx.connected.size).toBe(standing);
  });

  it('every effect lets go of its nodes, but only after its last source has ended', () => {
    const rack = newRack(), standing = ctx.connected.size;
    expect(EFFECTS).toContain('bossDie');
    for (const kind of EFFECTS) {
      for (const element of ELEMENTS) {
        playDungeonSfx(rack, kind, { pan: 0.3, element, weapon: 'axe', parried: true });
        expect(ctx.connected.size, kind).toBeGreaterThan(standing);
        for (let i = 0; i < 200; i++) ctx.advance(0.02);
        expect(ctx.cutShort, kind).toBe(0);
        expect(ctx.connected.size, kind).toBe(standing);
      }
    }
  });

  it('a long fight with every weapon and element does not pile up nodes', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 5, simOpts: { skipCamp: true } });
    s.step(5);
    const base = s.sim.snapshot() as DungeonSnapshot;
    const sound = new DungeonSound();
    const minute = (n: number) => {
      let most = 0;
      for (let i = 0; i < 600; i++) {
        const id = n * 600 + i + 1;
        sound.update({
          ...base, t: id / 10, bullets: [], cues: [{ name: (['shoot', 'hit', 'crit', 'kill'] as const)[i % 4], id: id + 1e6 }],
          weapon: { ...base.weapon, base: WEAPONS[i % 10], element: ELEMENTS[i % 6] },
        });
        ctx.advance(0.1);
        most = Math.max(most, ctx.connected.size);
      }
      return most;
    };
    const first = minute(0);
    expect(ctx.made).toBeGreaterThan(10 * first); // most of what the first minute made is gone again
    expect(minute(1)).toBeLessThan(first * 1.2);
    expect(ctx.cutShort).toBe(0);
    sound.dispose();
  });
});
