import * as THREE from 'three';
import { valueNoise } from '../util/random.js';
import { clamp, smoothstep } from '../util/math.js';
import { HEART_SCALE, heartCage, limb, merged } from './actor-parts.js';
import type { ClothGrid } from './coat-cloth.js';

/**
 * What the imported Snuffer (`snuffer-asset.ts`) still takes from its old hand-built make: the coat's cloth grid (its
 * shape at rest, which the coat's vertices hang on: `coatCloth`, `onCloth`), and the two small things the game adds to
 * the sculpt (the Heart Lantern's cage in its ribs). Body space, metres.
 */

const bell = (x: number, centre: number, width: number): number => Math.exp(-(((x - centre) / width) ** 2));

/** P2's coat from its long hem to collar ([r, y] in body space), and its open front (radians). */
// The old short coat began at the waist: every vertex below it sampled one hem
// row. Cover the imported garment's full length so its tails bend independently.
const PROFILE = new THREE.CatmullRomCurve3([[0.47, -1.0], [0.45, -0.55], [0.38, 0.12], [0.3, 0.8], [0.12, 1.08]].map(([r, y]) => new THREE.Vector3(r, y, 0)), false, 'centripetal');
export const OPEN = 0.62;
const profilePoint = new THREE.Vector3(), here = new THREE.Vector3();

/** The profile's height every 1/256 of the way up it, to find where on it a height is. */
const PROFILE_HEIGHTS = Array.from({ length: 257 }, (_, i) => PROFILE.getPointAt(i / 256, profilePoint).y);

/** Where on the profile (0 hem … 1 collar) it stands `y` high (clamped to its ends). */
function profileAt(y: number): number {
  if (y <= PROFILE_HEIGHTS[0]) return 0;
  if (y >= PROFILE_HEIGHTS[256]) return 1;
  let lo = 0, hi = 256;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (PROFILE_HEIGHTS[mid] < y) lo = mid; else hi = mid; }
  return (lo + (y - PROFILE_HEIGHTS[lo]) / (PROFILE_HEIGHTS[hi] - PROFILE_HEIGHTS[lo])) / 256;
}

/**
 * A point on the coat at `phi` round (0 its front, growing toward +x) and `t` up its profile, into `out`: hunched
 * shoulders and a hump, folds deepening toward the torn hem, lapels, one shoulder slumped.
 */
function coatSurface(phi: number, t: number, out: THREE.Vector3): void {
  PROFILE.getPointAt(clamp(t, 0, 1), profilePoint);
  const r0 = profilePoint.x, y0 = profilePoint.y, s = Math.sin(phi), c = Math.cos(phi);
  let r = r0 * (1 + 0.2 * s * s * smoothstep(0.7, 0.97, y0)) * (1 + 0.07 * Math.max(0, -c) * bell(y0, 0.85, 0.15));
  const depth = 0.009 + 0.052 * (1 - smoothstep(0.15, 0.95, y0)), wander = 0.35 * Math.sin(y0 * 3.1 + 1.3);
  const f = 0.55 * Math.sin(phi * 7 + wander + 0.4) + 0.3 * Math.sin(phi * 12 - wander * 1.6 + 2.1) + 0.15 * Math.sin(phi * 19 + y0 * 4);
  r += Math.sign(f) * Math.abs(f) ** 0.8 * depth;
  const edge = Math.max(0, 1 - Math.min(phi - OPEN, Math.PI * 2 - OPEN - phi) / 0.2);
  r += 0.032 * edge * smoothstep(0.55, 0.95, y0);
  const hem = 1 - smoothstep(0, 0.12, t);
  const tongue = 0.045 + 0.05 * Math.max(0, Math.sin(phi * 9 + 0.6)) + 0.03 * Math.max(0, Math.sin(phi * 23 + 1.7)) + 0.03 * (valueNoise(phi * 7, 3.7, 811) * 0.5 + 0.5);
  r *= 1 + 0.035 * hem;
  out.set(r * s, y0 - tongue * hem - s * 0.03 * smoothstep(0.85, 1.0, y0), r * c);
}

/**
 * The coat's cloth (see `CoatCloth`): a grid of `columns` round its open front to back and round, `rows` from the hem
 * up its profile; sewn to the body where it is higher than `sewn` (the shoulders and the collar).
 */
export const COAT_GRID = { columns: 25, rows: 12, sewn: 0.88 } as const;

/** The coat's cloth at rest. */
export function coatCloth(): ClothGrid {
  const { columns, rows } = COAT_GRID, rest = new Float32Array(columns * rows * 3), pinned = new Uint8Array(columns * rows);
  const slack = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const i = row * columns + column, t = row / (rows - 1);
    coatSurface(OPEN + (column / (columns - 1)) * (Math.PI * 2 - OPEN * 2), t, here);
    rest[i * 3] = here.x; rest[i * 3 + 1] = here.y; rest[i * 3 + 2] = here.z;
    pinned[i] = PROFILE.getPointAt(t, profilePoint).y >= COAT_GRID.sewn ? 1 : 0;
    // P2's narrow, torn tails can swing freely without stretching away from
    // the coat on a fast cartoon turn. The sewn shoulders remain fixed.
    slack[i] = pinned[i] ? 0 : 0.025 + 0.26 * (1 - t) ** 1.4;
  }
  return { columns, rows, rest, pinned, slack };
}

/** Where on the coat's cloth grid a point of the coat hangs (u round from the open front's right edge, v up it). */
export function onCloth(x: number, y: number, z: number, out: { u: number; v: number }): void {
  let phi = Math.atan2(x, z);
  if (phi < 0) phi += Math.PI * 2;
  out.u = clamp((phi - OPEN) / (Math.PI * 2 - OPEN * 2), 0, 1);
  out.v = profileAt(y);
}

const TWINE = new THREE.Color(0.21, 0.155, 0.085);

/** The Heart Lantern's cage in its ribs, on a cord from the top rib (`cageY` its foot). Vertex coloured. */
export function heartCageInRibs(cageY: number): THREE.BufferGeometry {
  const parts = heartCage(HEART_SCALE).map(part => part.translate(0, cageY, 0.02));
  const top = cageY + 0.37 * HEART_SCALE;
  parts.push(limb([new THREE.Vector3(0, top, 0.02), new THREE.Vector3(0.004, top + 0.06, 0.02), new THREE.Vector3(0, top + 0.13, 0.015)], 0.0055, TWINE, 6, 1));
  return merged(parts);
}

