import * as TSL from 'three/tsl';
import { snowCover } from '../world/snow-cover.js';
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import type { ForestMap } from '../world/forest-map.js';
import { PUZZLE } from '../config.js';
import { SHRINE } from '../world/puzzle-model.js';
import type { Puzzle, Puzzles } from './puzzles.js';
import { releaseOnceDrawn } from '../render/memory-budget.js';
import { enableStorageInstanceMatrix } from '../render/instanced.js';
import { silhouettes, type GoalHighlight } from '../render/silhouette.js';

/** A bell stone's rune when lit, its flash when rung out of turn, and a plate's light for each Wick on it. */
const GOLD = new THREE.Color(1.5, 0.95, 0.38), SOUR = new THREE.Color(0.9, 0.12, 0.06), DARK = new THREE.Color(0.05, 0.035, 0.02);
const color = new THREE.Color();

/** A stone box with its colour in its vertices (for `night.createMaterial({ vertexColors })`). */
function painted(geometry: THREE.BufferGeometry, tint: THREE.Color): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  const colors = new Float32Array(flat.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) { colors[i] = tint.r; colors[i + 1] = tint.g; colors[i + 2] = tint.b; }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
}

/**
 * What moves on the lane puzzles (`Puzzles` is the truth; their still parts are in the props, `puzzleDecor`): each
 * shrine's stone door, sinking into the ground as it opens; the bell stones' runes (gold once rung in turn, a red flash
 * when one is rung out of it); a light round the plate for each Wick standing on it; the millstone, rolling as it is
 * pushed and set in its socket once home. One draw for the doors, one for the lights, one for the millstone.
 */
