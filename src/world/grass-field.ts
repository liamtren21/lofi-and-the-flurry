import {haulClearance} from './haul-lanes.js';
import { winter, winterTone } from './winter-palette.js';
import * as THREE from 'three';
import {diffuseSky} from '../render/winter-light.js';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import { BOUNDS, type ForestMap } from './forest-map.js';
import { COTTAGES, TEACUPS, GUNNAR_HOUSE, SCARECROW, villageClearance } from './props.js';
import { MOON_DIRECTION, type NightRender } from '../render/night-material.js';
import type { TrampleField } from '../render/trample.js';
import type { TrailMap } from '../render/trail-map.js';
import { fbm, hash2, Random } from '../util/random.js';
import { clamp, smoothstep } from '../util/math.js';
import { uploadFirst } from '../render/upload.js';
import { dataTexture } from '../render/data-texture.js';
import { ViewHold } from '../render/view-hold.js';

/**
 * The grass: where it grows is baked once into a map (`texel` metres, `margin` past the play area), and it is drawn
 * as square patches of blades (`patch` metres, `blades` in one) laid on that map round the camera: every blade near,
 * `farBlades` of them (wider) from `near` metres on, all of them shrinking away over the last `fade` metres of `reach`.
 * A blade is `height` tall (short to lush), `width` wide at its foot, leaning `lean` radians its own way; a trample's
 * push bends it by `push` radians per metre, and trodden flat it tips over at its foot by up to `flat` radians; the breeze sways it
 * `breeze`, and in the wind gusts roll over the meadow in bands `band` metres apart, bending it up to `gust` more.
 */
const GRASS = {
  texel: .5, margin: 10,
  patch: 2, blades: 1600, farBlades: 400,
  // (Grown in over `fade` metres at the far edge and the near blades over `nearFade`: Oct 11 2026, Ricardo saw the
  // grass "pop in"; they were 5 and 3.)
  reach: 24, near: 11, fade: 9, nearFade: 4.5,
  height: [0.14, 0.27], width: 0.015, lean: [0.32, 0.91],
  push: 3.6, flat: 1.5, lay: 1.6,
  breeze: 0.18, gust: 0.35, band: 13,
  /**
   * Nature's unevenness, from a tiling noise laid over the ground (`tile` metres): where blades grow at all (thick tufts,
   * thin gaps and bare spots: `gaps` how bare the barest get, `lush` how full the fullest), how far each is gathered
   * into its tuft (`gather` metres), and how much taller or shorter (`tall`) a tuft or stretch grows than its neighbours.
   */
  uneven: { tile: 16, texels: 128, gaps: 0.96, lush: 1.58, gather: 0.038, tall: 0.28 },
  /** On a phone (a touch screen): fewer blades near, and the grass ends sooner. */
  lite: { blades: 400, reach: 19 },
} as const;

/**
 * The ground's unevenness for the grass (see `GRASS.uneven`), tiling every `tile` metres: R where the blades crowd
 * (tufts a hand or two wide, clumps of a few metres, wide stretches thick or thin, mixed), G how tall they grow there
 * (its own pattern), B and A which way (and how far) a blade is drawn toward the heart of its tuft (−1…1 about 128).
 */
function unevenTexture(): THREE.DataTexture {
  const n = GRASS.uneven.texels, data = new Uint8Array(n * n * 4);
  // Periodic value noise: `cells` lattice cells across the tile, smoothly blended.
  const noise = (u: number, v: number, cells: number, seed: number): number => {
    const x = u * cells, z = v * cells, i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
    const at = (a: number, b: number): number => hash2(((a % cells) + cells) % cells, ((b % cells) + cells) % cells, seed);
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * sx, bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
    return top + (bottom - top) * sz;
  };
  const crowd = (u: number, v: number): number => noise(u, v, 26, 9101) * 0.5 + noise(u, v, 9, 9103) * 0.3 + noise(u, v, 4, 9107) * 0.2;
  const step = 1 / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n, v = (j + 0.5) / n, o = (j * n + i) * 4;
    const here = crowd(u, v);
    // Uphill on the tufts' own scale: blades drift toward the heart of their tuft.
    const gx = noise(u + step, v, 26, 9101) - noise(u - step, v, 26, 9101), gz = noise(u, v + step, 26, 9101) - noise(u, v - step, 26, 9101);
    const length = Math.hypot(gx, gz) || 1, pull = Math.min(1, length * n / 26 * 1.5);
    data[o] = Math.round(clamp((here - 0.5) * 1.6 + 0.56, 0, 1) * 255);
    data[o + 1] = Math.round(clamp(noise(u, v, 13, 9109) * 0.65 + noise(u, v, 5, 9111) * 0.35, 0, 1) * 255);
    data[o + 2] = Math.round(128 + gx / length * pull * 127); data[o + 3] = Math.round(128 + gz / length * pull * 127);
  }
  return dataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType, { name: 'Grass unevenness', repeat: true, onceUploaded: true });
}

