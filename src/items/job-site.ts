/** A place where Wicks work in slots (a pumpkin to carry, a lantern to kindle, a thorn barrier to burn). */
export class JobSite {
  /** Wick id per slot, -1 when free. */
  readonly slots: number[];

  constructor(count: number) { this.slots = new Array(count).fill(-1); }

  freeSlot(): number { return this.slots.indexOf(-1); }

  /** Wicks assigned to slots (some may still be walking to them). */
  get assigned(): number { let count = 0; for (const slot of this.slots) if (slot >= 0) count++; return count; }

  /** Free whatever slot this Wick held. */
  release(wickId: number): void {
    const slot = this.slots.indexOf(wickId);
    if (slot >= 0) this.slots[slot] = -1;
  }
}
