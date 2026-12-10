import { expect, it } from 'vitest';
// @ts-expect-error The Worker runs directly as an ES module in workerd.
import worker, { route } from './worker.mjs';

const origin = 'https://lab.example';
const reviewer = { id: 'reviewer@example.org', publish: false, service: false };

it.each(['/', '/__art-lab/catalog', '/__art-lab/source', '/review/game/test/rev/model.glb'])(
  'requires a verified Access assertion before serving %s', async path => {
    const req = new Request(origin + path, { headers: { 'Cf-Access-Authenticated-User-Email': reviewer.id } });
    expect((await worker.fetch(req, {})).status).toBe(403);
  }
);

it.each(['publish', 'import', 'blob/test'])('restricts %s to publishers', async path => {
  const req = new Request(origin + '/__art-lab/' + path, { method: path.startsWith('blob') ? 'PUT' : 'POST' });
  expect((await route(req, {}, reviewer)).status).toBe(403);
});

it('rejects writes initiated by another origin', async () => {
  const req = new Request(origin + '/__art-lab/feedback', { method: 'POST', headers: { Origin: 'https://elsewhere.example' } });
  expect((await route(req, {}, reviewer)).status).toBe(403);
});
