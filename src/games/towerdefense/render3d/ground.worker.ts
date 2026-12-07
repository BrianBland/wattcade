import type { TdLevel } from '../sim/level';
import { setInset, useLevel } from './env';
import { bakeGroundPixels } from './terrain';

self.onmessage = ({ data }: MessageEvent<{ level: TdLevel; inset: number }>) => {
  try {
    setInset(data.inset); useLevel(data.level);
    const p = bakeGroundPixels();
    const transfer = [p.heights.buffer, p.color.data.buffer, p.bump.data.buffer];
    if (p.glow) transfer.push(p.glow.data.buffer);
    self.postMessage(p, { transfer });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
