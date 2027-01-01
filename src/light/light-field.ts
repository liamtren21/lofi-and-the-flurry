import { LIGHT } from '../config.js';
import { BOUNDS } from '../world/forest-map.js';
import type { Footprint } from '../world/props.js';
import { Shimmer } from './shimmer.js';
import { TrunkShadows, type TrunkSpot } from './trunk-shadows.js';
import { TerrainShadows } from './terrain-shadows.js';
import { toHalf } from '../util/half.js';

/**
 * One light splatted into a layer: a soft disc of `radius` metres around (x, z), `y` metres above the ground there.
 * `steady` marks a glow that does not flicker (a mushroom's); it only matters to the drawn light.
 */
export interface LightSplat { x: number; y: number; z: number; radius: number; intensity: number; steady?: boolean }
/** Slot `i` of a reused list of lights, made the first time it is asked for (the lists are kept from frame to frame). */
export const splatAt = (list: LightSplat[], i: number): LightSplat => list[i] ??= { x: 0, y: 0, z: 0, radius: 0, intensity: 0 };
/** Render-only sample of the direct light; direction length describes how one-sided the light is. */
export interface LightDirection { x: number; z: number; height: number; intensity: number }

/** Half-float 0.5 m: the height stored where there is no light (it is never used, the intensity is 0). */
const NEUTRAL_HEIGHT = 0x3800;

/**
 * What a layer keeps per texel besides its light: `read` where the light comes from and how high (gameplay reads the
 * static light; `LightField.directionAt` the rest), `drawn` its lights' mean offset and height (packed for the
 * shaders), `plain` nothing more (the moving window gameplay reads, and the bounce, whose light the shaders read alone).
 */
type LayerKind = 'read' | 'drawn' | 'plain';

/**
 * What a light's shading looked like the last time its owner (a Wick) was splatted (see `LightLayer.add`): reused while
 * the light stands where it stood (exactly, for gameplay's layer; within a few centimetres for a drawn one) over the
 * same texels, so a crowd standing still pays nothing for the buildings' and trunks' shadows.
 */
interface ShadeMemo { x: number; z: number; radius: number; originX: number; originZ: number; c0: number; c1: number; r0: number; r1: number; shaded: boolean; open: Float64Array }

/** Per texel of the patch of the light being splatted (row by row): how much of it gets past what stands in the way. Reused. */
let openness = new Float64Array(64 * 64);

/**
 * A square of the forest seen from above, holding how much candle light reaches each texel, where it mostly comes
 * from, and from how high above the ground it shines. Lights are summed on the CPU (each one a few hundred texels),
 * then packed as half floats (RGBA16F) that the night materials sample: 8-bit channels banded visibly across the
 * wide, smooth falloff of a light pool. Gameplay reads the float sums directly. Packed, a texel holds its lights'
 * mean offset in metres (not just a direction), so a shader knows how far away the light is: a surface level with a
 * flame and close to it is lit far brighter than the ground, glints land where the flame mirrors, and light comes
 * from the flame's real place.
 */
export class LightLayer {
  /** World position of the layer's (0, 0) corner and its size in metres. */
  originX = 0;
  originZ = 0;
  readonly texelSize: number;
  /** Bumped whenever `data` changes, so the texture knows to upload. */
  version = 0;
  /** Half floats per texel: intensity, mean offset to the light (x, z), height of the light above the ground. */
  readonly data: Uint16Array;
  private readonly intensity: Float32Array;
  /** `read` only: sums of the unit direction toward each light times its light (see `addDirection`). */
  private readonly towardX: Float32Array;
  private readonly towardZ: Float32Array;
  /** `drawn` only: sums of offset to the light (metres) times its light, for the packed mean offset. */
  private readonly offsetX: Float32Array;
  private readonly offsetZ: Float32Array;
  /** `read` and `drawn`: sums of the light's height times its light. */
  private readonly height: Float32Array;
  /** Bounds of the texels written since the last clear, so clearing and packing touch only those. */
  private minColumn = Infinity;
  private maxColumn = -Infinity;
  private minRow = Infinity;
  private maxRow = -Infinity;
  private packedMinColumn = 0;
  private packedMaxColumn = -1;
  private packedMinRow = 0;
  private packedMaxRow = -1;
  /** Each owner's last shading (see `ShadeMemo`). */
  private readonly memos = new Map<number, ShadeMemo>();
  /** (Probes switch the memos off to prove they change nothing gameplay reads.) */
  static remember = true;

  constructor(readonly texels: number, readonly size: number, readonly kind: LayerKind, packed = true) {
    this.texelSize = size / texels;
    const count = texels * texels, kept = (yes: boolean): Float32Array => new Float32Array(yes ? count : 0);
    this.data = new Uint16Array(packed ? count * 4 : 0);
    this.intensity = new Float32Array(count);
    this.towardX = kept(kind === 'read'); this.towardZ = kept(kind === 'read');
    this.offsetX = kept(kind === 'drawn'); this.offsetZ = kept(kind === 'drawn');
    this.height = kept(kind !== 'plain');
    if (packed) this.fillNeutral(0, texels - 1, 0, texels - 1);
  }

