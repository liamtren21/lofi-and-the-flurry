import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';

/**
 * `solid` chips are opaque and write depth, `glow` is additive light that
 * blooms, and `soft` is alpha-blended vapour that fades instead of shrinking.
 */
type VoxelBlend = 'solid' | 'glow' | 'soft';

/** One particle, filled in place by the caller and copied on spawn. */
export class VoxelSpawn {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly color = new THREE.Color();
  readonly endColor = new THREE.Color();
  life = .5;
  size = .1;
  /** Scale at death, relative to `size`. */
  endScale = 0;
  /** Height relative to width, for shards, drops and flame licks. */
  stretch = 1;
  /** Tumble rate in radians per second; zero keeps the cube axis-aligned. */
  spin = 0;
  /** Vertical acceleration, negative falls. */
  gravity = 0;
  /** Linear velocity damping per second. */
  drag = 0;
  /** Seconds already elapsed at spawn, which staggers births within a frame. */
  age = 0;

  /** Back to defaults, so a reused record never carries the last effect's fields. */
  reset(): this {
    this.position.set(0, 0, 0); this.velocity.set(0, 0, 0);
    this.color.setRGB(1, 1, 1); this.endColor.setRGB(1, 1, 1);
    this.life = .5; this.size = .1; this.endScale = 0; this.stretch = 1;
    this.spin = this.gravity = this.drag = this.age = 0;
    return this;
  }

  /** Same colour at birth and death. */
  tint(color: THREE.ColorRepresentation, brightness = 1): this {
    this.color.set(color).multiplyScalar(brightness); this.endColor.copy(this.color);
    return this;
  }
}

const STRIDE = 4;
const DEAD = -1e9;

/** Rotates about Y, then about X at a slower rate, so a spinning cube tumbles. */
function tumble(point: Node<'vec3'>, angle: Node<'float'>): Node<'vec3'> {
  const cy = angle.cos(), sy = angle.sin();
  const pitch = angle.mul(.7), cx = pitch.cos(), sx = pitch.sin();
  const x = point.x.mul(cy).add(point.z.mul(sy));
  const z = point.z.mul(cy).sub(point.x.mul(sy));
  return TSL.vec3(x, point.y.mul(cx).sub(z.mul(sx)), point.y.mul(sx).add(z.mul(cx)));
}

function cube(): THREE.InstancedBufferGeometry {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(box.getIndex());
  geometry.setAttribute('position', box.getAttribute('position'));
  geometry.setAttribute('normal', box.getAttribute('normal'));
  box.dispose();
  // Grows with use: a pool never shades more slots than it has filled.
  geometry.instanceCount = 1;
  return geometry;
}

/**
 * A fixed ring of voxel particles simulated entirely on the GPU.
 *
 * Every particle is a cube with its own launch, drag, gravity, tumble, size
 * and colour over life; the CPU only writes a particle once, when it is born,
 * and uploads just the slots it wrote. Faces are shaded by their normal so a
 * chip reads as a solid voxel rather than a flat square, even unlit.
 *
 * One pool is one draw call, and it leaves the render list entirely once its
 * last particle has died.
 */
export class VoxelParticles {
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

  private readonly perFrame: number;

