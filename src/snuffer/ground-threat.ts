import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';

/** A terrain-following attack footprint. The rim is the actual reach; the inward pulses count down to impact. */
export class GroundThreat {
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: MeshBasicNodeMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly centre = TSL.uniform(new THREE.Vector2());
  /** Heading, radius, countdown progress, strength. */
  private readonly shape = TSL.uniform(new THREE.Vector4());

  /**
   * `look` 'blow' is a blow's warning (ember red, a ring closing in); 'draw' the Snuffer's draw (Oct 14 2026): cold, its
   * light streaming in along the ground toward it in bands.
   */
  constructor(name: string, arc: number, night: NightRender, parent: THREE.Object3D, look: 'blow' | 'draw' = 'blow') {
    // A radial grid: x spans the angle, y spans the radius. Its outer strip stands just above the grass.
    this.geometry = new THREE.PlaneGeometry(1, 1, 48, 8).translate(0, 0.5, 0);
    const material = this.material = new MeshBasicNodeMaterial({ name, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    material.toneMapped = false; material.fog = false;
    const unit = TSL.positionGeometry, shape = this.shape, radius = unit.y, angle = unit.x.mul(arc).add(shape.x);
    const wall = TSL.smoothstep(0.94, 1, radius);
    const foot = TSL.vec3(this.centre.x.add(TSL.sin(angle).mul(radius).mul(shape.y)), 0,
      this.centre.y.add(TSL.cos(angle).mul(radius).mul(shape.y)));
    material.positionNode = TSL.vec3(foot.x, night.groundAt(foot).add(0.06).add(wall.mul(0.08)), foot.z);
    const rim = TSL.smoothstep(0.9, 0.96, radius);
    const pulse = TSL.float(1).sub(TSL.smoothstep(0.015, 0.055, radius.sub(TSL.float(1).sub(shape.z)).abs()));
    const sides = arc < Math.PI * 2 ? TSL.smoothstep(0.46, 0.5, unit.x.abs()) : TSL.float(0);
    // (The draw's bands run in toward it.)
    const flow = look === 'draw' ? TSL.smoothstep(0.55, 1, TSL.sin(radius.mul(14).add(night.time.mul(9))).mul(0.5).add(0.5)).mul(0.55) : TSL.float(0);
    const hot = TSL.max(rim, TSL.max(pulse.mul(0.65), TSL.max(sides, flow)));
    // (Oct 11 2026, Ricardo: the attack marks were "blinding" and drew too much of the fight: kept under bloom, low, faint fills.)
    material.colorNode = look === 'draw' ? TSL.mix(TSL.vec3(0.02, 0.03, 0.06), TSL.vec3(0.5, 0.62, 0.85), hot)
      : TSL.mix(TSL.vec3(0.16, 0.01, 0.005), TSL.vec3(0.85, 0.2, 0.07), hot);
    material.opacityNode = hot.mul(look === 'draw' ? 0.6 : 0.38).add(0.07).mul(TSL.smoothstep(0, 0.12, radius)).mul(shape.w);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.name = name; this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
    parent.add(this.mesh);
  }

  set(x: number, z: number, heading: number, radius: number, progress: number, strength = 1): void {
    this.mesh.visible = strength > 0.005 && radius > 0;
    if (!this.mesh.visible) return;
    this.centre.value.set(x, z);
    this.shape.value.set(heading, radius, Math.max(0, Math.min(1, progress)), strength);
  }

  hide(): void { this.mesh.visible = false; }
  dispose(): void { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}
