import { COTTAGES, type CottageSpot } from './props.js';
import { spread, spreadZ } from './stretch.js';

/*
 * Places the night's play reads as well as its scenes (out of `cinematic/places.ts`, Oct 14 2026: the simulation should
 * not reach into the cinematics for where things stand). `cinematic/places.ts` re-exports them.
 */

/** The Well House: the cottage on the terrace above the Old Well, where Granny shelters her neighbours. */
export const WELL_HOUSE = COTTAGES[3];

/**
 * The Gloam's lair, where it is fought (`GloamBattle`): a ring of thorns round the Old Well's clearing, the Well House
 * (where it has webbed Granny in) just outside it to the south-east, Well Lane's gate just outside it to the north.
 */
export const GLOAM_ARENA = { x: -2.2, z: spreadZ(-10.2), radius: 13.5 } as const;
/** The crew the Gloam's fight asks for: its goal says to grow to it first, and it does not wake for less. */
export const LAIR_CREW = 12;

/** The Hallow-fire (the old beacon) in the Hollow, and where the Snuffer looms behind it in the last hour. */
export const HALLOW = spread({ x: 2, z: -51 } as const);
export const LOOM = spread({ x: 2.4, z: -55.2 } as const);

/** A point in a cottage's own frame (x across its front, z out of its door) on the map. */
export function local(spot: CottageSpot, lx: number, lz: number): [number, number] {
  const c = Math.cos(spot.yaw), s = Math.sin(spot.yaw);
  return [spot.x + lx * c + lz * s, spot.z - lx * s + lz * c];
}

/** Before the Well House door: where the Keeper finds Granny, and where the goal marks her. */
export const WELL_DOOR: readonly [number, number] = local(WELL_HOUSE, -.59, 2.65);
