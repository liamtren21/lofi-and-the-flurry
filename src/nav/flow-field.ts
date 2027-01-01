import type { NavGrid } from './nav-grid.js';

const DIAGONAL = Math.SQRT2;

/**
 * Walking distance from every reachable cell to a goal (Dijkstra over the 8-connected grid, no corner cutting).
 * Agents roll downhill: `direction` points at the neighbouring cell nearest the goal. A field can be bounded so
 * one around a moving target stays cheap to rebuild.
 *
 * Fields fill lazily: a build only seeds the goal, and asking for a cell (`settle`, `distanceAt`, `direction`,
 * `downhill`) fills outward from the goal until that cell's distance is final. Cells settle nearest first, so stopping
 * and going on later gives exactly what filling it all at once did; a Gloam walking to a goal ten metres off fills ten
 * metres, not the whole map. Read distances only through those (the array holds unsettled guesses beyond the fill).
 */
export class FlowField {
  private readonly use16: boolean;
  private readonly distance: Float32Array;
  private readonly touched: Uint16Array | Uint32Array;
  private touchedCount = 0;
  /**
   * The cells still to settle, in buckets one shortest step (a cell's width) apart: a step from a cell in bucket b lands
   * in bucket b + 1 or later, so every value in the lowest bucket is final and its cells can settle in any order (each
   * cell's distance comes out exactly as a heap ordered by distance gives it). A bucket is a list of entries.
   */
  private bucketHead: Int32Array;
  private entryCell: Uint16Array | Uint32Array;
  private entryNext: Int32Array;
  private entryCount = 0;
  /** The lowest bucket that may hold anything, and the highest used since the last build. */
  private cursor = 0;
  private lastBucket = -1;
  /** Cells settled since the last build (their own list, to clear). */
  private readonly settled: Uint8Array;
  /** The goal cell of the last build, for agents already standing in it. */
  goalX = 0;
  goalZ = 0;
  /** How far the last build may fill (metres of walking), the one cell it was seeded at (-1: an area) and on which grid. */
  private bound = Infinity;
  private seedCell = -1;
  private gridVersion = -1;

  constructor(private readonly grid: NavGrid) {
    const cells = grid.columns * grid.rows, use16 = this.use16 = cells <= 65535;
    this.distance = new Float32Array(cells).fill(Infinity);
    this.touched = use16 ? new Uint16Array(cells) : new Uint32Array(cells);
    this.settled = new Uint8Array(cells);
    this.bucketHead = new Int32Array(512).fill(-1);
    this.entryCell = use16 ? new Uint16Array(4096) : new Uint32Array(4096);
    this.entryNext = new Int32Array(4096);
  }

  /** Builds from one goal point, filling no further than `maxDistance` metres of walking. False when no cell is open there. */
  buildFrom(x: number, z: number, maxDistance = Infinity): boolean {
    const goal = this.grid.nearestOpen(x, z);
    // The same goal cell, bound and grid: the field (and as much as is filled of it) stands; only the exact goal point
    // moves (an agent in its cell heads for that).
    if (goal >= 0 && goal === this.seedCell && maxDistance === this.bound && this.grid.version === this.gridVersion) {
      this.goalX = x; this.goalZ = z;
      return true;
    }
    this.reset();
    this.goalX = x; this.goalZ = z; this.bound = maxDistance; this.seedCell = goal; this.gridVersion = this.grid.version;
    if (goal < 0) return false;
    this.seed(goal);
    return true;
  }

  /** Builds from every open cell within `radius` of (x, z): a goal area such as the Hearth's mouth. */
  buildFromArea(x: number, z: number, radius: number): void {
    this.reset();
    this.goalX = x; this.goalZ = z; this.bound = Infinity; this.seedCell = -1;
    const grid = this.grid, c0 = Math.floor((x - radius - grid.originX) / grid.cell), c1 = Math.floor((x + radius - grid.originX) / grid.cell);
    const r0 = Math.floor((z - radius - grid.originZ) / grid.cell), r1 = Math.floor((z + radius - grid.originZ) / grid.cell);
    for (let row = Math.max(1, r0); row <= Math.min(grid.rows - 2, r1); row++) for (let column = Math.max(1, c0); column <= Math.min(grid.columns - 2, c1); column++) {
      const index = row * grid.columns + column;
      if (grid.blocked[index]) continue;
      const dx = grid.centerX(index) - x, dz = grid.centerZ(index) - z;
      if (dx * dx + dz * dz <= radius * radius) this.seed(index);
    }
  }

  distanceAt(x: number, z: number): number {
    const index = this.grid.index(x, z);
    return index < 0 ? Infinity : this.settle(index);
  }

  /** The walking distance of cell `index`, final: the field is filled as far as it takes (Infinity: never reached). */
  settle(index: number): number {
    this.fill(index);
    return this.distance[index];
  }

  /**
   * Is cell `index` within `limit` metres of walking? Filled only as far as that takes: exactly `settle(index) <= limit`
   * (a cell still unsettled once every nearer step is taken lies farther).
   */
  within(index: number, limit: number): boolean {
    this.fill(index, limit);
    return this.distance[index] <= limit;
  }

