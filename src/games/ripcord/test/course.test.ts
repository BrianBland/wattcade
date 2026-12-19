import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../core/rng';
import { PACES, PUSH, RECOVERY } from '../sim/archetypes';
import { audit, buildCourse, cathedralCourse, PIECES, surgeCount } from '../sim/course';
import type { Course, Segment, Stage } from '../sim/types';

const lengths = [20, 32, 45] as const;
const seeds = Array.from({ length: 100 }, (_, i) => i + 1);
const build = (minutes: (typeof lengths)[number], seed: number) => buildCourse({ minutes, rng: makeRng(seed), unlocks: [] });
const ask = (seg: Segment) => (seg.surge ? PUSH.ftp : seg.pace === 'ramp' ? 1 : PACES[seg.pace].ftp);

describe('RIPCORD course director', () => {
  it('keeps the twelve-minute cathedral as it was', () => {
    expect(cathedralCourse.duration).toBe(720);
    expect(cathedralCourse.stages.map((s) => s.piece)).toEqual([
      'bellyard', 'rooftops', 'kennel', 'market', 'procession', 'ferry',
      'mirror', 'foundry', 'censer', 'archbishop', 'nave', 'escape',
    ]); // prettier-ignore
    expect(cathedralCourse.stages.flatMap((s) => s.segments.filter((g) => g.surge).map((g) => g.surge))).toEqual([
      'capture',
      'seal',
      'capture',
    ]);
  });

  for (const minutes of lengths)
    it(minutes + ' minutes: every seed passes the audit and keeps its own rules', () => {
      for (const seed of seeds) {
        const course = build(minutes, seed);
        const { stages } = course;
        expect(audit(stages, minutes), 'seed ' + seed).toEqual([]);
        expect(course.duration).toBe(minutes * 60);
        let clock = 0;
        for (const stage of stages) {
          expect(stage.start).toBe(clock);
          clock += stage.len;
          expect(stage.segments.reduce((n, s) => n + s.len, 0)).toBe(stage.len);
          // Trials: never in a recovery, never with a surge (one per stage by type).
          if (stage.trialAt !== undefined) {
            const seg = stage.segments.find((s) => stage.trialAt! >= s.at && stage.trialAt! < s.at + s.len)!;
            expect(RECOVERY.has(seg.pace)).toBe(false);
            expect(stage.segments.some((s) => s.surge)).toBe(false);
          }
        }
        // One seal per district elite, one boss surge per boss phase.
        const surges = stages.flatMap((s) => s.segments.filter((g) => g.surge).map((g) => ({ stage: s, kind: g.surge })));
        expect(surges).toHaveLength(surgeCount(minutes));
        for (const { stage, kind } of surges) {
          expect(stage.boss).toBeDefined();
          expect(kind).toBe(stage.piece === 'elite' && stage.len === 60 ? 'seal' : 'boss');
        }
        expect(stages.filter((s) => s.boss === 'archbishop').map((s) => s.piece)).toEqual(['archbishop', 'archbishop']);
        expect(stages.at(-1)!.piece).toBe('escape');
        expect(stages.filter((s) => s.trialAt !== undefined).length).toBeGreaterThanOrEqual(Math.floor(minutes / 10));
      }
    });

  it('never puts two hard stages back to back without 30 s of recovery (checked apart from the audit)', () => {
    for (const minutes of lengths)
      for (const seed of seeds) {
        let prevHard = false,
          rest = 0,
          hardStages = 0;
        for (const stage of build(minutes, seed).stages) {
          let hard = false,
            r = prevHard ? rest : Infinity;
          for (const seg of stage.segments)
            if (ask(seg) >= 0.92) {
              if (!hard) expect(r, `${minutes}/${seed} ${stage.name}`).toBeGreaterThanOrEqual(30);
              hard = true;
              r = 0;
            } else if (ask(seg) <= 0.63) r += seg.len;
          if (hard) hardStages++;
          prevHard = hard;
          rest = r;
        }
        // Positive baseline: hard work really happens in every ride.
        expect(hardStages).toBeGreaterThanOrEqual(minutes / 5);
      }
  });

  it('visits every set piece across 100 seeds, and is deterministic per seed', () => {
    const seen = new Set<string>();
    for (const seed of seeds) for (const minutes of lengths) build(minutes, seed).stages.forEach((s) => seen.add(s.piece));
    expect([...seen].sort()).toEqual(Object.keys(PIECES).sort());
    expect(build(32, 9).stages).toEqual(build(32, 9).stages);
    expect(build(32, 9).stages).not.toEqual(build(32, 10).stages);
  });

  it('announces every change as `next` at least 8 s ahead, and the timeline shows the next 120 s', () => {
    const course: Course = build(32, 3);
    for (const stage of course.stages)
      for (const seg of stage.segments) {
        const change = stage.start + seg.at;
        if (!change) continue;
        const before = course.at(change - 8);
        expect(before.next?.seg).toBe(seg);
        expect(before.next?.inS).toBeCloseTo(8);
        expect(course.at(change + 0.01).seg).toBe(seg);
      }
    for (const t of [0, 61.5, 600, 1850]) {
      const w = course.window(t, 120);
      expect(w[0].start).toBeLessThanOrEqual(t);
      expect(w.at(-1)!.end).toBeGreaterThanOrEqual(Math.min(course.duration, t + 120));
      for (let i = 1; i < w.length; i++) expect(w[i].start).toBe(w[i - 1].end);
      expect(w.length).toBeLessThan(24);
    }
  });
});
