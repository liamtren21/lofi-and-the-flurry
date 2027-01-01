import * as THREE from 'three';
import { handheld } from './device-tier.js';

/**
 * Phones and tablets (a coarse pointer) take the lighter paths for memory (Oct 13 2026, Ricardo: on his iPhone the
 * game "boot loops in the loading screen": iOS ends a Safari tab that grows past its share of the phone's memory,
 * and Studio's page reloads it). Measured on Studio's player at a phone's size before: 425 MB of JS heap after the
 * boot (523 MB at its peak), 236 MB on the GPU and 82 MB of the engine's wasm.
 */
export function lowMemory(): boolean { return handheld(); }

/** Geometry waiting for the GPU to have all of it (`releaseOnceDrawn`), and every geometry ever marked. */
const pending: THREE.BufferGeometry[] = [];
const marked = new WeakSet<THREE.BufferGeometry>();
const disposeListeners = new WeakMap<THREE.BufferGeometry, () => void>();
/** Frames between looks at what is pending. */
const EVERY = 30;
let wait = 0;

function unpend(geometry: THREE.BufferGeometry): void {
  const onDispose = disposeListeners.get(geometry);
  if (onDispose) { geometry.removeEventListener('dispose', onDispose); disposeListeners.delete(geometry); }
  const at = pending.indexOf(geometry);
  if (at >= 0) pending.splice(at, 1);
}

/** Forget every geometry still waiting on GPU upload (when a session ends). */
export function clearPendingGeometries(): void {
  for (let i = pending.length - 1; i >= 0; i--) {
    const geometry = pending[i], onDispose = disposeListeners.get(geometry);
    if (onDispose) { geometry.removeEventListener('dispose', onDispose); disposeListeners.delete(geometry); }
  }
  pending.length = 0;
  wait = 0;
}

/**
 * Drop a static texture's CPU backing buffer (`Uint8Array`, `Uint16Array`, `ImageBitmap`, or 2D `<canvas>`) right after
 * Three uploads it to the GPU (`Texture.onUpdate`), keeping `{ width, height }` on `source.data` for `getSize()`.
 */
export function releaseSourceOnUpload<T extends THREE.Texture>(texture: T): T {
  const before = texture.onUpdate;
  texture.onUpdate = (uploaded: THREE.Texture) => {
    uploaded.onUpdate = null;
    before?.(uploaded);
    const source = uploaded.source?.data as ({ width?: number; height?: number; close?: () => void } & Partial<HTMLCanvasElement>) | null | undefined;
    if (!source || typeof source !== 'object') return;
    const width = source.width ?? 1, height = source.height ?? 1;
    if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) source.close();
    else if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) { source.width = 0; source.height = 0; }
    uploaded.source.data = { width, height };
  };
  return texture;
}

/**
 * On a phone or tablet, every mesh under `root` lets its geometry's arrays leave the CPU once the GPU holds all of
 * them (`releaseUploaded`): three keeps every array it uploads, and the props, the story actors and the houses held
 * about 110 MB of a phone's heap that way (Oct 13 2026). Only for geometry the game never reads or changes again on
 * the CPU: its bounds are worked out first; per-instance and dynamic attributes are left alone.
 */
export function releaseOnceDrawn(root: THREE.Object3D): void {
  if (!lowMemory()) return;
  root.traverse(node => {
    const geometry = (node as THREE.Mesh).isMesh ? (node as THREE.Mesh).geometry : null;
    if (!geometry || marked.has(geometry)) return;
    const onDispose = (): void => unpend(geometry);
    disposeListeners.set(geometry, onDispose);
    geometry.addEventListener('dispose', onDispose);
    marked.add(geometry); pending.push(geometry);
  });
}

/** What three's renderer keeps per uploaded attribute (its `Attributes` `DataMap`): `version` is set once it is on the GPU. */
interface Uploads { has(attribute: object): boolean; get(attribute: object): { version?: number } }

/** How many looks a drawn geometry gets for attributes its shaders have not used yet (those keep their arrays). */
const LOOKS = 8;
const looked = new WeakMap<THREE.BufferGeometry, number>();

