import type { Circle } from '../world/forest-map.js';

/**
 * The lane puzzles (Oct 11 2026, Ricardo: "We miss some puzzles in this game... like the teacup to float the river, but
 * we want some puzzle like things within the gameplay more"; picked: music-box locks, Wick-weight plates, push and
 * block). Each seals one of its lane's keepsakes (`KEEPSAKES`, kind `sealed`, standing where its shrine is) in a little
 * stone shrine facing the trail (`yaw`); solved, the shrine's door sinks and the keepsake is there to take. Sites from
 * `output/probes/puzzle-layout.mts` (clear glades just off each lane, clear of the firs too: the woods are dense).
 */
interface PuzzleBase {
  id: number; keepsake: number; x: number; z: number; yaw: number; name: string;
  /**
   * What it holds shut until it is solved (Oct 14 2026 design review: the lane hours played alike, gate, ward, lantern,
   * every job a throw): the Moon garden's thorns round the churchyard's ward (`bramble`), or the orchard's ward
   * (`lantern`). With its keepsake already in the book it stands open, and so does what it held.
   */
  opens?: { bramble?: number; lantern?: number };
}
/** Bell stones round the sexton's crypt: rung with the tune in order of their notches (1, 2, 3), the first to the last. */
export interface ChimesPlan extends PuzzleBase { kind: 'chimes'; stones: readonly (readonly [number, number])[]; order: readonly number[] }
/** A plate before the shrine: `need` Wicks standing on it at once open it (thrown there, they stay till called). */
export interface PlatePlan extends PuzzleBase { kind: 'plate'; plate: readonly [number, number] }
/** The cellar's millstone, rolled off from `start` by pushing Wicks into its `socket` by the cellar door. */
export interface StonePlan extends PuzzleBase { kind: 'stone'; start: readonly [number, number]; socket: readonly [number, number] }
export type PuzzlePlan = ChimesPlan | PlatePlan | StonePlan;

export const PUZZLES: readonly PuzzlePlan[] = [
  // Churchyard Lane: the sexton's crypt by the Chapel Pines, just outside the Moon garden's thorns (a site inside them
  // threw the Keeper out: `output/probes/chimes-layout.mts`), three bell stones round it (their notches out of order
  // round it, so the order is read, not walked).
  // Rung, the sexton's bells open the Moon garden: the firs (1) crumble away from round the churchyard's ward.
  { id: 0, kind: 'chimes', keepsake: 5, name: 'The chapel workshop', x: -29, z: -26, yaw: 4.81, opens: { bramble: 1 },
    stones: [[-29.19, -23.41], [-27.09, -24.24], [-27.47, -28.1]], order: [1, 2, 0] },
  // Well Lane, toward the river: a wayside shrine, its plate on the lane.
  { id: 1, kind: 'plate', keepsake: 10, name: 'The wayside shrine', x: -2.14, z: -30.89, yaw: 1.67, plate: [0.29, -31.13] },
  // Orchard Row by the Orchard Fir: the Christmas cellar, its millstone rolled off up the lane.
  // (It has rolled against the orchard's ward (8): pushed home to the cellar, the ward is free to kindle.)
  { id: 2, kind: 'stone', keepsake: 16, name: 'The Christmas cellar', x: 31.16, z: -40.97, yaw: 0.2, start: [27.8, -31.6], socket: [29.3, -40.6], opens: { lantern: 8 } },
];

/** How wide a shrine stands (its footprint's radius), and a bell stone. */
export const SHRINE_RADIUS = 0.95, BELL_STONE_RADIUS = 0.32, BELL_STONE_HEIGHT = 1.05;

/**
 * What the puzzles put solid on the map (blocked last, after the seeded placement, as the village is: the woods do not
 * move): each shrine (the Gloam climbs it), and the bell stones (low: it steps over them).
 */
export function puzzleSolids(): Circle[] {
  const solids: Circle[] = [];
  for (const puzzle of PUZZLES) {
    solids.push({ x: puzzle.x, z: puzzle.z, r: SHRINE_RADIUS, climb: true });
    if (puzzle.kind === 'chimes') for (const [x, z] of puzzle.stones) solids.push({ x, z, r: BELL_STONE_RADIUS, low: BELL_STONE_HEIGHT });
  }
  return solids;
}
