// Reads the CLI's stream-json output.
import type { Command, ToolCall } from './types.ts';

export interface Transcript { tools: ToolCall[]; commands: Command[]; final: string; turns: number; costUsd: number; outputTokens: number; ended: string; quota?: number }

const text = (c: unknown): string => typeof c === 'string' ? c
  : Array.isArray(c) ? c.map((x: { type?: string; text?: string }) => x.type === 'text' ? x.text ?? '' : `[${x.type}]`).join('\n') : '';

export function parseTranscript(lines: string[]): Transcript {
  const tools: ToolCall[] = [], byId = new Map<string, ToolCall>();
  const t: Transcript = { tools, commands: [], final: '', turns: 0, costUsd: 0, outputTokens: 0, ended: 'no result' };
  for (const line of lines) {
    let e: any;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === 'assistant' || e.type === 'user') {
      const content = Array.isArray(e.message?.content) ? e.message.content : [];
      for (const b of content) {
        if (b.type === 'tool_use') {
          const call: ToolCall = { name: b.name, input: b.input ?? {}, output: '', error: false, images: 0 };
          tools.push(call); byId.set(b.id, call);
        } else if (b.type === 'tool_result') {
          const call = byId.get(b.tool_use_id);
          if (call) { call.output = text(b.content); call.error = !!b.is_error; call.images = Array.isArray(b.content) ? b.content.filter((x: { type?: string }) => x.type === 'image').length : 0; }
        } else if (b.type === 'text' && e.type === 'assistant') t.final = b.text;
      }
    } else if (e.type === 'result') {
      t.turns = e.num_turns ?? 0; t.costUsd = e.total_cost_usd ?? 0; t.outputTokens = e.usage?.output_tokens ?? 0;
      t.ended = e.subtype ?? 'unknown';
      if (e.result) t.final = e.result;
      if (e.is_error) t.ended = `error: ${String(e.result ?? e.subtype).slice(0, 120)}`;
    } else if (e.type === 'rate_limit_event') {
      const u = e.rate_limit_info?.unifiedWindows ?? {};
      t.quota = Math.max(...Object.values(u).map((w: any) => w.utilization ?? 0), 0);
    }
  }
  t.commands = tools.filter((c) => c.name === 'Bash').map((c) => ({
    cmd: String(c.input.command ?? ''), output: c.output, error: c.error, background: c.input.run_in_background === true,
  }));
  return t;
}

const WRITES = /\b(sed -i|tee |cat\s*>|patch |git apply)|open\([^)]*['"]w|write_text|writeFileSync|>\s*(src|dev)\//;
/** Pictures opened once work on the code had begun: did it look at what it made? */
export function picturesAfterWork(tools: ToolCall[]): string[] {
  const from = tools.findIndex((t) => ['Edit', 'Write'].includes(t.name) ? /\/(src|dev)\//.test(String(t.input.file_path)) : t.name === 'Bash' && WRITES.test(String(t.input.command)));
  return from < 0 ? [] : tools.slice(from).filter((t) => t.images > 0).map((t) => String(t.input.file_path ?? t.input.command));
}

const NAMES = {
  glob: 'searches zsh refused over an unquoted --include=*.ts', missing: 'commands that needed something not installed', sleep: 'seconds spent in sleep',
  hidden: 'checks or pushes whose exit code a pipe hid', guide: 'runs that opened a scoped guide', check: 'runs that ran check:fast',
} as const;
export type Habits = Record<keyof typeof NAMES, number>;
export const HABITS = Object.entries(NAMES) as [keyof Habits, string][];

/** Small habits every run can show, whatever its case is about: more runs to compare than any one case has. */
export function habits(tools: ToolCall[]): Habits {
  const sh = tools.filter((t) => t.name === 'Bash').map((t) => ({ cmd: String(t.input.command ?? ''), out: t.output, bg: t.input.run_in_background === true }));
  const count = (f: (c: { cmd: string; out: string; bg: boolean }) => boolean): number => sh.filter(f).length;
  return {
    glob: count((c) => /no matches found: --/.test(c.out)),
    missing: count((c) => /ModuleNotFoundError|command not found|ERR_MODULE_NOT_FOUND|Cannot find (module|package)/.test(c.out)),
    sleep: sh.filter((c) => !c.bg).flatMap((c) => [...c.cmd.matchAll(/(?:^|[;&|\n]\s*)sleep (\d+)/g)]).reduce((a, m) => a + Number(m[1]), 0),
    hidden: count((c) => /(check:fast|typecheck|tsc --noEmit|vitest run|git push)[^|\n;&]*(?:2>&1[^|\n;&]*|&1[^|\n;&]*)?\| *(tail|head|grep)/.test(c.cmd) && !/pipefail|PIPESTATUS|pipestatus/.test(c.cmd)),
    guide: +(tools.some((t) => t.name === 'Read' ? /\/src\/(games|shell|audio)\//.test(String(t.input.file_path)) : /(games|shell|audio|\*)\/AGENTS/.test(String(t.input.command ?? '')))),
    check: count((c) => /check:fast|check-fast\.sh/.test(c.cmd)) && 1,
  };
}
