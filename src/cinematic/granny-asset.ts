import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { UniformNode } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import { fibreFuzz } from '../render/cloth-fibres.js';
import { addClothNap } from '../render/cloth-nap-geometry.js';
import { bakedSurface, loadProjectModel, meshNamed, releaseProjectModel, restSkeleton, sceneTextures, screenFraction } from '../render/imported-model.js';
import { DetailFade, screenLevel, detailMask } from '../render/detail-fade.js';

type GrannyJoint = 'hips' | 'torso' | 'head' | 'hood' | 'braid' | 'staffArm' | 'boxArm' | 'boxUpper' | 'footL' | 'footR';
export type GrannyBones = Record<GrannyJoint, THREE.Bone>;
export const STAFF_FOOT = new THREE.Vector3(-0.293, 0.02, 0.263);
export const LANTERN_HOOK = new THREE.Vector3(-0.356, 1.432, 0.319);
export const LANTERN_CENTRE = new THREE.Vector3(0, -0.20, 0);
/** Her height (model metres, before her scale), for picking a detail level. */
const HEIGHT = 1.6;

/** The packed Granny (`scripts/art/compress-granny.mjs`), through the engine's cache. */
export function loadGrannyAsset(): Promise<THREE.Group> {
  return loadProjectModel('@project/assets/models/granny-cinematic.glb', 'Granny');
}

/** Once she is built (`buildGrannyAsset` copies all it draws but the textures), let the cache go of her source. */
export function releaseGrannyAsset(): void { releaseProjectModel('@project/assets/models/granny-cinematic.glb'); }

/**
 * Her body at three detail levels (`GrannyBody_LOD0..2`) on one skeleton, one shown at a time and cross-faded between
 * (`GrannyDetail`): the finest only in a cinematic close-up. Instances own every geometry, material and bone they animate; the textures stay
 * the cache's.
 */
export function buildGrannyAsset(source: THREE.Group, night: NightRender, root: THREE.Group, lantern: UniformNode<'float', number>, eyes: UniformNode<'float', number>) {
  const levels = [0, 1, 2].map(lod => meshNamed<THREE.SkinnedMesh>(source, `GrannyBody_LOD${lod}`, 'Granny'));
  if (levels.some(mesh => !(mesh instanceof THREE.SkinnedMesh))) throw new Error('Granny is missing her deformation rig');
  if (!levels[0].geometry.hasAttribute('_masks')) throw new Error('Granny is missing her painted masks (_MASKS)');
  const { albedo: painted, orm, normal: mapped } = bakedSurface(levels[0].material as THREE.Material, 'Granny');
  // Her painted masks (`compress-granny.mjs`): x socket interior on the body / glass on the lantern,
  // y lining, z wool. The separate lamp eyes keep their silhouette and blink at every body detail level.
  const masks = TSL.attribute<'vec3'>('_masks', 'vec3'), glow = masks.x, cap = masks.y;
  // The painted wool grows a nap; the face, hair, boots, brass and the hood's hollow do not (metal keeps its shine).
  const clothMask = masks.z.mul(TSL.float(1).sub(orm.b)).mul(TSL.float(1).sub(cap));
  // (Her body's levels cross-fade, `GrannyDetail`; the staff and lantern have one level.)
  const surface = (name: string, level: UniformNode<'float', number>, cloth: boolean) => night.createMaterial({
    opacity: cloth ? detailMask(night) : undefined,
    name, albedo: TSL.mix(painted, TSL.vec3(0.016, 0.004, 0.009), cloth ? cap.max(glow) : cap).mul(orm.r.mul(0.25).add(0.75)),
    normal: TSL.mix(mapped, TSL.normalWorld, cap),
    moon: 0.8, candle: 0.68, near: true,
    gloss: TSL.float(1).sub(orm.g).mul(0.16).add(orm.b.mul(0.20)).mul(TSL.float(1).sub(cloth ? cap.max(glow) : cap)), sharpness: 32,
    // The sculpt already has woven relief: reuse its roughness for the nap instead of sampling another texture.
    fuzz: cloth ? fibreFuzz(orm.g, clothMask, 0.24) : 0,
    emissive: TSL.vec3(1, 0.66, 0.30).mul(glow).mul(level).mul(cloth ? 0.025 : 1),
  });
  const cloth = surface('Granny · baked wool and brass', eyes, true);
  // Her shawl and sleeve hems are thin fabric: their lining must remain visible as the arms turn.
  cloth.side = THREE.DoubleSide;
  const brass = surface('Granny · lantern', lantern, false);
  const wood = surface('Granny · cane', eyes, false);
  const { bones: ordered, byName } = restSkeleton(levels[0].skeleton.bones, root);
  const bones = Object.fromEntries(byName) as GrannyBones;
  const bodies = levels.map((original, lod) => {
    const geometry = original.geometry.clone().applyMatrix4(original.matrixWorld);
    // Wool fibres only where they can be seen: the close-up and the story's mid shots.
    if (lod < 2) {
      const painted = geometry.getAttribute('_masks');
      addClothNap(geometry, vertex => painted.getZ(vertex) > 0.5 && painted.getY(vertex) < 0.5, true);
    }
    const body = new THREE.SkinnedMesh(geometry, cloth); body.name = `Granny · detail ${lod}`;
    root.add(body);
    return body;
  });
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(ordered);
  for (const body of bodies) { body.bind(skeleton); body.normalizeSkinWeights(); }
  const prop = (name: string, pivot: THREE.Vector3, material: THREE.Material) => {
    const original = meshNamed(source, name, 'Granny');
    const geometry = original.geometry.clone().applyMatrix4(original.matrixWorld).translate(-pivot.x, -pivot.y, -pivot.z);
    return new THREE.Mesh(geometry, material);
  };
  const staff = prop('GrannyStaff', STAFF_FOOT, wood), lamp = prop('GrannyLantern', LANTERN_HOOK, brass);
  staff.name = 'Granny · staff'; lamp.name = 'Granny · lantern';
  for (const mesh of [...bodies, staff, lamp]) mesh.frustumCulled = false;
  const detail = new GrannyDetail(root, bodies);
  return { bodies, detail, bones, skeleton, staff, lamp, materials: [cloth, brass, wood], textures: sceneTextures(source) };
}

/**
 * Shows one of her detail levels, by how much of the screen she fills (a little hysteresis keeps it from flickering),
 * cross-fading from the last (`DetailFade`: the switch out of a close-up as a cutscene hands back no longer snaps).
 */
export class GrannyDetail {
  private level = 1;
  private warmed = false;
  private readonly fade: DetailFade;
  private readonly centre = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();

  constructor(private readonly root: THREE.Object3D, bodies: readonly THREE.SkinnedMesh[]) { this.fade = new DetailFade(bodies.map(body => [body]), 1); }

  /** `cinematic`: a cutscene's lens (only it may come close enough for the finest); `warming`: show all, to compile and upload them. */
  select(camera: THREE.Camera | null, cinematic: boolean, warming: boolean, dt: number): void {
    if (warming) { this.fade.warm(true); this.warmed = true; return; }
    if (this.warmed) { this.warmed = false; this.fade.warm(false); }
    let level = 1;
    if (camera) {
      this.root.getWorldPosition(this.centre); this.centre.y += HEIGHT * 0.5 * this.root.scale.y;
      const fraction = screenFraction(camera, this.centre, HEIGHT * this.root.scale.y, camera.getWorldPosition(this.eye));
      level = screenLevel(this.level, fraction, [0.5, 0.6], [0.2, 0.16], cinematic);
    }
    this.level = level;
    this.fade.show(level);
    this.fade.step(dt);
  }
}