  /** Empty the layer and move it so its centre sits at (x, z), snapped to whole texels so static light never swims. */
  clear(centerX?: number, centerZ?: number): void {
    if (this.maxColumn >= this.minColumn) {
      for (let row = this.minRow; row <= this.maxRow; row++) {
        const start = row * this.texels + this.minColumn, end = row * this.texels + this.maxColumn + 1;
        this.intensity.fill(0, start, end);
        // (Filling a kept-empty array does nothing.)
        this.towardX.fill(0, start, end); this.towardZ.fill(0, start, end); this.height.fill(0, start, end);
        this.offsetX.fill(0, start, end); this.offsetZ.fill(0, start, end);
      }
    }
    this.minColumn = this.minRow = Infinity; this.maxColumn = this.maxRow = -Infinity;
    if (centerX !== undefined && centerZ !== undefined) {
      const half = this.size / 2;
      this.originX = Math.round((centerX - half) / this.texelSize) * this.texelSize;
      this.originZ = Math.round((centerZ - half) / this.texelSize) * this.texelSize;
    }
  }

  /**
   * Add a light. `occluders` (buildings) cast its shadow: a texel whose line to the flame passes through one gets
   * less of it, softly at the edges (three rays from a flame half a metre wide). `trunks` (the drawn layers only) add
   * the trees' long soft shadows on top, and `terrain` (the drawn static layer) the ground's rises. `core` (drawn layers
   * only, 0..1) gathers that share of the light into a bright heart that falls off like a real flame's (with the square
   * of the distance to it, from its height), so a pool is hot by its flame and darkens fast, instead of an even disc.
   */
  add(light: LightSplat, occluders?: Occluders, trunks?: TrunkShadows, core = 0, terrain?: TerrainShadows, owner?: number, tolerance = 0): void {
    if (light.intensity <= 0 || light.radius <= 0) return;
    const t = this.texelSize, n = this.texels, r = light.radius, rSq = r * r;
    // Keep the outermost texel ring dark, so clamped sampling past the edge reads no light.
    const c0 = Math.max(1, Math.floor((light.x - r - this.originX) / t)), c1 = Math.min(n - 2, Math.floor((light.x + r - this.originX) / t));
    const r0 = Math.max(1, Math.floor((light.z - r - this.originZ) / t)), r1 = Math.min(n - 2, Math.floor((light.z + r - this.originZ) / t));
    if (c0 > c1 || r0 > r1) return;
    this.minColumn = Math.min(this.minColumn, c0); this.maxColumn = Math.max(this.maxColumn, c1);
    this.minRow = Math.min(this.minRow, r0); this.maxRow = Math.max(this.maxRow, r1);
    const width = c1 - c0 + 1, shaded = owner === undefined || !LightLayer.remember ? (this.shade(light, occluders, trunks, terrain, c0, c1, r0, r1) ? openness : null)
      : this.remembered(light, occluders, trunks, terrain, c0, c1, r0, r1, owner, tolerance);
    const intensity = this.intensity, towardX = this.towardX, towardZ = this.towardZ, offsetX = this.offsetX, offsetZ = this.offsetZ, height = this.height;
    const kind = this.kind, lifted = Math.max(0.09, light.y * light.y);
    for (let row = r0; row <= r1; row++) {
      const dz = light.z - (this.originZ + (row + 0.5) * t), dzSq = dz * dz;
      if (dzSq >= rSq) continue;
      let index = row * n + c0;
      for (let column = c0, g = (row - r0) * width; column <= c1; column++, index++, g++) {
        const dx = light.x - (this.originX + (column + 0.5) * t), dSq = dx * dx + dzSq;
        if (dSq >= rSq) continue;
        const open = shaded ? shaded[g] : 1;
        if (open <= 0) continue;
        const fall = 1 - dSq / rSq;
        let shape = fall * fall;
        if (core > 0) { const near = lifted / (dSq + lifted); shape += (near * Math.sqrt(near) * fall - shape) * core; }
        const value = light.intensity * shape * open;
        intensity[index] += value;
        if (kind === 'read') {
          const inverse = dSq > 1e-6 ? value / Math.sqrt(dSq) : 0;
          towardX[index] += dx * inverse; towardZ[index] += dz * inverse;
          height[index] += light.y * value;
        } else if (kind === 'drawn') {
          offsetX[index] += dx * value; offsetZ[index] += dz * value;
          height[index] += light.y * value;
        }
      }
    }
  }

  /**
   * `shade` for an owned light, reusing its owner's last shading while the light stands within `tolerance` metres of
   * where it stood then, over the same texels (0: only exactly there, so what it gives is what `shade` would). Returns
   * the patch's openness, or null when nothing near it casts a shadow.
   */
  private remembered(light: LightSplat, occluders: Occluders | undefined, trunks: TrunkShadows | undefined, terrain: TerrainShadows | undefined,
    c0: number, c1: number, r0: number, r1: number, owner: number, tolerance: number): Float64Array | null {
    let memo = this.memos.get(owner);
    if (memo && memo.originX === this.originX && memo.originZ === this.originZ && memo.radius === light.radius && memo.c0 === c0 && memo.c1 === c1
      && memo.r0 === r0 && memo.r1 === r1 && Math.abs(memo.x - light.x) <= tolerance && Math.abs(memo.z - light.z) <= tolerance) return memo.shaded ? memo.open : null;
    const shaded = this.shade(light, occluders, trunks, terrain, c0, c1, r0, r1), size = (c1 - c0 + 1) * (r1 - r0 + 1);
    if (!memo) {
      // (Owners come and go over a night: let go of the lot now and then.)
      if (this.memos.size > 400) this.memos.clear();
      memo = { x: 0, z: 0, radius: 0, originX: 0, originZ: 0, c0: 0, c1: 0, r0: 0, r1: 0, shaded: false, open: new Float64Array(size) };
      this.memos.set(owner, memo);
    }
    memo.x = light.x; memo.z = light.z; memo.radius = light.radius; memo.originX = this.originX; memo.originZ = this.originZ;
    memo.c0 = c0; memo.c1 = c1; memo.r0 = r0; memo.r1 = r1; memo.shaded = shaded;
    if (!shaded) return null;
    if (memo.open.length < size) memo.open = new Float64Array(size * 2);
    memo.open.set(openness.subarray(0, size));
    return memo.open;
  }

