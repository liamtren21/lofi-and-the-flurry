import * as THREE from 'three';
import { FlameSprites } from '../fx/flame-sprites.js';
import { modelPart } from '../render/model-primitives.js';
import type { NightRender } from '../render/night-material.js';
import { mergeGeometries } from '../render/shapes.js';

/** A real candle in P2's opened brass cage, carried by the existing lantern swing. */
export class GrannyLantern {
  private readonly flame: FlameSprites;
  private readonly candle: THREE.Mesh;
  private readonly wick = new THREE.Vector3();

  constructor(night: NightRender, root: THREE.Object3D, private readonly hang: THREE.Object3D) {
    const wax = modelPart(new THREE.CylinderGeometry(0.014, 0.017, 0.028, 12).translate(-0.001, -0.270, 0.005), new THREE.Color(0.55, 0.33, 0.12));
    const wick = modelPart(new THREE.CylinderGeometry(0.0018, 0.002, 0.008, 6).translate(-0.001, -0.252, 0.005), new THREE.Color(0.03, 0.01, 0.007));
    const geometry = mergeGeometries([wax, wick]); wax.dispose(); wick.dispose();
    this.candle = new THREE.Mesh(geometry, night.createMaterial({ name: 'Granny · lantern candle', vertexColors: true, near: true, candle: 0.8 }));
    this.candle.name = 'Granny · lantern candle'; this.candle.frustumCulled = false;
    hang.add(this.candle);
    this.flame = new FlameSprites(night, root, 1, 'Granny · lantern flame');
  }

  /** FlameSprites takes world coordinates; the wick follows the cage's complete animated transform. */
  update(level: number, scale: number): void {
    this.hang.updateWorldMatrix(true, false);
    this.wick.set(-0.001, -0.248, 0.005).applyMatrix4(this.hang.matrixWorld);
    this.flame.begin();
    if (level > 0.01) this.flame.add(this.wick.x, this.wick.y, this.wick.z, 0.078 * scale, 0, 0, 0.37, level, 0.55, 1);
    this.flame.end();
  }

  dispose(): void {
    this.flame.dispose(); this.candle.removeFromParent(); this.candle.geometry.dispose();
    (this.candle.material as THREE.Material).dispose();
  }
}
