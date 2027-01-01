import * as THREE from 'three';

/**
 * Cloth on a figure (Oct 6 2026): the scarecrow's coat (Ricardo: "is that actual moving cloth?") and the little Keeper's
 * robe ("make our player model's hoodie also cloth like … without any major performance impact"). A coarse grid of
 * particles over the garment (`columns` round it, `rows` from the hem up to the shoulders), the top rows pinned to the
 * body, the rest stepped in world space at a fixed rate by Verlet integration under gravity, a little drifting air (and
 * the scarecrow's cartoon billow), held together by springs along, across and between every other particle (stretch,
 * shear, bend), kept outside the body, and drawn gently back toward the garment's own cut (old wool is heavy and
 * stiff: firmly near the shoulders, loosely at the hem, so it swings and lags without swirling about like silk). Each
 * frame the particles' offsets from where they hang when still (body space; found once, so a still garment is exactly
 * the garment as made) go into a small texture its vertex shader reads, so the detailed mesh (its folds, patches,
 * buttons, bands) moves with the coarse cloth.
 *
 * A figure that runs and stops as sharply as the Keeper needs three more things (`ClothTuning.follow`, `drag`, and the
 * grid's `slack`): damped against the body's own motion rather than the world's (damped in the world, a robe trails a
 * running figure by its whole length), air drag toward the wind instead, and a tether: no particle strays further from
 * where the body carries its cut than its slack.
 */
export interface ClothGrid {
  columns: number;
  rows: number;
  /** Each particle's place at rest, body space (x, y, z per particle, row by row from the hem). */
  rest: Float32Array;
  /** 1 where a particle is sewn to the body. */
  pinned: Uint8Array;
  /** Whether the last column joins the first (a robe all the way round, not a coat open at the front). */
  closed?: boolean;
  /** How far (metres) each particle may stray from where the body carries its cut; none, without limit. */
  slack?: Float32Array;
}

export interface ClothTuning {
  /** Fixed step (seconds), how much of its motion a particle keeps each step, stiffness passes per step. */
  step: number;
  damping: number;
  passes: number;
  /**
   * Most steps a frame (4): at a slow frame rate the steps are longer instead of more (the robe on a phone, 2: at 30
   * frames a second it stepped four times a frame, just when the phone could least afford it; Oct 16 2026 perf review).
   */
  most?: number;
  gravity: number;
  /** The drifting air's push and the billow's (metres per second squared). */
  air: number;
  billow: number;
  /** How near the body's upright axis a particle may come, as a share of how far out it hangs at rest. */
  inside: number;
  /** A move bigger than this (metres) between frames is a cut: it hangs at rest again. */
  jump: number;
  /** The pull back toward the cut (per second squared), at the hem and at `height`, rising with the square in between. */
  cut: readonly [number, number];
  /** Body-space height over which the pull and the billow change. */
  height: number;
  /** 0 damped in the world (it trails whatever carries it), 1 damped against the body's own motion. */
  follow?: number;
  /** Air drag (per second) toward the wind's velocity (`wind`). */
  drag?: number;
  /** How hard a squeezed spring pushes back (1 as hard as a stretched one, 0 not at all: cloth buckles, it does not stand stiff). */
  compress?: number;
}

/** The scarecrow's coat: step, damping, stiffness passes, gravity, drifting air, billow, how close to the body it may come. */
// (Oct 11 2026: a softer pull back to its cut, a longer swing, more flutter and billow, so the imported coat reads as
// cloth; it was [14, 55], 0.982, 1.3, 8.)
const CLOTH: ClothTuning = { step: 1 / 120, damping: 0.982, passes: 4, gravity: 9.8, air: 1.9, billow: 11, inside: 0.9, jump: 0.8, cut: [8, 40], height: 0.9, follow: 0.82, drag: 1.4, compress: 0.2 };

const STRIDE = 3;