  /**
   * What stands in the way of a light, worked out for its whole patch (`openness`, row by row) before it is splatted:
   * the footprints, then the trunks and the rises. False when nothing near it does (the splat reads no openness).
   */
  private shade(light: LightSplat, occluders: Occluders | undefined, trunks: TrunkShadows | undefined, terrain: TerrainShadows | undefined,
    c0: number, c1: number, r0: number, r1: number): boolean {
    const blockers = occluders ? occluders.gather(light) : 0;
    // Only trunks near this light matter; with none, the splat costs what it always did.
    const posts = trunks && trunks.gather(light) > 0 ? trunks : undefined;
    if (!blockers && !posts && !terrain) return false;
    const t = this.texelSize, size = (c1 - c0 + 1) * (r1 - r0 + 1);
    if (openness.length < size) openness = new Float64Array(size * 2);
    if (blockers > 0) visibility(light, blockers, this.originX, this.originZ, t, c0, c1, r0, r1, openness);
    else openness.fill(1, 0, size);
    posts?.shade(light, this.originX, this.originZ, t, c0, c1, r0, r1, openness);
    terrain?.shade(light, this.originX, this.originZ, t, c0, c1, r0, r1, openness);
    return true;
  }

  /**
   * Converts the sums to half floats: R intensity, G/B mean offset to the light (metres), A light height above the
   * ground (a `plain` layer packs its light alone: G and B 0, A neutral).
   */
  pack(): void {
    const n = this.texels, data = this.data, spill = this.kind === 'plain';
    if (!data.length) return;
    // Neutral before and neutral now: nothing to upload.
    const changed = this.packedMaxColumn >= this.packedMinColumn || this.maxColumn >= this.minColumn;
    // Texels lit last time but not now must go back to neutral.
    if (this.packedMaxColumn >= this.packedMinColumn) this.fillNeutral(this.packedMinColumn, this.packedMaxColumn, this.packedMinRow, this.packedMaxRow);
    if (this.maxColumn >= this.minColumn) {
      for (let row = this.minRow; row <= this.maxRow; row++) {
        let index = row * n + this.minColumn;
        for (let column = this.minColumn; column <= this.maxColumn; column++, index++) {
          const value = this.intensity[index], o = index * 4;
          if (value <= 1e-4) { data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = NEUTRAL_HEIGHT; continue; }
          data[o] = toHalf(value);
          if (spill) continue;
          const inverse = 1 / value;
          data[o + 1] = toHalf(this.offsetX[index] * inverse);
          data[o + 2] = toHalf(this.offsetZ[index] * inverse);
          data[o + 3] = toHalf(this.height[index] * inverse);
        }
      }
    }
    this.packedMinColumn = this.minColumn; this.packedMaxColumn = this.maxColumn;
    this.packedMinRow = this.minRow; this.packedMaxRow = this.maxRow;
    if (changed) this.version++;
  }

  /**
   * Overwrite one channel (1 G, 2 B, 3 A) of the packed texels with `values`, one per texel: for a quantity the shader
   * reads from a channel this layer's own light never uses (see `LightField.shimmer`). Survives until the next `pack`.
   */
  setChannel(channel: 1 | 2 | 3, values: Float32Array): void {
    const data = this.data;
    if (!data.length) return;
    let changed = false;
    for (let i = 0, o = channel; i < values.length; i++, o += 4) {
      const value = values[i], half = value === 0 ? 0 : toHalf(value);
      if (data[o] !== half) { data[o] = half; changed = true; }
    }
    if (changed) this.version++;
  }

  /** Summed light intensity at (x, z), bilinear between texel centres. */
  intensityAt(x: number, z: number): number {
    const t = this.texelSize, n = this.texels;
    const gx = (x - this.originX) / t - 0.5, gz = (z - this.originZ) / t - 0.5;
    if (gx < 0 || gz < 0 || gx >= n - 1 || gz >= n - 1) return 0;
    const column = Math.floor(gx), row = Math.floor(gz), fx = gx - column, fz = gz - row, i = row * n + column, v = this.intensity;
    const top = v[i] + (v[i + 1] - v[i]) * fx, bottom = v[i + n] + (v[i + n + 1] - v[i + n]) * fx;
    return top + (bottom - top) * fz;
  }

  /** True when (x, z) is far enough inside the layer for `intensityAt` to read real texels (the outer ring is kept dark). */
  contains(x: number, z: number): boolean {
    const t = this.texelSize, n = this.texels, gx = (x - this.originX) / t - 0.5, gz = (z - this.originZ) / t - 0.5;
    return gx >= 1 && gz >= 1 && gx < n - 2 && gz < n - 2;
  }

