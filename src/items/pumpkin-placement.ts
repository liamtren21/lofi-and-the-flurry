import type { ForestMap, PumpkinSpawn } from '../world/forest-map.js';
import type { NavGrid } from '../nav/nav-grid.js';
import type { FlowField } from '../nav/flow-field.js';

/** Keep the seeded crop, moving only pumpkins whose ground cannot support a carry route back home. */
export function reachablePumpkinSpawns(spawns: readonly PumpkinSpawn[], map: ForestMap, grid: NavGrid, home: FlowField): PumpkinSpawn[] {
  const placed: PumpkinSpawn[] = [];
  // Leave enough room to work behind a box without straddling the rail.
  const b=map.stream.bridge,c=Math.cos(b.yaw),s=Math.sin(b.yaw);
  const nearRail=(x:number,z:number)=>Math.abs((x-b.x)*s+(z-b.z)*c)<b.length/2+.8 &&
    Math.abs((x-b.x)*c-(z-b.z)*s)<b.width/2+1.25;
  for (const spawn of spawns) {
    if (!nearRail(spawn.x,spawn.z) && Number.isFinite(home.distanceAt(spawn.x, spawn.z)) && map.isClear(spawn.x, spawn.z, 0.9)
      && !map.waterAt(spawn.x, spawn.z, 0.25)) { placed.push(spawn); continue; }
    // Rare fallback, at night setup only. Search the completed navigation field, not render geometry.
    let best = -1, bestDistance = Infinity;
    for (let index = 0; index < grid.columns * grid.rows; index++) {
      if (!Number.isFinite(home.settle(index))) continue;
      const x = grid.centerX(index), z = grid.centerZ(index), distance = (x - spawn.x) ** 2 + (z - spawn.z) ** 2;
      if (distance >= bestDistance || nearRail(x,z) || !map.isClear(x, z, 0.9) || map.waterAt(x, z, 0.25)) continue;
      const overlaps = (p: PumpkinSpawn): boolean => p !== spawn && (x - p.x) ** 2 + (z - p.z) ** 2 < 1.4 ** 2;
      if (spawns.some(overlaps) || placed.some(overlaps)) continue;
      best = index; bestDistance = distance;
    }
    if (best < 0) throw new Error(`No reachable ground for the ${spawn.patch} crop.`);
    placed.push({ ...spawn, x: grid.centerX(best), z: grid.centerZ(best) });
  }
  return placed;
}
