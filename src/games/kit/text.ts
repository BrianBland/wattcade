// Fitting text on a canvas. `measure` gives a text's width in the unit of maxW (px, font cells).
type Measure = (text: string) => number;
/** Greedy word wrap; a word wider than maxW keeps a line of its own. */
export function wrapText(text: string, maxW: number, measure: Measure): string[] {
  const out: string[] = []; let line = '';
  for (const w of text.split(' ')) {
    const t = line ? `${line} ${w}` : w;
    if (line && measure(t) > maxW) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}
/** Shorten with an ellipsis until it fits maxW; `more` adds the mark even when it fits. Empty if even the mark does not. */
export function ellipsize(text: string, maxW: number, measure: Measure, more = false): string {
  if (!more && measure(text) <= maxW) return text;
  if (measure('…') > maxW) return '';
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measure(text.slice(0, mid).trimEnd() + '…') <= maxW) lo = mid; else hi = mid - 1;
  }
  return text.slice(0, lo).trimEnd() + '…';
}