  /** Add unnormalised directional sums to a caller-owned sample (a `read` layer). Does not include the broad bounce light. */
  addDirection(x: number, z: number, out: LightDirection): void {
    const n = this.texels, gx = (x - this.originX) / this.texelSize - 0.5, gz = (z - this.originZ) / this.texelSize - 0.5;
    if (gx < 0 || gz < 0 || gx >= n - 1 || gz >= n - 1) return;
    const column = Math.floor(gx), row = Math.floor(gz), fx = gx - column, fz = gz - row, i = row * n + column;
    const a = (1 - fx) * (1 - fz), b = fx * (1 - fz), c = (1 - fx) * fz, d = fx * fz;
    const v = this.intensity, vx = this.towardX, vz = this.towardZ, h = this.height;
    out.intensity += v[i] * a + v[i + 1] * b + v[i + n] * c + v[i + n + 1] * d;
    out.x += vx[i] * a + vx[i + 1] * b + vx[i + n] * c + vx[i + n + 1] * d;
    out.z += vz[i] * a + vz[i + 1] * b + vz[i + n] * c + vz[i + n + 1] * d;
    out.height += h[i] * a + h[i + 1] * b + h[i + n] * c + h[i + n + 1] * d;
  }

  private fillNeutral(c0: number, c1: number, r0: number, r1: number): void {
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      const o = (row * this.texels + column) * 4;
      this.data[o] = 0; this.data[o + 1] = 0; this.data[o + 2] = 0; this.data[o + 3] = NEUTRAL_HEIGHT;
    }
  }
}

/** How far (m) a drawn light may move before its shading by the trunks and buildings is worked out again (see `ShadeMemo`). */
const DRAWN_SHADE_TOLERANCE = 0.1;
/**
 * Lights within this many metres of each other spill into the bounce as one (see `LightField.clusters`). The spill is
 * about 8.6 m wide: at 1.2 m (0.6 until the Oct 16 2026 perf review) a crowd's spill looks the same in fewer splats.
 */
const BOUNCE_CLUSTER = 1.2;

/** The moving lights are also filed in a coarse grid of this cell size (m), for gameplay questions beyond the camera's window. */
const CELL = 6;
const GRID_MARGIN = 8;

/**
 * All candle light in the forest: a moving window around the camera focus for everything that moves (Wicks,
 * carried pumpkins), and one whole-map layer for lights that rarely change (Hearth, mushrooms, lit lanterns).
 * The window follows the camera, so gameplay asks it only where it reaches (see `movingAt`).
 */
export class LightField {
  /**
   * The moving lights gameplay reads (never drawn, so never packed): their light alone (where it comes from is asked of
   * the lights themselves, see `directionAt`).
   */
  readonly window = new LightLayer(LIGHT.windowTexels, LIGHT.windowSize, 'plain', false);
  /** The same moving lights as the night shaders draw them: hot by each flame, darkening fast (see `LIGHT.core`). Render only. */
  readonly drawnWindow = new LightLayer(LIGHT.windowTexels, LIGHT.windowSize, 'drawn');
  /** The moving lights again, spread wide and faint: drawn only (see LIGHT.bounce). Its G channel carries the static flames' flicker (see `shimmer`). */
  readonly bounce = new LightLayer(LIGHT.bounce.texels, LIGHT.windowSize, 'plain');
  /** The static lights gameplay reads (`lightAt`, `directionAt`): buildings cast shadows, nothing else does. Never drawn, so never packed. */
  readonly still: LightLayer;
  /**
   * The same static lights as the night shaders draw them: `still` plus the trees' shadows (see `useTrunks`). Render
   * only: nothing that decides a game rule reads it, so a trunk's shadow dims the ground without changing who is safe.
   */
  readonly drawn: LightLayer;
  private readonly spill: LightSplat = { x: 0, y: 0, z: 0, radius: 0, intensity: 0 };
  private readonly drawnSplat: LightSplat = { x: 0, y: 0, z: 0, radius: 0, intensity: 0 };
  /** Render only: what the drawn window keeps of each moving light (see LIGHT.near). Tunable while the game runs. */
  drawnScale: number = LIGHT.near.broad;
  /**
   * Render only: the drawn window and the bounce are redrawn every `drawnEvery` frames (2 on a phone, Oct 13 2026: the
   * light map was its biggest single cost, most of it these two); between, they keep the last (their pools lag a
   * frame; the nearest flames are lit per pixel every frame regardless). Gameplay's window is summed every frame.
   */
  drawnEvery = 1;
  private drawnFrame = 0;
  /** Whether this frame redraws the drawn window and the bounce (see `drawnEvery`). */
  private drawing = true;
  /** The static lights last set (see `setStatic`). */
  private statics: readonly LightSplat[] = [];
  /** Reused emitter records let presentation exclude a Wick's own flame without altering the gameplay map. */
  private readonly moving: (LightSplat & { owner: number | undefined })[] = [];
  private movingCount = 0;
  private readonly gridColumns = Math.ceil((BOUNDS.maxX - BOUNDS.minX + GRID_MARGIN * 2) / CELL);
  private readonly gridRows = Math.ceil((BOUNDS.maxZ - BOUNDS.minZ + GRID_MARGIN * 2) / CELL);
  /** Newest moving light in each grid cell, and the one filed before it (indexes into `moving`; -1 ends a cell). */
  private readonly heads = new Int32Array(this.gridColumns * this.gridRows).fill(-1);
  private readonly chain: number[] = [];
  /** The widest moving light this frame: how many cells around a point to read. */
  private reach = 0;
  /** Buildings: they block the light, static and moving (see LightLayer.add). */
  private buildings = new Occluders([]);
  /** What blocks the light as drawn: the buildings, the rocks and the solid props (render only: gameplay's light passes them). */
  private drawnBuildings = new Occluders([]);
  /** Tree trunks, which shade the drawn light only (none until `useTrunks`). */
  private trunkShadows: TrunkShadows | undefined;
  /** The ground's rises, which shade the drawn static light only (none until `useTerrain`). */
  private terrainShadows: TerrainShadows | undefined;
  /** The static flames' living flicker, worked out apart from the layers (render only). */
  private readonly flames = new Shimmer();
  /**
   * The bounce's lights this frame, gathered into clusters before they are splatted (render only): lights of one size
   * within `BOUNCE_CLUSTER` metres of each other are one light of their summed strength at their weighted middle. The
   * spill is several metres wide, so a crowd of sixty spills as it did at a quarter of the cost.
   */
  private readonly clusters = new Map<number, number>();
  private clusterX: number[] = [];
  private clusterZ: number[] = [];
  private clusterSum: number[] = [];
  private clusterRadius: number[] = [];
  private clusterCount = 0;

