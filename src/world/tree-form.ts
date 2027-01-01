import type { ForestMap } from './forest-map.js';
import { clamp, hypot2 } from '../util/math.js';
import { hash2 } from '../util/random.js';

/** Which of the `OAK_FORMS` tree `index` grows to (broad, tall or crooked). */
export const oakForm = (index: number): number => { const h = hash2(index, 5, 211); return h < 0.4 ? 0 : h < 0.75 ? 1 : 2; };

/** How much taller (or squatter) tree `index` grows than its oak form (`OAK_FORMS`): a few shapes, a forest of different oaks. */
export const treeTall = (index: number): number => 0.86 + hash2(index, 3, 71) * 0.3;

const leans = new WeakMap<ForestMap, Float32Array>();

/**
 * Per tree (x, z pairs): how far its crown leans away from the nearest trail, in metres at the crown of its oak form
 * (scaled with the tree where it is drawn), so the sky opens above the paths: the full lean a metre from a trail,
 * none from six. Worked out once per map: the trees, their crowns' moon shade and the leaves falling from them share it.
 */
export function treeLeans(map: ForestMap): Float32Array {
  let lean = leans.get(map);
  if (lean) return lean;
  lean = new Float32Array(map.trees.length * 2);
  map.trees.forEach((tree, index) => {
    const distance = map.trailDistance(tree.x, tree.z);
    if (distance > 6) return;
    // Away from the trail: down the slope of the distance to it.
    const gx = map.trailDistance(tree.x + 0.5, tree.z) - map.trailDistance(tree.x - 0.5, tree.z);
    const gz = map.trailDistance(tree.x, tree.z + 0.5) - map.trailDistance(tree.x, tree.z - 0.5);
    const length = hypot2(gx, gz) || 1, amount = 2.4 * (1 - clamp((distance - 1) / 5, 0, 1));
    lean![index * 2] = gx / length * amount; lean![index * 2 + 1] = gz / length * amount;
  });
  leans.set(map, lean);
  return lean;
}
