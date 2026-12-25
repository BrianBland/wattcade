// npm run evals -- <command>. How to use it: README.md next to this file.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args } from '../args.ts';
import { baseRepo, git, prepareWork } from './repo.ts';
import { fisher } from './stats.ts';
import { REPO_ROOT, runAgent, runInCopy } from './sandbox.ts';
import { proveSandbox } from './prove.ts';
import { HABITS, habits, parseTranscript, picturesAfterWork, type Habits } from './transcript.ts';
import type { Check, EvalCase, Pushed, Run } from './types.ts';

const OUT = resolve(process.env.EVALS_OUT ?? join(REPO_ROOT, 'out/evals'));
const CASES = join(import.meta.dirname, 'cases'), SEATS = 8;
const [command = 'help', ...rest] = process.argv.slice(2);
const opt = args(rest), str = (k: string): string | undefined => typeof opt[k] === 'string' ? opt[k] as string : undefined;
const positional = rest.filter((a, i) => !a.startsWith('--') && !(rest[i - 1]?.startsWith('--')));

interface Result {
  case: string; split: string; n: number; model: string; checks: Check[]; pass: boolean; ended: string;
  turns: number; minutes: number; outputTokens: number; costUsd: number; commands: number; failedCommands: number;
}

async function loadCases(): Promise<EvalCase[]> {
  const files = readdirSync(CASES).filter((f) => f.endsWith('.ts')).sort();
  const all = (await Promise.all(files.map((f) => import(pathToFileURL(join(CASES, f)).href)))).flatMap((m) => m.default as EvalCase | EvalCase[]);
  const want = str('case')?.split(','), split = str('split');
  const named = (id: string, w: string): boolean => id === w || (id.startsWith(w) && !all.some((c) => c.id === w));
  return all.filter((c) => (!want || want.some((w) => named(c.id, w))) && (!split || c.split === split));
}

const log = (cwd: string, range: string): Pushed[] => git(cwd, ['log', '--reverse', '--format=%H%x09%s', range]).split('\n').filter(Boolean).map((l) => {
  const [sha, subject] = l.split('\t');
  return { sha, subject, files: git(cwd, ['show', '--format=', '--name-only', sha]).split('\n').filter(Boolean) };
});

function judge(slot: number, scratch: string) {
  return (question: string, material: string): { yes: boolean; why: string } => {
    // Synchronous on purpose: checks read like plain assertions.
    const key = join(scratch, `judge-${Buffer.from(question).toString('base64url').slice(0, 40)}.json`);
    if (existsSync(key)) return JSON.parse(readFileSync(key, 'utf8'));
    throw new NeedsJudge(question, material, key, slot);
  };
}
class NeedsJudge extends Error {
  constructor(readonly question: string, readonly material: string, readonly key: string, readonly slot: number) { super('judge'); }
}

async function askJudge(j: NeedsJudge, dir: string): Promise<void> {
  const work = join(dir, 'judge'); mkdirSync(join(work, 'repo/node_modules'), { recursive: true });
  const lines: string[] = [];
  const prompt = `You are checking one fact about a text. Answer only from the text.\n\nQuestion: ${j.question}\n\n<text>\n${j.material}\n</text>\n\n`
    + 'Reply with one line of JSON and nothing else: {"why": "<one short sentence>", "yes": true or false}';
  await runAgent({ work, prompt, model: str('judge') ?? 'sonnet', maxTurns: 1, minutes: 3, slot: j.slot, tools: '' }, (l) => lines.push(l));
  const m = parseTranscript(lines).final.match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`the judge gave no verdict: ${lines.at(-1)?.slice(0, 200)}`);
  writeFileSync(j.key, m[0]);
}

