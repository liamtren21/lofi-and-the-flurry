import { LIGHT } from '../config.js';
import { hash2 } from '../util/random.js';
import type { LightLayer, LightSplat } from './light-field.js';

const TAU = Math.PI * 2;
/** The flicker fades in over this many texels from the window's edge, so a pool crossing the edge never shows a seam. */
const FADE_FROM = 2;
const FADE_OVER = 6;

/** A static flame's private rhythm: two fast shimmers and a slow breath (rates in rad/s, phases in rad). */
interface Rhythm { rateA: number; rateB: number; rateC: number; phaseA: number; phaseB: number; phaseC: number }

/** Each flame's rhythm by where it stands (to a quarter metre), worked out once: lanterns ask for theirs every frame. */
const rhythms = new Map<number, Rhythm>();

/** The rhythm of a static flame at (x, z), seeded by its place (so lighting one lantern never changes another's). */
function rhythm(x: number, z: number): Rhythm {
  const cx = Math.round(x * 4), cz = Math.round(z * 4), key = (cx + 32768) * 65536 + (cz + 32768);
  let found = rhythms.get(key);
  if (!found) {
    const seed = (index: number): number => hash2(cx, cz, 40 + index);
    const [fastLow, fastHigh] = LIGHT.flicker.fastHz, [slowLow, slowHigh] = LIGHT.flicker.slowHz;
    found = {
      // The two fast shimmers sit in the lower and upper half of the band, so they beat against each other and never repeat evenly.
      rateA: TAU * (fastLow + (fastHigh - fastLow) * 0.5 * seed(0)), rateB: TAU * (fastLow + (fastHigh - fastLow) * (0.55 + 0.45 * seed(1))),
      rateC: TAU * (slowLow + (slowHigh - slowLow) * seed(2)),
      phaseA: TAU * seed(3), phaseB: TAU * seed(4), phaseC: TAU * seed(5),
    };
    rhythms.set(key, found);
  }
  return found;
}

/** A rhythm's flicker at `time`, as a fraction of the flame's light. */
function flickerOf(r: Rhythm, time: number): number {
  const { fast, slow } = LIGHT.flicker;
  return (Math.sin(r.rateA * time + r.phaseA) * 0.6 + Math.sin(r.rateB * time + r.phaseB) * 0.4) * fast + Math.sin(r.rateC * time + r.phaseC) * slow;
}

/**
 * The flicker of a static flame at (x, z) at `time`, as a fraction of its light (the same the light layers give its
 * pool): so whatever draws that flame (a lantern's) can burn in time with its own light.
 */
export function flameFlicker(x: number, z: number, time: number): number { return flickerOf(rhythm(x, z), time); }

/** One static light and its rhythm. */
interface Flame {
  x: number; z: number; radius: number; intensity: number;
  /** Flickers at all (a mushroom's glow does not). */
  alive: boolean;
  rhythm: Rhythm;
}

/**
 * The living flicker of the static flames (Old Jack, lit lanterns, lamps, windows), render only. Every flame has its own
 * rhythm, so neighbours never pulse together. The light layers hold the flames' steady sum, which gameplay reads and
 * which stays as it is.
 *
 * A texel of that sum cannot say which flame its light came from, so the flicker is worked out apart from it, once a
 * frame, on the coarse grid of the bounce layer over the camera's window: at each point the flames' flickers weighted by
 * how much of the light is theirs (`Σ wᵢaᵢ / Σ wᵢ`, the weights using the same falloff the layers splat and not their
 * shadows). The night shader scales the static light by one plus that, which is what each flame would have done to the
 * sum, for one more channel of a texture it already reads. Flames beyond the window stay steady (far, and in the fog),
 * and the flicker fades in over a few texels at its border so a pool crossing it never shows a seam.
 */
export class Shimmer {
  private readonly flames: Flame[] = [];
  /** Per grid texel: the flicker (a fraction to add to 1), the weighted sums it comes from, and the edge fade by distance from the border. */
  private field = new Float32Array(0);
  private sums = new Float32Array(0);
  private weights = new Float32Array(0);
  private fades = new Float32Array(0);
  /** Bounds of the texels written on the previous update, so clearing touches only those. */
  private prevC0 = 0;
  private prevC1 = -1;
  private prevR0 = 0;
  private prevR1 = -1;
  /** Some flame flickers at all. */
  private anyAlive = false;

