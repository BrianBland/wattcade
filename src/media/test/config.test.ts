// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mediaServerConfig, saveMediaServerConfig } from '../online/config';

const config = { enabled: true, url: 'https://media.example.com', token: 'test-token', bufferS: 240 };
beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

it('restores every setting after the browser session ends', () => {
  saveMediaServerConfig(config);
  expect(mediaServerConfig()).toEqual(config);
});

it('does not silently report a successful save when persistent storage fails', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage full'); });
  expect(() => saveMediaServerConfig(config)).toThrow('Storage full');
});
