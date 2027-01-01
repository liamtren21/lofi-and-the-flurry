import { clamp, easeInOut, lerp } from '../util/math.js';

/**
 * Where the lens is and what it looks at, for one frame of a scripted shot. `fov` scales the play camera's field
 * of view (below 1 is a longer lens), `focus` is the sharp distance for the depth of field (defaults to the target),
 * `blur` how shallow the depth of field is (1 is the play look), and `roll` tilts the horizon in radians.
 */
export interface Pose {
  x: number; y: number; z: number;
  tx: number; ty: number; tz: number;
  fov: number;
  focus: number | null;
  blur: number;
  roll: number;
}

export type Vec = readonly [number, number, number];

export const pose = (eye: Vec, target: Vec, fov = 1, extra: Partial<Pick<Pose, 'focus' | 'blur' | 'roll'>> = {}): Pose =>
  ({ x: eye[0], y: eye[1], z: eye[2], tx: target[0], ty: target[1], tz: target[2], fov, focus: extra.focus ?? null, blur: extra.blur ?? 1, roll: extra.roll ?? 0 });

/** Sets a pose's lens to a plain one: this field of view and roll, full blur, no rack focus (eye and target are set by the caller). */
export function lens(out: Pose, fov: number, roll = 0): void {
  out.fov = fov; out.blur = 1; out.roll = roll; out.focus = null;
}

export function copyPose(out: Pose, from: Pose): Pose {
  out.x = from.x; out.y = from.y; out.z = from.z; out.tx = from.tx; out.ty = from.ty; out.tz = from.tz;
  out.fov = from.fov; out.focus = from.focus; out.blur = from.blur; out.roll = from.roll;
  return out;
}

export function mixPose(out: Pose, a: Pose, b: Pose, t: number): Pose {
  out.x = lerp(a.x, b.x, t); out.y = lerp(a.y, b.y, t); out.z = lerp(a.z, b.z, t);
  out.tx = lerp(a.tx, b.tx, t); out.ty = lerp(a.ty, b.ty, t); out.tz = lerp(a.tz, b.tz, t);
  out.fov = lerp(a.fov, b.fov, t); out.blur = lerp(a.blur, b.blur, t); out.roll = lerp(a.roll, b.roll, t);
  out.focus = a.focus === null || b.focus === null ? (t < 0.5 ? a.focus : b.focus) : lerp(a.focus, b.focus, t);
  return out;
}

// (The eases live in util/math; the shots' scripts take them from here.)
export { easeBack, easeInOut, easeOut } from '../util/math.js';

/** Centripetal-free uniform Catmull-Rom through points; `t` 0..1 over the whole path. */
function spline(points: readonly Vec[], t: number, out: [number, number, number]): [number, number, number] {
  const count = points.length;
  if (count === 1) { out[0] = points[0][0]; out[1] = points[0][1]; out[2] = points[0][2]; return out; }
  const scaled = clamp(t, 0, 1) * (count - 1), index = Math.min(count - 2, Math.floor(scaled)), u = scaled - index;
  const p0 = points[Math.max(0, index - 1)], p1 = points[index], p2 = points[index + 1], p3 = points[Math.min(count - 1, index + 2)];
  const u2 = u * u, u3 = u2 * u;
  for (let axis = 0; axis < 3; axis++) {
    out[axis] = 0.5 * ((2 * p1[axis]) + (-p0[axis] + p2[axis]) * u + (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * u2
      + (-p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis]) * u3);
  }
  return out;
}

/** A shot: fills `out` for progress `u` (0..1, already eased by the shot) and seconds into it. */
export type Shot = (out: Pose, u: number, seconds: number) => void;

