// Scatter hash for drawing only: Math.sin differs a little between engines, so sims use core/rng's hash01.
export const sinHash = (i: number, j = 0, k = 0): number => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };
