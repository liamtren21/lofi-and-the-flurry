import {springLight} from './spring-light.js';
import {safeTiers} from './safe-tiers.js';
import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import type { Node } from 'three/webgpu';
import {tiers} from './texture-tiers.js';
import {cinema,lightMode,safeGraphics} from './device-tier.js';
import { lowMemory, releaseSourceOnUpload } from './memory-budget.js';

/**
 * Imported models (Granny, the Snuffer, the village houses; packed by `scripts/art/compress-*.mjs`, see AGENTS.md,
 * "Imported models"): what the loaders share. Everything a loaded model holds (its geometry, textures, skeleton) is
 * owned by the engine's cache and must never be disposed; a view clones what it changes and owns only that.
 */

/**
 * Load a project model through the engine's cache, its matrices up to date. `path` must be the asset's quoted
 * `@project/…` literal at the call site: the Studio build ships only the paths it finds quoted in the bundle.
 * The engine lets go of the file's bytes itself once the model is loaded (since Genesys 21; the game's own
 * `releaseParser` did it before), and its textures are fitted to the device and leave the CPU once they are on the GPU
 * (`fitTextures`).
 */
// Bound simultaneous glTF buffers, texture decoding and scene copies during village startup.
export function modelPath(path:string):string {
  if(lightMode && springLight[path])return springLight[path];
  if(safeGraphics && safeTiers[path]?.[512])return safeTiers[path][512]!;
  return tiers[path]?.[lowMemory() ? 1024 : 2048] ?? path;
}
const waiting: Array<() => void> = [];
let available = lightMode || lowMemory() ? 1 : 4;
export let completedModels=0;
export async function loadProjectModel(path: string, what: string): Promise<THREE.Group> {
  return modelSlot(()=>loadFitted(path,what));
}

export async function modelSlot<T>(decode:()=>Promise<T>):Promise<T>{
  if (available > 0) available--;
  else await new Promise<void>(resolve => waiting.push(resolve));
  try {
    return await decode();
  } finally {
    completedModels++;
    const next = waiting.shift();
    if (next) next();
    else available++;
  }
}

async function loadFitted(path: string, what: string): Promise<THREE.Group> {
  const asset = await ENGINE.resourceManager.loadModel(ENGINE.AssetPath.fromString(modelPath(path)), false);
  if (!asset) throw new Error(`${what} could not be loaded (${path})`);
  fitTextures(asset.scene);
  asset.scene.updateMatrixWorld(true);
  return asset.scene;
}

/**
 * Let the engine's cache go of a model whose views now own copies of all they draw (its textures stay alive in their
 * materials). A later load fetches it again, through the browser's cache: `evictCachedResources` (Genesys 21) frees
 * without marking the file as changed, which `invalidateModelCache` does. `path`: the same quoted literal as its load.
 */
export function releaseProjectModel(path: string): void {
  ENGINE.resourceManager.evictCachedResources(ENGINE.AssetPath.fromString(modelPath(path)), ENGINE.ResourceType.Model);
}

/** Collect every unique texture referenced by meshes in `scene` so the owning view can dispose them on teardown. */
export function sceneTextures(scene: THREE.Object3D): THREE.Texture[] {
  const found = new Set<THREE.Texture>();
  scene.traverse(node => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) found.add(value);
      }
    }
  });
  return [...found];
}

/** Dispose every geometry, material and texture of a loaded glTF scene that was abandoned before a view took ownership. */
export function disposeLoadedScene(scene: THREE.Object3D): void {
  const seen = new Set< { dispose: () => void } >();
  scene.traverse(node => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry && !seen.has(mesh.geometry)) { seen.add(mesh.geometry); mesh.geometry.dispose(); }
    for (const material of Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture && !seen.has(value)) { seen.add(value); value.dispose(); }
      }
      if (!seen.has(material)) { seen.add(material); material.dispose(); }
    }
  });
}

/** The largest texture an imported model keeps on a phone or tablet (texels across): its finer levels are skipped. */
const LOW_MEMORY_TEXELS = 1024;
const NO_PIXELS = new Uint8Array(0);
const fitted = new WeakSet<THREE.Texture>();

/**
 * Every texture of a loaded model, once: on a phone or tablet (`lowMemory`) a compressed one starts at its level
 * no larger than `LOW_MEMORY_TEXELS` (the characters' and the keeper's cottage's 2048 maps took 5.3 MB of GPU memory
 * each, and a phone's screen never shows their top level), and its pixels leave the CPU once uploaded: three keeps
 * every level's data after the upload (43 MB for the six models).
 */
