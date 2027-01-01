import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from './night-material.js';
import { uploadFirst } from './upload.js';
import { GOAL_OUTLINE, silhouettes, type GoalHighlight } from './silhouette.js';
import { warmUp } from './instanced.js';

/**
 * The hour's goals among an instanced mesh's instances (the pumpkins lying in the woods, the lantern to light): a
 * per-instance `goal` flag on its geometry, read by the outline mask (`SilhouetteMask.addGoal`), which draws only the
 * flagged instances and the finish rims them (`GOAL_OUTLINE`; an inverted hull until Oct 14 2026). Call
 * `set(index, shown)` while placing instances, then `commit(count)`.
 */
export class GoalOutline {
  private readonly goal: THREE.InstancedBufferAttribute;
  private readonly highlight: GoalHighlight;
  /** Whether any instance set since the last `commit` is a goal. */
  private shown = false;

  constructor(private readonly source: THREE.InstancedMesh, capacity: number) {
    this.goal = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    source.geometry.setAttribute('goal', this.goal);
    this.highlight = silhouettes.addGoal([source]);
  }

  /** Instance `index` is a goal (or not). */
  set(index: number, shown: boolean): void {
    (this.goal.array as Float32Array)[index] = shown ? 1 : 0;
    if (shown) this.shown = true;
  }

  /** The instances set are placed: the mask draws the goals among them (none: it is not drawn at all). */
  commit(count: number): void {
    this.highlight.active = this.shown;
    if (this.shown || warmUp.on) uploadFirst(this.goal, count);
    this.shown = false;
  }

  dispose(): void {
    this.highlight.dispose();
    // Keep `goal` attached to `source.geometry` so `source.geometry.dispose()` destroys its GPU buffer instead of orphaning it.
  }
}

/** The ring's band (metres wide), its strength, and how many pieces it is made of round. */
const RING = { band: 0.55, glow: 0.55, segments: 96 } as const;

/**
 * Thorns the hour asks to burn (a lane's knot, the ring round a ward): a soft band of the goal's light on the ground
 * round them, breathing, with a slow shimmer running round it (Oct 14 2026: thorns cannot take the outline, see
 * `SilhouetteMask.addGoal`). It follows the ground.
 */
export class GoalRing {
  private readonly geometry = new THREE.PlaneGeometry(1, 1, RING.segments, 2).translate(0, 0.5, 0);
  private readonly material: MeshBasicNodeMaterial;
  private readonly mesh: THREE.Mesh;
  /** Centre (x, z) and radius. */
  private readonly spot = TSL.uniform(new THREE.Vector3());

  constructor(night: NightRender, parent: THREE.Object3D) {
    const material = this.material = new MeshBasicNodeMaterial({ name: 'Goal ring', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    material.toneMapped = false; material.fog = false;
    // A strip round the circle: x runs round it, y across the band (0 inside … 1 outside).
    const unit = TSL.positionGeometry, angle = unit.x.mul(Math.PI * 2), across = unit.y;
    const radius = this.spot.z.add(across.sub(0.5).mul(RING.band));
    const foot = TSL.vec3(this.spot.x.add(TSL.sin(angle).mul(radius)), 0, this.spot.y.add(TSL.cos(angle).mul(radius)));
    material.positionNode = TSL.vec3(foot.x, night.groundExact(foot).add(0.05), foot.z);
    const band = TSL.float(1).sub(across.sub(0.5).abs().mul(2)).clamp(0, 1), soft = band.mul(band);
    const shimmer = TSL.sin(angle.mul(9).sub(night.time.mul(1.3))).mul(0.18).add(0.82);
    const breathe = TSL.sin(night.time.mul(1.7)).mul(0.22).add(0.78);
    material.colorNode = TSL.vec3(...GOAL_OUTLINE.rim).mul(soft.mul(shimmer).mul(breathe).mul(RING.glow));
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.name = 'Goal ring'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** Round (x, z), `radius` metres out. */
  show(x: number, z: number, radius: number): void { this.spot.value.set(x, z, radius); this.mesh.visible = true; }
  hide(): void { this.mesh.visible = false; }
  dispose(): void { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}
