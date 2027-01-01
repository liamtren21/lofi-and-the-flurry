import * as THREE from 'three';
import { EDGE, WALL_OUT, type ForestMap } from './forest-map.js';
import { at, BEAM, box, FENCE_WOOD, frame, type Kit, mossy, STONE, weathered } from './prop-kit.js';
import { Random } from '../util/random.js';

/** Where the wall opens: the gate at the end of the path out of Old Jack's yard (south), and the river's two mouths. */
const GATE = { x: 0.3, width: 1.5 } as const;
/** The wall's courses: each stone's height, and how wide the wall is there (it narrows as it rises). */
const COURSES = [{ height: 0.36, width: 0.72 }, { height: 0.32, width: 0.6 }] as const;
const COPING = { height: 0.3, step: 0.27 } as const;

/** A point on the wall's line round the woods at turn `angle` (0 due south of the middle, growing toward +x). */
function onLine(angle: number, out: { x: number; z: number }): { x: number; z: number } {
  out.x = EDGE.x + (EDGE.rx + WALL_OUT) * Math.sin(angle); out.z = EDGE.z + (EDGE.rz + WALL_OUT) * Math.cos(angle);
  return out;
}

/**
 * The dry-stone wall round the woods (Oct 6 2026, Ricardo: a stone wall "around the entire map", "circular ideally,
 * not a square"): where the walkable edge is, so you are stopped by something you can see. Two courses of rough stones
 * laid without mortar, narrowing as it rises, and a row of stones stood on edge along its top, all mossed over and
 * following the ground. It opens where the path from Old Jack's yard goes out to the fields (a wooden gate between two
 * pillars, shut) and where the river runs out of the woods (a pillar on each bank). Built into `kit(x, z)`, the place a
 * stretch of it stands in, so the camera only draws the stretches it can see.
 */
export function stoneWall(map: ForestMap, kit: (x: number, z: number) => Kit): void {
  const random = new Random(9071), stone = mossy(STONE, 71), rough = weathered(STONE, 0.45, 72);
  const here = { x: 0, z: 0 }, ahead = { x: 0, z: 0 };
  // The line walked in about 0.1 m steps, the angles where it may not go (the gate, the river) found as it goes.
  const steps = 3600, open: boolean[] = [];
  for (let i = 0; i < steps; i++) {
    onLine(i / steps * Math.PI * 2, here);
    const gate = here.z > EDGE.z && Math.abs(here.x - GATE.x) < GATE.width / 2;
    open.push(gate || map.inRiver(here.x, here.z, 0.8) || !!map.waterAt(here.x, here.z, 0.4));
  }
  // Pillars where it stops either side of an opening; the gate gets its gate.
  for (let i = 0; i < steps; i++) {
    const before = open[(i + steps - 1) % steps], now = open[i];
    if (before === now) continue;
    onLine((now ? i - 1 : i) / steps * Math.PI * 2, here);
    pillar(kit(here.x, here.z), map, here.x, here.z, random);
  }
  onLine(Math.asin((GATE.x - EDGE.x) / (EDGE.rx + WALL_OUT)), here);
  gate(kit(here.x, here.z), map, here.x, here.z);
  // The courses: stones of uneven length, laid end to end and stepped to the ground, each course's joints off the one
  // below; then the coping stood on top.
  const length = (EDGE.rx + EDGE.rz + 2 * WALL_OUT) * Math.PI;
  for (const [k, course] of COURSES.entries()) {
    let along = k * 0.31;
    while (along < length) {
      const size = random.range(0.48, 0.78), angle = (along + size / 2) / length * Math.PI * 2;
      along += size + 0.02;
      if (open[Math.floor(angle / (Math.PI * 2) * steps) % steps]) continue;
      onLine(angle, here); onLine(angle + 0.002, ahead);
      const yaw = Math.atan2(ahead.x - here.x, ahead.z - here.z), ground = map.ground(here.x, here.z);
      const base = k === 0 ? ground - 0.1 : ground - 0.1 + COURSES[0].height;
      kit(here.x, here.z).add(box(course.width * random.range(0.92, 1.05), course.height * random.range(0.85, 1.1), size), k === 0 ? rough : stone,
        at(frame(here.x, base + course.height / 2, here.z, yaw), random.range(-0.03, 0.03), 0, 0, random.range(-0.05, 0.05), random.range(-0.06, 0.06), random.range(-0.05, 0.05)));
    }
  }
  const top = COURSES[0].height + COURSES[1].height - 0.1;
  for (let along = 0; along < length; along += COPING.step * random.range(0.85, 1.15)) {
    const angle = along / length * Math.PI * 2;
    if (open[Math.floor(angle / (Math.PI * 2) * steps) % steps]) continue;
    onLine(angle, here); onLine(angle + 0.002, ahead);
    const yaw = Math.atan2(ahead.x - here.x, ahead.z - here.z), ground = map.ground(here.x, here.z);
    kit(here.x, here.z).add(box(0.52, COPING.height * random.range(0.8, 1.15), 0.17 * random.range(0.8, 1.2)), stone,
      at(frame(here.x, ground + top + COPING.height / 2 - 0.04, here.z, yaw), 0, 0, 0, random.range(-0.18, 0.18), random.range(-0.1, 0.1), random.range(-0.08, 0.08)));
  }
}

/** A stout square pillar where the wall stops, a flat cap on it and a round stone on the cap. */
function pillar(kit: Kit, map: ForestMap, x: number, z: number, random: Random): void {
  const ground = map.ground(x, z), base = frame(x, ground, z, random.range(0, Math.PI));
  kit.add(box(0.62, 1.25, 0.62), weathered(STONE, 0.4, 73), at(base, 0, 0.55, 0));
  kit.add(box(0.74, 0.12, 0.74), mossy(STONE, 74), at(base, 0, 1.22, 0));
  kit.add(new THREE.SphereGeometry(0.17, 10, 7), mossy(STONE, 75), at(base, 0, 1.4, 0));
}

/** The field gate at the end of the yard's path: five bars and a brace, shut, between its two pillars. */
function gate(kit: Kit, map: ForestMap, x: number, z: number): void {
  const ground = map.ground(x, z), base = frame(x, ground, z, Math.PI / 2), wood = weathered(FENCE_WOOD, 0.35, 76);
  for (let i = 0; i < 5; i++) kit.add(box(0.06, 0.08, GATE.width - 0.06), wood, at(base, 0, 0.28 + i * 0.2, 0));
  for (const side of [-1, 1]) kit.add(box(0.08, 1.1, 0.09), wood, at(base, 0, 0.6, side * (GATE.width / 2 - 0.1)));
  kit.add(box(0.05, 0.07, Math.hypot(GATE.width - 0.2, 0.8)), wood, at(base, 0.02, 0.68, 0, Math.atan2(0.8, GATE.width - 0.2), 0, 0));
  kit.add(box(0.03, 0.12, 0.05), BEAM, at(base, 0.05, 0.75, GATE.width / 2 - 0.16));
}