  /**
   * `perFrame` caps births per frame, `brightness` scales every colour and
   * `opacity` is the peak alpha of a soft pool, whose voxels are vapour.
   */
  constructor(parent: THREE.Object3D, name: string, private readonly capacity: number, blend: VoxelBlend,
    { perFrame = 512, brightness = 1, opacity = .45 }: { perFrame?: number; brightness?: number; opacity?: number } = {}) {
    this.perFrame = perFrame;
    this.budget = perFrame;
    this.geometry = cube();
    this.streams = ['vpOrigin', 'vpVelocity', 'vpShape', 'vpColor', 'vpEndColor'].map(name => {
      const data = new Float32Array(capacity * STRIDE);
      const attribute = new THREE.InstancedBufferAttribute(data, STRIDE).setUsage(THREE.StreamDrawUsage);
      this.geometry.setAttribute(name, attribute);
      return { data, attribute };
    });
    // Unborn slots sit far in the past, so they read as long dead.
    for (let slot = 0; slot < capacity; slot++) { this.streams[0].data[slot * STRIDE + 3] = DEAD; this.streams[1].data[slot * STRIDE + 3] = 1; }

    const origin = TSL.attribute<'vec4'>('vpOrigin', 'vec4');
    const velocity = TSL.attribute<'vec4'>('vpVelocity', 'vec4');
    const shape = TSL.attribute<'vec4'>('vpShape', 'vec4');
    const start = TSL.attribute<'vec4'>('vpColor', 'vec4');
    const end = TSL.attribute<'vec4'>('vpEndColor', 'vec4');
    const age = this.time.sub(origin.w);
    const progress = age.div(velocity.w);
    const live = TSL.step(0, progress).mul(TSL.step(progress, .999));
    const t = age.max(0);
    const drag = end.w;
    // Integrated linear drag: v(1 - e^-kt)/k, which is plain v·t as k → 0; a negative k speeds it up (sucked in).
    const signedDrag = TSL.select(drag.lessThan(0), drag.min(-.0001), drag.max(.0001));
    const travel = TSL.select(drag.abs().greaterThan(.0001), TSL.float(1).sub(TSL.exp(drag.negate().mul(t))).div(signedDrag), t);
    const centre = origin.xyz.add(velocity.xyz.mul(travel)).add(TSL.vec3(0, start.w.mul(.5).mul(t).mul(t), 0));
    const grow = TSL.smoothstep(0, .07, progress);
    const shrink = TSL.mix(1, shape.y, TSL.smoothstep(blend === 'soft' ? .2 : .4, 1, progress));
    const size = shape.x.mul(grow).mul(shrink).mul(live);
    const local = TSL.positionGeometry.mul(TSL.vec3(size, size.mul(shape.z), size));
    const angle = shape.w.mul(t.add(TSL.hash(TSL.instanceIndex).mul(1.3)));

    this.material = new MeshBasicNodeMaterial({ name: `Kottar ${name} voxels`, color: 0xffffff,
      transparent: blend !== 'solid', depthWrite: blend === 'solid', toneMapped: blend !== 'glow',
      blending: blend === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.material.positionNode = centre.add(tumble(local, angle));
    const normal = TSL.normalGeometry;
    const shade = normal.y.max(0).mul(.3).add(normal.x.abs().mul(.12)).add(.72);
    const colour = TSL.mix(start.xyz, end.xyz, TSL.smoothstep(0, 1, progress)).mul(shade).mul(brightness);
    if (blend === 'glow') this.material.colorNode = colour.mul(TSL.smoothstep(.55, 1, progress).oneMinus());
    else this.material.colorNode = colour;
    if (blend === 'soft') this.material.opacityNode = TSL.smoothstep(.4, 1, progress).oneMinus().mul(TSL.smoothstep(0, .12, progress)).mul(opacity);

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = `Kottar ${name} voxels`;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = blend === 'solid' ? 0 : 3;
    // Submitted once while empty during loading, so the first burst does not
    // stall the night on a pipeline compile.
    this.mesh.onAfterRender = () => { this.warmed = true; };
    this.mesh.setTransient(true);
    parent.add(this.mesh);
  }

  /** Copies one particle into the ring; false once this frame's budget is spent. */
  spawn(particle: VoxelSpawn): boolean {
    if (this.disposed || this.budget <= 0) return false;
    this.budget--;
    const slot = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (slot >= this.geometry.instanceCount) this.geometry.instanceCount = slot + 1;
    const birth = this.clock - Math.max(0, particle.age), life = Math.max(.01, particle.life);
    const offset = slot * STRIDE;
    const [origin, velocity, shape, start, end] = this.streams;
    const p = particle.position, v = particle.velocity, c = particle.color, e = particle.endColor;
    origin.data[offset] = p.x; origin.data[offset + 1] = p.y; origin.data[offset + 2] = p.z; origin.data[offset + 3] = birth;
    velocity.data[offset] = v.x; velocity.data[offset + 1] = v.y; velocity.data[offset + 2] = v.z; velocity.data[offset + 3] = life;
    shape.data[offset] = particle.size; shape.data[offset + 1] = particle.endScale;
    shape.data[offset + 2] = particle.stretch; shape.data[offset + 3] = particle.spin;
    start.data[offset] = c.r; start.data[offset + 1] = c.g; start.data[offset + 2] = c.b; start.data[offset + 3] = particle.gravity;
    end.data[offset] = e.r; end.data[offset + 1] = e.g; end.data[offset + 2] = e.b; end.data[offset + 3] = particle.drag;
    for (const stream of this.streams) this.markSlot(stream.attribute, offset);
    this.aliveUntil = Math.max(this.aliveUntil, birth + life);
    this.mesh.visible = true;
    return true;
  }

  /** Coalesces a frame's writes into one upload range per stream. */
  private markSlot(attribute: THREE.InstancedBufferAttribute, offset: number): void {
    const range = attribute.updateRanges[0];
    if (range) {
      const last = Math.max(range.start + range.count, offset + STRIDE);
      range.start = Math.min(range.start, offset);
      range.count = last - range.start;
    } else attribute.addUpdateRange(offset, STRIDE);
    attribute.needsUpdate = true;
  }

  /** Kill every live particle at once (a skipped cutscene's bursts). */
  clear(): void {
    const origin = this.streams[0], count = this.geometry.instanceCount;
    for (let slot = 0; slot < count; slot++) origin.data[slot * STRIDE + 3] = DEAD;
    origin.attribute.clearUpdateRanges(); origin.attribute.addUpdateRange(0, Math.max(1, count) * STRIDE); origin.attribute.needsUpdate = true;
    this.aliveUntil = -Infinity;
  }

  update(dt: number): void {
    if (this.disposed) return;
    this.clock += Number.isFinite(dt) ? THREE.MathUtils.clamp(dt, 0, .1) : 0;
    this.time.value = this.clock;
    this.budget = this.perFrame;
    this.mesh.visible = !this.warmed || this.clock < this.aliveUntil;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.onAfterRender = () => {};
    this.mesh.removeFromParent();
    this.geometry.dispose(); this.material.dispose();
  }
}