  /** Unit direction downhill from (x, z), written to `out`. False when (x, z) is unreached. */
  direction(x: number, z: number, out: { x: number; z: number }): boolean {
    const grid = this.grid, index = grid.index(x, z);
    if (index < 0) return false;
    // An agent pressed into a blocked cell reads Infinity here and still steps to its best open neighbour.
    if (this.settle(index) === 0) return this.toward(x, z, this.goalX, this.goalZ, out);
    const best = this.downhill(index);
    if (best < 0) {
      // Pressed into a blocked cell with no way downhill from it (a bank, a corner): step to the nearest open cell.
      if (!grid.blocked[index]) return false;
      const open = grid.nearestOpen(x, z, 3);
      return open >= 0 && this.toward(x, z, grid.centerX(open), grid.centerZ(open), out);
    }
    return this.toward(x, z, grid.centerX(best), grid.centerZ(best), out);
  }

  /**
   * The neighbouring cell nearest the goal (diagonals never cut a blocked corner; the first found wins a tie), or -1
   * when none is nearer than `index` itself. Blocked cells are never reached, so they never win.
   */
  downhill(index: number): number {
    const grid = this.grid, columns = grid.columns, distance = this.distance;
    // Once this cell is final, so is every neighbour nearer the goal (they settle first), and one not yet settled is
    // no nearer than it: the choice is the full field's. A cell off the field (blocked, or never reached) has every
    // neighbour settled before they are compared.
    if (this.settle(index) === Infinity) {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const neighbour = index + dz * columns + dx;
        if ((dx !== 0 || dz !== 0) && neighbour >= 0 && neighbour < distance.length) this.fill(neighbour);
      }
    }
    let best = -1, bestDistance = distance[index];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      const neighbour = index + dz * columns + dx;
      if (neighbour < 0 || neighbour >= distance.length) continue;
      if (dx !== 0 && dz !== 0 && (grid.blocked[index + dx] || grid.blocked[index + dz * columns])) continue;
      const d = distance[neighbour];
      if (d < bestDistance) { bestDistance = d; best = neighbour; }
    }
    return best;
  }

  private toward(x: number, z: number, tx: number, tz: number, out: { x: number; z: number }): boolean {
    const dx = tx - x, dz = tz - z, length = Math.sqrt(dx * dx + dz * dz);
    if (length < 1e-5) { out.x = 0; out.z = 0; return true; }
    out.x = dx / length; out.z = dz / length;
    return true;
  }

  private reset(): void {
    for (let i = 0; i < this.touchedCount; i++) { const cell = this.touched[i]; this.distance[cell] = Infinity; this.settled[cell] = 0; }
    for (let b = this.cursor; b <= this.lastBucket; b++) this.bucketHead[b] = -1;
    this.touchedCount = 0; this.entryCount = 0; this.cursor = 0; this.lastBucket = -1;
  }

  private seed(index: number): void {
    if (this.distance[index] === Infinity) this.touched[this.touchedCount++] = index;
    this.distance[index] = 0;
    this.enqueue(index, 0);
  }

  /** File `cell` in bucket `bucket` (to settle once the fill gets there). */
  private enqueue(cell: number, bucket: number): void {
    if (bucket >= this.bucketHead.length) {
      const heads = new Int32Array(Math.max(bucket + 1, this.bucketHead.length * 2)).fill(-1);
      heads.set(this.bucketHead); this.bucketHead = heads;
    }
    if (this.entryCount === this.entryCell.length) {
      const length = this.entryCell.length * 2;
      const cells = this.use16 ? new Uint16Array(length) : new Uint32Array(length), next = new Int32Array(length);
      cells.set(this.entryCell); next.set(this.entryNext); this.entryCell = cells; this.entryNext = next;
    }
    const entry = this.entryCount++;
    this.entryCell[entry] = cell; this.entryNext[entry] = this.bucketHead[bucket]; this.bucketHead[bucket] = entry;
    if (bucket > this.lastBucket) this.lastBucket = bucket;
  }

  /**
   * Fill until cell `target`'s distance is final (it lies below the lowest bucket still to settle, or in it), or
   * nothing within the bound (or `limit`: the caller only asks whether it is that near) is left to settle. Every cell
   * settles with the distance a full fill gives it.
   */
  private fill(target: number, limit = Infinity): void {
    const grid = this.grid, columns = grid.columns, blocked = grid.blocked, distance = this.distance, touched = this.touched, settled = this.settled;
    const width = grid.cell, stop = Math.min(this.bound, limit), straight = 1 * width, diagonal = DIAGONAL * width;
    for (;;) {
      while (this.cursor <= this.lastBucket && this.bucketHead[this.cursor] < 0) this.cursor++;
      if (this.cursor > this.lastBucket || this.cursor * width > stop || distance[target] < (this.cursor + 1) * width) return;
      const entry = this.bucketHead[this.cursor];
      this.bucketHead[this.cursor] = this.entryNext[entry];
      const index = this.entryCell[entry], key = distance[index];
      // A cell filed again lower down, or twice: it settles once, from its lowest filing.
      if (settled[index] || Math.floor(key / width) !== this.cursor) continue;
      settled[index] = 1;
      // (Past the bound nothing settles any further: the cells it would reach keep what reached them.)
      if (key > this.bound) continue;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const neighbour = index + dz * columns + dx;
        if (blocked[neighbour]) continue;
        const corner = dx !== 0 && dz !== 0;
        if (corner && (blocked[index + dx] || blocked[index + dz * columns])) continue;
        const next = key + (corner ? diagonal : straight);
        if (next >= distance[neighbour]) continue;
        if (distance[neighbour] === Infinity) touched[this.touchedCount++] = neighbour;
        distance[neighbour] = next;
        this.enqueue(neighbour, Math.floor(distance[neighbour] / width));
      }
    }
  }
}
