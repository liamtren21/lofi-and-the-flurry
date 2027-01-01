import type { Landmark, Trail } from './forest-map.js';
import { spreadAll } from './stretch.js';

/** (Authored where they stood; south of the garden they lie further apart now: `spread`.) */
export const LANDMARKS: Landmark[] = spreadAll([
  { id: 'hearth', name: 'Spring Square', x: 0, z: 30, r: 11 },
  { id: 'bramble', name: 'West Channel', x: -24, z: 12, r: 6.5 },
  { id: 'fence', name: 'East Channel', x: 22, z: 10, r: 6.5 },
  { id: 'well', name: 'Well Junction', x: -2, z: -8, r: 7 },
  { id: 'graves', name: 'Filter Crossing', x: -34, z: -26, r: 8 },
  { id: 'stump', name: 'Orchard Terrace', x: 30, z: -30, r: 7 },
  // Where Well Lane comes down to the river: the teacup's landing.
  { id: 'landing', name: 'The landing', x: 0.6, z: -29.4, r: 5 },
  { id: 'hollow', name: "Spillway Dam", x: 2, z: -50, r: 9 },
]);

export const TRAILS: Trail[] = ([
  // Well Lane runs down to the river's landing; past the water, the Hollow road climbs on from the far landing.
  { id: 'north', width: 2.6, points: [{ x: 0, z: 24 }, { x: -1, z: 12 }, { x: -3, z: 1 }, { x: -2, z: -8 }, { x: 2, z: -22 }, { x: 1.2, z: -32.6 }] },
  { id: 'hollow', width: 2.6, points: [{ x: 1.5, z: -40.6 }, { x: 1.8, z: -43.6 }, { x: 2, z: -46 }] },
  { id: 'west', width: 2.3, points: [{ x: -2, z: 15 }, { x: -12, z: 13 }, { x: -24, z: 12 }, { x: -30, z: 0 }, { x: -33, z: -14 }, { x: -34, z: -26 }] },
  { id: 'east', width: 2.3, points: [{ x: 1, z: 19 }, { x: 12, z: 14 }, { x: 22, z: 10 }, { x: 27, z: -4 }, { x: 30, z: -18 }, { x: 30, z: -30 }] },
  { id: 'cottage', width: 1.6, points: [{ x: -2, z: -7 }, { x: 2.5, z: -7.5 }, { x: 5, z: -10 }, { x: 6.9, z: -12.2 }] },
] as Trail[]).map(trail => ({ ...trail, points: spreadAll(trail.points) }));