export class PuzzleView {
  private readonly doors: THREE.InstancedMesh;
  private readonly lights: THREE.InstancedMesh;
  private readonly stone: THREE.Mesh | null = null;
  /** The puzzle whose millstone this is. */
  private readonly millstone: Puzzle | null;
  private readonly materials: THREE.Material[] = [];
  /** The millstone outlined while rolling it home is the hour's goal (`SilhouetteMask.addGoal`). */
  private readonly goal: GoalHighlight | null = null;
  private readonly frames: THREE.Matrix4[];
  private readonly lastDoors: Float32Array;
  private lastStoneX = NaN;
  private lastStoneZ = NaN;
  private lastStoneHeading = NaN;
  private lastStoneRolled = NaN;
  private readonly lightSpots: { puzzle: number; kind: 'rune' | 'cup'; index: number; matrix: THREE.Matrix4 }[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly quaternion = new THREE.Quaternion();
  private readonly roll = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly side = new THREE.Vector3(1, 0, 0);

  constructor(private readonly puzzles: Puzzles, night: NightRender, private readonly map: ForestMap, parent: THREE.Object3D) {
    const caps = snowCover();
    const stone = night.createMaterial({ name: 'Puzzle stone', albedo: TSL.mix(TSL.vertexColor().rgb,caps.powder,caps.cover), near: true, gloss: 0.05, sharpness: 18 });
    this.materials.push(stone);
    const door = SHRINE.door;
    this.doors = new THREE.InstancedMesh(painted(new THREE.BoxGeometry(door.width, door.height, 0.14), new THREE.Color(0.2, 0.18, 0.16)), stone, puzzles.list.length);
    this.lastDoors = new Float32Array(puzzles.list.length).fill(-1);
    this.frames = puzzles.list.map(({ plan }) => new THREE.Matrix4().compose(
      new THREE.Vector3(plan.x, map.ground(plan.x, plan.z) - 0.04, plan.z), new THREE.Quaternion().setFromAxisAngle(this.up, plan.yaw), new THREE.Vector3(1, 1, 1)));
    // The lights: a rune on each bell stone's face, and a ring of small flames round each plate.
    puzzles.list.forEach(({ plan }, p) => {
      if (plan.kind === 'chimes') plan.stones.forEach(([x, z], i) => {
        const face = Math.atan2(plan.x - x, plan.z - z), base = new THREE.Matrix4().compose(new THREE.Vector3(x, map.ground(x, z) - 0.06, z), new THREE.Quaternion().setFromAxisAngle(this.up, face), this.scale);
        this.lightSpots.push({ puzzle: p, kind: 'rune', index: i, matrix: base.multiply(new THREE.Matrix4().makeTranslation(0, 0.98, 0.17)) });
      });
      if (plan.kind === 'plate') for (let i = 0; i < PUZZLE.plate.need; i++) {
        const a = i / PUZZLE.plate.need * Math.PI * 2, x = plan.plate[0] + Math.sin(a) * 0.98, z = plan.plate[1] + Math.cos(a) * 0.98;
        this.lightSpots.push({ puzzle: p, kind: 'cup', index: i, matrix: new THREE.Matrix4().makeTranslation(x, map.ground(x, z) + 0.12, z) });
      }
    });
    const glow = new MeshBasicNodeMaterial({ name: 'Puzzle lights' });
    glow.toneMapped = false; glow.fog = false;
    this.materials.push(glow);
    this.lights = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.055, 1), glow, Math.max(1, this.lightSpots.length));
    this.lightSpots.forEach((spot, i) => { this.lights.setMatrixAt(i, spot.matrix); this.lights.setColorAt(i, DARK); });
    this.lights.count = this.lightSpots.length;
    // The millstone: a thick stone wheel on its edge, its axle across the way it is pushed.
    const millstone = this.millstone = puzzles.list.find(puzzle => puzzle.load) ?? null;
    if (millstone?.load) {
      const wheel = new THREE.CylinderGeometry(PUZZLE.stone.radius, PUZZLE.stone.radius, 0.42, 24).rotateZ(Math.PI / 2);
      const geometry = painted(wheel, new THREE.Color(0.27, 0.25, 0.22));
      // (A darker axle hole each side, so its turning shows.)
      const position = geometry.getAttribute('position'), colors = geometry.getAttribute('color');
      for (let i = 0; i < position.count; i++) if (Math.abs(position.getX(i)) > 0.2 && Math.hypot(position.getY(i), position.getZ(i)) < 0.14) colors.setXYZ(i, 0.06, 0.05, 0.045);
      this.stone = new THREE.Mesh(geometry, stone);
      this.stone.name = 'Millstone'; this.stone.matrixAutoUpdate = false;
      parent.add(this.stone);
      releaseOnceDrawn(this.stone);
      this.goal = silhouettes.addGoal([this.stone]);
    }
    for (const mesh of [this.doors, this.lights]) { enableStorageInstanceMatrix(mesh); mesh.frustumCulled = false; parent.add(mesh); releaseOnceDrawn(mesh); }
  }

  update(alpha: number, time: number, goal = false): void {
    const puzzles = this.puzzles.list, door = SHRINE.door;
    // Doors: in the doorway, sinking into the ground as the shrine opens (gone once down).
    let doorsChanged = false;
    for (let i = 0; i < puzzles.length; i++) {
      const open = puzzles[i].door;
      if (open === this.lastDoors[i]) continue;
      this.lastDoors[i] = open; doorsChanged = true;
      const sink = open * open * (3 - 2 * open);
      this.matrix.makeTranslation(0, SHRINE.plinth + door.height / 2 - sink * (door.height + 0.05), door.z).premultiply(this.frames[i]);
      this.doors.setMatrixAt(i, this.matrix);
    }
    if (doorsChanged) this.doors.instanceMatrix.needsUpdate = true;
    // Lights: runes gold once rung (a red flash out of turn), plate flames lit one by one with the Wicks on it.
    for (let i = 0; i < this.lightSpots.length; i++) {
      const spot = this.lightSpots[i], puzzle = puzzles[spot.puzzle];
      const on = spot.kind === 'rune' ? puzzle.lit[spot.index] : puzzle.open || spot.index < puzzle.weight;
      const flicker = 0.85 + Math.sin(time * 9 + i * 1.7) * 0.1;
      if (puzzle.sour > 0) color.copy(SOUR).multiplyScalar(puzzle.sour);
      else color.copy(on ? GOLD : DARK).multiplyScalar(on ? flicker : 1);
      this.lights.setColorAt(i, color);
    }
    if (this.lights.instanceColor) this.lights.instanceColor.needsUpdate = true;
    this.placeStone(alpha, goal);
  }

  /** The millstone: rolling along the way it is pushed, or set in its socket; outlined while it is the goal. */
  private placeStone(alpha: number, goal: boolean): void {
    const stone = this.stone, puzzle = this.millstone;
    if (!stone || !puzzle?.load) return;
    const load = puzzle.load, plan = puzzle.plan, home = load.state === 'gone';
    if (this.goal) this.goal.active = goal && !home;
    const x = home && plan.kind === 'stone' ? plan.socket[0] : load.px + (load.x - load.px) * alpha;
    const z = home && plan.kind === 'stone' ? plan.socket[1] : load.pz + (load.z - load.pz) * alpha;
    if (x === this.lastStoneX && z === this.lastStoneZ && load.heading === this.lastStoneHeading && puzzle.rolled === this.lastStoneRolled) return;
    this.lastStoneX = x; this.lastStoneZ = z; this.lastStoneHeading = load.heading; this.lastStoneRolled = puzzle.rolled;
    this.quaternion.setFromAxisAngle(this.up, load.heading).multiply(this.roll.setFromAxisAngle(this.side, puzzle.rolled / PUZZLE.stone.radius));
    this.position.set(x, this.map.ground(x, z) + PUZZLE.stone.radius - (home ? 0.16 : 0.02), z);
    stone.matrix.compose(this.position, this.quaternion, this.scale);
    stone.matrixWorldNeedsUpdate = true;
  }

  dispose(): void {
    this.goal?.dispose();
    for (const mesh of [this.doors, this.lights]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose(); }
    if (this.stone) { this.stone.removeFromParent(); this.stone.geometry.dispose(); this.stone.dispatchEvent({ type: 'dispose' }); }
    for (const material of this.materials) material.dispose();
  }
}
