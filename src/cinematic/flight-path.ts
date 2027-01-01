import * as THREE from 'three';
import type { ForestMap } from '../world/forest-map.js';
import { UNDERSIDE_RING, oakUnderside } from '../world/tree-shape.js';
import { oakForm, treeLeans, treeTall } from '../world/tree-form.js';
import { spreadZ } from '../world/stretch.js';

/**
 * The Snuffer's swoop round the village after the theft: where it calls (x, z) and how high it would like to be there
 * (metres up): up off the yard over Old Jack, the garden's homes west, the churchyard's and round the chapel's tower,
 * across by the Old Well and the Well House, the orchard's, back down the garden's east side, and north up the lanes
 * into the Hollow. Low past every home's windows, high between. Its way between the calls is found through the woods
 * (see `FlightPath`); the shots meet it at the calls.
 */
export const FLIGHT: readonly (readonly [number, number, number])[] = ([
  [10.6, 38.0, 1.0], [4.0, 33.0, 7.5], [-6.0, 25.5, 6.0], [-14.2, 18.6, 2.4], [-24.5, 24.8, 2.6], [-30.5, 17.6, 2.4], [-23.0, 4.5, 6.5],
  [-27.4, -11.4, 2.6], [-31.0, -21.0, 5.5], [-39.6, -21.6, 8.0], [-44.2, -32.6, 9.5], [-36.5, -31.0, 5.0], [-30.6, -36.4, 2.6],
  [-3.5, -15.0, 5.0], [-6.8, -6.6, 2.6], [5.2, -13.4, 2.8], [21.2, -19.6, 2.6], [36.0, -26.4, 2.6], [25.2, -8.0, 2.8],
  [17.0, 5.0, 6.0], [10.2, 4.2, 2.4], [16.4, 19.2, 2.6], [30.0, 13.6, 2.8], [20.0, 0.0, 9.0], [3.6, -24.0, 7.0], [1.6, -44.0, 4.0], [2.0, -49.5, 2.2],
] as const).map(([x, z, up]) => [x, spreadZ(z), up] as const);

/**
 * The calls the opening's shots begin at, by what each is (indices into `FLIGHT`): the garden's first home's window, the
 * churchyard's, the chapel's tower, the Well House's door, Orchard Row, the garden's east home and the north woods. (The
 * Well House's and the east home's calls are where their shots' homes are: the calls before them only start the way.)
 */
export const CALL = { gardenHome: 3, churchyard: 5, chapelTower: 9, wellHouse: 15, orchardRow: 16, gardenEast: 21, northWoods: 24 } as const;

/**
 * How it keeps clear of everything (Oct 6 2026, Ricardo: "he shouldn't go through roofs… make sure he flies over them
 * and such"), at size 1: how far out it reaches (coat, drooping arms, swinging hem), how far over its root its lowest
 * straw hangs and its hat rises (its root is where `lift` is measured from: it hangs from a crossbar 1.45 m up, so
 * skimming the ferns its root is under the ground), the air it keeps under the leaves, how far over the ground its
 * straw keeps, how steeply it climbs and dives (metres up per metre along), the grid its way is found on, how far it
 * likes to keep from what blocks it, and what flying under the leaves costs it (it keeps to open sky where it can:
 * the lanes, the clearings, the yard).
 */
export const CLEARANCE = { reach: 0.85, under: 1.1, top: 3.45, air: 0.2, ground: 0.5, slope: 0.6, cell: 0.5, keep: 1.8, canopy: 0.35 } as const;

/**
 * Every building's ground plan widened by its eaves, and how far over its roof's height (the footprint's) its
 * chimneys, curled ridge ends and turret spires may reach: it flies over a roof (never through) where the sky over
 * it is open, and goes round where it is not or the climb is not worth it (the chapel's tower). `roofCost`: what each
 * metre over a roof costs it per metre it must climb there.
 */
const EAVES = 0.45, OVER_ROOF = 1.4, ROOF_COST = 0.25;

