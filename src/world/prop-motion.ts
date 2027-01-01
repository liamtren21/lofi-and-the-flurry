import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { reducedMotion } from '../util/motion.js';

/**
 * Small motion for the props, done in the vertex shader from the clock and the wind: a crow's glances and pecks, a
 * scrap of cloth in the draught, a weathervane finding the wind. Moving parts are built into the props' kits like any
 * other part but tagged with a `Rig`; the kit collects them apart from the still ones, and `PropsView` draws all of
 * them in one extra mesh whose material runs `propMotion`. Every rig is time driven (no CPU per frame, no state), and
 * `night.wind` / `night.windDirection` (the gusts) lean and shake whatever hangs outdoors.
 */

/** What moves a part: it hangs and sways, rocks on a hinge, turns with the wind, or is a piece of a perched crow. */
const RIG = { sway: 1, hinge: 2, vane: 3, crow: 4 } as const;
/** The pieces of a crow that move differently. */
export const CROW_PART = { body: 0, head: 1, tail: 2, legs: 3 } as const;

/** Tuning, all in radians unless noted. Everything is scaled down by half for people who ask for reduced motion. */
const MOTION = {
  /** How far a hanging thing leans downwind at full gust, in units of its own swing amplitude. */
  swayLean: 3.2,
  /** The weathervane: how far it wanders about its rest heading in a calm night. */
  vaneWander: 0.9,
  /** A crow's glance (either way), peck (pitch down), tail flick, and the turn it hops through between two stances. */
  crowGlance: 0.85, crowPeck: 0.85, crowFlick: 0.5, crowTurn: 0.6,
} as const;

/** Where each piece of a crow turns, in the crow's own frame (x across, y up, z the way it faces) with its feet at the origin. */
const CROW_PIVOT = [[0, 0.07, 0], [0, 0.115, 0.05], [0, 0.05, -0.1], [0, 0.01, 0.01]] as const;

/** One moving part's rig; the pivot is a world-space point (build it with `point`). */
export interface Rig {
  kind: number;
  /** The point the part hangs from or turns about. */
  pivot: THREE.Vector3;
  /** A number per object (any value): the same for all its parts, so they move together. */
  phase: number;
  amp: number;
  /** Radians: the axis or rest heading (see each constructor). */
  heading: number;
  extra: number;
  /** Which piece of a crow (`CROW_PART`); 0 for everything else. */
  part: number;
}

/** Hangs from `pivot` and swings in the breeze, leaning and shivering in a gust. `flutter` (0..1) twists cloth about the vertical. */
export const sway = (pivot: THREE.Vector3, phase: number, amp = 0.06, flutter = 0): Rig => ({ kind: RIG.sway, pivot, phase, amp, heading: 0, extra: flutter, part: 0 });
/** Rocks about a horizontal axis through `pivot` along the local x of a frame turned by `axisYaw`; `exposed` (0..1) is how much the wind pushes it. */
export const hinge = (pivot: THREE.Vector3, axisYaw: number, phase: number, amp = 0.05, exposed = 1): Rig => ({ kind: RIG.hinge, pivot, phase, amp, heading: axisYaw, extra: exposed, part: 0 });
/** Turns about the vertical through `pivot`; `heading` is where its tip points at rest. */
export const vane = (pivot: THREE.Vector3, heading: number, phase: number, wander = MOTION.vaneWander): Rig => ({ kind: RIG.vane, pivot, phase, amp: wander, heading, extra: 0, part: 0 });
const UP = new THREE.Vector3(0, 1, 0);
/** A piece of a perched crow (`CROW_PART`): `feet` is where it stands (world), `yaw` the way it faces. */
export const crowPart = (part: number, feet: THREE.Vector3, yaw: number, phase: number): Rig =>
  ({ kind: RIG.crow, pivot: new THREE.Vector3(...CROW_PIVOT[part]).applyAxisAngle(UP, yaw).add(feet), phase, amp: 1, heading: yaw, extra: 0, part });

