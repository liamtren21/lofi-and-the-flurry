let last = 0;

/** A short buzz on phones that support vibration (Android); silently nothing elsewhere. Rate-limited. */
export function buzz(pattern: number | number[], minGapMs = 70): void {
  const now = performance.now();
  if (now - last < minGapMs) return;
  last = now;
  try { globalThis.navigator?.vibrate?.(pattern); } catch { /* Unsupported or blocked: haptics are a garnish. */ }
}
