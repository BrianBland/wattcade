import { describe, expect, it } from 'vitest';
import { fogRangeForDistance } from './threeFx';

describe('games/kit/threeFx', () => {
  it('fogRangeForDistance() shifts linear fog outward by camera pullback while keeping span intact', () => {
    const land = fogRangeForDistance(380, 1150, 145, 145);
    const port = fogRangeForDistance(380, 1150, 145, 200);
    expect(land).toEqual({ near: 380, far: 1150 });
    expect(port).toEqual({ near: 435, far: 1205 });
    expect(port.near - 200).toBe(land.near - 145);
    expect(port.far - port.near).toBe(land.far - land.near);
  });
});
