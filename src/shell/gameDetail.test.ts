import { describe, expect, it } from 'vitest';
import type { GameModule } from '../contracts';
import { detailCanvasSize, detailPanelHeight, gameDetail } from './gameDetail';

describe('gameDetail', () => {
  it('finds a well-formed detail page and ignores the rest', () => {
    const detail = { label: 'Wall', load: async () => ({ draw: () => undefined }) };
    expect(gameDetail({ id: 'x', detail } as unknown as GameModule)).toBe(detail);
    expect(gameDetail({ id: 'x' } as GameModule)).toBeNull();
    expect(gameDetail({ id: 'x', detail: { label: 'No loader' } } as unknown as GameModule)).toBeNull();
    expect(gameDetail(undefined)).toBeNull();
  });
  it('sizes the canvas backing store at DPR 1–2', () => {
    expect(detailCanvasSize(400, 300, 3)).toEqual({ w: 800, h: 600, scale: 2 });
    expect(detailCanvasSize(400, 300, 1)).toEqual({ w: 400, h: 300, scale: 1 });
    expect(detailCanvasSize(0, 0, Number.NaN)).toEqual({ w: 1, h: 1, scale: 1 });
  });
  it('sizes the Summary panel: tall on a phone, under half the width on a tablet, 320–520 px', () => {
    expect(detailPanelHeight(370)).toBeGreaterThan(370);
    expect(detailPanelHeight(1100)).toBe(484);
    expect(detailPanelHeight(2400)).toBe(520);
    expect(detailPanelHeight(100)).toBe(320);
    expect(detailPanelHeight(Number.NaN)).toBeGreaterThanOrEqual(320);
  });
});
