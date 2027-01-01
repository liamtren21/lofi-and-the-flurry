import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { Node } from 'three/webgpu';
import { toHalf } from '../util/half.js';
import { dataTexture } from './data-texture.js';

/**
 * How the undergrowth answers whoever walks through it (render only). `texels` across `size` metres of ground that
 * follow the Keeper (re-centred once they are `recentre` metres off the middle). Each walker parts the plants in a
 * ring round them (`push`: how far a plant's tip is pushed, in metres, at the ring's peak) and lays the grass down
 * under their feet (inside `foot` of their radius). The parted plants are springs: they follow a push stiffly
 * (`follow`) and, let go, swing back past upright and wobble (`release`: stiffness and damping, about one and a half
 * swings a second, a third of each swing kept); trodden grass rises again over `recover` seconds, so a path shows
 * where the crew went.
 */
export const TRAMPLE = {
  texels: 128, size: 32, recentre: 6,
  keeper: { radius: 0.85, push: 0.22, tread: 0.6 },
  wick: { radius: 0.42, push: 0.14, tread: 0.28 },
  /** Granny in the doorway and on her way; the Gloam's planted feet (it treads the grass flat as it hunts). */
  granny: { radius: 0.5, push: 0.16, tread: 0.22 },
  gloamFoot: { radius: 0.42, push: 0.2, tread: 0.24 },
  /** A spiderling of the Gloam's brood scuttling through. */
  spiderling: { radius: 0.5, push: 0.18, tread: 0.2 },
  /** A pumpkin pushed through it, or lying in it: `radius` and `tread` times its own. */
  pumpkin: { radius: 1.15, push: 0.2, tread: 0.8 },
  foot: 0.7,
  follow: { stiffness: 420, damping: 34 },
  release: { stiffness: 95, damping: 4.2 },
  recover: 0.45, // Local pressure fades quickly. TrailMap handles the five-second recovery.
} as const;

/**
 * Someone on foot this frame: where, how wide they part the plants and how hard; and for the trodden paths
 * (`TrailMap`), how wide their tread lays the grass down (`tread`, metres; 0 none) and which way they go (m/s).
 */
export interface Walker { x: number; z: number; radius: number; push: number; tread: number; vx: number; vz: number }

/** A texel with this little left (bend, swing and trodden) is at rest and is not stepped. */
const REST = 1e-4;
/** The longest step the springs take at once (s): longer frames are split, so a hitch never throws them. */
const STEP = 1 / 30;

/**
 * The trample field: a little spring per texel (its bend: where the plant's tip is pushed, x and z metres; and how fast
 * it swings), driven toward the push of everyone standing near, plus how flat the grass there is trodden (a direction
 * and amount that fades back). Uploaded each frame something moves as RGBA half floats (bend, trodden); plants read it
 * where they stand (`at`). Gameplay never sees it.
 */
export class TrampleField {
  readonly texture: THREE.DataTexture;
  /** (originX, originZ, 1 / size, unused): where the field lies now, for the shaders. */
  readonly params = TSL.uniform(new THREE.Vector4());
  private readonly n: number = TRAMPLE.texels;
  private readonly texel = TRAMPLE.size / TRAMPLE.texels;
  private originX = 0;
  private originZ = 0;
  private bendX: Float32Array;
  private bendZ: Float32Array;
  private swingX: Float32Array;
  private swingZ: Float32Array;
  private flatX: Float32Array;
  private flatZ: Float32Array;
  /** This frame's push toward which each bend is pulled. */
  private readonly pushX: Float32Array;
  private readonly pushZ: Float32Array;
  private readonly data: Uint16Array;
  /** The texels that may be moving (stepped and packed), and those packed last frame (to zero what came to rest). */
  private readonly active = { c0: 1, c1: 0, r0: 1, r1: 0 };
  private readonly packed = { c0: 1, c1: 0, r0: 1, r1: 0 };
  private placed = false;

  constructor() {
    const count = this.n * this.n, field = (): Float32Array => new Float32Array(count);
    this.bendX = field(); this.bendZ = field(); this.swingX = field(); this.swingZ = field(); this.flatX = field(); this.flatZ = field();
    this.pushX = field(); this.pushZ = field();
    this.data = new Uint16Array(count * 4);
    this.texture = dataTexture(this.data, this.n, this.n, THREE.RGBAFormat, THREE.HalfFloatType, { name: 'Trample field' });
  }

