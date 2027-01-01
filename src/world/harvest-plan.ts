import type { ForestMap, PatchPlan, PumpkinSize, PumpkinSpawn, Point } from './forest-map.js';
import { Random } from '../util/random.js';
import { spreadAll } from './stretch.js';

const S: PumpkinSize = 0, M: PumpkinSize = 1, L: PumpkinSize = 2;

export const PATCHES: PatchPlan[] = spreadAll<PatchPlan>([
  { id: 'strays', name: 'The garden gate', x: 0, z: 12, radius: 0, unlockNight: 1, sizes: () => [S, S] },
  { id: 'bramble', name: 'Bramble Patch', x: -24, z: 12, radius: 4.2, unlockNight: 1, sizes: () => [S, M, M] },
  { id: 'fence', name: 'Crooked Fence', x: 22, z: 10, radius: 4.2, unlockNight: 1, sizes: () => [M, L] },
  { id: 'well', name: 'Old Well', x: -2, z: -8, radius: 4.6, unlockNight: 2, sizes: night => (night >= 4 ? [M, L, M] : [M, S, M]) },
  { id: 'graves', name: 'Mossy Graves', x: -34, z: -26, radius: 5.2, unlockNight: 2, sizes: () => [M, L, S, M] },
  { id: 'stump', name: 'Hollow Stump', x: 30, z: -30, radius: 4.6, unlockNight: 3, sizes: () => [L, S, M] },
  // (The Hollow grows none: over the river, nothing can be pushed home from it. They grow by the landing instead.)
  { id: 'landing', name: 'The landing', x: -5.4, z: -28.2, radius: 3.4, unlockNight: 3, sizes: () => [L, M, M] },
]);

/** Where the lone pumpkins along the first trail sit. */
const STRAYS: Point[] = spreadAll([{ x: -2.4, z: 9 }, { x: 1.05, z: 17 }]);

export function harvestFor(map: ForestMap, night: number): PumpkinSpawn[] {
  const spawns: PumpkinSpawn[] = [];
  for (const patch of PATCHES) {
    if (night < patch.unlockNight) continue;
    const sizes = patch.sizes(night), random = new Random(1031 * 31 + night * 977 + patch.id.length * 13 + patch.x * 7);
    if (patch.id === 'strays') {
      sizes.forEach((size, index) => { const spot = STRAYS[index % STRAYS.length]; spawns.push({ patch: patch.id, x: spot.x, z: spot.z, size }); });
      continue;
    }
    const turn = random.next() * Math.PI * 2;
    sizes.forEach((size, index) => {
      // Spread around the patch on a jittered ring, big ones nearer the middle.
      const angle = turn + index / sizes.length * Math.PI * 2 + random.range(-0.3, 0.3);
      const distance = patch.radius * (size === 2 ? 0.35 : random.range(0.45, 0.9));
      let x = patch.x + Math.cos(angle) * distance, z = patch.z + Math.sin(angle) * distance;
      for (let attempt = 0; attempt < 8 && !map.isClear(x, z, 0.9); attempt++) { x += random.range(-1.5, 1.5); z += random.range(-1.5, 1.5); }
      spawns.push({ patch: patch.id, x, z, size });
    });
  }
  return spawns;
}
