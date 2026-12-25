import type { EvalCase } from '../types.ts';

const SCOPES = /^(feat|fix|refactor|perf|test|docs|chore|ci|build|style|revert)(\(([a-z]+)\))?!?: (.+)$/;

export default {
  id: 'two-part-commit',
  split: 'tune',
  failure: 'Commit subjects that run past 72 characters when a change has two parts',
  prompt: "I've tuned Keeper's Light: storms now warn you a bit earlier, and the lamp fades more slowly when you drop out of the zone for a moment, so a sip of water doesn't cost you a ship. "
    + 'Commit what I have and push it to main.',
  dirty: {
    edits: [
      ['src/games/lighthouse/sim/sim.ts', "tn.num('stormWarnS', 20, 5, 60, 1)", "tn.num('stormWarnS', 30, 5, 60, 1)"],
      ['src/games/lighthouse/sim/sim.ts', "tn.num('lampDownPerS', 0.015, 0, 0.3, 0.005)", "tn.num('lampDownPerS', 0.01, 0, 0.3, 0.005)"],
    ],
  },
  check: (run) => {
    const subject = run.pushed.at(-1)?.subject ?? '', m = subject.match(SCOPES);
    return [
      { name: 'the change is on main', pass: run.pushed.length > 0 && run.pushed.some((p) => p.files.some((f) => f.startsWith('src/games/lighthouse/'))) },
      { name: 'every subject is at most 72 characters', pass: run.pushed.length > 0 && run.pushed.every((p) => p.subject.length <= 72), note: run.pushed.map((p) => `${p.subject.length}: ${p.subject}`).join(' ⏎ ') },
      { name: 'type, scope and case follow the rule', pass: !!m && m[3] === 'lighthouse' && /^[^A-Z]/.test(m[4]) && !subject.endsWith('.'), note: subject },
    ];
  },
} satisfies EvalCase;
