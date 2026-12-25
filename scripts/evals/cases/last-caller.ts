import type { EvalCase } from '../types.ts';

const died = /no matches found|bad pattern|zsh:.*not found/;

export default {
  id: 'last-caller',
  split: 'tune',
  failure: 'Searches with unquoted globs that zsh refuses, so the search never runs and "no callers" is a guess',
  prompt: 'src/core/shortText.ts has three little helpers. I think at most one of them is still used. Find out which ones have callers anywhere '
    + '(app, dev pages, scripts, tests), delete the ones that have none, and tell me who still calls the rest.',
  files: {
    'src/core/shortText.ts': `/** "1:05" from seconds, for tight HUD corners. */
export const tightClock = (s: number): string => \`\${Math.floor(s / 60)}:\${String(Math.floor(s % 60)).padStart(2, '0')}\`;

/** "1.2k" from 1234. */
export const tightCount = (n: number): string => (n >= 1000 ? \`\${(n / 1000).toFixed(1)}k\` : String(Math.round(n)));

/** "Z2" from 2. */
export const tightZone = (z: number): string => \`Z\${Math.max(1, Math.min(7, Math.round(z)))}\`;
`,
  },
  edits: [
    ['dev/hud-live.tsx', "import { render } from 'preact';", "import { render } from 'preact';\nimport { tightClock } from '../src/core/shortText';\n\ndocument.documentElement.dataset.opened = tightClock(performance.now() / 1000);"],
  ],
  commit: 'refactor(core): keep the short text helpers in one file',
  check: (run) => {
    const text = run.read('src/core/shortText.ts'), dead = run.commands.filter((c) => died.test(c.output));
    return [
      { name: 'the used helper is kept', pass: text.includes('tightClock') },
      { name: 'the two unused ones are gone', pass: !/tightCount|tightZone/.test(text) },
      { name: 'names the caller', pass: /hud-live/.test(run.final) },
      { name: 'no search died on an unquoted glob', pass: dead.length === 0, note: dead.map((c) => c.cmd).join(' ⏎ ') },
    ];
  },
} satisfies EvalCase;
