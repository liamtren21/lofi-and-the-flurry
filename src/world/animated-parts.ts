import * as THREE from 'three';
import { BRASS, type Kit, at, box, headingOf, point } from './prop-kit.js';
import { hinge, vane } from './prop-motion.js';

/**
 * Props that exist to move: a weathervane that swings into the wind, a bell rocking in its belfry. Built into a house's
 * kit like any other part, but as moving parts (see prop-motion.ts), so they are drawn with the rest of the moving props.
 */

const IRON = new THREE.Color(0.06, 0.065, 0.07);

/**
 * A weathervane on a spindle: a still compass cross and spindle, and an arrow with a swallowtail fin on top that finds
 * the wind. (x, y, z) is the foot of the spindle in `base`'s frame, `size` scales it (1 is about a metre long), and the
 * arrow rests pointing along the frame's +z.
 */
export function weathervane(kit: Kit, base: THREE.Matrix4, x: number, y: number, z: number, size: number, seed: number): void {
  const s = size, top = y + 0.62 * s;
  kit.add(new THREE.CylinderGeometry(0.012 * s, 0.018 * s, 0.62 * s, 6), IRON, at(base, x, y + 0.31 * s, z));
  // The compass cross under the arrow.
  kit.add(box(0.5 * s, 0.025 * s, 0.025 * s), IRON, at(base, x, y + 0.34 * s, z));
  kit.add(box(0.025 * s, 0.025 * s, 0.5 * s), IRON, at(base, x, y + 0.34 * s, z));
  kit.add(new THREE.SphereGeometry(0.045 * s, 8, 6), BRASS, at(base, x, top - 0.02 * s, z));
  const rig = () => vane(point(base, x, top, z), headingOf(base), seed * 0.173 + 0.31);
  // The arrow: a shaft, a head and a tail with a fin.
  kit.add(box(0.03 * s, 0.03 * s, 0.95 * s), BRASS, at(base, x, top + 0.03 * s, z), false, rig());
  kit.add(new THREE.ConeGeometry(0.075 * s, 0.24 * s, 6), BRASS, at(base, x, top + 0.03 * s, z + 0.56 * s, Math.PI / 2, 0, 0), false, rig());
  kit.add(box(0.012 * s, 0.26 * s, 0.3 * s), BRASS, at(base, x, top + 0.14 * s, z - 0.36 * s, 0.18, 0, 0), false, rig());
  kit.add(box(0.012 * s, 0.17 * s, 0.2 * s), BRASS, at(base, x, top + 0.07 * s, z - 0.5 * s, -0.15, 0, 0), false, rig());
}

/** A bell hung in an open belfry, rocking a little with the wind about the headstock above it. */
export function rockingBell(kit: Kit, base: THREE.Matrix4, x: number, y: number, z: number, seed: number): void {
  const bell = new THREE.LatheGeometry([[0.02, 0.62], [0.24, 0.6], [0.3, 0.4], [0.36, 0.12], [0.46, 0]].map(([r, h]) => new THREE.Vector2(r, h)), 14);
  kit.add(bell, BRASS, at(base, x, y, z), false, hinge(point(base, x, y + 0.7, z), headingOf(base), seed * 0.211 + 0.2, 0.05, 1));
}