/**
 * Write a rig into every vertex of `geometry`, as two vec4s: `propRig` (the pivot, then the kind with a crow's part as
 * eighths: exact in a float) and `propDrive` (phase 0..1, amplitude, heading, extra). Two attributes, not three: a draw
 * has eight vertex buffers to spend, and this mesh already uses five.
 */
export function attachRig(geometry: THREE.BufferGeometry, rig: Rig): void {
  const count = geometry.getAttribute('position').count, phase = ((rig.phase % 1) + 1) % 1;
  const pivots = new Float32Array(count * 4), drive = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pivots[i * 4] = rig.pivot.x; pivots[i * 4 + 1] = rig.pivot.y; pivots[i * 4 + 2] = rig.pivot.z; pivots[i * 4 + 3] = rig.kind + rig.part / 8;
    drive[i * 4] = phase; drive[i * 4 + 1] = rig.amp; drive[i * 4 + 2] = rig.heading; drive[i * 4 + 3] = rig.extra;
  }
  geometry.setAttribute('propRig', new THREE.BufferAttribute(pivots, 4));
  geometry.setAttribute('propDrive', new THREE.BufferAttribute(drive, 4));
}

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** Rotate `v` about the unit `axis` by `angle` (Rodrigues). */
export function rotateAbout(v: V3, axis: V3, angle: F): V3 {
  const c = TSL.cos(angle), s = TSL.sin(angle);
  return v.mul(c).add(TSL.cross(axis, v).mul(s)).add(axis.mul(TSL.dot(axis, v).mul(TSL.float(1).sub(c)))) as V3;
}

/** Rotate `v` about the vertical (+y) by `angle`, the way a frame turned by that yaw does. */
function turnAbout(v: V3, angle: F): V3 {
  const c = TSL.cos(angle), s = TSL.sin(angle);
  return TSL.vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
}

/**
 * The two horizontal axes a hanging thing swings about in the wind: swinging about `along` carries its foot downwind,
 * about `across` carries it sideways. (Both are unit length while the wind direction is.)
 */
export function windAxes(night: NightRender): { along: V3; across: V3 } {
  const x = night.windDirection.x, z = night.windDirection.y;
  return { along: TSL.vec3(z.negate(), 0, x), across: TSL.vec3(x.negate(), 0, z.negate()) };
}

/** 1 where `value` is the whole number `k`, else 0. */
const is = (value: F, k: number): F => TSL.float(1).sub(value.sub(k).abs().min(1)) as F;
/** One lobe of a sine (0 up to 1 and back to 0) over [start, start + length] seconds of `time`, else 0. */
const pulse = (time: F, start: F | number, length: F | number): F => TSL.sin(time.sub(start).div(length).clamp(0, 1).mul(Math.PI)) as F;

/**
 * The position node for the moving props: reads `propRig` (pivot xyz, kind and crow part) and `propDrive` (phase
 * 0..1, amplitude, heading, extra) per vertex, moves the vertex and turns its normal with it.
 */
