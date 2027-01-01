import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { KEEPER } from '../config.js';
import { mergeGeometries } from '../render/shapes.js';
import { lerp } from '../util/math.js';
import type { KeeperActPose } from './keeper-life.js';
import { HEAD_PIVOT } from './keeper-shapes.js';

const EYE_Y = 0.912 - HEAD_PIVOT.y;

/** Warm lamp glass, shared by the Keeper and Granny's eyes behind her spectacles. */
export function lampEyeMaterial(name: string): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ name });
  material.toneMapped = false; material.fog = false;
  const facing = TSL.dot(TSL.normalView, TSL.vec3(0, 0, 1)).abs();
  material.colorNode = TSL.mix(TSL.vec3(.012,.005,.004),TSL.vec3(.16,.065,.02),TSL.pow(facing,10));
  return material;
}

/** The same lamp eyes close into upward arches, with matching vertices and normals for a smooth morph. */
export function lampEyeGeometry(radius = 0.03, spread = 0.066, aspect = 1.45, cheekTurn = 0): THREE.BufferGeometry {
  const round: THREE.BufferGeometry[] = [], happy: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    // Poles across the eye let each ring bend along the smile without long triangles cutting across its curve.
    const eye = new THREE.SphereGeometry(radius, 24, 20).rotateZ(Math.PI / 2).scale(1, aspect, 0.5), smile = eye.clone();
    const position = smile.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const angle = position.getX(i) / radius * 1.15, arc = radius * 1.13 + position.getY(i) * 0.18;
      position.setXYZ(i, Math.sin(angle) * arc, Math.cos(angle) * arc - radius * 0.73, position.getZ(i) * 0.5);
    }
    smile.computeVertexNormals();
    for (const [shape, parts] of [[eye, round], [smile, happy]] as const) {
      shape.rotateZ(side * -0.12).rotateY(side * cheekTurn).translate(side * spread, 0, 0);
      const flat = shape.toNonIndexed(); shape.dispose(); flat.deleteAttribute('uv'); parts.push(flat);
    }
  }
  const geometry = mergeGeometries(round), smile = mergeGeometries(happy);
  const position = smile.getAttribute('position'), normal = smile.getAttribute('normal');
  position.name = 'happy'; normal.name = 'happy';
  geometry.morphAttributes.position = [position]; geometry.morphAttributes.normal = [normal];
  for (const part of [...round, ...happy, smile]) part.dispose();
  return geometry;
}

/** Owns the Keeper's eyes, their expression and the warm light they lend the face. */
export class KeeperEyes {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, MeshBasicNodeMaterial>;
  readonly centre = TSL.uniform(new THREE.Vector3(0, EYE_Y, 0.248));
  readonly open = TSL.uniform(1);
  private readonly happiness = [0];
  private blink = 0;
  private glance = 0;
  private glanceTarget = 0;
  private glanceTimer = 1.5;

  constructor() {
    this.mesh = new THREE.Mesh(lampEyeGeometry(), lampEyeMaterial('Keeper eyes'));
    this.mesh.name = 'Keeper eyes'; this.mesh.position.copy(this.centre.value);
    this.mesh.morphTargetInfluences = this.happiness;
    this.mesh.frustumCulled = false; this.mesh.userData.silhouette = false;
  }

  /** Blinks, glances, the content squint over the box, effort in a throw, and alarm. Resets the pickup smile each frame. */
  update(dt: number, time: number, calling: boolean, walking: number, act: KeeperActPose, lift: number, throwClock: number): void {
    this.happiness[0] = 0;
    this.blink -= dt;
    if (this.blink < -0.12) this.blink = 2 + ((time * 7.31) % 1) * 3;
    this.glanceTimer -= dt;
    if (this.glanceTimer <= 0) { this.glanceTimer = 1.4 + ((time * 3.71) % 1) * 2.6; this.glanceTarget = ((time * 5.17) % 1) * 2 - 1; }
    const look = calling || walking > 0.3 ? 0 : this.glanceTarget;
    this.glance += (look - this.glance) * Math.min(1, dt * 7);
    const t = throwClock, effort = t < KEEPER.throwGrab + 0.05 ? Math.sin(Math.min(1, t / (KEEPER.throwGrab + 0.05)) * Math.PI) : 0;
    const release = t > KEEPER.throwGrab && t < KEEPER.throwGrab + 0.45 ? Math.sin((t - KEEPER.throwGrab) / 0.45 * Math.PI) : 0;
    const open = act.eyeOpen * (1 - act.happy * 0.62) * (1 - effort * 0.55) * (1 + release * 0.25);
    this.mesh.scale.set(0.9 + open * 0.1, this.blink < 0 ? 0.15 : (1 - lift * 0.55) * open, 1);
    const glance = THREE.MathUtils.clamp(this.glance + act.eyeX, -1.4, 1.4);
    this.mesh.position.set(glance * 0.022, EYE_Y + lift * 0.006 + act.eyeY * 0.012 + act.happy * 0.004, 0.248 - Math.abs(glance) * 0.004);
    this.centre.value.copy(this.mesh.position); this.open.value = Math.min(1, this.mesh.scale.y);
    this.smile(Math.min(1, act.happy * 0.9 + (calling ? 0.2 : 0)));
  }

  /** The treasure's raise/hold/lower envelope owns the smile, so it cannot outlive the pickup pose. */
  smile(amount: number): void {
    this.happiness[0] = amount;
    // Let the curved geometry close the eyes; a blink or squint must not squash the happy arches flat again.
    this.mesh.scale.x = lerp(this.mesh.scale.x, 1.08, amount);
    this.mesh.scale.y = lerp(this.mesh.scale.y, 1, amount);
    this.open.value = lerp(this.open.value, 0.45, amount);
  }

  dispose(): void { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