/** The patches are laid again only after the camera moved this far (m) or turned this far (rad); the cull is grown to cover both. */
const LAY_MOVE = 0.6;
const LAY_TURN = 0.026;
/** Metres of cull margin per metre of distance for a turn of `LAY_TURN` (its tangent, with some to spare). */
const LAY_SWING = 0.03;
/** Rows of a blade (two vertices each) below its tip vertex. */
const ROWS = 3;
const PER_BLADE = ROWS * 2 + 1;
const INDICES_PER_BLADE = ((ROWS - 1) * 2 + 1) * 3;

/** Where the grass grows: per texel how thick (R), how tall (G) and how dry (B), 0…255. */
export interface GrassMap { data: Uint8Array; columns: number; rows: number; minX: number; minZ: number; texture: THREE.DataTexture }

/** How thick the grass grows at (x, z), 0…1 (bilinear between texels): the ground under thick grass is dark and green. */
export function grassAt(grass: GrassMap, x: number, z: number): number {
  const gx = (x - grass.minX) / GRASS.texel - 0.5, gz = (z - grass.minZ) / GRASS.texel - 0.5;
  if (gx < 0 || gz < 0 || gx >= grass.columns - 1 || gz >= grass.rows - 1) return 0;
  const c = Math.floor(gx), r = Math.floor(gz), fx = gx - c, fz = gz - r, d = grass.data, w = grass.columns;
  const at = (column: number, row: number): number => d[(row * w + column) * 4] / 255;
  const top = at(c, r) + (at(c + 1, r) - at(c, r)) * fx, bottom = at(c, r + 1) + (at(c + 1, r + 1) - at(c, r + 1)) * fx;
  return top + (bottom - top) * fz;
}

/**
 * Where grass may grow: not in Old Jack's trodden yard, on a cottage's doorstep, in the village or on its footpaths, or
 * at a lantern's foot. (Short as it is, it does grow in the pumpkin patches and round the old graves and stumps, where
 * the taller plants are kept out; anything solid keeps it out by `isClear`.)
 */
function grassMayGrow(map: ForestMap, x: number, z: number): boolean {
  // Snow-packed staging areas at the cottage, the village lookout and the parked sleigh.
  const hx = x - map.hearth.x, hz = z - map.hearth.z;
  if(((x-GUNNAR_HOUSE.x+.37)/3.55)**2+((z-GUNNAR_HOUSE.z-4.2)/4.35)**2<1 ||
     (x-SCARECROW.x-.48)**2+(z-SCARECROW.z-.68)**2<2.65**2 ||
     (hx-5.1)**2+(hz+6.3)**2<2.58**2)return false;
  if (hx * hx + hz * hz < 6.5 * 6.5 || villageClearance(x, z, true)) return false;
  for (const cottage of COTTAGES) {
    const dx = x - (cottage.x + Math.sin(cottage.yaw) * 3), dz = z - (cottage.z + Math.cos(cottage.yaw) * 3);
    if (dx * dx + dz * dz < 2.4 * 2.4) return false;
  }
  for (const lantern of map.lanterns) { const dx = x - lantern.x, dz = z - lantern.z; if (dx * dx + dz * dz < 0.8 * 0.8) return false; }
  // Under the teacup (it is not solid ground: it can be pushed away).
  for (const cup of TEACUPS) { const dx = x - cup.x, dz = z - cup.z; if (dx * dx + dz * dz < 1.3 * 1.3) return false; }
  return true;
}

