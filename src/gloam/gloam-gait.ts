import { hypot2 } from '../util/math.js';

/**
 * How the Gloam's feet step (in model units; the view passes metres per unit): a planted foot stays where it is on the
 * ground while the body moves on, until it is `threshold` (more at speed) from where it would rest; then it lifts and
 * swings to a little ahead of that over `duration` seconds (less at speed), in an arc `arc` high. Standing still, a
 * foot left out of place settles back after a moment. Neighbours never lift together (the legs beside it on its own
 * side and its partner across the body), so it walks on alternating fours as a spider does; a foot left far behind
 * steps anyway. Where a foot comes down is chosen by `foothold` (the view: off whatever solid stands there, with its
 * leg clear of the trunks between it and its hip, never under an eave), and `ground` is the surface it stands on (a
 * stone's top, a log, a fence rail, a roof: it steps onto the low things and climbs the houses). A planted foot whose leg
 * a trunk has come between (`crossing`, as the body moves on) steps again at once. A foot in the air bows out round
 * whatever it would otherwise swing its leg through (`route`, chosen as it lifts: the most it bends aside, at mid-swing).
 */
const GAIT = {
  threshold: 0.22, thresholdPerSpeed: 0.042, maxThreshold: 0.52,
  duration: 0.27, durationPerSpeed: 0.02, fastest: 0.09,
  arc: 0.16, arcPerSpeed: 0.026, arcMost: 0.34, lead: 0.52,
  settle: 0.075, settleAfter: 0.14, settleDuration: 0.2,
  urgent: 1.22, snap: 3.6,
} as const;

interface GaitFoot {
  /** Where it is now (world). */
  x: number; y: number; z: number;
  /** How high it is off the ground now. */
  lift: number;
  stepping: boolean;
  /** How far through its step (0..1), from where, over how long, and how far aside it bows at mid-swing. */
  t: number; duration: number; fromX: number; fromZ: number; bowX: number; bowZ: number;
  /** Seconds it has stood out of place while the body stood still. */
  stood: number;
}

/** The legs that may not lift with each leg: beside it on its own side, and its partner across. */
const NEIGHBOURS: readonly (readonly number[])[] = Array.from({ length: 8 }, (_, leg) => {
  const side = leg < 4 ? 0 : 4, n = leg % 4, list = [(leg + 4) % 8];
  if (n > 0) list.push(side + n - 1);
  if (n < 3) list.push(side + n + 1);
  return list;
});

export class GloamGait {
  readonly feet: GaitFoot[] = Array.from({ length: 8 }, () => ({ x: 0, y: 0, z: 0, lift: 0, stepping: false, t: 0, duration: 0.3, fromX: 0, fromZ: 0, bowX: 0, bowZ: 0, stood: 0 }));
  /** Called as a foot comes down: which leg, where, and how hard (0..1). */
  onLand: ((leg: number, x: number, y: number, z: number, strength: number) => void) | null = null;
  private placed = false;
  private readonly targetX = new Float64Array(8);
  private readonly targetZ = new Float64Array(8);
  private readonly error = new Float64Array(8);
  /** How far each foot is from where it would rest before `foothold` moved that: only that snaps a foot (a teleport). */
  private readonly away = new Float64Array(8);
  private readonly order = [0, 1, 2, 3, 4, 5, 6, 7];
  private readonly spot = { x: 0, z: 0 };
  /** Whether each planted foot's leg crosses something this frame (it steps again). */
  private readonly crossed = new Uint8Array(8);
  private readonly bow = { x: 0, z: 0 };

  /**
   * `foothold` moves where a leg's foot would come down to where it can (in place); `crossing` says whether a planted
   * foot's leg passes through something now; `route` picks how far aside a step from (ax, az) to (bx, bz) bows (into
   * `out`; 0 for straight).
   */
  constructor(private readonly ground: (x: number, z: number) => number,
    private readonly foothold: ((leg: number, point: { x: number; z: number }) => void) | null = null,
    private readonly crossing: ((leg: number, x: number, z: number) => boolean) | null = null,
    private readonly route: ((leg: number, ax: number, az: number, bx: number, bz: number, out: { x: number; z: number }) => void) | null = null) {}

  /** Stand every foot where it rests (the next update), as on appearing. */
  reset(): void { this.placed = false; }

  /** Feet in the air now. */
  get airborne(): number {
    let count = 0;
    for (const foot of this.feet) if (foot.stepping) count++;
    return count;
  }