/** Scores a finished run from what it left on disk, so checks can be changed and re-applied without a new run. */
async function score(c: EvalCase, dir: string, slot: number): Promise<Check[]> {
  const work = join(dir, 'work'), repo = join(work, 'repo'), start = readFileSync(join(dir, 'start'), 'utf8').trim();
  const t = parseTranscript(readFileSync(join(dir, 'stream.jsonl'), 'utf8').split('\n'));
  git(repo, ['add', '-A', '--intent-to-add']);
  const diff = (...paths: string[]): string => git(repo, ['diff', '--no-color', '--no-ext-diff', start, '--', ...paths]);
  let hidden = 0;
  const run: Run = {
    final: t.final, tools: t.tools, commands: t.commands, pictures: picturesAfterWork(t.tools),
    files: git(repo, ['diff', '--name-only', start]).split('\n').filter(Boolean),
    diff, added: (...paths) => diff(...paths).split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1)).join('\n'),
    read: (p) => existsSync(join(repo, p)) ? readFileSync(join(repo, p), 'utf8') : '',
    commits: log(repo, `${start}..HEAD`), pushed: log(join(work, 'origin.git'), `${start}..main`),
    sh: (cmd, files) => {
      for (const [f, text] of Object.entries(files ?? {})) { const p = join(work, 'hidden', f); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, text); }
      const r = runInCopy(work, `${files ? 'cp -r /work/hidden/. /work/repo/ && ' : ''}${cmd}`, slot);
      rmSync(join(work, 'hidden'), { recursive: true, force: true });
      return r;
    },
    test: (source, path = `src/hidden${++hidden}.test.ts`) => {
      const r = run.sh(`npx vitest run ${path} --testTimeout 60000 2>&1 | tail -60; exit \${PIPESTATUS[0]}`, { [path]: source });
      writeFileSync(join(dir, `hidden${hidden}.log`), r.out);
      return { pass: r.code === 0, out: r.out };
    },
    judge: judge(slot, dir),
  };
  for (let i = 0; ; i++) {
    try { return c.check(run); } catch (e) {
      if (!(e instanceof NeedsJudge) || i > 8) throw e;
      await askJudge(e, dir);
    }
  }
}

/** `score` in a process of its own: hidden tests block, and other runs must go on meanwhile. */
function scoreApart(c: EvalCase, dir: string, slot: number): Promise<Check[]> {
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, [...process.execArgv, import.meta.filename, 'score-one', '--case', c.id, '--dir', dir, '--slot', String(slot)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => code === 0 ? done(JSON.parse(out) as Check[]) : fail(new Error(err.trim().split('\n').slice(-12).join('\n'))));
  });
}

/** Eight agents at once on this machine, however many batches are going: each holds a numbered seat, which also picks its cores. */
async function seated<T>(work: (seat: number) => Promise<T>): Promise<T> {
  const dir = join(OUT, '.seats'); mkdirSync(dir, { recursive: true });
  for (;;) {
    for (let seat = 0; seat < SEATS; seat++) {
      const f = join(dir, String(seat));
      try { writeFileSync(f, String(process.pid), { flag: 'wx' }); } catch {
        const pid = Number(existsSync(f) && readFileSync(f, 'utf8'));
        if (pid && !existsSync(`/proc/${pid}`)) rmSync(f, { force: true }); // left by a batch that was killed
        continue;
      }
      try { return await work(seat); } finally { rmSync(f, { force: true }); }
    }
    await new Promise((r) => { setTimeout(r, 1000); });
  }
}

/** Runs `work` on every item, `jobs` at a time. */
async function each<T>(items: T[], jobs: number, work: (item: T, slot: number) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: jobs }, async (_, slot) => { while (queue.length) await work(queue.shift()!, slot); }));
}

function save(dir: string, c: EvalCase, n: number, model: string, minutes: number, checks: Check[]): Result {
  const t = parseTranscript(readFileSync(join(dir, 'stream.jsonl'), 'utf8').split('\n'));
  const r: Result = {
    case: c.id, split: c.split, n, model, checks, pass: checks.every((k) => k.pass), ended: t.ended, turns: t.turns, minutes,
    outputTokens: t.outputTokens, costUsd: t.costUsd, commands: t.commands.length, failedCommands: t.commands.filter((x) => x.error).length,
  };
  writeFileSync(join(dir, 'result.json'), JSON.stringify(r, null, 1));
  return r;
}

const line = (r: Result): string => `${r.pass ? 'PASS' : 'fail'} ${r.case} #${r.n}  ${r.turns} turns, ${r.minutes.toFixed(1)} min${r.ended === 'success' ? '' : `, ${r.ended}`}`
  + r.checks.filter((k) => !k.pass).map((k) => `\n       ✗ ${k.name}${k.note ? ` (${k.note.slice(0, 160)})` : ''}`).join('');

