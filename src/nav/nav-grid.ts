import { BOUNDS, type Circle, type ForestMap } from '../world/forest-map.js';

/** Walkable cells on a 0.5 m grid over the walkable edge's rectangle; blocked where a small body would touch a trunk or rock, or the wall round the woods. */
export class NavGrid {
  readonly cell = 0.5;
  readonly columns: number;
  readonly rows: number;
  readonly originX = BOUNDS.minX;
  readonly originZ = BOUNDS.minZ;
  /** 1 = blocked. */
  readonly blocked: Uint8Array;
  /** Bumped whenever the blocked cells change (see `setBarriers`): a flow field built before is stale. */
  version = 0;

  private readonly base: Uint8Array;

  /**
   * `clearance`: how far from an obstacle a cell's centre must be. `avoidWater` closes every cell in or near a pond
   * (Wicks and their pumpkins; the Gloam wades through). `stepping`: a walker that steps over the low obstacles and
   * climbs over the buildings (the Gloam): only the rest block it.
   */
  constructor(map: ForestMap, private readonly clearance = 0.3, avoidWater = true, stepping = false) {
    this.columns = Math.ceil((BOUNDS.maxX - BOUNDS.minX) / this.cell);
    this.rows = Math.ceil((BOUNDS.maxZ - BOUNDS.minZ) / this.cell);
    this.blocked = new Uint8Array(this.columns * this.rows);
    for (const circle of map.obstacles) {
      if (stepping && (circle.low !== undefined || circle.climb)) continue;
      const reach = circle.r + clearance;
      const c0 = Math.max(0, Math.floor((circle.x - reach - this.originX) / this.cell));
      const c1 = Math.min(this.columns - 1, Math.floor((circle.x + reach - this.originX) / this.cell));
      const r0 = Math.max(0, Math.floor((circle.z - reach - this.originZ) / this.cell));
      const r1 = Math.min(this.rows - 1, Math.floor((circle.z + reach - this.originZ) / this.cell));
      for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
        const x = this.originX + (column + 0.5) * this.cell - circle.x, z = this.originZ + (row + 0.5) * this.cell - circle.z;
        if (x * x + z * z < reach * reach) this.blocked[row * this.columns + column] = 1;
      }
    }
    if (avoidWater) this.closeWater(map, clearance);
    // Nothing walks past the wall round the woods (the walkable edge is round; the grid covers its rectangle).
    for (let index = 0; index < this.blocked.length; index++) {
      if (!this.blocked[index] && !map.inside(this.centerX(index), this.centerZ(index), clearance)) this.blocked[index] = 1;
    }
    // The outermost ring stays closed, so neighbour lookups never leave the grid.
    for (let column = 0; column < this.columns; column++) { this.blocked[column] = 1; this.blocked[(this.rows - 1) * this.columns + column] = 1; }
    for (let row = 0; row < this.rows; row++) { this.blocked[row * this.columns] = 1; this.blocked[row * this.columns + this.columns - 1] = 1; }
    this.base = this.blocked.slice();
  }

  /** Every cell in or near a pond, in the brook (but on the footbridge's deck) or in the river (crossed only in the teacup). */
  private closeWater(map: ForestMap, clearance: number): void {
    for (const pond of map.ponds) {
      const reach = Math.max(pond.rx, pond.rz) + clearance + 0.5;
      const c0 = Math.max(0, Math.floor((pond.x - reach - this.originX) / this.cell)), c1 = Math.min(this.columns - 1, Math.floor((pond.x + reach - this.originX) / this.cell));
      const r0 = Math.max(0, Math.floor((pond.z - reach - this.originZ) / this.cell)), r1 = Math.min(this.rows - 1, Math.floor((pond.z + reach - this.originZ) / this.cell));
      for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
        const x = this.originX + (column + 0.5) * this.cell, z = this.originZ + (row + 0.5) * this.cell;
        if (map.pondDistance(pond, x, z) < 1 + clearance / Math.min(pond.rx, pond.rz)) this.blocked[row * this.columns + column] = 1;
      }
    }
    for (let index = 0; index < this.blocked.length; index++) {
      if (this.blocked[index]) continue;
      const x = this.centerX(index), z = this.centerZ(index);
      if (map.inBrook(x, z, clearance) || map.inRiver(x, z, clearance)) this.blocked[index] = 1;
    }
  }

  /**
   * Rebuild only the dynamic layer when a thorn enclosure opens, never every frame. `closed` shuts any other open cell
   * whose centre it names (the Gloam's grid: where the steady light is too bright for it).
   */
  setBarriers(barriers: readonly Circle[], closed?: (x: number, z: number) => boolean): void {
    this.version++;
    this.blocked.set(this.base);
    if (closed) {
      for (let row = 1; row < this.rows - 1; row++) for (let column = 1; column < this.columns - 1; column++) {
        const index = row * this.columns + column;
        if (!this.blocked[index] && closed(this.originX + (column + 0.5) * this.cell, this.originZ + (row + 0.5) * this.cell)) this.blocked[index] = 1;
      }
    }
    for (const circle of barriers) {
      const reach = circle.r + this.clearance;
      const c0 = Math.max(1, Math.floor((circle.x - reach - this.originX) / this.cell));
      const c1 = Math.min(this.columns - 2, Math.ceil((circle.x + reach - this.originX) / this.cell));
      const r0 = Math.max(1, Math.floor((circle.z - reach - this.originZ) / this.cell));
      const r1 = Math.min(this.rows - 2, Math.ceil((circle.z + reach - this.originZ) / this.cell));
      for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
        const index = row * this.columns + column;
        if ((this.centerX(index) - circle.x) ** 2 + (this.centerZ(index) - circle.z) ** 2 < reach * reach) this.blocked[index] = 1;
      }
    }
  }

  index(x: number, z: number): number {
    const column = Math.floor((x - this.originX) / this.cell), row = Math.floor((z - this.originZ) / this.cell);
    if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) return -1;
    return row * this.columns + column;
  }

  centerX(index: number): number { return this.originX + ((index % this.columns) + 0.5) * this.cell; }
  centerZ(index: number): number { return this.originZ + (Math.floor(index / this.columns) + 0.5) * this.cell; }

  /** The nearest open cell to (x, z) within a few cells, or -1. */
  nearestOpen(x: number, z: number, maxRing = 6): number {
    const start = this.index(x, z);
    if (start < 0) return -1;
    if (!this.blocked[start]) return start;
    const column = start % this.columns, row = Math.floor(start / this.columns);
    for (let ring = 1; ring <= maxRing; ring++) {
      let best = -1, bestDistance = Infinity;
      for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
        const c = column + dc, r = row + dr;
        if (c < 0 || r < 0 || c >= this.columns || r >= this.rows) continue;
        const index = r * this.columns + c;
        if (this.blocked[index]) continue;
        const d = dr * dr + dc * dc;
        if (d < bestDistance) { bestDistance = d; best = index; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** True if the straight walk from a to b crosses no blocked cell (sampled every half cell). */
  lineClear(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax, dz = bz - az, length = Math.sqrt(dx * dx + dz * dz);
    const steps = Math.ceil(length / (this.cell * 0.5));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, index = this.index(ax + dx * t, az + dz * t);
      if (index < 0 || this.blocked[index]) return false;
    }
    return true;
  }
}