export class CoatCloth {
  readonly texture: THREE.DataTexture;
  /** The air's velocity in the world (x, z metres a second), for the drag. */
  readonly wind = { x: 0, z: 0 };
  /** How loosely it hangs (0..1): its pull back to the garment's cut eased off, so it drapes with its weight (the Snuffer's swoon). */
  slack = 0;
  private readonly count: number;
  private readonly position: Float32Array;
  private readonly previous: Float32Array;
  private readonly links: Uint16Array;
  private readonly lengths: Float32Array;
  /** Each particle's rest distance from the body's upright axis, and its direction out from it (body space). */
  private readonly reach: Float32Array;
  private readonly outward: Float32Array;
  private readonly pixels: Uint16Array;
  /** How hard each particle is drawn back toward the garment's cut (per second squared), and where it hangs when still (body space). */
  private readonly memory: Float32Array;
  private readonly still: Float32Array;
  /** How far the body carried each particle's cut over this frame (world), when it is damped against the body. */
  private readonly carried: Float32Array;
  private readonly matrix = new THREE.Matrix4();
  private readonly last = new THREE.Matrix4();
  /** The body part way through this frame (damped against the body, its pulls aim where it is at each step). */
  private readonly blend = new THREE.Matrix4();
  private readonly inverse = new THREE.Matrix4();
  private ready = false;