/**
 * Bake where the grass grows: thick in the clearings and along the trails' wide verges and the water's banks, a fuller
 * carpet through the woods (thinner at the trunks), in clumps, never on a trail, in water, in anything solid or where it
 * may not (`grassMayGrow`). Taller in the clearings and by the water, drier (straw at the tips) in the open.
 */
export function bakeGrass(map: ForestMap): GrassMap {
  const t = GRASS.texel, minX = BOUNDS.minX - GRASS.margin, minZ = BOUNDS.minZ - GRASS.margin;
  const columns = Math.ceil((BOUNDS.maxX - BOUNDS.minX + GRASS.margin * 2) / t), rows = Math.ceil((BOUNDS.maxZ - BOUNDS.minZ + GRASS.margin * 2) / t);
  const data = new Uint8Array(columns * rows * 4);
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const x = minX + (column + 0.5) * t, z = minZ + (row + 0.5) * t, o = (row * columns + column) * 4;
    data[o + 3] = 255;
    const trail = map.trailDistance(x, z);
    if (haulClearance(x,z) || trail < 0.05 || map.waterAt(x, z, 0.15) || map.onBridge(x, z) || !grassMayGrow(map, x, z) || !map.isClear(x, z, 0.06)) continue;
    const clearing = map.clearingWeight(x, z), trunks = (1 - map.treeShade(x, z)) / 0.45, bank = map.waterAt(x, z, 1.5) ? 1 : 0;
    const verge = smoothstep(0.05, 0.6, trail) * (1 - smoothstep(4, 8, trail));
    const clumps = smoothstep(-0.3, 0.3, fbm(x / 6.5 + 3.1, z / 6.5 - 8.3, 5303));
    const iceEdge=z>38&&Math.abs(x)<9 ? smoothstep(40.78,43.87,z+.63*Math.sin(x*1.71)+.75*fbm(x*.84,z*.84,5411))*(1-smoothstep(5,9,Math.abs(x))) : 0;
    // Leave a feathered, trampled patch where the children gather outside school.
    const schoolYard = x < -22 && x > -30 && z > 19 && z < 27
      ? smoothstep(1.62,2.62,Math.hypot(x+25.99,(z-23.16)*.85)+.18*(clumps-.5)) : 1;
    const density = schoolYard * (1-iceEdge)*smoothstep(1.86,2.68,Math.hypot(x-35,z+43.25)) * (1-smoothstep(.13,.46,map.beds.section(x,z))) * Math.max(clearing, verge * 0.9, bank * 0.94, 0.88) * (1 - trunks * 0.21) * (0.9 + 0.1 * clumps) * smoothstep(0.05, 0.5, trail);
    const tussocks = smoothstep(-0.2, 0.45, fbm(x / 2.3 - 7, z / 2.3 + 2, 5311));
    const tall = clamp(0.32 + clearing * 0.26 + bank * 0.35 - verge * 0.1 + tussocks * 0.5, 0, 1);
    const dry = clamp(0.3 + clearing * 0.35 - bank * 0.45 - trunks * 0.2 + fbm(x / 9 + 11, z / 9, 5323) * 0.35, 0, 1);
    data[o] = Math.round(clamp(density, 0, 1) * 255); data[o + 1] = Math.round(tall * 255); data[o + 2] = Math.round(dry * 255);
  }
  const texture = dataTexture(data, columns, rows, THREE.RGBAFormat, THREE.UnsignedByteType, { name: 'Grass map' });
  return { data, columns, rows, minX, minZ, texture };
}

/**
 * One patch of blades, the same for every patch (each turned and mirrored its own way, and thinned by the map with its
 * own shuffle, so no two read alike): per vertex where its blade stands in the patch and how far up the blade it is
 * (`bladeAt`: x, z, along 0…1, side −1…1), the blade's own form (`bladeForm`: facing, lean, size, seed), and its place
 * in the patch's order (`bladeOrder` 0…1: the first `farBlades` are the ones drawn far away). Blades in a jittered grid,
 * with a stratified first quarter for distant patches.
 */
