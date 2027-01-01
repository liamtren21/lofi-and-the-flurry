import * as THREE from 'three';
import type { Pose } from '../cinematic/shot.js';
import type { ForestMap } from '../world/forest-map.js';
import { angleDelta, clamp, easeInOut, lerp } from '../util/math.js';

/**
 * The lens for a keepsake held up high (seconds, metres, radians): it swings round in front of the Keeper as they crouch
 * (`swing`), arriving as the treasure goes up; holds a low three-quarter view looking up at it, pushing in slowly and
 * drifting a little round (from `from` to `to`); and swings back to exactly where the player's camera was (`back`).
 */
const ITEM_SHOT = {
  length: 3.25, swing: 0.6, back: 0.62,
  /** Round from straight in front of the Keeper (positive: toward their left, the crew behind at their right). */
  sides: [0.42, -0.42, 0.85, -0.85, 0],
  drift: -0.1,
  /** Metres off, the eye's height above the Keeper's ground and the height looked at, as the hold starts and as it ends. */
  from: { distance: 3.25, eye: 0.6, look: 1.15 },
  to: { distance: 2.8, eye: 0.72, look: 1.32 },
  /** How much wider the swing goes round than a straight blend, so it never cuts through the crew. */
  bulge: 0.6,
  fov: 0.9, roll: -0.025,
  /** The lens never comes nearer the ground under it than this. */
  clear: 0.35,
} as const;

/** A lens about the Keeper: where it stands round them (angle as the follow camera's yaw, distance across) and what it looks at. */
interface Polar { angle: number; distance: number; eye: number; lookX: number; lookY: number; lookZ: number; fov: number; roll: number }


/** The item get's camera move, set off from wherever the lens is (see ITEM_SHOT). */
export class ItemGetShot {
  readonly duration = ITEM_SHOT.length;
  private readonly start: Polar;
  private readonly side: number;
  private readonly mid: Polar = { angle: 0, distance: 0, eye: 0, lookX: 0, lookY: 0, lookZ: 0, fov: 1, roll: 0 };
  private readonly end: Polar = { angle: 0, distance: 0, eye: 0, lookX: 0, lookY: 0, lookZ: 0, fov: 1, roll: 0 };
  private readonly now: Polar = { angle: 0, distance: 0, eye: 0, lookX: 0, lookY: 0, lookZ: 0, fov: 1, roll: 0 };

  constructor(private readonly map: ForestMap, camera: THREE.PerspectiveCamera, private readonly x: number, private readonly z: number, private readonly heading: number) {
    const ground = map.ground(x, z), position = camera.position;
    // It sets out from exactly what the play camera shows (its look point at the Keeper's distance).
    const reach = Math.hypot(position.x - x, position.y - ground - 0.45, position.z - z);
    const look = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(reach).add(position);
    this.start = { angle: Math.atan2(position.x - x, position.z - z), distance: Math.hypot(position.x - x, position.z - z), eye: position.y,
      lookX: look.x, lookY: look.y, lookZ: look.z, fov: 1, roll: 0 };
    this.side = this.clearSide(ground);
  }

  /** The first side round the Keeper with nothing standing between them and the lens (a trunk, a house, a stone). */
  private clearSide(ground: number): number {
    const { map, x, z, heading } = this;
    for (const side of ITEM_SHOT.sides) {
      const angle = heading + side, sx = Math.sin(angle), sz = Math.cos(angle);
      let clear = true;
      for (let k = 1; k <= 8 && clear; k++) {
        const d = 0.5 + (ITEM_SHOT.from.distance + 0.3 - 0.5) * k / 8;
        if (!map.isClear(x + sx * d, z + sz * d, 0.3)) clear = false;
      }
      // (And not looking up from a hollow at a bank in front of the lens.)
      if (clear && map.ground(x + sx * ITEM_SHOT.from.distance, z + sz * ITEM_SHOT.from.distance) > ground + 0.6) clear = false;
      if (clear) return side;
    }
    return ITEM_SHOT.sides[0];
  }

  /** The held view at `u` (0 as the hold starts, 1 as it ends). */
  private hold(u: number, out: Polar): Polar {
    const { map, x, z } = this, ground = map.ground(x, z), from = ITEM_SHOT.from, to = ITEM_SHOT.to, k = Math.sin(clamp(u, 0, 1) * Math.PI / 2);
    out.angle = this.heading + this.side + ITEM_SHOT.drift * Math.sign(this.side || 1) * k;
    out.distance = lerp(from.distance, to.distance, k);
    out.eye = ground + lerp(from.eye, to.eye, k);
    out.lookX = x; out.lookZ = z; out.lookY = ground + lerp(from.look, to.look, k);
    out.fov = ITEM_SHOT.fov; out.roll = ITEM_SHOT.roll * k;
    return out;
  }

  /** Blend two views round the Keeper (the shorter way round, swinging a little wide in the middle). */
  private blend(a: Polar, b: Polar, t: number, out: Polar): Polar {
    const e = easeInOut(t), wide = Math.sin(e * Math.PI) * ITEM_SHOT.bulge * Math.min(1, Math.abs(angleDelta(a.angle, b.angle)));
    out.angle = a.angle + angleDelta(a.angle, b.angle) * e;
    out.distance = lerp(a.distance, b.distance, e) + wide;
    out.eye = lerp(a.eye, b.eye, e) + wide * 0.35;
    out.lookX = lerp(a.lookX, b.lookX, e); out.lookY = lerp(a.lookY, b.lookY, e); out.lookZ = lerp(a.lookZ, b.lookZ, e);
    out.fov = lerp(a.fov, b.fov, e); out.roll = lerp(a.roll, b.roll, e);
    return out;
  }

  /** The lens `t` seconds in. */
  pose(t: number, out: Pose): Pose {
    const s = ITEM_SHOT, holdEnd = s.length - s.back;
    let view: Polar;
    if (t < s.swing) view = this.blend(this.start, this.hold(0, this.mid), t / s.swing, this.now);
    else if (t < holdEnd) view = this.hold((t - s.swing) / (holdEnd - s.swing), this.now);
    else view = this.blend(this.hold(1, this.end), this.start, (t - holdEnd) / s.back, this.now);
    // (Never inside a trunk or a wall on the way round: drawn in toward the Keeper until clear.)
    let distance = view.distance;
    for (let k = 0; k < 6 && distance > 1.4 && !this.map.isClear(this.x + Math.sin(view.angle) * distance, this.z + Math.cos(view.angle) * distance, 0.35); k++) distance -= 0.25;
    const px = this.x + Math.sin(view.angle) * distance, pz = this.z + Math.cos(view.angle) * distance;
    out.x = px; out.z = pz; out.y = Math.max(view.eye, this.map.ground(px, pz) + s.clear);
    out.tx = view.lookX; out.ty = view.lookY; out.tz = view.lookZ;
    out.fov = view.fov; out.roll = view.roll; out.focus = null; out.blur = 1;
    return out;
  }
}
