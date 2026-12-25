/** Fisher's exact test, two-sided: how likely a gap at least this big between two pass rates is by luck alone. */
export function fisher(pass1: number, n1: number, pass2: number, n2: number): number {
  const lf = (n: number): number => { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; };
  const total = pass1 + pass2, all = n1 + n2;
  const p = (a: number): number => Math.exp(lf(n1) + lf(n2) + lf(total) + lf(all - total) - lf(all) - lf(a) - lf(n1 - a) - lf(total - a) - lf(n2 - total + a));
  let sum = 0;
  for (let a = Math.max(0, total - n2); a <= Math.min(n1, total); a++) if (p(a) <= p(pass1) * (1 + 1e-9)) sum += p(a);
  return Math.min(1, sum);
}
