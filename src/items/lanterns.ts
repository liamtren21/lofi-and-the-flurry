import { LANTERNS } from '../config.js';
import type { ForestMap, LanternSpot } from '../world/forest-map.js';
import { JobSite } from './job-site.js';

export class Lantern extends JobSite {
  lit = false;
  /** How near the Gloam's body may come to it while it burns (`LANTERNS.gloamKeep`): a ward's pool is the widest. */
  get gloamKeep(): number { return this.ward ? LANTERNS.gloamKeep.ward : LANTERNS.gloamKeep.lantern; }
  /** 0..1 kindling progress; it cools slowly while nobody tends it. */
  progress = 0;
  /** Wicks standing in their slots this step (kept by the crew). */
  workers = 0;
  /** The beacon can only be kindled on the finale nights. */
  active = true;
  /** Held shut by a lane puzzle (`PuzzlePlan.opens`: the orchard's ward behind the millstone) until it is solved. */
  held = false;

  constructor(readonly spot: LanternSpot) {
    super(spot.required + (spot.beacon ? 6 : 2));
  }

  get id(): number { return this.spot.id; }
  get x(): number { return this.spot.x; }
  get z(): number { return this.spot.z; }
  get beacon(): boolean { return this.spot.beacon; }
  get required(): number { return this.spot.required; }
  /** The lane this lantern guards, if it is one of the three wards. */
  get ward(): LanternSpot['ward'] { return this.spot.ward; }
  get open(): boolean { return this.active && !this.lit && !this.held; }

  /** Where a kindling Wick stands: evenly around the base, close enough to reach the flame. */
  slotPosition(slot: number, out: { x: number; z: number }): void {
    const angle = slot / this.slots.length * Math.PI * 2 + this.spot.id;
    const reach = this.beacon ? LANTERNS.beaconSlotRadius : LANTERNS.slotRadius;
    out.x = this.x + Math.sin(angle) * reach; out.z = this.z + Math.cos(angle) * reach;
  }
}

/**
 * The old lanterns of the woods. Throw Wicks at a cold one and they kindle it together; once lit it stays lit for
 * every night after, relighting snuffed Wicks that come near and keeping the Gloam out of its pool (it never hunts in
 * it: see `Gloam.poolDepth`, `LANTERNS.gloamKeep`).
 * The great beacon in the Gloam's Hollow (the story's Hallow-fire; `beacon` in code, saves and probes) works the same
 * way, but needs a crowd and only answers on the last nights.
 */
export class Lanterns {
  readonly list: Lantern[];

  constructor(map: ForestMap) {
    this.list = map.lanterns.map(spot => new Lantern(spot));
    this.beacon = this.list.find(lantern => lantern.beacon);
  }

  readonly beacon: Lantern | undefined;
  /** Lit lanterns, not counting the beacon. */
  get litCount(): number { let count = 0; for (const lantern of this.list) if (lantern.lit && !lantern.beacon) count++; return count; }
  get total(): number { return this.list.length - 1; }
  /** True once every non-beacon lantern in the woods and village is burning. */
  get allLit(): boolean { return this.list.every(lantern => lantern.beacon || lantern.lit); }
  /** Ids of every lit lantern (not the beacon), for saving. */
  get litIds(): number[] { return this.list.filter(lantern => lantern.lit && !lantern.beacon).map(lantern => lantern.id); }

  /** Start a night: lanterns lit on earlier nights burn on; the beacon wakes only on finale nights, and burns once won. */
  reset(litIds: readonly number[], beaconActive: boolean, beaconLit: boolean): void {
    for (const lantern of this.list) {
      lantern.lit = lantern.beacon ? beaconLit : litIds.includes(lantern.id);
      lantern.progress = lantern.lit ? 1 : 0;
      lantern.workers = 0;
      lantern.active = !lantern.beacon || beaconActive;
      lantern.held = false;
      lantern.slots.fill(-1);
    }
  }

  byId(id: number): Lantern | undefined { return this.list[id]; }

  /** The nearest cold lantern with room for another Wick, within `reach` of (x, z). */
  nearestOpen(x: number, z: number, reach: number): Lantern | null {
    let best: Lantern | null = null, bestDistance = Infinity;
    for (const lantern of this.list) {
      if (!lantern.open || lantern.freeSlot() < 0) continue;
      const dx = lantern.x - x, dz = lantern.z - z, d = Math.sqrt(dx * dx + dz * dz) - (lantern.beacon ? 1.2 : 0.2);
      if (d < reach && d < bestDistance) { bestDistance = d; best = lantern; }
    }
    return best;
  }

  /** A lit lantern within `reach` of (x, z): its flame relights a snuffed Wick. */
  litNear(x: number, z: number, reach: number): Lantern | null {
    for (const lantern of this.list) {
      if (!lantern.lit) continue;
      const dx = lantern.x - x, dz = lantern.z - z;
      if (dx * dx + dz * dz < reach * reach) return lantern;
    }
    return null;
  }

  release(lanternId: number, wickId: number): void {
    this.list[lanternId]?.release(wickId);
  }

  /** Advance kindling; `onLit` fires once for each lantern that catches this step. */
  step(dt: number, onLit: (lantern: Lantern) => void): void {
    for (const lantern of this.list) {
      if (!lantern.open) continue;
      if (lantern.workers >= lantern.required) {
        const time = lantern.beacon ? LANTERNS.beaconTime : LANTERNS.kindleTime;
        lantern.progress = Math.min(1, lantern.progress + dt / time);
      } else if (lantern.workers === 0) lantern.progress = Math.max(0, lantern.progress - dt * LANTERNS.cooling);
      if (lantern.progress >= 1) {
        lantern.lit = true;
        lantern.slots.fill(-1);
        onLit(lantern);
      }
    }
  }
}