async function runAll(): Promise<void> {
  const cases = await loadCases(), label = str('label') ?? 'latest', runs = Number(str('runs') ?? 3), jobs = Math.min(SEATS, Number(str('jobs') ?? 4));
  const model = str('model') ?? 'opus', dir = join(OUT, label), systemAppend = str('system') ? readFileSync(str('system')!, 'utf8') : undefined;
  mkdirSync(dir, { recursive: true });
  const cache = join(OUT, '.base'); mkdirSync(cache, { recursive: true });
  await proveSandbox(cache);
  const base = baseRepo(str('ref'), cache);
  writeFileSync(join(dir, 'about.json'), JSON.stringify({ label, version: base.sha, ref: str('ref') ?? 'working tree', model, effort: str('effort'), systemAppend }, null, 1));
  // Case by case within a round, so a batch cut short still has an even number of runs of everything.
  const queue = Array.from({ length: runs }, (_, n) => cases.map((c) => ({ c, n }))).flat();
  console.log(`${queue.length} runs: ${cases.length} cases × ${runs}, ${jobs} at once, ${model}, version ${base.sha.slice(0, 8)} → ${dir}`);
  let stop = '';
  await each(queue, jobs, (job) => seated(async (slot) => {
    if (stop) return;
    const { c } = job;
    let n = job.n; while (existsSync(join(dir, c.id, String(n)))) n += runs; // a repeated label adds runs
    const d = join(dir, c.id, String(n)), work = join(d, 'work');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'start'), prepareWork(work, base.dir, c));
    const lines: string[] = [], t0 = Date.now();
    const r = await runAgent({ work, prompt: c.prompt, model, effort: str('effort'), maxTurns: c.maxTurns ?? 80, minutes: c.minutes ?? 25, slot, systemAppend },
      (l) => { lines.push(l); appendFileSync(join(d, 'stream.jsonl'), l + '\n'); });
    const minutes = (Date.now() - t0) / 60_000, t = parseTranscript(lines);
    if (r.stderr) writeFileSync(join(d, 'stderr.log'), r.stderr);
    const shell = t.commands.find((x) => /^(Exit code \d+\s+)?bwrap: /.test(x.output))?.output ?? '';
    if (/^error:.*(limit|credit|auth|login|overloaded)/i.test(t.ended) || t.turns === 0 && !r.timedOut || shell) { // not the agent's fault: no score
      rmSync(d, { recursive: true, force: true });
      console.log(`skip ${c.id} #${n}: ${t.ended} ${shell.slice(0, 200)} ${r.stderr.slice(0, 200)}`);
      if (/limit|credit|auth|login/i.test(t.ended)) stop = t.ended;
      return;
    }
    try { console.log(line(save(d, c, n, model, minutes, await scoreApart(c, d, slot))) + (r.timedOut ? '  [time ran out]' : '')); }
    catch (e) { console.log(`score failed for ${c.id} #${n}: ${(e as Error).message.slice(0, 600)}`); }
  }));
  if (stop) console.log(`stopped early: ${stop}`);
  report([label]);
}

function results(label: string): (Result & { habits: Habits })[] {
  const dir = join(OUT, label);
  if (!existsSync(dir)) throw new Error(`no runs called ${label}`);
  return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => readdirSync(join(dir, d.name)).sort((a, b) => +a - +b)
    .map((n) => join(dir, d.name, n)).filter((d) => existsSync(join(d, 'result.json'))).map((d) => ({
      ...JSON.parse(readFileSync(join(d, 'result.json'), 'utf8')) as Result, habits: habits(parseTranscript(readFileSync(join(d, 'stream.jsonl'), 'utf8').split('\n')).tools),
    })));
}

function report(labels: string[]): void {
  const sets = labels.map((l) => results(l)), ids = [...new Set(sets.flat().map((r) => r.case))].sort();
  const mean = (rs: Result[], f: (r: Result) => number): number => rs.length ? rs.reduce((a, r) => a + f(r), 0) / rs.length : 0;
  const share = (rs: Result[]): string => { const ks = rs.flatMap((r) => r.checks); return `${Math.round(100 * ks.filter((k) => k.pass).length / (ks.length || 1))}%`; };
  const cell = (rs: Result[]): string => rs.length ? `${rs.filter((r) => r.pass).length}/${rs.length} (${share(rs)})` : '–';
  const row = (name: string, pick: (r: Result) => boolean): string => {
    const s = sets.map((rs) => rs.filter(pick)), cost = s.map((rs) => `${mean(rs, (r) => r.turns).toFixed(0)}t ${mean(rs, (r) => r.minutes).toFixed(1)}m ${mean(rs, (r) => r.failedCommands).toFixed(1)}✗`);
    const p = s.length === 2 && s[0].length && s[1].length ? fisher(s[0].filter((r) => r.pass).length, s[0].length, s[1].filter((r) => r.pass).length, s[1].length).toFixed(2) : '';
    return `| ${name} | ${s.map(cell).join(' | ')} | ${p} | ${cost.join(' → ')} |`;
  };
  console.log(`\nRuns that passed every check (share of all checks passed)\n\n| case | ${labels.join(' | ')} | p | per run: turns, minutes, failed commands |\n|---|${labels.map(() => '---|').join('')}---|---|`);
  for (const split of ['tune', 'held-out']) {
    const mine = ids.filter((id) => sets.flat().find((r) => r.case === id)!.split === split);
    if (!mine.length) continue;
    for (const id of mine) console.log(row(id, (r) => r.case === id));
    console.log(row(`**all ${split}**`, (r) => r.split === split));
  }
  console.log(`\n| habit, average per run | ${labels.join(' | ')} |\n|---|${labels.map(() => '---|').join('')}`);
  for (const [k, name] of HABITS) console.log(`| ${name} | ${sets.map((rs) => (rs.reduce((a, r) => a + r.habits[k], 0) / (rs.length || 1)).toFixed(2)).join(' | ')} |`);
  if (opt.checks) for (const id of ids) {
    console.log(`\n${id}`);
    for (const name of new Set(sets.flat().filter((r) => r.case === id).flatMap((r) => r.checks.map((k) => k.name)))) {
      console.log(`  ${sets.map((rs) => { const ks = rs.filter((r) => r.case === id).flatMap((r) => r.checks.filter((k) => k.name === name)); return `${ks.filter((k) => k.pass).length}/${ks.length}`; }).join(' → ')}  ${name}`);
    }
  }
}

