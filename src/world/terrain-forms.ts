import { segmentDistance, smoothstep } from '../util/math.js';
import { valueNoise } from '../util/random.js';

interface Landform { x: number; z: number; rx: number; rz: number; rise: number; plateau: number }

/**
 * Broad, authored grades: the harvest terraces, well saddle and the two high woodland clearings. Each falls from its
 * plateau to its rim, and with its rise that band sets its steepest slope (about 1.5 × rise ÷ band): kept near 0.4
 * (22°), so they read as hills and shelves a crowd climbs, not mesas with cliff sides (Oct 6 2026, Ricardo: "bumps,
 * hills and elevated terrain ... not optimal"; the Well House's terrace rose 4.6 m inside 7 m, 43°).
 */
const TERRACES: readonly Landform[] = [
  // The first vista: the cup on a mossy shelf, a lower stream crossing, and a cottage above the far bank.
  { x: -6.2, z: 10.3, rx: 6.4, rz: 8, rise: 1.2, plateau: 0.3 },
  { x: 7.8, z: -15.8, rx: 13, rz: 13, rise: 2.6, plateau: 0.3 },
  { x: -24, z: 12, rx: 13, rz: 12, rise: 0.9, plateau: 0.45 },
  { x: 23, z: 10, rx: 13, rz: 12, rise: 1.4, plateau: 0.45 },
  { x: -3, z: -10, rx: 14, rz: 14, rise: 1.8, plateau: 0.35 },
  { x: -35, z: -29, rx: 17, rz: 18, rise: 2.5, plateau: 0.42 },
  { x: 32, z: -33, rx: 16, rz: 17, rise: 2.6, plateau: 0.4 },
  { x: 2, z: -50, rx: 14, rz: 13, rise: -1.15, plateau: 0.35 },
];

/** Ridges separate vistas; the paths remain gentle cuts through their toes. Broad and low enough to stay near 0.45. */
const RIDGES: readonly Landform[] = [
  { x: -8, z: 19, rx: 6.5, rz: 10, rise: 1.3, plateau: 0.15 },
  { x: 6.8, z: 10, rx: 8, rz: 11, rise: 1.8, plateau: 0.2 },
  { x: -10, z: 1, rx: 9, rz: 10, rise: 2, plateau: 0.18 },
  { x: 15, z: -20, rx: 11, rz: 18, rise: 2.6, plateau: 0.2 },
  { x: -17, z: -26, rx: 10.5, rz: 15, rise: 2.4, plateau: 0.2 },
  { x: -45, z: 7, rx: 12, rz: 19, rise: 2.6, plateau: 0.25 },
  { x: 44, z: -9, rx: 13.5, rz: 17, rise: 3, plateau: 0.22 },
];

/**
 * The forms' heights at (x, z). Each outline wanders by up to `wander` of its radius with a slow noise (lobes and bays
 * a few metres across), so no hill is a drawn ellipse with an even rim.
 */
function contribution(forms: readonly Landform[], x: number, z: number, seed: number, wander = 0.3): number {
  let height = 0;
  const reach = 1 + (valueNoise(x / 9, z / 9, seed) - 0.5) * wander;
  for (const form of forms) {
    const dx = (x - form.x) / form.rx, dz = (z - form.z) / form.rz, d2 = dx * dx + dz * dz;
    if (d2 * reach * reach < 1) height += form.rise * (1 - smoothstep(form.plateau, 1, Math.sqrt(d2) * reach));
  }
  return height;
}

/** Baked into the shared CPU height grid, so models, water, movement and lighting agree on the new terrain. */
export function authoredHeight(x: number, z: number, trail: number, clearing: number): number {
  // A trail through a ridge's toe runs in a broad cut, not a notch with a steep shoulder.
  const trailCut = 0.32 + smoothstep(0.4, 8, trail) * 0.68;
  const ridges = contribution(RIDGES, x, z, 4441) * trailCut * (1 - clearing * 0.6);
  const horizon = smoothstep(46, 72, Math.abs(x)) * 5 + smoothstep(57, 78, -z) * 4;
  return contribution(TERRACES, x, z, 4443) + ridges + horizon;
}

/** Open views between the first trail, the bridge and the cottage. Trees frame these views from the banks. */
export function vistaClearance(x: number, z: number): boolean {
  return segmentDistance(x, z, 0, 23, -2, 3) < 5.6
    || segmentDistance(x, z, -2, 8, 7.8, -15.8) < 6.5
    || segmentDistance(x, z, -1, -3, 2, -31) < 4.8;
}
