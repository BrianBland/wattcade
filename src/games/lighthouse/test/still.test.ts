import { describe, expect, it } from 'vitest';
import { LighthouseRenderer } from '../render/renderer';

// Snow and climbing rockets move by the picture, so a paused ride keeps its full rate while either is up.
describe('still while paused', () => {
  const at = (snowing: boolean, climbing: boolean) => (Object.assign(new LighthouseRenderer(), { sky: { snowing }, fx: { climbing } }) as unknown as LighthouseRenderer).still;
  it('is still in every other weather', () => { expect(at(false, false)).toBe('paused'); });
  it('is not still in snow or under rockets', () => { expect(at(true, false)).toBeUndefined(); expect(at(false, true)).toBeUndefined(); });
});
