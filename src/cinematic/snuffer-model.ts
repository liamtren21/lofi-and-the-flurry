import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { MeshBasicNodeMaterial } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { glowSprite } from '../render/shapes.js';
import { HEART_AT, HEART_SCALE, emissiveRim, heartShape, heartbeat } from './actor-parts.js';
import { heartCageInRibs } from './snuffer-rig.js';
import { burnAway } from './snuffer-ash.js';
import type { SnufferPose } from './actors.js';
import { SNUFFER_HEAD, SnufferMotion } from './snuffer-motion.js';
import { SNUFFER_EYES, SnufferAsset } from './snuffer-asset.js';
export { FIRE_POINTS, SNUFFER_ARM, SNUFFER_CHEST } from './snuffer-motion.js';

const CAGE_Y = 0.36, HEART_Y = CAGE_Y + HEART_AT * HEART_SCALE;

/** Imported artwork, posed by the original performance controller and lit by the game's candle field. */
export class SnufferModel extends SnufferMotion {
  readonly meshes: THREE.Mesh[] = [];
  readonly materials: THREE.Material[] = [];
  readonly textures: THREE.Texture[];
  readonly glow: ReturnType<typeof glowSprite>;
  readonly asset: SnufferAsset;
  private readonly eyeBulbs: THREE.Mesh[] = [];
  private readonly eyeHalos: ReturnType<typeof glowSprite>[] = [];
  private readonly cage: THREE.Mesh;
  private readonly core: THREE.Mesh;
  private readonly heart: ReturnType<typeof emissiveRim>;

  constructor(night: NightRender, wool: THREE.DataTexture, source: THREE.Group) {
    super();
    this.asset = new SnufferAsset(source, this, night, wool);
    this.meshes.push(...this.asset.meshes); this.materials.push(...this.asset.materials);
    this.textures = [this.cloth.texture, ...this.asset.textures];
    const ash = burnAway(wool);
    // Small physical embers sit ahead of the cavity backing, behind the sculpted cloth and closing lids.
    const facing = TSL.normalWorld.dot(TSL.cameraPosition.sub(TSL.positionWorld).normalize()).max(0).pow(3);
    const orange = TSL.mix(TSL.vec3(1, 0.10, 0.004), TSL.vec3(1, 0.60, 0.10), facing);
    const bulbMaterial = night.createMaterial({ name: 'Snuffer · recessed orange eye bulbs', albedo: TSL.vec3(0),
      emissive: orange.mul(this.asset.eyes).mul(1.5).add(ash.glow), opacity: ash.kept, moon: 0, candle: 0 });
    this.materials.push(bulbMaterial);
    for (const { ember: [x, y, z], radius } of SNUFFER_EYES) {
      const bulb = this.add(new THREE.SphereGeometry(radius, 16, 12), bulbMaterial, this.head);
      bulb.position.set(x, y - SNUFFER_HEAD, z); this.eyeBulbs.push(bulb);
      // A depth-tested amber falloff sits inside the recess, so the actual cloth silhouettes it.
      const halo = glowSprite('Snuffer · soft eye glow', new THREE.Color(1, 0.22, 0.015), radius * 1.65, { flat: true });
      halo.mesh.position.set(x, y - SNUFFER_HEAD, z + 0.028); this.head.add(halo.mesh);
      (halo.mesh.material as MeshBasicNodeMaterial).opacityNode = ash.kept;
      this.eyeHalos.push(halo); this.meshes.push(halo.mesh); this.materials.push(halo.mesh.material as THREE.Material);
    }
    const props = night.createMaterial({ name: 'Snuffer lantern cage', vertexColors: true, near: true, gloss: 0.35, sharpness: 28, opacity: ash.kept });
    this.heart = emissiveRim('Heart Lantern', new THREE.Color(1.5, 0.5, 0.08), new THREE.Color(1.9, 1.3, 0.65), night);
    this.materials.push(props, this.heart.material);
    // (In its ribs: they bend with its chest.)
    this.cage = this.add(heartCageInRibs(CAGE_Y), props, this.ribs);
    this.core = this.add(heartShape(HEART_SCALE * 1.1).translate(0, HEART_Y, 0.02), this.heart.material, this.ribs);
    this.glow = glowSprite('Heart Lantern glow', new THREE.Color(1, 0.62, 0.22), 0.6);
    this.glow.mesh.position.set(0, HEART_Y, 0.1); this.ribs.add(this.glow.mesh);
    this.root.visible = false;
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false;
    this.meshes.push(mesh); parent.add(mesh); return mesh;
  }

  override update(pose: SnufferPose, ground: number, time: number, dt: number, watch: { x: number; z: number } | null, lens: THREE.Vector3 | null = null): void {
    super.update(pose, ground, time, dt, watch, lens);
    this.asset.update(pose, time, dt);
    for (let i = 0; i < this.eyeBulbs.length; i++) {
      const blink = i === 0 ? this.blinkL : this.blinkR;
      this.eyeBulbs[i].visible = pose.eyes > 0.001 && blink < 0.92;
      this.eyeHalos[i].mesh.visible = this.eyeBulbs[i].visible;
      this.eyeHalos[i].strength.value = this.eyeLevel * 0.28 * (1 - blink) ** 2;
    }
    const beat = heartbeat(time);
    this.heart.level.value = pose.heart * (1.25 + beat * 0.55);
    this.glow.strength.value = pose.heart * (0.28 + beat * 0.16);
    this.cage.visible = pose.heart > 0.01 || pose.smoke > 0.3;
    this.core.visible = pose.heart > 0.01;
  }

  detail(camera: THREE.Camera | null, cinematic: boolean, warming: boolean, dt: number): void { this.asset.selectDetail(camera, cinematic, warming, dt); }
  override reset(): void { super.reset(); this.asset?.reset(); }
  disposeRig(): void { this.asset.dispose(); }
}
