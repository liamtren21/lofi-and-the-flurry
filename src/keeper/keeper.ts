import {movingGait} from '../render/valley-gait.mjs';
import { KEEPER } from '../config.js';
import type { ForestMap } from '../world/forest-map.js';
import { turnToward } from '../util/math.js';

/** Converts the shared animation clock to half-cycles for prints and footsteps. */
export const GAIT_STEPS = 1.05;

/** Which footfall the gait has reached at `stride`: the feet plant at steps 0.5, 1.5, 2.5…, left and right in turn. */
export const keeperFootfall = (stride: number): number => Math.floor(stride * GAIT_STEPS - 0.5);

/** What the player asks of the Keeper this step. */
export interface KeeperIntent {
  /** Desired movement, length 0..1, in world X/Z (north is -Z). */
  moveX: number;
  moveZ: number;
  /** Ground point the Keeper aims throws and the music box's call at. */
  aimX: number;
  aimZ: number;
  /** Roll now (pressed this frame; the step that takes it clears it). */
  dodge?: boolean;
}

/** The player's little hooded figure: walks, turns, throws, and winds the music box to call the crew. No light of their own. */
export class Keeper {
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  px = 0;
  pz = 0;
  /** Where the facing and the stride stood when the last step began: the view blends from them, as it does for the position. */
  pheading = Math.PI;
  pstride = 0;
  /** Change of speed over the last step, in metres per second squared: the walk leans into it at any frame rate. */
  accel = 0;
  /** Seconds of walking, for the gait. */
  stride = 0;
  /** Counts down while the throw arm is still swinging (presentation). */
  throwSwing = 0;
  ringing = false;
  /** Seconds left of being knocked about (the Gloam's bite): the walk is not the player's until it passes. */
  dazed = 0;
  /** Seconds into a dodge roll (0 not rolling), the way it goes, and the rest before the next one. */
  rolling = 0;
  rollX = 0;
  rollZ = 1;
  private rollRest = 0;
  /** Seconds a roll asked for too early is still waited on. */
  private rollWanted = 0;
  /** Seconds left lying where a blow knocked them down (`KEEPER.struck`), then of getting up past every blow (`guard`). */
  fallSide = 1;
  down = 0;
  /** Seconds left in which blows pass through them (early in a roll, getting up after a fall). */
  guard = 0;
  ringRadius = 0;
  ringX = 0;
  ringZ = 0;
  private readonly position = { x: 0, z: 0 };
  private facing = Math.PI;

  /** Which way the Keeper faces (radians about +Y, 0 toward +Z). Set from outside a step (a cutscene turning them), it shows at once. */
  get heading(): number { return this.facing; }
  set heading(value: number) { this.facing = this.pheading = value; }

  /** Riding the teacup: carried, not walking (`ride` places them each step), feet `lift` over the ground below. */
  aboard = false;
  lift = 0;
  plift = 0;

  place(x: number, z: number, heading: number): void {
    this.x = this.px = x; this.z = this.pz = z; this.vx = this.vz = 0; this.heading = heading;
    this.pstride = this.stride; this.accel = 0; this.dazed = 0; this.aboard = false; this.lift = this.plift = 0;
    this.rolling = 0; this.rollRest = 0; this.rollWanted = 0; this.down = 0; this.guard = 0;
  }

  /** Blows pass through them: early in a roll, or just up from a fall. */
  get untouchable(): boolean { return this.guard > 0; }
  /** A guarded roll earns a counterattack; getting-up immunity only prevents another knockdown. */
  get dodging(): boolean { return this.rolling > 0 && this.guard > 0; }
  /** On the ground or tumbling: no throwing, no rolling, no walking until it passes. */
  get busy(): boolean { return this.rolling > 0 || this.down > 0; }

  /**
   * A dodge roll the way they are walking (or facing, standing still): fast, past every blow for its first moments.
   * False when they cannot (down, dazed, aboard, still rolling or just out of one).
   */
  roll(moveX: number, moveZ: number): boolean {
    if (this.busy || this.dazed > 0 || this.aboard || this.rollRest > 0) return false;
    const length = Math.sqrt(moveX * moveX + moveZ * moveZ);
    if (length > 0.2) { this.rollX = moveX / length; this.rollZ = moveZ / length; } else { this.rollX = Math.sin(this.facing); this.rollZ = Math.cos(this.facing); }
    this.rolling = 1e-6; this.guard = KEEPER.roll.guard;
    this.facing = Math.atan2(this.rollX, this.rollZ);
    this.vx = this.rollX * KEEPER.roll.speed; this.vz = this.rollZ * KEEPER.roll.speed;
    this.throwSwing = 0;
    return true;
  }

  /** Knocked flat by a blow from (fromX, fromZ): thrown back, down for a moment, then up past every blow for a moment (its cost is the crew's: `Crew.strikeKeeper`). */
  knockDown(fromX: number, fromZ: number): void {
    const dx = this.x - fromX, dz = this.z - fromZ, length = Math.sqrt(dx * dx + dz * dz) || 1, struck = KEEPER.struck;
    const side=dx*Math.cos(this.facing)-dz*Math.sin(this.facing);
    this.fallSide=Math.abs(side)>.08?Math.sign(side):(Math.sin(this.stride*GAIT_STEPS*Math.PI)>=0?1:-1);
    this.vx = dx / length * struck.speed; this.vz = dz / length * struck.speed;
    this.rolling = 0; this.down = struck.down; this.guard = 0; this.throwSwing = 0;
    this.facing = Math.atan2(-dx, -dz);
  }

