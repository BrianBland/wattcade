const loads = new Map<string, Promise<unknown>>();
/** Loads a game's web font once (browser only). Settles when it is usable or has failed; canvas text falls back until then. */
export function loadFace(family: string, url: string, style: FontFaceDescriptors): Promise<unknown> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return Promise.resolve();
  const key = `${family} ${style.weight}`; // not the url: two games use one file under their own family names
  let p = loads.get(key);
  if (!p) loads.set(key, (p = new FontFace(family, `url(${url})`, style).load().then((f) => document.fonts.add(f)).catch(() => undefined)));
  return p;
}
