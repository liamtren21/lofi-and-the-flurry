import type { Pond, Point, Trail } from './forest-map.js';
import { fbm, valueNoise } from '../util/random.js';
import { clamp, lerp, smoothstep } from '../util/math.js';
import { authoredHeight } from './terrain-forms.js';
import { spreadAll } from './stretch.js';

/** The woods' seed: the land's noise, and everything seeded from it in `ForestMap`. */
export const SEED = 1031;

/** The brook north of the Hearth: it rises in the west woods, passes under the north trail and runs into the pond. */
export const STREAM_PATH: Point[] = spreadAll([
  { x: -14.5, z: 9.6 }, { x: -11, z: 8.4 }, { x: -7.8, z: 7.6 }, { x: -4.6, z: 6.7 }, { x: -2.05, z: 6.2 },
  { x: 0.8, z: 5.6 }, { x: 3.2, z: 4.2 }, { x: 4.1, z: 1.6 }, { x: 3.9, z: -0.4 },
]);
export const STREAM_HALF = 0.85;

/**
 * The river round the Hollow: it comes out of the west woods, bends south under the Gloam's Hollow and runs off east,
 * in the low ground at the foot of the graves' rise and the stump's ridge. Too deep to wade and with no bridge, it cuts
 * the Hollow off from the rest of the woods (the Gloam wades it); the old teacup, pushed down to its landing, is the
 * ferry (`src/items/teacup.ts`).
 */
export const RIVER_PATH: Point[] = spreadAll([
  { x: -64, z: -49.5 }, { x: -52, z: -48.5 }, { x: -40, z: -48 }, { x: -30, z: -47 }, { x: -21, z: -44.5 }, { x: -14, z: -41 },
  { x: -7, z: -37.8 }, { x: 0, z: -36.6 }, { x: 7, z: -37.4 }, { x: 13, z: -40 }, { x: 19, z: -43.5 }, { x: 26, z: -46.5 },
  { x: 36, z: -48 }, { x: 48, z: -48.5 }, { x: 64, z: -49 },
]);
export const RIVER_HALF = 3.6;
/** The land falls toward the river's water this steeply past its edge (rise over run), so its banks are slopes, not cliffs. */
const RIVER_BANK = 0.38;
/**
 * How far from its middle the river's valley reaches (metres): far enough that its sides stand over every hill there,
 * so the valley never ends in a step (at 15.6 m its sides were lower than the graves' and the stump's rises: a cliff
 * ran round that circle).
 */
export const RIVER_VALLEY = RIVER_HALF + 26;
/** The hollow round a pond: how far past its water the ground eases down toward it (metres; see `height`). */
const POND_SHORE = { metres: 4.5, perMetre: 2.4, most: 8 } as const;

/**
 * Trails are cut level across into the slopes they run along: within `inside` metres of the tread the ground takes the
 * trail's own height (the land under its centreline, smoothed along it over `smooth` metres), easing back into the
 * hillside by `outside`, so a path is a shelf with a cut bank above and a fill below, never a tilted strip. A trail
 * that starts or ends on another meets its height over `join` metres.
 */
export const GRADE = { inside: 0.4, outside: 6, smooth: 3.2, step: 1, join: 8 } as const;

/** Ponds and puddles beside the trails; their basins are carved into the ground. */
export const PONDS: Omit<Pond, 'level'>[] = spreadAll([
  { x: 6.5, z: 21, rx: 1.5, rz: 1.0, yaw: 0.3 },
  { x: 3.6, z: -1.6, rx: 1.7, rz: 1.15, yaw: -0.4 },
  // (Clear of the east trail: it used to lap over the path and close it at the Crooked Fence.)
  { x: 29.2, z: 4.9, rx: 2.3, rz: 1.4, yaw: 0.6 },
  { x: -42, z: -12, rx: 5.2, rz: 3.4, yaw: 0.4 },
  { x: 36.5, z: -21.5, rx: 3.1, rz: 2.2, yaw: -0.2 },
  { x: -9.5, z: -25, rx: 2.6, rz: 1.8, yaw: 1.1 },
]);

/** The lower of `a` and `b`, rounded over `k` where they are close (the polynomial smooth minimum): never above either. */
function smoothMin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** The land before trails are graded and worn into it. */
export function rawLand(x: number, z: number, trail: number, clearing: number): number {
  const roll = fbm(x / 26, z / 26, SEED) * 2.3 + valueNoise(x / 7, z / 7, SEED + 5) * 0.32 + valueNoise(x / 2.6, z / 2.6, SEED + 6) * 0.07;
  const open = Math.max(clearing, 1 - smoothstep(1.5, 6, trail) * 0.7);
  return roll * lerp(1, 0.3, open) - clearing * 0.2 + authoredHeight(x, z, trail, clearing);
}

/**
 * The land before ponds are carved in, from its raw height and the nearest trail's graded height: cut level across into
 * the hillside near a trail (see GRADE), worn a little down with a low lip along each side, higher in places, gone in
 * others: a worn way, not a trench between berms (half a metre down between 0.85 m banks read as a ditch from the play
 * camera).
 */
