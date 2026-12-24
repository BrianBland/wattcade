import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// CI runs headless game scenarios only through vitest (`npm run sim:all` is a local tool), so every game with a
// scenarios.ts must hand it to scenarioTests (which also checks the achievements a ride must earn) under test/.
it('every game scenarios.ts is run by a vitest test', () => {
  const root = join(__dirname);
  const missing: string[] = [];
  for (const id of readdirSync(root)) {
    if (!existsSync(join(root, id, 'scenarios.ts'))) continue;
    const dir = join(root, id, 'test');
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(join(dir, f), 'utf8')) : [];
    if (!files.some((s) => /from '\.\.\/scenarios'/.test(s) && /\bscenarioTests\(/.test(s))) missing.push(id);
  }
  expect(missing).toEqual([]);
});