/**
 * The sky over the woods on a grid: where it cannot go at all (a trunk, a rock, a lantern, a building, Old Jack, the
 * wall round the woods, leaves hanging too low to fly under), how high its root may fly in each cell (Infinity in the
 * open sky; under a crown, low enough that its hat clears the lowest leaves), and how much room it has (metres to
 * the nearest blocked cell).
 */
export class Sky {
  readonly x0 = -60;
  readonly z0 = -72;
  readonly columns: number;
  readonly rows: number;
  readonly blocked: Uint8Array;
  readonly ceiling: Float32Array;
  /** The lowest its root may fly over each cell (world y): its straw over the ground, or over a roof. */
  readonly floor: Float32Array;
  /** How far it must climb over each cell above its straw's skim (0 but over a roof). */
  readonly climb: Float32Array;
  readonly room: Float32Array;

  constructor(map: ForestMap, scale: number) {
    const cell = CLEARANCE.cell, reach = CLEARANCE.reach * scale;
    this.columns = Math.ceil(120 / cell); this.rows = Math.ceil(124 / cell);
    const n = this.columns * this.rows;
    this.blocked = new Uint8Array(n); this.ceiling = new Float32Array(n).fill(Infinity); this.room = new Float32Array(n);
    // (The least its root may fly over each cell's own ground: its straw `CLEARANCE.ground` over it.)
    const floor = new Float32Array(n), skim = CLEARANCE.ground - CLEARANCE.under * scale;
    for (let i = 0; i < n; i++) floor[i] = map.ground(this.x(i), this.z(i)) + skim;
    this.floor = floor; this.climb = new Float32Array(n);
    // Under each crown: its leaves' underside ring by ring (shifted with its lean off the trail, the sway allowed for).
    const lean = treeLeans(map);
    map.trees.forEach((tree, index) => {
      const s = tree.scale, tall = treeTall(index), lowest = oakUnderside(oakForm(index)), ground = map.ground(tree.x, tree.z) - 0.05;
      const cx = tree.x + lean[index * 2] * 0.4 * s, cz = tree.z + lean[index * 2 + 1] * 0.4 * s;
      let rings = lowest.length;
      while (rings > 0 && !Number.isFinite(lowest[rings - 1])) rings--;
      const radius = rings * UNDERSIDE_RING * s + reach + 0.3;
      this.stamp(cx, cz, radius, (i, d) => {
        const ring = Math.floor(Math.max(0, d - reach - 0.3) / s / UNDERSIDE_RING);
        if (ring >= rings || !Number.isFinite(lowest[ring])) return;
        const root = ground + lowest[ring] * s * tall - CLEARANCE.top * scale - CLEARANCE.air;
        this.ceiling[i] = Math.min(this.ceiling[i], root);
      });
    });
    // Everything standing tall (trunks, rocks, lanterns, Old Jack, the homes' own solids), the buildings' plans, the wall.
    for (const tree of map.trees) this.stamp(tree.x, tree.z, tree.trunk + reach + 0.2, i => { this.blocked[i] = 1; });
    for (const circle of map.obstacles) if (circle.low === undefined) this.stamp(circle.x, circle.z, circle.r + reach, i => { this.blocked[i] = 1; });
    for (const f of map.props.footprints) {
      const c = Math.cos(f.yaw), s = Math.sin(f.yaw), hw = f.halfWidth + EAVES + reach, hd = f.halfDepth + EAVES + reach;
      const over = map.ground(f.x, f.z) + f.height + OVER_ROOF + CLEARANCE.air - CLEARANCE.under * scale;
      // Over it only if the sky is open all round it, as far out as it climbs to clear it (else it goes round).
      let open = true;
      this.stamp(f.x, f.z, Math.hypot(hw, hd) + (over - floor[this.at(f.x, f.z)]) / CLEARANCE.slope, i => { if (this.ceiling[i] < over) open = false; });
      this.stamp(f.x, f.z, Math.hypot(hw, hd), (i, _d, x, z) => {
        const lx = (x - f.x) * c - (z - f.z) * s, lz = (x - f.x) * s + (z - f.z) * c;
        if (Math.abs(lx) > hw || Math.abs(lz) > hd) return;
        if (open) floor[i] = Math.max(floor[i], over);
        else this.blocked[i] = 1;
      });
    }
    for (let i = 0; i < n; i++) {
      this.climb[i] = floor[i] - (map.ground(this.x(i), this.z(i)) + skim);
      // Where the leaves hang lower than it can fly (under a crown, or over a roof under one), it cannot go.
      if (this.ceiling[i] < floor[i] || !map.inside(this.x(i), this.z(i), reach)) this.blocked[i] = 1;
    }
    this.measureRoom();
    this.region = new Int32Array(n).fill(-1);
  }

