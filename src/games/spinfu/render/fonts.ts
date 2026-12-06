// Self-hosted condensed italic arcade display font (Barlow Condensed ExtraBold Italic, SIL OFL).
import displayUrl from './fonts/barlow-condensed-latin-800-italic.woff2?url';

let loading: Promise<unknown> | null = null;

export function loadSpinFuFonts(): Promise<unknown> {
  if (loading || typeof FontFace === 'undefined' || typeof document === 'undefined') {
    return loading ?? Promise.resolve();
  }
  const face = new FontFace('SF Display', `url(${displayUrl})`, {
    weight: '800',
    style: 'italic',
  });
  loading = face
    .load()
    .then((loaded) => {
      document.fonts.add(loaded);
    })
    .catch(() => undefined);
  return loading;
}

export function sfFont(px: number): string {
  return `italic 800 ${Math.round(px)}px "SF Display", "Impact", "Arial Narrow", sans-serif`;
}
