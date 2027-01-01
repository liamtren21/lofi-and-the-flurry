import * as THREE from 'three';
import { StorageInstancedBufferAttribute } from 'three/webgpu';

/**
 * A plane's index and position (and, asked, normal and uv) as an instanced geometry, for camera-facing sprites whose
 * every other attribute is per instance. `plane` is the source quad: it is disposed once copied.
 */
export function instancedFrom(plane: THREE.PlaneGeometry, attributes: readonly string[] = ['position']): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(plane.getIndex());
  for (const name of attributes) geometry.setAttribute(name, plane.getAttribute(name));
  plane.dispose();
  return geometry;
}

/** A `width` by `height` quad, centred, as an instanced geometry (see `instancedFrom`). */
export const quadInstanced = (width: number, height: number): THREE.InstancedBufferGeometry => instancedFrom(new THREE.PlaneGeometry(width, height));

/** Whether the game is drawing everything once behind its cover so every shader compiles (`CandleCrew`'s warm-up). */
export const warmUp = { on: false };

/** Whether WebGPU storage buffers are available for `InstancedMesh.instanceMatrix` (false only on WebGL fallback). */
export const storageInstancing = { on: true };

/**
 * Promotes `mesh.instanceMatrix` to a `StorageInstancedBufferAttribute` with `StaticDrawUsage` on WebGPU so Three
 * binds one storage buffer uploaded only when `needsUpdate = true` (respecting `uploadFirst`), instead of re-uploading
 * a 64 KB UBO on every render pass or consuming 4 vertex buffer slots.
 */
export function enableStorageInstanceMatrix(mesh: THREE.InstancedMesh, enabled = storageInstancing.on): THREE.InstancedBufferAttribute {
  const current = mesh.instanceMatrix as THREE.InstancedBufferAttribute & {
    readonly isStorageInstancedBufferAttribute?: boolean;
  };
  if (!enabled) {
    current.setUsage(THREE.StaticDrawUsage);
    current.needsUpdate = true;
    return current;
  }
  if (current.isStorageInstancedBufferAttribute === true) {
    current.setUsage(THREE.StaticDrawUsage);
    return current;
  }
  const storage = new StorageInstancedBufferAttribute(current.array as Float32Array, 16);
  storage.setUsage(THREE.StaticDrawUsage);
  storage.needsUpdate = true;
  mesh.instanceMatrix = storage;
  return storage;
}

/**
 * Whether an instanced pool holding `count` is drawn this frame: an empty one is left out (Oct 14 2026 review: three
 * still binds and uploads a drawn pool with nothing in it, each frame), except in the warm-up, so its shader compiles
 * behind the cover all the same.
 */
export const poolDrawn = (count: number): boolean => count > 0 || warmUp.on;

/** Take a mesh out of its scene and free its geometry and (if it has one of its own) its material. */
export function disposeMesh(mesh: THREE.Mesh, material?: THREE.Material): void {
  mesh.removeFromParent(); mesh.geometry.dispose(); material?.dispose();
}
