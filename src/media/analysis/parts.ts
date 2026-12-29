import { computeFrames, type Frames } from './features';

/** The frames of a long song whose sound arrives in parts (each a few seconds or more), made by the same code as a whole song's and equal to them. */
export class FrameParts {
  private made: Frames[] = []; private count = 0; private samples = 0;
  private rest = new Float32Array(0); // from the last frame that is made on: the next one is measured against it
  constructor(readonly sr: number) {}
  push(pcm: Float32Array): void {
    const all = new Float32Array(this.rest.length + pcm.length); all.set(this.rest); all.set(pcm, this.rest.length);
    this.samples += pcm.length;
    const f = computeFrames(all, this.sr), had = this.count ? 1 : 0;
    if (all.length < f.n + had * f.hop) { this.rest = all; return; } // not one new frame yet
    this.made.push(from(f, had)); this.count += f.count - had;
    this.rest = all.slice((f.count - 1) * f.hop);
  }
  done(): { frames: Frames; durationS: number } {
    const first = this.made[0] ?? computeFrames(this.rest, this.sr), all = this.made.length ? this.made : [first];
    const whole = (k: 'energy' | 'bandEnergy' | 'flux' | 'mel' | 'chroma') => {
      const out = new Float32Array(all.reduce((n, f) => n + f[k].length, 0)); let o = 0;
      for (const f of all) { out.set(f[k], o); o += f[k].length; }
      return out;
    };
    return { durationS: this.samples / this.sr, frames: { ...first, count: this.count || first.count, energy: whole('energy'), bandEnergy: whole('bandEnergy'), flux: whole('flux'), mel: whole('mel'), chroma: whole('chroma') } };
  }
}

const from = (f: Frames, i: number): Frames => {
  const cut = (a: Float32Array) => a.subarray((a.length / f.count) * i);
  return { ...f, count: f.count - i, energy: cut(f.energy), bandEnergy: cut(f.bandEnergy), flux: cut(f.flux), mel: cut(f.mel), chroma: cut(f.chroma) };
};
