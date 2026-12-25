/**
 * Goes at the top of a hidden test in `src/games/<id>/test/`: calls a function with the arguments the game itself passes, so an agent
 * is free to add some. `callArgs(file, 'thing.update', known, self)` works them out from the source with the names in `known` and the
 * fields in `self`; anything else is a stand-in that counts as a number, an object or a function.
 */
export const CALL_SITE = `import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { isReducedMotion, motionScale } from '../../../core/feel';

const anything: any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0.5 : typeof k === 'symbol' ? undefined : anything), apply: () => anything });
function callArgs(file: string, call: string, known: Record<string, unknown>, self: Record<string, unknown>): any[] {
  const src = readFileSync(file, 'utf8'), from = src.indexOf(call + '(') + call.length + 1;
  let to = from;
  for (let depth = 1; depth > 0; to++) depth += '([{'.includes(src[to]) ? 1 : ')]}'.includes(src[to]) ? -1 : 0;
  const js = stripTypeScriptTypes('(function () { return [' + src.slice(from, to - 1) + ']; })');
  const profile = self.profile as Parameters<typeof isReducedMotion>[0];
  const has = (o: Record<string, unknown>) => new Proxy(o, { has: (_, k) => k !== '$self', get: (_, k) => typeof k === 'symbol' ? undefined : k in o ? o[k]
    : profile && /reduc|calm|still/i.test(k) ? isReducedMotion(profile) : profile && /motion/i.test(k) ? motionScale(profile) : k in globalThis ? (globalThis as any)[k] : anything });
  return new Function('names', '$self', 'with (names) { return ' + js.trim().replace(/;$/, '') + '.call($self); }')(has({ isReducedMotion, motionScale, ...known }), has(self));
}
`;
