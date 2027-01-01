import type { ForestMap } from './forest-map.js';
import type { Footprint } from './props.js';
import { AUTHORED_PLACES, GARDEN_WALLS, GRAVE_MARKERS, type AuthoredPlace } from './authored-places.js';
import { hypot2 } from '../util/math.js';

/**
 * Something standing in the woods that throws a shadow: where, how wide across its foot and how tall (metres), how
 * solid its shadow is (a rail fence's is airy), how dark the ground hugging its foot (0..1), and whether it blocks the
 * candle light as it is drawn.
 */
export interface PropCaster { x: number; z: number; wide: number; height: number; shadow: number; foot: number; solid: boolean }

type Piece = readonly [x: number, z: number, wide: number, tall: number];
/** Each authored place's solid pieces in its own frame, after its colliders (`authored-places.ts`). */
const PLACE_PIECES: Record<AuthoredPlace['kind'], readonly Piece[]> = {
  gateway: [[-2.65, 0, 0.84, 2.9], [2.65, 0, 0.84, 2.9]],
  cart: [[0, -0.5, 2.2, 1.6], [0, 0.9, 2, 1.6], [-1.95, -0.6, 1, 0.9], [1.7, 0.7, 0.9, 0.8]],
  supplies: [[-0.45, 0, 1.2, 1.1], [0.65, 0.3, 1.1, 0.9]],
  picnic: [[0, 0, 2.1, 0.75], [-0.65, -1.9, 1, 0.6]],
  well: [[0, 0, 2.9, 1.4], [1.82, 0.8, 0.6, 0.9]],
  graves: GRAVE_MARKERS.map((marker): Piece => [marker.x, marker.z, marker.width, marker.height]),
  stump: [[0, 0, 4.2, 2.2]],
};

/** Points every `step` metres along a polyline. */
function along(points: readonly { x: number; z: number }[], step: number, out: (x: number, z: number) => void): void {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = hypot2(b.x - a.x, b.z - a.z), count = Math.max(1, Math.round(length / step));
    for (let k = i === 1 ? 0 : 1; k <= count; k++) out(a.x + (b.x - a.x) * k / count, a.z + (b.z - a.z) * k / count);
  }
}

/**
 * Everything built in the woods that should throw a shadow and sit in the ground: fences run by run, lantern posts,
 * signposts and the scarecrow, logs and stumps, garden walls, the authored places' pieces (the gate,
 * carts, the well, graves, the elder stump) and Old Jack himself. Cottages and houses are not here: their footprints
 * already shade the light map and the shade mask. Built once.
 */
export function propCasters(map: ForestMap): PropCaster[] {
  const casters: PropCaster[] = [], plan = map.props;
  const add = (x: number, z: number, wide: number, height: number, shadow = 1, foot = 1, solid = false): void => {
    casters.push({ x, z, wide, height, shadow, foot, solid });
  };
  for (const fence of plan.fences) for (const span of fence.spans) along(span, 0.6, (x, z) => add(x, z, 0.3, 1.05, 0.45, 0.75));
  for (const lantern of map.lanterns) if (!lantern.beacon) add(lantern.x, lantern.z, 0.36, 2.3, 0.6, 0.8);
  for (const post of plan.signposts) add(post.x, post.z, 0.3, 2, 0.6, 0.8);
  for (const scarecrow of plan.scarecrows) add(scarecrow.x, scarecrow.z, 0.5, 2.2, 0.5, 0.8);
  // (Not the teacup: it can be pushed away and floated off; its shadows move with it, see ActorShadows.)
  for (const log of plan.logs) add(log.x, log.z, Math.max(log.radius * 2.2, log.length * 0.55), log.radius * 2, 1, 0.9);
  for (const stump of plan.stumps) add(stump.x, stump.z, stump.radius * 2.1, stump.height, 1, 1, true);
  for (const wall of GARDEN_WALLS) along(wall.points, 0.6, (x, z) => add(x, z, 0.55, wall.height));
  for (const place of AUTHORED_PLACES) {
    const c = Math.cos(place.yaw), s = Math.sin(place.yaw);
    for (const [x, z, wide, height] of PLACE_PIECES[place.kind]) add(place.x + x * c + z * s, place.z - x * s + z * c, wide, height, 1, 1, true);
  }
  // Old Jack sits heavy in the earth: nothing of his fire reaches under his belly (his candle shadows stay lighter: his own fire fills them).
  add(map.hearth.x, map.hearth.z, 4.9, 3.8, 0.65);
  return casters;
}

/**
 * The solid props as boxes that block the candle light as it is drawn (`LightField.drawnOccluders`; gameplay light
 * never sees them): the authored places' pieces, teacups and stumps, and the garden walls run by run. Fences and posts
 * let the light through; Old Jack's own fire burns inside him.
 */
export function propOccluders(casters: readonly PropCaster[]): Footprint[] {
  const boxes: Footprint[] = [];
  for (const caster of casters) {
    if (!caster.solid) continue;
    const half = caster.wide * 0.36;
    boxes.push({ x: caster.x, z: caster.z, yaw: 0, halfWidth: half, halfDepth: half, height: caster.height, inset: 0.05 });
  }
  for (const wall of GARDEN_WALLS) for (let i = 1; i < wall.points.length; i++) {
    const a = wall.points[i - 1], b = wall.points[i], length = hypot2(b.x - a.x, b.z - a.z);
    boxes.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: Math.atan2(-(b.z - a.z), b.x - a.x), halfWidth: length / 2, halfDepth: 0.28,
      height: wall.height, inset: 0.04 });
  }
  return boxes;
}