  constructor() {
    // The whole map, and south past the fence to the village's lit windows and lane lamps.
    const size = Math.max(BOUNDS.maxX - BOUNDS.minX, BOUNDS.maxZ - BOUNDS.minZ) + 30;
    const centerX = (BOUNDS.minX + BOUNDS.maxX) / 2, centerZ = (BOUNDS.minZ + BOUNDS.maxZ) / 2 + 4;
    this.still = new LightLayer(LIGHT.staticTexels, size, 'read', false);
    this.still.clear(centerX, centerZ);
    this.drawn = new LightLayer(LIGHT.staticTexels, size, 'drawn');
    this.drawn.clear(centerX, centerZ);
  }

  /** The buildings: they block the light, static and moving, as gameplay reads it and as it is drawn. Set before `setStatic`. */
  set occluders(footprints: readonly Footprint[]) { this.buildings = new Occluders(footprints); }
  /** What blocks the light as drawn: the buildings, the rocks and the solid props. Set before `setStatic`. */
  set drawnOccluders(footprints: readonly Footprint[]) { this.drawnBuildings = new Occluders(footprints); }

  /** Let these trees shade the drawn static light (render only). Call before `setStatic`. */
  useTrunks(trunks: readonly TrunkSpot[]): void { this.trunkShadows = new TrunkShadows(trunks); }

  /** Let the ground's rises shade the drawn static light (render only). Call before `setStatic`. */
  useTerrain(ground: (x: number, z: number) => number): void { this.terrainShadows = new TerrainShadows(ground); }

  /** Start a frame of moving lights centred on (x, z). */
  begin(x: number, z: number): void {
    this.drawing = ++this.drawnFrame >= this.drawnEvery;
    if (this.drawing) { this.drawnFrame = 0; this.drawnWindow.clear(x, z); this.bounce.clear(x, z); }
    this.window.clear(x, z);
    this.movingCount = 0; this.reach = 0; this.heads.fill(-1);
    this.clusters.clear(); this.clusterCount = 0;
  }
  addMoving(light: LightSplat, owner?: number): void {
    const index = this.movingCount;
    let record = this.moving[index];
    if (!record) { record = { x: 0, y: 0, z: 0, radius: 0, intensity: 0, owner }; this.moving.push(record); }
    record.x = light.x; record.y = light.y; record.z = light.z; record.radius = light.radius; record.intensity = light.intensity; record.owner = owner;
    this.movingCount++;
    const cell = this.cellRow(light.z) * this.gridColumns + this.cellColumn(light.x);
    this.chain[index] = this.heads[cell]; this.heads[cell] = index;
    if (light.radius > this.reach) this.reach = light.radius;
    // (A Wick's shading by the buildings is remembered while it stands still: exactly what it would be again.)
    this.window.add(light, this.buildings, undefined, 0, undefined, owner);
    if (!this.drawing) return;
    const drawn = this.drawnSplat;
    drawn.x = light.x; drawn.y = light.y; drawn.z = light.z; drawn.radius = light.radius * LIGHT.core.movingReach; drawn.intensity = light.intensity * this.drawnScale;
    // (The trunks shade the crew's light as drawn too: a Wick by a tree throws its shadow. As drawn, its shading is
    // reused while it has moved less than a few centimetres: the shadows' soft edges cannot show that.)
    this.drawnWindow.add(drawn, this.drawnBuildings, this.trunkShadows, LIGHT.core.moving, undefined, owner, DRAWN_SHADE_TOLERANCE);
    this.addSpill(light);
  }
  /**
   * A moving light that is only drawn (burning thorns, a story fire): it lights what is seen, never what gameplay
   * reads (`window`), so the Gloam and the crew's company do not change with it.
   */
  addDrawn(light: LightSplat): void {
    if (!this.drawing) return;
    const drawn = this.drawnSplat;
    drawn.x = light.x; drawn.y = light.y; drawn.z = light.z; drawn.radius = light.radius * LIGHT.core.movingReach; drawn.intensity = light.intensity * this.drawnScale;
    this.drawnWindow.add(drawn, this.drawnBuildings, this.trunkShadows, LIGHT.core.moving);
    this.addSpill(light);
  }

