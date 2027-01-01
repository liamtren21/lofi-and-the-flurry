import { LIGHT } from '../config.js';

/** A trunk as the lights see it: where the tree stands and its trunk radius (a `TreeSpot` fits). */
export interface TrunkSpot { x: number; z: number; trunk: number }
/** The light being splatted: where it burns and how far it reaches. */
interface Flame { x: number; z: number; radius: number }

/** Trunks are filed in square cells of this size (m), so a light reads the few around it instead of the whole forest. */
const CELL = 8;
/** A light hung closer than this (m) outside a trunk's radius sits on the tree, and the tree does not shade it. */
const HUNG = 0.1;

/**
 * Round tree trunks as occluders for the static lights, for the drawn layer only (`LightField.drawn`): gameplay keeps
 * reading the layer without them. Buildings are boxes tested well inside their walls; a trunk is a circle tested almost
 * at its bark (`LIGHT.trunkShadow.inset`), so the lit side of a trunk keeps its light and the long soft shadow starts
 * right behind it.
 *
 * Instead of three rays, the shadow behind a trunk is worked out exactly from the flame's width: seen from a ground
 * point, the trunk's silhouette hides a stretch of the flame (a segment `half` metres either side of its centre,
 * square on to the point), and the lit part of the flame is what is left. That gives a smooth penumbra that widens
 * with distance behind the trunk, with no steps from the number of rays and the same cost per trunk.
 */
export class TrunkShadows {
  private readonly minX: number;
  private readonly minZ: number;
  private readonly columns: number;
  private readonly rows: number;
  /** The trunks in grid order: `order[start[cell] … start[cell + 1]]` index `x`, `z` and `radius`. */
  private readonly start: Int32Array;
  private readonly order: Int32Array;
  private readonly x: Float32Array;
  private readonly z: Float32Array;
  private readonly radius: Float32Array;
  private readonly widest: number;
  /** The trunks near the light being splatted (reused, so a splat allocates nothing) and its flame's half width. */
  private nearX = new Float64Array(64);
  private nearZ = new Float64Array(64);
  private nearRadius = new Float64Array(64);
  private count = 0;
  private half = 0.3;
  private readonly strength = LIGHT.trunkShadow.strength;

  constructor(trunks: readonly TrunkSpot[]) {
    const count = trunks.length;
    this.x = new Float32Array(count); this.z = new Float32Array(count); this.radius = new Float32Array(count);
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, widest = 0;
    for (let i = 0; i < count; i++) {
      const trunk = trunks[i], radius = Math.max(0.1, trunk.trunk - LIGHT.trunkShadow.inset);
      this.x[i] = trunk.x; this.z[i] = trunk.z; this.radius[i] = radius;
      minX = Math.min(minX, trunk.x); maxX = Math.max(maxX, trunk.x); minZ = Math.min(minZ, trunk.z); maxZ = Math.max(maxZ, trunk.z);
      widest = Math.max(widest, radius);
    }
    if (!count) { minX = minZ = maxX = maxZ = 0; }
    this.minX = minX; this.minZ = minZ; this.widest = widest;
    this.columns = Math.floor((maxX - minX) / CELL) + 1; this.rows = Math.floor((maxZ - minZ) / CELL) + 1;
    // Counting sort into cells.
    this.start = new Int32Array(this.columns * this.rows + 1); this.order = new Int32Array(count);
    const cells = new Int32Array(count);
    for (let i = 0; i < count; i++) { cells[i] = this.cell(this.x[i], this.z[i]); this.start[cells[i] + 1]++; }
    for (let i = 0; i < this.columns * this.rows; i++) this.start[i + 1] += this.start[i];
    const fill = this.start.slice(0, this.columns * this.rows);
    for (let i = 0; i < count; i++) this.order[fill[cells[i]]++] = i;
  }

  get size(): number { return this.x.length; }

