// Refresh test-timings.json (how CI splits the tests over machines) from the reports of a green CI run:
//   gh run download <run id> -p 'ci-metrics-*' -D /tmp/ci && npx tsx scripts/ci/update-timings.ts /tmp/ci <run id>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, run] = process.argv.slice(2);
if (!dir || !run) { console.error('usage: update-timings.ts <folder with vitest*.json reports> <run id>'); process.exit(2); }
const MIN_MS = 500;   // shorter files cost about the same as an unknown one
const files: Record<string, number> = {};
let reports = 0;
for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /vitest[^/]*\.json$/.test(f))) {
  const report = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { success: boolean; testResults: Array<{ name: string; startTime: number; endTime: number }> };
  if (!report.success) throw new Error(`${f}: the run failed; use a green one`);
  reports++;
  for (const t of report.testResults) {
    const path = t.name.replace(/^.*?\/(?=(src|scripts)\/)/, ''), ms = Math.round(t.endTime - t.startTime);
    if (ms >= MIN_MS) files[path] = ms;
  }
}
if (!reports) throw new Error(`no vitest reports in ${dir}`);
const sorted = Object.fromEntries(Object.entries(files).sort((a, b) => b[1] - a[1]));
writeFileSync(new URL('./test-timings.json', import.meta.url), JSON.stringify({ source_run: `https://github.com/BrianBland/wattcade/actions/runs/${run}`, unit: 'milliseconds', files: sorted }, null, 2) + '\n');
console.log(`${Object.keys(sorted).length} timings from ${reports} report(s)`);