  constructor(readonly grid: ClothGrid, readonly tuning: ClothTuning = CLOTH) {
    const { columns, rows, rest } = grid;
    this.count = columns * rows;
    this.position = new Float32Array(this.count * STRIDE);
    this.previous = new Float32Array(this.count * STRIDE);
    this.carried = new Float32Array(this.count * STRIDE);
    this.reach = new Float32Array(this.count);
    this.outward = new Float32Array(this.count * 2);
    for (let i = 0; i < this.count; i++) {
      const x = rest[i * 3], z = rest[i * 3 + 2], r = Math.hypot(x, z) || 1;
      this.reach[i] = r; this.outward[i * 2] = x / r; this.outward[i * 2 + 1] = z / r;
    }
    // Springs: along each row and up each column (stretch), across each cell's diagonals (shear), and to the particle
    // after next both ways (bend), each at its rest length; round a closed garment the last column joins the first.
    const pairs: number[] = [], index = (column: number, row: number): number => row * columns + column;
    const right = (column: number, by: number): number => (grid.closed ? (column + by) % columns : column + by < columns ? column + by : -1);
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      const here = index(column, row), next = right(column, 1), after = right(column, 2);
      if (next >= 0) pairs.push(here, index(next, row));
      if (row + 1 < rows) pairs.push(here, index(column, row + 1));
      if (next >= 0 && row + 1 < rows) pairs.push(here, index(next, row + 1), index(next, row), index(column, row + 1));
      if (after >= 0) pairs.push(here, index(after, row));
      if (row + 2 < rows) pairs.push(here, index(column, row + 2));
    }
    // (Between two sewn particles a spring has nothing to do.)
    for (let k = pairs.length - 2; k >= 0; k -= 2) if (grid.pinned[pairs[k]] && grid.pinned[pairs[k + 1]]) pairs.splice(k, 2);
    this.links = new Uint16Array(pairs);
    this.lengths = new Float32Array(pairs.length / 2);
    for (let k = 0; k < this.lengths.length; k++) {
      const a = this.links[k * 2] * 3, b = this.links[k * 2 + 1] * 3;
      this.lengths[k] = Math.hypot(rest[b] - rest[a], rest[b + 1] - rest[a + 1], rest[b + 2] - rest[a + 2]);
    }
    this.memory = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) { const up = Math.min(1, Math.max(0, rest[i * 3 + 1] / tuning.height)); this.memory[i] = tuning.cut[0] + (tuning.cut[1] - tuning.cut[0]) * up * up; }
    this.pixels = new Uint16Array(this.count * 4);
    this.texture = new THREE.DataTexture(this.pixels, columns, rows, THREE.RGBAFormat, THREE.HalfFloatType);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.magFilter = THREE.LinearFilter; this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = grid.closed ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false; this.texture.flipY = false;
    this.texture.needsUpdate = true;
    // Where it hangs when still: let it settle for two seconds on a body standing at the origin.
    this.still = new Float32Array(rest);
    const identity = new THREE.Matrix4();
    this.step(identity, 0, 0, 0);
    for (let k = 0; k < 2 / tuning.step; k++) this.step(identity, tuning.step, 0, 0, true);
    this.still.set(this.position);
    this.ready = false;
  }

  /** Hang it at rest on the next step (a new scene, a cut). */
  reset(): void { this.ready = false; }

  /**
   * Step it to now: `body` is the body's world matrix this frame, `billow` how hard the air under it pushes the hem
   * out (the old flutter's flare: flying fast, landing), `time` the clock for the drifting air.
   */
  step(body: THREE.Matrix4, dt: number, time: number, billow: number, settling = false): void {
    const { slack } = this.grid, tuning = this.tuning, n = this.count;
    this.matrix.copy(body);
    const m = this.matrix.elements;
    // A cut, a jump or a long gap: hang it at rest where it is now.
    if (this.jumped(m, dt)) {
      for (let i = 0; i < n; i++) this.place(i, m, this.position);
      this.previous.set(this.position);
      this.last.copy(this.matrix); this.ready = true;
      this.pixels.fill(0); this.texture.needsUpdate = true;
      return;
    }
    if (dt <= 1e-5) return;
    // The body's size (squash and stretch, the finale's giant) scales the springs.
    const scale = Math.cbrt(Math.abs(this.matrix.determinant()));
    const clamped = Math.min(dt, tuning.step * 4);
    const steps = Math.max(1, Math.min(tuning.most ?? 4, Math.round(clamped / tuning.step)));
    const h = clamped / steps;
    const l = this.last.elements, follow = tuning.follow ?? 0;
    if (follow > 0) this.carryFor(l, m, follow / steps);
    for (let s = 0; s < steps; s++) {
      const f = (s + 1) / steps;
      const at = this.between(l, m, f);
      for (let i = 0; i < n; i++) {
        if (this.grid.pinned[i]) this.sew(i, l, m, f);
        else this.swing(i, at, m, scale, time, billow, settling, h);
      }
      this.relax(scale);
      this.keepOut(at);
      if (slack) this.tether(at, slack);
    }
    this.last.copy(this.matrix);
    this.write();
  }

  /** Whether the body moved too far (or too long ago) since the last step for the cloth to follow it: a cut. */
  private jumped(m: ArrayLike<number>, dt: number): boolean {
    if (!this.ready || dt > 0.25) return true;
    const rest = this.grid.rest, l = this.last.elements, x = rest[0], y = rest[1], z = rest[2];
    const dx = (m[0] - l[0]) * x + (m[4] - l[4]) * y + (m[8] - l[8]) * z + m[12] - l[12];
    const dy = (m[1] - l[1]) * x + (m[5] - l[5]) * y + (m[9] - l[9]) * z + m[13] - l[13];
    const dz = (m[2] - l[2]) * x + (m[6] - l[6]) * y + (m[10] - l[10]) * z + m[14] - l[14];
    return dx * dx + dy * dy + dz * dz > this.tuning.jump * this.tuning.jump;
  }

  /** Damped against the body: how far it carries each particle's cut in one step this frame (`share` of the frame's move). */
  private carryFor(l: ArrayLike<number>, m: ArrayLike<number>, share: number): void {
    const carried = this.carried, still = this.still;
    for (let i = 0; i < this.count; i++) {
      const k = i * 3, x = still[k], y = still[k + 1], z = still[k + 2];
      for (let c = 0; c < 3; c++) carried[k + c] = ((m[c] - l[c]) * x + (m[4 + c] - l[4 + c]) * y + (m[8 + c] - l[8 + c]) * z + m[12 + c] - l[12 + c]) * share;
    }
  }

  /** A sewn particle: where the body carries it, `f` of the way from last frame to this one. */
  private sew(i: number, l: ArrayLike<number>, m: ArrayLike<number>, f: number): void {
    const p = this.position, q = this.previous, rest = this.grid.rest, k = i * 3, x = rest[k], y = rest[k + 1], z = rest[k + 2];
    for (let c = 0; c < 3; c++) {
      const from = l[c] * x + l[4 + c] * y + l[8 + c] * z + l[12 + c], to = m[c] * x + m[4 + c] * y + m[8 + c] * z + m[12 + c];
      q[k + c] = p[k + c]; p[k + c] = from + (to - from) * f;
    }
  }

  /**
   * A free particle, one step: its motion kept (damped), gravity, the drifting air, the billow pushing the lower garment
   * out from the body (its outward in world space), air drag toward the wind, and the pull back toward the garment's cut
   * where the body carries it (`at`); no air while it settles.
   */
  private swing(i: number, at: ArrayLike<number>, m: ArrayLike<number>, scale: number, time: number, billow: number, settling: boolean, h: number): void {
    const p = this.position, q = this.previous, rest = this.grid.rest, tuning = this.tuning, k = i * 3;
    const h2 = h * h, follow = tuning.follow ?? 0, drag = tuning.drag ?? 0, damping = Math.pow(tuning.damping, h / tuning.step);
    const ox = this.outward[i * 2], oz = this.outward[i * 2 + 1], low = 1 - Math.min(1, Math.max(0, rest[k + 1] / tuning.height));
    const out = billow * tuning.billow * low;
    const ax = Math.sin(time * 1.3 + rest[k + 1] * 3 + ox * 2) * tuning.air + (m[0] * ox + m[8] * oz) * out;
    const az = Math.sin(time * 1.7 + rest[k + 1] * 2.3 + oz * 2 + 1) * tuning.air + (m[2] * ox + m[10] * oz) * out;
    const ay = -tuning.gravity * scale + (m[1] * ox + m[9] * oz) * out;
    const x0 = rest[k], y0 = rest[k + 1], z0 = rest[k + 2], pull = this.memory[i] * (1 - 0.72 * this.slack), calm = settling ? 0 : 1;
    for (let c = 0; c < 3; c++) {
      const x = p[k + c], carried = follow > 0 ? this.carried[k + c] : 0, moved = x - q[k + c];
      const v = (moved - carried) * damping + carried, cut = at[c] * x0 + at[4 + c] * y0 + at[8 + c] * z0 + at[12 + c];
      const air = drag > 0 && !settling ? drag * ((c === 0 ? this.wind.x : c === 2 ? this.wind.z : 0) - moved / h) : 0;
      q[k + c] = x; p[k + c] = x + v + ((c === 0 ? ax * calm : c === 1 ? ay : az * calm) + air + (cut - x) * pull) * h2;
    }
  }

  /** The body's world matrix `f` of the way from last frame's to this one's (blended: a frame's turn is small). */
  private between(l: ArrayLike<number>, m: ArrayLike<number>, f: number): number[] {
    const out = this.blend.elements;
    for (let j = 0; j < 16; j++) out[j] = l[j] + (m[j] - l[j]) * f;
    return out;
  }

  /** Particle i where the body carries it hanging still (`m` its world matrix), into `out`. */
  private place(i: number, m: ArrayLike<number>, out: Float32Array): void {
    const k = i * 3, x = this.still[k], y = this.still[k + 1], z = this.still[k + 2];
    out[k] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[k + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[k + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }

  /** Pull every spring toward its rest length a few times over (a sewn particle never moves); a squeezed one only gives `compress` back. */
  private relax(scale: number): void {
    const p = this.position, pinned = this.grid.pinned, links = this.links, lengths = this.lengths, compress = this.tuning.compress ?? 1;
    for (let pass = 0; pass < this.tuning.passes; pass++) {
      for (let k = 0; k < lengths.length; k++) {
        const i = links[k * 2], j = links[k * 2 + 1], a = i * 3, b = j * 3, wa = pinned[i] ? 0 : 1, wb = pinned[j] ? 0 : 1;
        if (wa + wb === 0) continue;
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-6) continue;
        const rest = lengths[k] * scale, pull = (d - rest) / (d * (wa + wb)) * (d < rest ? compress : 1);
        p[a] += dx * pull * wa; p[a + 1] += dy * pull * wa; p[a + 2] += dz * pull * wa;
        p[b] -= dx * pull * wb; p[b + 1] -= dy * pull * wb; p[b + 2] -= dz * pull * wb;
      }
    }
  }

  /** No particle comes nearer the body's upright axis than `inside` of where it hangs at rest. */
  private keepOut(m: ArrayLike<number>): void {
    const p = this.position, pinned = this.grid.pinned, v = this.inverse.fromArray(m).invert().elements, inside = this.tuning.inside;
    for (let i = 0; i < this.count; i++) {
      if (pinned[i]) continue;
      const k = i * 3, x = p[k], y = p[k + 1], z = p[k + 2];
      const lx = v[0] * x + v[4] * y + v[8] * z + v[12], ly = v[1] * x + v[5] * y + v[9] * z + v[13], lz = v[2] * x + v[6] * y + v[10] * z + v[14];
      const r = Math.sqrt(lx * lx + lz * lz), least = this.reach[i] * inside;
      if (r >= least || r < 1e-5) continue;
      const sx = lx * least / r, sz = lz * least / r;
      p[k] = m[0] * sx + m[4] * ly + m[8] * sz + m[12];
      p[k + 1] = m[1] * sx + m[5] * ly + m[9] * sz + m[13];
      p[k + 2] = m[2] * sx + m[6] * ly + m[10] * sz + m[14];
    }
  }

  /** No particle strays further than its slack from where the body carries it hanging still. */
  private tether(m: ArrayLike<number>, slack: Float32Array): void {
    const p = this.position, still = this.still, pinned = this.grid.pinned;
    for (let i = 0; i < this.count; i++) {
      if (pinned[i]) continue;
      const k = i * 3, x = still[k], y = still[k + 1], z = still[k + 2];
      const hx = m[0] * x + m[4] * y + m[8] * z + m[12], hy = m[1] * x + m[5] * y + m[9] * z + m[13], hz = m[2] * x + m[6] * y + m[10] * z + m[14];
      const dx = p[k] - hx, dy = p[k + 1] - hy, dz = p[k + 2] - hz, d = Math.sqrt(dx * dx + dy * dy + dz * dz), most = slack[i];
      if (d <= most || d < 1e-6) continue;
      const keep = most / d;
      p[k] = hx + dx * keep; p[k + 1] = hy + dy * keep; p[k + 2] = hz + dz * keep;
    }
  }

  /** Each particle's offset from where it hangs when still, in body space, into the texture. */
  private write(): void {
    const p = this.position, rest = this.still, v = this.inverse.copy(this.matrix).invert().elements, out = this.pixels;
    for (let i = 0; i < this.count; i++) {
      const k = i * 3, x = p[k], y = p[k + 1], z = p[k + 2];
      out[i * 4] = THREE.DataUtils.toHalfFloat(v[0] * x + v[4] * y + v[8] * z + v[12] - rest[k]);
      out[i * 4 + 1] = THREE.DataUtils.toHalfFloat(v[1] * x + v[5] * y + v[9] * z + v[13] - rest[k + 1]);
      out[i * 4 + 2] = THREE.DataUtils.toHalfFloat(v[2] * x + v[6] * y + v[10] * z + v[14] - rest[k + 2]);
    }
    this.texture.needsUpdate = true;
  }
}
