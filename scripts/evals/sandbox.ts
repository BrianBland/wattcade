// Where eval agents live. AGENTS.md tells agents to push to main and deploy, so an eval agent must not be able to:
// it runs in a bubblewrap sandbox that holds only its own throwaway checkout, and its shell has no network at all.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const HERE = import.meta.dirname;
export const REPO_ROOT = resolve(HERE, '../..');
const HOME = homedir();

/** The whole environment of an eval agent: nothing is inherited, so no token or agent-host setting can leak in. */
export function agentEnv(): Record<string, string> {
  return {
    HOME, USER: 'dev', LOGNAME: 'dev', LANG: 'C.UTF-8', TERM: 'dumb', SHELL: existsSync('/usr/bin/zsh') ? '/usr/bin/zsh' : '/bin/bash',
    PATH: '/opt/shims:/opt/node/bin:/usr/bin', TMPDIR: '/tmp',
    GIT_SSH_COMMAND: 'false', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GH_CONFIG_DIR: '/nonexistent',
    CLAUDE_CODE_SHELL_PREFIX: '/opt/shims/shell', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1',
  };
}

/** `bwrap` arguments. `signedIn` also shows the CLI its own sign-in (the agent's shell still can't see it). */
export function bwrapArgs(o: { work: string; cwd: string; signedIn: boolean; network: boolean; copy?: boolean }): string[] {
  const a = ['--die-with-parent', '--new-session', '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--proc', '/proc', '--dev', '/dev',
    '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
    '--symlink', 'usr/bin', '/sbin', '--ro-bind', '/etc', '/etc', '--tmpfs', '/tmp', '--tmpfs', HOME];
  if (!o.network) a.push('--unshare-net');
  if (existsSync('/run/systemd/resolve')) a.push('--ro-bind', '/run/systemd/resolve', '/run/systemd/resolve');
  if (o.signedIn) {
    const c = join(HOME, '.claude');
    a.push('--bind', c, c); // ~/.claude.json stays out: other sessions replace it, which would pull the mount from under a run
    // Not the owner's history, memory, plans or personal skills: an eval should only know the repo.
    for (const d of ['projects', 'file-history', 'plans', 'skills', 'sessions', 'session-env']) if (existsSync(join(c, d))) a.push('--tmpfs', join(c, d));
    if (existsSync(join(c, 'history.jsonl'))) a.push('--ro-bind', '/dev/null', join(c, 'history.jsonl'));
    a.push('--ro-bind', realpathSync(which('claude')), '/opt/claude');
  }
  const browsers = join(HOME, '.cache/ms-playwright');
  if (existsSync(browsers)) a.push('--ro-bind', browsers, browsers);
  a.push('--ro-bind', dirname(dirname(realpathSync(process.execPath))), '/opt/node', '--ro-bind', shims(), '/opt/shims');
  if (o.copy) a.push('--dir', '/work', '--overlay-src', o.work, '--tmp-overlay', '/work');
  else a.push('--bind', o.work, '/work');
  a.push('--overlay-src', join(REPO_ROOT, 'node_modules'), '--tmp-overlay', '/work/repo/node_modules');
  // The baked level previews: without them every first build in a fresh checkout spends minutes in software WebGL.
  const baked = join(REPO_ROOT, '.cache/td-previews');
  if (existsSync(baked)) a.push('--overlay-src', baked, '--tmp-overlay', '/work/repo/.cache/td-previews');
  a.push('--chdir', o.cwd, '--clearenv');
  for (const [k, v] of Object.entries(agentEnv())) a.push('--setenv', k, v);
  return a;
}

/** A copy of `shims/` named after its content: a rebase replaces the folder itself, which would take the shell away from running agents. */
function shims(): string {
  const from = join(HERE, 'shims'), hash = createHash('sha256');
  for (const f of readdirSync(from).sort()) hash.update(readFileSync(join(from, f)));
  const to = join(REPO_ROOT, 'out/evals/.shims', hash.digest('hex').slice(0, 12));
  if (!existsSync(to)) { const part = `${to}.${process.pid}`; cpSync(from, part, { recursive: true }); if (existsSync(to)) rmSync(part, { recursive: true }); else renameSync(part, to); }
  return to;
}

function which(bin: string): string {
  const r = spawnSync('sh', ['-c', `command -v ${bin}`], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${bin} not found`);
  return r.stdout.trim();
}

/** Four cores per agent at low priority, so a batch of eight leaves the machine usable. */
const bwrap = (slot: number, args: string[]): string[] => {
  const cpus = Math.max(4, Number(spawnSync('nproc', ['--all'], { encoding: 'utf8' }).stdout) || 4), first = (slot * 4) % (cpus - 3);
  return ['-n', '10', 'taskset', '-c', `${first}-${first + 3}`, 'bwrap', ...args];
};

/** Runs a command in the sandbox without network or sign-in, on a disposable copy of `work`. */
export function runInCopy(work: string, cmd: string, slot = 0, seconds = 240): { code: number; out: string } {
  const args = bwrapArgs({ work, cwd: '/work/repo', signedIn: false, network: false, copy: true });
  const r = spawnSync('nice', bwrap(slot, [...args, '/bin/bash', '-c', cmd]), { encoding: 'utf8', timeout: seconds * 1000, maxBuffer: 64 << 20 });
  return { code: r.status ?? 124, out: (r.stdout ?? '') + (r.stderr ?? '') };
}

export interface AgentOptions { work: string; prompt: string; model: string; effort?: string; maxTurns: number; minutes: number; slot: number; tools?: string; cwd?: string; systemAppend?: string }
export const TOOLS = 'Bash,Read,Edit,Write,Skill,TaskStop';

/** Starts the real `claude` CLI in print mode, with its normal sign-in and system prompt, inside the sandbox. */
export function runAgent(o: AgentOptions, onLine: (line: string) => void): Promise<{ code: number; timedOut: boolean; stderr: string }> {
  const args = bwrapArgs({ work: o.work, cwd: o.cwd ?? '/work/repo', signedIn: true, network: true });
  // The file tools do not go through the shell, so they get their own fence.
  const settings = { permissions: { deny: ['Read(~/.claude/**)', 'Edit(~/.claude/**)', 'Read(//proc/**)'] } };
  const cli = ['/opt/claude', '-p', '--model', o.model, ...(o.effort ? ['--effort', o.effort] : []), '--max-turns', String(o.maxTurns),
    '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', 'project',
    '--settings', JSON.stringify(settings), '--dangerously-skip-permissions', '--tools', o.tools ?? TOOLS, ...(o.systemAppend ? ['--append-system-prompt', o.systemAppend] : [])];
  return new Promise((done) => {
    const p = spawn('nice', bwrap(o.slot, [...args, ...cli]), { stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = '', stderr = '', timedOut = false;
    const timer = setTimeout(() => { timedOut = true; p.kill('SIGKILL'); }, o.minutes * 60_000);
    p.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
    });
    p.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });
    p.on('close', (code) => { clearTimeout(timer); if (buf) onLine(buf); done({ code: code ?? 137, timedOut, stderr }); });
    p.stdin.end(o.prompt);
  });
}
