// Self-hosted condensed italic arcade display font (Barlow Condensed ExtraBold Italic, SIL OFL).
import { loadFace } from '../../kit/fonts';
import displayUrl from '../../kit/fonts/barlow-condensed-latin-800-italic.woff2?url';

export const loadSpinFuFonts = () => loadFace('SF Display', displayUrl, { weight: '800', style: 'italic' });

export function sfFont(px: number): string {
  return `italic 800 ${Math.round(px)}px "SF Display", "Impact", "Arial Narrow", sans-serif`;
}
