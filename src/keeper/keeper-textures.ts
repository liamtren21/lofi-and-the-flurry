import * as THREE from 'three';
import { hash2 } from '../util/random.js';
import { periodicNoise } from '../render/ground-detail.js';
import { releaseSourceOnUpload } from '../render/memory-budget.js';
import { clamp } from '../util/math.js';

/** The Keeper's cloth, embroidery, leather and wood, generated once at load. All tile and are mipmapped. */
export interface KeeperTextures {
  wool: THREE.DataTexture;
  embroidery: THREE.DataTexture;
  leather: THREE.DataTexture;
  wood: THREE.DataTexture;
}

const byte = (value: number): number => Math.round(clamp(value, 0, 1) * 255);

function texture(data: Uint8Array, width: number, height: number, clampV = false): THREE.DataTexture {
  const result = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  result.colorSpace = THREE.NoColorSpace;
  result.wrapS = THREE.RepeatWrapping;
  result.wrapT = clampV ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  result.magFilter = THREE.LinearFilter; result.minFilter = THREE.LinearMipmapLinearFilter;
  result.generateMipmaps = true; result.anisotropy = 8; result.flipY = false;
  result.needsUpdate = true;
  return releaseSourceOnUpload(result);
}

/**
 * Wool, about 22 cm a tile: R the dye's blotchy unevenness and wear, G fuzz (short fibres standing off the cloth),
 * B a twill weave's diagonal ribs, A rare specks of lint.
 */
function woolTexture(): THREE.DataTexture {
  const size = 256, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = (y * size + x) * 4;
    const mottle = 0.5 + (periodicNoise(u * 5, v * 5, 5, 301) - 0.5) * 0.8 + (periodicNoise(u * 13, v * 13, 13, 302) - 0.5) * 0.35;
    // Short, tapered fibres in the nap. Wrap the cell seeds so the tile and its mipmaps remain seamless.
    let fibre = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const cx = Math.floor(x / 8) + ox, cy = Math.floor(y / 8) + oy, sx = (cx + 32) % 32, sy = (cy + 32) % 32;
      const seed = hash2(sx, sy, 306), angle = -0.7 + (seed - 0.5) * 1.3;
      const dx = x - (cx + hash2(sx, sy, 307)) * 8, dy = y - (cy + hash2(sx, sy, 308)) * 8;
      const along = dx * Math.cos(angle) + dy * Math.sin(angle), across = dy * Math.cos(angle) - dx * Math.sin(angle);
      const taper = Math.max(0, 1 - (along / (2.5 + seed * 3)) ** 2);
      fibre = Math.max(fibre, Math.exp(-across * across / 0.32) * taper);
    }
    const fuzz = 0.35 + periodicNoise(u * 64, v * 64, 64, 303) * 0.25 + fibre * 0.4;
    // Twill: ribs running on the diagonal, each broken into short floats of thread.
    const rib = 0.5 + 0.5 * Math.sin((x + y) / size * Math.PI * 2 * 48);
    const float = 0.5 + 0.5 * Math.sin((x - y) / size * Math.PI * 2 * 96);
    data[i] = byte(mottle);
    data[i + 1] = byte(fuzz);
    data[i + 2] = byte(rib * 0.75 + float * 0.25);
    data[i + 3] = hash2(x, y, 305) > 0.996 ? 255 : 0;
  }
  return texture(data, size, size);
}

/** Distance from (x, y) to the segment a–b. */
function segment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  const ex = x - ax - dx * t, ey = y - ay - dy * t;
  return Math.sqrt(ex * ex + ey * ey);
}

/** A spiral as a polyline: from `start` radius at angle `from`, winding `turns` (signed) inward to `end` radius. */
function spiral(cx: number, cy: number, from: number, turns: number, start: number, end: number): number[] {
  const points: number[] = [], steps = 72;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps, angle = from + turns * Math.PI * 2 * t, radius = start + (end - start) * Math.pow(t, 0.85);
    points.push(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  }
  return points;
}

/**
 * The scrollwork the Keeper's bands are embroidered with, two repeats to a tile: between a twisted cord along each edge
 * and a fine inner line, a vine waves along the band, curling into a spiral at every crest and trough, with a leaf
 * off each slope and a gold knot in the spaces between. R cream thread, G gold thread (each with antialiased edges),
 * B how high the satin stitches stand (domed across each thread), A the stitches' fine slant.
 * u runs along the band (repeat it), v across it (clamped).
 */
