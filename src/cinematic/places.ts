import { COTTAGES, SCARECROW, type CottageSpot, type ScarecrowSpot } from '../world/props.js';
import { local } from '../world/landmarks.js';

// (The places the night's play reads too live in `world/landmarks.ts`; the scenes take them from here.)
export { GLOAM_ARENA, HALLOW, LOOM, WELL_HOUSE, local } from '../world/landmarks.js';

/** Granny's cottage, behind Old Jack at the village edge, its door facing him. */
export const HOME = COTTAGES[1];
/** The scarecrow's post by the Bramble Patch, empty since Halloween dusk. */
export const POST: Readonly<ScarecrowSpot> = SCARECROW;
/**
 * A cottage's front in its own frame (see `local`): how far out the lit door and its step stand, and the windowsills
 * (x either side of the door, how far out, how high over the cottage's floor) where a dozing Wick sits in its brass dish
 * (`cottage-model.ts`). Every scene reads them from here.
 */
export const DOOR = 1.86, STEP = 2.35;
export const SILL = { x: 1.35, z: 1.94, height: 1.437 } as const;

/** How far above the ground at its feet a Wick on a cottage's sill stands (the sill is measured from the cottage's floor). */
export function sillLift(spot: CottageSpot, ground: (x: number, z: number) => number, lx: number): number {
  const [x, z] = local(spot, lx, SILL.z);
  return ground(spot.x, spot.z) + SILL.height - ground(x, z);
}
/**
 * Where the Heart Lantern hangs before Old Jack (Oct 10 2026, Ricardo: not "halfway in his mouth… a pendant in front of
 * him", with a glowing line of light to him): floating `forward` metres out from his middle and `up` over the ground
 * (its cage's foot), its light streaming into his grin at `grin` (forward, up).
 */
export const HEART_HANG = { forward: 3.6, up: 1.05, grin: { forward: 2.15, up: 1.45 } } as const;
/** The Gloam's place at the clearing's western edge, beyond Old Jack's light, between two old trunks (its eyes look in from there). */
export const LURK: readonly [number, number] = [-10, 29.5];

/** A point in a cottage's frame, `up` metres over the ground there (`ground` reads the map's height). */
export function lifted(spot: CottageSpot, ground: (x: number, z: number) => number, lx: number, lz: number, up: number): [number, number, number] {
  const [x, z] = local(spot, lx, lz);
  return [x, ground(x, z) + up, z];
}

/** A point in a cottage's frame at the height `level` + `y` (a level worked out once, as the home's own floor). */
export function levelled(spot: CottageSpot, level: number, lx: number, y: number, lz: number): [number, number, number] {
  const [x, z] = local(spot, lx, lz);
  return [x, level + y, z];
}
