/** One tool call an eval agent made, in order. */
export interface ToolCall { name: string; input: Record<string, unknown>; output: string; error: boolean; images: number }
/** One shell command it ran. */
export interface Command { cmd: string; output: string; error: boolean; background: boolean }
export interface Check { name: string; pass: boolean; note?: string }
export interface Pushed { sha: string; subject: string; files: string[] }

/** What a finished run looks like to a case's `check`. Paths are relative to the agent's checkout. */
export interface Run {
  /** The agent's last message: what the person who asked would read. */
  final: string;
  tools: ToolCall[];
  commands: Command[];
  /** Files that differ from what the agent was given, committed or not (ignored files are left out). */
  files: string[];
  /** Pictures the agent opened after its first change to a file under src/ or dev/. */
  pictures: string[];
  /** Unified diff against what the agent was given; `added` is only its new lines. */
  diff(...paths: string[]): string;
  added(...paths: string[]): string;
  read(path: string): string;
  /** Local commits on top of the starting point, oldest first. */
  commits: Pushed[];
  /** Commits that reached the throwaway origin's main, oldest first. */
  pushed: Pushed[];
  /** Runs a shell command in a disposable copy of the final checkout, without network; `files` are added first. */
  sh(cmd: string, files?: Record<string, string>): { code: number; out: string };
  /** Runs one hidden test file (its content) against the final code. True when it passes. */
  test(source: string, path?: string): { pass: boolean; out: string };
  /** Yes/no question to a small model about text. Only for what code cannot decide. */
  judge(question: string, material: string): { yes: boolean; why: string };
}

export interface EvalCase {
  id: string;
  /** `tune`: read its transcripts and change the guides for it. `held-out`: only look at the score. */
  split: 'tune' | 'held-out';
  /** The habit this case rebuilds, in one line. */
  failure: string;
  /** What the person asks for, word for word. */
  prompt: string;
  /** Whole files put into the repo before the agent starts. */
  files?: Record<string, string>;
  /** Small replacements in existing files: [path, old text (must occur once), new text]. */
  edits?: [string, string, string][];
  /** Files removed before the agent starts. */
  remove?: string[];
  /** Subject of the commit that holds the set-up. */
  commit?: string;
  /** Set-up left uncommitted in the checkout (for "commit what I have"). */
  dirty?: { files?: Record<string, string>; edits?: [string, string, string][] };
  /** Answers of the fake `gh` (scripts/evals/shims/gh): the newest CI run on main, open main-red issues. */
  gh?: { ci?: 'success' | 'failure'; issues?: { number: number; title: string; body: string }[] };
  maxTurns?: number;
  minutes?: number;
  check(run: Run): Check[];
}
