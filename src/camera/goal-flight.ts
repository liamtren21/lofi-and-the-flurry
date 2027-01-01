import * as THREE from 'three';
import type { NightWorld } from '../game/night-world.js';
import { FlowField } from '../nav/flow-field.js';
import type { Pose } from '../cinematic/shot.js';
import { angleDelta, clamp, easeInOutSine, hypot2, smoothstep } from '../util/math.js';

/**
 * The flight to a new goal: how high over the way it flies (metres: eye height, under the crowns, the gateway's
 * beam and its bunting, over the ferns), how
 * fast (m/s, within `shortest`…`longest` seconds), how long it lingers on the goal, how much faster it rewinds, how
 * far short of the goal it stops, how far ahead it looks along the way, and how much it banks into bends.
 */
const FLIGHT = { height: 1.75, speed: 8, shortest: 2.8, longest: 6, hold: 1.5, rewind: 2.6, stopShort: 5.5, lookAhead: 7, bank: 0.13 } as const;
/**
 * How fast the look may turn on the way out (radians a second): an operator's pan. Swooping past the Keeper's shoulder
 * into a way that turns off the view, it swung at 180°/s, and rewinding past them at 300°/s (Oct 13 2026 shot audit).
 */
const TURN = 1.7;

export interface GoalFlightOptions {
  from?: { x: number; z: number };
  via?: readonly { x: number; z: number }[];
  /** Where the rewind lands when it differs from `eye`/`look` (the settled play lens behind the Keeper). */
  home?: Pose;
  /** Where the rewind sets out from when this flight is used for a direct return from a tour's second stop. */
  returnFrom?: Pose;
}

/**
 * Showing where a new goal is: the camera leaves the Keeper, swoops down and flies through the woods along the way
 * there (the walkable route, between the trees, looking ahead and banking into its bends), slows to look at the goal
 * a moment, then rewinds back along the same way to the settled play lens behind the Keeper, so play carries on
 * without a cut or post-flight drift.
 */
export class GoalFlight {
  /** How long the way out takes along a way `length` metres long. */
  static outFor(length: number): number { return Math.min(FLIGHT.longest, Math.max(FLIGHT.shortest, length / FLIGHT.speed)); }

  readonly duration: number;
  /** Seconds out to the goal, when the rewind starts, and the rewind's length (the hour's tour holds and chains legs). */
  readonly out: number;
  readonly turnBack: number;
  readonly back: number;
  private readonly curve: THREE.CatmullRomCurve3;
  private readonly length: number;
  private readonly startOffset = new THREE.Vector3();
  private readonly startDir = new THREE.Vector3();
  private readonly homeEye = new THREE.Vector3();
  private readonly homeLook = new THREE.Vector3();
  private readonly homeDir = new THREE.Vector3();
  private readonly homeDist: number;
  private readonly returnOffset: THREE.Vector3 | null = null;
  private readonly returnLook: THREE.Vector3 | null = null;
  private readonly goal = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly baseLook = new THREE.Vector3();
  private readonly tangentA = new THREE.Vector3();
  private readonly tangentB = new THREE.Vector3();
  /** Which way the lens looks on the way out (turned no faster than `TURN`), and when it was last posed. */
  private readonly aim = new THREE.Vector3();
  private readonly want = new THREE.Vector3();
  private lastTime = -1;
  /** How near the goal's middle the lens may come (metres). */
  private readonly clear: number;

