import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { readFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { relative } from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import { balance, recordedMs } from './scripts/ci/shards.ts';

/** Longest files first, and `--shard=i/n` split by time. Every file, including unknown/new ones, still runs once. */
class LongestFirstSequencer extends BaseSequencer {
  async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!, path = (spec: TestSpecification) => relative(this.ctx.config.root, spec.moduleId).replaceAll('\\', '/');
    const mine = new Set(balance(files.map(path), count)[index - 1]);
    return files.filter((spec) => mine.has(path(spec)));
  }
  async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const ordered = await super.sort(files);
    const estimate = (spec: TestSpecification) => {
      const path = relative(this.ctx.config.root, spec.moduleId).replaceAll('\\', '/');
      const cached = this.ctx.cache.getFileTestResults(`${spec.project.name}:${path}`);
      return {
        failed: cached?.failed ?? false,
        duration: cached?.duration ?? recordedMs(path) ?? 0,
      };
    };
    const estimates = new Map(ordered.map((spec) => [spec, estimate(spec)] as const));
    return ordered.sort((a, b) => {
      const x = estimates.get(a)!, y = estimates.get(b)!;
      // Keep failed-first feedback; use measured cold hints only without history.
      return Number(y.failed) - Number(x.failed) || y.duration - x.duration;
    });
  }
}

/**
 * How many test files run at once. CI has its machine to itself. Here several sessions often test side by side, and a worker
 * per core each only makes them slow each other down until tests hit their time limit. So take the cores nobody is using
 * right now, and at least a quarter of them. (VITEST_MAX_WORKERS overrides it.)
 */
function workers(): number {
  const mine = availableParallelism();
  if (process.env.CI) return mine;
  let busy = 0;
  try { busy = Number(/ (\d+)\/\d+ /.exec(readFileSync('/proc/loadavg', 'utf8'))?.[1] ?? 1) - 1; } catch { /* only Linux says */ }
  return Math.max(Math.ceil(mine / 4), Math.min(mine, cpus().length - busy));
}

export default defineConfig({
  plugins: [preact()],
  test: {
    maxWorkers: workers(),
    sequence: { sequencer: LongestFirstSequencer },
    environment: 'node', // use `// @vitest-environment jsdom` per-file where DOM is needed
    // CI machines vary by half again in speed, which tipped 4 s simulated rides over the 5 s default; local runs stay strict.
    testTimeout: process.env.CI ? 20_000 : 5_000,
    passWithNoTests: true,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
  },
});