function embroideryTexture(): THREE.DataTexture {
  // Band units: v spans 1, a motif runs 2 along, a tile holds two motifs; 128 texels to the unit.
  const width = 512, height = 128, unit = 128, pixel = 1 / unit;
  const cream = new Float32Array(width * height), gold = new Float32Array(width * height), raised = new Float32Array(width * height);
  /** Lay a thread `half` wide wherever its distance field `distance(x, y)` (band units) is small, over a box of texels. */
  const lay = (x0: number, x1: number, y0: number, y1: number, half: number, color: Float32Array, distance: (x: number, y: number) => number): void => {
    const px0 = Math.floor(x0 * unit), px1 = Math.ceil(x1 * unit), py0 = Math.max(0, Math.floor(y0 * unit)), py1 = Math.min(height - 1, Math.ceil(y1 * unit));
    for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
      const d = distance((px + 0.5) / unit, (py + 0.5) / unit), cover = clamp((half - d) / pixel + 0.5, 0, 1);
      if (cover <= 0) continue;
      const index = py * width + (((px % width) + width) % width);
      color[index] = Math.max(color[index], cover);
      raised[index] = Math.max(raised[index], Math.sqrt(clamp(1 - (d / half) ** 2, 0, 1)) * cover);
    }
  };
  const polyline = (points: number[]) => (x: number, y: number): number => {
    let best = Infinity;
    for (let k = 0; k + 3 < points.length; k += 2) best = Math.min(best, segment(x, y, points[k], points[k + 1], points[k + 2], points[k + 3]));
    return best;
  };
  const tileLength = width / unit;
  // Twisted cords along both edges, fine gold lines inside them, and the waving vine, the whole tile long.
  for (const [a, b] of [[0.05, 0.12], [0.88, 0.95]]) lay(0, tileLength, a - 0.02, b + 0.02, (b - a) / 2, cream, (_x, y) => Math.abs(y - (a + b) / 2));
  for (const line of [0.175, 0.825]) lay(0, tileLength, line - 0.03, line + 0.03, 0.011, gold, (_x, y) => Math.abs(y - line));
  lay(0, tileLength, 0.28, 0.72, 0.03, cream, (x, y) => Math.abs(y - (0.5 + 0.17 * Math.sin(Math.PI * x))) / Math.sqrt(1 + (0.17 * Math.PI * Math.cos(Math.PI * x)) ** 2));
  for (let motif = 0; motif < tileLength / 2; motif++) {
    const o = motif * 2;
    // A curl hanging under each crest and rising over each trough.
    for (const [cx, cy, from, turns] of [[0.66, 0.405, Math.PI * 0.62, -1.35], [1.66, 0.595, -Math.PI * 0.62, 1.35]]) {
      const curl = polyline(spiral(o + cx, cy, from, turns, 0.205, 0.035));
      lay(o + cx - 0.26, o + cx + 0.26, cy - 0.26, cy + 0.26, 0.026, cream, curl);
    }
    // A leaf off each slope: an ellipse pinched to a point at its tip, filled, with a raised rim.
    for (const [lx, ly, angle] of [[0.08, 0.67, 2.2], [1.08, 0.33, -2.2]]) {
      const c = Math.cos(angle), sn = Math.sin(angle), length = 0.085;
      const leaf = (x: number, y: number): number => {
        const dx = x - o - lx, dy = y - ly, along = dx * c + dy * sn, across = -dx * sn + dy * c;
        const half = 0.034 * Math.sqrt(clamp(1 - (along / length) ** 2, 0, 1)) * (along > 0 ? 1 - (along / length) * 0.5 : 1);
        return Math.abs(along) < length ? Math.max(0, Math.abs(across) - half) * 0.5 + Math.abs(across) / Math.max(half, 0.001) * 0.012 : Math.hypot(Math.abs(along) - length, across) + 0.012;
      };
      lay(o + lx - 0.12, o + lx + 0.12, ly - 0.12, ly + 0.12, 0.016, cream, leaf);
    }
    // Gold knots in the open spaces.
    for (const [kx, ky] of [[0.2, 0.27], [1.2, 0.73]]) lay(o + kx - 0.05, o + kx + 0.05, ky - 0.05, ky + 0.05, 0.034, gold, (x, y) => Math.hypot(x - o - kx, y - ky));
  }
  const data = new Uint8Array(width * height * 4);
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    const X = (px + 0.5) / unit, Y = (py + 0.5) / unit, index = py * width + px, i = index * 4;
    // The cords' twist and the satin stitches' slant, as fine stripes across the thread.
    const stripes = Y < 0.13 || Y > 0.87 ? 0.5 + 0.5 * Math.sin((X * 12 + Y * 9) * Math.PI * 2) : 0.5 + 0.5 * Math.sin((X - Y) * Math.PI * 2 * 26);
    data[i] = byte(cream[index]); data[i + 1] = byte(gold[index]); data[i + 2] = byte(raised[index]); data[i + 3] = byte(stripes);
  }
  return texture(data, width, height, true);
}

