import * as THREE from 'three';
import type { Point } from '../world/forest-map.js';
import type { Footprint } from '../world/props.js';
import { bakeCanopy, type Crown } from './canopy-shadows.js';
import { hypot2, smoothstep } from '../util/math.js';
import { dataTexture } from './data-texture.js';

/** Metres per texel of the shadow mask, and the most a long moon shadow is drawn out. */
const TEXEL = 0.4;
const LONGEST = 9;

/**
 * Where the buildings and the trees shade the ground, baked once: R a soft contact darkening hugging every wall (it
 * dims every light), G the long shadow falling away from the low moon, fading as it stretches (it dims only the
 * moon), the buildings' and the canopies' dappled shade together (see `bakeCanopy`, which takes the `crowns`), and B
 * the village footpaths (the ground paves them). Four bytes per texel over the whole map, apron included (the trees
 * grow to its edge); the ground and the plants on it read it as `NightRender.shade` and `NightRender.paths`.
 */
export function propShadowMask(footprints: readonly Footprint[], paths: readonly { points: readonly Point[]; width: number }[], moon: THREE.Vector3,
  minX: number, minZ: number, maxX: number, maxZ: number, crowns: readonly Crown[] = []): { texture: THREE.DataTexture; params: THREE.Vector4 } {
  const columns = Math.ceil((maxX - minX) / TEXEL), rows = Math.ceil((maxZ - minZ) / TEXEL), data = new Uint8Array(columns * rows * 4);
  // The shadow falls away from the moon, along the ground.
  const away = hypot2(moon.x, moon.z), ax = -moon.x / away, az = -moon.z / away, slope = moon.y / away;
  for (const print of footprints) {
    const length = Math.min(LONGEST, print.height / slope), cos = Math.cos(print.yaw), sin = Math.sin(print.yaw);
    const reach = hypot2(print.halfWidth, print.halfDepth) + 1.6;
    const x0 = Math.min(print.x - reach, print.x + ax * length - reach), x1 = Math.max(print.x + reach, print.x + ax * length + reach);
    const z0 = Math.min(print.z - reach, print.z + az * length - reach), z1 = Math.max(print.z + reach, print.z + az * length + reach);
    const c0 = Math.max(0, Math.floor((x0 - minX) / TEXEL)), c1 = Math.min(columns - 1, Math.ceil((x1 - minX) / TEXEL));
    const r0 = Math.max(0, Math.floor((z0 - minZ) / TEXEL)), r1 = Math.min(rows - 1, Math.ceil((z1 - minZ) / TEXEL));
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      const px = minX + (column + 0.5) * TEXEL, pz = minZ + (row + 0.5) * TEXEL;
      // Contact: dark right against the wall, gone two metres out.
      const outside = boxDistance(px - print.x, pz - print.z, cos, sin, print.halfWidth, print.halfDepth);
      const contact = 0.75 * (1 - smoothstep(-0.1, 2.0, outside)) ** 1.5;
      let shade = 0;
      // The moon's shadow: the footprint swept away from the moon, softening and fading toward its far end.
      for (let t = 0.4; t <= length; t += 0.4) {
        const d = boxDistance(px - ax * t - print.x, pz - az * t - print.z, cos, sin, print.halfWidth, print.halfDepth), soft = 0.15 + t * 0.06;
        const inside = 1 - smoothstep(-soft, soft, d);
        if (inside > 0) shade = Math.max(shade, inside * 0.62 * (1 - smoothstep(length * 0.35, length, t)));
      }
      const index = (row * columns + column) * 4;
      data[index] = Math.max(data[index], Math.round(contact * 255));
      data[index + 1] = Math.max(data[index + 1], Math.round(Math.min(1, shade) * 255));
    }
  }
  bakeCanopy(data, columns, rows, TEXEL, minX, minZ, crowns, ax, az);
  bakePaths(data, paths, columns, rows, minX, minZ);
  const texture = dataTexture(data, columns, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  return { texture, params: new THREE.Vector4(minX, minZ, 1 / (columns * TEXEL), 1 / (rows * TEXEL)) };
}

/** Signed distance from a point (relative to the box centre) to a box turned by `yaw` (negative inside). */
function boxDistance(dx: number, dz: number, cos: number, sin: number, halfWidth: number, halfDepth: number): number {
  const u = Math.abs(dx * cos - dz * sin) - halfWidth, v = Math.abs(dx * sin + dz * cos) - halfDepth;
  return hypot2(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0);
}


/** Paths into channel B: soft-edged, their edges wandering a little as trodden paths do. */
function bakePaths(data: Uint8Array, paths: readonly { points: readonly Point[]; width: number }[], columns: number, rows: number, minX: number, minZ: number): void {
  // Blend signed distances before cutting the snow edge. Treat a bent path as
  // one stroke so an extra waypoint never changes the width of its paving.
  const field=new Float32Array(columns*rows).fill(4);
  const stroke=new Float32Array(field.length).fill(4);
  const touched:number[]=[];
  for (const path of paths) {
    for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1], b = path.points[i], half = path.width / 2 + 1.5, vx = b.x - a.x, vz = b.z - a.z, length2 = vx * vx + vz * vz;
    if(length2<1e-8)continue;
    const c0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - half - minX) / TEXEL)), c1 = Math.min(columns - 1, Math.ceil((Math.max(a.x, b.x) + half - minX) / TEXEL));
    const r0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - half - minZ) / TEXEL)), r1 = Math.min(rows - 1, Math.ceil((Math.max(a.z, b.z) + half - minZ) / TEXEL));
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      const px = minX + (column + 0.5) * TEXEL, pz = minZ + (row + 0.5) * TEXEL;
      const t = Math.max(0, Math.min(1, ((px - a.x) * vx + (pz - a.z) * vz) / length2));
      const index=row*columns+column;
      const d=hypot2(px-a.x-vx*t,pz-a.z-vz*t)-path.width/2;
      if(stroke[index]===4)touched.push(index);
      stroke[index]=Math.min(stroke[index],d);
    }
    }
    for(const index of touched){
      const a=field[index],b=stroke[index],radius=1.17;
      const overlap=Math.max(0,radius-Math.abs(a-b));
      field[index]=Math.min(a,b)-overlap*overlap/(4*radius);
      stroke[index]=4;
    }
    touched.length=0;
  }
  for(let i=0;i<field.length;i++){
    if(field[i]>.6)continue;
    const x=minX+(i%columns+.5)*TEXEL,z=minZ+(Math.floor(i/columns)+.5)*TEXEL;
    const edge=field[i]+Math.sin(x*1.47+z*.85)*.042+Math.sin(x*.7-z*1.3)*.032;
    data[i*4+2]=Math.round((1-smoothstep(-.33,.29,edge))*255);
  }
}
