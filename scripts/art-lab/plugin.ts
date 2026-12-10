// Vite dev-server middleware for the Art Lab (dev only, never in a build): reads/appends study feedback logs and
// pushes an `art-lab:feedback` HMR event whenever a log changes (a phone note, a desktop verdict, an agent reply
// from the CLI), so every open viewer updates live.
import type { Plugin } from 'vite';
import { appendEntry, readLog, STUDIES, summary, validId } from './store';

export function artLabPlugin(): Plugin {
  let root = process.cwd();
  return {
    name: 'wattcade-art-lab',
    apply: 'serve',
    configResolved(c) { root = c.root; },
    configureServer(server) {
      const json = (res: import('node:http').ServerResponse, code: number, body: unknown) => {
        res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body));
      };
      server.middlewares.use('/__art-lab', (req, res) => {
        const url = new URL(req.url ?? '/', 'http://x');
        try {
          if (req.method === 'GET' && url.pathname === '/studies') return json(res, 200, summary(root));
          if (req.method === 'GET' && url.pathname === '/feedback') {
            const id = url.searchParams.get('study') ?? '';
            return validId(id) ? json(res, 200, readLog(root, id)) : json(res, 400, { error: 'bad study' });
          }
          if (req.method === 'POST' && url.pathname === '/feedback') {
            let body = '';
            req.on('data', (c: Buffer) => { body += c; if (body.length > 256_000) req.destroy(); });
            req.on('end', () => {
              try {
                const { study, entry } = JSON.parse(body);
                json(res, 200, appendEntry(root, String(study), entry));
              } catch (e) { json(res, 400, { error: String((e as Error).message) }); }
            });
            return;
          }
          json(res, 404, { error: 'not found' });
        } catch (e) { json(res, 500, { error: String((e as Error).message) }); }
      });
      const onFile = (file: string) => {
        const m = file.replaceAll('\\', '/').match(new RegExp(`${STUDIES}/([^/]+/[^/]+)/feedback\\.jsonl$`));
        if (m) server.ws.send({ type: 'custom', event: 'art-lab:feedback', data: { study: m[1] } });
      };
      server.watcher.on('change', onFile);
      server.watcher.on('add', onFile);
    },
  };
}
