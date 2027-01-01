import type { Node } from 'three/webgpu';

/** Light catches the tiny raised hairs without turning the whole garment pale or sparkling in motion. */
export function fibreFuzz(nap: Node<'float'>, mask: Node<'float'>, strength: number): Node<'float'> {
  return nap.mul(0.8).add(0.55).mul(mask).mul(strength);
}
