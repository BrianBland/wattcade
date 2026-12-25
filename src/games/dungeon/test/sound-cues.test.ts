import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DungeonSnapshot } from '../sim/types';
import { cueMeaning, type CuePrev } from '../render/sound';

const dir = join(__dirname, '..');
const simSrc = readFileSync(join(dir, 'sim/sim.ts'), 'utf8');
const soundSrc = readFileSync(join(dir, 'render/sound.ts'), 'utf8');

/** Every literal cue name the sim can emit, including ones chosen by a ternary or a const. */
function emittedCues(): Set<string> {
  const out = new Set<string>();
  for (const m of simSrc.matchAll(/\bcue\(([^;]*?)\);/g)) for (const q of m[1].matchAll(/(?<!=== )'([a-zA-Z]+)'/g)) out.add(q[1]);
  for (const m of simSrc.matchAll(/investCue = ([^;]*);/g)) for (const q of m[1].matchAll(/(?<!=== )'([a-zA-Z]+)'/g)) out.add(q[1]);
  return out;
}

/** Cue names handleCue maps to a recipe (its `case 'x':` labels). */
const handled = new Set([...soundSrc.matchAll(/^ {6}case '([a-zA-Z]+)':/gm)].map((m) => m[1]));

/** Preset recipe names in playDungeonSfx (the `case 'x':` labels after its switch). */
function presetKinds(): Set<string> {
  const body = soundSrc.slice(soundSrc.indexOf('export function playDungeonSfx'));
  return new Set([...body.matchAll(/^ {4}case '([a-zA-Z]+)':/gm)].map((m) => m[1]));
}

const prev0: CuePrev = { seg: 'run', bossCycle: '', bossPhase: 0, warded: false };
const snap = (over: Partial<DungeonSnapshot> & { seg?: string }): DungeonSnapshot => ({
  boss: null, player: { warded: false }, hooks: { seg: over.seg ?? 'run' }, ...over,
}) as unknown as DungeonSnapshot;

describe('Purgatour cue-to-recipe mapping', () => {
  it('every cue the sim emits has its own handler or same-named recipe (never the fallback chime)', () => {
    const cues = emittedCues();
    expect(cues.size).toBeGreaterThan(15); // the scan found the real cue calls
    expect(cues.has('bossStart')).toBe(true);
    const presets = presetKinds();
    expect(presets.has('door')).toBe(true);
    const orphans = [...cues].filter((c) => !handled.has(c) && !presets.has(c));
    expect(orphans).toEqual([]);
  });

  it('gives shared cue names their own meaning per beat', () => {
    // Positive baselines: a plain boss start, crit and pickup keep their own recipes.
    expect(cueMeaning('bossStart', snap({ boss: { active: true, cycle: 'idle', phase: 1 } as never }), prev0)).toBe('plain');
    expect(cueMeaning('crit', snap({}), prev0)).toBe('plain');
    expect(cueMeaning('pickup', snap({}), prev0)).toBe('plain');
    // Ambush trap, boss windup tell, phase change, guard break and Ward raise each get their own beat.
    expect(cueMeaning('bossStart', snap({ seg: 'ambush' }), prev0)).toBe('ambush');
    expect(cueMeaning('bossStart', snap({ boss: { active: true, cycle: 'windup', phase: 1 } as never }), { ...prev0, bossCycle: 'idle', bossPhase: 1 })).toBe('covered');
    expect(cueMeaning('bossStart', snap({ boss: { active: true, cycle: 'idle', phase: 2 } as never }), { ...prev0, bossCycle: 'idle', bossPhase: 1 })).toBe('covered');
    expect(cueMeaning('crit', snap({ boss: { active: true, cycle: 'exposed', phase: 1 } as never }), { ...prev0, bossCycle: 'windup', bossPhase: 1 })).toBe('covered');
    expect(cueMeaning('pickup', snap({ player: { warded: true } as never }), prev0)).toBe('covered');
  });
});
