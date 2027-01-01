import { SNUFFER } from '../config.js';
import { smoothstep } from '../util/math.js';

/**
 * How high its hinge must stand over the ground for none of it to go under, tipped back `angle` radians (metres, at
 * `scale`): its hem's back edge, the back of its hat and the middle of its back, by `SNUFFER.topple.extent`.
 */
export function groundClearance(angle: number, scale: number): number {
  const { hem, head, back } = SNUFFER.topple.extent, c = Math.cos(angle), n = Math.sin(angle);
  return scale * Math.max(hem[0] * c + hem[1] * n, head[1] * n - head[0] * c, back * n, 0.1);
}

/**
 * Toppled, it falls like a body (Oct 14 2026, Ricardo: "He should actually fall on the ground and bounce and then get
 * up and fly up again… ragdoll/physics like"; it had swooned into a hover since Oct 10): knocked over backwards it tips
 * faster and faster as it drops out of the air under gravity, slams onto its back on the ground and bounces (its ends
 * slap down and spring back up), slides to a stop and lies there; then it heaves itself upright and flies up out of it.
 * Pure, stepped at the simulation's fixed rate (so the same every time); the view adds the ragdoll's follow-through.
 */
export class ToppleFall {
  /** How far over it is (radians: 0 upright, `topple.lie` flat on its back) and how fast it turns. */
  angle = 0;
  spin = 0;
  /** Its hinge's height over the ground (metres) and how fast it rises (negative: falls). */
  height = 0;
  vy = 0;
  /** Lying on the ground: 0 in the air … 1 down (eased), for the view. */
  down = 0;
  /** Each time it strikes the ground: how many so far, and how hard the last (m/s). */
  impacts = 0;
  impact = 0;
  /** How far it has been knocked back along the ground (metres). */
  slid = 0;
  private rising = false;
  /** Getting up (and flying up out of it). */
  get getting(): boolean { return this.rising; }
  private riseAngle = 0;
  private riseHeight = 0;
  private time = 0;

  /** Over it goes, from its hinge `height` metres up. */
  begin(height: number): void {
    const topple = SNUFFER.topple;
    this.angle = 0; this.spin = topple.spin; this.height = height; this.vy = 0;
    this.down = 0; this.impacts = 0; this.impact = 0; this.slid = 0; this.rising = false; this.time = 0;
  }

  /** How far it has been knocked back `t` seconds in (eased to a stop, the same as it slides: for where the crew leaps). */
  static slideAt(t: number): number {
    const { knock, slide } = SNUFFER.topple, u = Math.min(1, Math.max(0, t / slide));
    return knock * (1 - (1 - u) * (1 - u));
  }

  /** One step; true on a step where it struck the ground (`impact` how hard). */
  step(dt: number): boolean {
    const topple = SNUFFER.topple, scale = SNUFFER.scale;
    this.time += dt;
    this.slid = ToppleFall.slideAt(this.time);
    // Getting up: upright first (a little past it, leaning into the climb), then up into the air out of it.
    if (this.time >= topple.time - topple.rise) {
      if (!this.rising) { this.rising = true; this.riseAngle = this.angle; this.riseHeight = this.height; }
      const u = Math.min(1, (this.time - (topple.time - topple.rise)) / topple.rise), right = smoothstep(0, 0.7, u);
      this.angle = this.riseAngle * (1 - right) - Math.sin(right * Math.PI) * 0.16;
      const hover = topple.hinge * scale + topple.surge * smoothstep(0.2, 1, u);
      this.height = Math.max(this.riseHeight + (hover - this.riseHeight) * smoothstep(0.05, 0.85, u), groundClearance(this.angle, scale));
      this.spin = 0; this.vy = 0;
      this.down += (0 - this.down) * Math.min(1, dt * 8);
      return false;
    }
    // Falling: tipping faster as it goes (the further over, the harder it is pulled), dropping under gravity.
    this.spin += (topple.push + topple.push * 1.6 * Math.sin(this.angle)) * dt;
    this.angle += this.spin * dt;
    // Its ends strike in turn: past flat it rocks back.
    let struck = false;
    if (this.angle > topple.lie) {
      this.angle = topple.lie;
      if (this.spin > 0.6) { struck = true; this.impact = Math.max(this.impact, this.spin * 0.5); }
      this.spin = -this.spin * topple.rock;
    }
    this.vy -= topple.gravity * dt;
    this.height += this.vy * dt;
    const floor = groundClearance(this.angle, scale);
    if (this.height < floor) {
      this.height = floor;
      // (Still steep, its hem's edge is what touches: it pivots over it like a falling plank. Its back is what strikes.)
      if (this.vy < -1.2 && this.angle > topple.lie * 0.6) {
        struck = true; this.impact = -this.vy;
        this.vy = -this.vy * topple.bounce;
        // The jolt sets its ends rocking.
        this.spin -= Math.min(1.2, this.impact * 0.12);
      } else this.vy = Math.max(0, this.vy);
    }
    const resting = this.height <= floor + 0.05 && this.angle > topple.lie - 0.3;
    this.down += ((resting ? 1 : 0) - this.down) * Math.min(1, dt * 10);
    if (struck) this.impacts++;
    else if (this.impacts > 0) this.impact *= Math.max(0, 1 - dt * 6);
    // Lying still, it settles (no endless jitter on its back).
    if (resting && Math.abs(this.spin) < 0.25 && this.angle > topple.lie - 0.1) { this.spin *= 1 - Math.min(1, dt * 6); }
    return struck;
  }
}
