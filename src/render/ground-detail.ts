import * as THREE from 'three';
import { hash2, valueNoise } from '../util/random.js';
import { dataTexture } from './data-texture.js';

const SIZE = 512;
/** Flagstone cells across one tile: stones of a hand's breadth, a third of a Wick's height. */
const CELLS = 18;
/** Pebble cells across one tile, for the grit between the flagstones. */
const PEBBLE_CELLS = 46;

/** Smallest wrapped difference on a tile of `size`. */
const wrap = (d: number, size: number): number => d - Math.round(d / size) * size;

/** Value noise that repeats every `period` lattice cells, so a texture made from it tiles. */
export function periodicNoise(x: number, y: number, period: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const ix = ((x0 % period) + period) % period, iy = ((y0 % period) + period) % period, jx = (ix + 1) % period, jy = (iy + 1) % period;
  const a = hash2(ix, iy, seed), b = hash2(jx, iy, seed), c = hash2(ix, jy, seed), d = hash2(jx, jy, seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

interface Site { x: number; y: number; rank: number; gap: number; round: number; size: number }

function sites(cells: number, seed: number): Site[] {
  const cell = SIZE / cells, list: Site[] = [];
  for (let cy = 0; cy < cells; cy++) for (let cx = 0; cx < cells; cx++) {
    list.push({ x: (cx + 0.04 + hash2(cx, cy, seed) * 0.92) * cell, y: (cy + 0.04 + hash2(cx, cy, seed + 1) * 0.92) * cell,
      rank: 0.03 + hash2(cx, cy, seed + 2) * 0.97, gap: 0.05 + hash2(cx, cy, seed + 3) * 0.08, round: 0.1 + hash2(cx, cy, seed + 4) * 0.14,
      size: 0.22 + hash2(cx, cy, seed + 5) * 0.2 });
  }
  return list;
}

/** The nearest and second-nearest site to a texel (in cell units), on a wrapped grid of `cells`. */
function nearest(list: Site[], cells: number, x: number, y: number, out: { f1: number; f2: number; site: Site }): void {
  const cell = SIZE / cells, cx = Math.floor(x / cell), cy = Math.floor(y / cell);
  out.f1 = Infinity; out.f2 = Infinity;
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const site = list[((cy + oy + cells) % cells) * cells + ((cx + ox + cells) % cells)];
    const dx = wrap(x - site.x, SIZE), dy = wrap(y - site.y, SIZE), d = Math.sqrt(dx * dx + dy * dy) / cell;
    if (d < out.f1) { out.f2 = out.f1; out.f1 = d; out.site = site; } else if (d < out.f2) out.f2 = d;
  }
}

/**
 * A tiling texture of forest-floor detail, made once at load. R: the rank of the stone or pebble under a texel (0 in
 * the soil between): the shader shows only stones ranked above a threshold, so one texture paves the trails nearly
 * solid and scatters a few stones in the woods. G: soil grain, with rare bright specks of wet grit (1). B: height,
 * flat-topped flagstones rounding off at their edges and small domed pebbles in the gaps. A: soft mottling.
 * Flagstones are Voronoi cells (polygonal, every size, a dark gap of soil between each); mipmapped, so they never
 * shimmer in the distance.
 */
export function groundDetailTexture(): THREE.DataTexture {
  const data = new Uint8Array(SIZE * SIZE * 4);
  const stones = sites(CELLS, 5), pebbles = sites(PEBBLE_CELLS, 31);
  const stone = { f1: 0, f2: 0, site: stones[0] }, pebble = { f1: 0, f2: 0, site: pebbles[0] };
  const grainPeriod = 96, mottlePeriod = 6, wearPeriod = 24;
  const cell = SIZE / CELLS, warpPeriod = 9;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const u = x / SIZE, v = y / SIZE;
    // Warped space: the stones' outlines wobble like broken slate instead of running straight like tiles.
    const wx = x + (periodicNoise(u * warpPeriod, v * warpPeriod, warpPeriod, 71) - 0.5) * cell * 0.7;
    const wy = y + (periodicNoise(u * warpPeriod, v * warpPeriod, warpPeriod, 72) - 0.5) * cell * 0.7;
    nearest(stones, CELLS, wx, wy, stone);
    // A flagstone: flat on top with a slight dome, rounding off toward the gap it shares with its neighbours;
    // its face pitted and worn.
    const edge = stone.f2 - stone.f1, site = stone.site;
    const shoulder = Math.max(0, Math.min(1, (edge - site.gap) / site.round));
    const wear = periodicNoise(u * wearPeriod, v * wearPeriod, wearPeriod, 61) * 0.6 + periodicNoise(u * wearPeriod * 2.5, v * wearPeriod * 2.5, wearPeriod * 2.5, 62) * 0.4;
    // A soft, rounded shoulder (not a bevel), a gentle dome, and a pitted, uneven face.
    const rounded = shoulder * shoulder * (3 - 2 * shoulder);
    let height = shoulder > 0 ? Math.sqrt(rounded) * (0.78 + (1 - Math.min(1, stone.f1)) * 0.22) * (0.78 + wear * 0.26) : 0;
    let rank = height > 0.005 ? site.rank : 0;
    if (height <= 0.005) {
      // In the gap: maybe a pebble.
      nearest(pebbles, PEBBLE_CELLS, x, y, pebble);
      const p = pebble.site, r = pebble.f1 / p.size;
      if (r < 1) { height = Math.sqrt(1 - r * r) * 0.55; rank = p.rank; }
    }
    const grain = 0.5 + (periodicNoise(u * grainPeriod, v * grainPeriod, grainPeriod, 3) - 0.5) * 0.5 + (hash2(x, y, 11) - 0.5) * 0.3;
    const speck = hash2(x, y, 23) > 0.988;
    const mottle = 0.15 + periodicNoise(u * mottlePeriod, v * mottlePeriod, mottlePeriod, 21) * 0.55 + periodicNoise(u * 14, v * 14, 14, 22) * 0.3;
    const i = (y * SIZE + x) * 4;
    data[i] = Math.round(rank * 255);
    data[i + 1] = speck ? 255 : Math.round(Math.max(0, Math.min(0.94, grain)) * 255);
    data[i + 2] = Math.round(Math.max(0, Math.min(1, height)) * 255);
    data[i + 3] = Math.round(Math.max(0, Math.min(1, mottle)) * 255);
  }
  return dataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType, { repeat: true, anisotropy: 8, onceUploaded: true });
}

