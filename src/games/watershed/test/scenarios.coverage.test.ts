import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { scenarios } from '../scenarios';

it('every watershed scenario has a vitest case (CI runs scenarios only through vitest)', () => {
  const files = readdirSync(__dirname).filter((f) => /^scenarios\..*\.test\.ts$/.test(f) && !f.includes('coverage'));
  const ran = files.flatMap((f) => [...readFileSync(join(__dirname, f), 'utf8').matchAll(/watershedScenarios\(([^)]*)\)/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])));
  expect(ran.sort()).toEqual(scenarios.map((s) => s.name).sort());
});