/**
 * Per frame, with the renderer drawing the scene: once a marked geometry (`releaseOnceDrawn`) has its positions on
 * the GPU, empties every buffer whose attributes are all uploaded, and its morph targets (read once, into the texture
 * three draws them from). Drawn is not enough: a pipeline compiled in the background (`compileAsync`) passes a mesh's
 * `onAfterRender` before its geometry is uploaded. An attribute no shader has read is never uploaded: it keeps its
 * array. Guard `uploads.has()` before `uploads.get()` because Three's `DataMap.get()` inserts an empty `{}` entry
 * without `ref`, which breaks `FinalizationRegistry.unregister(attributeData.ref)` when the geometry is disposed.
 * (The classic WebGL renderer keeps no such map: there nothing is let go.)
 */
export function releaseUploaded(renderer: unknown): void {
  if (!pending.length || --wait > 0) return;
  wait = EVERY;
  const uploads = (renderer as { _attributes?: Uploads } | null)?._attributes;
  if (!uploads) return;
  const uploaded = (attribute: object): boolean => uploads.has(attribute) && uploads.get(attribute).version !== undefined;
  for (let i = pending.length - 1; i >= 0; i--) {
    const geometry = pending[i];
    if (!hasPositionUploaded(geometry, uploaded)) continue;
    ensureBounds(geometry);
    // A buffer goes once every attribute reading it is uploaded (interleaved attributes share theirs).
    const waiting = new Set<ArrayHolder>(), holders = new Set<ArrayHolder>();
    for (const [attribute, holder] of staticArrays(geometry)) {
      holders.add(holder);
      if (!uploaded(attribute) && !uploaded(holder)) waiting.add(holder);
    }
    for (const holder of holders) if (!waiting.has(holder) && holder.array.length) holder.array = emptied(holder.array);
    const looks = (looked.get(geometry) ?? 0) + 1;
    // Wait at least one full check before emptying morphAttributes so a mask-only first draw (SilhouetteMask hole proxy)
    // never clears morph arrays before the lit pass's MorphNode packs its DataArrayTexture.
    if (!waiting.size || looks >= 2) emptyMorphArrays(geometry);
    if (!waiting.size || looks >= LOOKS) unpend(geometry);
    else looked.set(geometry, looks);
  }
}

function hasPositionUploaded(geometry: THREE.BufferGeometry, uploaded: (attribute: object) => boolean): boolean {
  const position = geometry.getAttribute('position');
  if (!position) return false;
  const holder = (position as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute
    ? (position as THREE.InterleavedBufferAttribute).data : position;
  return uploaded(position) || (!!holder && uploaded(holder));
}

function ensureBounds(geometry: THREE.BufferGeometry): void {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
}

function emptyMorphArrays(geometry: THREE.BufferGeometry): void {
  for (const list of Object.values(geometry.morphAttributes)) {
    for (const target of list as THREE.BufferAttribute[]) {
      if (!(target as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && target.array.length) target.array = emptied(target.array);
    }
  }
}

type ArrayHolder = { array: THREE.TypedArray; usage: THREE.Usage; isInstancedBufferAttribute?: boolean; isInstancedInterleavedBuffer?: boolean };

/**
 * The buffers a geometry uploads that never change, each with the attribute the renderer files its upload under
 * (an interleaved attribute's buffer is its data): its index and every attribute neither per instance nor dynamic.
 */
function staticArrays(geometry: THREE.BufferGeometry): [object, ArrayHolder][] {
  const out: [object, ArrayHolder][] = [];
  for (const attribute of [geometry.index, ...Object.values(geometry.attributes)]) {
    if (!attribute) continue;
    const interleaved = (attribute as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;
    const holder = (interleaved ? (attribute as THREE.InterleavedBufferAttribute).data : attribute) as unknown as ArrayHolder;
    if (holder.isInstancedBufferAttribute || holder.isInstancedInterleavedBuffer || holder.usage !== THREE.StaticDrawUsage) continue;
    out.push([attribute, holder]);
  }
  return out;
}

/** An empty array of the same kind (the attribute keeps its count, item size and type). */
function emptied(array: THREE.TypedArray): THREE.TypedArray {
  return new (array.constructor as new (length: number) => THREE.TypedArray)(0);
}
