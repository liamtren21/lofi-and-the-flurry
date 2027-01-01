import { BROOD, CROWS, GLOAM } from '../config.js';
import type { NightWorld } from './night-world.js';

/** One urgent rescue, shared in meaning by the HUD and route. Deadlines use simulation time, so menus freeze them. */
export class RescueGuide {
  readonly target = { x: 0, z: 0, seconds: 0, kind: 'brood' as 'brood' | 'gloam' | 'crow' };

  update(world: NightWorld): typeof this.target | null {
    let soonest = Infinity;
    const out = this.target;
    for (const spider of world.brood.spiders) {
      if (!spider.captive?.held || spider.state !== 'drag') continue;
      const seconds = Math.max(0, BROOD.hold - spider.stateTime);
      if (seconds >= soonest) continue;
      soonest = seconds; out.x = spider.x; out.z = spider.z; out.kind = 'brood';
    }
    for (const wick of world.gloam.carried) {
      if (!wick.held) continue;
      const seconds = Math.max(0, GLOAM.carry.hold - wick.stateTime);
      if (seconds >= soonest) continue;
      soonest = seconds; out.x = world.gloam.x; out.z = world.gloam.z; out.kind = 'gloam';
    }
    for (const crow of world.crows.list) {
      if (crow.state !== 'carry' || !crow.captive?.held) continue;
      const seconds = Math.max(0, CROWS.carry.hold - crow.stateTime);
      if (seconds >= soonest) continue;
      soonest = seconds; out.x = crow.x; out.z = crow.z; out.kind = 'crow';
    }
    if (!Number.isFinite(soonest)) return null;
    out.seconds = soonest;
    return out;
  }
}
