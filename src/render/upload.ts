import type * as THREE from 'three';

/**
 * Upload the first `count` instances of `attribute` this frame (at least one, so a draw never reads a buffer that was
 * never written): instanced pools fill from the front, so the rest stays on the GPU as it was.
 */
export function uploadFirst(attribute: THREE.BufferAttribute, count: number): void {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, Math.max(1, count) * attribute.itemSize);
  attribute.needsUpdate = true;
}