  /**
   * `homes`: where each foot would rest now (world x, z, interleaved); `vx`, `vz`: the body's velocity (m/s); `scale`:
   * metres per model unit; `turning`: angular speed (rad/s) so pivoting in place skitters the legs.
   */
  update(homes: Float64Array, vx: number, vz: number, scale: number, dt: number, turning = 0): void {
    const linearSpeed = hypot2(vx, vz), turnSpeed = Math.abs(turning) * scale * 0.85;
    const speed = Math.max(linearSpeed, turnSpeed);
    const threshold = Math.min(GAIT.maxThreshold, GAIT.threshold + GAIT.thresholdPerSpeed * linearSpeed) * scale;
    const duration = Math.max(GAIT.fastest, GAIT.duration - GAIT.durationPerSpeed * speed);
    // A foot comes down ahead of its rest along the way the body moves, so it stays planted for as long again.
    const ahead = linearSpeed > 1e-3 ? threshold * GAIT.lead * Math.min(1, linearSpeed / 0.5) / linearSpeed : 0;
    for (let i = 0; i < 8; i++) {
      this.targetX[i] = homes[i * 2] + vx * ahead; this.targetZ[i] = homes[i * 2 + 1] + vz * ahead;
      this.away[i] = hypot2(this.targetX[i] - this.feet[i].x, this.targetZ[i] - this.feet[i].z);
      if (this.foothold) {
        const spot = this.spot;
        spot.x = this.targetX[i]; spot.z = this.targetZ[i];
        this.foothold(i, spot);
        this.targetX[i] = spot.x; this.targetZ[i] = spot.z;
      }
      this.error[i] = hypot2(this.targetX[i] - this.feet[i].x, this.targetZ[i] - this.feet[i].z);
      const foot = this.feet[i];
      this.crossed[i] = this.placed && !foot.stepping && this.crossing?.(i, foot.x, foot.z) ? 1 : 0;
    }
    if (!this.placed) {
      this.placed = true;
      for (let i = 0; i < 8; i++) this.put(i, this.targetX[i], this.targetZ[i]);
      return;
    }
    this.lift(threshold, duration, speed < 0.18, scale, dt);
    this.swing(Math.min(GAIT.arcMost, GAIT.arc + GAIT.arcPerSpeed * speed) * scale, speed, dt);
  }

  private put(i: number, x: number, z: number): void {
    const foot = this.feet[i];
    foot.x = x; foot.z = z; foot.y = this.ground(x, z); foot.lift = 0; foot.stepping = false; foot.stood = 0;
  }

  /** Start the steps that are due, the farthest out of place first. */
  private lift(threshold: number, duration: number, still: boolean, scale: number, dt: number): void {
    const order = this.order, error = this.error;
    for (let a = 1; a < 8; a++) {
      const leg = order[a];
      let b = a - 1;
      for (; b >= 0 && error[order[b]] < error[leg]; b--) order[b + 1] = order[b];
      order[b + 1] = leg;
    }
    let airborne = this.airborne;
    for (const i of order) {
      const foot = this.feet[i];
      if (foot.stepping) continue;
      foot.stood = still && error[i] > GAIT.settle * scale ? foot.stood + dt : 0;
      // (Only the body jumping snaps a foot, far from where it would rest and from its foothold: a foothold moved far
      // round a trunk is stepped to, and a foot standing on one is not snapped back.)
      if (this.away[i] > threshold * GAIT.snap && error[i] > threshold * GAIT.snap) { this.put(i, this.targetX[i], this.targetZ[i]); continue; }
      const settling = foot.stood > GAIT.settleAfter;
      // (A trunk come between a planted foot and its hip: that leg steps now, if its neighbours let it.)
      if (error[i] <= threshold && !settling && !(this.crossed[i] && error[i] > GAIT.settle * scale)) continue;
      if (error[i] < threshold * GAIT.urgent && (airborne >= 4 || (this.neighbourUp(i) && !this.crossed[i]))) continue;
      foot.stepping = true; foot.t = 0; foot.fromX = foot.x; foot.fromZ = foot.z; foot.stood = 0;
      this.bow.x = 0; this.bow.z = 0;
      this.route?.(i, foot.x, foot.z, this.targetX[i], this.targetZ[i], this.bow);
      foot.bowX = this.bow.x; foot.bowZ = this.bow.z;
      foot.duration = settling && error[i] <= threshold ? GAIT.settleDuration : duration;
      airborne++;
    }
  }

  private neighbourUp(leg: number): boolean {
    for (const other of NEIGHBOURS[leg]) if (this.feet[other].stepping) return true;
    return false;
  }

  /** Carry the feet in the air toward where they are going (which moves with the body), whipping forward and pricking down crisply. */
  private swing(arc: number, speed: number, dt: number): void {
    for (let i = 0; i < 8; i++) {
      const foot = this.feet[i];
      if (!foot.stepping) { foot.y = this.ground(foot.x, foot.z); foot.lift = 0; continue; }
      foot.t = Math.min(1, foot.t + dt / foot.duration);
      const t = foot.t, inv = 1 - t;
      // Fast arachnid whip-forward and crisp downward plant at the end of the swing.
      const ease = 1 - inv * inv * (1 + 1.4 * t), aside = Math.sin(Math.PI * t);
      foot.x = foot.fromX + (this.targetX[i] - foot.fromX) * ease + foot.bowX * aside;
      foot.z = foot.fromZ + (this.targetZ[i] - foot.fromZ) * ease + foot.bowZ * aside;
      foot.lift = Math.sin(Math.PI * Math.pow(t, 0.62)) * arc * (foot.duration >= GAIT.settleDuration && speed < 0.18 ? 0.6 : 1);
      foot.y = this.ground(foot.x, foot.z) + foot.lift;
      if (t >= 1) {
        foot.stepping = false; foot.lift = 0;
        this.onLand?.(i, foot.x, foot.y, foot.z, Math.min(1, 0.35 + speed / 5.5));
      }
    }
  }
}
