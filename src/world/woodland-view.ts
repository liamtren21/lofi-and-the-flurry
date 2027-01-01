import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { ForestMap } from './forest-map.js';
import type { LightField } from '../light/light-field.js';
import type { NightRender } from '../render/night-material.js';
import { hash2, Random } from '../util/random.js';
import { damp, hypot2, smoothstep } from '../util/math.js';
import { quadInstanced } from '../render/instanced.js';

const EYES = 12;
interface Watcher { x: number; y: number; z: number; phase: number; period: number; brightness: number }

/** Quiet life beyond the path. A single bounded draw, with no lights, physics actors or gameplay targets. */
export class WoodlandView {
  private readonly eyes: THREE.Mesh;
  private readonly eyeAnchors = new THREE.InstancedBufferAttribute(new Float32Array(EYES * 4), 4);
  private readonly eyeState = new THREE.InstancedBufferAttribute(new Float32Array(EYES * 2), 2);
  private readonly watchers: Watcher[] = [];
  private readonly materials: MeshBasicNodeMaterial[] = [];

  constructor(map: ForestMap, private readonly night: NightRender, parent: THREE.Object3D) {
    this.eyes = this.makeEyes(map);
  }

  private makeEyes(map: ForestMap): THREE.Mesh {
    const random = new Random(6147);
    // Choose actual trees beside the trails, facing into a clearing, rather than eyes floating in open space.
    const trees = [...map.trees].sort((a, b) => hash2(a.x * 10, a.z * 10, 87) - hash2(b.x * 10, b.z * 10, 87));
    for (const tree of trees) {
      const trail = map.trailDistance(tree.x, tree.z);
      if (trail < 2.8 || trail > 10 || hypot2(tree.x - map.hearth.x, tree.z - map.hearth.z) < 15) continue;
      if (this.watchers.some(eye => hypot2(eye.x - tree.x, eye.z - tree.z) < 13)) continue;
      const gx = map.trailDistance(tree.x + 0.5, tree.z) - map.trailDistance(tree.x - 0.5, tree.z);
      const gz = map.trailDistance(tree.x, tree.z + 0.5) - map.trailDistance(tree.x, tree.z - 0.5);
      const length = hypot2(gx, gz) || 1, offset = tree.trunk + 0.28;
      const x = tree.x - gx / length * offset, z = tree.z - gz / length * offset;
      this.watchers.push({ x, y: map.ground(tree.x, tree.z) + random.range(2, 3.5), z, phase: random.range(0, 18), period: random.range(14, 24), brightness: 0 });
      if (this.watchers.length === EYES) break;
    }
    const geometry = quadInstanced(2, 2);
    geometry.setAttribute('eyeAnchor', this.eyeAnchors); geometry.setAttribute('eyeState', this.eyeState);
    geometry.instanceCount = this.watchers.length;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 5, -8), 90);
    this.watchers.forEach((eye, i) => this.eyeAnchors.setXYZW(i, eye.x, eye.y, eye.z, i % 3));
    const anchor = TSL.attribute<'vec4'>('eyeAnchor', 'vec4'), state = TSL.attribute<'vec2'>('eyeState', 'vec2');
    const p = TSL.positionGeometry, view = TSL.cameraViewMatrix.mul(TSL.vec4(anchor.xyz, 1));
    const material = new MeshBasicNodeMaterial({ name: 'Eyes in the branches', transparent: true, depthWrite: false });
    material.vertexNode = TSL.cameraProjectionMatrix.mul(view.add(TSL.vec4(p.x.mul(0.21), p.y.mul(0.075).mul(state.x), 0, 0)));
    const eyeX = p.x.abs().sub(0.52).div(0.31), radius = TSL.vec2(eyeX, p.y.mul(1.15)).length();
    const pupil = TSL.float(1).sub(TSL.smoothstep(0.12, 0.25, eyeX.abs())).mul(TSL.float(1).sub(TSL.smoothstep(0.5, 0.75, p.y.abs())));
    const color = TSL.mix(TSL.vec3(0.56, 0.69, 0.27), TSL.vec3(0.85, 0.53, 0.14), anchor.w.div(2));
    material.colorNode = color.mul(TSL.float(1).sub(pupil.mul(0.85)));
    material.opacityNode = TSL.float(1).sub(TSL.smoothstep(0.68, 1, radius)).mul(state.y);
    material.toneMapped = false; material.fog = false;
    this.materials.push(material);
    const mesh = new THREE.Mesh(geometry, material); mesh.name = 'Eyes in the branches'; mesh.renderOrder = 4;
    return mesh;
  }

  update(time: number, dt: number, camera: THREE.Camera, light: LightField): void {
    for (let i = 0; i < this.watchers.length; i++) {
      const eye = this.watchers[i], distance = hypot2(eye.x - camera.position.x, eye.z - camera.position.z);
      const cycle = (time + eye.phase) % eye.period;
      const awake = smoothstep(0, 1.2, cycle) * (1 - smoothstep(5, 6.5, cycle));
      const inDark = 1 - smoothstep(0.16, 0.55, light.lightAt(eye.x, eye.z));
      const visible = smoothstep(8, 14, distance) * (1 - smoothstep(29, 43, distance)) * inDark * awake * (1 - this.night.dawn.value);
      eye.brightness = damp(eye.brightness, visible * 0.8, 3, dt);
      // A quick blink, sometimes followed by a second, inside the longer watch-and-hide rhythm.
      const blink = Math.exp(-(((cycle - 2.4) / 0.085) ** 2)) + Math.exp(-(((cycle - 2.8 - i % 2) / 0.09) ** 2));
      this.eyeState.setXY(i, Math.max(0.035, 1 - blink), eye.brightness);
    }
    this.eyeState.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.eyes]) { mesh.removeFromParent(); mesh.geometry.dispose(); }
    this.materials.forEach(material => material.dispose());
  }
}