  /**
   * The field where `position` stands (in the vertex stage): xy the plant's bend (where its tip is pushed, metres), zw
   * how it is trodden flat (a direction times how flat, up to 1). Zero off the field.
   */
  at(position: Node<'vec3'>): Node<'vec4'> {
    return TSL.texture(this.texture, position.xz.sub(this.params.xy).mul(this.params.z)).level(TSL.int(0));
  }

  /** Step the springs `dt` seconds with these walkers on the ground, centred near (x, z). */
  update(dt: number, x: number, z: number, walkers: readonly Walker[], count: number): void {
    this.follow(x, z);
    const push = this.splat(walkers, count, dt);
    let left = Math.min(dt, 0.1);
    while (left > 1e-6) { const step = Math.min(STEP, left); this.spring(step, push); left -= step; }
    this.pack();
  }

  /** Keep the field round (x, z): moved by whole texels, the springs keep their place on the ground. */
  private follow(x: number, z: number): void {
    const half = TRAMPLE.size / 2, t = this.texel;
    if (!this.placed) {
      this.originX = Math.round((x - half) / t) * t; this.originZ = Math.round((z - half) / t) * t; this.placed = true;
    } else if (Math.abs(x - (this.originX + half)) > TRAMPLE.recentre || Math.abs(z - (this.originZ + half)) > TRAMPLE.recentre) {
      const shiftX = Math.round((x - half - this.originX) / t), shiftZ = Math.round((z - half - this.originZ) / t);
      for (const key of ['bendX', 'bendZ', 'swingX', 'swingZ', 'flatX', 'flatZ'] as const) {
        // (Double buffered: the old array becomes the next recentre's scratch.)
        const old = this[key], next = this.shifted(old, shiftX, shiftZ, this.spare.get(key));
        this[key] = next; this.spare.set(key, old);
      }
      this.originX += shiftX * t; this.originZ += shiftZ * t;
      // Everything may have moved under the texture: pack it all once.
      Object.assign(this.active, { c0: 1, c1: this.n - 2, r0: 1, r1: this.n - 2 });
    }
    this.params.value.set(this.originX, this.originZ, 1 / TRAMPLE.size, 0);
  }

  /** The array each field gave up at the last recentre. */
  private readonly spare = new Map<string, Float32Array>();

  private shifted(field: Float32Array, shiftX: number, shiftZ: number, into?: Float32Array): Float32Array {
    const n = this.n, out = into ?? new Float32Array(n * n);
    if (into) out.fill(0);
    for (let row = 1; row < n - 1; row++) {
      const from = row + shiftZ;
      if (from < 1 || from > n - 2) continue;
      for (let column = 1; column < n - 1; column++) {
        const source = column + shiftX;
        if (source >= 1 && source <= n - 2) out[row * n + column] = field[from * n + source];
      }
    }
    return out;
  }

  /**
   * This frame's push from every walker (summed where they crowd), and the grass trodden under their feet. Returns
   * whether anyone is pushing. The outermost ring of texels is never touched, so the field fades to nothing at its edge.
   */
  private splat(walkers: readonly Walker[], count: number, dt: number): boolean {
    const n = this.n, t = this.texel, pushX = this.pushX, pushZ = this.pushZ, flatX = this.flatX, flatZ = this.flatZ;
    const active = this.active;
    // Last frame's push is gone; this frame's is laid down from scratch.
    for (let row = active.r0; row <= active.r1; row++) { const a = row * n + active.c0, b = row * n + active.c1 + 1; pushX.fill(0, a, b); pushZ.fill(0, a, b); }
    const tread = Math.min(1, dt * 14);
    let any = false;
    for (let i = 0; i < count; i++) {
      const walker = walkers[i], r = walker.radius;
      // (A walker that only treads a path: see TrailMap.)
      if (r <= 0) continue;
      const c0 = Math.max(1, Math.floor((walker.x - r - this.originX) / t)), c1 = Math.min(n - 2, Math.floor((walker.x + r - this.originX) / t));
      const r0 = Math.max(1, Math.floor((walker.z - r - this.originZ) / t)), r1 = Math.min(n - 2, Math.floor((walker.z + r - this.originZ) / t));
      if (c0 > c1 || r0 > r1) continue;
      any = true;
      active.c0 = Math.min(active.c0, c0); active.c1 = Math.max(active.c1, c1); active.r0 = Math.min(active.r0, r0); active.r1 = Math.max(active.r1, r1);
      for (let row = r0; row <= r1; row++) {
        const dz = this.originZ + (row + 0.5) * t - walker.z;
        for (let column = c0, index = row * n + c0; column <= c1; column++, index++) {
          const dx = this.originX + (column + 0.5) * t - walker.x, d = Math.sqrt(dx * dx + dz * dz), u = d / r;
          if (u >= 1) continue;
          const ux = d > 1e-4 ? dx / d : 0, uz = d > 1e-4 ? dz / d : 0;
          // Parted in a ring round them (strongest half way out), laid flat underfoot.
          const amount = walker.push * 4 * u * (1 - u);
          pushX[index] += ux * amount; pushZ[index] += uz * amount;
          const press = 1 - u / TRAMPLE.foot;
          if (press > 0) {
            const fx = ux * press, fz = uz * press;
            if (fx * fx + fz * fz > flatX[index] * flatX[index] + flatZ[index] * flatZ[index]) { flatX[index] += (fx - flatX[index]) * tread; flatZ[index] += (fz - flatZ[index]) * tread; }
          }
        }
      }
    }
    return any;
  }

