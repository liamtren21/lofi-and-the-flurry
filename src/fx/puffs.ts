import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { disposeMesh, quadInstanced } from '../render/instanced.js';

/** One puff to spawn: copied into the ring at birth and never touched again (the shader moves it). */
export class PuffSpawn {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly color = new THREE.Color();
  life = 1;
  size = 0.08;
  /** Size at death, relative to `size`. */
  endScale = 2.5;
  /** Peak opacity. */
  opacity = 0.35;
  /** Vertical acceleration (smoke rises: positive) and linear damping per second. */
  gravity = 0;
  drag = 1.5;

  reset(): this {
    this.position.set(0, 0, 0); this.velocity.set(0, 0, 0); this.color.setRGB(0.5, 0.45, 0.4);
    this.life = 1; this.size = 0.08; this.endScale = 2.5; this.opacity = 0.35; this.gravity = 0; this.drag = 1.5;
    return this;
  }
}

const STRIDE = 4;
const DEAD = -1e9;

/**
 * Soft, round puffs of dust and smoke: camera-facing discs with a wispy, slowly turning edge that swell and thin out
 * as they drift. Like the voxel pools, one draw for the lot, each puff written once at birth into a ring and moved
 * entirely in the vertex shader.
 */
export class Puffs {
  readonly mesh: THREE.Mesh;
  private readonly time = TSL.uniform(0);
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: MeshBasicNodeMaterial;
  private readonly streams: { data: Float32Array; attribute: THREE.InstancedBufferAttribute }[];
  private clock = 0;
  private cursor = 0;
  private aliveUntil = -Infinity;
  private budget: number;
  private warmed = false;
  private disposed = false;

  constructor(parent: THREE.Object3D, private readonly capacity: number, private readonly perFrame = 96) {
    this.budget = perFrame;
    this.geometry = quadInstanced(2, 2);
    this.streams = ['puffOrigin', 'puffVelocity', 'puffShape', 'puffColor'].map(name => {
      const data = new Float32Array(capacity * STRIDE);
      const attribute = new THREE.InstancedBufferAttribute(data, STRIDE).setUsage(THREE.StreamDrawUsage);
      this.geometry.setAttribute(name, attribute);
      return { data, attribute };
    });
    for (let slot = 0; slot < capacity; slot++) { this.streams[0].data[slot * STRIDE + 3] = DEAD; this.streams[1].data[slot * STRIDE + 3] = 1; }
    // One dead slot from the start, so the pool is drawn (and its pipeline compiled) behind the loading cover.
    this.geometry.instanceCount = 1;
    const origin = TSL.attribute<'vec4'>('puffOrigin', 'vec4'), velocity = TSL.attribute<'vec4'>('puffVelocity', 'vec4');
    const shape = TSL.attribute<'vec4'>('puffShape', 'vec4'), tint = TSL.attribute<'vec4'>('puffColor', 'vec4');
    const age = this.time.sub(origin.w), t = age.div(velocity.w), live = TSL.step(0, t).mul(TSL.step(t, 0.999)), a = age.max(0);
    // Integrated drag (v(1 - e^-kt)/k; a negative k speeds it up, sucked in) and a gentle lift or settle.
    const drag = shape.z, travel = TSL.float(1).sub(TSL.exp(drag.negate().mul(a))).div(TSL.select(drag.lessThan(0), drag.min(-0.0001), drag.max(0.0001)));
    const centre = origin.xyz.add(velocity.xyz.mul(travel)).add(TSL.vec3(0, shape.w.mul(0.5).mul(a).mul(a), 0));
    const grow = TSL.mix(TSL.float(0.45), shape.y, TSL.float(1).sub(TSL.pow(TSL.float(1).sub(t.clamp(0, 1)), 2.2)));
    const size = shape.x.mul(grow).mul(live);
    const seed = TSL.hash(TSL.instanceIndex);
    // Each puff turns slowly as it drifts, so its ragged edge rolls like real smoke.
    const turn = seed.mul(6.28).add(a.mul(seed.sub(0.5).mul(1.6)));
    const corner = TSL.positionGeometry.xy, c = TSL.cos(turn), s = TSL.sin(turn);
    const view = TSL.cameraViewMatrix.mul(TSL.vec4(centre, 1));
    this.material = new MeshBasicNodeMaterial({ name: 'Kottar puffs', transparent: true, depthWrite: false });
    this.material.toneMapped = false; this.material.fog = false;
    this.material.vertexNode = TSL.cameraProjectionMatrix.mul(view.add(TSL.vec4(TSL.vec2(corner.x.mul(c).sub(corner.y.mul(s)), corner.x.mul(s).add(corner.y.mul(c))).mul(size), 0, 0)));
    // A soft disc with a wispy rim: a few lobes round the edge, thinning toward the centre as it spreads out.
    const p = corner, r = p.length(), angle = TSL.atan(p.y, p.x);
    const lobes = TSL.sin(angle.mul(3).add(seed.mul(17))).mul(0.12).add(TSL.sin(angle.mul(5).sub(seed.mul(9)).add(a.mul(0.7))).mul(0.08));
    const disc = TSL.float(1).sub(TSL.smoothstep(0.25, 0.95, r.add(lobes)));
    const hollow = TSL.mix(TSL.float(1), TSL.smoothstep(0, 0.7, r).mul(0.5).add(0.5), t);
    const fade = TSL.smoothstep(0, 0.12, t).mul(TSL.float(1).sub(TSL.smoothstep(0.35, 1, t)));
    this.material.colorNode = tint.rgb;
    this.material.opacityNode = disc.mul(hollow).mul(fade).mul(tint.a).mul(live);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Kottar puffs';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.onAfterRender = () => { this.warmed = true; };
    parent.add(this.mesh);
  }