  /** Carried this step to (x, z), feet `lift` over the ground there, facing `heading` (standing still, as far as the gait knows). */
  ride(x: number, z: number, lift: number, heading: number): void {
    this.px = this.x; this.pz = this.z; this.pheading = this.facing; this.pstride = this.stride; this.plift = this.lift;
    this.x = x; this.z = z; this.lift = lift; this.facing = heading;
    this.vx = this.vz = 0; this.accel = 0; this.aboard = true;
    this.throwSwing = 0;
  }

  /** Knocked back along (dx, dz) at `speed` metres a second, dazed for a moment. */
  knock(dx: number, dz: number, speed: number): void {
    const length = Math.sqrt(dx * dx + dz * dz) || 1;
    this.vx = dx / length * speed; this.vz = dz / length * speed; this.dazed = 0.55;
  }

  step(dt: number, intent: KeeperIntent, map: ForestMap): void {
    this.px = this.x; this.pz = this.z; this.pheading = this.facing; this.pstride = this.stride;
    this.plift = this.lift; this.lift = 0; this.aboard = false;
    // A roll asked for a moment early (still rolling, still getting up) waits a little for its chance.
    if (intent.dodge) { intent.dodge = false; this.rollWanted = KEEPER.roll.buffer; }
    if (this.rollWanted > 0) this.rollWanted = this.roll(intent.moveX, intent.moveZ) ? 0 : Math.max(0, this.rollWanted - dt);
    if (this.guard > 0) this.guard = Math.max(0, this.guard - dt);
    if (this.rolling > 0 || this.down > 0) { this.tumble(dt, map); return; }
    if (this.rollRest > 0) this.rollRest = Math.max(0, this.rollRest - dt);
    const before = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
    const asked = Math.sqrt(intent.moveX * intent.moveX + intent.moveZ * intent.moveZ), length = Math.min(1, asked);
    const scale = length > 1e-3 ? length / asked : 0;
    // Wading is slow going.
    const pace = KEEPER.speed * (map.surfaceWaterAt(this.x, this.z) ? 0.55 : 1);
    // Dazed, the knock carries them and slows to a stop: the stick does nothing until it wears off.
    const dazed = this.dazed > 0;
    this.dazed = Math.max(0, this.dazed - dt);
    const wantX = dazed ? 0 : intent.moveX * scale * pace, wantZ = dazed ? 0 : intent.moveZ * scale * pace;
    const blend = Math.min(1, (dazed ? 2.2 : KEEPER.acceleration) * dt / KEEPER.speed);
    this.vx += (wantX - this.vx) * blend; this.vz += (wantZ - this.vz) * blend;
    const speed = this.move(dt, map, before);
    if (speed > 0.3) this.facing = turnToward(this.facing, Math.atan2(this.vx, this.vz), 12 * dt);
    else if (this.throwSwing > 0) this.facing = turnToward(this.facing, Math.atan2(intent.aimX - this.x, intent.aimZ - this.z), 14 * dt);
    this.throwSwing = Math.max(0, this.throwSwing - dt);
  }

  get speed(): number { return Math.sqrt(this.vx * this.vx + this.vz * this.vz); }

  /**
   * A step of a roll or a fall: the roll carries them on its own way (easing off toward a walk), the fall slides them
   * back to a stop; the stick steers again once they are up (still past every blow for a moment: `guard`).
   */
  private tumble(dt: number, map: ForestMap): void {
    const before = Math.sqrt(this.vx * this.vx + this.vz * this.vz), roll = KEEPER.roll;
    if (this.rolling > 0) {
      this.rolling += dt;
      const u = Math.min(1, this.rolling / roll.time), pace = roll.speed * (1 - u * u * 0.62);
      this.vx = this.rollX * pace; this.vz = this.rollZ * pace;
      if (u >= 1) { this.rolling = 0; this.rollRest = roll.rest; }
    } else {
      const blend = Math.min(1, 7 * dt);
      this.vx -= this.vx * blend; this.vz -= this.vz * blend;
      this.down = Math.max(0, this.down - dt);
      if (this.down === 0) this.guard = KEEPER.struck.wake;
    }
    const planted=this.stride;
    this.move(dt, map, before);
    this.stride=planted;
    this.throwSwing = 0;
  }

  /**
   * Moves by the velocity for `dt`, slid out of whatever stands in the way, keeping only the velocity that actually
   * happened (sliding along a trunk does not build up speed); the speed it made, its change from `before` and the
   * stride follow. Returns the speed.
   */
  private move(dt: number, map: ForestMap, before: number): number {
    this.position.x = this.x + this.vx * dt; this.position.z = this.z + this.vz * dt;
    map.resolveCircle(this.position, KEEPER.radius);
    this.vx = (this.position.x - this.x) / dt; this.vz = (this.position.z - this.z) / dt;
    this.x = this.position.x; this.z = this.position.z;
    const speed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
    this.accel = (speed - before) / dt;
    // Keep prints, sound and both forms on the same fixed-step clock.
    this.stride += movingGait(.98*.16,'walk',speed).hz * dt * 2 / GAIT_STEPS;
    return speed;
  }
}
