import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from './night-material.js';
import { uploadFirst } from './upload.js';
import { instancedFrom } from './instanced.js';

/** (Room for a hundred Wicks with their shadows and the spiders' legs.) */
const CAPACITY = 2048;

/**
 * Soft contact shadows: a dark disc on the ground under each Wick, the Keeper and every pumpkin, so they stand on the
 * forest floor instead of hovering over it. One instanced draw; refilled every frame between `begin` and `end`.
 */
export class ContactShadows {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly data: THREE.InstancedBufferAttribute;
  private readonly style: THREE.InstancedBufferAttribute;
  private readonly material: MeshBasicNodeMaterial;
  private count = 0;

  constructor(night: NightRender, parent: THREE.Object3D) {
    // Subdivided to follow banks and worn trails: a flat quad disappeared inside even gentle slopes. (4 by 4: the
    // ground it follows is 1 m texels. Oct 14 2026 review: 8 by 8 drew 58k triangles for a hundred Wicks.)
    this.geometry = instancedFrom(new THREE.PlaneGeometry(2, 2, 4, 4).rotateX(-Math.PI / 2));
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.style = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.geometry.setAttribute('shadow', this.data);
    this.geometry.setAttribute('shadowStyle', this.style);
    this.geometry.instanceCount = 0;
    const shadow = TSL.attribute<'vec4'>('shadow', 'vec4');
    const style = TSL.attribute<'vec4'>('shadowStyle', 'vec4');
    this.material = new MeshBasicNodeMaterial({ name: 'Contact shadows', transparent: true, depthWrite: false });
    this.material.toneMapped = false; this.material.fog = false;
    // shadow: centre X/Z, cross radius, along radius. style: along direction X/Z, opacity, kind (0 a contact disc, 1 a
    // cast shadow, 2 a plant's lacy one, 3 a limb's stroke).
    const across = TSL.positionGeometry.x.mul(shadow.z), along = TSL.positionGeometry.z.mul(shadow.w);
    const position = TSL.vec3(shadow.x.add(across.mul(style.y)).add(along.mul(style.x)), 0,
      shadow.y.sub(across.mul(style.x)).add(along.mul(style.y)));
    this.material.positionNode = TSL.vec3(position.x, night.groundExact(position).add(0.018), position.z);
    const r = TSL.positionGeometry.xz.length(), fall = TSL.float(1).sub(r.mul(r)).clamp(0, 1);
    const distance = TSL.cameraPosition.distance(TSL.positionWorld);
    const fog = night.fogClear(distance);
    this.material.colorNode = TSL.vec3(0.052, 0.042, 0.085);
    const cast = TSL.float(1).sub(TSL.smoothstep(0.32, 1, r)).mul(TSL.positionGeometry.z.mul(-0.18).add(0.82));
    // A plant's shadow is lacy: fronds and gaps along it, breaking up toward its far end.
    const fronds = TSL.sin(TSL.positionGeometry.z.mul(15).add(TSL.positionGeometry.x.abs().mul(9)).add(shadow.x.mul(3.1).add(shadow.y.mul(2.3))));
    const lace = TSL.mix(TSL.float(1), TSL.smoothstep(-0.35, 0.55, fronds).mul(0.75).add(0.25), TSL.step(1.5, style.w).mul(TSL.step(style.w, 2.5)));
    // A limb's stroke is as dark all along it, soft across it and at its ends (strokes meet at a joint without a gap).
    const side = TSL.float(1).sub(TSL.positionGeometry.x.mul(TSL.positionGeometry.x)).clamp(0, 1);
    const stroke = side.mul(side).mul(TSL.float(1).sub(TSL.smoothstep(0.62, 1, TSL.positionGeometry.z.abs())));
    const shape = TSL.mix(TSL.mix(fall.mul(fall), cast, style.w.min(1)), stroke, TSL.step(2.5, style.w));
    this.material.opacityNode = shape.mul(style.z).mul(lace).mul(fog);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Contact shadows';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    parent.add(this.mesh);
  }

  begin(): void { this.count = 0; }

  /** A contact disc. Fading with lift keeps hopping actors connected to the terrain. */
  add(x: number, z: number, radius: number, opacity = 0.62): void {
    this.write(x, z, radius, radius, 0, 1, opacity, 0);
  }

  /** A soft oval on the ground, `length` along (dx, dz) and `width` across (radii): a body's own shadow. */
  oval(x: number, z: number, dx: number, dz: number, length: number, width: number, opacity: number): void {
    this.write(x, z, width, length, dx, dz, opacity, 0);
  }

  /** A stroke on the ground from (ax, az) to (bx, bz), `width` across (radius): a limb's shadow. */
  stroke(ax: number, az: number, bx: number, bz: number, width: number, opacity: number): void {
    const dx = bx - ax, dz = bz - az, length = Math.sqrt(dx * dx + dz * dz);
    if (length < 1e-3) { this.write(ax, az, width, width, 0, 1, opacity, 0); return; }
    // (Its soft ends reach a little past each point, so two strokes overlap at the joint they share.)
    this.write((ax + bx) * 0.5, (az + bz) * 0.5, width, length * 0.5 + width * 1.4, dx / length, dz / length, opacity, 3);
  }

  /** `lacy`: a plant's shadow, fronds and gaps instead of a solid shape. */
  cast(x: number, z: number, dx: number, dz: number, length: number, width: number, opacity: number, lacy = false): void {
    this.write(x + dx * length * 0.38, z + dz * length * 0.38, width, length * 0.64, dx, dz, opacity, lacy ? 2 : 1);
  }

  private write(x: number, z: number, width: number, length: number, dx: number, dz: number, opacity: number, cast: number): void {
    if (this.count >= CAPACITY || width <= 0.01 || opacity <= 0.001) return;
    const data = this.data.array as Float32Array, offset = this.count * 4;
    const style = this.style.array as Float32Array;
    data[offset] = x; data[offset + 1] = z; data[offset + 2] = width; data[offset + 3] = length;
    style[offset] = dx; style[offset + 1] = dz; style[offset + 2] = opacity; style[offset + 3] = cast;
    this.count++;
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    uploadFirst(this.data, this.count); uploadFirst(this.style, this.count);
  }

  dispose(): void { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}