  /** Copy one puff into the ring; false once this frame's budget is spent. */
  spawn(puff: PuffSpawn): boolean {
    if (this.disposed || this.budget <= 0) return false;
    this.budget--;
    const slot = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (slot >= this.geometry.instanceCount) this.geometry.instanceCount = slot + 1;
    const offset = slot * STRIDE, [origin, velocity, shape, color] = this.streams;
    const p = puff.position, v = puff.velocity, c = puff.color, life = Math.max(0.05, puff.life);
    origin.data[offset] = p.x; origin.data[offset + 1] = p.y; origin.data[offset + 2] = p.z; origin.data[offset + 3] = this.clock;
    velocity.data[offset] = v.x; velocity.data[offset + 1] = v.y; velocity.data[offset + 2] = v.z; velocity.data[offset + 3] = life;
    shape.data[offset] = puff.size; shape.data[offset + 1] = puff.endScale; shape.data[offset + 2] = puff.drag; shape.data[offset + 3] = puff.gravity;
    color.data[offset] = c.r; color.data[offset + 1] = c.g; color.data[offset + 2] = c.b; color.data[offset + 3] = puff.opacity;
    for (const stream of this.streams) {
      const attribute = stream.attribute, range = attribute.updateRanges[0];
      if (range) { const last = Math.max(range.start + range.count, offset + STRIDE); range.start = Math.min(range.start, offset); range.count = last - range.start; }
      else attribute.addUpdateRange(offset, STRIDE);
      attribute.needsUpdate = true;
    }
    this.aliveUntil = Math.max(this.aliveUntil, this.clock + life);
    this.mesh.visible = true;
    return true;
  }

  update(dt: number): void {
    if (this.disposed) return;
    this.clock += Number.isFinite(dt) ? THREE.MathUtils.clamp(dt, 0, 0.1) : 0;
    this.time.value = this.clock;
    this.budget = this.perFrame;
    this.mesh.visible = !this.warmed || this.clock < this.aliveUntil;
  }

  /** Every puff gone at once. */
  clear(): void {
    const origin = this.streams[0], count = this.geometry.instanceCount;
    for (let slot = 0; slot < count; slot++) origin.data[slot * STRIDE + 3] = DEAD;
    origin.attribute.clearUpdateRanges(); origin.attribute.addUpdateRange(0, Math.max(1, count) * STRIDE); origin.attribute.needsUpdate = true;
    this.aliveUntil = -Infinity;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.onAfterRender = () => {};
    disposeMesh(this.mesh, this.material);
  }
}
