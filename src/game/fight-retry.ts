import { GLOAM_ARENA, LOOM } from '../world/landmarks.js';
import { hypot2 } from '../util/math.js';
import type { NightWorld } from './night-world.js';

/** Which boss's fight: the Snuffer's at the Hallow-fire, or the Gloam's at the Old Well. */
export type FightFoe = 'snuffer' | 'gloam';

/**
 * Where a lost boss fight is tried again (Oct 15 2026, Ricardo: the Snuffer "can be pretty difficult to beat for
 * players", then of the Gloam's, "please fix"): the hour as it stood when the fight began. Every flame out in it, TRY
 * AGAIN starts the fight again in its arena with the Wicks that fought it (the rest waiting at Old Jack), not the whole
 * hour (for the Snuffer the river, the lanterns, twelve kindlers and its arrival all over again), and the thirds of the
 * foe burned so far stay burned. Kept in memory only: QUIT, or a reload, plays the hour from its start as before.
 */
export interface FightCheckpoint {
  foe: FightFoe;
  night: number;
  /** Where the Keeper stood as it began. */
  x: number;
  z: number;
  /** Lit Wicks in its arena as it began, and every other Wick (out in the woods or waiting at Old Jack). */
  inFight: number;
  outside: number;
  /** The crop's pumpkins already fed to Old Jack (by their place in the crop): not grown again for the hour after it. */
  gone: number[];
  /** The hour's tally up to the fight, so an hour whose fight is won on a later try still counts (and posts) as one. */
  pumpkins: number;
  hatched: number;
  lanternsTonight: number;
  blown: number;
  lost: number;
  taken: number;
  hourTime: number;
  elapsed: number;
  /** Fights lost from here, and the furthest third of the foe any of them burned (kept on the next try). */
  losses: number;
  phase: number;
}

/** What of the hour the Director counts itself. */
export interface HourCount { hatched: number; hourTime: number }

/** How far across the Hallow-fire from the Snuffer's spot a fight tried again puts the Keeper (metres from the fire). */
const FIRE_START = 5.5;
/** The crowd stands this far past the Keeper (away from the fire, toward the Old Well's middle), and this far inside its thorns. */
const CROWD = { ahead: 1.2, inside: 1.5 } as const;

/** The boss fight lost this hour, if any, and the world set back to its start for TRY AGAIN. */
export class FightRetry {
  checkpoint: FightCheckpoint | null = null;

  /** A boss's fight is on: the hour as it stands is where a lost one is tried again (a try keeps the first's). */
  keep(foe: FightFoe, world: NightWorld, count: HourCount): void {
    const night = world.clock.night;
    if (this.checkpoint?.night === night && this.checkpoint.foe === foe) return;
    const inFight = world.crew.litInFight, gone: number[] = [];
    world.pumpkins.list.forEach((pumpkin, index) => { if (pumpkin.state === 'gone') gone.push(index); });
    this.checkpoint = { foe, night, x: world.keeper.x, z: world.keeper.z, inFight,
      outside: Math.max(0, world.crew.litCrew - inFight) + world.hearth.waiting, gone,
      pumpkins: world.pumpkins.delivered, hatched: count.hatched, lanternsTonight: world.lanternsTonight, blown: world.blownTonight,
      lost: world.crew.lostTonight, taken: world.crew.takenTonight, hourTime: count.hourTime, elapsed: world.clock.elapsed, losses: 0, phase: 0 };
  }

  /** The dark fell in its fight with the foe on `phase`: the furthest third reached stays burned. */
  fell(phase: number): void { if (this.checkpoint) this.checkpoint.phase = Math.max(this.checkpoint.phase, phase); }

  /** Every flame out at `night`: the fight it was lost in (one more lost from it), else null. */
  lost(night: number): FightCheckpoint | null {
    const fight = this.checkpoint?.night === night ? this.checkpoint : null;
    if (fight) fight.losses++;
    return fight;
  }

  /**
   * The world as the fight began, for TRY AGAIN: the Keeper (across the Hallow-fire from the Snuffer's spot; where they
   * stood at the Old Well) with the Wicks that fought round them, the rest waiting at Old Jack, the crop without what was
   * fed to him, the hour's tally as it stood, and for the Snuffer its fire burning. The Director wakes the foe after.
   */
  restore(world: NightWorld, fight: FightCheckpoint): void {
    const fire = world.lanterns.beacon, snuffer = fight.foe === 'snuffer' && !!fire;
    const ring = snuffer ? world.snufferArena ?? GLOAM_ARENA : GLOAM_ARENA;
    let x = fight.x, z = fight.z, ux: number, uz: number;
    if (snuffer && fire) {
      const ax = fire.x - LOOM.x, az = fire.z - LOOM.z, d = hypot2(ax, az) || 1;
      ux = ax / d; uz = az / d;
      x = fire.x + ux * FIRE_START; z = fire.z + uz * FIRE_START;
    } else {
      const ax = ring.x - x, az = ring.z - z, d = hypot2(ax, az) || 1;
      ux = ax / d; uz = az / d;
    }
    world.keeper.place(x, z, snuffer ? Math.atan2(-ux, -uz) : Math.atan2(ux, uz));
    world.crew.clear();
    world.hearth.pouring = 0; world.hearth.stored = fight.outside;
    // A loose crowd round the Keeper, a little further from the fire or in toward the ring's middle, each on open ground
    // well inside the thorns (as the probes stand it).
    const cx = x + ux * CROWD.ahead, cz = z + uz * CROWD.ahead, room = (ring.radius - CROWD.inside) ** 2;
    for (let i = 0, placed = 0; placed < fight.inFight && i < fight.inFight * 4; i++) {
      const a = i * 2.399963, r = 0.9 + Math.sqrt(i + 1) * 0.42;
      const wx = cx + Math.cos(a) * r, wz = cz + Math.sin(a) * r;
      if ((wx - ring.x) ** 2 + (wz - ring.z) ** 2 > room || !world.map.isClear(wx, wz, 0.3)) continue;
      world.crew.spawn(wx, wz, 'follow'); placed++;
    }
    for (const index of fight.gone) { const pumpkin = world.pumpkins.list[index]; if (pumpkin) pumpkin.state = 'gone'; }
    world.pumpkins.delivered = fight.pumpkins; world.lanternsTonight = fight.lanternsTonight; world.blownTonight = fight.blown;
    world.crew.lostTonight = fight.lost; world.crew.takenTonight = fight.taken; world.clock.elapsed = fight.elapsed;
    if (snuffer && fire) { world.setLanternLit(fire.id, true); world.beaconLit = true; world.gloam.banish(); }
  }
}
