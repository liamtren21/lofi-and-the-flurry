import { winter, winterTone } from './winter-palette.js';
import * as TSL from 'three/tsl';

// Use the geometric slope, never the detail normal: timber cracks and roof tiles stay buried.
// Stable world coordinates keep the powder line continuous across instances and LOD changes.
export function snowCover(start = 0.06, full = 0.46) {
  const p = TSL.positionWorld;
  const wave = TSL.sin(p.x.mul(3.6).add(p.z.mul(2.2))).mul(0.055)
    .add(TSL.sin(p.z.mul(6.3).sub(p.y.mul(4.1))).mul(0.035));
  const slope = TSL.normalWorldGeometry.y;
  const cover = TSL.smoothstep(start,full,slope.add(wave));
  const powder = TSL.mix(winterTone(winter.shaded),winterTone(winter.powder),
    slope.add(wave).clamp(0,1));
  return {cover,powder};
}
