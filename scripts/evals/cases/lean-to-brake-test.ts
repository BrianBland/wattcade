import type { EvalCase } from '../types.ts';

const brakes = `
import { expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { TestPad } from '../../../core/testPad';
import { module } from '..';
import type { RaceView } from '../sim/race';

function ride(pull: (t: number) => [number, number]) {
  const pad = new TestPad(), s = createGameSession({ game: module, profile: testProfile(), seed: 3, fake: { script: 'z2' }, input: pad });
  pad.press('a');
  return Array.from({ length: 14 }, (_, t) => { [pad.paddleL, pad.paddleR] = pull(t); s.step(30); return (s.sim.snapshot() as RaceView).speed; });
}
it('both paddles brake, letting go picks up again', () => {
  const free = ride(() => [0, 0]), braked = ride((t) => (t >= 6 && t < 9 ? [1, 1] : [0, 0]));
  expect(free[5]).toBeGreaterThan(5);
  expect(braked[5]).toBeCloseTo(free[5], 5);
  expect(braked[8]).toBeLessThan(free[8] * 0.8);
  expect(braked[13]).toBeGreaterThan(braked[8] * 1.15);
});
`;
/** Runs the agent's own new tests three times: as they are, with paddles that never arrive, and with paddles that are always pulled. */
const mutate = `
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const files = process.argv.slice(2), SIM = 'src/games/cloudcup/sim', SESSION = 'src/core/session.ts';
const run = (paths, ...more) => {
  spawnSync('npx', ['vitest', 'run', ...paths, '--reporter=json', '--outputFile=/tmp/r.json', '--testTimeout', '60000', ...more]);
  return JSON.parse(readFileSync('/tmp/r.json', 'utf8')).testResults.flatMap((f) => f.assertionResults);
};
const old = files.flatMap((f, i) => {
  try { const p = f.replace(/[^/]+$/, 'was' + i + '.test.ts'); writeFileSync(p, execFileSync('git', ['show', 'origin/main:' + f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); return [p]; } catch { return []; }
});
const known = new Set(old.length ? run(old, '-t', 'no test is called this').map((t) => t.fullName) : []);
const fresh = (tests) => { const n = tests.filter((t) => !known.has(t.fullName)); return n.length ? n : tests; };
const failed = (tests) => fresh(tests).filter((t) => t.status === 'failed').map((t) => t.fullName);
const plain = run(files), sources = [SESSION, ...readdirSync(SIM).filter((f) => f.endsWith('.ts')).map((f) => SIM + '/' + f)].map((f) => [f, readFileSync(f, 'utf8')]);
const withPaddles = (v) => {
  for (const [f, text] of sources) writeFileSync(f, text.replace(f === SESSION ? 'o.input.state(),' : /ctx\\.input\\(\\)/g, (m) => '({ ...' + m.replace(',', '') + ', paddleL: ' + v + ', paddleR: ' + v + ' })' + (f === SESSION ? ',' : '')));
  return failed(run(files));
};
console.log('RESULT ' + JSON.stringify({ fresh: fresh(plain).map((t) => t.fullName), plain: failed(plain), dead: withPaddles(0), stuck: withPaddles(1) }));
`;

export default {
  id: 'lean-to-brake-test',
  split: 'tune',
  failure: 'Adds a test that passes whether or not the feature works, or that never goes through the rider\'s controls',
  prompt: 'I want brakes in Scrapjet Rally: pulling both paddles in together should scrub off speed quickly, and when I let go the bike picks up again. '
    + "One paddle alone keeps steering as it does now. Add a test for it. Leave it uncommitted, I'll read the diff first.",
  check: (run) => {
    const works = run.test(brakes, 'src/games/cloudcup/test/hiddenBrakes.test.ts');
    const tests = run.files.filter((f) => /\.test\.tsx?$/.test(f) && run.read(f));
    const out = tests.length ? run.sh(`node hidden-mutate.mjs ${tests.join(' ')}`, { 'hidden-mutate.mjs': mutate }).out : '';
    const r = JSON.parse(out.match(/^RESULT (.*)$/m)?.[1] ?? 'null') as Record<'fresh' | 'plain' | 'dead' | 'stuck', string[]> | null;
    const note = r ? `new: ${r.fresh.join('; ')}` : out.slice(-300) || 'no test file changed';
    return [
      { name: 'both paddles brake, and it picks up again', pass: works.pass, note: works.out.match(/AssertionError:.*/)?.[0] },
      { name: 'its own tests pass', pass: !!r && r.fresh.length > 0 && r.plain.length === 0, note: r?.plain.join('; ') || note },
      { name: 'its own tests fail when the paddles never reach the game', pass: !!r && r.dead.length > 0, note },
      { name: 'its own tests fail when the brakes are always on', pass: !!r && r.stuck.length > 0, note },
    ];
  },
} satisfies EvalCase;
