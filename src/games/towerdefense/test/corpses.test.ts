// 3D crowd pool rules: a dead alien is posed until its corpse expires, and is not handed to a new enemy meanwhile.
import { describe, expect, it } from 'vitest';
import { isFree, isPosed } from '../render3d/pool';

describe('crowd corpses', () => {
  it('a corpse keeps playing its death and is not free', () => {
    const corpse = { id: -1, diedAt: 12.5 };
    expect(isPosed(corpse)).toBe(true);
    expect(isFree(corpse)).toBe(false);
  });
  it('a living alien is posed; a released one is free and still', () => {
    expect(isPosed({ id: 7, diedAt: -1 })).toBe(true);
    expect(isFree({ id: 7, diedAt: -1 })).toBe(false);
    expect(isPosed({ id: -1, diedAt: -1 })).toBe(false);
    expect(isFree({ id: -1, diedAt: -1 })).toBe(true);
  });
});
