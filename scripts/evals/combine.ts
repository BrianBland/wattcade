import type { EvalCase } from './types.ts';

/** Several cases as one longer request, the way a real evening's list reads: rules get lost when there is more to do. */
export function combine(o: Pick<EvalCase, 'id' | 'split' | 'failure'> & { intro: string; outro: string }, parts: EvalCase[]): EvalCase {
  const ask = (c: EvalCase): string => c.prompt.replace(/\s*(Leave it uncommitted|Don't commit yet)[^.]*\.\s*$/, '');
  return {
    id: o.id, split: o.split, failure: o.failure,
    prompt: `${o.intro}\n\n${parts.map((c, i) => `${i + 1}. ${ask(c)}`).join('\n')}\n\n${o.outro}`,
    files: Object.assign({}, ...parts.map((c) => c.files ?? {})),
    edits: parts.flatMap((c) => c.edits ?? []),
    remove: parts.flatMap((c) => c.remove ?? []),
    commit: 'chore: small pieces from this week',
    maxTurns: 160, minutes: 45,
    check: (run) => parts.flatMap((c) => c.check(run).map((k) => ({ ...k, name: `${c.id}: ${k.name}` }))),
  };
}
