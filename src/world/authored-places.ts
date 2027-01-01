import type { Circle, Point } from './forest-map.js';
import { spreadAll } from './stretch.js';

export type PlaceKind = 'gateway' | 'cart' | 'well' | 'graves' | 'stump' | 'picnic' | 'supplies';
export interface AuthoredPlace { kind: PlaceKind; name: string; x: number; z: number; yaw: number }
export interface GardenWall { points: readonly Point[]; height: number; seed: number }
interface Outcrop { x: number; z: number; sx: number; sy: number; sz: number; yaw: number }

export const GRAVE_MARKERS = [
  { x: -3.05, z: 0.4, width: 0.65, height: 1.05, lean: -0.13, pointed: false },
  { x: -1.7, z: -0.75, width: 0.83, height: 1.5, lean: 0.08, pointed: true },
  { x: 0.1, z: 0.72, width: 0.86, height: 1.63, lean: -0.06, pointed: false },
  { x: 1.85, z: -0.45, width: 0.62, height: 1.22, lean: 0.16, pointed: true },
  { x: 3, z: 1.05, width: 0.72, height: 0.82, lean: -0.24, pointed: false },
] as const;

/** Each set has a purpose and a silhouette, composed at the edge of a working clearing. */
export const AUTHORED_PLACES: readonly AuthoredPlace[] = spreadAll([
  { kind: 'gateway', name: 'Kottar village gate', x: 0, z: 21.7, yaw: 0 },
  { kind: 'cart', name: 'Spare filter cart', x: -7.9, z: 24.1, yaw: -0.4 },
  { kind: 'supplies', name: 'The Keeper’s stores', x: 4.4, z: 26.1, yaw: -0.55 },
  { kind: 'picnic', name: 'The forgotten picnic', x: -8.6, z: 10.4, yaw: 0.25 },
  { kind: 'well', name: 'The old wishing well', x: -6.9, z: -11.8, yaw: 0.3 },
  { kind: 'cart', name: 'Valley supply cart', x: 31, z: 10, yaw: -0.75 },
  { kind: 'graves', name: 'The moon garden', x: -36, z: -32.8, yaw: -0.1 },
  { kind: 'stump', name: 'The hollow elder', x: 35, z: -35, yaw: -0.35 },
]);

export const GARDEN_WALLS: readonly GardenWall[] = ([
  { points: [{ x: -4.2, z: 12 }, { x: -4.5, z: 9 }, { x: -5.1, z: 7.8 }], height: 0.65, seed: 18 },
  { points: [{ x: 4.4, z: 12.5 }, { x: 3.5, z: 9.5 }, { x: 4.1, z: 7 }], height: 0.72, seed: 19 },
  { points: [{ x: -5.7, z: 27 }, { x: -6.5, z: 22 }, { x: -5.1, z: 19.5 }], height: 0.62, seed: 11 },
  { points: [{ x: 5.2, z: 24.8 }, { x: 5.7, z: 21.8 }, { x: 4.3, z: 19.3 }], height: 0.55, seed: 12 },
  { points: [{ x: -13, z: 4.8 }, { x: -9, z: 3.8 }, { x: -6.4, z: 3.1 }], height: 0.8, seed: 13 },
  { points: [{ x: -10.5, z: -13 }, { x: -8.3, z: -16 }, { x: -3.5, z: -16.5 }], height: 0.85, seed: 14 },
  { points: [{ x: -43, z: -33 }, { x: -39, z: -36.5 }, { x: -34, z: -37 }, { x: -29.5, z: -34.5 }], height: 1, seed: 15 },
  { points: [{ x: 26, z: -36 }, { x: 30, z: -39 }, { x: 35, z: -39 }], height: 0.8, seed: 16 },
  { points: [{ x: 29, z: 19.6 }, { x: 26.2, z: 18.8 }, { x: 23.7, z: 17.2 }], height: 0.55, seed: 17 },
] as GardenWall[]).map(wall => ({ ...wall, points: spreadAll(wall.points) }));

export const OUTCROPS: readonly Outcrop[] = spreadAll([
  { x: 5.6, z: 10.7, sx: 1.8, sy: 1.4, sz: 1.5, yaw: 0.3 },
  { x: -10.6, z: 2.5, sx: 2.4, sy: 1.4, sz: 1.7, yaw: 0.3 },
  { x: -12.6, z: 0, sx: 2.6, sy: 2, sz: 1.5, yaw: -0.4 },
  { x: -40.7, z: -20.6, sx: 2.3, sy: 1.8, sz: 1.5, yaw: 0.2 },
  { x: 13.9, z: -21, sx: 2.5, sy: 2.8, sz: 1.8, yaw: 0.1 },
]);

/** Collision follows the visible solid pieces, including the open space under the gateway. */
function footprints(): Circle[] {
  const circles: Circle[] = [];
  const local = (p: AuthoredPlace, x: number, z: number, r: number): void => {
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    circles.push({ x: p.x + x * c + z * s, z: p.z - x * s + z * c, r });
  };
  for (const p of AUTHORED_PLACES) {
    switch (p.kind) {
      case 'gateway': local(p, -2.65, 0, 0.72); local(p, 2.65, 0, 0.72); break;
      case 'cart':
        local(p, 0, -0.5, 1.25); local(p, 0, 0.9, 1.15);
        local(p, -1.95, -0.6, 0.55); local(p, 1.7, 0.7, 0.5);
        local(p, -0.6, 2, 0.2); local(p, 0.6, 2, 0.2);
        break;
      case 'well': local(p, 0, 0, 1.65); local(p, 1.82, 0.8, 0.34); break;
      case 'graves':
        for (const marker of GRAVE_MARKERS) local(p, marker.x, marker.z, marker.width * 0.6 + 0.1);
        for (const side of [-1, 1]) {
          local(p, side * 4.15, -0.2, 0.35);
          for (let i = 0; i < 9; i++) local(p, side * (0.55 + i * 0.35), -1.7, 0.15);
        }
        break;
      case 'stump':
        for (let i = 0; i <= 15; i++) {
          const a = 0.8 + i / 15 * (Math.PI * 2 - 1.6);
          local(p, Math.sin(a) * 1.85, Math.cos(a) * 1.85, 0.47);
        }
        break;
      case 'picnic': local(p, 0, 0, 1.15); local(p, -0.65, -1.9, 0.55); break;
      case 'supplies': local(p, -0.45, 0, 0.65); local(p, 0.65, 0.3, 0.58); break;
    }
  }
  for (const wall of GARDEN_WALLS) for (let i = 1; i < wall.points.length; i++) {
    const a = wall.points[i - 1], b = wall.points[i], steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5);
    for (let k = 0; k <= steps; k++) circles.push({ x: a.x + (b.x - a.x) * k / steps, z: a.z + (b.z - a.z) * k / steps, r: 0.3, low: wall.height });
  }
  for (const rock of OUTCROPS) circles.push({ x: rock.x, z: rock.z, r: Math.max(rock.sx, rock.sz) * 0.85 });
  return circles;
}
export const PLACE_FOOTPRINTS: readonly Circle[] = footprints();

export function authoredClearance(x: number, z: number, margin = 1.1): boolean {
  for (const p of PLACE_FOOTPRINTS) if ((x - p.x) ** 2 + (z - p.z) ** 2 < (p.r + margin) ** 2) return true;
  // Reserve the hollow's floor as well as its walls when planting trees and undergrowth.
  for (const p of AUTHORED_PLACES) if (p.kind === 'stump' && (x - p.x) ** 2 + (z - p.z) ** 2 < 2.1 ** 2) return true;
  return false;
}
