/**
 * The woods beyond Old Jack's garden spread out (Oct 10 2026, Ricardo: "everything is close to each other… stretch it
 * 25%", chosen: "lanes 25%, garden as is"). The garden (everything north of its thorn walls, `from`: Old Jack, the yard,
 * Granny's cottage, the scarecrow's field, the first hour's woods) stays exactly where it was; south of it every lane,
 * the Old Well, the river and the Hollow lie `extra` further apart north to south, the stretch easing in over the first
 * `band` metres so no ground creases where it starts. Only z moves (the lanes run north to south; east to west the wall
 * round the woods holds them).
 *
 * Every placed thing south of the walls is authored at its old spot and moved through `spread` (homes, lanterns,
 * landmarks, trails, thorns, the river, ponds, keepsakes, the thief's calls); what is a field over the ground (the
 * land's rolls and hills, the open views) is read at `unspread` z, so it stretches with the lanes.
 */
const STRETCH = { from: 3, band: 10, extra: 0.25 } as const;

/** The z a point authored at `z` lies at now. */
export function spreadZ(z: number): number {
  const depth = STRETCH.from - z;
  if (depth <= 0) return z;
  const { band, extra } = STRETCH, u = Math.min(1, depth / band);
  // The stretch eases in (smoothstep) over `band`: its integral u³ - u⁴/2 per band, then the full `extra` beyond.
  return z - extra * (band * (u * u * u - u * u * u * u / 2) + Math.max(0, depth - band));
}

/** The authored z of a point now at `z` (the inverse of `spreadZ`). */
export function unspreadZ(z: number): number {
  if (z >= STRETCH.from) return z;
  let guess = STRETCH.from + (z - STRETCH.from) / (1 + STRETCH.extra);
  for (let i = 0; i < 8; i++) {
    const depth = STRETCH.from - guess, u = Math.min(1, Math.max(0, depth / STRETCH.band));
    const slope = 1 + STRETCH.extra * u * u * (3 - 2 * u);
    guess -= (spreadZ(guess) - z) / slope;
  }
  return guess;
}

/** A point (or anything with x and z) moved to where it lies now. */
export function spread<T extends { x: number; z: number }>(point: T): T { return { ...point, z: spreadZ(point.z) }; }

/** A list of them. */
export function spreadAll<T extends { x: number; z: number }>(points: readonly T[]): T[] { return points.map(spread); }
