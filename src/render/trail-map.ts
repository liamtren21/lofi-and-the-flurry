import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { Node } from 'three/webgpu';
import { BOUNDS } from '../world/forest-map.js';
import type { Walker } from './trample.js';

/**
 * Paths trodden through the grass (render only). Wherever the Keeper, the crew, a pushed pumpkin or the Gloam's feet
 * go, the grass is laid down the way they went and stays down, rising again smoothly over `recover` seconds. One map of
 * the whole woods (`texel` metres; `margin` past the play area, as the grass map), kept as `tile`-texel squares in one
 * array texture, so a frame uploads only the tiles trodden since the last upload (at most every `every` seconds) and
 * those still recovering. Per texel: which way the grass lies and how flat (a vector, x and z, each
 * -1..1, as bytes about 128). A walker lays it down `press` times a second under its foot.
 */
const TRAIL = { texel: 0.25, margin: 10, tile: 64, recover: 5, press: 12, every: 1 / 20 } as const;

/** Stored bytes: 128 is "upright", 1..255 is -1..1. */
const ZERO = 128;

export class TrailMap {
  readonly texture: THREE.DataArrayTexture;
  private readonly data: Uint8Array;
  private readonly minX = BOUNDS.minX - TRAIL.margin;
  private readonly minZ = BOUNDS.minZ - TRAIL.margin;
  private readonly columns: number;
  private readonly rows: number;
  private readonly tilesX: number;
  private readonly tilesZ: number;
  private readonly tiles: number;
  // Keep the last pressure per footprint, so nearby walkers never reset a whole tile.
  private readonly marks = new Map<number, { at: number; x: number; z: number }>();
  private readonly dirty: Uint8Array;
  private clock = 0;
  private sinceUpload = 0;


  constructor() {
    const { texel, tile } = TRAIL;
    this.columns = Math.ceil((BOUNDS.maxX - BOUNDS.minX + TRAIL.margin * 2) / texel);
    this.rows = Math.ceil((BOUNDS.maxZ - BOUNDS.minZ + TRAIL.margin * 2) / texel);
    this.tilesX = Math.ceil(this.columns / tile); this.tilesZ = Math.ceil(this.rows / tile);
    this.tiles = this.tilesX * this.tilesZ;
    this.data = new Uint8Array(tile * tile * 2 * this.tiles).fill(ZERO);
    this.dirty = new Uint8Array(this.tiles);
    const texture = this.texture = new THREE.DataArrayTexture(this.data, tile, tile, this.tiles);
    texture.name = 'Trodden grass';
    texture.format = THREE.RGFormat; texture.type = THREE.UnsignedByteType;
    texture.colorSpace = THREE.NoColorSpace;
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.generateMipmaps = false; texture.flipY = false;
    texture.needsUpdate = true;
  }

  /**
   * Lay the grass down under this frame's walkers (`Walker.tread`; moving, it lies the way they go and splays out from
   * their middle), let each footprint rise independently, and upload what changed.
   */
  update(dt: number, walkers: readonly Walker[], count: number): void {
    this.clock += dt;
    const k = 1 - Math.exp(-TRAIL.press * dt);
    for (let i = 0; i < count; i++) if (walkers[i].tread > 0) this.stamp(walkers[i], k);
    this.sinceUpload += dt;
    if (this.sinceUpload < TRAIL.every) return;
    this.sinceUpload = 0;
    this.recover();
    let any = false;
    for (let t = 0; t < this.tiles; t++) if (this.dirty[t]) { this.texture.addLayerUpdate(t); this.dirty[t] = 0; any = true; }
    if (any) this.texture.needsUpdate = true;
  }