  /** File a moving light's spill with its cluster (see `clusters`); they are splatted at `end`. */
  private addSpill(light: LightSplat): void {
    if (light.intensity <= 0 || light.radius <= 0) return;
    const radius = light.radius * LIGHT.bounce.radius, intensity = light.intensity * LIGHT.bounce.intensity;
    const key = (Math.round(radius * 20) * 4096 + Math.floor((light.x - BOUNDS.minX + 64) / BOUNCE_CLUSTER)) * 4096 + Math.floor((light.z - BOUNDS.minZ + 64) / BOUNCE_CLUSTER);
    let index = this.clusters.get(key);
    if (index === undefined) {
      index = this.clusterCount++;
      this.clusters.set(key, index);
      this.clusterX[index] = 0; this.clusterZ[index] = 0; this.clusterSum[index] = 0; this.clusterRadius[index] = radius;
    }
    this.clusterX[index] += light.x * intensity; this.clusterZ[index] += light.z * intensity; this.clusterSum[index] += intensity;
  }

  end(): void {
    if (!this.drawing) return;
    const spill = this.spill;
    for (let i = 0; i < this.clusterCount; i++) {
      const sum = this.clusterSum[i];
      spill.x = this.clusterX[i] / sum; spill.z = this.clusterZ[i] / sum; spill.y = 0; spill.radius = this.clusterRadius[i]; spill.intensity = sum;
      this.bounce.add(spill);
    }
    this.drawnWindow.pack(); this.bounce.pack();
  }

  /**
   * Replace every static light at once; the buildings cast their shadows in both layers, the rocks, props, trunks and
   * the ground's rises in the drawn one only. Gameplay's layer is summed again in full, always in the list's order, so
   * what it reads never depends on the order lanterns were lit in. The drawn layer (render only) splats a light just
   * added on top (a lantern lit: the rises and trunks make a full redraw a hitch) and is redrawn only when one went out.
   */
  setStatic(lights: readonly LightSplat[]): void {
    const added = addedLights(this.statics, lights);
    this.statics = lights;
    this.still.clear();
    for (const light of lights) this.still.add(light, this.buildings);
    if (!added) this.drawn.clear();
    for (const light of added ?? lights) this.drawn.add(light, this.drawnBuildings, this.trunkShadows, light.steady ? 0 : LIGHT.core.static, this.terrainShadows);
    this.drawn.pack();
    this.flames.set(lights);
  }

  /**
   * Render only: give the static flames their flicker for this moment, in the bounce layer's G channel (the shader
   * reads only its R). Every `end()` packs that channel with something else, so call this once a frame after it, before
   * the layers are uploaded.
   */
  shimmer(time: number): void {
    if (!this.drawing) return;
    this.bounce.setChannel(1, this.flames.update(time, this.bounce));
  }

  /** This frame's moving lights (the first `movingTotal` records), for the presentation that lights the nearest per pixel. */
  get movingLights(): readonly LightSplat[] { return this.moving; }
  get movingTotal(): number { return this.movingCount; }
  /** The static lights last set. */
  get staticLights(): readonly LightSplat[] { return this.statics; }

  /** All light reaching ground level at (x, z). */
  lightAt(x: number, z: number): number { return this.movingAt(x, z) + this.still.intensityAt(x, z); }
  /**
   * Only the moving lights (the crew) at (x, z). The window is a render buffer that follows the camera: where it
   * does not reach, the lights are summed one by one (without the buildings' shadows), so a group far from the
   * view still counts as company, and the answer does not change when the player turns the camera.
   */
  movingAt(x: number, z: number): number { return this.window.contains(x, z) ? this.window.intensityAt(x, z) : this.spreadAt(x, z); }

  /** The moving lights at (x, z), summed from the grid: every light near enough to reach it. */
  private spreadAt(x: number, z: number): number {
    const span = Math.ceil(this.reach / CELL), column = this.cellColumn(x), row = this.cellRow(z);
    const c0 = Math.max(0, column - span), c1 = Math.min(this.gridColumns - 1, column + span), r1 = Math.min(this.gridRows - 1, row + span);
    let sum = 0;
    for (let r = Math.max(0, row - span); r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        for (let i = this.heads[r * this.gridColumns + c]; i >= 0; i = this.chain[i]) {
          const light = this.moving[i], rSq = light.radius * light.radius, dx = light.x - x, dz = light.z - z, dSq = dx * dx + dz * dz;
          if (light.intensity <= 0 || dSq >= rSq) continue;
          const fall = 1 - dSq / rSq;
          sum += light.intensity * fall * fall;
        }
      }
    }
    return sum;
  }

  private cellColumn(x: number): number { return Math.max(0, Math.min(this.gridColumns - 1, Math.floor((x - BOUNDS.minX + GRID_MARGIN) / CELL))); }
  private cellRow(z: number): number { return Math.max(0, Math.min(this.gridRows - 1, Math.floor((z - BOUNDS.minZ + GRID_MARGIN) / CELL))); }

  /** Weighted direction and flame height, sampled without changing the light used by gameplay. */
  directionAt(x: number, z: number, out: LightDirection, excludedOwner?: number): void {
    out.x = out.z = out.height = out.intensity = 0;
    this.still.addDirection(x, z, out);
    // The moving lights one by one (the window keeps their light alone): all of them, or all but one Wick's own.
    for (let i = 0; i < this.movingCount; i++) {
      const light = this.moving[i];
      if ((excludedOwner !== undefined && light.owner === excludedOwner) || light.radius <= 0 || light.intensity <= 0) continue;
      const dx = light.x - x, dz = light.z - z, squared = dx * dx + dz * dz;
      if (squared >= light.radius * light.radius) continue;
      const fall = 1 - squared / (light.radius * light.radius), strength = light.intensity * fall * fall;
      const inverse = squared > 1e-6 ? strength / Math.sqrt(squared) : 0;
      out.x += dx * inverse; out.z += dz * inverse; out.height += light.y * strength; out.intensity += strength;
    }
    if (out.intensity > 1e-5) { out.x /= out.intensity; out.z /= out.intensity; out.height /= out.intensity; }
  }
}

