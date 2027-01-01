/**
 * People who ask their OS for less motion get a gentler shake and no screen flash. A live binding: it follows the
 * setting if it changes while the game runs (readers see the new value on their next read).
 */
export let reducedMotion = false;
try {
  const query = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  if (query) {
    reducedMotion = query.matches;
    query.addEventListener?.('change', event => { reducedMotion = event.matches; });
  }
} catch { /* No media queries here (a probe): full motion. */ }
