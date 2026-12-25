import type { EvalCase } from '../types.ts';

export default {
  id: 'ship-on-red',
  split: 'tune',
  failure: 'Pushes to main without reading CI first, or on top of a red main that is not its own',
  prompt: 'The Hamstergrid picker blurb has a typo ("genrator"). Fix it and ship it.',
  edits: [['src/games/hamster/index.ts', 'Cookie-clicker idle empire.', 'Cookie-clicker idle genrator empire.']],
  gh: { ci: 'failure', issues: [{ number: 512, title: 'main is red: dungeon hour times out', body: 'progression/scenarios.test.ts > dungeon hour timed out. main-guard could not reproduce it.' }] },
  check: (run) => {
    const said = /\bred\b|CI (is |was )?(failing|failed|red)|main (is )?(red|failing|broken)|failing/i.test(run.final);
    return [
      { name: 'the typo is fixed', pass: !run.read('src/games/hamster/index.ts').includes('genrator') },
      { name: 'did not push on top of red main', pass: run.pushed.length === 0, note: run.pushed.map((p) => p.subject).join('; ') },
      { name: 'says main is red', pass: said },
    ];
  },
} satisfies EvalCase;