  /** Take the static lights (their positions seed each rhythm, so lighting one lantern never changes another's). */
  set(lights: readonly LightSplat[]): void {
    this.flames.length = 0; this.anyAlive = false;
    for (const light of lights) {
      if (light.intensity <= 0 || light.radius <= 0) continue;
      this.flames.push({ x: light.x, z: light.z, radius: light.radius, intensity: light.intensity, alive: !light.steady, rhythm: rhythm(light.x, light.z) });
      if (!light.steady) this.anyAlive = true;
    }
  }

  /**
   * Work out the flicker over `layer`'s grid (the bounce layer, which follows the camera) for this moment: one value per
   * texel, zero where no flame reaches or none flickers. The same array every call.
   */
  update(time: number, layer: LightLayer): Float32Array {
    const n = layer.texels, count = n * n, flames = this.flames;
    if (this.field.length !== count) this.size(n);
    const field = this.field;
    if (this.prevC1 >= this.prevC0) {
      for (let row = this.prevR0; row <= this.prevR1; row++) field.fill(0, row * n + this.prevC0, row * n + this.prevC1 + 1);
      this.prevC1 = -1;
    }
    if (!this.anyAlive) return field;
    const sums = this.sums, weights = this.weights, t = layer.texelSize;
    let minC = n, maxC = -1, minR = n, maxR = -1;
    for (const flame of flames) {
      const r = flame.radius;
      const c0 = Math.max(0, Math.floor((flame.x - r - layer.originX) / t)), c1 = Math.min(n - 1, Math.floor((flame.x + r - layer.originX) / t));
      const r0 = Math.max(0, Math.floor((flame.z - r - layer.originZ) / t)), r1 = Math.min(n - 1, Math.floor((flame.z + r - layer.originZ) / t));
      if (c0 > c1 || r0 > r1) continue;
      // The flame's flicker now, as a fraction of its light: two fast shimmers and a slow breath (zero for a steady glow).
      const a = flame.alive ? flickerOf(flame.rhythm, time) : 0, rSq = r * r;
      if (c0 < minC) minC = c0;
      if (c1 > maxC) maxC = c1;
      if (r0 < minR) minR = r0;
      if (r1 > maxR) maxR = r1;
      for (let row = r0; row <= r1; row++) {
        const dz = flame.z - (layer.originZ + (row + 0.5) * t), dzSq = dz * dz;
        if (dzSq >= rSq) continue;
        for (let column = c0, index = row * n + c0; column <= c1; column++, index++) {
          const dx = flame.x - (layer.originX + (column + 0.5) * t), dSq = dx * dx + dzSq;
          if (dSq >= rSq) continue;
          const fall = 1 - dSq / rSq, weight = flame.intensity * fall * fall;
          weights[index] += weight; sums[index] += weight * a;
        }
      }
    }
    if (maxC >= minC) {
      for (let row = minR; row <= maxR; row++) {
        const rowEdge = Math.min(row, n - 1 - row);
        for (let column = minC, index = row * n + minC; column <= maxC; column++, index++) {
          const weight = weights[index];
          field[index] = weight > 1e-5 ? sums[index] / weight * this.fades[Math.min(rowEdge, column, n - 1 - column)] : 0;
          weights[index] = 0; sums[index] = 0;
        }
      }
      this.prevC0 = minC; this.prevC1 = maxC; this.prevR0 = minR; this.prevR1 = maxR;
    }
    return field;
  }

  private size(n: number): void {
    const count = n * n;
    this.field = new Float32Array(count); this.sums = new Float32Array(count); this.weights = new Float32Array(count);
    this.prevC0 = 0; this.prevC1 = -1; this.prevR0 = 0; this.prevR1 = -1;
    // Smooth fade from 0 at the border to 1 a few texels in.
    this.fades = new Float32Array(Math.ceil(n / 2) + 1);
    for (let i = 0; i < this.fades.length; i++) {
      const x = Math.min(1, Math.max(0, (i - FADE_FROM) / FADE_OVER));
      this.fades[i] = x * x * (3 - 2 * x);
    }
  }
}
