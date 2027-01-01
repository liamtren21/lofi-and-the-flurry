import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { uploadFirst } from './upload.js';
import { disposeMesh, poolDrawn, quadInstanced } from './instanced.js';

/**
 * Soft additive glows that always face the camera, any number in one draw: the stand-in for bloom around flames.
 * Quads remain at the emitter's depth, so actors and terrain in front of a light occlude its halo.
 */
export class HaloPool {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: MeshBasicNodeMaterial;
  /** Per halo: x, y, z, radius. */
  private readonly centers: THREE.InstancedBufferAttribute;
  /** Per halo: r, g, b brightness. */
  private readonly colors: THREE.InstancedBufferAttribute;
  private count = 0;

  constructor(name: string, private readonly capacity: number, parent: THREE.Object3D, star = false) {
    this.geometry = quadInstanced(2, 2);
    this.centers = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.colors = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.geometry.setAttribute('haloCenter', this.centers);
    this.geometry.setAttribute('haloColor', this.colors);
    this.geometry.instanceCount = 0;
    const center = TSL.attribute<'vec4'>('haloCenter', 'vec4'), color = TSL.attribute<'vec3'>('haloColor', 'vec3');
    this.material = new MeshBasicNodeMaterial({ name, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.material.toneMapped = false; this.material.fog = false;
    const view = TSL.cameraViewMatrix.mul(TSL.vec4(center.xyz, 1));
    const size = center.w;
    this.material.vertexNode = TSL.cameraProjectionMatrix.mul(view.add(TSL.vec4(TSL.positionGeometry.xy.mul(size), 0.015, 0)));
    const r = TSL.positionGeometry.xy.length(), fall = TSL.float(1).sub(r.mul(r)).clamp(0, 1);
    // A lens inside a halo (a cutscene's camera over the Hallow-fire, say) sees it fade instead of a beige wash over the
    // whole frame: full beyond twice its radius, gone by a third of it.
    const inside = TSL.smoothstep(size.mul(0.35), size.mul(2), TSL.varying(view.z.negate(), 'vHaloDepth'));
    const soft = fall.mul(fall).mul(fall);
    const uv = TSL.positionGeometry.xy.abs();
    const rays = uv.x.mul(uv.y).mul(38).add(r.mul(.97)).oneMinus().max(0);
    this.material.colorNode = color.mul(star ? rays.mul(rays).mul(2.6).add(soft.mul(.095)) : soft).mul(inside);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = name; this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    parent.add(this.mesh);
  }

  begin(): void { this.count = 0; }

  add(x: number, y: number, z: number, radius: number, r: number, g: number, b: number): void {
    if (this.count >= this.capacity) return;
    const i = this.count++, c = this.centers.array as Float32Array, k = this.colors.array as Float32Array;
    c[i * 4] = x; c[i * 4 + 1] = y; c[i * 4 + 2] = z; c[i * 4 + 3] = radius;
    k[i * 3] = r; k[i * 3 + 1] = g; k[i * 3 + 2] = b;
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    if (!(this.mesh.visible = poolDrawn(this.count))) return;
    uploadFirst(this.centers, this.count); uploadFirst(this.colors, this.count);
  }

  dispose(): void { disposeMesh(this.mesh, this.material); }
}
