import * as THREE from 'three';
import { PALETTE as C, PropModelKit, SURFACE } from '../world/prop-model-kit.js';

export const HANG = new THREE.Vector3(0, 1.72, 0.42);
/** Where the cage hangs from the iron hook: the point it swings about (the post's own frame; the hook ends at y 2.07). */
export const HOOK_Y = 2.07;
export const BOWL_HEIGHT = 1.35;

/** All joinery, fittings and cage bars stay in the single instanced post draw. */
export function postGeometry(): THREE.BufferGeometry {
  const kit = new PropModelKit();
  kit.box([0.13, 2.25, 0.13], [0, 1.12, 0], C.wood, [0, 0, 0.03]);
  kit.box([0.08, 0.08, 0.56], [0, 2.1, 0.22], C.darkWood);
  kit.curve([[0, 1.64, 0.06], [0, 1.81, 0.12], [0, 1.94, 0.31], [0, 2.07, 0.43]], 0.018, C.iron, SURFACE.metal);
  for (const y of [0.23, 1.69, 2.06]) {
    kit.box([0.156, 0.07, 0.154], [-y * 0.03, y, 0], C.iron, [0, 0, 0.03], SURFACE.metal);
    kit.stud([0.018, 0.018, 0.008], [-y * 0.03, y, 0.081], C.brass);
  }
  for (let i = 0; i < 3; i++) kit.add(new THREE.TorusGeometry(0.033, 0.008, 5, 12), C.iron,
    [0, 1.92 + i * 0.052, HANG.z], [0, i % 2 * Math.PI / 2, 0], [1, 1.3, 1], SURFACE.metal);
  const roof = [[0.21, 1.69], [0.255, 1.69], [0.255, 1.72], [0.19, 1.74], [0.034, 1.87], [0, 1.9]];
  kit.add(new THREE.LatheGeometry(roof.map(p => new THREE.Vector2(...p)), 4), C.iron,
    [0, 0, HANG.z], [0, Math.PI / 4, 0], [1, 1, 1], SURFACE.metal);
  for (const y of [HANG.y - 0.46, HANG.y - 0.04]) kit.box([0.36, 0.05, 0.36], [0, y, HANG.z], C.iron, [0, 0, 0], SURFACE.metal);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    kit.box([0.025, 0.4, 0.025], [x * 0.15, HANG.y - 0.24, HANG.z + z * 0.15], C.iron, [0, 0, 0], SURFACE.metal);
    kit.stud([0.019, 0.018, 0.011], [x * 0.15, HANG.y - 0.415, HANG.z + z * 0.168], C.brass);
  }
  // The door latch and slender pane mullions make the lamp readable when it is cold, too.
  kit.box([0.026, 0.36, 0.018], [0, HANG.y - 0.24, HANG.z + 0.148], C.iron, [0, 0, 0], SURFACE.metal);
  kit.box([0.055, 0.027, 0.025], [0.14, HANG.y - 0.27, HANG.z + 0.163], C.brass, [0, 0, 0], SURFACE.metal);
  const geometry = kit.take(); kit.dispose(); return geometry;
}

export function beaconGeometry(): THREE.BufferGeometry {
  const kit = new PropModelKit();
  const pedestal = [[0, 0], [0.91, 0], [0.95, 0.045], [0.95, 0.13], [0.88, 0.2], [0.57, 0.3],
    [0.52, 0.37], [0.43, 0.98], [0.57, 1.1], [0.61, 1.17], [0.59, 1.22], [0, 1.22]];
  kit.add(new THREE.LatheGeometry(pedestal.map(p => new THREE.Vector2(...p)), 12), C.stone,
    [0, 0, 0], [0, 0, 0], [1, 1, 1], SURFACE.stone);
  const bowl = [[0.4, BOWL_HEIGHT - 0.15], [1.12, BOWL_HEIGHT + 0.25], [1.2, BOWL_HEIGHT + 0.37],
    [1.18, BOWL_HEIGHT + 0.42], [1.07, BOWL_HEIGHT + 0.42], [1.04, BOWL_HEIGHT + 0.33], [0.35, BOWL_HEIGHT + 0.05]];
  kit.add(new THREE.LatheGeometry(bowl.map(p => new THREE.Vector2(...p)), 24), C.iron,
    [0, 0, 0], [0, 0, 0], [1, 1, 1], SURFACE.metal);
  kit.ring(1.15, 0.035, [0, BOWL_HEIGHT + 0.37, 0], C.brass);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    kit.stud([0.038, 0.038, 0.022], [Math.sin(a) * 1.102, 1.59, Math.cos(a) * 1.102], C.brass, [0, a, 0]);
  }
  for (let side = 0; side < 4; side++) {
    const a = side * Math.PI / 2;
    kit.add(new THREE.TorusGeometry(0.13, 0.027, 5, 18, Math.PI * 1.45), C.brass,
      [Math.sin(a) * 0.487, 0.72, Math.cos(a) * 0.487], [0, a, -0.7], [1, 1, 1], SURFACE.metal);
  }
  const geometry = kit.take(); kit.dispose(); return geometry;
}