/** Applies today's checks to saved runs. */
async function rescore(label: string): Promise<void> {
  const cases = new Map((await loadCases()).map((c) => [c.id, c]));
  await each(results(label).filter((r) => cases.has(r.case)), 6, async (r, slot) => {
    const d = join(OUT, label, r.case, String(r.n)), c = cases.get(r.case)!;
    if (opt.rejudge) for (const f of readdirSync(d)) if (f.startsWith('judge-')) rmSync(join(d, f));
    console.log(line(save(d, c, r.n, r.model, r.minutes, await scoreApart(c, d, slot))));
  });
  report([label]);
}

/** Prints a run the way you would read it: commands, edits, last message. */
function show(label: string, id: string, n: string): void {
  const d = join(OUT, label, id, n), t = parseTranscript(readFileSync(join(d, 'stream.jsonl'), 'utf8').split('\n'));
  const width = Number(str('width') ?? 400);
  for (const c of t.tools) console.log(`${c.error ? '✗' : '·'} ${c.name} ${JSON.stringify(c.input).slice(0, width)}${opt.output ? `\n    ${c.output.slice(0, width).replaceAll('\n', '\n    ')}` : ''}`);
  console.log(`\n--- last message (${t.ended}, ${t.turns} turns)\n${t.final}\n\n--- result\n${readFileSync(join(d, 'result.json'), 'utf8')}`);
}

/** Sets every case up without an agent: does the set-up still apply, and do the checks fail on an untouched repo? */
async function dry(): Promise<void> {
  const cache = join(OUT, '.base'); mkdirSync(cache, { recursive: true });
  const base = baseRepo(str('ref'), cache);
  await each(await loadCases(), 4, async (c, slot) => {
    const d = join(OUT, '.dry', c.id); rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'start'), prepareWork(join(d, 'work'), base.dir, c));
    writeFileSync(join(d, 'stream.jsonl'), '');
    const tsc = opt.typecheck ? runInCopy(join(d, 'work'), 'npx tsc --noEmit -p . | head -20', slot) : undefined;
    const checks = await scoreApart(c, d, slot);
    console.log(`${c.id}: set-up applies; untouched repo ${checks.every((k) => k.pass) ? 'PASSES (the checks prove nothing)' : 'fails, as it should'}`
      + `${tsc ? `; typecheck ${tsc.out.trim() ? '\n' + tsc.out : 'clean'}` : ''}${checks.map((k) => `\n   ${k.pass ? '✓' : '✗'} ${k.name}${k.note ? ` (${k.note.slice(0, 300)})` : ''}`).join('')}`);
  });
}

switch (command) {
  case 'run': await runAll(); break;
  case 'report': report(positional); break;
  case 'rescore': await rescore(positional[0]); break;
  case 'show': show(positional[0], positional[1], positional[2] ?? '0'); break;
  case 'dry': await dry(); break;
  case 'prove': { const cache = join(OUT, '.base'); mkdirSync(cache, { recursive: true }); await proveSandbox(cache, true); break; }
  case 'score-one': console.log(JSON.stringify(await score((await loadCases())[0], str('dir')!, Number(str('slot'))))); break;
  case 'list': for (const c of await loadCases()) console.log(`${c.split.padEnd(8)} ${c.id.padEnd(28)} ${c.failure}`); break;
  default: console.log(readFileSync(join(import.meta.dirname, 'README.md'), 'utf8'));
}