const LITTER_SIZE = 512;
/** Autumn leaf colours (linear): browns, rust, ochre, wine and a few dull olives. */
const LITTER_COLORS: [number, number, number][] = [
  [0.11, 0.055, 0.024], [0.16, 0.07, 0.025], [0.2, 0.06, 0.018], [0.23, 0.13, 0.03], [0.13, 0.035, 0.022],
  [0.09, 0.08, 0.03], [0.18, 0.11, 0.06], [0.07, 0.04, 0.02],
];

/**
 * A tiling texture of leaf litter for the woods' floor, made once at load: several hundred fallen leaves (oval, some
 * lobed like oak, each with a midrib) piled at random over each other. RGB is the leaf colour (sRGB), A how much leaf
 * covers the soil there, rising toward a leaf's middle (so the pile has relief and the newest leaves sit on top).
 */
export function litterTexture(): THREE.DataTexture {
  const size = LITTER_SIZE, color = new Float32Array(size * size * 3), cover = new Float32Array(size * size);
  const random = (i: number, k: number): number => hash2(i, k, 907);
  const leaves = 900;
  for (let i = 0; i < leaves; i++) {
    const cx = random(i, 1) * size, cy = random(i, 2) * size, angle = random(i, 3) * Math.PI * 2;
    const length = 14 + random(i, 4) * 26, width = length * (0.38 + random(i, 5) * 0.25), lobed = random(i, 6) < 0.35;
    const tone = LITTER_COLORS[Math.floor(random(i, 7) * LITTER_COLORS.length)], shade = 0.75 + random(i, 8) * 0.5;
    const ca = Math.cos(angle), sa = Math.sin(angle), reach = Math.ceil(length / 2 + 2), layer = 0.45 + 0.55 * (i / leaves);
    for (let oy = -reach; oy <= reach; oy++) for (let ox = -reach; ox <= reach; ox++) {
      // Leaf space: u along the leaf (-1 stem … 1 tip), v across.
      const u = (ox * ca + oy * sa) / (length / 2), v = (-ox * sa + oy * ca) / (width / 2);
      if (u < -1 || u > 1) continue;
      const t = (u + 1) / 2;
      let profile = Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.04)), 0.85);
      if (lobed) profile *= 0.82 + 0.18 * Math.cos(t * Math.PI * 9);
      const edge = Math.abs(v) / Math.max(0.01, profile);
      if (edge >= 1) continue;
      const x = ((Math.round(cx) + ox) % size + size) % size, y = ((Math.round(cy) + oy) % size + size) % size, index = y * size + x;
      // Darker along the midrib and toward the rim, a little curl lifting the edges.
      const rib = Math.abs(v) < 0.08 ? 0.72 : 1, rim = 1 - edge * edge * 0.3;
      const k = shade * rib * rim;
      color[index * 3] = tone[0] * k; color[index * 3 + 1] = tone[1] * k; color[index * 3 + 2] = tone[2] * k;
      cover[index] = Math.max(cover[index] * 0.6, layer * (0.55 + 0.45 * (1 - edge * edge)) + edge * edge * 0.15);
    }
  }
  const data = new Uint8Array(size * size * 4);
  const encode = (linear: number): number => Math.round(Math.pow(Math.max(0, Math.min(1, linear)), 1 / 2.2) * 255);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = encode(color[i * 3]); data[i * 4 + 1] = encode(color[i * 3 + 1]); data[i * 4 + 2] = encode(color[i * 3 + 2]);
    data[i * 4 + 3] = Math.round(Math.min(1, cover[i]) * 255);
  }
  return dataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType, { repeat: true, anisotropy: 8, srgb: true, onceUploaded: true });
}