function patchGeometry(): { at: THREE.BufferAttribute; form: THREE.BufferAttribute; order: THREE.BufferAttribute; index: THREE.BufferAttribute } {
  const random = new Random(4441), side = Math.round(Math.sqrt(GRASS.blades)), cell = GRASS.patch / side;
  // One jittered root per 2x2 block survives at distance and on touch screens.
  // Its three neighbours fill in around that same root as the camera approaches.
  const spots: [number, number][] = [], detail: [number, number][] = [];
  for (let j = 0; j < side; j += 2) for (let i = 0; i < side; i += 2) {
    const survivor = Math.floor(random.next() * 4);
    for (let k = 0; k < 4; k++) {
      const keep = k === survivor;
      const x = i + (k & 1) + random.range(.12,.88), z = j + (k >> 1) + random.range(.12,.88);
      if (keep) spots.push([(i+1+(x-i-1)*.7)*cell, (j+1+(z-j-1)*.7)*cell]);
      else detail.push([x*cell,z*cell]);
    }
  }
  spots.push(...detail);
  const count = spots.length, at = new Float32Array(count * PER_BLADE * 4), form = new Float32Array(count * PER_BLADE * 4), order = new Float32Array(count * PER_BLADE);
  const index = new Uint16Array(count * INDICES_PER_BLADE);
  spots.forEach(([x, z], blade) => {
    const yaw = random.range(0, Math.PI * 2), lean = random.range(GRASS.lean[0], GRASS.lean[1]), size = 0.76 + random.next() ** 1.4 * 0.53, seed = random.next();
    for (let v = 0; v < PER_BLADE; v++) {
      const tip = v === PER_BLADE - 1, o = blade * PER_BLADE + v;
      at.set([x, z, tip ? 1 : Math.floor(v / 2) / ROWS, tip ? 0 : v % 2 ? 1 : -1], o * 4);
      form.set([yaw, lean, size, seed], o * 4);
      order[o] = blade / count;
    }
    const base = blade * PER_BLADE;
    let k = blade * INDICES_PER_BLADE;
    for (let r = 0; r < ROWS - 1; r++) {
      const a = base + r * 2;
      index[k++] = a; index[k++] = a + 1; index[k++] = a + 2; index[k++] = a + 1; index[k++] = a + 3; index[k++] = a + 2;
    }
    index[k++] = base + (ROWS - 1) * 2; index[k++] = base + (ROWS - 1) * 2 + 1; index[k++] = base + PER_BLADE - 1;
  });
  return { at: new THREE.BufferAttribute(at, 4), form: new THREE.BufferAttribute(form, 4), order: new THREE.BufferAttribute(order, 1), index: new THREE.BufferAttribute(index, 1) };
}

/** One set of patches drawn with one mesh: the patches (x, z, turn, shuffle) and how many are in use. */
interface PatchSet { mesh: THREE.Mesh; geometry: THREE.InstancedBufferGeometry; patches: THREE.InstancedBufferAttribute; capacity: number }

/**
 * The meadows, verges and banks: blades bent as one curve each (a lean of their own, the breeze and the gusts rolling
 * over them, and the trample field: parted round whoever walks through, laid flat underfoot, springing back), lit per
 * vertex by the candle light and the moon (a carpet many blades deep: per pixel it would cost far more than it shows),
 * with tips that glow warm near a flame and silver in the moonlight; crowded and thinned unevenly over the ground (see
 * `unevenTexture`).
 */
export class GrassField {
  private readonly grass: GrassMap;
  /** Per patch cell of the map: the most grass in it (0 none: never drawn) and the ground under its middle. */
  private readonly cellMost: Float32Array;
  private readonly cellGround: Float32Array;
  private readonly cellColumns: number;
  private readonly cellRows: number;
  private readonly material: MeshBasicNodeMaterial;
  private readonly uneven = unevenTexture();
  private readonly nearSet: PatchSet;
  private readonly farSet: PatchSet;
  /** How many blades near patches draw, and how far the grass reaches (less on a phone: see GRASS.lite). */
  private readonly blades: number;
  private readonly reach: number;
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly hold = new ViewHold(LAY_MOVE, LAY_TURN);

