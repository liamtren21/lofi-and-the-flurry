import * as THREE from 'three';
import { at, BEAM, box, BRASS, frame, type Kit, mossy, STONE, weathered, WOOD } from './prop-kit.js';
import type { PuzzlePlan } from '../items/puzzle-plan.js';

/**
 * A lane puzzle's shrine and its fixtures as they stand still (the props' one merged batch; what moves, the door, the
 * glows and the millstone, is `PuzzleView`): a little stone shrine on a mossy plinth facing its trail (local +z), its
 * doorway open behind the door that `PuzzleView` sinks; the sexton's crypt with a small brass bell over it and its bell
 * stones (notched 1, 2, 3 in the order they ring); the wayside shrine with its plate; the cider cellar with a barrel by
 * it and its millstone's socket. Shrine measures shared with the view (`SHRINE`).
 */
export const SHRINE = { plinth: 0.22, door: { width: 0.86, height: 1.18, z: 0.56 } } as const;

const DARK_STONE = new THREE.Color(0.17, 0.16, 0.15);

export function puzzleDecor(kit: Kit, plan: PuzzlePlan, ground: (x: number, z: number) => number): void {
  const base = frame(plan.x, ground(plan.x, plan.z) - 0.04, plan.z, plan.yaw);
  const crypt = plan.kind === 'chimes', stone = weathered(crypt ? DARK_STONE : STONE, 0.35, 70 + plan.id), moss = mossy(crypt ? DARK_STONE : STONE, 80 + plan.id);
  const p = SHRINE.plinth, wall = 1.35, door = SHRINE.door;
  kit.add(box(1.75, p, 1.55), moss, at(base, 0, p / 2, 0));
  // Back and sides, then the two door pillars and the lintel over the doorway.
  kit.add(box(1.5, wall, 0.22), stone, at(base, 0, p + wall / 2, -0.6));
  for (const side of [-1, 1]) {
    kit.add(box(0.22, wall, 1.18), stone, at(base, side * 0.64, p + wall / 2, -0.04));
    kit.add(box(0.3, wall, 0.26), stone, at(base, side * (door.width / 2 + 0.15), p + wall / 2, door.z, 0, 0, side * 0.012));
  }
  kit.add(box(1.5, 0.24, 0.32), moss, at(base, 0, p + door.height + 0.12, door.z));
  // A steep stone roof, its ridge capped.
  for (const side of [-1, 1]) kit.add(box(0.98, 0.12, 1.62), moss, at(base, side * 0.42, p + wall + 0.3, -0.02, 0, 0, side * -0.62));
  kit.add(box(0.16, 0.16, 1.66), stone, at(base, 0, p + wall + 0.6, -0.02, 0, 0, Math.PI / 4));
  if (crypt) {
    // A small brass bell under a timber over the crypt's roof.
    kit.add(box(0.1, 0.5, 0.1), BEAM, at(base, 0, p + wall + 0.92, 0.3));
    kit.add(new THREE.ConeGeometry(0.13, 0.2, 10, 1, true), BRASS, at(base, 0, p + wall + 1.08, 0.3));
    kit.add(new THREE.SphereGeometry(0.035, 6, 4), BRASS, at(base, 0, p + wall + 0.98, 0.3));
  }
  if (plan.kind === 'chimes') {
    // Each bell stone: a standing stone, leaning a little, notched on its face (toward the crypt) as often as its turn.
    plan.stones.forEach(([x, z], i) => {
      const turn = plan.order.indexOf(i) + 1, face = Math.atan2(plan.x - x, plan.z - z), lean = (i - 1) * 0.05;
      const stoneBase = frame(x, ground(x, z) - 0.06, z, face);
      kit.add(box(0.5, 1.05, 0.32), mossy(DARK_STONE, 90 + i), at(stoneBase, 0, 0.52, 0, lean, 0, lean * 0.6));
      kit.add(box(0.42, 0.14, 0.3), weathered(DARK_STONE, 0.4, 95 + i), at(stoneBase, 0, 1.08, 0, lean, 0, lean * 0.6));
      for (let n = 0; n < turn; n++) kit.add(box(0.07, 0.2, 0.06), BEAM, at(stoneBase, (n - (turn - 1) / 2) * 0.11, 0.78, 0.15, lean, 0, 0));
    });
  } else if (plan.kind === 'plate') {
    // The plate: a round carved stone set in the lane, a rim round it and a Wick's flame cut in its middle.
    const [x, z] = plan.plate, plateBase = frame(x, ground(x, z) - 0.05, z, plan.yaw);
    kit.add(new THREE.CylinderGeometry(1.12, 1.18, 0.12, 28), weathered(STONE, 0.3, 77), at(plateBase, 0, 0.06, 0));
    kit.add(new THREE.TorusGeometry(1.1, 0.05, 5, 28), DARK_STONE, at(plateBase, 0, 0.13, 0, Math.PI / 2));
    kit.add(new THREE.ConeGeometry(0.16, 0.42, 8), DARK_STONE, at(plateBase, 0, 0.13, 0, -Math.PI / 2));
  } else {
    // The cider cellar: a barrel by its door, and the socket the millstone sat in, a ring of set stones.
    kit.add(new THREE.CylinderGeometry(0.3, 0.27, 0.7, 12), weathered(WOOD, 0.4, 78), at(base, 0.95, 0.35, 0.6));
    const [x, z] = plan.socket, socketBase = frame(x, ground(x, z) - 0.05, z, 0);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2;
      kit.add(box(0.26, 0.16, 0.2), weathered(STONE, 0.4, 79 + i), at(socketBase, Math.sin(a) * 0.82, 0.07, Math.cos(a) * 0.82, 0, a, 0));
    }
  }
}