/** The lens glides along `eye` points while the look slides along `look` points. */
export function track(eye: readonly Vec[], look: readonly Vec[], fov: [number, number] = [1, 1], ease: (t: number) => number = easeInOut,
  extra: Partial<Pick<Pose, 'blur' | 'roll'>> & { focus?: [number, number] } = {}): Shot {
  const a: [number, number, number] = [0, 0, 0], b: [number, number, number] = [0, 0, 0];
  return (out, u) => {
    const t = ease(u);
    spline(eye, t, a); spline(look, t, b);
    out.x = a[0]; out.y = a[1]; out.z = a[2]; out.tx = b[0]; out.ty = b[1]; out.tz = b[2];
    out.fov = lerp(fov[0], fov[1], t); out.blur = extra.blur ?? 1; out.roll = extra.roll ?? 0;
    out.focus = extra.focus ? lerp(extra.focus[0], extra.focus[1], t) : null;
  };
}

/** A hand-held breath on top of any shot: a slow drift of the look point, in metres. */
export function breathe(shot: Shot, amount = 0.06, rate = 0.35): Shot {
  return (out, u, seconds) => {
    shot(out, u, seconds);
    const t = seconds * rate * Math.PI * 2;
    out.tx += Math.sin(t * 0.83 + 1.3) * amount; out.ty += Math.sin(t * 1.21) * amount * 0.6; out.tz += Math.sin(t * 0.67 + 2.1) * amount;
    out.roll += Math.sin(t * 0.51 + 0.4) * amount * 0.05;
  };
}

/**
 * A camera operator's hand on a shot that follows something fast (Oct 13 2026, the shot audit: lenses whose look rode
 * a flying thief or a running spider whipped round at 200-350 degrees a second as it passed near). The look point
 * eases after the shot's own (`rate` per second, critically damped) and the lens turns no faster than `most` radians a
 * second; it starts exactly on the shot's first framing.
 */
export function steadied(shot: Shot, rate = 5, most = 2.2): Shot {
  const look = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }, aim = { x: 0, y: 0, z: 1 };
  let last = -1;
  const aimAt = (out: Pose, x: number, y: number, z: number): number => {
    const dx = x - out.x, dy = y - out.y, dz = z - out.z, reach = Math.hypot(dx, dy, dz) || 1;
    aim.x = dx / reach; aim.y = dy / reach; aim.z = dz / reach;
    return reach;
  };
  return (out, u, seconds) => {
    shot(out, u, seconds);
    if (last < 0 || seconds < last) {
      Object.assign(look, { x: out.tx, y: out.ty, z: out.tz, vx: 0, vy: 0, vz: 0 });
      aimAt(out, out.tx, out.ty, out.tz);
      last = seconds;
      return;
    }
    const dt = Math.min(0.1, seconds - last);
    last = seconds;
    if (dt > 0) {
      for (const axis of ['x', 'y', 'z'] as const) {
        const v = axis === 'x' ? 'vx' : axis === 'y' ? 'vy' : 'vz', target = axis === 'x' ? out.tx : axis === 'y' ? out.ty : out.tz;
        const offset = look[axis] - target, decay = Math.exp(-rate * dt), step = (look[v] + rate * offset) * dt;
        look[axis] = target + (offset + step) * decay; look[v] = (look[v] - rate * step) * decay;
      }
    }
    // (No faster than `most` a second, measured on the lens's own direction: the lens travelling past a near subject turns
    // it too. Limiting only how fast the look point moved let a chase whip round its thief at 240°/s: Oct 13 2026.)
    const px = aim.x, py = aim.y, pz = aim.z, reach = aimAt(out, look.x, look.y, look.z);
    const turn = Math.acos(Math.max(-1, Math.min(1, px * aim.x + py * aim.y + pz * aim.z))), limit = most * Math.max(0, dt);
    if (turn > limit) {
      const k = limit / turn, x = px + (aim.x - px) * k, y = py + (aim.y - py) * k, z = pz + (aim.z - pz) * k, length = Math.hypot(x, y, z) || 1;
      aim.x = x / length; aim.y = y / length; aim.z = z / length;
    }
    out.tx = out.x + aim.x * reach; out.ty = out.y + aim.y * reach; out.tz = out.z + aim.z * reach;
  };
}
