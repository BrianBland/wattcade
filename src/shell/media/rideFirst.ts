// Imported songs that wait to be analysed go on waiting while a ride is on, so the game has the processor to itself.
let riding = false, goOn = () => {};
export const songsWait = () => riding;
/** What carries on with the songs that waited. */
export function whenRideEnds(fn: () => void) { goOn = fn; }
/** A ride begins. Returns what ends it. */
export function holdSongs(): () => void { riding = true; return () => { riding = false; goOn(); }; }
