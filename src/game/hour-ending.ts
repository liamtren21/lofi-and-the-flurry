import type { NightWorld } from './night-world.js';
import type { HourGoal } from './hour-goal.js';
import { inHearthGlow } from '../world/forest-map.js';

/** A deliberate, cancellable departure from Old Jack. The real midnight deadline still belongs to the Director. */
export class HourEnding {
  remaining = -1;

  available(world: NightWorld, goal: HourGoal | null): boolean {
    return !!goal?.done && goal.kind !== 'beacon' && !world.pumpkins.delivering &&
      inHearthGlow(world.map, world.keeper.x, world.keeper.z, 1.5);
  }

  outside(world: NightWorld): number {
    let count = 0;
    for (const wick of world.crew.wicks) {
      if (wick.held || (wick.state !== 'taken' && wick.state !== 'lost' && !world.safeAtBell(wick))) count++;
    }
    return count;
  }

  toggle(world: NightWorld, goal: HourGoal | null): void {
    if (this.remaining >= 0) this.remaining = -1;
    else if (this.available(world, goal)) this.remaining = this.outside(world) > 0 ? 5 : 2.5;
  }

  /** Walking away or a delivery cancels the request; merely visiting home never starts it. */
  update(dt: number, world: NightWorld, goal: HourGoal | null): boolean {
    if (!this.available(world, goal)) this.remaining = -1;
    if (this.remaining < 0) return false;
    this.remaining -= dt;
    if (this.remaining > 0) return false;
    this.remaining = -1;
    return true;
  }
}