export function fitTextures(scene: THREE.Object3D, cast=false): void {
  const small = lowMemory();
  scene.traverse(node => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const value of Object.values(material)) {
        if (!(value instanceof THREE.Texture) || fitted.has(value)) continue;
        fitted.add(value);
        if (cast && value.generateMipmaps) value.anisotropy=4;
        if (small) skipFinestLevels(value, LOW_MEMORY_TEXELS);
        if(lightMode && typeof ImageBitmap!=='undefined' && value.image instanceof ImageBitmap){
          const source=value.image,scale=(safeGraphics&&!(cinema&&cast)?512:1024)/Math.max(source.width,source.height);
          if(scale<1){
            const canvas=document.createElement('canvas');
            canvas.width=Math.max(1,Math.round(source.width*scale));
            canvas.height=Math.max(1,Math.round(source.height*scale));
            const ctx=canvas.getContext('2d');
            if(ctx){
              ctx.drawImage(source,0,0,canvas.width,canvas.height);
              value.image=canvas;value.needsUpdate=true;
            }
          }
        }
        dropPixelsOnUpload(value);
      }
    }
  });
}

/** Start a compressed texture's chain at its first level no wider or taller than `most` (before its upload). */
function skipFinestLevels(texture: THREE.Texture, most: number): void {
  const levels = texture.mipmaps as { width: number; height: number }[] | undefined;
  if (!(texture as THREE.CompressedTexture).isCompressedTexture || !levels) return;
  let skip = 0;
  while (skip < levels.length - 1 && Math.max(levels[skip].width, levels[skip].height) > most) skip++;
  if (!skip) return;
  levels.splice(0, skip);
  texture.image = { width: levels[0].width, height: levels[0].height };
  texture.needsUpdate = true;
}

/** Empty a texture's levels and uncompressed image source right after three uploads them (`Texture.onUpdate`); nothing reads them again. */
function dropPixelsOnUpload(texture: THREE.Texture): void {
  const before = texture.onUpdate;
  texture.onUpdate = (uploaded: THREE.Texture) => {
    before?.(uploaded);
    for (const level of (uploaded.mipmaps ?? []) as { data?: ArrayBufferView }[]) if (level?.data) level.data = NO_PIXELS;
  };
  if (!(texture as THREE.CompressedTexture).isCompressedTexture) releaseSourceOnUpload(texture);
}

/** A mesh by name from a loaded model, or an error naming what is missing. */
export function meshNamed<T extends THREE.Mesh = THREE.Mesh>(source: THREE.Object3D, name: string, what: string): T {
  const mesh = source.getObjectByName(name);
  if (!(mesh instanceof THREE.Mesh)) throw new Error(`${what} is missing ${name}`);
  return mesh as T;
}

/** The baked maps of an imported glTF material as night-material inputs: colour, ORM (occlusion, roughness, metal) and the mapped normal in world space. */
export interface BakedSurface { albedo: Node<'vec3'>; orm: Node<'vec4'>; normal: Node<'vec3'> }

/** Read `material`'s colour, ORM and normal maps (all three must be there). */
export function bakedSurface(material: THREE.Material, what: string): BakedSurface {
  const skin = material as THREE.MeshStandardMaterial;
  if (!skin.map || !skin.normalMap || !skin.roughnessMap) throw new Error(`${what} is missing its baked textures`);
  // MeshBasicNodeMaterial's normalNode is ignored by this engine's fork: the night material takes the world normal
  // itself. (@types/three still declares normalMap as an unproxied TempNode; it returns a vec3 node.)
  const normal = TSL.transformNormalByInverseViewMatrix(TSL.normalMap(TSL.texture(skin.normalMap)) as unknown as Node<'vec3'>, TSL.cameraViewMatrix);
  return { albedo: TSL.texture(skin.map).rgb, orm: TSL.texture(skin.roughnessMap) as Node<'vec4'>, normal };
}

/**
 * The game's own copy of an imported skeleton: a bone per source bone, in the same order (skin indices keep pointing
 * at the right one), placed at its rest position with no rest rotation (the exporters' axes are flattened into the
 * game's +Y up frame), parented like the source; roots are added to `root`. Bind a mesh to it once `root` is placed.
 */
export function restSkeleton(source: readonly THREE.Bone[], root: THREE.Object3D): { bones: THREE.Bone[]; byName: Map<string, THREE.Bone> } {
  const byName = new Map<string, THREE.Bone>(), at = new THREE.Vector3();
  const bones = source.map(bone => {
    const copy = new THREE.Bone(); copy.name = bone.name;
    bone.getWorldPosition(copy.position); byName.set(bone.name, copy);
    return copy;
  });
  source.forEach((bone, i) => {
    const copy = bones[i];
    if (bone.parent instanceof THREE.Bone) {
      copy.position.sub(bone.parent.getWorldPosition(at)); byName.get(bone.parent.name)!.add(copy);
    } else root.add(copy);
  });
  return { bones, byName };
}

/** Which of a model's detail levels to show: the share of the screen's height `height` metres at `centre` fills. */
export function screenFraction(camera: THREE.Camera, centre: THREE.Vector3, height: number, eye: THREE.Vector3): number {
  return height * camera.projectionMatrix.elements[5] / (2 * Math.max(0.1, eye.distanceTo(centre)));
}

