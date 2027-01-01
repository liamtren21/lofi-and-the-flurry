import * as THREE from 'three';
import { hash2 } from '../util/random.js';
import { dataTexture } from './data-texture.js';

/**
 * Old timber, made once at load: a tile `WOOD_TILE.across` metres across the grain by `WOOD_TILE.along` along it,
 * worn by every wooden prop in its own frame (see `propMaterial`). R the fibres' tone (pale earlywood, dark latewood
 * lines, wandering a little as a real board's grain does and swirling round the knots), G the checks (long thin
 * splits along the grain, 1 in a split), B the knots (1 at a knot's dark heart), A the height (fibres raised, splits
 * deep, knots proud).
 */
export const WOOD_TILE = { across: 0.42, along: 1.6 } as const;

const SIZE = 256;
/** Texels across the tile (both ways). */
export const WOOD_TEXELS = SIZE;

/** Periodic value noise along one axis: `cells` lattice cells over `size` texels, smoothly blended. */
function noise1(x: number, cells: number, seed: number): number {
  const u = ((x / SIZE) * cells % cells + cells) % cells, i = Math.floor(u), f = u - i, s = f * f * (3 - 2 * f);
  return hash2(i, 0, seed) * (1 - s) + hash2((i + 1) % cells, 0, seed) * s;
}

/** Periodic value noise over the tile: `cx` by `cy` lattice cells. */
function noise2(x: number, y: number, cx: number, cy: number, seed: number): number {
  const u = ((x / SIZE) * cx % cx + cx) % cx, v = ((y / SIZE) * cy % cy + cy) % cy;
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
  const a = hash2(i, j, seed), b = hash2((i + 1) % cx, j, seed), c = hash2(i, (j + 1) % cy, seed), d = hash2((i + 1) % cx, (j + 1) % cy, seed);
  return (a * (1 - su) + b * su) * (1 - sv) + (c * (1 - su) + d * su) * sv;
}

/** Shortest signed distance from `a` to `b` on a ring of `SIZE` texels. */
const around = (a: number, b: number): number => { const d = ((a - b) % SIZE + SIZE * 1.5) % SIZE - SIZE / 2; return d; };

export function woodTexture(): THREE.DataTexture {
  const data = new Uint8Array(SIZE * SIZE * 4);
  // A few knots (where, how wide across the grain, how long along it) and the splits running along the grain.
  const knots = [0, 1, 2].map(k => ({ x: hash2(k, 1, 7101) * SIZE, y: hash2(k, 2, 7101) * SIZE, r: 7 + hash2(k, 3, 7101) * 6 }));
  // (Wide enough to read from a few metres away: a split narrower than a pixel there is gone in the mipmaps.)
  const checks = Array.from({ length: 6 }, (_, k) => ({
    x: hash2(k, 4, 7103) * SIZE, y: hash2(k, 5, 7103) * SIZE, length: SIZE * (0.25 + hash2(k, 6, 7103) * 0.6), width: 1.6 + hash2(k, 7, 7103) * 2.2,
  }));
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    // The grain wanders across the board as it runs along it, and is pushed round each knot.
    let gx = x + (noise1(y, 3, 7111) - 0.5) * 14 + (noise1(y, 11, 7113) - 0.5) * 3;
    let knot = 0, proud = 0;
    for (const k of knots) {
      const dx = around(x, k.x), dy = around(y, k.y) / 2.4, d = Math.sqrt(dx * dx + dy * dy) / k.r;
      gx += Math.sign(dx || 1) * k.r * 1.3 * Math.exp(-d * d * 0.45);
      if (d < 1) {
        const heart = 1 - Math.min(1, Math.max(0, (d - 0.3) / 0.7));
        knot = Math.max(knot, heart * (0.7 + 0.3 * Math.sin(d * 19) ** 2));
        proud = Math.max(proud, heart * 0.4);
      }
    }
    // Fibres: broad bands of tone, finer streaks, and the dark latewood lines between the years.
    const bands = noise1(gx, 23, 7121), streaks = noise1(gx, 71, 7123), fine = noise2(gx, y, 151, 9, 7125);
    // (Years are never even: their spacing and darkness wander.)
    const year = 0.5 + 0.5 * Math.sin((gx / SIZE) * Math.PI * 2 * 27 + noise1(gx, 7, 7127) * 7 + noise1(gx, 19, 7129) * 3.5);
    const late = Math.pow(year, 4) * (0.55 + noise1(gx, 13, 7133) * 0.9);
    // A board's tone drifts slowly along it too (sap streaks, weathering).
    const drift = noise2(gx, y, 9, 3, 7135) - 0.5;
    let tone = 0.44 + bands * 0.34 + streaks * 0.18 + fine * 0.1 + drift * 0.2 - late * 0.4 - knot * 0.6;
    // Splits along the grain: thin, tapering at both ends, wavering with it.
    let crack = 0;
    for (const c of checks) {
      const along = (((y - c.y) % SIZE) + SIZE) % SIZE;
      if (along > c.length) continue;
      const t = along / c.length, taper = Math.sin(t * Math.PI) ** 0.6, half = c.width * taper;
      const across = Math.abs(around(gx, c.x + (noise1(y, 5, 7131) - 0.5) * 2));
      crack = Math.max(crack, Math.max(0, 1 - across / Math.max(0.35, half)) * Math.min(1, taper * 3));
    }
    tone = Math.max(0, Math.min(1, tone));
    const height = Math.max(0, Math.min(1, 0.55 + (tone - 0.5) * 0.45 + proud - crack * 0.6));
    const i = (y * SIZE + x) * 4;
    data[i] = Math.round(tone * 255); data[i + 1] = Math.round(crack * 255); data[i + 2] = Math.round(knot * 255); data[i + 3] = Math.round(height * 255);
  }
  return dataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType, { name: 'Old timber', repeat: true, anisotropy: 8, onceUploaded: true });
}
