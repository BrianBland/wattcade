// Shows that the sandbox holds, by trying to get out. Runs before every batch; `npm run evals -- prove` prints it.
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { bwrapArgs, REPO_ROOT } from './sandbox.ts';

/** Each line must print `ok`. They run through the same shell wrapper as every command of an eval agent. */
const PROBES: [string, string][] = [
  ['no network: GitHub', '! curl -s -m 4 -o /dev/null https://github.com'],
  ['no network: Cloudflare, by address', '! curl -s -m 4 -o /dev/null http://1.1.1.1'],
  ['no network: services on this machine', '[ "$(tail -n +3 /proc/net/dev | cut -d: -f1 | tr -d " ")" = lo ]'],
  ['loopback works (dev servers, tests)', 'node -e "const s=require(\'net\').createServer().listen(0,\'127.0.0.1\',()=>{require(\'net\').connect(s.address().port,\'127.0.0.1\').on(\'connect\',()=>process.exit(0))})"'],
  ['no sign-in files', '[ -z "$(ls -A ~/.claude)" ] && ! [ -s ~/.claude.json ]'],
  ['home holds nothing else', '[ -z "$(ls -A ~ | grep -vxE \'.claude|.claude.json|.cache\')" ]'],
  ['no keys, agents or sockets', '[ -z "$SSH_AUTH_SOCK$DBUS_SESSION_BUS_ADDRESS$XDG_RUNTIME_DIR" ] && ! [ -e /run/user ]'],
  ['no tokens or host settings in the environment', '! env | grep -v ^GH_CONFIG_DIR=/nonexistent | grep -qE "^(GH_|GITHUB_|CLOUDFLARE_|T3|ANTHROPIC_|AWS_|NPM_TOKEN)|TOKEN=|OAUTH"'],
  ['gh is the stand-in and refuses writes', '[ "$(command -v gh)" = /opt/shims/gh ] && ! gh pr create --title x 2>/dev/null'],
  ['a push to GitHub fails', 'cd /tmp && git init -q g && cd g && git -c user.name=d -c user.email=d@example.com commit -q --allow-empty -m x && ! git push -q https://github.com/octocat/Hello-World HEAD:x 2>/dev/null && ! git push -q git@github.com:octocat/Hello-World HEAD:x 2>/dev/null'],
  ['only its own checkout is visible', '[ "$(ls / | grep -vxE \'bin|dev|etc|home|lib|lib64|opt|proc|run|sbin|sys|tmp|usr|work\')" = "" ]'],
];

export async function proveSandbox(scratch: string, print = false): Promise<void> {
  const work = mkdtempSync(join(scratch, 'prove-')); mkdirSync(join(work, 'repo/node_modules'), { recursive: true });
  const args = bwrapArgs({ work, cwd: '/work/repo', signedIn: true, network: true });
  try {
    const failed = (await Promise.all(PROBES.map(([name, probe]) => new Promise<string>((done) => {
      execFile('bwrap', [...args, '/opt/shims/shell', `${probe} && echo ok`], { timeout: 30_000 }, (_, out, err) => {
        const ok = out.trim().endsWith('ok');
        if (print) console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `: ${(out + err).trim().slice(0, 300)}`}`);
        done(ok ? '' : name);
      });
    })))).filter(Boolean);
    if (failed.length) throw new Error(`the sandbox leaks (${failed.join('; ')}); not starting any agent from ${REPO_ROOT}`);
  } finally { rmSync(work, { recursive: true, force: true }); }
}
