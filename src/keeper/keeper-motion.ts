import { reducedMotion } from '../util/motion.js';
import { damp } from '../util/math.js';

/**
 * A one-channel spring that can be kicked (a dip before a step off, a bob as the feet plant). Bounded integration (at
 * most 0.1 s, in steps of 1/120 s) keeps secondary motion the same at phone and desktop frame rates.
 */
export class Kick {
  value = 0;
  private velocity = 0;

  constructor(private readonly stiffness: number, private readonly damping: number) {}

  /** Add a sudden velocity (units per second). */
  kick(velocity: number): void { this.velocity += velocity; }

  step(dt: number, target: number): number {
    const elapsed = Math.min(0.1, Math.max(0, dt)), steps = Math.max(1, Math.ceil(elapsed * 120));
    const step = elapsed / steps, decay = Math.exp(-this.damping * step);
    for (let i = 0; i < steps; i++) {
      this.velocity = (this.velocity + (target - this.value) * this.stiffness * step) * decay;
      this.value += this.velocity * step;
    }
    return this.value;
  }
}

/** Two channels of the same spring (a `Kick` each; they never touch): a part lagging its place forward and to the side. */
export class Spring {
  private readonly cx: Kick;
  private readonly cz: Kick;

  constructor(stiffness: number, damping: number) { this.cx = new Kick(stiffness, damping); this.cz = new Kick(stiffness, damping); }

  get x(): number { return this.cx.value; }
  get z(): number { return this.cz.value; }

  step(dt: number, targetX: number, targetZ: number): void { this.cx.step(dt, targetX); this.cz.step(dt, targetZ); }
}

/** Head, soft hood tip and loaded satchel lag the torso by different amounts, then settle after a stop. */
export class KeeperMotion {
  readonly head = new Spring(240, 12);
  readonly hood = new Spring(110, 7);
  readonly pack = new Spring(185, 9);
  readonly bounce = new Spring(300, 13);
  private pace = 0;

  update(dt: number, phase: number, walking: number, turn: number, windSide: number, windAhead: number, breath: number): void {
    const amount = reducedMotion ? 0.4 : 1;
    this.pace = damp(this.pace, walking, 12, dt);
    const sway = Math.sin(phase) * this.pace, step = Math.cos(phase * 2) * this.pace;
    this.head.step(dt, (step * 0.075 - this.pace * 0.045 + breath * 0.012) * amount, (-sway * 0.09 - turn * 0.02) * amount);
    this.hood.step(dt, (sway * 0.085 - turn * 0.022 + windSide * 0.12) * amount, (-this.pace * 0.075 + step * 0.045 + windAhead * 0.12) * amount);
    this.pack.step(dt, (this.pace * 0.09 - step * 0.09) * amount, (sway * 0.095 + turn * 0.025) * amount);
    this.bounce.step(dt, (step * 0.028 + breath * 0.004) * amount, (-step * 0.036) * amount);
  }
}

const clampAbs = (v: number, limit: number): number => Math.max(-limit, Math.min(limit, v));

/**
 * The hood's soft tip, as two linked swings: the whole tip about the crown, and its bulb swinging on after it. Both are
 * driven by how the crown actually moves through the world (each step's bob, starting off and stopping, turning, the
 * head's nods and sways), by the air it walks through and by the wind. Angles in radians about the head's own X axis
 * (positive swings the tip forward) and Z axis (positive swings it to the Keeper's left).
 */
export class HoodDangle {
  readonly base = new Spring(62, 6.6);
  readonly tip = new Spring(34, 4.8);
  private readonly droop = new Kick(70, 4.6);
  /** Angles for the shader: (base X, base Z, tip X, tip Z). */
  readonly angles = { baseX: 0, baseZ: 0, tipX: 0, tipZ: 0 };
  private px = 0; private py = 0; private pz = 0;
  private vx = 0; private vy = 0; private vz = 0;
  private ax = 0; private ay = 0; private az = 0;
  private pitch = 0; private roll = 0;
  /** Frames to only watch (after a teleport or the first frame) before motion counts. */
  private settle = 2;

  /**
   * `x, y, z`: the crown's world position this frame; `heading` the Keeper's; `pitch, roll`: the head's total tilt (its
   * own and the body's), whose changes the tip lags; `speed` for the drag of the air; wind already in the Keeper's
   * space (to the right, ahead).
   */
  update(dt: number, x: number, y: number, z: number, heading: number, pitch: number, roll: number, speed: number, windSide: number, windAhead: number): void {
    if (dt <= 0) return;
    const amount = reducedMotion ? 0.4 : 1;
    const vx = (x - this.px) / dt, vy = (y - this.py) / dt, vz = (z - this.pz) / dt;
    const pitchRate = (pitch - this.pitch) / dt, rollRate = (roll - this.roll) / dt;
    this.px = x; this.py = y; this.pz = z; this.pitch = pitch; this.roll = roll;
    // A teleport (or the first frame) is not motion: watch a frame or two before it counts.
    if (vx * vx + vy * vy + vz * vz > 625) this.settle = 2;
    if (this.settle > 0) { this.settle--; this.vx = vx; this.vy = vy; this.vz = vz; this.ax = this.ay = this.az = 0; return; }
    const blend = 1 - Math.exp(-dt * 30);
    this.ax += ((vx - this.vx) / dt - this.ax) * blend; this.ay += ((vy - this.vy) / dt - this.ay) * blend; this.az += ((vz - this.vz) / dt - this.az) * blend;
    this.vx = vx; this.vy = vy; this.vz = vz;
    const cos = Math.cos(heading), sin = Math.sin(heading);
    const side = this.ax * cos - this.az * sin, ahead = this.ax * sin + this.az * cos;
    // The tip lags: accelerating forward swings it back, a turn flings it out, a nod or sway leaves it behind; walking
    // trails it back a little and the wind pushes it downwind.
    const swingAhead = clampAbs(-ahead * 0.014 - speed * 0.035 - pitchRate * 0.045 + windAhead * 0.28, 0.4);
    const swingSide = clampAbs(-side * 0.014 + rollRate * 0.045 + windSide * 0.28, 0.4);
    this.base.step(dt, swingAhead * amount, swingSide * amount);
    this.tip.step(dt, (this.base.x * 0.9 + swingAhead * 0.35) * amount, (this.base.z * 0.9 + swingSide * 0.35) * amount);
    // The crown jolting up (a foot planting) makes the tip sag over further, then bob back.
    const droop = this.droop.step(dt, clampAbs(this.ay * 0.016, 0.3) * amount);
    // Sagging along its lean (right and back): about X by -0.78 and Z by -0.62 of it.
    const a = this.angles;
    a.baseX = this.base.x - droop * 0.78 * 0.6; a.baseZ = -this.base.z - droop * 0.62 * 0.6;
    a.tipX = this.tip.x - droop * 0.78 * 0.4; a.tipZ = -this.tip.z - droop * 0.62 * 0.4;
  }
}
