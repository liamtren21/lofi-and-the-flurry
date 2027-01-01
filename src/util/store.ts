/**
 * Something kept in this browser between visits (`localStorage`, as JSON under `key`), and in memory too: with no
 * usable storage (private mode, a sandboxed frame, a full quota) it lasts for this visit only, and a save that could
 * not be written is what the next load gives back.
 */
export class Durable<T> {
  private memory: T | null = null;
  private unsaved = false;

  constructor(private readonly key: string) {}

  /**
   * What is kept: the stored JSON through `parse` (which checks every field), or, when nothing is stored, it cannot be
   * read or the last save could not be written, the last value saved this visit (null if none). The caller owns
   * neither: copy what it will change.
   */
  load(parse: (data: unknown) => T): T | null {
    if (this.unsaved) return this.memory;
    try {
      const raw = globalThis.localStorage?.getItem(this.key);
      if (!raw) return this.memory;
      return parse(JSON.parse(raw));
    } catch { return this.memory; }
  }

  /** Keep `value`, stored as `json` (the value itself unless given). */
  save(value: T, json: unknown = value): void {
    this.memory = value;
    this.unsaved = true;
    try {
      const storage = globalThis.localStorage;
      if (storage) { storage.setItem(this.key, JSON.stringify(json)); this.unsaved = false; }
    } catch { /* No storage: it lasts this visit. */ }
  }
}