  private stamp(walker: Walker, k: number): void {
    const { texel, tile } = TRAIL, foot = walker.tread, data = this.data;
    const speed = Math.sqrt(walker.vx * walker.vx + walker.vz * walker.vz), going = speed > 0.25 ? 1 / speed : 0;
    const c0 = Math.max(0, Math.floor((walker.x - foot - this.minX) / texel)), c1 = Math.min(this.columns - 1, Math.floor((walker.x + foot - this.minX) / texel));
    const r0 = Math.max(0, Math.floor((walker.z - foot - this.minZ) / texel)), r1 = Math.min(this.rows - 1, Math.floor((walker.z + foot - this.minZ) / texel));
    for (let row = r0; row <= r1; row++) {
      const dz = this.minZ + (row + 0.5) * texel - walker.z;
      for (let column = c0; column <= c1; column++) {
        const dx = this.minX + (column + 0.5) * texel - walker.x, d = Math.sqrt(dx * dx + dz * dz), u = d / foot;
        if (u >= 1) continue;
        // Full under the middle of the foot, less toward its edge; the way it goes, splayed out from its middle.
        const weight = u < 0.55 ? 1 : 1 - (u - 0.55) / 0.45, out = d > 1e-3 ? 0.6 / d : 0;
        let tx = walker.vx * going + dx * out, tz = walker.vz * going + dz * out;
        const length = Math.sqrt(tx * tx + tz * tz);
        if (length < 1e-3) continue;
        tx /= length; tz /= length;
        const layer = Math.floor(row / tile) * this.tilesX + Math.floor(column / tile);
        const o = (layer * tile * tile + (row % tile) * tile + (column % tile)) * 2;
        const x = (data[o] - ZERO) / 127, z = (data[o + 1] - ZERO) / 127, blend = k * weight;
        const bx = Math.round(ZERO + (x + (tx - x) * blend) * 127), bz = Math.round(ZERO + (z + (tz - z) * blend) * 127);
        const mark = this.marks.get(o);
        if (mark) {
          mark.at = this.clock; mark.x = bx - ZERO; mark.z = bz - ZERO;
        } else if (bx !== ZERO || bz !== ZERO) {
          this.marks.set(o, { at: this.clock, x: bx - ZERO, z: bz - ZERO });
        }
        if (bx === data[o] && bz === data[o + 1]) continue;
        data[o] = bx; data[o + 1] = bz;
        this.dirty[layer] = 1;
      }
    }
  }

  private recover(): void {
    const stride = TRAIL.tile * TRAIL.tile * 2;
    for (const [o, mark] of this.marks) {
      if (mark.at === this.clock) continue;
      const u = Math.min(1, (this.clock - mark.at) / TRAIL.recover);
      // Evaluate from the original stamp to avoid accumulating byte rounding errors.
      const remaining = (1 - u) ** 2 * (1 + 2 * u);
      const x = ZERO + Math.round(mark.x * remaining);
      const z = ZERO + Math.round(mark.z * remaining);
      if (x === ZERO && z === ZERO) this.marks.delete(o);
      if (this.data[o] === x && this.data[o + 1] === z) continue;
      this.data[o] = x; this.data[o + 1] = z;
      this.dirty[Math.floor(o / stride)] = 1;
    }
  }

  /** Which way the grass lies at a ground point (x, z) and how flat, as a vector (length 0 upright … 1 flat). */
  at(xz: Node<'vec2'>): Node<'vec2'> {
    const texels = xz.sub(TSL.vec2(this.minX, this.minZ)).div(TRAIL.texel);
    const tile = texels.div(TRAIL.tile).floor().clamp(TSL.vec2(0, 0), TSL.vec2(this.tilesX - 1, this.tilesZ - 1));
    const uv = texels.sub(tile.mul(TRAIL.tile)).div(TRAIL.tile);
    const layer = TSL.int(tile.y.mul(this.tilesX).add(tile.x));
    const stored = TSL.texture(this.texture, uv).depth(layer).level(TSL.int(0)).xy;
    return stored.mul(255).sub(ZERO).div(127);
  }

  dispose(): void { this.texture.dispose(); }
}