  /** Which open region each cell is in (cells it can fly between, eight ways round without cutting a corner). */
  private readonly region: Int32Array;

  /** Label the open region round cell `from` (once), so calls are only ever snapped into it. */
  label(from: number, name: number): void {
    const { columns, blocked, region } = this, queue = [from];
    region[from] = name;
    for (let k = 0; k < queue.length; k++) {
      const c = queue[k], column = c % columns;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const next = c + dz * columns + dx;
        if ((!dx && !dz) || next < 0 || next >= blocked.length || column + dx < 0 || column + dx >= columns || blocked[next] || region[next] >= 0) continue;
        if (dx && dz && (blocked[c + dx] || blocked[c + dz * columns])) continue;
        region[next] = name; queue.push(next);
      }
    }
  }

  x(i: number): number { return this.x0 + ((i % this.columns) + 0.5) * CLEARANCE.cell; }
  z(i: number): number { return this.z0 + (Math.floor(i / this.columns) + 0.5) * CLEARANCE.cell; }
  at(x: number, z: number): number {
    const column = Math.floor((x - this.x0) / CLEARANCE.cell), row = Math.floor((z - this.z0) / CLEARANCE.cell);
    return column < 0 || row < 0 || column >= this.columns || row >= this.rows ? -1 : row * this.columns + column;
  }

  /** Every cell within `radius` of (x, z): its index, distance, and centre. */
  private stamp(x: number, z: number, radius: number, each: (i: number, d: number, cx: number, cz: number) => void): void {
    const cell = CLEARANCE.cell;
    const c0 = Math.max(0, Math.floor((x - radius - this.x0) / cell)), c1 = Math.min(this.columns - 1, Math.floor((x + radius - this.x0) / cell));
    const r0 = Math.max(0, Math.floor((z - radius - this.z0) / cell)), r1 = Math.min(this.rows - 1, Math.floor((z + radius - this.z0) / cell));
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      const cx = this.x0 + (column + 0.5) * cell, cz = this.z0 + (row + 0.5) * cell, d = Math.hypot(cx - x, cz - z);
      if (d <= radius) each(row * this.columns + column, d, cx, cz);
    }
  }

  /** Room: metres from each cell to the nearest blocked one (a two-pass chamfer). */
  private measureRoom(): void {
    const { columns, rows, room, blocked } = this, cell = CLEARANCE.cell, straight = cell, diagonal = cell * Math.SQRT2;
    for (let i = 0; i < room.length; i++) room[i] = blocked[i] ? 0 : 1e6;
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      const i = row * columns + column;
      if (column > 0) room[i] = Math.min(room[i], room[i - 1] + straight);
      if (row > 0) {
        room[i] = Math.min(room[i], room[i - columns] + straight);
        if (column > 0) room[i] = Math.min(room[i], room[i - columns - 1] + diagonal);
        if (column < columns - 1) room[i] = Math.min(room[i], room[i - columns + 1] + diagonal);
      }
    }
    for (let row = rows - 1; row >= 0; row--) for (let column = columns - 1; column >= 0; column--) {
      const i = row * columns + column;
      if (column < columns - 1) room[i] = Math.min(room[i], room[i + 1] + straight);
      if (row < rows - 1) {
        room[i] = Math.min(room[i], room[i + columns] + straight);
        if (column < columns - 1) room[i] = Math.min(room[i], room[i + columns + 1] + diagonal);
        if (column > 0) room[i] = Math.min(room[i], room[i + columns - 1] + diagonal);
      }
    }
  }

  /** The cell nearest `i` in open region `name` (itself if it is in it). */
  nearestIn(i: number, name: number): number { return this.nearest(i, c => this.region[c] === name); }

  /** The open cell nearest `i` (itself if open). */
  nearestOpen(i: number): number { return this.nearest(i, c => !this.blocked[c]); }

  /** The cell nearest `i` (by steps across the grid, itself first) for which `wanted` holds; `i` if none does. */
  private nearest(i: number, wanted: (cell: number) => boolean): number {
    if (wanted(i)) return i;
    const seen = new Uint8Array(this.blocked.length), queue = [i];
    seen[i] = 1;
    for (let k = 0; k < queue.length; k++) {
      const c = queue[k], column = c % this.columns;
      for (const next of [c - 1, c + 1, c - this.columns, c + this.columns]) {
        if (next < 0 || next >= this.blocked.length || seen[next] || Math.abs((next % this.columns) - column) > 1) continue;
        if (wanted(next)) return next;
        seen[next] = 1; queue.push(next);
      }
    }
    return i;
  }

  /** What entering cell `i` costs per metre: more close to what blocks it, more under the leaves, more over a roof. */
  cost(i: number): number {
    const tight = Math.max(0, 1 - this.room[i] / CLEARANCE.keep);
    return 1 + 3 * tight * tight + (Number.isFinite(this.ceiling[i]) ? CLEARANCE.canopy : 0) + this.climb[i] * ROOF_COST;
  }

  /** True when the straight way from a to b (world x, z) keeps to open cells. */
  clear(ax: number, az: number, bx: number, bz: number): boolean {
    const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (CLEARANCE.cell * 0.5));
    for (let k = 0; k <= steps; k++) {
      const i = this.at(ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps);
      if (i < 0 || this.blocked[i]) return false;
    }
    return true;
  }

  /** The cheapest way from cell `from` to cell `to` (A*, eight ways round), as cells. */
  route(from: number, to: number): number[] {
    const { columns, blocked } = this, n = blocked.length, cell = CLEARANCE.cell;
    const cost = new Float64Array(n).fill(Infinity), came = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    const heap: number[] = [], key: number[] = [];
    const push = (i: number, k: number): void => {
      heap.push(i); key.push(k);
      let c = heap.length - 1;
      while (c > 0) { const p = (c - 1) >> 1; if (key[p] <= key[c]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; [key[p], key[c]] = [key[c], key[p]]; c = p; }
    };
    const pop = (): number => {
      const top = heap[0], lastI = heap.pop()!, lastK = key.pop()!;
      if (heap.length) {
        heap[0] = lastI; key[0] = lastK;
        let c = 0;
        for (;;) {
          const l = c * 2 + 1, r = l + 1;
          let m = c;
          if (l < heap.length && key[l] < key[m]) m = l;
          if (r < heap.length && key[r] < key[m]) m = r;
          if (m === c) break;
          [heap[m], heap[c]] = [heap[c], heap[m]]; [key[m], key[c]] = [key[c], key[m]]; c = m;
        }
      }
      return top;
    };
    const tx = to % columns, tz = Math.floor(to / columns);
    const guess = (i: number): number => { const dx = Math.abs((i % columns) - tx), dz = Math.abs(Math.floor(i / columns) - tz); return (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * cell; };
    cost[from] = 0; push(from, guess(from));
    while (heap.length) {
      const c = pop();
      if (done[c]) continue;
      done[c] = 1;
      if (c === to) break;
      const column = c % columns;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const next = c + dz * columns + dx;
        if (next < 0 || next >= n || blocked[next] || done[next] || column + dx < 0 || column + dx >= columns) continue;
        // (No cutting a blocked corner.)
        if (dx && dz && (blocked[c + dx] || blocked[c + dz * columns])) continue;
        const step = (dx && dz ? Math.SQRT2 : 1) * cell * this.cost(next), total = cost[c] + step;
        if (total < cost[next]) { cost[next] = total; came[next] = c; push(next, total + guess(next)); }
      }
    }
    const cells = [to];
    while (cells[cells.length - 1] !== from && came[cells[cells.length - 1]] >= 0) cells.push(came[cells[cells.length - 1]]);
    return cells.reverse();
  }
}

