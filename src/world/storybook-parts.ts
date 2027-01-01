import * as THREE from 'three';
import { Random } from '../util/random.js';
import { at, type Kit, point } from './prop-kit.js';
import { sway } from './prop-motion.js';

/** Ivy climbing a wall from (x, z) up to `height`: clusters of dark leaves along a wandering stem, each stirring on its own in the breeze. */
export function ivy(kit: Kit, base: THREE.Matrix4, x: number, z: number, height: number, facing: number, seed: number): void {
  const random = new Random(seed), leaf = [new THREE.Color(0.04, 0.105, 0.09), new THREE.Color(0.42, 0.54, 0.71), new THREE.Color(0.05, 0.1, 0.06)];
  const out = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing)), across = new THREE.Vector3(Math.cos(facing), 0, -Math.sin(facing));
  for (let i = 0; i < 16; i++) {
    const t = i / 15, wander = Math.sin(t * 7 + seed) * 0.25 + random.range(-0.12, 0.12), y = 0.4 + t * (height - 0.4);
    const px = x + across.x * wander + out.x * 0.05, pz = z + across.z * wander + out.z * 0.05, r = 0.11 + random.range(0, 0.06) * (1 - t);
    const cluster = at(base, px, y, pz, random.range(0, 3), random.range(0, 3), 0, 1, 1, 0.55);
    kit.add(new THREE.IcosahedronGeometry(r, 0), leaf[i % 3], cluster, false, sway(point(base, px, y + 0.15, pz), seed * 0.071 + i * 0.113, 0.12, 0.15));
  }
}