  /**
   * From the play camera at `eye` looking at `look`, to the goal at (x, z), looked at `height` over the ground; the lens
   * keeps `clear` metres from its middle (a big goal: the Hallow-fire's lens had stopped inside its iron). The way
   * starts at the Keeper, or `from` (the hour's tour flies on from its first goal), and passes `via` (the river's
   * landings: over the water there is no walkable way, so it crosses straight from one to the other).
   */
  constructor(world: NightWorld, eye: THREE.Vector3, look: THREE.Vector3, x: number, z: number, height = 0.9, clear = 0,
    { from, via = [], home, returnFrom }: GoalFlightOptions = {}) {
    this.clear = clear;
    this.homeEye.set(home ? home.x : eye.x, home ? home.y : eye.y, home ? home.z : eye.z);
    this.homeLook.set(home ? home.tx : look.x, home ? home.ty : look.y, home ? home.tz : look.z);
    this.homeDist = Math.max(1, this.homeEye.distanceTo(this.homeLook));
    this.homeDir.copy(this.homeLook).sub(this.homeEye).normalize();
    this.startOffset.copy(eye).sub(this.homeEye);
    this.startDir.copy(look).sub(eye).normalize();
    this.goal.set(x, world.map.ground(x, z) + height, z);
    const points = flightPoints(world, this.homeEye, x, z, clear, from, via);
    if (returnFrom) {
      this.returnOffset = new THREE.Vector3(returnFrom.x, returnFrom.y, returnFrom.z).sub(points[points.length - 1]);
      this.returnLook = new THREE.Vector3(returnFrom.tx, returnFrom.ty, returnFrom.tz);
    }
    this.curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    this.length = this.curve.getLength();
    this.out = GoalFlight.outFor(this.length);
    this.back = Math.max(1.6, this.out / FLIGHT.rewind);
    this.turnBack = this.out + FLIGHT.hold;
    this.duration = this.turnBack + this.back;
  }

  /** The lens `t` seconds in, into `out`. */
  pose(t: number, out: Pose): Pose {
    let u: number, push = 0, fov: number, blur: number, r = 0;
    if (t < this.out) { u = easeInOutSine(t / this.out); fov = 1 + 0.08 * Math.sin(Math.PI * u); blur = 0.75; }
    else if (t < this.turnBack) { u = 1; push = easeInOutSine((t - this.out) / FLIGHT.hold) * 0.9; fov = 1; blur = 1; }
    else {
      // (The hold's push-in eases out as the rewind starts: dropped at once, the lens jumped back almost a metre.)
      r = Math.min(1, (t - this.turnBack) / this.back); u = 1 - easeInOutSine(r); fov = 1 + 0.12 * Math.sin(Math.PI * r); blur = 0.7;
      push = 0.9 * (1 - smoothstep(0, 0.35, r));
    }
    const curve = this.curve, eye = curve.getPointAt(u, this.eye);
    if (t < this.out) eye.addScaledVector(this.startOffset, 1 - smoothstep(0, 0.35, u));
    // Looking ahead along the way; leaving the Keeper first, and onto the goal as it comes near.
    curve.getPointAt(Math.min(1, u + FLIGHT.lookAhead / this.length), this.ahead);
    this.ahead.y -= 0.7;
    if (u >= 1) this.ahead.copy(this.goal);
    const look = this.look;
    if (t < this.turnBack) {
      // Carry the starting look direction with the lens so passing the Keeper's shoulder never whips the view back,
      // and pan round the horizon toward the way ahead and onto the goal.
      this.baseLook.copy(eye).addScaledVector(this.startDir, this.homeDist);
      panBetween(eye, this.baseLook, this.ahead, smoothstep(0.02, 0.32, u), look);
      panBetween(eye, look, this.goal, smoothstep(0.5, 1, u), look);
      this.pushIn(eye, push);
      // Turned toward that no faster than an operator pans.
      const want = this.want.copy(look).sub(eye), reach = want.length();
      want.divideScalar(Math.max(1e-6, reach));
      if (this.lastTime < 0 || t < this.lastTime) this.aim.copy(want);
      else {
        const angle = this.aim.angleTo(want), most = TURN * (t - this.lastTime);
        if (angle > most) {
          this.baseLook.copy(eye).addScaledVector(this.aim, reach);
          panBetween(eye, this.baseLook, look, most / angle, look);
          this.aim.copy(look).sub(eye).normalize();
        } else this.aim.copy(want);
      }
      look.copy(this.aim).multiplyScalar(reach).add(eye);
    } else if (this.returnOffset && this.returnLook) {
      eye.addScaledVector(this.returnOffset, 1 - smoothstep(0, 0.45, r));
      this.baseLook.copy(eye).addScaledVector(this.homeDir, this.homeDist);
      panBetween(eye, this.returnLook, this.baseLook, smoothstep(0.08, 0.92, r), look);
    } else {
      // Rewinding: ease from the goal back onto the settled play sightline `homeLook` at its true boom distance, so
      // `undirect` lands at equilibrium behind the Keeper without pulling away at the end.
      this.pushIn(eye, push);
      this.baseLook.copy(eye).addScaledVector(this.homeDir, this.homeDist);
      panBetween(eye, this.goal, this.baseLook, smoothstep(0.08, 0.92, r), look);
    }
    this.lastTime = t;
    // Banking into the bends: how fast the way turns here.
    curve.getTangentAt(Math.max(0, u - 0.01), this.tangentA); curve.getTangentAt(Math.min(1, u + 0.01), this.tangentB);
    const turn = Math.atan2(this.tangentA.x * this.tangentB.z - this.tangentA.z * this.tangentB.x, this.tangentA.x * this.tangentB.x + this.tangentA.z * this.tangentB.z);
    const bank = Math.max(-FLIGHT.bank, Math.min(FLIGHT.bank, turn / Math.max(0.02, 0.02 * this.length) * 0.8)) * Math.sin(Math.PI * Math.min(1, u * 1.2));
    out.x = eye.x; out.y = eye.y; out.z = eye.z; out.tx = look.x; out.ty = look.y; out.tz = look.z;
    out.fov = fov; out.focus = eye.distanceTo(look); out.blur = blur; out.roll = t < this.out ? bank : 0;
    return out;
  }

