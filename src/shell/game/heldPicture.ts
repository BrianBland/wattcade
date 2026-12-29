/**
 * Hold the game's last picture on screen while a live update (src/live) builds the next renderer, as the overworld's is while
 * a game loads. By then the old renderer is gone: this is a flat copy, one canvas for each it had on screen, with its HUD.
 *
 * `draw` draws the picture once more, as a WebGL canvas can only be read in the task that drew it. What comes into `mount`
 * after this is covered by the copy. Returns what takes it away; if the picture can't be copied, nothing is held.
 *
 * The copies are in plain memory (`willReadFrequently`): on WebKit a graphics canvas costs up to ten times its own size. Except
 * under a CSS filter (Seaside's title): there the plain one is what costs, 700 MB in the first 300 ms.
 */
export function holdPicture(mount: HTMLElement, draw: () => void): () => void {
  const held = document.createElement('div');
  let copies: HTMLCanvasElement[] = [];
  const letGo = () => { for (const c of copies) c.width = c.height = 0; copies = []; held.remove(); mount.style.isolation = ''; };
  try {
    draw();
    for (const n of mount.childNodes) held.appendChild(n.cloneNode(true)); // a cloned canvas has the size, but no picture
    const from = mount.querySelectorAll('canvas'); copies = [...held.querySelectorAll('canvas')];
    copies.forEach((c, i) => { if (c.width && c.height) c.getContext('2d', { willReadFrequently: !from[i].style.filter })!.drawImage(from[i], 0, 0); });
    held.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:2147483647';
    held.setAttribute('inert', '');
    mount.style.isolation = 'isolate'; // so it covers the game's own layers, whatever their z-index, and none of the shell's
    mount.appendChild(held);
    for (const a of held.getAnimations?.({ subtree: true }) ?? []) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish(); // no entrance plays again
  } catch { letGo(); }
  return letGo;
}

/** Give back what canvases that are done with hold. Left alone, that stays until the browser gets round to it, next to all the next renderer loads. */
export function emptyCanvases(canvases: Iterable<HTMLCanvasElement>): void {
  for (const c of canvases) { const gl = c.getContext('webgl2'); c.width = c.height = 1; if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext(); } // smaller first: a lost context ignores a resize
}
