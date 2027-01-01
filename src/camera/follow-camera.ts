import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';
import { CAMERA } from '../config.js';
import { angleDelta, clamp, damp } from '../util/math.js';
import { reducedMotion } from '../util/motion.js';
import { copyPose, pose, type Pose } from '../cinematic/shot.js';

/**
 * Kottar's camera shake, run by Genesys's `PlayerController` during the draw pass so the camera's own
 * transform (used for ground picking, screen projections, and focus distance) stays unshaken.
 */
@ENGINE.GameClass()
export class CandleCameraShake extends ENGINE.NoiseShake {
  override maxOffset = 0.36;
  override maxAngle = 0;
  override frequency = 4.6;
  override decayPerSecond = 1.4;
}

/** Where the line of sight to the Keeper is checked against the ground (fractions of the way out to the lens) and by how much it must clear it (metres). */
const SIGHT = { at: [0.35, 0.55, 0.75, 0.9], clear: 0.3 } as const;
/**
 * A boss's arena fences the lens in (`fence`): no further out than `beyond` metres past its thorns (the thorns by the
 * lens dissolve, `briarMaterial`; the trees stand further out), its boom shortening (never under `least` metres) at
 * the angle play has, easing there at `rate` (Oct 13 2026, Ricardo: "we want the camera angle to stay the same as we
 * have it when normal gameplay": it rose over the Keeper, up to 41 degrees, before it shortened).
 */
const FENCE = { beyond: 1.2, least: 2.6, rate: 4, slack: 0.6 } as const;
/**
 * Watching a foe (a boss fight, `watch`): the lens stands this much lower than play's (radians of elevation) and looks
 * this much further up (of pitch), so the foe towers over the little Keeper (Ricardo: "seen a bit more from below, so
 * the bosses look bigger and more impressive"); the focus leans toward the foe by its share but no further than
 * `reach` metres, nor `share` of the boom in use (leaning a share of the way to the Snuffer looming 15 m off, behind
 * its fire, dropped the Keeper off the bottom of the frame; at the arena's rim, the boom fenced in to 2.6 m, two metres
 * of lean put them at its edge).
 */
const WATCHING = { lower: 0.14, lookUp: 0.13, reach: 2.5, share: 0.3, highest: 1 } as const;
type Shot = (typeof CAMERA.shots)[number];
/**
 * A watching lens's angle (or pitch) from play's (`play`): `low` of the way down from it to `lower` under zoom
 * `highest`'s, so it never stands higher than that (Oct 14 2026, Ricardo: "I don't like this top down view during boss
 * fights"; zoomed out, a fight looked down on its arena from 26 degrees up; zoomed out, a fight now only stands further
 * back).
 */
const watchAngle = (play: number, highest: number, lower: number, low: number): number => play + (Math.min(play, highest) - lower - play) * low;
/**
 * A building or a thorn wall between the Keeper and the lens (Oct 13 2026 shot audit: walking past a house, the lens
 * backed into its wall; through a burned gate, into the thorns beside it): the boom shortens at once to stand `gap` metres before its roof (eaves and all), never shorter than `least`,
 * and eases back out at `out`. Roofs within `near` metres of the Keeper are let be (they stand under the eaves), and the
 * line must clear a roof by `margin` metres.
 */
const WALLS = { near: 1.2, gap: 0.5, least: 1.4, out: 2.5, margin: 0.25, step: 0.35 } as const;

/** A cinematic framing: the camera eases to look at a point from this distance, height and side. */
interface Framing { x: number; y: number; z: number; distance: number; elevation: number; yaw: number | null }

/**
 * A low camera behind the Keeper's left shoulder, like a trail camera following a lantern walk: the woods and the
 * sky ahead, the crew gathered at the Keeper's right. Position follows the Keeper; yaw stays where the player
 * leaves it until they turn or recenter, so a held movement direction cannot curve with an automatic orbit.
 * Yaw 0 looks north; walking input and the right stick are turned with it.
 */