  /**
   * Pick out the trunks that can shade this light's pool (and size its flame), ready for `shade`. Returns how many; with
   * none, the light needs no trunk tests at all.
   */
  gather(light: Flame): number {
    this.count = 0;
    // Bigger fires are wider flames: softer shadows.
    this.half = LIGHT.trunkShadow.softness * (0.7 + 0.04 * light.radius);
    if (!this.size) return 0;
    const reach = light.radius + this.widest;
    const c0 = Math.max(0, Math.floor((light.x - reach - this.minX) / CELL)), c1 = Math.min(this.columns - 1, Math.floor((light.x + reach - this.minX) / CELL));
    const r0 = Math.max(0, Math.floor((light.z - reach - this.minZ) / CELL)), r1 = Math.min(this.rows - 1, Math.floor((light.z + reach - this.minZ) / CELL));
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      const cell = row * this.columns + column;
      for (let k = this.start[cell]; k < this.start[cell + 1]; k++) {
        const i = this.order[k], radius = this.radius[i], dx = this.x[i] - light.x, dz = this.z[i] - light.z, squared = dx * dx + dz * dz;
        const within = light.radius + radius, hung = radius + HUNG;
        if (squared >= within * within || squared <= hung * hung) continue;
        if (this.count === this.nearX.length) this.grow();
        this.nearX[this.count] = this.x[i]; this.nearZ[this.count] = this.z[i]; this.nearRadius[this.count] = radius;
        this.count++;
      }
    }
    return this.count;
  }

  /**
   * Shade a light's patch past the gathered trunks: for every texel of the patch inside its circle that still sees the
   * light (`open` above 0), multiply in how much of the flame reaches that ground point: 1 unshaded, down to
   * `1 - LIGHT.trunkShadow.strength` in a trunk's full shadow, smoothly between in its penumbra. The patch is the layer's
   * texels `c0…c1` × `r0…r1` (texel `t` metres, layer corner at `originX`, `originZ`), `open` holding them row by row.
   * (One call per light, every texel worked out in this loop: a call per texel with these many numbers costs far more.)
   */
  shade(light: Flame, originX: number, originZ: number, t: number, c0: number, c1: number, r0: number, r1: number, open: Float64Array): void {
    const lx = light.x, lz = light.z, rSq = light.radius * light.radius, half = this.half, count = this.count, width = c1 - c0 + 1;
    for (let row = r0; row <= r1; row++) {
      const dz = lz - (originZ + (row + 0.5) * t), dzSq = dz * dz;
      if (dzSq >= rSq) continue;
      for (let column = c0, g = (row - r0) * width; column <= c1; column++, g++) {
        const dx = lx - (originX + (column + 0.5) * t), dSq = dx * dx + dzSq;
        if (dSq >= rSq || open[g] <= 0) continue;
        const distance = Math.sqrt(dSq);
        // Right under the flame nothing stands between.
        if (distance < 1e-3) continue;
        const px = lx - dx, pz = lz - dz, ux = (lx - px) / distance, uz = (lz - pz) / distance;
        let visible = 1;
        for (let i = 0; i < count; i++) {
          // The trunk in the frame of the ground point looking at the flame: how far ahead along that line, and how far to the side.
          const kx = this.nearX[i] - px, kz = this.nearZ[i] - pz, ahead = kx * ux + kz * uz;
          if (ahead <= 0 || ahead >= distance) continue;
          const radius = this.nearRadius[i], side = kz * ux - kx * uz;
          // Wide of the cone from the point to the flame: nothing hidden. (The common case, so the cheapest test first.)
          if (Math.abs(side) >= (radius + half * ahead / distance) * (1 + half / distance)) continue;
          const squared = ahead * ahead + side * side, radiusSq = radius * radius;
          // A point inside the trunk is the trunk's own foot: it keeps the light its lit bark is drawn with.
          if (squared <= radiusSq) continue;
          // The two tangents from the point to the trunk's silhouette, as slopes off the line to the flame, and where
          // they cross the flame's plane (lateral metres from its centre). A tangent that turns back past square is unbounded.
          const slope = side / ahead, edge = radius / Math.sqrt(squared - radiusSq), up = 1 - slope * edge, down = 1 + slope * edge;
          const high = up > 1e-6 ? distance * (slope + edge) / up : Infinity, low = down > 1e-6 ? distance * (slope - edge) / down : -Infinity;
          const hidden = Math.min(high, half) - Math.max(low, -half);
          if (hidden <= 0) continue;
          visible *= 1 - Math.min(1, hidden / (half * 2));
          if (visible < 0.004) { visible = 0; break; }
        }
        open[g] *= 1 - this.strength * (1 - visible);
      }
    }
  }

  private cell(x: number, z: number): number {
    return Math.floor((z - this.minZ) / CELL) * this.columns + Math.floor((x - this.minX) / CELL);
  }

  private grow(): void {
    const size = this.nearX.length * 2;
    for (const key of ['nearX', 'nearZ', 'nearRadius'] as const) { const bigger = new Float64Array(size); bigger.set(this[key]); this[key] = bigger; }
  }
}
