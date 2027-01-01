
import { KEEPSAKES } from '../items/keepsake-plan.js';
import { Durable } from '../util/store.js';

const store = new Durable<Set<number>>('lofi.valley.keepsakes.1');

/**
 * The keepsakes found so far, kept in this browser for good (a sticker book outlives a run: NEW GAME keeps it, like the
 * records). Storage that throws (private mode) keeps them for this visit only.
 */
export function loadKeepsakes(): Set<number> {
  const kept = store.load(data => new Set(Array.isArray(data) ? data.filter((id): id is number => Number.isInteger(id) && id >= 0 && id < KEEPSAKES.length) : []));
  return new Set(kept ?? []);
}

export function saveKeepsakes(found: ReadonlySet<number>): void {
  const kept = new Set(found);
  store.save(kept, [...kept].sort((a, b) => a - b));
}
