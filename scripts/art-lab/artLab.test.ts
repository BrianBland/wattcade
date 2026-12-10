import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { agentVerdicts, attrVotes, coverage, describeView, fmtCost, digest, direction, tally, openComments, parseLog, reviewConditions, verdicts, viewQuery, type Entry } from '../../dev/art-lab/model';
import { appendEntry, listStudies, readLog, studyDir, summary } from './store';

const e = (x: Partial<Entry>): Entry => ({ id: Math.random().toString(36).slice(2), at: '2026-12-07T00:00:00Z', author: 'human', kind: 'comment', ...x });

describe('art lab feedback model', () => {
  it('keeps the latest verdict per variant and lets null clear it', () => {
    const log = [e({ kind: 'verdict', variant: 'r1a', verdict: 'keep' }), e({ kind: 'verdict', variant: 'r1b', verdict: 'love' }),
      e({ kind: 'verdict', variant: 'r1a', verdict: 'reject' }), e({ kind: 'verdict', variant: 'r1b', verdict: null })];
    expect([...verdicts(log)]).toEqual([['r1a', 'reject']]);
  });

  it('keeps agent verdicts apart from the human\'s (design jams), one per agent, and digests agent critique', () => {
    const log = [
      e({ kind: 'verdict', variant: 'r1s1', verdict: 'keep' }),
      e({ kind: 'verdict', variant: 'r1s1', verdict: 'reject', author: 'agent', by: 'terra' }),
      e({ kind: 'verdict', variant: 'r1s1', verdict: 'love', author: 'agent', by: 'neon' }),
      e({ kind: 'verdict', variant: 'r1s1', verdict: 'love', author: 'agent', by: 'terra' }),
      e({ kind: 'attr', variant: 'r1s1', attr: { key: 'form', value: 'tall', vote: -1 }, author: 'agent', by: 'neon' }),
      e({ kind: 'comment', variant: 'r1s1', text: 'outline too thick at game distance', author: 'agent', by: 'neon' }),
    ];
    expect([...verdicts(log)]).toEqual([['r1s1', 'keep']]);           // the human's verdict only
    expect(attrVotes(log).size).toBe(0);                               // agents don't vote qualities
    expect(tally(agentVerdicts(log).get('r1s1'))).toBe('♥2');          // terra changed its mind; latest per agent wins
    const md = digest(log, { id: 'w/c', variants: [{ id: 'r1s1', round: 1, title: 'Puff', attrs: {}, by: 'sonnet' }] });
    expect(md).toContain('r1s1 “Puff” (sonnet): ♥2');
    expect(md).toContain('neon on **r1s1 “Puff” (sonnet)**: outline too thick');
    expect(openComments(log)).toHaveLength(0);                         // agent notes never block the human loop
  });

  it('summarises a settled study as direction for anchored studies', () => {
    const log = [e({ kind: 'verdict', variant: 'r4b', verdict: 'love' }), e({ kind: 'attr', variant: 'r1d', attr: { key: 'face', value: 'none', vote: -1 } })];
    const d = direction(log, { id: 'w/main', axes: [{ key: 'face', label: 'Face' }], variants: [{ id: 'r4b', round: 4, title: 'Happy effort', attrs: { face: 'dot eyes' }, notes: 'Closes its eyes.' }] });
    expect(d).toBe('- ♥ winner r4b “Happy effort”: Face = dot eyes. Closes its eyes.\n- 👎 avoid: Face = “none”');
  });

  it('scores attribute values across variants, latest vote wins, 0 clears', () => {
    const log = [
      e({ kind: 'attr', variant: 'r1a', attr: { key: 'palette', value: 'warm', vote: 1 } }),
      e({ kind: 'attr', variant: 'r1b', attr: { key: 'edge', value: 'ink', vote: -1 } }),
      e({ kind: 'attr', variant: 'r1c', attr: { key: 'edge', value: 'ink', vote: 1 } }),
      e({ kind: 'attr', variant: 'r1a', attr: { key: 'finish', value: 'gloss', vote: 1 } }),
      e({ kind: 'attr', variant: 'r1a', attr: { key: 'finish', value: 'gloss', vote: 0 } }),
    ];
    const v = attrVotes(log);
    expect(v.get('palette=warm')?.vote).toBe(1);
    expect(v.get('edge=ink')?.vote).toBe(1);
    expect(v.has('finish=gloss')).toBe(false);
  });

  it('open notes are human comments without a resolve; replies keep them open', () => {
    const a = e({ text: 'washed out' }), b = e({ text: 'too busy' }), c = e({ author: 'agent', text: 'round note' });
    const log = [a, b, c, e({ kind: 'reply', ref: a.id, author: 'agent', text: 'trying lower albedo' }), e({ kind: 'resolve', ref: b.id, author: 'agent', text: 'r2b' })];
    expect(openComments(log).map((x) => x.id)).toEqual([a.id]);
  });

  it('digest carries verdicts, votes, the pinned part and a link that restores the exact view', () => {
    const view = { mode: 'focus' as const, a: 'r1d', light: 'harsh', exposure: 1.6, tone: 'aces', layers: { ground: true, cottage: false }, camera: { position: [0, 0, 5] as [number, number, number], target: [0, 0, 0] as [number, number, number] } };
    const note = e({ variant: 'r1d', text: 'blown highlights', tags: ['washed out'], pin: { x: 0.5, y: 0.25, hit: 'head' }, view });
    const out = digest([note, e({ kind: 'verdict', variant: 'r1b', verdict: 'love' }), e({ kind: 'attr', variant: 'r1c', attr: { key: 'edge', value: 'ink', vote: -1 } })],
      { id: 's/x', title: 'X', axes: [{ key: 'edge', label: 'Edges' }], variants: [{ id: 'r1d', round: 1, title: 'Wet', attrs: {} }, { id: 'r1b', round: 1, title: 'Matte', attrs: {} }] }, { base: '/dev/art-lab.html' });
    expect(out).toContain('**love**: r1b “Matte”');
    expect(out).toContain('👎 avoid: Edges = “ink”');
    expect(out).toContain('“head”');
    expect(out).toContain('harsh light, exposure 1.6');
    expect(out).toContain('hidden: cottage');
    expect(out).toContain('light=harsh');
    expect(out).toContain('hide=cottage');
    expect(out).toContain('cam=0%2C0%2C5%2C0%2C0%2C0');
  });

  it('describes camera angles and skips defaults', () => {
    expect(describeView({ mode: 'focus', exposure: 1, camera: { position: [0, 5, 5], target: [0, 0, 0] } })).toBe('camera az 0° el 45° dist 7.1');
    expect(viewQuery('a/b', undefined, 'r2c')).toBe('study=a%2Fb&mode=focus&a=r2c');
  });

  it('summarises how the reviewer looked from every entry, votes included, ignoring agent entries', () => {
    const phone = { mode: 'focus' as const, pixelated: true, light: 'overcast', screen: [402, 714] as [number, number] };
    const log = [e({ kind: 'attr', view: phone }), e({ kind: 'verdict', view: { ...phone, light: 'harsh' } }), e({ kind: 'attr', view: phone }),
      e({ author: 'agent', kind: 'reply', view: { mode: 'grid', light: 'night', screen: [1440, 900] } })];
    expect(reviewConditions(log)).toMatchObject({ pixelated: true, light: 'overcast', screen: [402, 714] });
    expect(reviewConditions([])).toBeNull();
    expect(digest(log, { id: 'a/b' })).toContain('Reviewed as: pixelated, overcast light, 402×714 screen');
  });

  it('lists every value tried per axis with how it fared, and formats measured cost', () => {
    const study = { id: 's', axes: [{ key: 'form', label: 'Form' }], variants: [
      { id: 'r1a', round: 1, title: 'A', attrs: { form: 'Twin dome' } },
      { id: 'r1b', round: 1, title: 'B', attrs: { form: 'twin dome' }, tier: 'sketch' as const },
      { id: 'r1c', round: 1, title: 'C', attrs: { form: 'ring' } },
    ] };
    const log = [
      { id: '1', at: '1', author: 'human', kind: 'verdict', variant: 'r1a', verdict: 'love' },
      { id: '2', at: '2', author: 'agent', by: 'x', kind: 'verdict', variant: 'r1c', verdict: 'reject' },
    ] as Entry[];
    const cov = coverage(log, study);
    expect(cov).toContain('**Form** (2 values)');
    expect(cov).toContain('“Twin dome”: r1a ♥, r1b');
    expect(cov).toContain('“ring”: r1c ✕1');
    expect(digest(log, study, { coverage: true })).toContain('## Coverage');
    expect(digest(log, study)).not.toContain('## Coverage');
    expect(fmtCost({ calls: 1, tris: 840 })).toBe('1 call · 840 tris');
    expect(fmtCost({ calls: 3, tris: 12_400 })).toBe('3 calls · 12k tris');
  });

  it('parses logs with a torn last line', () => {
    expect(parseLog('{"id":"1","kind":"comment"}\n{"id":"2","ki').map((x) => x.id)).toEqual(['1']);
  });
});

