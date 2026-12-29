/**
 * Which song the page died over. Its name is kept (across a crash) only while it is being read in front of the rider: closing,
 * reloading or leaving the app takes it away again, so none of these counts as the song's fault.
 */
const KEY = 'wattcade.media.reading';
let now: string | null = null;
const note = (id: string | null) => { try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* no storage: nothing is remembered */ } };
const seen = () => note(document.visibilityState === 'visible' ? now : null);

/** This song is being read from now on; null = no song is. */
export function reading(id: string | null): void { now = id; if (globalThis.document) seen(); }
/** The song that was being read when the page died, if one was. */
export function diedOver(): string | null { try { const id = localStorage.getItem(KEY); if (id === now) return null; note(null); return id; } catch { return null; } } // a song this very page is reading did not end it

globalThis.document?.addEventListener('visibilitychange', seen);
globalThis.window?.addEventListener('pagehide', () => note(null));
