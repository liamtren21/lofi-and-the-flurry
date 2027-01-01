import type { Circle, Point } from './forest-map.js';
import type { Ward } from '../story/hours.js';
import { spreadAll } from './stretch.js';

/**
 * The Thornwood: when the Snuffer stole the Heart Lantern, the thief's briars closed the woods behind it. A wall of
 * thorns shuts each lane's woods off from Old Jack's garden, and walls between the lanes keep them apart, down to the
 * river. Each lane opens through the knot of thorns across its trail (a gate: `BRAMBLE_PLANS` in `src/items/brambles.ts`):
 * burned, it opens the lane, and every wall with an open lane on both sides withers away. Gameplay reads the walls as
 * solid circles (`wallCircles`); the view (`src/items/thornwood-view.ts`) grows hedges along the same lines.
 */

/** The garden round Old Jack is always open; the lanes open as their gates burn. Lanes are named for their ward. */
export type Zone = 'garden' | Ward;

export interface ThornWall {
  id: string;
  /** The two sides: the wall stands until both are open. */
  between: readonly [Zone, Ward];
  /** Its line through the woods (the dividers run on into the river, where its deep water takes over). */
  points: readonly Point[];
}

export const THORN_WALLS: readonly ThornWall[] = ([
  // (The garden walls run out to the stone wall round the woods, and stop there.)
  { id: 'west', between: ['garden', 'church'], points: [{ x: -56.4, z: 1.7 }, { x: -47, z: 2.5 }, { x: -37, z: 3.6 }, { x: -27.6, z: 4.8 }, { x: -21, z: 3.6 }, { x: -15, z: 2.6 }] },
  { id: 'north', between: ['garden', 'well'], points: [{ x: -15, z: 2.6 }, { x: -9, z: 2.2 }, { x: -3, z: 0.2 }, { x: 1.5, z: 0.9 }, { x: 5.5, z: 1.2 }, { x: 9.5, z: 0.4 }, { x: 14, z: 0 }] },
  { id: 'east', between: ['garden', 'orchard'], points: [{ x: 14, z: 0 }, { x: 19.5, z: 0.8 }, { x: 25.6, z: 0 }, { x: 33, z: -0.6 }, { x: 45, z: 0 }, { x: 56.6, z: 0.45 }] },
  { id: 'church-well', between: ['church', 'well'], points: [{ x: -15, z: 2.6 }, { x: -15.6, z: -8 }, { x: -17, z: -18 }, { x: -17.6, z: -28 }, { x: -17.6, z: -42.8 }] },
  { id: 'well-orchard', between: ['well', 'orchard'], points: [{ x: 14, z: 0 }, { x: 14.6, z: -10 }, { x: 16, z: -20 }, { x: 17, z: -28 }, { x: 17.6, z: -42.7 }] },
] as ThornWall[]).map(wall => ({ ...wall, points: spreadAll(wall.points) }));

/** A wall's thickness (each circle's radius) and how far apart its circles stand along it. */
export const WALL = { radius: 0.8, spacing: 0.85 } as const;

/**
 * How the walls wither once open on both sides (the Thornwood's view, and the fire that runs along them): a wave out
 * from where they opened (metres a second), each stretch falling over `fall` seconds.
 */
export const WITHER = { speed: 7, fall: 1.4, ember: 0.9 } as const;

/** Does this wall still stand, with these lanes open? */
export function wallStands(wall: ThornWall, open: (zone: Zone) => boolean): boolean {
  return !open(wall.between[0]) || !open(wall.between[1]);
}

/** A wall as solid circles along its line, `WALL.spacing` apart (its last point always included). */
export function wallCircles(wall: ThornWall): Circle[] {
  const circles: Circle[] = [], points = wall.points;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(length / WALL.spacing));
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) circles.push({ x: a.x + (b.x - a.x) * k / steps, z: a.z + (b.z - a.z) * k / steps, r: WALL.radius });
  }
  return circles;
}
