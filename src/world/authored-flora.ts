import type { ForestMap } from './forest-map.js';
import type { FloraPlan, Placement } from './flora.js';
import { AUTHORED_PLACES, GARDEN_WALLS, OUTCROPS, authoredClearance, type PlaceKind } from './authored-places.js';
import { Random } from '../util/random.js';

type GardenPocket = readonly [x: number, z: number, spread: number];
const POCKETS: Record<PlaceKind, readonly GardenPocket[]> = {
  gateway: [[-3.3, 0.7, 0.8], [3.6, -0.6, 0.9]],
  cart: [[-2.2, -1.4, 0.8], [1.8, -1.7, 1], [1.9, 2.1, 0.65]],
  supplies: [[-1.5, -0.5, 0.7], [1.5, 1.1, 0.6]],
  picnic: [[-1.8, 0.4, 0.7], [0.7, -1.5, 0.65]],
  well: [[-2.15, -1, 1], [1.35, -2.2, 0.8], [2.4, 1.45, 0.6]],
  graves: [[-3.5, 1.7, 1.15], [2.7, -2.3, 1.1], [4.8, 0.7, 0.6]],
  stump: [[-2.3, 0.75, 0.75], [2.2, -1.3, 1], [0.7, -2.8, 0.7]],
};

/** Deliberate clusters: foxglove-like flowers at the gates, fungi in the old places, ferns along the stonework. */
export function plantAuthoredGardens(plan: FloraPlan, map: ForestMap): void {
  const random = new Random(67119);
  const put = (list: Placement[], x: number, z: number, scale: number): void => {
    if (map.trailDistance(x, z) < 0.4 || map.waterAt(x, z, 0.25) || authoredClearance(x, z, 0.08) || !map.isClear(x, z, 0.12)) return;
    list.push({ x, y: map.ground(x, z), z, scale, yaw: random.range(0, Math.PI * 2), tint: random.next() });
  };
  for (const place of AUTHORED_PLACES) {
    const c = Math.cos(place.yaw), s = Math.sin(place.yaw);
    const fungi = place.kind === 'stump' || place.kind === 'graves' || place.kind === 'picnic';
    for (const [px, pz, spread] of POCKETS[place.kind]) for (let i = 0; i < 9; i++) {
      const a = random.range(0, Math.PI * 2), r = Math.sqrt(random.next()) * spread;
      const lx = px + Math.cos(a) * r, lz = pz + Math.sin(a) * r;
      const x = place.x + lx * c + lz * s, z = place.z - lx * s + lz * c;
      put(plan.grass, x, z, random.range(0.7, 1.05));
      if (i % 3 === 0) put(plan.ferns, x - 0.2, z + 0.2, random.range(0.8, 1.3));
      put(fungi ? plan.toadstools : plan.flowers, x + 0.2, z - 0.12,
        i === 0 ? (fungi ? 1.5 : 1.7) : random.range(fungi ? 0.35 : 0.85, fungi ? 0.95 : 1.35));
    }
  }
  for (const wall of GARDEN_WALLS) for (let i = 1; i < wall.points.length; i++) {
    const a = wall.points[i - 1], b = wall.points[i], length = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / length, nz = (b.x - a.x) / length;
    for (let run = 0.4; run < length; run += 0.8) {
      const side = random.next() < 0.5 ? -1 : 1;
      const x = a.x + (b.x - a.x) * run / length + nx * 0.75 * side, z = a.z + (b.z - a.z) * run / length + nz * 0.75 * side;
      put(plan.ferns, x, z, random.range(0.8, 1.3));
      put(plan.flowers, x + 0.24, z, random.range(1, 1.5));
    }
  }
  for (const rock of OUTCROPS) for (let i = 0; i < 9; i++) {
    const a = i * 2.399, x = rock.x + Math.sin(a) * (rock.sx + 0.35), z = rock.z + Math.cos(a) * (rock.sz + 0.35);
    put(plan.ferns, x, z, random.range(1.1, 1.7));
  }
}
