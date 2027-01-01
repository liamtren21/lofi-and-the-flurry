import { LIGHT } from '../config.js';
import type { ForestMap } from '../world/forest-map.js';
import { clamp, smoothstep } from '../util/math.js';
import { hash2 } from '../util/random.js';
import { treeLeans, treeTall } from '../world/tree-form.js';

/** A tree's crown as the moon sees it: where its leaves hang (x, z), how wide they spread and how high up they are. */
export interface Crown { x: number; z: number; radius: number; height: number }

const crowns = new WeakMap<ForestMap, readonly Crown[]>();

/**
 * Every tree's crown, as `ForestView` grows it: its oak form (the forms' crowns are about one size) scaled per tree (`treeTall`), its crown leaned off the nearest
 * trail so the sky opens above the paths (`treeLeans`, the same lean the trees' shader bends them by: it grows with the
 * square of the height, so a crown six metres up has taken about three quarters of it, scaled with the tree). Worked
 * out once per map (the moon's shade and the falling leaves share it; read only).
 */
export function crownsOf(map: ForestMap): readonly Crown[] {
  let list = crowns.get(map);
  if (list) return list;
  const lean = treeLeans(map);
  list = map.trees.map((tree, index) => ({
    x: tree.x + lean[index * 2] * 0.75 * tree.scale, z: tree.z + lean[index * 2 + 1] * 0.75 * tree.scale,
    radius: LIGHT.canopy.radius * tree.scale, height: LIGHT.canopy.height * tree.scale * treeTall(index),
  }));
  crowns.set(map, list);
  return list;
}

/** How much wider (and, below, how much fainter) a crown's shadow gets over the length the moon throws it: the penumbra of a big, high caster. */
const SPREAD = 0.25;
const FADE = 0.3;
/** Metres per lattice cell of the two leaf noises that open gaps in the shade: broad clumps and small coins of moonlight. */
const CLUMP = 1.9;
const COIN = 0.95;

/** Value noise (0..1) on a lattice of `cell` metres whose corner values are hashed once, instead of four times per texel. */
class Lattice {
  private readonly values: Float32Array;
  private readonly columns: number;

  constructor(private readonly cell: number, width: number, depth: number, seed: number) {
    this.columns = Math.ceil(width / cell) + 2;
    const rows = Math.ceil(depth / cell) + 2;
    this.values = new Float32Array(this.columns * rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < this.columns; i++) this.values[j * this.columns + i] = hash2(i, j, seed);
  }

  /** Smooth between the lattice values, at (x, z) metres from the mask's corner (never negative). */
  at(x: number, z: number): number {
    const u = x / this.cell, v = z / this.cell, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv), k = j * this.columns + i, values = this.values;
    const top = values[k] + (values[k + 1] - values[k]) * su, bottom = values[k + this.columns] + (values[k + this.columns + 1] - values[k + this.columns]) * su;
    return top + (bottom - top) * sv;
  }
}

/**
 * Bake the canopies' dappled shadows of the low moon into the mask's moon channel (G) of `data`, beside the buildings'
 * (the stronger of the two wins). Each crown throws a soft capsule of shade from the ground under it along `away` (the
 * direction the moon's light travels over the ground, a unit vector), `LIGHT.canopy.cast` metres per metre of its
 * height, widening and fading as it goes. Where capsules overlap the leaves close up (the shade saturates instead of
 * adding), then a noise of leaf clumps and small coins opens gaps for the moon to leak through: dense woods read
 * dappled, edges and clearings read bright. The ground and plants that read the mask dim only their moonlight by it.
 */
export function bakeCanopy(data: Uint8Array, columns: number, rows: number, texel: number, minX: number, minZ: number,
  crowns: readonly Crown[], awayX: number, awayZ: number): void {
  if (!crowns.length) return;
  const { cast, density, strength, gaps } = LIGHT.canopy;
  // The crowns are broad and soft: their leaves are summed on a grid of nodes twice as far apart as the mask's texels
  // (a quarter of the visits) and read back bilinearly.
  const step = texel * 2, nodeColumns = Math.ceil(columns / 2) + 2, nodeRows = Math.ceil(rows / 2) + 2, leaves = new Float32Array(nodeColumns * nodeRows);
  for (const crown of crowns) {
    const length = crown.height * cast, vx = awayX * length, vz = awayZ * length, lengthSq = Math.max(1e-6, length * length);
    const reach = crown.radius * (1 + SPREAD);
    const c0 = Math.max(0, Math.floor((Math.min(crown.x, crown.x + vx) - reach - minX) / step)), c1 = Math.min(nodeColumns - 1, Math.ceil((Math.max(crown.x, crown.x + vx) + reach - minX) / step));
    const r0 = Math.max(0, Math.floor((Math.min(crown.z, crown.z + vz) - reach - minZ) / step)), r1 = Math.min(nodeRows - 1, Math.ceil((Math.max(crown.z, crown.z + vz) + reach - minZ) / step));
    for (let row = r0; row <= r1; row++) {
      const dz = minZ + row * step - crown.z;
      for (let column = c0, index = row * nodeColumns + c0; column <= c1; column++, index++) {
        const dx = minX + column * step - crown.x;
        // Nearest point on the capsule's spine, how far along the throw it is, and the squared distance to it.
        const along = clamp((dx * vx + dz * vz) / lengthSq, 0, 1), ex = dx - vx * along, ez = dz - vz * along;
        const wide = crown.radius * (1 + SPREAD * along), u = (ex * ex + ez * ez) / (wide * wide);
        if (u >= 1) continue;
        const soft = 1 - u;
        leaves[index] += soft * soft * (1 - FADE * along);
      }
    }
  }
  const clump = new Lattice(CLUMP, columns * texel, rows * texel, 61), coin = new Lattice(COIN, columns * texel, rows * texel, 62);
  for (let row = 0; row < rows; row++) {
    // A texel centre sits a quarter or three quarters of the way between two nodes, whichever side of the pair it is on.
    const base = (row >> 1) * nodeColumns, wz = row & 1 ? 0.75 : 0.25, z = (row + 0.5) * texel;
    for (let column = 0, index = row * columns; column < columns; column++, index++) {
      const k = base + (column >> 1), wx = column & 1 ? 0.75 : 0.25;
      const top = leaves[k] + (leaves[k + 1] - leaves[k]) * wx, bottom = leaves[k + nodeColumns] + (leaves[k + nodeColumns + 1] - leaves[k + nodeColumns]) * wx;
      const shut = top + (bottom - top) * wz;
      if (shut < 0.004) continue;
      // 0 where the leaves are shut, 1 where a gap lets the moon through.
      const x = (column + 0.5) * texel, noise = clump.at(x, z) * 0.65 + coin.at(x, z) * 0.35;
      const dim = strength * (1 - Math.exp(-density * shut)) * (1 - gaps * smoothstep(0.54, 0.76, noise));
      const o = index * 4 + 1, byte = (dim * 255 + 0.5) | 0;
      if (byte > data[o]) data[o] = byte;
    }
  }
}
