import type * as THREE from 'three';
import * as TSL from 'three/tsl';
import { Node, NodeUpdateType, RendererUtils, type NodeBuilder, type TextureNode, type WebGPURenderer } from 'three/webgpu';

let rendererState: RendererUtils.RendererState | undefined;

/**
 * A layer drawn into its own target each frame before the finish reads it (the silhouette mask, the lens layer), at the
 * size of `inputNode` (the scene's image), the renderer's state saved round it and given back. The node stands for the
 * target's texture; `skip` says when there is nothing to draw at all.
 */
export class PrePassNode extends Node {
  readonly texture: TextureNode;

  constructor(readonly inputNode: TextureNode, target: THREE.Texture,
    private readonly drawPass: (renderer: WebGPURenderer, width: number, height: number) => void, private readonly skip: () => boolean = () => false) {
    super('vec4');
    this.texture = TSL.passTexture(this as never, target) as unknown as TextureNode;
    this.updateBeforeType = NodeUpdateType.FRAME;
  }

  override updateBefore(frame: { renderer: unknown }): boolean | undefined {
    if (this.skip()) return undefined;
    const renderer = frame.renderer as WebGPURenderer;
    const image = (this.inputNode.value as THREE.Texture).image as { width: number; height: number };
    rendererState = RendererUtils.resetRendererState(renderer, rendererState as RendererUtils.RendererState);
    try {
      this.drawPass(renderer, Math.max(1, image.width), Math.max(1, image.height));
    } finally {
      RendererUtils.restoreRendererState(renderer, rendererState as RendererUtils.RendererState);
      rendererState.renderTarget = null;
    }
    return undefined;
  }

  override setup(_builder: NodeBuilder): Node { return this.texture as unknown as Node; }

  override dispose(): void {
    this.texture.dispose();
    super.dispose();
  }
}

export function resetPrePassState(): void {
  rendererState = undefined;
}