/**
 * The flight's way: from call to call (`FLIGHT`) through open air, found once on the grid of the sky over the woods
 * (`Sky`): round every trunk, rock, lantern, building and Old Jack, under the crowns where their leaves hang high
 * enough and round them where they do not, keeping to open sky where it can; pulled straight where the way is clear and
 * smoothed. Its height along the way is the calls' (eased between them) wherever the sky allows: it dives under the
 * leaves before it reaches them and climbs again in the clearings, never steeper than `CLEARANCE.slope`.
 */
export class FlightPath {
  readonly curve: THREE.CatmullRomCurve3;
  /** How far along the way (0..1) each call is. */
  private readonly calls: number[] = [];
  /** Its root's height (world y) at each of `samples` + 1 points evenly along the way. */
  private readonly heights: Float32Array;
  private readonly samples = 1600;
  /** Its whole length (metres). */
  readonly length: number;

  constructor(map: ForestMap, private readonly scale = 1) {
    const sky = new Sky(map, scale), points: THREE.Vector3[] = [], callPoint: number[] = [];
    // Every call snapped into the open air it can reach from the first (a call in a pocket walled in by trunks and low
    // leaves would leave no way to it).
    const first = sky.nearestOpen(Math.max(0, sky.at(FLIGHT[0][0], FLIGHT[0][1])));
    sky.label(first, 1);
    const stops = FLIGHT.map(([x, z]) => sky.nearestIn(Math.max(0, sky.at(x, z)), 1));
    for (let k = 0; k < stops.length; k++) {
      if (k > 0) {
        // Pulled: from each kept cell, as far along the found way as it can see; then the next.
        const cells = sky.route(stops[k - 1], stops[k]);
        let from = 0;
        while (from < cells.length - 1) {
          let to = cells.length - 1;
          while (to > from + 1 && !sky.clear(sky.x(cells[from]), sky.z(cells[from]), sky.x(cells[to]), sky.z(cells[to]))) to--;
          if (to < cells.length - 1) points.push(new THREE.Vector3(sky.x(cells[to]), 0, sky.z(cells[to])));
          from = to;
        }
      }
      callPoint.push(points.length);
      points.push(new THREE.Vector3(sky.x(stops[k]), 0, sky.z(stops[k])));
    }
    // Smoothed, it must not swing out into what it went round: where it does, that span keeps its midpoint (pulled
    // straight, it was clear), drawing the curve in toward it, until no span swings out.
    let curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    for (let pass = 0; pass < 12; pass++) {
      const bad = this.blockedSpans(curve, sky, points);
      if (!bad.length) break;
      for (const span of bad.reverse()) {
        const a = points[span], b = points[span + 1];
        points.splice(span + 1, 0, new THREE.Vector3((a.x + b.x) / 2, 0, (a.z + b.z) / 2));
        for (let k = 0; k < callPoint.length; k++) if (callPoint[k] > span) callPoint[k]++;
      }
      curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    }
    this.curve = curve;
    curve.arcLengthDivisions = this.samples * 2;
    const lengths = curve.getLengths((points.length - 1) * 40), total = lengths[lengths.length - 1];
    for (const index of callPoint) this.calls.push(lengths[Math.min(lengths.length - 1, index * 40)] / total);
    this.length = total;
    this.heights = this.climb(map, sky, total);
  }

