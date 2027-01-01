import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { RenderTarget, type Node, type TextureNode, type WebGPURenderer } from 'three/webgpu';
import { PrePassNode } from './pre-pass.js';

/**
 * What crawls on the glass of the lens (Oct 13 2026, Ricardo: the spider walking on our screen looked "flat, and not
 * the actual 3D spiders walking on them… blur and all is great tho"): a small scene of its own, drawn into its own
 * target only while something is on the glass and laid over the picture by the finish after its depth of field (as
 * near as this, the scene's own focus would melt it into a smudge), softened as anything on the lens is. Its camera
 * looks out through the glass at z = 0 from `distance`; the target holds per pixel how dark the thing is (r), how much
 * of the light behind it rims it (g: a creature on the glass is backlit by the scene), a cold glint (b) and coverage (a).
 */
const LENS = {
  distance: 3, fov: 50,
  /**
   * The target as a share of the image, multisampled (at half size its fine legs and hairs stepped through the blur;
   * it is drawn only while something is on the glass), and the blur's reach (pixels at 1080p).
   */
  scale: 1, samples: 4, blur: 2.6,
  /** How much of the light behind it rims it, the rim it keeps in the dark, and its glint's colour. */
  rim: 1.3, rimFloor: [0.035, 0.026, 0.018], glint: [0.45, 1.5, 0.85],
} as const;

class LensLayer {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(LENS.fov, 1, 0.1, 20);
  readonly target = new RenderTarget(1, 1, {
    type: THREE.HalfFloatType, depthBuffer: true, samples: LENS.samples,
    resolveDepthBuffer: false, storeMultisampledColorBuffer: false, storeMultisampledDepthBuffer: false,
  });
  /** Something is on the glass (drawn each frame); off, the target is cleared once and the finish skips it. */
  readonly shown = TSL.uniform(0);
  private cleared = true;

  constructor() {
    this.scene.name = 'Lens';
    this.target.texture.name = 'Lens';
    this.target.texture.generateMipmaps = false;
    this.camera.position.set(0, 0, LENS.distance);
    this.camera.lookAt(0, 0, 0);
  }

  /** Shrink and release the GPU render target when a session ends. */
  reset(): void {
    this.shown.value = 0;
    if (this.target.width !== 1 || this.target.height !== 1) this.target.setSize(1, 1);
    this.target.dispose();
    this.cleared = true;
  }

  /** How tall the glass is in this layer's units (a view `height` pixels tall shows this much of it). */
  get glass(): number { return 2 * LENS.distance * Math.tan(LENS.fov * Math.PI / 360); }

  get active(): boolean { return this.shown.value > 0.5; }
  set active(on: boolean) { this.shown.value = on ? 1 : 0; }
  /** Nothing on the glass and nothing left to clear: `render` would do nothing (nearly every frame of the game). */
  get idle(): boolean { return !this.active && this.cleared && this.target.width === 1 && this.target.height === 1; }

  render(renderer: WebGPURenderer, width: number, height: number): void {
    const on = this.active;
    // Full size only while something is on the glass: left at the view's size it held a multisampled half-float
    // target and its depth all game long (Oct 13 2026: 34 MB of a phone's memory at 585 x 1266, for nothing).
    const w = on ? Math.max(1, Math.round(width * LENS.scale)) : 1, h = on ? Math.max(1, Math.round(height * LENS.scale)) : 1;
    if (this.target.width !== w || this.target.height !== h) { this.target.setSize(w, h); this.cleared = false; }
    if (on && this.camera.aspect !== width / height) { this.camera.aspect = width / height; this.camera.updateProjectionMatrix(); }
    if (!on && this.cleared) return;
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    if (on) renderer.render(this.scene, this.camera); else renderer.clear();
    this.cleared = !on;
  }
}

/** The one layer on the glass. */
export const lensLayer = new LensLayer();

/**
 * What is on the glass laid over `color`: softened over two rings of taps, dark, its edges lit by `behind` (the scene
 * behind it, blurred), a glint where it has eyes. Skipped while nothing is there.
 */
export function lensOverlay(color: Node<'vec3'>, source: TextureNode, behind: Node<'vec3'>, disposables?: { dispose(): void }[]): Node<'vec3'> {
  // (Drawn each frame before the finish reads it, at a share of `source`'s size, the scene's image.)
  const pass = new PrePassNode(source, lensLayer.target.texture, (renderer, width, height) => lensLayer.render(renderer, width, height), () => lensLayer.idle);
  disposables?.push(pass);
  const layer = pass.texture;
  const apply = TSL.Fn(([colorIn, layerIn, behindIn]: [Node<'vec3'>, TextureNode, Node<'vec3'>]) => {
    const out = colorIn.toVar();
    TSL.If(lensLayer.shown.greaterThan(0.5), () => {
      const uv = TSL.screenUV, pixel = TSL.vec2(1).div(TSL.screenSize.xy).mul(TSL.screenSize.y.div(1080).mul(LENS.blur));
      let sum = layerIn.sample(uv).mul(0.2) as Node<'vec4'>;
      for (let i = 0; i < 8; i++) {
        const angle = i / 8 * Math.PI * 2;
        sum = sum.add(layerIn.sample(uv.add(pixel.mul(TSL.vec2(Math.cos(angle), Math.sin(angle))))).mul(0.07)) as Node<'vec4'>;
      }
      for (let i = 0; i < 4; i++) {
        const angle = (i + 0.5) / 4 * Math.PI * 2;
        sum = sum.add(layerIn.sample(uv.add(pixel.mul(TSL.vec2(Math.cos(angle), Math.sin(angle)).mul(2)))).mul(0.06)) as Node<'vec4'>;
      }
      const lit = TSL.vec3(sum.r).add(behindIn.mul(LENS.rim).add(TSL.vec3(...LENS.rimFloor)).mul(sum.g)).add(TSL.vec3(...LENS.glint).mul(sum.b));
      out.assign(out.mul(TSL.float(1).sub(sum.a)).add(lit));
    });
    return out;
  });
  return apply(color, layer, behind) as unknown as Node<'vec3'>;
}