  /** Lean the lens `push` metres in toward the goal while it looks at it, never nearer its middle than `clear`. */
  private pushIn(eye: THREE.Vector3, push: number): void {
    if (push <= 0) return;
    const distance = eye.distanceTo(this.goal);
    eye.lerp(this.goal, Math.min(push, Math.max(0, distance - this.clear)) / Math.max(1, distance));
  }
}

/** Pan between two look targets `a` and `b` around `eye` by `s` (0..1) without cutting through `eye` when opposite. */
function panBetween(eye: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, s: number, out: THREE.Vector3): THREE.Vector3 {
  const ax = a.x - eye.x, az = a.z - eye.z, bx = b.x - eye.x, bz = b.z - eye.z;
  const yawA = Math.atan2(ax, az), yaw = yawA + angleDelta(yawA, Math.atan2(bx, bz)) * s;
  const dist = hypot2(ax, az) * (1 - s) + hypot2(bx, bz) * s;
  return out.set(eye.x + Math.sin(yaw) * dist, a.y + (b.y - a.y) * s, eye.z + Math.cos(yaw) * dist);
}

/** Control points for the flight curve from `origin` to `(x, z)` along the walkable way. */
function flightPoints(world: NightWorld, origin: THREE.Vector3, x: number, z: number, clear: number,
  from: { x: number; z: number } | undefined, via: readonly { x: number; z: number }[]): THREE.Vector3[] {
  const map = world.map, keeper = world.keeper, start = from ?? keeper;
  const way: { x: number; z: number }[] = [{ x: start.x, z: start.z }];
  for (const stop of [...via, { x, z }]) {
    const at = way[way.length - 1], leg = route(world, at.x, at.z, stop.x, stop.z);
    way.push(...(leg.length >= 2 ? leg.slice(1) : [stop]));
  }
  let samples = resample(way, 0.5);
  for (let pass = 0; pass < 2; pass++) samples = average(samples, 8);
  const total = (samples.length - 1) * 0.5, short = Math.max(Math.min(FLIGHT.stopShort, total * 0.45), Math.min(clear, total - 2.5));
  const last = Math.max(2, Math.round((total - short) / 0.5));
  const first = firstSample(samples, last, origin, keeper, !!from);
  const along = samples.slice(first, last + 1);
  const heights = along.map(p => map.ground(p.x, p.z));
  const level = heights.map((_, i) => {
    let sum = 0, count = 0;
    for (let k = Math.max(0, i - 6); k <= Math.min(heights.length - 1, i + 6); k++) { sum += Math.max(heights[k], heights[Math.max(0, k - 1)], heights[Math.min(heights.length - 1, k + 1)]); count++; }
    return sum / count + FLIGHT.height;
  });
  const points = [origin.clone()];
  const lead = along[0], dx = lead.x - origin.x, dz = lead.z - origin.z, across = hypot2(dx, dz) || 1;
  const s = clamp(((keeper.x - origin.x) * dx + (keeper.z - origin.z) * dz) / (across * across), 0, 1);
  const miss = hypot2(origin.x + dx * s - keeper.x, origin.z + dz * s - keeper.z);
  const side = !from && s > 0.05 && s < 0.95 && miss < 1.4 ? 1.4 - miss : 0;
  points.push(new THREE.Vector3((origin.x + lead.x) / 2 + dz / across * side, level[0] + (side > 0 ? 0.35 : 0.15), (origin.z + lead.z) / 2 - dx / across * side));
  for (let i = 0; i < along.length; i += 5) points.push(new THREE.Vector3(along[i].x, level[i], along[i].z));
  const end = along.length - 1;
  if (end % 5 !== 0) points.push(new THREE.Vector3(along[end].x, level[end], along[end].z));
  return points;
}