/**
 * The lights `next` adds to `previous` (a lantern lit), matched by value; null when `next` lost one of them (a lantern
 * put out, Old Jack cooling) and the drawn layer must be redrawn.
 */
function addedLights(previous: readonly LightSplat[], next: readonly LightSplat[]): LightSplat[] | null {
  const key = (light: LightSplat): string => `${light.x},${light.y},${light.z},${light.radius},${light.intensity},${!!light.steady}`;
  const left = new Map<string, number>();
  for (const light of previous) left.set(key(light), (left.get(key(light)) ?? 0) + 1);
  const added: LightSplat[] = [];
  for (const light of next) {
    const k = key(light), count = left.get(k) ?? 0;
    if (count > 0) left.set(k, count - 1); else added.push(light);
  }
  for (const count of left.values()) if (count > 0) return null;
  return added;
}

/** A footprint as the lights test it: its turn, its walls drawn in (`inset`), and the box round it, worked out once. */
interface Blocker { x: number; z: number; halfWidth: number; halfDepth: number; cos: number; sin: number; hu: number; hv: number; minX: number; maxX: number; minZ: number; maxZ: number; aside: number }

/** Footprints are filed in square cells of this size (m), so a light reads the few around it instead of every one. */
const BLOCKER_CELL = 8;

/**
 * The footprints that block one kind of light (the buildings; or, as drawn, the rocks and props too), filed by where
 * they stand, each with its turn and bounds worked out once instead of once per light.
 */
class Occluders {
  private readonly blockers: Blocker[];
  private readonly minX: number;
  private readonly minZ: number;
  private readonly columns: number;
  private readonly rows: number;
  /** The blockers in cell order: `order[start[cell] … start[cell + 1]]`. */
  private readonly start: Int32Array;
  private readonly order: Int32Array;
  /** The most any footprint's half width and half depth add to a light's reach. */
  private readonly widest: number;

  constructor(footprints: readonly Footprint[]) {
    this.blockers = footprints.map(o => {
      // Tested 0.45 m inside the walls, so the walls themselves (and the ground hugging them on the lit side) keep their light.
      const inset = o.inset ?? 0.45, hu = o.halfWidth - inset, hv = o.halfDepth - inset, bound = Math.sqrt(hu * hu + hv * hv);
      return { x: o.x, z: o.z, halfWidth: o.halfWidth, halfDepth: o.halfDepth, cos: Math.cos(o.yaw), sin: Math.sin(o.yaw), hu, hv,
        minX: o.x - bound, maxX: o.x + bound, minZ: o.z - bound, maxZ: o.z + bound, aside: (bound + RAY_SPREAD + 1e-3) ** 2 };
    });
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, widest = 0;
    for (const b of this.blockers) {
      minX = Math.min(minX, b.x); maxX = Math.max(maxX, b.x); minZ = Math.min(minZ, b.z); maxZ = Math.max(maxZ, b.z);
      widest = Math.max(widest, b.halfWidth + b.halfDepth);
    }
    if (!this.blockers.length) minX = minZ = maxX = maxZ = 0;
    this.minX = minX; this.minZ = minZ; this.widest = widest;
    this.columns = Math.floor((maxX - minX) / BLOCKER_CELL) + 1; this.rows = Math.floor((maxZ - minZ) / BLOCKER_CELL) + 1;
    // Counting sort into cells.
    const cells = this.blockers.map(b => Math.floor((b.z - minZ) / BLOCKER_CELL) * this.columns + Math.floor((b.x - minX) / BLOCKER_CELL));
    this.start = new Int32Array(this.columns * this.rows + 1); this.order = new Int32Array(cells.length);
    for (const cell of cells) this.start[cell + 1]++;
    for (let i = 0; i < this.columns * this.rows; i++) this.start[i + 1] += this.start[i];
    const fill = this.start.slice(0, this.columns * this.rows);
    cells.forEach((cell, i) => { this.order[fill[cell]++] = i; });
  }

  /** Fill `near` with the footprints a light can reach (most lights reach none) and say how many. */
  gather(light: LightSplat): number {
    if (!this.blockers.length) return 0;
    // (Half a metre over: a footprint right at its reach is still found.)
    const reachMost = light.radius + this.widest + 0.5;
    const c0 = Math.max(0, Math.floor((light.x - reachMost - this.minX) / BLOCKER_CELL)), c1 = Math.min(this.columns - 1, Math.floor((light.x + reachMost - this.minX) / BLOCKER_CELL));
    const r0 = Math.max(0, Math.floor((light.z - reachMost - this.minZ) / BLOCKER_CELL)), r1 = Math.min(this.rows - 1, Math.floor((light.z + reachMost - this.minZ) / BLOCKER_CELL));
    let count = 0;
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
      const cell = row * this.columns + column;
      for (let k = this.start[cell]; k < this.start[cell + 1]; k++) {
        const b = this.blockers[this.order[k]], reach = light.radius + b.halfWidth + b.halfDepth, dx = b.x - light.x, dz = b.z - light.z;
        if (dx * dx + dz * dz < reach * reach) near[count++] = b;
      }
    }
    return count;
  }
}