export class FollowCamera {
  readonly camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.3, 240);
  /** Ground point the camera looks at (smoothed). */
  readonly focus = new THREE.Vector3();
  /** The camera's turn about the focus: 0 sits south of it looking north; it grows counter-clockwise from above. */
  yaw = 0;
  /** Ground height under a point, so the camera never sinks into a hill behind the Keeper. */
  terrain: ((x: number, z: number) => number) | null = null;
  /** The top of a roof over a point (absolute height, -Infinity where none), so the lens stays out of the buildings. */
  roofs: ((x: number, z: number) => number) | null = null;
  /** The top of a thorn wall over a point (likewise); a boss's arena lets the lens over its ring (see `fence`). */
  thorns: ((x: number, z: number) => number) | null = null;
  /** How much of the boom the buildings leave (0..1), eased back out. */
  private wallBoom = 1;
  private readonly goal = new THREE.Vector3();
  private readonly followVelocity = new THREE.Vector3();
  private readonly lead = new THREE.Vector2();
  private turnRemaining = 0;
  private terrainLift = 0;
  /** Height kept above the ground; eased back in after a low cutscene shot hands over, instead of popping up. */
  private clearance: number = CAMERA.clearance;
  private readonly look = new THREE.Vector3();
  private readonly worldPos = new THREE.Vector3();
  private readonly lookMatrix = new THREE.Matrix4();
  private readonly parentQuat = new THREE.Quaternion();
  private readonly ray = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hit = new THREE.Vector3();
  private readonly ndc = new THREE.Vector2();
  private readonly observer: ResizeObserver | null = null;
  private zoomIndex: number = CAMERA.startZoom;
  private distance: number = CAMERA.shots[CAMERA.startZoom].distance;
  private elevation: number = CAMERA.shots[CAMERA.startZoom].elevation;
  private pitch: number = CAMERA.shots[CAMERA.startZoom].pitch;
  private clock = 0;
  /** Seconds left of a slow glide (the opening flight over the Hearth), and its length. */
  private glideLeft = 0;
  private glideLength = 1;
  private pixelsWide = 1;
  private pixelsHigh = 1;
  private override: Framing | null = null;
  /** A recentre in progress: the yaw it eases to. */
  private recentreYaw: number | null = null;
  /** A scripted shot placing the lens exactly (cinematics); the follow springs rest meanwhile. */
  private readonly shotPose: Pose = pose([0, 0, 0], [0, 0, -1]);
  private directing = false;
  private baseFov: number = CAMERA.fov;
  private fovScale = 1;
  private roll = 0;
  /** Depth-of-field for this frame: the sharp distance (null: the Keeper) and how shallow (1 is the play look). */
  focusDistance: number | null = null;
  blur = 1;
  /**
   * How far the picture is slid right, as a share of the view's width (an off-axis lens: the shot is the same, its
   * subject sits right of the middle). The title on a wide screen leaves its left to the logo and menu. Eased to.
   */
  lensShift = 0;
  private shift = 0;

  constructor(private readonly world: ENGINE.World, parent: THREE.Object3D) {
    this.camera.name = 'Keeper camera';
    parent.add(this.camera);
    world.pushViewTargetCamera(this.camera);
    const container = world.gameContainer;
    if (container && typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.fit());
      this.observer.observe(container);
    }
    this.fit();
  }

  get viewportWidth(): number { return this.pixelsWide; }
  get viewportHeight(): number { return this.pixelsHigh; }
  get zoomLevel(): number { return this.zoomIndex; }
  /** Where "up" on the screen points on the ground, and "right". */
  get forwardX(): number { return -Math.sin(this.yaw); }
  get forwardZ(): number { return -Math.cos(this.yaw); }
  get rightX(): number { return Math.cos(this.yaw); }
  get rightZ(): number { return -Math.sin(this.yaw); }

  private fit(): void {
    const container = this.world.gameContainer;
    const wide = container?.clientWidth || 1, high = container?.clientHeight || 1;
    this.pixelsWide = wide; this.pixelsHigh = high;
    this.camera.aspect = wide / high;
    // Portrait phones see less to the sides: widen the vertical view a little so the crew still fits.
    this.baseFov = CAMERA.fov * clamp(1.25 - this.camera.aspect * 0.25, 1, 1.35);
    this.camera.fov = this.baseFov * this.fovScale;
    this.camera.updateProjectionMatrix();
    if (this.shift !== 0) this.applyShift();
  }

  /** Take up `lensShift` at once (a screen that opens with it, rather than sliding into it). */
  settleShift(): void { if (this.shift !== this.lensShift) { this.shift = this.lensShift; this.applyShift(); } }

  private easeShift(dt: number): void {
    if (this.shift === this.lensShift) return;
    this.shift = Math.abs(this.shift - this.lensShift) < 0.0005 ? this.lensShift : damp(this.shift, this.lensShift, 2.4, dt);
    this.applyShift();
  }

  private applyShift(): void {
    if (this.shift === 0) this.camera.clearViewOffset();
    else this.camera.setViewOffset(this.pixelsWide, this.pixelsHigh, -this.shift * this.pixelsWide, 0, this.pixelsWide, this.pixelsHigh);
  }

  zoom(step: number): void { this.zoomIndex = clamp(this.zoomIndex + step, 0, CAMERA.shots.length - 1); }
  setZoom(index: number): void { this.zoomIndex = clamp(index, 0, CAMERA.shots.length - 1); }

  /** Turn by hand: `amount` in radians. */
  turn(amount: number): void {
    if (amount === 0) return;
    this.turnRemaining += amount; this.recentreYaw = null; this.turnedAt = this.clock;
  }

  /**
   * Keep (x, z) in view (a foe the player must watch: the final battle's Snuffer): the lens eases round behind the focus
   * to face it (unless the player turned it by hand in the last moments), its focus leans `lean` of the way toward it
   * and rises a little, and it stands `back` metres further off and lower, looking `lookUp` radians further up than in
   * play (`WATCHING`), so both the Keeper and a towering foe are in frame. `null` stops.
   */
  watch(x: number | null, z = 0, lean = 0.3, back = 5, lookUp: number = WATCHING.lookUp): void {
    if (x === null) { this.watching = false; return; }
    this.watching = true; this.watchX = x; this.watchZ = z; this.watchLean = lean; this.watchBack = back; this.watchLookUp = lookUp;
  }
  /**
   * Keep the lens inside a boss's arena (its ring of thorns, `null` none): pinned against the thorns, its boom shortens
   * instead of standing out among the trees beyond them (Oct 11 2026: at the Old Well the watching camera stood 8 m out
   * in the woods, trunks filling the view).
   */
  fence(ring: { x: number; z: number; radius: number } | null): void { this.fenced = ring; }
  private fenced: { x: number; z: number; radius: number } | null = null;
  /** How much of the boom the fence leaves (0..1), eased. */
  private shorten = 1;
  private watching = false;
  private watchX = 0;
  private watchZ = 0;
  private watchLean = 0;
  private watchBack = 0;
  private watchLookUp: number = WATCHING.lookUp;
  /** How far the watch has eased in (0..1), so starting and stopping it never jumps. */
  private watchBlend = 0;
  /** How far the play camera is into watching a foe (0 … 1, eased): the finish keeps the foe readable (`candle-crew.ts`). */
  get watchingFoe(): number { return this.override ? 0 : this.watchBlend; }
  private turnedAt = -Infinity;

  /** Swing round behind a Keeper facing `heading`. */
  recentre(heading: number): void {
    this.turnRemaining = 0;
    this.recentreYaw = this.yaw + angleDelta(this.yaw, heading + Math.PI + CAMERA.side); this.turnedAt = this.clock;
  }

  /** Turn at once to sit behind a focus facing `heading` (while a cutscene holds the lens, so its hand-back lands here). */
  face(heading: number): void { this.turnRemaining = 0; this.recentreYaw = null; this.yaw = heading + Math.PI + CAMERA.side; this.turnedAt = this.clock; }

  /** A zoom's elevation and pitch, `low` of the way into watching a foe (`WATCHING`). */
  private watchElevation(shot: Shot, low: number): number { return watchAngle(shot.elevation, CAMERA.shots[WATCHING.highest].elevation, WATCHING.lower, low); }
  private watchPitch(shot: Shot, low: number): number { return watchAngle(shot.pitch, CAMERA.shots[WATCHING.highest].pitch, this.watchLookUp, low); }

  /** Jump straight to a focus, e.g. at the start of a night. */
  snap(x: number, y: number, z: number): void {
    this.keeperGoal.set(x, y, z);
    this.goal.set(x, y, z); this.focus.copy(this.goal);
    this.followVelocity.set(0, 0, 0); this.lead.set(0, 0); this.turnRemaining = 0; this.terrainLift = 0; this.wallBoom = 1;
    this.recentreYaw = null;
    const shot = CAMERA.shots[this.zoomIndex], target = this.override;
    this.distance = target?.distance ?? shot.distance;
    this.elevation = target?.elevation ?? shot.elevation;
    this.pitch = target?.elevation ?? shot.pitch;
    if (target && target.yaw !== null) this.yaw = target.yaw;
    this.place();
  }
  private readonly keeperGoal = new THREE.Vector3();

  /**
   * The lens at rest behind a focus at (x, y, z) at `yaw` (defaulting to the current `yaw`) and zoom, with walls and
   * terrain cleared just as `place()` does, so a flight returning to the Keeper lands on the exact play framing.
   */
  restPose(x: number, y: number, z: number, out: Pose, yaw = this.yaw): Pose {
    const shot = CAMERA.shots[this.zoomIndex], low = this.override ? 0 : this.watchBlend;
    const elevation = this.override ? this.override.elevation : this.watchElevation(shot, low);
    const basePitch = this.override ? this.override.elevation : this.watchPitch(shot, low);
    const distance = (this.override ? this.override.distance : shot.distance + this.watchBack * this.watchBlend) * this.shorten;
    const across = Math.cos(elevation) * distance, sx = Math.sin(yaw), sz = Math.cos(yaw);
    let px = x + sx * across, py = y + Math.sin(elevation) * distance, pz = z + sz * across;
    const dx = px - x, dy = py - y, dz = pz - z, wall = this.wallShare(x, y, z, dx, dy, dz, across);
    if (wall < 1) { px = x + dx * wall; py = y + dy * wall; pz = z + dz * wall; }
    let tilt = 0;
    if (this.terrain) {
      const floor = this.terrain(px, pz) + CAMERA.clearance, sight = this.sightOver(this.terrain, x, y, z, px, pz);
      const safeLift = Math.max(0, floor - py, sight - py);
      tilt = Math.atan2(safeLift, across); py += safeLift;
    }
    const pitch = basePitch + tilt;
    out.x = px; out.y = py; out.z = pz;
    out.tx = px - sx * Math.cos(pitch) * distance;
    out.ty = py - Math.sin(pitch) * distance;
    out.tz = pz - sz * Math.cos(pitch) * distance;
    out.fov = 1; out.focus = distance; out.blur = 1; out.roll = 0;
    return out;
  }

  /**
   * Ease toward a cinematic framing until `release` is called: look at (x, y, z) from `distance` away, `elevation`
   * up, from the side `yaw` (or from wherever the camera already is). A `yaw` swings the lens round and with it "up the
   * screen": walking keeps the axes it was pressed in through that (see WalkBasis).
   */
  frame(x: number, y: number, z: number, distance: number, elevation = 0.75, yaw: number | null = 0): void {
    this.override = { x, y, z, distance, elevation, yaw };
    this.turnRemaining = 0; this.recentreYaw = null;
  }
  release(): void { this.override = null; }

  /** True while a scripted shot holds the lens. */
  get directed(): boolean { return this.directing; }

  /** Place the lens exactly for this frame (a cinematic shot). Call every frame; `undirect` hands back. */
  direct(shot: Pose): void {
    copyPose(this.shotPose, shot);
    this.directing = true;
    this.override = null; this.turnRemaining = 0; this.recentreYaw = null; this.glideLeft = 0;
  }

  /**
   * End a scripted shot: the follow camera carries on from exactly where the lens is and eases onto the Keeper over
   * `seconds`, so a cutscene flows into play without a cut.
   */
  undirect(seconds: number): void {
    if (!this.directing) return;
    this.directing = false;
    const shot = this.shotPose, dx = shot.x - shot.tx, dy = shot.y - shot.ty, dz = shot.z - shot.tz;
    const lookDist = Math.max(0.5, Math.sqrt(dx * dx + dy * dy + dz * dz));
    const totalPitch = Math.asin(clamp(dy / lookDist, -1, 1));
    this.yaw = Math.atan2(dx, dz);
    const cfg = CAMERA.shots[this.zoomIndex], low = this.override ? 0 : this.watchBlend;
    this.distance = this.override ? this.override.distance : cfg.distance + this.watchBack * this.watchBlend;
    this.elevation = this.override ? this.override.elevation : this.watchElevation(cfg, low);
    const fullDist = this.distance * this.shorten, across = Math.cos(this.elevation) * fullDist, rise = Math.sin(this.elevation) * fullDist;
    const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw);
    // Reconstruct the orbit focus from the play boom so `place()` matches `shot` at once without `distance` and `focus`
    // fighting at different rates (which pulled the lens away from the Keeper after a return flight).
    const kx = shot.x - this.keeperGoal.x, kz = shot.z - this.keeperGoal.z, run = kx * sx + kz * sz;
    const onKeeperBoom = Math.abs(kx * sz - kz * sx) < 0.35 && run >= WALLS.least - 0.2 && run <= across + 0.6;
    this.wallBoom = onKeeperBoom ? clamp(run / Math.max(0.5, across), WALLS.least / Math.max(0.5, across), 1) : 1;
    const fx = onKeeperBoom ? this.keeperGoal.x : shot.x - sx * across;
    const fz = onKeeperBoom ? this.keeperGoal.z : shot.z - sz * across;
    const fy = onKeeperBoom ? this.keeperGoal.y : shot.y - rise;
    this.terrainLift = onKeeperBoom ? Math.max(0, shot.y - (fy + rise * this.wallBoom)) : 0;
    this.focus.set(fx, fy, fz); this.goal.copy(this.focus);
    this.followVelocity.set(0, 0, 0); this.lead.set(0, 0);
    if (this.terrain) this.clearance = clamp(shot.y - this.terrain(shot.x, shot.z), 0, CAMERA.clearance);
    this.pitch = totalPitch - Math.atan2(this.terrainLift, across);
    this.focusDistance = null;
    this.glide(seconds);
  }
  /** Let go of a framing slowly, over `seconds`: the follow eases in instead of snapping across. */
  glide(seconds: number): void { this.override = null; this.glideLeft = this.glideLength = Math.max(0.01, seconds); }

  /** No shake (a skipped cutscene's jolts are not felt). */
  calm(): void {
    const controller = this.world.viewingPlayerController;
    if (!controller) return;
    const running = controller.cameraShakes.get(CandleCameraShake);
    if (running) running.intensity = 0;
    controller.updateCameraShakes(0);
  }

  shake(amount: number): void {
    if (amount <= 0) return;
    const controller = this.world.viewingPlayerController;
    if (!controller) return;
    // `NoiseShake` squares intensity, so 0.09 matches the old 0.3² reduced-motion peak.
    controller.cameraShakeScale = reducedMotion ? 0.09 : 1;
    controller.playCameraShake(CandleCameraShake, amount);
  }

  /** Follow the Keeper at (x, y, z), walking with velocity (vx, vz). */
  update(dt: number, x: number, y: number, z: number, vx: number, vz: number): void {
    this.clock += dt;
    this.easeShift(dt);
    this.keeperGoal.set(x, y, z);
    if (this.directing) { this.placeDirected(); return; }
    if (this.fovScale !== 1 || this.roll !== 0 || this.blur !== 1) {
      // Back from a scripted shot: lens, horizon and depth of field return to the play look.
      this.fovScale = Math.abs(this.fovScale - 1) < 0.002 ? 1 : damp(this.fovScale, 1, 2.2, dt);
      this.roll = Math.abs(this.roll) < 0.0005 ? 0 : damp(this.roll, 0, 2.6, dt);
      this.blur = Math.abs(this.blur - 1) < 0.005 ? 1 : damp(this.blur, 1, 2.2, dt);
      this.applyFov();
    }
    const target = this.override, speed = Math.sqrt(vx * vx + vz * vz);
    this.glideLeft = Math.max(0, this.glideLeft - dt);
    const glide = this.glideLeft > 0 ? 1 - this.glideLeft / this.glideLength : 1, settle = 0.3 + 0.7 * glide;
    if (target) this.goal.set(target.x, target.y, target.z);
    else {
      // Continuous at zero speed: a short, slowly changing lead rather than a 1.6 m jump on the first step.
      const lead = CAMERA.lookAhead / Math.max(3, speed);
      this.lead.x = damp(this.lead.x, vx * lead, 2.8, dt);
      this.lead.y = damp(this.lead.y, vz * lead, 2.8, dt);
      this.goal.set(x + this.lead.x, y, z + this.lead.y);
    }
    // Watching a foe: the focus leans toward it (eased in and out).
    this.watchBlend = damp(this.watchBlend, this.watching && !target ? 1 : 0, 1.5, dt);
    if (this.watchBlend > 0.001) {
      const dx = this.watchX - this.goal.x, dz = this.watchZ - this.goal.z, far = Math.sqrt(dx * dx + dz * dz);
      const most = Math.min(WATCHING.reach, this.distance * this.shorten * WATCHING.share);
      const lean = far > 1e-3 ? Math.min(far * this.watchLean, most) / far * this.watchBlend : 0;
      this.goal.x += dx * lean; this.goal.z += dz * lean;
      this.goal.y += 0.8 * this.watchBlend;
    }
    const rate = target ? 2.4 : CAMERA.follow * (0.12 + 0.88 * glide * glide);
    this.followAxis('x', rate, dt);
    this.followAxis('y', rate * 0.65, dt);
    this.followAxis('z', rate, dt);
    this.updateYaw(dt, target);
    const shot = CAMERA.shots[this.zoomIndex];
    this.clearance = this.clearance < CAMERA.clearance - 0.001 ? damp(this.clearance, CAMERA.clearance, 2.5, dt) : CAMERA.clearance;
    this.distance = damp(this.distance, target ? target.distance : shot.distance + this.watchBack * this.watchBlend, 4 * settle, dt);
    const low = target ? 0 : this.watchBlend;
    this.elevation = damp(this.elevation, target ? target.elevation : this.watchElevation(shot, low), 3 * settle, dt);
    this.pitch = damp(this.pitch, target ? target.elevation : this.watchPitch(shot, low), 3 * settle, dt);
    this.fenceIn(dt, !!target);
    this.place(dt);
  }

  /** Within a boss's arena: how much of the boom it leaves at this yaw (no further out than `beyond` past the thorns). */
  private fenceIn(dt: number, framed: boolean): void {
    let shorten = 1;
    const ring = this.fenced;
    if (ring && !framed) {
      const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw), fx = this.focus.x - ring.x, fz = this.focus.z - ring.z, r = ring.radius + FENCE.beyond;
      const b = fx * sx + fz * sz, c = fx * fx + fz * fz - r * r;
      const room = Math.max(0.5, -b + Math.sqrt(Math.max(0, b * b - c))), reach = Math.cos(this.elevation) * this.distance;
      if (reach > room) shorten = Math.max(Math.min(1, FENCE.least / this.distance), room / reach);
    }
    this.shorten = dt > 0 ? damp(this.shorten, shorten, FENCE.rate, dt) : shorten;
  }

  /** Exact critically damped spring for a held target; no per-frame allocations and stable across frame rates. */
  private followAxis(axis: 'x' | 'y' | 'z', rate: number, dt: number): void {
    const offset = this.focus[axis] - this.goal[axis], decay = Math.exp(-rate * dt);
    const step = (this.followVelocity[axis] + rate * offset) * dt;
    this.focus[axis] = this.goal[axis] + (offset + step) * decay;
    this.followVelocity[axis] = (this.followVelocity[axis] - rate * step) * decay;
  }

  private updateYaw(dt: number, target: Framing | null): void {
    if (target) {
      if (target.yaw !== null) this.yaw += angleDelta(this.yaw, target.yaw) * (1 - Math.exp(-2.4 * dt));
      return;
    }
    if (this.recentreYaw !== null) {
      this.yaw = damp(this.yaw, this.recentreYaw, 3.2, dt);
      if (Math.abs(this.recentreYaw - this.yaw) < 0.01) this.recentreYaw = null;
      return;
    }
    const turn = this.turnRemaining * (1 - Math.exp(-10 * dt));
    this.yaw += turn; this.turnRemaining -= turn;
    // Watching a foe: swing round behind the focus toward it (a hand on the camera wins for a while).
    const wx = this.watchX - this.focus.x, wz = this.watchZ - this.focus.z;
    if (this.watching && this.turnRemaining === 0 && this.clock - this.turnedAt > 2.5 && wx * wx + wz * wz > 4) {
      const want = Math.atan2(wx, wz) + Math.PI + CAMERA.side;
      this.yaw += angleDelta(this.yaw, want) * (1 - Math.exp(-1.1 * dt));
    }
    if (Math.abs(this.turnRemaining) < 0.00001) this.turnRemaining = 0;
  }

  private applyFov(): void {
    // A cutscene is composed for a wide screen: on a narrow (portrait) one, open the vertical angle so the shot keeps
    // at least a 16:9 shot's width (capped), rather than cropping its sides away.
    const aspect = Math.max(0.1, this.camera.aspect), wide = CAMERA.fov * this.fovScale;
    const fov = this.directing && aspect < 1.78 ? Math.min(85, 2 * Math.atan(Math.tan(wide * Math.PI / 360) * 1.78 / aspect) * 180 / Math.PI) : this.baseFov * this.fovScale;
    if (Math.abs(this.camera.fov - fov) < 1e-4) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  /** Aim the camera at `this.look`, apply optional Z roll, and refresh `matrixWorld` + `matrixWorldInverse` once. */
  private orientCamera(roll: number): void {
    const camera = this.camera;
    const parent = camera.parent;
    if (parent) parent.updateWorldMatrix(true, false);
    this.worldPos.copy(camera.position);
    if (parent) this.worldPos.applyMatrix4(parent.matrixWorld);
    this.lookMatrix.lookAt(this.worldPos, this.look, camera.up);
    camera.quaternion.setFromRotationMatrix(this.lookMatrix);
    if (parent) {
      this.lookMatrix.extractRotation(parent.matrixWorld);
      this.parentQuat.setFromRotationMatrix(this.lookMatrix).invert();
      camera.quaternion.premultiply(this.parentQuat);
    }
    if (roll !== 0) camera.rotateZ(roll);
    camera.updateWorldMatrix(false, camera.children.length > 0);
  }

  private placeDirected(): void {
    const shot = this.shotPose, position = this.camera.position;
    this.focus.set(shot.tx, shot.ty, shot.tz);
    const dx = shot.x - shot.tx, dy = shot.y - shot.ty, dz = shot.z - shot.tz;
    this.distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    this.yaw = Math.atan2(dx, dz);
    this.fovScale = shot.fov; this.roll = shot.roll; this.blur = shot.blur;
    this.focusDistance = shot.focus ?? this.distance;
    this.applyFov();
    position.set(shot.x, shot.y, shot.z);
    this.look.set(shot.tx, shot.ty, shot.tz);
    this.camera.up.set(0, 1, 0);
    this.orientCamera(shot.roll);
  }

  private place(dt = 0): void {
    const elevation = this.elevation, distance = this.distance * this.shorten;
    const across = Math.cos(elevation) * distance;
    const position = this.camera.position;
    position.set(this.focus.x + Math.sin(this.yaw) * across, this.focus.y + Math.sin(elevation) * distance, this.focus.z + Math.cos(this.yaw) * across);
    // (While its ease catches up with a quick turn, never further out than a little past the fence.)
    const ring = this.fenced;
    if (ring && !this.override) {
      const dx = position.x - ring.x, dz = position.z - ring.z, d = Math.sqrt(dx * dx + dz * dz), most = ring.radius + FENCE.beyond + FENCE.slack;
      if (d > most) { position.x = ring.x + dx / d * most; position.z = ring.z + dz / d * most; }
    }
    this.clearWalls(position, dt);
    // Lifted over a rise behind the Keeper, the camera looks down a little more to keep them in frame.
    let tilt = 0;
    if (this.terrain) {
      const floor = this.terrain(position.x, position.z) + this.clearance;
      const ahead = this.terrain(position.x + this.followVelocity.x * 0.3, position.z + this.followVelocity.z * 0.3) + this.clearance;
      // A rise between the lens and the Keeper (a hill's shoulder looked across): lifted until the line of sight
      // clears it by `SIGHT.clear`, rather than looking into the hillside with only the crew's silhouettes showing.
      const sight = this.sightOver(this.terrain, this.focus.x, this.focus.y, this.focus.z, position.x, position.z);
      const lift = Math.max(0, Math.max(floor, ahead, sight) - position.y);
      this.terrainLift = dt > 0 ? damp(this.terrainLift, lift, 4, dt) : lift;
      const safeLift = Math.max(this.terrainLift, floor - position.y, 0);
      tilt = Math.atan2(safeLift, across); position.y += safeLift;
    }
    const pitch = this.pitch + tilt, reach = 10;
    this.look.set(position.x + this.forwardX * Math.cos(pitch) * reach, position.y - Math.sin(pitch) * reach, position.z + this.forwardZ * Math.cos(pitch) * reach);
    this.orientCamera(this.roll);
  }

  /** Shortens the boom from the focus to `position` (in place) to stand before the first roof or thorn wall across it. */
  private clearWalls(position: THREE.Vector3, dt: number): void {
    const roofs = this.roofs, thorns = this.fenced ? null : this.thorns;
    if (!roofs && !thorns) return;
    const focus = this.focus, dx = position.x - focus.x, dy = position.y - focus.y, dz = position.z - focus.z, across = Math.sqrt(dx * dx + dz * dz);
    const wall = this.wallShare(focus.x, focus.y, focus.z, dx, dy, dz, across);
    // In at once (the lens must not pass into the wall), back out eased.
    this.wallBoom = dt > 0 && wall > this.wallBoom ? damp(this.wallBoom, wall, WALLS.out, dt) : wall;
    if (this.wallBoom < 0.999) position.set(focus.x + dx * this.wallBoom, focus.y + dy * this.wallBoom, focus.z + dz * this.wallBoom);
  }

  /**
   * How much of a boom from (x, y, z) out by (dx, dy, dz), `across` metres over the ground, stands clear of the roofs and
   * thorn walls: 1 all of it, else up to `WALLS.gap` short of the first across it. (`place` and `restPose` share it, so
   * a flight landing on the play framing lands exactly.)
   */
  private wallShare(x: number, y: number, z: number, dx: number, dy: number, dz: number, across: number): number {
    const roofs = this.roofs, thorns = this.fenced ? null : this.thorns;
    if ((!roofs && !thorns) || across <= WALLS.least) return 1;
    const steps = Math.ceil(across / WALLS.step);
    for (let i = 1; i <= steps; i++) {
      const f = i / steps, run = across * f;
      if (run < WALLS.near) continue;
      const wx = x + dx * f, wz = z + dz * f, top = Math.max(roofs ? roofs(wx, wz) : -Infinity, thorns ? thorns(wx, wz) : -Infinity);
      if (top > y + dy * f - WALLS.margin) return Math.max(WALLS.least, run - WALLS.gap) / across;
    }
    return 1;
  }

  /** How high a lens at (px, pz) must stand for its sight of (x, y, z) to clear the ground between by `SIGHT.clear`. */
  private sightOver(terrain: (x: number, z: number) => number, x: number, y: number, z: number, px: number, pz: number): number {
    let sight = -Infinity;
    for (const f of SIGHT.at) sight = Math.max(sight, y + (terrain(x + (px - x) * f, z + (pz - z) * f) + SIGHT.clear - y) / f);
    return sight;
  }

  /** The ground point under a screen position (container pixels), on the plane at `height`. False if none. */
  groundAt(pixelX: number, pixelY: number, height: number, out: THREE.Vector3): boolean {
    this.ndc.set(pixelX / this.pixelsWide * 2 - 1, -(pixelY / this.pixelsHigh) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    this.plane.constant = -height;
    if (!this.ray.ray.intersectPlane(this.plane, this.hit)) return false;
    out.copy(this.hit);
    return true;
  }

  /**
   * The ground under a screen position (container pixels): where the view ray first meets the terrain (`ground` gives
   * its height), stepping out from the camera and refining the crossing. A flat plane at one height misses wherever
   * the ground rises or falls in front: a rise six metres off read as the plane fifteen metres beyond it. False if
   * the ray meets no ground within `reach` metres (aimed at the sky).
   */
  pickGround(pixelX: number, pixelY: number, ground: (x: number, z: number) => number, out: THREE.Vector3, reach = 160): boolean {
    this.ndc.set(pixelX / this.pixelsWide * 2 - 1, -(pixelY / this.pixelsHigh) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const { origin, direction } = this.ray.ray;
    let above = 0;
    for (let t = 0.25; t <= reach; t += Math.min(1, 0.25 + t * 0.012)) {
      if (rayBelow(origin, direction, t, ground)) {
        let low = above, high = t;
        for (let i = 0; i < 12; i++) { const mid = (low + high) / 2; if (rayBelow(origin, direction, mid, ground)) high = mid; else low = mid; }
        out.copy(direction).multiplyScalar(high).add(origin);
        out.y = ground(out.x, out.z);
        return true;
      }
      above = t;
    }
    return false;
  }

  /**
   * Does the view ray under a screen position (container pixels) pass through an upright column: within `radius` of the
   * vertical line through (x, z), between heights `bottom` and `top`? (A towering foe the cursor is on: its body, not
   * the ground far behind it.)
   */
  rayThroughUpright(pixelX: number, pixelY: number, x: number, z: number, radius: number, bottom: number, top: number): boolean {
    this.ndc.set(pixelX / this.pixelsWide * 2 - 1, -(pixelY / this.pixelsHigh) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const { origin, direction } = this.ray.ray, flat = direction.x * direction.x + direction.z * direction.z;
    if (flat < 1e-6) return false;
    const t = ((x - origin.x) * direction.x + (z - origin.z) * direction.z) / flat;
    if (t <= 0) return false;
    const px = origin.x + direction.x * t - x, pz = origin.z + direction.z * t - z, py = origin.y + direction.y * t;
    return px * px + pz * pz < radius * radius && py > bottom && py < top;
  }

  /** Project a world point to container pixels; false when behind the camera. */
  toScreen(point: THREE.Vector3, out: THREE.Vector2): boolean {
    this.hit.copy(point).project(this.camera);
    out.set((this.hit.x + 1) / 2 * this.pixelsWide, (1 - this.hit.y) / 2 * this.pixelsHigh);
    return this.hit.z < 1;
  }

  /** Centre of the ground the camera can see well, ahead of the focus: where the light window should sit. */
  viewCenter(out: { x: number; z: number }): void {
    const ahead = 4 + this.distance * 0.45;
    out.x = this.focus.x + this.forwardX * ahead; out.z = this.focus.z + this.forwardZ * ahead;
  }

  dispose(): void {
    this.calm();
    this.observer?.disconnect();
    this.world.removeViewTargetCamera(this.camera);
    this.camera.removeFromParent();
  }
}

/** Whether the point `t` metres along the ray is at or under the ground (no closure per aim pick: this runs every frame). */
function rayBelow(origin: THREE.Vector3, direction: THREE.Vector3, t: number, ground: (x: number, z: number) => number): boolean {
  return origin.y + direction.y * t <= ground(origin.x + direction.x * t, origin.z + direction.z * t);
}
