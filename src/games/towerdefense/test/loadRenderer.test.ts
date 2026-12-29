import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../render/renderer', () => ({ TdRenderer: class {} }));
beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

it('fails to load when its battlefield is lost, instead of opening without it', async () => {
  // what a browser throws when it can't fetch a module, thrown while the battlefield's own modules load
  vi.stubGlobal('OffscreenCanvas', class { constructor() { throw new TypeError('Failed to fetch dynamically imported module'); } });
  const { module } = await import('../index');
  await expect(module.loadRenderer()).rejects.toThrow('Failed to fetch');
});
it('leaves other trouble with the battlefield (here: no canvas at all) to the renderer, which says what is wrong', async () => {
  const { module } = await import('../index');
  await expect(module.loadRenderer()).resolves.toBeDefined();
});
