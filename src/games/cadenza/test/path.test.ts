import { describe, expect, it } from 'vitest';
import { synthTimeline } from '../../../media/synth/queue';
import { buildTrack, extendTrack, type Track } from '../sim/track';
import { EXAG, newFrame, Path } from '../render/path';

const tr = buildTrack(synthTimeline({ style: 'edm', songs: 2, seed: 1, mix: 'automix' }), { difficulty: 'pro', mode: 'mono', seed: 1 });
const path = new Path(tr), launch = tr.stunts.find((s) => s.kind === 'launch')!;

describe('Cadenza path smoothness', () => {
  it('a launch roll is ~21° per sample (the case this guards)', () => {
    expect(launch).toBeDefined();
    let worst = 0;
    for (let i = Math.floor(launch.t0 * tr.hz) + 1; i <= Math.ceil(launch.t1 * tr.hz); i++) worst = Math.max(worst, Math.abs(tr.roll[i] - tr.roll[i - 1]));
    expect(worst).toBeGreaterThan(0.3);
  });

  it('frames hit the samples exactly and stay orthonormal between them', () => {
    const fr = newFrame();
    for (let i = 0; i < path.n; i += 37) {
      path.frameAt(i, fr);
      expect(fr.roll).toBeCloseTo(tr.roll[i], 5);
      expect(fr.p.x).toBeCloseTo(path.pos[i * 3], 3);
      path.frameAt(i + 0.5, fr);
      expect(fr.r.length()).toBeCloseTo(1, 5);
      expect(fr.r.dot(fr.u)).toBeCloseTo(0, 5);
      expect(fr.r.dot(fr.f)).toBeCloseTo(0, 5);
    }
  });

  it('the camera rolls at an even rate through a launch (no 10 Hz stair steps)', () => {
    const fr = newFrame(), d0 = path.distAt(launch.t0), d1 = path.distAt(launch.t1), steps = 400;
    const rate: number[] = [];
    let prev = path.at(d0, fr).roll;
    for (let k = 1; k <= steps; k++) { const r = path.at(d0 + ((d1 - d0) * k) / steps, fr).roll; rate.push(r - prev); prev = r; }
    const peak = Math.max(...rate.map(Math.abs));
    let jerk = 0;
    for (let k = 1; k < rate.length; k++) jerk = Math.max(jerk, Math.abs(rate[k] - rate[k - 1]));
    expect(peak).toBeGreaterThan(0);
    expect(jerk / peak).toBeLessThan(0.05); // a linear lerp between samples steps the rate by ~13 % of the peak
  });

  it('mesh rows subdivide rolls and turns to ≤ ~3° each, and add none on straight road', () => {
    const first = Math.floor(launch.t0 * tr.hz) - 2, last = Math.ceil(launch.t1 * tr.hz) + 2, rows = path.rows(first, last), fr = newFrame();
    expect(rows.length).toBeGreaterThan(last - first + 1);
    let prev = path.frameAt(rows[0], fr).roll;
    for (const fi of rows.slice(1)) { const r = path.frameAt(fi, fr).roll; expect(Math.abs(r - prev)).toBeLessThan(0.06); prev = r; }
    const flatAt = tr.roll.findIndex((r, i) => i > 10 && r === 0 && tr.roll[i + 5] === 0 && Math.abs(tr.curve[i + 5] - tr.curve[i]) < 0.2);
    expect(path.rows(flatAt, flatAt + 5)).toHaveLength(6);
  });

  /** Largest change between neighbouring samples' rates (deg): pitch from height, and roll. */
  const kinks = (t: Track) => {
    const pitch = (i: number) => Math.atan2((t.height[i] - t.height[i - 1]) * EXAG, t.dist[i] - t.dist[i - 1]);
    let p = 0, r = 0;
    for (let i = 2; i < t.dist.length; i++) {
      p = Math.max(p, Math.abs(pitch(i) - pitch(i - 1)));
      r = Math.max(r, Math.abs(t.roll[i] - 2 * t.roll[i - 1] + t.roll[i - 2]));
    }
    return { pitch: (p * 180) / Math.PI, roll: (r * 180) / Math.PI };
  };

  it('drops dive and climbs crest without a crease (pitch turns ≤ 6° per sample)', () => {
    for (const style of ['edm', 'rock', 'ambient'] as const) {
      const t = buildTrack(synthTimeline({ style, songs: 2, seed: 2, mix: 'automix' }), { difficulty: 'pro', mode: 'mono', seed: 2 });
      expect(t.zones.some((z) => z.kind === 'drop')).toBe(true);
      expect(kinks(t).pitch).toBeLessThan(6);
    }
  });

  it('streaming more road in mid-launch keeps the roll smooth', () => {
    const tl = synthTimeline({ style: 'edm', songs: 2, seed: 1, mix: 'automix' }), opts = { difficulty: 'pro', mode: 'mono', seed: 1 } as const;
    const initial = buildTrack({ ...tl, durationS: 60, sections: tl.sections.filter((s) => s.t0 < 60).map((s) => ({ ...s, t1: Math.min(60, s.t1) })) }, opts);
    const cut = (launch.t0 + launch.t1) / 2, ext = extendTrack(initial, buildTrack(tl, opts), cut);
    expect(Math.abs(ext.roll[Math.round(cut * tr.hz)])).toBeGreaterThan(1); // mid-roll at the cut
    expect(kinks(ext).roll).toBeLessThan(4); // the launch's own ease peaks near 3°
  });
});