/** The footprints the light being splatted can reach (see `Occluders.gather`; reused, so a splat allocates nothing). */
const near: Blocker[] = [];
/** How far either side of the flame its outer rays start (m): the flame is half a metre wide. */
const RAY_SPREAD = 0.25;
/** Per footprint in `near`, whether it can block any of the texel's rays (see `visibility`). */
let facing = new Uint8Array(64);

/**
 * How much of a flame half a metre wide at the light's place each ground texel of its patch sees past the first
 * `count` footprints in `near`: 0, 1/3, 2/3 or 1 (three rays, each blocked or not), into `open` (the patch row by row,
 * as in `TrunkShadows.shade`; only texels inside the light's circle are written). Only what lies behind a footprint
 * falls dark: each ray is tested against a footprint's box first, then clipped to its two slabs in its own frame.
 */
function visibility(light: LightSplat, count: number, originX: number, originZ: number, t: number, c0: number, c1: number, r0: number, r1: number, open: Float64Array): void {
  const lx = light.x, lz = light.z, rSq = light.radius * light.radius, width = c1 - c0 + 1;
  if (facing.length < count) facing = new Uint8Array(count * 2);
  for (let row = r0; row <= r1; row++) {
    const sz = lz - (originZ + (row + 0.5) * t), szSq = sz * sz;
    if (szSq >= rSq) continue;
    for (let column = c0, g = (row - r0) * width; column <= c1; column++, g++) {
      const sx = lx - (originX + (column + 0.5) * t);
      if (sx * sx + szSq >= rSq) continue;
      const px = lx - sx, pz = lz - sz, dx = px - lx, dz = pz - lz;
      // Which footprints can block any of its rays (Oct 16 2026 perf review: it was the garden's biggest cost on a
      // phone). Every ray starts within RAY_SPREAD of the flame, so one standing further than that past a footprint's
      // round from the line flame to texel cannot touch it, and the full test would find it open too: the same
      // answer, bit for bit, without the rays.
      const span = dx * dx + dz * dz;
      let any = false;
      for (let i = 0; i < count; i++) {
        const b = near[i], wx = b.x - lx, wz = b.z - lz, along = span > 0 ? Math.min(1, Math.max(0, (wx * dx + wz * dz) / span)) : 0;
        const ox = wx - dx * along, oz = wz - dz * along, can = ox * ox + oz * oz <= b.aside;
        facing[i] = can ? 1 : 0;
        if (can) any = true;
      }
      if (!any) { open[g] = 1; continue; }
      const length = Math.sqrt(span) || 1;
      const sideX = -dz / length * RAY_SPREAD, sideZ = dx / length * RAY_SPREAD;
      let seen = 0;
      for (let ray = -1; ray <= 1; ray++) {
        const ax = lx + sideX * ray, az = lz + sideZ * ray;
        if (!rayBlocked(ax, az, px, pz, count)) seen++;
      }
      open[g] = seen / 3;
    }
  }
}

/** Whether the segment from `(ax, az)` to `(px, pz)` hits any flagged footprint among the first `count` in `near`. */
function rayBlocked(ax: number, az: number, px: number, pz: number, count: number): boolean {
  for (let i = 0; i < count; i++) {
    if (!facing[i]) continue;
    const b = near[i];
    // Most rays pass nowhere near: the segment's box against the footprint's box first.
    if ((ax < b.minX && px < b.minX) || (ax > b.maxX && px > b.maxX) || (az < b.minZ && pz < b.minZ) || (az > b.maxZ && pz > b.maxZ)) continue;
    const au = (ax - b.x) * b.cos - (az - b.z) * b.sin, av = (ax - b.x) * b.sin + (az - b.z) * b.cos;
    const bu = (px - b.x) * b.cos - (pz - b.z) * b.sin, bv = (px - b.x) * b.sin + (pz - b.z) * b.cos;
    // Clip the ray's span [0, 1] to the slab |u| ≤ hu, then what is left of it to |v| ≤ hv.
    const du = bu - au, dv = bv - av;
    let t0 = 0, t1 = 1;
    if (Math.abs(du) < 1e-9) { if (Math.abs(au) > b.hu) continue; } else {
      let enter = (-b.hu - au) / du, exit = (b.hu - au) / du;
      if (enter > exit) { const swap = enter; enter = exit; exit = swap; }
      t0 = Math.max(t0, enter); t1 = Math.min(t1, exit);
      if (t0 > t1) continue;
    }
    if (Math.abs(dv) < 1e-9) { if (Math.abs(av) <= b.hv) return true; continue; }
    let enter = (-b.hv - av) / dv, exit = (b.hv - av) / dv;
    if (enter > exit) { const swap = enter; enter = exit; exit = swap; }
    if (!(Math.max(t0, enter) > Math.min(t1, exit))) return true;
  }
  return false;
}
