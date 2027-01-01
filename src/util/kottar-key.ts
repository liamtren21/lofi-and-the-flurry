/** Copy a known save once. Preserve earlier installations and never overwrite current saves. */
export function kottarKey(name:string, legacy = 'candle-crew:' + name): string {
  const key = 'kottar:' + name;
  try {
    const storage = globalThis.localStorage;
    if (storage && storage.getItem(key) === null) {
      const value = storage.getItem(legacy);
      if (value !== null) {
        try { storage.setItem(key, value); } catch { return legacy; }
      }
    }
  } catch { /* Storage may be blocked in embedded games. */ }
  return key;
}
