let query: MediaQueryList | null | undefined;
let coarse = false;

/**
 * True when the device's main pointer is a finger. The media query is made once and kept current by its change
 * event, so it is cheap to ask every frame (a new MediaQueryList each time is garbage).
 */
export function coarsePointer(): boolean {
  if (query === undefined) {
    try { query = globalThis.matchMedia?.('(pointer: coarse)') ?? null; } catch { query = null; }
    if (query) {
      coarse = query.matches;
      query.addEventListener?.('change', event => { coarse = event.matches; });
    }
  }
  return coarse;
}
