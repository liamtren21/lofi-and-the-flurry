import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { reducedMotion } from '../util/motion.js';
import { rotateAbout, windAxes } from './prop-motion.js';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/**
 * Lanterns hanging from their iron hooks sway: a slow pendulum in the breeze, leaning downwind and shuddering as a
 * gust blows. The cage, the glass and the flame all swing about the hook in the vertex shader from the clock and the
 * wind, one instance attribute (`lanternHook`: the hook in world space, then a phase) is all each needs. The halo
 * (placed on the CPU) uses the same numbers through `swingAngles`, so keep the two in step.
 */
const SWING = {
  /** Radians: the calm pendulum, the lean at full wind, and the quick shudder in a gust. */
  calm: 0.05, lean: 0.2, shudder: 0.05,
} as const;
const GAIN = reducedMotion ? 0.5 : 1;

/** A hook's phase from its lantern's id, spread so no two lanterns swing together. */
export const hookPhase = (id: number): number => id * 2.399 + 0.7;

const angles = { along: 0, across: 0 };
/** The two angles a lantern swings through now (about the downwind axis, and about the one across it), from `windAxes`. */
export function swingAngles(time: number, phase: number, wind: number): { along: number; across: number } {
  const slow = Math.sin(time * 2.1 + phase) * 0.6 + Math.sin(time * 1.37 + phase * 2.3 + 1.1) * 0.4;
  const side = Math.sin(time * 1.7 + phase * 1.7 + 2.3) * 0.5 + Math.sin(time * 0.9 + phase * 3.1) * 0.5;
  const gust = wind * (Math.sin(time * 8.7 + phase * 3) * 0.6 + Math.sin(time * 5.1 + phase) * 0.4);
  angles.along = (SWING.calm * slow + SWING.lean * wind + SWING.shudder * gust) * GAIN;
  angles.across = (SWING.calm * 0.6 * side + SWING.shudder * 0.5 * gust) * GAIN;
  return angles;
}

/** `below(limit, value)`: 1 where value is under limit, else 0. */
const below = (limit: F | number, value: F): F => TSL.step(limit, value).oneMinus() as F;

/**
 * The position node for a lantern's cage, glass or flame: swings everything that hangs about the instance's hook. A
 * negative phase in `lanternHook.w` pins the instance (the beacon's flames). Which vertices hang is told by where
 * they are in the post's own frame (`hangZ` is the cage's axis): the cage under its conical roof and the chain links
 * above it, but not the post, its arm or the hook they hang from. Pass `whole` for a part that is all cage.
 */
export function lanternSwing(night: NightRender, hangZ: number, whole = false): V3 {
  const hook = TSL.attribute<'vec4'>('lanternHook', 'vec4');
  const time = night.time as F, wind = night.wind as F, { along, across } = windAxes(night);
  return TSL.Fn(() => {
    const phase = hook.w, live = TSL.step(0, phase);
    const slow = TSL.sin(time.mul(2.1).add(phase)).mul(0.6).add(TSL.sin(time.mul(1.37).add(phase.mul(2.3)).add(1.1)).mul(0.4));
    const side = TSL.sin(time.mul(1.7).add(phase.mul(1.7)).add(2.3)).mul(0.5).add(TSL.sin(time.mul(0.9).add(phase.mul(3.1))).mul(0.5));
    const gust = wind.mul(TSL.sin(time.mul(8.7).add(phase.mul(3))).mul(0.6).add(TSL.sin(time.mul(5.1).add(phase)).mul(0.4)));
    let weight: F = live;
    if (!whole) {
      const p = TSL.positionGeometry, dz = p.z.sub(hangZ), r = p.x.mul(p.x).add(dz.mul(dz)).sqrt();
      const cage = below(0.262, r).mul(below(TSL.float(1.94).sub(r.mul(0.8)), p.y));
      const chain = below(0.045, r).mul(TSL.step(1.9, p.y)).mul(below(2.056, p.y));
      weight = cage.max(chain).mul(live);
    }
    const toward = slow.mul(SWING.calm).add(wind.mul(SWING.lean)).add(gust.mul(SWING.shudder)).mul(GAIN).mul(weight);
    const sideways = side.mul(SWING.calm * 0.6).add(gust.mul(SWING.shudder * 0.5)).mul(GAIN).mul(weight);
    let offset = TSL.positionLocal.sub(hook.xyz) as V3, normal = TSL.normalLocal as V3;
    offset = rotateAbout(offset, along, toward); normal = rotateAbout(normal, along, toward);
    offset = rotateAbout(offset, across, sideways); normal = rotateAbout(normal, across, sideways);
    TSL.normalLocal.assign(normal);
    return hook.xyz.add(offset);
  })() as V3;
}

/** Where the point `down` below a lantern's hook is now (world space), swung through `angles`; writes into `out`. */
export function swungPoint(out: THREE.Vector3, hook: THREE.Vector3, down: number, along: THREE.Vector3, across: THREE.Vector3, swing: { along: number; across: number }): THREE.Vector3 {
  return out.set(0, -down, 0).applyAxisAngle(along, swing.along).applyAxisAngle(across, swing.across).add(hook);
}
