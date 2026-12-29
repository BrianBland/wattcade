import { expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractRange, search, searchPlugin, type RunExtractor } from './service';

const file = 'wattcade/yt_dlp_plugins/extractor/no_covers.py';
/** The arguments yt-dlp is started with. */
async function args(job: (run: RunExtractor) => Promise<unknown>): Promise<string[]> {
  let got: string[] = [];
  await job(async (a) => { got = a; return '{"entries":[]}'; }).catch(() => {});
  return got;
}

it('a SoundCloud search leaves the covers out, with our own plugin and no other', async () => {
  const a = await args((run) => search('soundcloud', 'song', run)), at = a.indexOf('--plugin-dirs');
  expect(a.filter((x) => x === '--plugin-dirs')).toHaveLength(1);
  expect(a.indexOf('--no-plugin-dirs')).toBeGreaterThan(-1); expect(a.indexOf('--no-plugin-dirs')).toBeLessThan(at); // "forget every other folder" comes first
  expect(a.slice(-2)).toEqual(['--', 'scsearch10:song']);
  expect(() => execFileSync('test', ['-f', join(a[at + 1], file)])).not.toThrow();
});
it('nothing else yt-dlp does sees the plugin: YouTube searches, pasted links, pieces', async () => {
  for (const job of [(run: RunExtractor) => search('youtube', 'song', run), (run: RunExtractor) => search('soundcloud', 'https://soundcloud.com/a/b', run),
    (run: RunExtractor) => extractRange('https://soundcloud.com/a/b', 0, 32, run)]) {
    const a = await args(job); expect(a).toContain('--no-plugin-dirs'); expect(a).not.toContain('--plugin-dirs');
  }
});
it('does without when the folder is missing: yt-dlp would refuse to start', () => {
  expect(searchPlugin()).toHaveLength(2); expect(searchPlugin('/nowhere/yt-dlp')).toEqual([]);
});

const python = (() => { try { execFileSync('python3', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
it.skipIf(!python)('the plugin answers for the covers itself (with a stand-in for yt-dlp)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'no-covers-'));
  try {
    mkdirSync(join(dir, 'yt_dlp/extractor'), { recursive: true });
    for (const f of ['yt_dlp/__init__.py', 'yt_dlp/extractor/__init__.py']) writeFileSync(join(dir, f), '');
    writeFileSync(join(dir, 'yt_dlp/extractor/soundcloud.py'), `class SoundcloudSearchIE:
    def __init_subclass__(cls, *, plugin_name): cls.plugin = plugin_name
    def _extract_thumbnails(self, info): raise Exception('asked SoundCloud for a cover')
    def search(self): return [{'title': t, 'thumbnails': self._extract_thumbnails({})} for t in 'ab']
`);
    const out = execFileSync('python3', ['-B', '-c', `import runpy, sys; print(runpy.run_path(sys.argv[1])['SearchNoCoversIE']().search())`, join(searchPlugin()[1], file)], { env: { ...process.env, PYTHONPATH: dir } });
    expect(String(out).trim()).toBe("[{'title': 'a', 'thumbnails': None}, {'title': 'b', 'thumbnails': None}]");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
