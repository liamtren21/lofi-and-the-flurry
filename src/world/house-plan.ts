import type { HouseSpot } from './props.js';

export type HouseKind = 'cottage' | 'thatch' | 'timber';
export const HOUSE_SIZE = {
  cottage: { width: 4.3, depth: 3.5, eaves: 2.74, ridge: 4.82 },
  thatch: { width: 4.2, depth: 3.4, eaves: 2.7, ridge: 5.3 },
  timber: { width: 4.4, depth: 3.5, eaves: 4.6, ridge: 7.35 },
} as const;

export const houseKind = (spot: HouseSpot): HouseKind => spot.storeys === 2 ? 'timber' : spot.roof === 2 ? 'thatch' : 'cottage';

/** The render mesh and climbing surface must use exactly the same fit to the existing village footprint. */
export function houseScale(spot: HouseSpot): { x: number; y: number; z: number } {
  const size = HOUSE_SIZE[houseKind(spot)];
  return { x: spot.width / size.width, y: (spot.storeys === 2 ? 4.6 : 2.7) / size.eaves, z: spot.depth / size.depth };
}

export interface HouseRoofSurface { heights: readonly (readonly number[])[] }

/** Bilinear height in the measured roof; negative samples mark open air beyond the curved eaves. */
export function houseRoofHeight(surface: HouseRoofSurface, u: number, v: number): number {
  const grid = surface.heights, x = u * (grid[0].length - 1), z = v * (grid.length - 1);
  const ix = Math.min(grid[0].length - 2, Math.max(0, Math.floor(x))), iz = Math.min(grid.length - 2, Math.max(0, Math.floor(z)));
  const tx = x - ix, tz = z - iz;
  const a = grid[iz][ix], b = grid[iz][ix + 1], c = grid[iz + 1][ix], d = grid[iz + 1][ix + 1];
  const wa = a >= 0 ? (1 - tx) * (1 - tz) : 0, wb = b >= 0 ? tx * (1 - tz) : 0;
  const wc = c >= 0 ? (1 - tx) * tz : 0, wd = d >= 0 ? tx * tz : 0, weight = wa + wb + wc + wd;
  return weight >= 0.5 ? (a * wa + b * wb + c * wc + d * wd) / weight : -1;
}
