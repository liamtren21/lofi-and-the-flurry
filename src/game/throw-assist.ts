import { CREW, PUZZLE } from '../config.js';
import type { NightWorld } from './night-world.js';

/** How far either side of the way faced (radians) a target is looked for, and either side of a stick's way. */
export const ASSIST = { cone: 0.95, stickCone: 0.5 } as const;
/** A foe weighs this much nearer than it is (it comes first). */
const FOE = 0.45;
const NEAR = 1.2;

interface Best { x: number; z: number; score: number }

/**
 * Aim help for a throw without a pointer (Oct 12 2026: a keyboard throw always landed 4.5 m straight ahead, and a
 * controller's with its right stick centred too, so to throw at a pumpkin to the side the player had to walk round
 * until they faced it). The thing worth a Wick nearest the way the Keeper faces, within reach and a cone either side:
 * a foe coming at them first (a spiderling stalking or rearing, the Gloam or the Snuffer in a fight), then work (a
 * pumpkin to push, the teacup or a millstone, a lantern or the Hallow-fire to kindle, thorns to burn, a nest, silk round
 * a keepsake, a puzzle's plate). A stick held over looks in a narrower cone round the way it points.
 */
export class ThrowAssist {
  private readonly best: Best = { x: 0, z: 0, score: Infinity };

  /** The target in the cone `cone` round (dirX, dirZ) from (x, z), into `out`; false when there is none. */
  find(world: NightWorld, x: number, z: number, dirX: number, dirZ: number, cone: number, out: { x: number; z: number }): boolean {
    const best = this.best;
    best.score = Infinity;
    const consider = (tx: number, tz: number, weight = 1): void => {
      const dx = tx - x, dz = tz - z, d = Math.sqrt(dx * dx + dz * dz);
      if (d < NEAR || d > CREW.throwRange) return;
      const cos = (dx * dirX + dz * dirZ) / d, angle = Math.acos(Math.max(-1, Math.min(1, cos)));
      if (angle > cone) return;
      const score = d * (1 + angle * 1.6) * weight;
      if (score < best.score) { best.score = score; best.x = tx; best.z = tz; }
    };
    this.each(world, consider);
    if (best.score === Infinity) return false;
    out.x = best.x; out.z = best.z;
    return true;
  }

  private each(world: NightWorld, consider: (x: number, z: number, weight?: number) => void): void {
    this.foes(world, consider);
    this.work(world, consider);
  }

  /** The Gloam and the Snuffer, the spiderlings (those coming for the Keeper first) and their nests, and the crows within reach. */
  private foes(world: NightWorld, consider: (x: number, z: number, weight?: number) => void): void {
    const gloam = world.gloam, snuffer = world.snuffer;
    if (gloam.present && !gloam.leaving && gloam.state !== 'arrive') consider(gloam.x, gloam.z, FOE);
    if (snuffer.present) consider(snuffer.bodyX, snuffer.bodyZ, FOE);
    const route=world.route;
    if(route.active&&!route.escort)consider(route.target.x,route.target.z,.16);
    if(!route.active)for(const a of route.locals)if(a.state!=='rest')consider(a.x,a.z,FOE);
    for (const spider of world.brood.spiders) {
      if (spider.state === 'pop' || spider.state === 'gone' || spider.state === 'hatch') continue;
      const coming = spider.state === 'stalk' || spider.state === 'rear' || spider.state === 'stunned' || spider.captive;
      consider(spider.x, spider.z, coming ? FOE : 0.8);
    }
    for (const nest of world.brood.nests) if (!nest.burned) consider(nest.x, nest.z);
    // A crow within reach: one raiding or carrying a Wick off first, then the circling flock.
    for (const crow of world.crows.list) if (crow.hittable) consider(crow.x, crow.z, crow.state === 'circle' ? 0.9 : FOE);
  }

  /** Loads with room for a pusher, lanterns to kindle, thorns to burn, silk round a keepsake, a puzzle's plate. */
  private work(world: NightWorld, consider: (x: number, z: number, weight?: number) => void): void {
    const pumpkins = world.pumpkins, cup = pumpkins.cup;
    for (const load of pumpkins.list) if (load.available && !load.locked && load.freeSlot() >= 0) consider(load.x, load.z);
    for (const load of pumpkins.heavy) if (load.available && !load.locked && load.freeSlot() >= 0) consider(load.x, load.z);
    if (cup?.available && !cup.locked && cup.freeSlot() >= 0) consider(cup.x, cup.z);
    for (const lantern of world.lanterns.list) if (lantern.open) consider(lantern.x, lantern.z);
    for (const bramble of world.brambles.list) if (bramble.open) consider(bramble.x, bramble.z);
    for (const keepsake of world.keepsakes.list) if (keepsake.state === 'wrapped' && keepsake.spot.kind === 'silk') consider(keepsake.x, keepsake.z);
    for (const puzzle of world.puzzles.list) if (!puzzle.open && puzzle.plan.kind === 'plate' && puzzle.weight < PUZZLE.plate.need) consider(puzzle.plan.plate[0], puzzle.plan.plate[1]);
  }
}