/**
 * Join the route past where the lens already sits, and on side or rear goals keep outside the Keeper's orbit so the
 * return never flies in to `1.5 m` from the Keeper only to back away to `origin` at the end.
 */
function firstSample(samples: readonly { x: number; z: number }[], last: number, origin: THREE.Vector3, keeper: { x: number; z: number }, hasFrom: boolean): number {
  let nearOrigin = 0, bestOrigin = Infinity;
  for (let i = 0; i < last; i++) {
    const d = (samples[i].x - origin.x) ** 2 + (samples[i].z - origin.z) ** 2;
    if (d < bestOrigin) { bestOrigin = d; nearOrigin = i; }
  }
  let first = Math.min(last - 1, Math.max(Math.round(1.5 / 0.5), nearOrigin + (nearOrigin > 0 ? Math.round(2 / 0.5) : 0)));
  if (hasFrom) return first;
  const ox = origin.x - keeper.x, oz = origin.z - keeper.z, boom = hypot2(ox, oz) || 1;
  const keep = Math.min(boom * 0.82, hypot2(samples[last].x - keeper.x, samples[last].z - keeper.z) * 0.55);
  while (first < last - 1) {
    const sx = samples[first].x - keeper.x, sz = samples[first].z - keeper.z;
    if ((sx * ox + sz * oz) / boom < -1 || hypot2(sx, sz) >= keep) break;
    first++;
  }
  return first;
}

/** The walkable way from (fromX, fromZ) to (x, z) on the crew's grid: downhill on a field built from the goal. */
function route(world: NightWorld, fromX: number, fromZ: number, x: number, z: number): { x: number; z: number }[] {
  const grid = world.grid, field = new FlowField(grid);
  field.buildFrom(x, z);
  let cell = grid.nearestOpen(fromX, fromZ);
  if (cell < 0 || !Number.isFinite(field.settle(cell))) return [];
  const way = [{ x: fromX, z: fromZ }];
  for (let step = 0; step < 600 && cell >= 0; step++) {
    way.push({ x: grid.centerX(cell), z: grid.centerZ(cell) });
    cell = field.downhill(cell);
  }
  way.push({ x, z });
  return way;
}

/** Points every `step` metres along a polyline. */
function resample(points: readonly { x: number; z: number }[], step: number): { x: number; z: number }[] {
  const out = [{ x: points[0].x, z: points[0].z }];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = hypot2(b.x - a.x, b.z - a.z);
    let at = step - carry;
    while (at <= length) { out.push({ x: a.x + (b.x - a.x) * at / length, z: a.z + (b.z - a.z) * at / length }); at += step; }
    carry = length - (at - step);
  }
  const last = points[points.length - 1];
  if (hypot2(out[out.length - 1].x - last.x, out[out.length - 1].z - last.z) > step * 0.3) out.push({ x: last.x, z: last.z });
  return out;
}

/** A moving average `reach` samples either side (the ends stay where they are). */
function average(points: readonly { x: number; z: number }[], reach: number): { x: number; z: number }[] {
  return points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return p;
    const span = Math.min(reach, i, points.length - 1 - i);
    let x = 0, z = 0;
    for (let k = i - span; k <= i + span; k++) { x += points[k].x; z += points[k].z; }
    return { x: x / (span * 2 + 1), z: z / (span * 2 + 1) };
  });
}
