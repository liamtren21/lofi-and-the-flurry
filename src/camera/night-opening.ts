import * as THREE from 'three';
import type { Pose } from '../cinematic/shot.js';
import { easeInOutSine, smoothstep } from '../util/math.js';

/** How long the rise takes (s), and how far over Old Jack's crown it passes (m). */
const OPENING = { seconds: 3.2, clear: 4.4 } as const;

/**
 * The start of an hour: the lens leaves wherever it was (the title's low view up at Old Jack's face, the dawn) and
 * comes to rest behind the Keeper at the forest gate, where the follow camera takes over without a cut. The gate is on
 * the far side of Old Jack from the title's view, so a straight glide flew through him (Oct 6 2026, Ricardo): when the
 * way passes near him, it rises over his crown instead, the look tipping from his face over his stem onto the Keeper.
 * The end follows the Keeper, so walking off at once still lands where the follow camera is.
 */
export class NightOpening {
  readonly duration = OPENING.seconds;
  /** Seconds into it. */
  time = 0;
  private readonly points: THREE.Vector3[];
  private readonly curve: THREE.CatmullRomCurve3;
  private readonly startLook = new THREE.Vector3();
  private readonly endLook = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  /**
   * From the lens at `eye` looking at `look`, to `rest` (the follow camera's place at rest behind the Keeper, as an
   * offset from its focus on them) looking at `focus + restLook`, over Old Jack (centre x, z; `top` his crown's height;
   * `radius` his girth), the Keeper's focus at `focus` now.
   */
  constructor(eye: THREE.Vector3, look: THREE.Vector3, private readonly rest: THREE.Vector3, private readonly restLook: THREE.Vector3, focus: THREE.Vector3, jack: { x: number; z: number; top: number; radius: number }) {
    this.startLook.copy(look);
    const end = focus.clone().add(rest);
    // Where the straight way passes nearest him (across the ground): through him, the lens goes over his crown there.
    const dx = end.x - eye.x, dz = end.z - eye.z, span = dx * dx + dz * dz;
    const s = span > 1e-6 ? Math.min(1, Math.max(0, ((jack.x - eye.x) * dx + (jack.z - eye.z) * dz) / span)) : 0.5;
    const nearX = eye.x + dx * s, nearZ = eye.z + dz * s, miss = Math.hypot(jack.x - nearX, jack.z - nearZ);
    const lift = miss < jack.radius + 1.6 ? Math.max(0, jack.top + OPENING.clear - (eye.y + (end.y - eye.y) * s)) : 0.8;
    const crest = new THREE.Vector3(nearX, eye.y + (end.y - eye.y) * s + lift, nearZ);
    this.points = [eye.clone(), crest, end];
    this.curve = new THREE.CatmullRomCurve3(this.points, false, 'centripetal');
  }

  get done(): boolean { return this.time >= this.duration; }

  /** The lens `dt` seconds on, the Keeper's focus now at `focus`, into `out`. */
  step(dt: number, focus: THREE.Vector3, out: Pose): Pose {
    this.time = Math.min(this.duration, this.time + dt);
    const u = easeInOutSine(this.time / this.duration);
    // (The end rides with the Keeper; the curve reads its points as it goes.)
    this.points[2].copy(focus).add(this.rest);
    const eye = this.curve.getPoint(u, this.eye);
    // Still on what it looked at as it sets off, then over onto the Keeper's play sightline, early enough that his
    // crown passes under the frame: looking down at it as it went over, the hour's card sat on a blurred orange dome.
    this.endLook.copy(focus).add(this.restLook);
    const look = this.look.copy(this.startLook).lerp(this.endLook, smoothstep(0.04, 0.42, u));
    out.x = eye.x; out.y = eye.y; out.z = eye.z; out.tx = look.x; out.ty = look.y; out.tz = look.z;
    out.fov = 1; out.focus = eye.distanceTo(look); out.blur = 1; out.roll = 0;
    return out;
  }
}