  /** One spring step over the moving texels; the bounds shrink to what is still moving. */
  private spring(dt: number, pushing: boolean): void {
    const n = this.n, active = this.active, { follow, release } = TRAMPLE, fade = Math.exp(-dt / TRAMPLE.recover);
    const bendX = this.bendX, bendZ = this.bendZ, swingX = this.swingX, swingZ = this.swingZ, flatX = this.flatX, flatZ = this.flatZ, pushX = this.pushX, pushZ = this.pushZ;
    let c0 = n, c1 = -1, r0 = n, r1 = -1;
    for (let row = active.r0; row <= active.r1; row++) {
      for (let column = active.c0, i = row * n + active.c0; column <= active.c1; column++, i++) {
        const px = pushX[i], pz = pushZ[i];
        // Pushed, a plant follows stiffly; let go, it swings back past upright and wobbles.
        const held = pushing && px * px + pz * pz > 1e-8, k = held ? follow.stiffness : release.stiffness, c = held ? follow.damping : release.damping;
        swingX[i] += (k * (px - bendX[i]) - c * swingX[i]) * dt; swingZ[i] += (k * (pz - bendZ[i]) - c * swingZ[i]) * dt;
        bendX[i] += swingX[i] * dt; bendZ[i] += swingZ[i] * dt;
        flatX[i] *= fade; flatZ[i] *= fade;
        if (Math.abs(bendX[i]) + Math.abs(bendZ[i]) + Math.abs(swingX[i]) * 0.1 + Math.abs(swingZ[i]) * 0.1 + Math.abs(flatX[i]) + Math.abs(flatZ[i]) + Math.abs(px) + Math.abs(pz) < REST) {
          bendX[i] = bendZ[i] = swingX[i] = swingZ[i] = flatX[i] = flatZ[i] = 0;
          continue;
        }
        if (column < c0) c0 = column; if (column > c1) c1 = column;
        if (row < r0) r0 = row; if (row > r1) r1 = row;
      }
    }
    active.c0 = c0; active.c1 = c1; active.r0 = r0; active.r1 = r1;
  }

  /** Half floats for the moving texels; texels that came to rest since the last pack go back to zero. */
  private pack(): void {
    const n = this.n, data = this.data, active = this.active, packed = this.packed;
    if (active.c1 < active.c0 && packed.c1 < packed.c0) return;
    // (What was packed last time and is outside what moves now is at rest: zero it.)
    for (let row = packed.r0; row <= packed.r1; row++) for (let column = packed.c0; column <= packed.c1; column++) {
      if (row >= active.r0 && row <= active.r1 && column >= active.c0 && column <= active.c1) continue;
      const o = (row * n + column) * 4; data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
    }
    for (let row = active.r0; row <= active.r1; row++) for (let column = active.c0, i = row * n + active.c0; column <= active.c1; column++, i++) {
      const o = i * 4;
      data[o] = toHalf(this.bendX[i]); data[o + 1] = toHalf(this.bendZ[i]); data[o + 2] = toHalf(this.flatX[i]); data[o + 3] = toHalf(this.flatZ[i]);
    }
    packed.c0 = active.c0; packed.c1 = active.c1; packed.r0 = active.r0; packed.r1 = active.r1;
    this.texture.needsUpdate = true;
  }

  dispose(): void { this.texture.dispose(); }
}