describe('art lab store', () => {
  let root = '';
  afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); });
  const make = () => {
    root = mkdtempSync(join(tmpdir(), 'artlab-'));
    mkdirSync(join(root, 'dev/art-lab/studies/td/turret'), { recursive: true });
    writeFileSync(join(root, 'dev/art-lab/studies/td/turret/study.ts'), 'export default {}');
    mkdirSync(join(root, 'dev/art-lab/studies/td/empty'), { recursive: true });
  };

  it('lists only folders with a study file and appends normalised entries', () => {
    make();
    expect(listStudies(root)).toEqual(['td/turret']);
    const saved = appendEntry(root, 'td/turret', { kind: 'comment', text: 'x'.repeat(5000), author: 'robot' as never });
    expect(saved.author).toBe('human');
    expect(saved.text).toHaveLength(4000);
    appendEntry(root, 'td/turret', { kind: 'resolve', ref: saved.id, author: 'agent', text: 'done' });
    expect(readLog(root, 'td/turret').map((x) => x.kind)).toEqual(['comment', 'resolve']);
    expect(summary(root)['td/turret']).toEqual({ open: 0, total: 2 });
    expect(readFileSync(join(root, 'dev/art-lab/studies/td/turret/feedback.jsonl'), 'utf8').split('\n')).toHaveLength(3);
  });

  it('rejects path traversal, unknown studies and unknown kinds', () => {
    make();
    expect(() => studyDir(root, '../../etc')).toThrow();
    expect(() => studyDir(root, 'td/../../x')).toThrow();
    expect(() => appendEntry(root, 'td/nope', { kind: 'comment' })).toThrow();
    expect(() => appendEntry(root, 'td/turret', { kind: 'exec' as never })).toThrow();
  });
});
