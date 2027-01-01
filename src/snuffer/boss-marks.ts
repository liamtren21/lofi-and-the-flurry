import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { SNUFFER } from '../config.js';
import { GroundThreat } from './ground-threat.js';

/**
 * A low fence of light standing on the ground round a circle (the music box's call ring's way: each post finds the
 * ground under it, so from the low play camera it reads as a glowing loop with height, not a line). Additive, unlit.
 */
class GroundFence {
  readonly mesh: THREE.Mesh;
  /** Centre (x, z) and radius. */
  private readonly shape = TSL.uniform(new THREE.Vector3(0, 0, 1));
  private readonly strength = TSL.uniform(0);
  private readonly geometry: THREE.CylinderGeometry;
  private readonly material: MeshBasicNodeMaterial;

  constructor(name: string, color: THREE.Color, height: number, bands: number, night: NightRender, parent: THREE.Object3D) {
    this.geometry = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0);
    // (Half its old height: a lower fence draws less of the eye.)
    const fence = height * 0.5;
    const material = this.material = new MeshBasicNodeMaterial({ name, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    material.toneMapped = false; material.fog = false;
    const unit = TSL.positionGeometry, shape = this.shape;
    const foot = TSL.vec3(shape.x.add(unit.x.mul(shape.z)), 0, shape.y.add(unit.z.mul(shape.z)));
    material.positionNode = TSL.vec3(foot.x, night.groundAt(foot).add(unit.y.mul(fence)).add(0.03), foot.z);
    // Brightest along the ground, fading up the fence; bands running round it.
    const up = unit.y, around = TSL.atan(unit.z, unit.x);
    const band = TSL.sin(around.mul(bands).sub(night.time.mul(4))).mul(0.25).add(0.75);
    const glow = TSL.float(1).sub(up).pow(2).mul(0.6).add(TSL.float(1).sub(TSL.smoothstep(0, 0.15, up)).mul(0.9));
    // (Oct 11 2026, Ricardo: the attack marks were "blinding" and drew too much of the fight: kept under bloom, low, faint fills.)
    material.colorNode = TSL.vec3(color.r, color.g, color.b).mul(glow.mul(band)).mul(this.strength).mul(0.38);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** Show it round (x, z) at `radius`, `strength` bright (0 hides it). */
  set(x: number, z: number, radius: number, strength: number): void {
    const shown = strength > 0.005 && radius > 0.05;
    this.mesh.visible = shown;
    if (!shown) return;
    this.shape.value.set(x, z, radius);
    this.strength.value = strength;
  }

  dispose(): void { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}

/**
 * A soft dark disc lying on the ground round a circle (each vertex finds the ground under it): the shadow the Snuffer
 * throws where it will dive. Normal blending, so it darkens even the brightest candle-lit grass.
 */
class GroundShadow {
  readonly mesh: THREE.Mesh;
  private readonly shape = TSL.uniform(new THREE.Vector3(0, 0, 1));
  private readonly strength = TSL.uniform(0);
  private readonly geometry: THREE.CircleGeometry;
  private readonly material: MeshBasicNodeMaterial;

  constructor(night: NightRender, parent: THREE.Object3D) {
    this.geometry = new THREE.CircleGeometry(1, 48, 0, Math.PI * 2).rotateX(-Math.PI / 2);
    const material = this.material = new MeshBasicNodeMaterial({ name: 'Swoop shadow', transparent: true, depthWrite: false });
    material.toneMapped = false; material.fog = false;
    const unit = TSL.positionGeometry, shape = this.shape;
    const foot = TSL.vec3(shape.x.add(unit.x.mul(shape.z)), 0, shape.y.add(unit.z.mul(shape.z)));
    material.positionNode = TSL.vec3(foot.x, night.groundAt(foot).add(0.05), foot.z);
    const from = TSL.length(TSL.vec2(unit.x, unit.z));
    material.colorNode = TSL.vec3(0.02, 0.0, 0.03);
    material.opacityNode = TSL.float(1).sub(TSL.smoothstep(0.55, 1, from)).mul(this.strength);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.visible = false;
    parent.add(this.mesh);
  }

  set(x: number, z: number, radius: number, strength: number): void {
    const shown = strength > 0.005 && radius > 0.05;
    this.mesh.visible = shown;
    if (!shown) return;
    this.shape.value.set(x, z, radius);
    this.strength.value = strength;
  }

  dispose(): void { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}

/**
 * A strip lying on the ground from (x0, z0) to (x1, z1) (each vertex finds the ground under it): the lane the Snuffer's
 * long arm will lunge down. A dark red bed (normal blending, so it reads on bright candle-lit grass, where an additive
 * red washes out to gold), low burning walls along its edges, chevrons running toward its end and a hot tip; unlit.
 */
class GroundLane {
  readonly mesh: THREE.Mesh;
  /** From (x, y) to (z, w). */
  private readonly ends = TSL.uniform(new THREE.Vector4());
  /** Width (metres), strength, and how far its aim is fixed (0..1: the chevrons race and it burns brighter). */
  private readonly shape = TSL.uniform(new THREE.Vector3(1, 0, 0));
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: MeshBasicNodeMaterial;

  constructor(night: NightRender, parent: THREE.Object3D) {
    // u across (-0.5..0.5), v along (0 at its start .. 1 at its end); its two outer strips fold up into low walls, so
    // it stands out of the grass seen from the low play camera.
    this.geometry = new THREE.PlaneGeometry(1, 1, 4, 40).translate(0, 0.5, 0);
    const material = this.material = new MeshBasicNodeMaterial({ name: 'Lunge lane', transparent: true, depthWrite: false, side: THREE.DoubleSide });
    material.toneMapped = false; material.fog = false;
    const unit = TSL.positionGeometry, ends = this.ends, shape = this.shape;
    const dx = ends.z.sub(ends.x), dz = ends.w.sub(ends.y), length = TSL.max(TSL.length(TSL.vec2(dx, dz)), 0.01);
    const ax = dx.div(length), az = dz.div(length), side = unit.x.abs().mul(2), wall = TSL.step(0.99, side);
    const across = unit.x.mul(shape.x).mul(TSL.float(1).add(wall.mul(0.12))), along = unit.y;
    const foot = TSL.vec3(ends.x.add(dx.mul(along)).add(az.mul(across)), 0, ends.y.add(dz.mul(along)).sub(ax.mul(across)));
    material.positionNode = TSL.vec3(foot.x, night.groundAt(foot).add(0.07).add(wall.mul(0.1)), foot.z);
    // A dark red bed with chevrons pointing down the lane, running toward its end (faster once its aim is fixed),
    // burning walls along its edges and a hot tip.
    const chevron = TSL.fract(along.mul(length).mul(0.5).sub(side.mul(0.4)).sub(night.time.mul(TSL.mix(1.0, 4.0, shape.z))));
    const stripes = TSL.smoothstep(0.56, 0.64, chevron).mul(TSL.float(1).sub(TSL.smoothstep(0.72, 0.8, chevron)));
    const edge = TSL.smoothstep(0.8, 0.99, side), tip = TSL.smoothstep(0.85, 1, along), fadeIn = TSL.smoothstep(0, 0.1, along);
    const hot = TSL.max(edge, TSL.max(stripes, tip));
    // (Oct 11 2026, Ricardo: the attack marks were "blinding" and drew too much of the fight: kept under bloom, low, faint fills.)
    material.colorNode = TSL.mix(TSL.vec3(0.2, 0.012, 0.006), TSL.mix(TSL.vec3(0.7, 0.14, 0.045), TSL.vec3(0.85, 0.34, 0.1), shape.z), hot);
    material.opacityNode = TSL.min(1, hot.mul(0.4).add(0.08)).mul(fadeIn).mul(TSL.min(1, shape.y));
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** Show it from (x0, z0) to (x1, z1), `width` wide, `strength` bright (0 hides it); `locked` 0..1 as its aim is fixed. */
  set(x0: number, z0: number, x1: number, z1: number, width: number, strength: number, locked: number): void {
    const shown = strength > 0.005;
    this.mesh.visible = shown;
    if (!shown) return;
    this.ends.value.set(x0, z0, x1, z1);
    this.shape.value.set(width, strength, locked);
  }

  dispose(): void { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}

/**
 * The final battle's marks on the ground: where a swoop will land (a red ring with a second closing in on it as the
 * dive comes), the lane its long arm will lunge down, the hush rolling out (a cold silver ring), and the Hallow-fire's
 * edge (a faint gold ring while the Snuffer still wears its smoke: lead it across here).
 */
export class BossMarks {
  readonly sweep: GroundThreat;
  /** Its draw's cone (`SNUFFER.draw`), cold, its bands running in. */
  readonly draw: GroundThreat;
  readonly slam: GroundThreat;
  readonly shadow: GroundShadow;
  readonly swoop: GroundFence;
  readonly closing: GroundFence;
  readonly hush: GroundFence;
  readonly fire: GroundFence;
  readonly lane: GroundLane;

  constructor(night: NightRender, parent: THREE.Object3D) {
    this.sweep = new GroundThreat('Sleeve sweep warning', SNUFFER.sweep.arc * 1.1, night, parent);
    this.draw = new GroundThreat('Draw warning', SNUFFER.draw.cone * 2, night, parent, 'draw');
    this.slam = new GroundThreat('Straw slam warning', Math.PI * 2, night, parent);
    this.lane = new GroundLane(night, parent);
    this.shadow = new GroundShadow(night, parent);
    this.swoop = new GroundFence('Swoop mark', new THREE.Color(1.0, 0.24, 0.12), 0.32, 14, night, parent);
    this.closing = new GroundFence('Swoop closing', new THREE.Color(1.0, 0.5, 0.2), 0.18, 6, night, parent);
    this.hush = new GroundFence('Hush wave', new THREE.Color(0.45, 0.62, 1.0), 0.55, 30, night, parent);
    this.fire = new GroundFence('Fire edge', new THREE.Color(1.0, 0.62, 0.22), 0.22, 22, night, parent);
  }

  hide(): void { for (const mark of [this.shadow, this.swoop, this.closing, this.hush, this.fire]) mark.set(0, 0, 0, 0); this.lane.set(0, 0, 0, 0, 0, 0, 0); this.sweep.hide(); this.draw.hide(); this.slam.hide(); }

  dispose(): void { for (const mark of [this.shadow, this.swoop, this.closing, this.hush, this.fire, this.lane, this.sweep, this.draw, this.slam]) mark.dispose(); }
}
