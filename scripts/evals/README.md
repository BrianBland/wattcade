# Agent evals

Does our guidance for AI agents work? Each case rebuilds one habit that agents kept showing while working on this repo
(a flash that ignores reduced motion, one of five sibling bugs fixed, a limit raised to get a test green). A run starts the real
`claude` CLI on a throwaway copy of the repo, with this repo's `AGENTS.md` files, skills and scripts, gives it the case's request
and scores what it left behind.

```bash
npm run evals -- list                                # cases and the habit each one is about
npm run evals -- run --label before --ref origin/main --runs 4 --jobs 8
npm run evals -- run --label after --runs 4 --jobs 8 # your working tree, uncommitted edits included
npm run evals -- report before after --checks        # pass rates side by side; p = chance the gap is luck
npm run evals -- show after strain-warning 0     # what one run did, and why it failed
```

Under the scores, `report` counts small habits over all runs (globs lost to zsh, seconds spent in `sleep`, scoped guides opened):
with a few runs per case those move sooner than the pass rates do.

Other options: `--case a,b` (id prefixes), `--split tune|held-out`, `--model sonnet`, `--effort high`, `--system <file>` (text added to the
CLI's system prompt, for trying out what an agent host adds). Running a label again adds runs.
Results go to `out/evals/` (ignored). Every run keeps its checkout, about 280 MB, so that changed checks can be re-applied: delete old labels. Runs use the subscription the CLI is signed in to. At most 8 agents run at a time, however many
batches are started, each at low priority on four cores: a run takes 2 to 5 minutes on a quiet machine and far longer on a busy one.

## Improving the guidance
1. Run the `tune` cases, read the failures with `show`, change **one** thing: a line in a guide, a skill, a script.
2. Run again under a new label and compare. Keep the change only if the score goes up; shorter guides win ties.
3. `held-out` cases show the same habits in other places. Never read their transcripts to word a rule. If only `tune` improves, the
   rule was fitted to the case.

Pass rates of a few runs are noisy: 1/4 against 3/4 happens by luck about half the time (p = 0.49). Add runs before believing a small gap.

## Adding or changing a case
One file in `cases/`: the request, a small set-up (`files`, `edits`), and `check(run)`, which returns named checks (`types.ts`). Test
behaviour with `run.test(...)`, a hidden test file run against the agent's code; use `run.judge(...)`, a yes/no question to a small model,
only for what the last message says. `run.pictures` lists the pictures the agent opened after it began to change the code. An agent may add
parameters to the function you test: `callSite.ts` calls it the way the game does. Look at every new kind of failure with `show` before you
believe it; most first failures of a new check were the check's own fault. Then:

- `npm run evals -- dry --case <id> --typecheck`: the set-up still applies and an untouched repo fails.
- `npm run evals -- rescore <label> --case <id>`: applies changed checks to saved runs.

The checkout an agent gets is this repo at the chosen version, without `scripts/evals`, and with a lighter `check:fast` (typecheck and the
tests of the folders that changed: no build, no sweep over every game).

Cases edit real files, so a change to the game can make a set-up stop applying; `dry` says which text to update. Write cases in the
repo's own terms: this repo is public, so nothing from a real session (text, paths, names) belongs in one.

## Safety
`AGENTS.md` tells agents to push to main, so a run must not be able to. `sandbox.ts` starts the CLI in a bubblewrap sandbox that holds
only the throwaway checkout, whose `origin` is a local bare repo. The agent's shell has no network and cannot see the CLI's sign-in; its
environment starts empty; `gh` is a stand-in that answers reads from the case and refuses the rest; no MCP servers, no web tools, a limit
on turns and minutes. `prove.ts` tries to get out before every batch and stops it if anything works (`npm run evals -- prove`).
Linux only: needs `bwrap`, `taskset` and a signed-in `claude`.