export function landFrom(raw: number, graded: number, x: number, z: number, trail: number, clearing: number): number {
  const land = lerp(raw, graded, 1 - smoothstep(GRADE.inside, GRADE.outside, trail));
  const worn = -0.3 * (1 - smoothstep(-0.3, 2.2, trail));
  const bank = 0.42 * smoothstep(0.4, 2.4, trail) * (1 - smoothstep(3, 7.5, trail)) * (0.35 + 0.65 * valueNoise(x / 6, z / 6, SEED + 7));
  return land + (worn + bank) * (1 - clearing * 0.8);
}

/**
 * A pond's hollow and basin cut into `height`, `d` the distance from its centre in units of its own radius. A pond lies
 * in a hollow: the ground round it eases down toward its water, so on a hillside its high bank is a slope instead of a
 * wall over the water. The hollow reaches `POND_SHORE.metres` past the water, and further the higher the ground stands
 * over it (`perMetre` of reach for each metre of height, up to `most`), so its side stays near 0.6; a trail passing
 * there dips with it (kept out, the trail's edge became a step).
 */
export function pondHeight(height: number, pond: Pond, d: number): number {
  const shore = (d - 1) * Math.min(pond.rx, pond.rz), over = height - pond.level - 0.15;
  if (over > 0 && shore < POND_SHORE.most) {
    const reach = clamp(over * POND_SHORE.perMetre, POND_SHORE.metres, POND_SHORE.most);
    height -= over * (1 - smoothstep(0.3, reach, shore));
  }
  // A flat floor out to 0.8 and a bank that meets the surface near 1.2: the metre-grid ground mesh then stays
  // well under the water wherever the water view draws it (its edge fades out by 1.03).
  if (d < 1.4) height = lerp(height, Math.min(height, pond.level - 0.4), 1 - smoothstep(0.8, 1.3, d));
  return height;
}

/** The brook's channel cut into `height`: the same profile across its width, `distance` from its centreline, `level` its water. */
export function streamHeight(height: number, level: number, distance: number): number {
  return lerp(height, Math.min(height, level - 0.38), 1 - smoothstep(0.8, 1.3, distance / STREAM_HALF));
}

/**
 * The river cut into `height`: the land slopes down to its banks (a valley, not a gorge where it cuts through a rise),
 * rounded where the valley's side meets the land instead of a crease, and its channel is deep (no wading across).
 */
export function riverHeight(height: number, level: number, distance: number): number {
  height = smoothMin(height, level + 0.3 + Math.max(0, distance - RIVER_HALF) * RIVER_BANK, 1.2);
  height = lerp(height, Math.min(height, level - 0.95), 1 - smoothstep(0.75, 1.15, distance / RIVER_HALF));
  return height;
}

/** A path smoothed (Catmull-Rom) into a point every 0.6 m or so, ending on the path's last point. */
export function smoothPath(path: readonly Point[]): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const p0 = path[Math.max(0, i - 1)], p1 = path[i], p2 = path[i + 1], p3 = path[Math.min(path.length - 1, i + 2)];
    const steps = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / 0.6));
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      points.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  points.push({ ...path[path.length - 1] });
  return points;
}

/** The point `distance` metres along a trail (`corners`: its length to each corner). */
export function alongTrail(trail: Trail, corners: number[], distance: number): Point {
  for (let i = 1; i < corners.length; i++) {
    if (distance > corners[i] && i < corners.length - 1) continue;
    const t = clamp((distance - corners[i - 1]) / Math.max(1e-6, corners[i] - corners[i - 1]), 0, 1), a = trail.points[i - 1], b = trail.points[i];
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }
  return trail.points[trail.points.length - 1];
}

/** A trail's raw heights smoothed with a Gaussian along it (see GRADE). */
export function smoothGrade(raw: Float32Array): Float32Array {
  const count = raw.length, heights = new Float32Array(count), sigma = GRADE.smooth / GRADE.step, reach = Math.ceil(sigma * 2.5);
  for (let k = 0; k < count; k++) {
    let sum = 0, weight = 0;
    for (let j = Math.max(0, k - reach); j <= Math.min(count - 1, k + reach); j++) { const w = Math.exp(-((j - k) ** 2) / (2 * sigma * sigma)); sum += raw[j] * w; weight += w; }
    heights[k] = sum / weight;
  }
  return heights;
}

/** A trail's end (`end` 0 the start, 1 the finish) meeting another trail's height `target`, easing into its own over `GRADE.join` metres. */
export function joinGrade(heights: Float32Array, end: number, target: number): void {
  const count = heights.length;
  for (let k = 0; k < count; k++) {
    const from = (end ? (count - 1 - k) : k) * GRADE.step;
    if (from > GRADE.join) continue;
    heights[k] = lerp(target, heights[k], smoothstep(0, GRADE.join, from));
  }
}