  /** The spans of `points` along which the smoothed curve enters a blocked cell (in order). */
  private blockedSpans(curve: THREE.CatmullRomCurve3, sky: Sky, points: THREE.Vector3[]): number[] {
    const p = new THREE.Vector3(), bad: number[] = [];
    for (let span = 0; span < points.length - 1; span++) {
      const steps = Math.max(4, Math.ceil(points[span].distanceTo(points[span + 1]) / 0.25));
      for (let k = 1; k < steps; k++) {
        curve.getPoint((span + k / steps) / (points.length - 1), p);
        const i = sky.at(p.x, p.z);
        if (i < 0 || sky.blocked[i]) { bad.push(span); break; }
      }
    }
    return bad;
  }

  /** Its root's height all along the way: the calls' heights eased between them, held under the leaves, eased in its climbs. */
  private climb(map: ForestMap, sky: Sky, total: number): Float32Array {
    const n = this.samples, wanted = new Float32Array(n + 1), floor = new Float32Array(n + 1), roof = new Float32Array(n + 1), leaves = new Float32Array(n + 1);
    const p = new THREE.Vector3(), step = total / n;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      this.curve.getPointAt(u, p);
      // The calls' heights, eased between them by how far along it is.
      let k = 0;
      while (k + 1 < this.calls.length && this.calls[k + 1] <= u) k++;
      const next = Math.min(this.calls.length - 1, k + 1), span = this.calls[next] - this.calls[k], f = span > 0 ? (u - this.calls[k]) / span : 0, e = f * f * (3 - 2 * f);
      const ground = map.ground(p.x, p.z), up = FLIGHT[k][2] + (FLIGHT[next][2] - FLIGHT[k][2]) * e;
      // Under the leaves: as low as their underside asks; over a roof: over it (the cells round it, the strictest).
      let ceiling = Infinity, least = ground + CLEARANCE.ground - CLEARANCE.under * this.scale;
      for (const [dx, dz] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) {
        const c = sky.at(p.x + dx, p.z + dz);
        if (c >= 0) { ceiling = Math.min(ceiling, sky.ceiling[c]); least = Math.max(least, sky.floor[c]); }
      }
      floor[i] = least; roof[i] = least; leaves[i] = ceiling;
      wanted[i] = ground + up;
    }
    // Never climbing or diving steeper than the slope: it climbs before a roof and sinks after it; it dives before it
    // goes under the leaves and climbs out after them.
    const rise = CLEARANCE.slope * step;
    for (let i = 1; i <= n; i++) { roof[i] = Math.max(roof[i], roof[i - 1] - rise); leaves[i] = Math.min(leaves[i], leaves[i - 1] + rise); }
    for (let i = n - 1; i >= 0; i--) { roof[i] = Math.max(roof[i], roof[i + 1] - rise); leaves[i] = Math.min(leaves[i], leaves[i + 1] + rise); }
    for (let i = 0; i <= n; i++) wanted[i] = Math.max(roof[i], Math.min(wanted[i], leaves[i]));
    for (let i = 1; i <= n; i++) wanted[i] = Math.min(wanted[i], Math.max(roof[i], wanted[i - 1] + rise));
    for (let i = n - 1; i >= 0; i--) wanted[i] = Math.min(wanted[i], Math.max(roof[i], wanted[i + 1] + rise));
    // Rounded off (never higher than it was allowed, never under the floor).
    const heights = new Float32Array(n + 1), half = Math.max(1, Math.round(1.5 / step));
    for (let i = 0; i <= n; i++) {
      let sum = 0;
      for (let k = -half; k <= half; k++) sum += wanted[Math.min(n, Math.max(0, i + k))];
      heights[i] = Math.max(roof[i], floor[i], Math.min(wanted[i], sum / (half * 2 + 1)));
    }
    return heights;
  }

  /** How far along the flight (0..1 of its length) it passes call `index`, so shots can meet it there. */
  passes(index: number): number { return this.calls[Math.min(this.calls.length - 1, Math.max(0, index))]; }

  /** Where it is `u` of the way along (world space, its root). */
  at(u: number, out: THREE.Vector3): THREE.Vector3 {
    const t = Math.min(1, Math.max(0, u));
    this.curve.getPointAt(t, out);
    const f = t * this.samples, i = Math.min(this.samples - 1, Math.floor(f));
    out.y = this.heights[i] + (this.heights[i + 1] - this.heights[i]) * (f - i);
    return out;
  }
}

const built = new WeakMap<ForestMap, Map<number, FlightPath>>();

/** The flight for a map at a size, found once (it is read only after it is built: the opening can replay). */
export function flightPath(map: ForestMap, scale = 1): FlightPath {
  let scales = built.get(map);
  if (!scales) built.set(map, scales = new Map());
  let path = scales.get(scale);
  if (!path) scales.set(scale, path = new FlightPath(map, scale));
  return path;
}