/**
 * Worn leather, about 14 cm a tile: R tone (darker where handled, paler where rubbed), G the pebbled grain, B creases,
 * A pale scratches.
 */
function leatherTexture(): THREE.DataTexture {
  const size = 256, data = new Uint8Array(size * size * 4), cells = 36, cell = size / cells;
  const sites: { x: number; y: number }[] = [];
  for (let cy = 0; cy < cells; cy++) for (let cx = 0; cx < cells; cx++) sites.push({ x: (cx + hash2(cx, cy, 401)) * cell, y: (cy + hash2(cx, cy, 402)) * cell });
  const wrap = (d: number): number => d - Math.round(d / size) * size;
  // Pale scratches, drawn first over their own bounds (wrapping round the tile).
  const scratched = new Float32Array(size * size);
  for (let s = 0; s < 14; s++) {
    const ax = hash2(s, 1, 403) * size, ay = hash2(s, 2, 403) * size, angle = hash2(s, 3, 403) * Math.PI, length = 8 + hash2(s, 4, 403) * 30;
    const bx = ax + Math.cos(angle) * length, by = ay + Math.sin(angle) * length;
    for (let y = Math.floor(Math.min(ay, by)) - 2; y <= Math.ceil(Math.max(ay, by)) + 2; y++) for (let x = Math.floor(Math.min(ax, bx)) - 2; x <= Math.ceil(Math.max(ax, bx)) + 2; x++) {
      const index = (((y % size) + size) % size) * size + (((x % size) + size) % size);
      scratched[index] = Math.max(scratched[index], 1 - segment(x, y, ax, ay, bx, by) / 0.9);
    }
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = (y * size + x) * 4;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    let f1 = Infinity, f2 = Infinity;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const site = sites[((cy + oy + cells) % cells) * cells + ((cx + ox + cells) % cells)];
      const ex = wrap(x - site.x), ey = wrap(y - site.y), d = Math.sqrt(ex * ex + ey * ey) / cell;
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    const grain = clamp((f2 - f1) / 0.35, 0, 1);
    const warp = periodicNoise(u * 4, v * 4, 4, 404) * 0.9;
    const crease = Math.max(0, 1 - Math.abs(Math.sin((v * 3 + warp) * Math.PI * 3)) / 0.06) * (0.4 + periodicNoise(u * 6, v * 6, 6, 405) * 0.6)
      + Math.max(0, 1 - Math.abs(Math.sin((u * 5 + periodicNoise(u * 7, v * 7, 7, 406)) * Math.PI * 4)) / 0.04) * 0.35;
    const tone = 0.5 + (periodicNoise(u * 3, v * 3, 3, 407) - 0.5) * 0.7 + (periodicNoise(u * 11, v * 11, 11, 408) - 0.5) * 0.3;
    data[i] = byte(tone); data[i + 1] = byte(grain); data[i + 2] = byte(crease); data[i + 3] = byte(scratched[y * size + x] * 0.8);
  }
  return texture(data, size, size);
}

/** Polished wood, grain along u, about 20 cm a tile: R tone (early and late wood), G grain relief, B open pores. */
function woodTexture(): THREE.DataTexture {
  const size = 256, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = (y * size + x) * 4;
    // Rings run along u, gently wandering; late wood is a thin darker line at the end of each ring; long streaks
    // and open pores run with the grain.
    const warp = periodicNoise(u * 2, v * 3, 3, 501) * 0.55 + periodicNoise(u * 5, v * 9, 9, 502) * 0.12;
    const band = ((v * 17 + warp * 3) % 1 + 1) % 1;
    const late = Math.max(0, Math.min(1, (band - 0.72) / 0.2)) * Math.max(0, Math.min(1, (1 - band) / 0.05));
    const streak = periodicNoise(u * 2, v * 72, 72, 505) - 0.5;
    const pore = hash2(Math.floor(x / 4), y, 503) > 0.94 ? 1 : 0;
    const tone = 0.74 - late * 0.38 + streak * 0.28 + (periodicNoise(u * 3, v * 12, 12, 504) - 0.5) * 0.18 - pore * 0.14;
    data[i] = byte(tone); data[i + 1] = byte(late); data[i + 2] = byte(pore); data[i + 3] = 255;
  }
  return texture(data, size, size);
}

export function keeperTextures(): KeeperTextures {
  return { wool: woolTexture(), embroidery: embroideryTexture(), leather: leatherTexture(), wood: woodTexture() };
}