export function propMotion(night: NightRender): V3 {
  const rig = TSL.attribute<'vec4'>('propRig', 'vec4'), drive = TSL.attribute<'vec4'>('propDrive', 'vec4');
  const time = night.time as F, wind = night.wind as F, toward = night.windDirection;
  const gain = reducedMotion ? 0.5 : 1;
  const { along, across } = windAxes(night);
  return TSL.Fn(() => {
    const kind = rig.w.floor(), part = rig.w.fract().mul(8), pivot = rig.xyz;
    const isSway = is(kind, RIG.sway), isHinge = is(kind, RIG.hinge), isVane = is(kind, RIG.vane), isCrow = is(kind, RIG.crow);
    const seed = drive.x, phase = seed.mul(Math.PI * 2), amp = drive.y.mul(gain), heading = drive.z, extra = drive.w;
    // A quick shiver that only exists while the wind blows.
    const shiver = TSL.sin(time.mul(8.3).add(phase.mul(5.1))).mul(0.6).add(TSL.sin(time.mul(13.7).add(phase.mul(2.9))).mul(0.4));
    const gust = wind.mul(shiver);

    // Hanging things: swing in the breeze, lean downwind as the wind rises; cloth twists a little as well.
    const slow = TSL.sin(time.mul(1.9).add(phase)).mul(0.6).add(TSL.sin(time.mul(1.13).add(phase.mul(2.7)).add(1.1)).mul(0.4));
    const side = TSL.sin(time.mul(1.5).add(phase.mul(1.9)).add(2.3)).mul(0.5).add(TSL.sin(time.mul(0.83).add(phase.mul(3.1))).mul(0.5));
    const swayAlong = amp.mul(slow.mul(0.6).add(wind.mul(MOTION.swayLean)).add(gust.mul(extra.mul(1.1).add(0.25))));
    const swayAcross = amp.mul(side.mul(0.45).add(gust.mul(0.3)));
    const swayTwist = extra.mul(amp).mul(TSL.sin(time.mul(2.2).add(phase)).mul(0.9).add(gust.mul(2)));

    // Hinged things (a bell, a sign): rock about their own horizontal axis, pushed by whatever wind crosses it.
    const hingeAxis = TSL.vec3(TSL.cos(heading), 0, TSL.sin(heading).negate());
    const push = toward.x.mul(TSL.sin(heading)).add(toward.y.mul(TSL.cos(heading)));
    const rock = TSL.sin(time.mul(1.6).add(phase)).mul(0.6).add(TSL.sin(time.mul(2.7).add(phase.mul(1.9))).mul(0.4));
    const hingeAngle = amp.mul(rock.add(gust.mul(extra.mul(0.5)))).sub(amp.mul(push).mul(wind).mul(3).mul(extra));

    // The weathervane wanders about its rest heading, then swings to point into the wind as a gust comes on (the
    // direction only changes while the wind is still, so the turn is smooth).
    const calm = heading.add(amp.mul(TSL.sin(time.mul(0.37).add(phase)).mul(0.7).add(TSL.sin(time.mul(0.91).add(phase.mul(2.3))).mul(0.3))));
    const blow = TSL.atan(toward.x.negate(), toward.y.negate());
    const off = blow.sub(calm);
    const pull = TSL.smoothstep(0.08, 0.5, wind);
    const vaneTurn = calm.add(TSL.atan(TSL.sin(off), TSL.cos(off)).mul(pull)).add(TSL.sin(time.mul(9).add(phase.mul(3))).mul(wind).mul(0.07)).sub(heading);

    // A perched crow, on its own clock: it glances about, now and then dips to peck twice, flicks its tail, ruffles up
    // with a shiver, and every so often hops round on its feet to face another way (and later hops back).
    const isBody = is(part, CROW_PART.body), isHead = is(part, CROW_PART.head), isTail = is(part, CROW_PART.tail), isLegs = is(part, CROW_PART.legs);
    const t = time.add(seed.mul(97));
    const lookEvery = TSL.fract(seed.mul(7.7)).mul(1.6).add(2.1);
    const looks = t.div(lookEvery), look = looks.floor();
    const aim = (slot: F): F => TSL.hash(slot.add(100).add(seed.mul(13))).sub(0.5).mul(2 * MOTION.crowGlance) as F;
    const glance = TSL.mix(aim(look.sub(1)), aim(look), TSL.smoothstep(0, 0.12, looks.sub(look)));
    const peckEvery = TSL.fract(seed.mul(3.3)).mul(4.5).add(7.5);
    const peckAt = TSL.fract(t.div(peckEvery)).mul(peckEvery);
    const peck = pulse(peckAt, 1, 0.22).add(pulse(peckAt, 1.34, 0.22)).min(1).mul(MOTION.crowPeck);
    const flickEvery = TSL.fract(seed.mul(5.9)).mul(5).add(9.5);
    const flickAt = TSL.fract(t.div(flickEvery).add(0.2)).mul(flickEvery);
    const flick = pulse(flickAt, 0.5, 0.35).mul(MOTION.crowFlick).add(wind.mul(0.18).mul(TSL.sin(time.mul(5).add(phase)).mul(0.5).add(0.5)));
    const ruffleEvery = TSL.fract(seed.mul(4.1)).mul(8).add(15);
    const ruffleAt = TSL.fract(t.div(ruffleEvery).add(0.55)).mul(ruffleEvery);
    const ruffle = pulse(ruffleAt, 0, 0.8);
    const puff = ruffle.mul(0.13).add(wind.mul(0.06).mul(TSL.sin(time.mul(7).add(phase.mul(1.5))).mul(0.5).add(0.5))).add(TSL.sin(time.mul(2.3).add(phase)).mul(0.012)).add(1);
    const stanceEvery = TSL.fract(seed.mul(2.9)).mul(10).add(21);
    const stanceAt = TSL.fract(t.div(stanceEvery));
    const stance = TSL.smoothstep(0.3, 0.32, stanceAt).sub(TSL.smoothstep(0.72, 0.74, stanceAt));
    const turnOver = TSL.select(TSL.fract(seed.mul(3.7)).greaterThan(0.5), 1, -1).mul(TSL.fract(seed.mul(11.3)).mul(0.35).add(0.45).mul(MOTION.crowTurn / 0.6));
    const stanceSeconds = stanceAt.mul(stanceEvery);
    const hop = pulse(stanceSeconds, stanceEvery.mul(0.3), stanceEvery.mul(0.02)).add(pulse(stanceSeconds, stanceEvery.mul(0.72), stanceEvery.mul(0.02))).mul(0.035);
    const shake = TSL.sin(ruffleAt.mul(58)).mul(ruffle).mul(0.05);
    const crowX = TSL.vec3(TSL.cos(heading), 0, TSL.sin(heading).negate());
    // Where the bird stands: back from this piece's pivot by its place in the crow's frame.
    const place = (index: number, mask: F): V3 => TSL.vec3(...CROW_PIVOT[index]).mul(mask) as V3;
    const root = pivot.sub(turnAbout(place(0, isBody).add(place(1, isHead)).add(place(2, isTail)).add(place(3, isLegs)) as V3, heading)) as V3;

    const axisA = along.mul(isSway).add(hingeAxis.mul(isHinge)).add(crowX.mul(isCrow)) as V3;
    const angleA = isSway.mul(swayAlong).add(isHinge.mul(hingeAngle)).add(isCrow.mul(isHead.mul(peck).add(isTail.mul(flick)))) as F;
    const angleB = isSway.mul(swayAcross) as F;
    const spin = isSway.mul(swayTwist).add(isVane.mul(vaneTurn)).add(isCrow.mul(isHead).mul(glance).mul(gain)) as F;
    const fat = isCrow.mul(isBody).mul(puff.sub(1)).add(1);
    const whole = isCrow.mul(stance.mul(turnOver).mul(gain).add(shake)) as F;
    const lift = isCrow.mul(hop).mul(gain);

    // Turn the vertex and its normal the same way: swing, then sideways, then about the vertical, then (for a crow) the whole bird.
    let offset = TSL.positionLocal.sub(pivot).mul(fat) as V3, normal = TSL.normalLocal as V3;
    offset = rotateAbout(offset, axisA, angleA); normal = rotateAbout(normal, axisA, angleA);
    offset = rotateAbout(offset, across, angleB); normal = rotateAbout(normal, across, angleB);
    offset = turnAbout(offset, spin); normal = turnAbout(normal, spin);
    const about = pivot.add(offset).sub(root);
    TSL.normalLocal.assign(turnAbout(normal, whole));
    return root.add(turnAbout(about, whole)).add(TSL.vec3(0, lift, 0));
  })() as V3;
}