  /** `grass`: where it grows (see `bakeGrass`; the ground reads it too). */
  constructor(map: ForestMap, night: NightRender, trample: TrampleField, paths: TrailMap, parent: THREE.Object3D, grass: GrassMap = bakeGrass(map), lite = false) {
    this.grass = grass;
    this.blades = lite ? GRASS.lite.blades : GRASS.blades; this.reach = lite ? GRASS.lite.reach : GRASS.reach;
    // The patch cells and the most grass in each (so empty ground costs nothing), and their ground for culling.
    const per = Math.round(GRASS.patch / GRASS.texel);
    this.cellColumns = Math.ceil(grass.columns / per); this.cellRows = Math.ceil(grass.rows / per);
    this.cellMost = new Float32Array(this.cellColumns * this.cellRows); this.cellGround = new Float32Array(this.cellColumns * this.cellRows);
    for (let row = 0; row < grass.rows; row++) for (let column = 0; column < grass.columns; column++) {
      const cell = Math.floor(row / per) * this.cellColumns + Math.floor(column / per), value = grass.data[(row * grass.columns + column) * 4] / 255;
      if (value > this.cellMost[cell]) this.cellMost[cell] = value;
    }
    for (let j = 0; j < this.cellRows; j++) for (let i = 0; i < this.cellColumns; i++) {
      this.cellGround[j * this.cellColumns + i] = map.ground(grass.minX + (i + 0.5) * GRASS.patch, grass.minZ + (j + 0.5) * GRASS.patch);
    }
    const parts = patchGeometry();
    this.material = this.makeMaterial(night, trample, paths);
    const set = (name: string, blades: number, capacity: number): PatchSet => {
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(parts.at.count * 3), 3));
      geometry.setAttribute('bladeAt', parts.at); geometry.setAttribute('bladeForm', parts.form); geometry.setAttribute('bladeOrder', parts.order);
      geometry.setIndex(parts.index);
      geometry.setDrawRange(0, blades * INDICES_PER_BLADE);
      const patches = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      geometry.setAttribute('grassPatch', patches);
      geometry.instanceCount = 0;
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.name = name; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
      // After the other solid things: whatever stands in front of a patch hides its blades before they are shaded.
      mesh.renderOrder = 6;
      parent.add(mesh);
      return { mesh, geometry, patches, capacity };
    };
    const nearCells = Math.ceil(Math.PI * (GRASS.near + 2) ** 2 / GRASS.patch ** 2), allCells = Math.ceil(Math.PI * (this.reach + 2) ** 2 / GRASS.patch ** 2);
    this.nearSet = set('Grass', this.blades, nearCells);
    this.farSet = set('Grass (far)', GRASS.farBlades, allCells);
  }

  /** The blades' shape, motion and light (see the class doc). */
  private makeMaterial(night: NightRender, trample: TrampleField, paths: TrailMap): MeshBasicNodeMaterial {
    const at = TSL.attribute<'vec4'>('bladeAt', 'vec4'), form = TSL.attribute<'vec4'>('bladeForm', 'vec4'), order = TSL.attribute<'float'>('bladeOrder', 'float');
    const patch = TSL.attribute<'vec4'>('grassPatch', 'vec4'), along = at.z, side = at.w;
    // Where the blade stands: the patch turned a quarter turn at a time and mirrored, its own way.
    const turn = patch.z.mod(4).floor().mul(Math.PI / 2), flip = TSL.step(3.5, patch.z).mul(-2).add(1);
    const local = at.xy.sub(GRASS.patch / 2).mul(TSL.vec2(flip, 1));
    const c = TSL.cos(turn).round(), s = TSL.sin(turn).round();
    const placed = patch.xy.add(GRASS.patch / 2).add(TSL.vec2(local.x.mul(c).sub(local.y.mul(s)), local.x.mul(s).add(local.y.mul(c))));
    const seed = TSL.fract(form.w.add(patch.w));
    // Nature's unevenness (see `unevenTexture`): each blade drawn a little toward the heart of its tuft, then kept or not
    // by how the ground crowds there, so tufts, clumps and bare spots run across the patches' tidy grid.
    const uneven = GRASS.uneven, rough = TSL.texture(this.uneven, placed.div(uneven.tile)).level(TSL.int(0));
    const root = placed.add(rough.ba.sub(0.5).mul(2 * uneven.gather));
    const where = TSL.texture(this.grass.texture, root.sub(TSL.vec2(this.grass.minX, this.grass.minZ)).div(TSL.vec2(this.grass.columns * GRASS.texel, this.grass.rows * GRASS.texel))).level(TSL.int(0));
    const paving=night.paths(TSL.vec3(root.x,0,root.y));
    const density = where.r.mul(TSL.smoothstep(.025,.27,paving).oneMinus()), tall = where.g, dry = where.b;
    // How much of it shows: kept where the map (crowded or thinned by the unevenness) is thick enough for its shuffled
    // seed; the blades only drawn near shrink away before the far patches take over; everything shrinks away at the reach.
    const toCamera = TSL.cameraPosition.xz.sub(root), distance = toCamera.length();
    const crowding = TSL.mix(TSL.float(uneven.gaps), TSL.float(uneven.lush), rough.r);
    const kept = TSL.smoothstep(0, .12, density.mul(crowding).mul(1.12).sub(seed));
    const transition = TSL.smoothstep(GRASS.near - GRASS.nearFade, GRASS.near, distance);
    const detail = TSL.step(GRASS.farBlades / GRASS.blades, order);
    const nearOnly = detail.mul(transition);
    const shown = kept.mul(TSL.float(1).sub(nearOnly)).mul(TSL.float(1).sub(TSL.smoothstep(this.reach - GRASS.fade, this.reach, distance)));
    // Taller in its tufts and in the stretches that grow tall, shorter in the thin places.
    const unevenTall = rough.g.sub(0.5).mul(uneven.tall).add(rough.r.sub(0.5).mul(0.24)).add(1);
    const height0 = TSL.mix(TSL.float(GRASS.height[0]), TSL.float(GRASS.height[1]), tall).mul(form.z).mul(density.mul(0.4).add(0.6)).mul(unevenTall).mul(shown);
    // Its bend, as angles toward a direction: its own lean (fanning out from the middle of its tussock, a little its
    // own way), the breeze and the gusts, and the trample field.
    const tuft = root.div(0.42).floor(), jitter = TSL.fract(TSL.sin(tuft.dot(TSL.vec2(12.9898, 78.233))).mul(43758.5453));
    const centre = tuft.add(0.5).add(TSL.vec2(jitter, TSL.fract(jitter.mul(7.13))).sub(0.5).mul(0.6)).mul(0.42);
    // (And away from the heart of the tuft the unevenness drew it into, which is never on a grid.)
    const yaw = form.x, away = root.sub(centre), heart = rough.ba.sub(0.5).mul(-2);
    const fan = away.div(away.length().max(0.02)).mul(0.45).add(heart.mul(1.6));
    const own = TSL.normalize(fan.mul(1.6).add(TSL.vec2(TSL.sin(yaw), TSL.cos(yaw)))).mul(form.y);
    const windward = night.windDirection, time = night.time;
    // Keep phase continuous when gust strength changes.
    const bands = TSL.sin(root.dot(windward).mul((Math.PI * 2) / GRASS.band).sub(time.mul(1.12))).mul(0.5).add(0.5);
    const across = TSL.sin(root.dot(TSL.vec2(windward.y, windward.x.negate())).mul(0.21).add(time.mul(0.37))).mul(0.3).add(0.7);
    const flutter = TSL.sin(time.mul(2.1).add(root.x.mul(2.5)).add(root.y.mul(1.7)).add(seed.mul(.65))).mul(TSL.float(0.034).add(night.wind.mul(0.04)));
    const sway = TSL.float(GRASS.breeze).mul(bands.mul(0.6).add(0.4)).add(night.wind.mul(GRASS.gust).mul(bands.mul(across))).add(flutter);
    const pressed = trample.at(TSL.vec3(root.x, 0, root.y));
    const bend = own.add(windward.mul(sway)).add(pressed.xy.mul(GRASS.push));
    const angle = bend.length().clamp(0.001, 1.45), toward = bend.div(bend.length().max(0.001));
    // Trodden down (underfoot just now, the trample field; and along the paths trodden in the last five seconds), it is
    // crushed at its foot: the whole blade tips over from the ground the way the feet went, curve and all, a little
    // crumpled (shorter) where it lies flattest.
    const laid = pressed.zw.add(paths.at(root)).mul(GRASS.lay), flat = laid.div(laid.length().max(1)), lay = flat.length().mul(GRASS.flat);
    const height = height0.mul(TSL.float(1).sub(flat.length().mul(0.22)));
    // One curve from the foot: bent evenly along its length (an arc), so a blade pushed over keeps its length.
    const curl = angle.mul(along);
    const out = height.mul(TSL.float(1).sub(TSL.cos(curl))).div(angle), up = height.mul(TSL.sin(curl)).div(angle);
    const way = flat.div(flat.length().max(0.001));
    const ahead = toward.dot(way).mul(out);
    const forward = ahead.mul(TSL.cos(lay)).add(up.mul(TSL.sin(lay))), rise = up.mul(TSL.cos(lay)).sub(ahead.mul(TSL.sin(lay)));
    // (Rooted in the ground as it is drawn: the filtered grid stood blades in the air or sunk them on a bank's crease.)
    const ground = night.groundExact(TSL.vec3(root.x, 0, root.y));
    // Rotate only the displacement along the footprint. With no footprint
    // the original horizontal arc must survive, including the wind.
    const bent = root.add(toward.mul(out)).add(way.mul(forward.sub(ahead)));
    const spine = TSL.vec3(bent.x, ground.add(rise.max(0.004)), bent.y);
    // Its width runs across it, turned partly toward the camera so no blade is ever seen edge on; wider far away,
    // where there are fewer of them.
    const own2 = TSL.vec2(TSL.cos(yaw), TSL.sin(yaw).negate()), facing = TSL.normalize(TSL.vec2(toCamera.y, toCamera.x.negate()).add(TSL.vec2(1e-4, 0)));
    const aside = TSL.normalize(own2.add(facing.mul(TSL.sign(own2.dot(facing)).add(0.001)).mul(1.5)));
    // (Full through its middle, pointed at its tip.)
    const fill = this.blades === GRASS.farBlades
      ? transition.mul(.35).add(1.55)
      : detail.oneMinus().mul(transition).mul(.95).add(1);
    const width = TSL.float(GRASS.width).mul(form.z).mul(along.pow(1.23).oneMinus()).mul(fill).mul(shown);
    const position = spine.add(TSL.vec3(aside.x, 0, aside.y).mul(width.mul(side)));
    // Lit per vertex: a soft normal (the blade's own, facing the eye, leaned well up toward the sky).
    const tangent = TSL.vec3(toward.x.mul(TSL.sin(curl)), TSL.cos(curl), toward.y.mul(TSL.sin(curl)));
    const blade = TSL.normalize(TSL.cross(TSL.vec3(aside.x, 0, aside.y), tangent));
    const normal = TSL.normalize(blade.mul(TSL.sign(blade.dot(TSL.cameraPosition.sub(position))).add(0.001)).add(TSL.vec3(0, 2.55, 0)));
    const candles = night.candles(position, normal, up);
    const mask = night.shadeSample(position), contact = mask.x.mul(0.35), moon = TSL.float(1).sub(TSL.max(contact, mask.y)).mul(1.1);
    const pool = TSL.mix(TSL.vec3(1, 0.72, 0.55), TSL.vec3(1, 1.18, 1.3), TSL.smoothstep(0.06, 1.3, candles)).mul(night.candleColor);
    const moonward = TSL.vec3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z);
    const lit = night.moonColor.mul(normal.y.mul(0.45).add(0.55)).mul(moon)
      .add(pool.mul(candles).mul(.58).mul(TSL.float(1).sub(contact)))
      .add(night.moonColor.mul(normal.dot(moonward).max(0).mul(night.moonLight.x).mul(moon)));
    // Thin leaves let the light through toward their tips: warm by a flame, silver under the moon.
    const tips = along.mul(along);
    const glow = pool.mul(candles).mul(tips.mul(0.14)).add(night.moonColor.mul(moon).mul(tips.mul(0.08)));
    // Dark at the foot, green up the blade, olive to straw at the tip (drier in the open); each blade its own shade.
    // (Crushed grass bruises paler and drier: a trodden path reads as a lane of straw-olive through the green.)
    const dryness = dry.add(TSL.fract(seed.mul(7.31)).sub(0.5).mul(0.5)).add(flat.length().mul(0.55)).clamp(0, 1);
    const middle = TSL.mix(winterTone(winter.blade), winterTone(winter.dry), dryness.mul(0.6));
    // Snow settles in patches, leaving the neighbouring blades green.
    const frost = TSL.smoothstep(.41,.74,rough.g.mul(.82).add(TSL.fract(seed.mul(17.3)).mul(.18))).mul(.84);
    const tip = TSL.mix(winterTone(winter.shoot), winterTone(winter.powder), frost);
    const albedo = TSL.mix(TSL.mix(winterTone(winter.root), middle, TSL.smoothstep(0, 0.4, along)), tip, TSL.smoothstep(0.40, 1, along))
      .mul(TSL.fract(seed.mul(13.1)).mul(0.1).add(0.95));
    const material = new MeshBasicNodeMaterial({ name: 'Grass', side: THREE.DoubleSide });
    material.toneMapped = false; material.fog = false;
    material.positionNode = position;
    // Trodden grass lies in its neighbours' shade: where the crew went shows as a darker swath until it rises again.
    const trodden = TSL.float(1).sub(flat.length().mul(0.5));
    const shade = TSL.vertexStage(albedo.mul(lit.add(diffuseSky(normal).mul(TSL.vec3(.16,.25,.21)))).add(glow.mul(albedo.mul(1.6).add(0.06))).mul(trodden) as Node<'vec3'>);
    material.colorNode = night.finish(shade.add(TSL.vec3(.033,.047,.049)), TSL.positionWorld);
    return material;
  }

  /** Lay the patches round the camera (`warm`: draw at least one, so its pipeline compiles behind the loading cover). */
  update(camera: THREE.PerspectiveCamera, warm = false): void {
    camera.updateMatrixWorld();
    const x = camera.position.x, z = camera.position.z;
    // Patches stand on a fixed grid, so only which are drawn (and which set) changes; that is picked with a margin and
    // kept until the camera has moved or turned past what the margin covers.
    if (!warm && this.hold.holds(camera)) return;
    this.hold.take(camera);
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection);
    const grass = this.grass, size = GRASS.patch;
    const near = this.nearSet, far = this.farSet, nearData = near.patches.array as Float32Array, farData = far.patches.array as Float32Array;
    const span = Math.ceil(this.reach / size) + 1, ci = Math.floor((x - grass.minX) / size), cj = Math.floor((z - grass.minZ) / size);
    let nearCount = 0, farCount = 0;
    for (let j = Math.max(0, cj - span); j <= Math.min(this.cellRows - 1, cj + span); j++) for (let i = Math.max(0, ci - span); i <= Math.min(this.cellColumns - 1, ci + span); i++) {
      const cell = j * this.cellColumns + i;
      if (this.cellMost[cell] < 0.03) continue;
      const ox = grass.minX + i * size, oz = grass.minZ + j * size, mx = ox + size / 2, mz = oz + size / 2;
      const distance = Math.sqrt((mx - x) ** 2 + (mz - z) ** 2);
      if (distance > this.reach + 1.5 + LAY_MOVE) continue;
      this.sphere.center.set(mx, this.cellGround[cell] + 0.15, mz); this.sphere.radius = 1.6 + LAY_MOVE + distance * LAY_SWING;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      const isNear = distance < GRASS.near + 1.5 && nearCount < near.capacity;
      if (!isNear && farCount >= far.capacity) continue;
      const data = isNear ? nearData : farData, o = (isNear ? nearCount++ : farCount++) * 4;
      // Each patch turned and mirrored its own way (one of eight), and its blades shuffled its own way.
      data[o] = ox; data[o + 1] = oz; data[o + 2] = Math.floor(hash2(i, j, 811) * 8); data[o + 3] = hash2(i, j, 812);
    }
    if (warm) { nearCount = Math.max(1, nearCount); farCount = Math.max(1, farCount); }
    near.geometry.instanceCount = nearCount; far.geometry.instanceCount = farCount;
    uploadFirst(near.patches, nearCount); uploadFirst(far.patches, farCount);
  }

  dispose(): void {
    for (const set of [this.nearSet, this.farSet]) { set.mesh.removeFromParent(); set.geometry.dispose(); }
    this.material.dispose();
    this.grass.texture.dispose(); this.uneven.dispose();
  }
}
