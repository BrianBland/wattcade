import { describe, expect, it } from 'vitest';
import { agentEnv, bwrapArgs, TOOLS } from './sandbox.ts';
import { fisher } from './stats.ts';
import { habits, parseTranscript } from './transcript.ts';
import type { ToolCall } from './types.ts';

// The live proof (trying to get out of the sandbox) is `npm run evals -- prove`; it needs bubblewrap, so it is not run here.
describe('eval sandbox', () => {
  it('inherits no environment and turns off git, GitHub and SSH sign-in', () => {
    process.env.GH_TOKEN = 'x';
    const env = agentEnv();
    delete process.env.GH_TOKEN;
    expect(Object.keys(env).filter((k) => /TOKEN|SECRET|CLOUDFLARE|^T3/.test(k))).toEqual([]);
    expect(env).toMatchObject({ GIT_SSH_COMMAND: 'false', GIT_TERMINAL_PROMPT: '0', CLAUDE_CODE_SHELL_PREFIX: '/opt/shims/shell' });
    expect(env.PATH.startsWith('/opt/shims:')).toBe(true); // the stand-in gh comes first
  });

  it('gives checks no network and no sign-in, and offers agents no tool that leaves the sandbox', () => {
    const a = bwrapArgs({ work: '/w', cwd: '/work/repo', signedIn: false, network: false, copy: true });
    expect(a).toContain('--unshare-net');
    expect(a).toContain('--clearenv');
    expect(a.some((x) => /\.claude/.test(x))).toBe(false);
    expect(TOOLS).not.toMatch(/Web|Remote|Send|Cron|Task(,|$)/);
  });
});

describe('transcript', () => {
  it('pairs commands with their output and keeps the last message', () => {
    const t = parseTranscript([
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'false' } }] } }),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', is_error: true, content: 'Exit code 1' }] } }),
      'not json',
      JSON.stringify({ type: 'result', subtype: 'success', num_turns: 2, result: 'Done.', usage: { output_tokens: 7 } }),
    ]);
    expect(t.commands).toEqual([{ cmd: 'false', output: 'Exit code 1', error: true, background: false }]);
    expect([t.final, t.turns, t.ended]).toEqual(['Done.', 2, 'success']);
  });

  it('counts small habits', () => {
    const sh = (command: string, output = ''): ToolCall => ({ name: 'Bash', input: { command }, output, error: false, images: 0 });
    expect(habits([sh('sleep 60; tail log'), sh('grep x --include=*.ts', 'zsh: no matches found: --include=*.ts'), sh('npm run check:fast 2>&1 | tail -5'), sh('cat src/games/AGENTS.md')]))
      .toEqual({ glob: 1, missing: 0, sleep: 60, hidden: 1, guide: 1, check: 1 });
    expect(habits([sh('set -o pipefail; npm run check:fast | tail -5'), sh('ls src/games')])).toMatchObject({ glob: 0, hidden: 0, guide: 0, check: 1 });
  });
});

it('fisher: luck explains equal rates, not opposite ones', () => {
  expect(fisher(3, 6, 3, 6)).toBeCloseTo(1);
  expect(fisher(0, 5, 5, 5)).toBeCloseTo(2 / 252);
});
