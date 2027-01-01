import type { Lanterns } from '../items/lanterns.js';
import { inHearthGlow, type ForestMap } from '../world/forest-map.js';

/**
 * In Old Jack's glow or a lit lantern's pool (as far as the Gloam keeps from it): a lone Wick there is no prey to the
 * brood or the crows, however faint its own flame. (One helper for both: it was copied into each.)
 */
export function sheltered(x: number, z: number, map: ForestMap, lanterns: Lanterns | null): boolean {
  if (inHearthGlow(map, x, z)) return true;
  if (!lanterns) return false;
  for (const lantern of lanterns.list) {
    if (!lantern.lit || lantern.beacon) continue;
    const keep = lantern.gloamKeep;
    if ((x - lantern.x) ** 2 + (z - lantern.z) ** 2 < keep * keep) return true;
  }
  return false;
}