/**
 * A tiling texture of surface relief for stone, bark and old wood, made once at load: R a rolling height, G thin
 * cracks (1 in a crack), B fine grain. Sampled from three sides in world space, so any shape can wear it.
 */
export function surfaceTexture(): THREE.DataTexture {
  const size = 128, data = new Uint8Array(size * size * 4), cells = 9, cell = size / cells;
  const sites: { x: number; y: number }[] = [];
  for (let cy = 0; cy < cells; cy++) for (let cx = 0; cx < cells; cx++) sites.push({ x: (cx + hash2(cx, cy, 41)) * cell, y: (cy + hash2(cx, cy, 42)) * cell });
  const tileNoise = (x: number, y: number, scale: number, seed: number): number => {
    const u = x / size, v = y / size;
    const a = valueNoise(u * scale, v * scale, seed), b = valueNoise((u - 1) * scale, v * scale, seed);
    const c = valueNoise(u * scale, (v - 1) * scale, seed), d = valueNoise((u - 1) * scale, (v - 1) * scale, seed);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    let f1 = Infinity, f2 = Infinity;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const site = sites[((cy + oy + cells) % cells) * cells + ((cx + ox + cells) % cells)];
      const dx = wrap(x - site.x, size), dy = wrap(y - site.y, size), d = Math.sqrt(dx * dx + dy * dy) / cell;
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    const height = 0.5 + tileNoise(x, y, 4, 51) * 0.3 + tileNoise(x, y, 9, 52) * 0.15 + tileNoise(x, y, 19, 53) * 0.07;
    const crack = 1 - Math.min(1, (f2 - f1) / 0.06);
    const i = (y * size + x) * 4;
    data[i] = Math.round(Math.max(0, Math.min(1, height - crack * 0.18)) * 255);
    data[i + 1] = Math.round(crack * 255);
    data[i + 2] = Math.round(Math.max(0, Math.min(1, 0.5 + (hash2(x, y, 54) - 0.5) * 0.8)) * 255);
    data[i + 3] = 255;
  }
  return dataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType, { repeat: true, anisotropy: 4, onceUploaded: true });
}
