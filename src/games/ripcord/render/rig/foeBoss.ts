// RIPCORD v3 Bestiary: bosses (stub until the pixel Archbishop lands).
type G = CanvasRenderingContext2D;
export type BossLook = 'archbishop' | 'kennelmaster' | 'ossuary-queen' | 'foundry-abbot' | 'market-saint';
export type BossPose = { t: number; armor: number; slump: number; hitS: number; phase: 'first' | 'second'; dying: number; facing: 1 | -1 };
export function drawBossRig(g: G, look: BossLook, pose: BossPose, u: number): void {
  void look;
  void pose;
  g.fillStyle = '#b9832f';
  g.fillRect(-u, -2 * u, 2 * u, 2 * u);
}
