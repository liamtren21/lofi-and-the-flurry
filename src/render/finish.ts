import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { Node, NodeMaterial, NodeUpdateType, QuadMesh, RenderTarget, RendererUtils, type NodeBuilder, type TextureNode, type WebGPURenderer } from 'three/webgpu';
import {handheld} from './device-tier.js';
import {traa} from 'three/addons/tsl/display/TRAANode.js';
import { silhouetteLayer } from './silhouette.js';
import { lensLayer, lensOverlay } from './lens-layer.js';
import { resetPrePassState } from './pre-pass.js';

const idleMaterial = /*@__PURE__*/ new NodeMaterial();
const quad = /*@__PURE__*/ new QuadMesh(idleMaterial);
let rendererState: RendererUtils.RendererState | undefined;

/** The 13-tap downsample from Call of Duty's bloom (Jimenez 2014): smooth, and no flicker from a few bright texels. */
function downsample(source: TextureNode, texel: Node<'vec2'>): Node<'vec4'> {
  const at = (x: number, y: number): Node<'vec4'> => source.sample(TSL.uv().add(texel.mul(TSL.vec2(x, y)))) as Node<'vec4'>;
  const inner = at(-1, 1).add(at(1, 1)).add(at(-1, -1)).add(at(1, -1)).mul(0.125);
  const edges = at(0, 2).add(at(-2, 0)).add(at(2, 0)).add(at(0, -2)).mul(0.0625);
  const corners = at(-2, 2).add(at(2, 2)).add(at(-2, -2)).add(at(2, -2)).mul(0.03125);
  return at(0, 0).mul(0.125).add(inner).add(edges).add(corners) as Node<'vec4'>;
}

/**
 * Extracts HDR highlights from the freshly rendered quarter-res HDR copy with 5 half-texel taps (centre + 4 corners),
 * saving a second 13-tap pass over the full-resolution HDR scene buffer while keeping small bright eyes and flames crisp.
 */
function extractHighlights(quarterSource: TextureNode, quarterTexel: Node<'vec2'>): Node<'vec4'> {
  const tap = (x: number, y: number): Node<'vec3'> => {
    const sample = quarterSource.sample(TSL.uv().add(quarterTexel.mul(TSL.vec2(x, y))));
    const hot = TSL.smoothstep(finish.haloThreshold, finish.haloThreshold.add(0.6), TSL.luminance(sample.rgb));
    return sample.rgb.mul(hot) as Node<'vec3'>;
  };
  const centre = tap(0, 0).mul(0.5);
  const corners = tap(-0.5, -0.5).add(tap(0.5, -0.5)).add(tap(-0.5, 0.5)).add(tap(0.5, 0.5)).mul(0.125);
  return TSL.vec4(centre.add(corners), 1) as Node<'vec4'>;
}

/** Which `SoftCopiesNode` sub-passes must run for the current frame. */
export interface SoftCopiesMask {
  readonly quarter: boolean;
  readonly eighth: boolean;
  readonly highlights: boolean;
}

/**
 * Determines which `SoftCopiesNode` sub-passes are read by `CandleFinishEffect` this frame.
 * TSL consumer branches mirror these exact uniform predicates so skipped targets are never sampled.
 */
export function resolveSoftCopiesMask(
  blur: number,
  glow: number,
  halo: number,
  lensActive: boolean,
  paused: boolean,
): SoftCopiesMask {
  if (paused) return { quarter: false, eighth: false, highlights: false };
  const dof = blur > 0.001;
  const needGlow = glow > 0.001;
  const highlights = halo > 0.001;
  const eighth = dof || needGlow || lensActive;
  const quarter = eighth || highlights;
  return { quarter, eighth, highlights };
}

/**
 * Soft scene copies for depth of field and broad glow, plus filtered highlights for a smooth tight halo. All three
 * passes are small; the halo never samples sharp, displaced copies of an eye or flame from the full frame.
 */
export class SoftCopiesNode extends Node {
  readonly quarter: TextureNode;
  readonly eighth: TextureNode;
  readonly highlights: TextureNode;
  private readonly quarterTarget = new RenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType });
  private readonly eighthTarget = new RenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType });
  private readonly highlightsTarget = new RenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType });
  private readonly sourceTexel = TSL.uniform(new THREE.Vector2());
  private readonly quarterTexel = TSL.uniform(new THREE.Vector2());
  private quarterTextureNode: TextureNode | null = null;
  private quarterMaterial: NodeMaterial | null = null;
  private eighthMaterial: NodeMaterial | null = null;
  private highlightsMaterial: NodeMaterial | null = null;

  constructor(readonly inputNode: TextureNode) {
    super('vec4');
    this.quarterTarget.texture.name = 'Candle finish quarter';
    this.eighthTarget.texture.name = 'Candle finish eighth';
    this.highlightsTarget.texture.name = 'Candle finish highlights';
    this.quarter = TSL.passTexture(this as never, this.quarterTarget.texture) as unknown as TextureNode;
    this.eighth = TSL.passTexture(this as never, this.eighthTarget.texture) as unknown as TextureNode;
    this.highlights = TSL.passTexture(this as never, this.highlightsTarget.texture) as unknown as TextureNode;
    this.updateBeforeType = NodeUpdateType.FRAME;
  }

  override updateBefore(frame: { renderer: unknown }): boolean | undefined {
    if (!this.quarterMaterial || !this.eighthMaterial || !this.highlightsMaterial) return undefined;
    const mask = resolveSoftCopiesMask(
      finish.blur.value,
      finish.glow.value,
      finish.halo.value,
      lensLayer.active,
      finish.paused.value > 0.5,
    );
    if (!mask.quarter && !mask.eighth && !mask.highlights) return undefined;
    const renderer = frame.renderer as WebGPURenderer;
    const image = (this.inputNode.value as THREE.Texture).image as { width: number; height: number };
    const width = Math.max(1, Math.round(image.width / 4)), height = Math.max(1, Math.round(image.height / 4));
    if (mask.quarter && (this.quarterTarget.width !== width || this.quarterTarget.height !== height)) this.quarterTarget.setSize(width, height);
    const eighthW = Math.max(1, width >> 1), eighthH = Math.max(1, height >> 1);
    if (mask.eighth && (this.eighthTarget.width !== eighthW || this.eighthTarget.height !== eighthH)) this.eighthTarget.setSize(eighthW, eighthH);
    if (mask.highlights && (this.highlightsTarget.width !== width || this.highlightsTarget.height !== height)) this.highlightsTarget.setSize(width, height);
    // Reading the full frame with taps two texels apart covers each quarter texel's whole footprint.
    this.sourceTexel.value.set(2 / image.width, 2 / image.height);
    this.quarterTexel.value.set(1 / width, 1 / height);
    rendererState = RendererUtils.resetRendererState(renderer, rendererState as RendererUtils.RendererState);
    try {
      if (mask.quarter) {
        quad.material = this.quarterMaterial; quad.name = 'Candle finish [ quarter ]';
        renderer.setRenderTarget(this.quarterTarget); quad.render(renderer);
      }
      if (mask.eighth) {
        quad.material = this.eighthMaterial; quad.name = 'Candle finish [ eighth ]';
        renderer.setRenderTarget(this.eighthTarget); quad.render(renderer);
      }
      if (mask.highlights) {
        quad.material = this.highlightsMaterial; quad.name = 'Candle finish [ highlights ]';
        renderer.setRenderTarget(this.highlightsTarget); quad.render(renderer);
      }
    } finally {
      quad.material = idleMaterial;
      RendererUtils.restoreRendererState(renderer, rendererState as RendererUtils.RendererState);
      rendererState.renderTarget = null;
    }
    return undefined;
  }

  override setup(builder: NodeBuilder): Node {
    this.quarterTextureNode?.dispose();
    const quarterSource = this.quarterTextureNode = TSL.texture(this.quarterTarget.texture) as unknown as TextureNode;
    this.quarterMaterial ??= new NodeMaterial();
    this.quarterMaterial.contextNode = TSL.context((builder as unknown as { getSharedContext(): unknown }).getSharedContext() as never) as never;
    this.quarterMaterial.fragmentNode = downsample(this.inputNode, this.sourceTexel);
    this.quarterMaterial.name = 'Candle finish quarter';
    this.quarterMaterial.needsUpdate = true;
    this.eighthMaterial ??= new NodeMaterial();
    this.eighthMaterial.fragmentNode = downsample(quarterSource, this.quarterTexel);
    this.eighthMaterial.name = 'Candle finish eighth';
    this.eighthMaterial.needsUpdate = true;
    this.highlightsMaterial ??= new NodeMaterial();
    this.highlightsMaterial.fragmentNode = extractHighlights(quarterSource, this.quarterTexel);
    this.highlightsMaterial.name = 'Candle finish highlights';
    this.highlightsMaterial.needsUpdate = true;
    return this.quarter as unknown as Node;
  }

  override dispose(): void {
    this.quarter.dispose(); this.eighth.dispose(); this.highlights.dispose();
    this.quarterTextureNode?.dispose(); this.quarterTextureNode = null;
    this.quarterTarget.dispose(); this.eighthTarget.dispose(); this.highlightsTarget.dispose();
    this.quarterMaterial?.dispose(); this.eighthMaterial?.dispose(); this.highlightsMaterial?.dispose();
    super.dispose();
  }
}

/** Knobs the game turns at run time (all uniforms: changing them never rebuilds the pipeline). */
export const finish = {
  /** Distance from the lens that is sharp: the Keeper and the crew. */
  focus: TSL.uniform(9),
  /** The camera's clip range, to turn depth back into distance (set from the play camera). */
  near: TSL.uniform(0.3),
  far: TSL.uniform(240),
  /** 0 sharp everywhere … 1 the full miniature look. */
  blur: TSL.uniform(1),
  /**
   * The lens: how out of focus a thing is grows with how far it lies from the focus plane, over its own distance (a
   * thin lens's circle of confusion). Nearer than the focus it starts to soften at `nearBlur.x` and is fully soft at
   * `.y` (the foreground melts into big soft shapes); beyond, it starts at `farBlur.x`, is as soft as it gets at `.y`,
   * and that is at most `.z` (the far woods stay readable).
   */
  nearBlur: TSL.uniform(new THREE.Vector2(0.24, 0.85)),
  farBlur: TSL.uniform(new THREE.Vector3(0.3, 0.74, 0.85)),
  glow: TSL.uniform(0.7),
  threshold: TSL.uniform(0.56),
  /**
   * The filtered halo round bright eyes, flames and hot glints: strength, extraction threshold (above the materials'
   * tone shoulder), and spread at 1080p. The source is already soft before the final filter widens it.
   */
  halo: TSL.uniform(1.3),
  haloThreshold: TSL.uniform(0.95),
  haloRadius: TSL.uniform(2.1),
  vignette: TSL.uniform(0.45),
  /** Colour grade: saturation, and how far shadows lean cool and lights lean warm. */
  saturation: TSL.uniform(1.23),
  split: TSL.uniform(1),
  /** Overall exposure before the tone curve. */
  exposure: TSL.uniform(1.19),
  /** 1 while the pause veil covers the viewport (skips soft-copy sub-passes and their full-res taps). */
  paused: TSL.uniform(0),
};

/**
 * The image's finish, in the pipeline's last fullscreen pass: the near and far woods melt out of focus like a
 * miniature set, bright flames bloom, the corners fall into shadow, and hard edges are softened (the scene pass
 * has no MSAA once post-processing is on). It replaces the engine's bloom so no second scene pass is drawn.
 */
class CandleFinishEffect extends ENGINE.BloomEffect {
  /**
   * The soft copies and pass nodes the finish last composed. The engine rebuilds its pipeline (a new scene or camera,
   * a debug view) without disposing the effect nodes it built, so old copies are let go as new ones are made.
   */
  private readonly passDisposables: { dispose(): void }[] = [];

  private releasePasses(): void {
    for (const node of this.passDisposables) node.dispose();
    this.passDisposables.length = 0;
  }

  override createWebGPUNode(_config: ENGINE.BloomEffectConfig, _context: ENGINE.EffectContext): ENGINE.WebGPUEffectNode {
    return {
      node: TSL.float(0),
      compose: (outputNode: Node, context: ENGINE.WebGPUComposeContext): Node => {
        this.releasePasses();
        const raw = TSL.convertToTexture(outputNode as never) as unknown as TextureNode;
        let scene=raw, motion:TextureNode|undefined;
        const temporal=!handheld() && (context.renderer.backend as {isWebGPUBackend?:boolean}).isWebGPUBackend && !new URLSearchParams(location.search).has('spatial');
        if(temporal){
          const pass=context.scenePass;
          const mrt=pass.getMRT()??TSL.mrt({output:TSL.output});
          pass.setMRT(mrt.merge(TSL.mrt({velocity:TSL.velocity})));
          motion=pass.getTextureNode('velocity') as TextureNode;
          const resolve=traa(raw,context.depthNode as TextureNode,motion,context.camera);
          resolve.maxVelocityLength=44;
          // Compose the temporal sample with the menu camera's horizontal framing.
          const cam=context.camera as THREE.PerspectiveCamera;
          const jitter=resolve as unknown as {setViewOffset(w:number,h:number):void;clearViewOffset():void};
          const begin=jitter.setViewOffset.bind(jitter), end=jitter.clearViewOffset.bind(jitter);
          let framing:typeof cam.view=null, aspect=cam.aspect;
          jitter.setViewOffset=(w,h)=>{
            framing=cam.view?.enabled?{...cam.view}:null;
            aspect=cam.aspect;
            begin(w,h);
            const v=framing;
            if(v && cam.view)cam.setViewOffset(v.fullWidth,v.fullHeight,
              v.offsetX+cam.view.offsetX*v.width/w,v.offsetY+cam.view.offsetY*v.height/h,v.width,v.height);
          };
          jitter.clearViewOffset=()=>{
            end();
            const v=framing;
            if(v)cam.setViewOffset(v.fullWidth,v.fullHeight,v.offsetX,v.offsetY,v.width,v.height);
            if(cam.aspect!==aspect){cam.aspect=aspect;cam.updateProjectionMatrix();}
          };
          scene=(resolve as unknown as {getTextureNode():TextureNode}).getTextureNode();
          this.passDisposables.push(resolve);
        }
        const compact=handheld();
        const moving=motion;
        const blurMotion=!!motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
        const soft = new SoftCopiesNode(scene);
        const layerDisposables: { dispose(): void }[] = [];
        this.passDisposables.push(soft, scene, {
          dispose: () => {
            for (const item of layerDisposables) item.dispose();
            layerDisposables.length = 0;
          },
        });
        const finishStage = TSL.Fn(() => {
          // If Three rebuilds the quad shader without calling compose() again, release previous layer passes cleanly.
          for (const item of layerDisposables) item.dispose();
          layerDisposables.length = 0;
          const uv = TSL.screenUV, texel = TSL.vec2(1).div(TSL.screenSize.xy);
          // Edges: blend a pixel toward its neighbours where the brightness jumps (a few taps of what FXAA does).
          const sharp = scene.sample(uv).toVar('finishSharp') as Node<'vec4'>;
          const north = scene.sample(uv.add(texel.mul(TSL.vec2(0, 1)))), south = scene.sample(uv.sub(texel.mul(TSL.vec2(0, 1))));
          const east = scene.sample(uv.add(texel.mul(TSL.vec2(1, 0)))), west = scene.sample(uv.sub(texel.mul(TSL.vec2(1, 0))));
          const lumaN = TSL.luminance(north.rgb), lumaS = TSL.luminance(south.rgb), lumaE = TSL.luminance(east.rgb), lumaW = TSL.luminance(west.rgb);
          const lumaC = TSL.luminance(sharp.rgb);
          const contrast = TSL.max(TSL.max(lumaN, lumaS), TSL.max(TSL.max(lumaE, lumaW), lumaC)).sub(TSL.min(TSL.min(lumaN, lumaS), TSL.min(TSL.min(lumaE, lumaW), lumaC)));
          const neighbours = north.rgb.add(south.rgb).add(east.rgb).add(west.rgb).mul(0.25);
          const smoothed = TSL.mix(sharp.rgb, neighbours, TSL.smoothstep(0.04, 0.22, contrast).mul(temporal?.08:.23)).toVar('finishSmoothed') as Node<'vec3'>;
          // Out of focus: a narrow sharp band round the crew, the foreground and the far woods soft like a miniature set's.
          const depthTex = context.depthNode as TextureNode;
          const distanceOf = (depthVal: Node<'float'>): Node<'float'> => TSL.perspectiveDepthToViewZ(depthVal, finish.near, finish.far).negate() as Node<'float'>;
          const nearness = (distVal: Node<'float'>): Node<'float'> =>
            TSL.smoothstep(finish.nearBlur.x, finish.nearBlur.y, finish.focus.sub(distVal).div(distVal.max(0.05)).max(0)) as Node<'float'>;
          const depth = (depthTex.sample(uv).r as Node<'float'>).toVar('finishDepth');
          const distance = distanceOf(depth).toVar('finishDistance');
          const color = smoothed.toVar('finishColor');
          const nearRgb = smoothed.toVar('finishNear');
          const wideRgb = smoothed.toVar('finishWide');
          // Dynamically uniform predicates matching `SoftCopiesNode.updateBefore` so skipped sub-passes are never sampled.
          const active = finish.paused.lessThan(0.5);
          const dofOn = active.and(finish.blur.greaterThan(0.001));
          const glowOn = active.and(finish.glow.greaterThan(0.001));
          const haloOn = active.and(finish.halo.greaterThan(0.001));
          const lensOn = active.and(lensLayer.shown.greaterThan(0.5));
          TSL.If(dofOn.or(glowOn), () => {
            nearRgb.assign(soft.quarter.sample(uv).rgb);
          });
          TSL.If(dofOn.or(glowOn).or(lensOn), () => {
            // The eighth copy is upscaled with a 3x3 tent: round, soft discs of light, no blocky stair-steps.
            const eighthTexel = texel.mul(6);
            if(compact)wideRgb.assign(soft.eighth.sample(uv).rgb);else{
            let wide = soft.eighth.sample(uv).mul(4);
            for (const [x, y, weight] of [[1, 0, 2], [-1, 0, 2], [0, 1, 2], [0, -1, 2], [1, 1, 1], [-1, 1, 1], [1, -1, 1], [-1, -1, 1]]) {
              wide = wide.add(soft.eighth.sample(uv.add(eighthTexel.mul(TSL.vec2(x, y)))).mul(weight));
            }
            wideRgb.assign(wide.mul(1 / 16).rgb);
            }
          });
          TSL.If(dofOn, () => {
            const behind = TSL.smoothstep(finish.farBlur.x, finish.farBlur.y, distance.sub(finish.focus).div(distance).max(0)).mul(finish.farBlur.z);
            // In front, the blur spreads past the thing's own edge (a fern in front of the crew is soft at its rim, not cut
            // out sharp): the nearest blur in a small ring round the pixel counts too.
            const ring = texel.mul(TSL.screenSize.y.div(1080).mul(9));
            let before: Node<'float'> = nearness(distance);
            for (const [x, y] of compact?[[1,0],[-.5,.866],[-.5,-.866]]:[[1, 0], [0.5, 0.866], [-0.5, 0.866], [-1, 0], [-0.5, -0.866], [0.5, -0.866]]) {
              before = TSL.max(before, nearness(distanceOf(depthTex.sample(uv.add(ring.mul(TSL.vec2(x, y)))).r as Node<'float'>)).mul(0.85)) as Node<'float'>;
            }
            // The sky writes no depth: keep it only half soft, so the moon stays a moon and not a smudge.
            const sky = TSL.step(0.99999, depth);
            const blur = TSL.max(behind, before).mul(finish.blur.mul(.46)).mul(TSL.float(1).sub(sky.mul(0.55)));
            // Softening first through the quarter copy, then (the foreground and the far distance) into the wide eighth one.
            const defocused = TSL.mix(nearRgb, wideRgb, TSL.smoothstep(0.4, 1, blur));
            color.assign(TSL.mix(color, defocused, TSL.smoothstep(0.02, 0.55, blur)));
          });
          TSL.If(glowOn, () => {
            // Glow from the soft copies' bright parts: a tight halo and a wide one.
            const bright = (sample: Node<'vec3'>): Node<'vec3'> => sample.mul(TSL.smoothstep(finish.threshold, finish.threshold.add(0.35), TSL.luminance(sample))) as Node<'vec3'>;
            color.addAssign(bright(nearRgb).mul(0.6).add(bright(wideRgb).mul(0.95)).mul(TSL.vec3(1, 0.72, 0.44)).mul(finish.glow.mul(.65)));
          });
          TSL.If(haloOn, () => {
            // A 3x3 tent over prefiltered highlights gives a continuous halo, without duplicate eye-shaped edges.
            const spread = texel.mul(TSL.screenSize.y.div(1080).mul(finish.haloRadius).mul(2));
            let halo = soft.highlights.sample(uv).rgb.mul(compact?.5:.25);
            for (const [x, y, weight] of compact?[[1,0,.125],[-1,0,.125],[0,1,.125],[0,-1,.125]]:[[1, 0, 0.125], [-1, 0, 0.125], [0, 1, 0.125], [0, -1, 0.125], [1, 1, 0.0625], [-1, 1, 0.0625], [1, -1, 0.0625], [-1, -1, 0.0625]]) {
              halo = halo.add(soft.highlights.sample(uv.add(spread.mul(TSL.vec2(x, y)))).rgb.mul(weight));
            }
            // (Amber: a flame's halo glows orange round its yellow heart.)
            color.addAssign(halo.mul(finish.halo.mul(.67)).mul(TSL.vec3(2.4, 1.68, 0.96)));
          });
          // The Keeper and the Wicks hidden behind something show through it as their own shadowed shapes.
          // Short, bounded shutter. Reject camera cuts and depth discontinuities.
          if(moving&&blurMotion){
            const velocity=moving.sample(uv).xy.mul(TSL.vec2(.5,-.5)).toVar();
            const speed=velocity.mul(TSL.screenSize.xy).length().toVar();
            const shutter=velocity.mul(TSL.float(.095).min(TSL.float(2).div(speed.max(1))));
            const tap=(sign:number)=>{
              const q=uv.add(shutter.mul(sign));
              const gap=distanceOf(depthTex.sample(q).r as Node<'float'>).sub(distance).abs();
              return TSL.mix(scene.sample(q).rgb,sharp.rgb,TSL.smoothstep(.08,.38,gap));
            };
            const blur=tap(1).add(tap(-1)).mul(.5);
            const weight=TSL.smoothstep(2,9,speed).mul(TSL.smoothstep(24,55,speed).oneMinus()).mul(.16);
            color.addAssign(blur.sub(sharp.rgb).mul(weight));
          }
          // Depth-paired obscurance: a smooth plane cancels, a concave corner darkens.
          const ao=TSL.float(0).toVar();
          const radius=texel.mul(TSL.screenSize.y.mul(.08).div(distance.max(.5)).clamp(1.5,10));
          for(const [x,y] of compact?[[.85,.26],[-.26,.85]]:[[1,.27],[-.27,1],[.37,-.31],[.31,.37]]){
            const delta=radius.mul(TSL.vec2(x,y));
            const a=distance.sub(distanceOf(depthTex.sample(uv.add(delta)).r as Node<'float'>));
            const b=distance.sub(distanceOf(depthTex.sample(uv.sub(delta)).r as Node<'float'>));
            const range=TSL.smoothstep(.16,.56,a.abs().max(b.abs())).oneMinus();
            ao.addAssign(TSL.smoothstep(.013,.15,a.add(b)).mul(range));
          }
          color.mulAssign(ao.mul(compact?-.167:-.095).add(1));
          const air=TSL.float(1).sub(TSL.exp(distance.sub(7).max(0).mul(-.022))).mul(TSL.smoothstep(.9996,1,depth).oneMinus());
          color.assign(TSL.mix(color,TSL.vec3(.115,.154,.33),air.mul(.62)));
          color.assign(silhouetteLayer(color, scene, context.camera, distance, depth, layerDisposables));
          // What crawls on the glass of the lens, over it all and out of focus (lit at its edges by the scene behind it).
          color.assign(lensOverlay(color, scene, wideRgb, layerDisposables));
          // Grade: exposure, richer colour, a faint cool in the deepest shadows (the dark stays a warm, inky brown
          // like the concept art's, not blue), amber in the lights, and a gentle S-curve in perceptual space.
          color.assign(color.mul(finish.exposure));
          const luma = TSL.luminance(color);
          color.assign(TSL.mix(TSL.vec3(luma), color, finish.saturation.mul(.92)));
          const tone = TSL.mix(TSL.mix(TSL.vec3(0.97, 0.97, 1.04), TSL.vec3(1.1, 0.98, 0.84), TSL.smoothstep(0.015, 0.12, luma)),
            TSL.vec3(1.06, 1.0, 0.9), TSL.smoothstep(0.25, 0.6, luma));
          color.assign(color.mul(TSL.mix(TSL.vec3(1), tone, finish.split)).max(0));
          // Local contrast under the film shoulder keeps knitted edges readable at phone scale.
          const micro=sharp.rgb.sub(nearRgb).clamp(-.095,.095);
          color.addAssign(micro.mul(.22).mul(TSL.smoothstep(.04,.32,luma)));
          const hdr=color.max(0).mul(TSL.vec3(.642,.71,.913)).pow(1.16).toVar();
          const film=(x:Node<'vec3'>)=>x.mul(x.mul(2.51).add(.03)).div(x.mul(x.mul(2.43).add(.59)).add(.14));
          const Y=TSL.luminance(hdr).max(.0001).toVar();
          const mapped=TSL.mix(hdr.mul(film(TSL.vec3(Y)).div(Y)),film(hdr),.74);
          // Compress residual out-of-gamut peaks toward white instead of clipping red cloth.
          const peak=mapped.r.max(mapped.g).max(mapped.b).max(1);
          color.assign(mapped.div(peak).mul(TSL.vec3(.994,.98,1)).add(TSL.vec3(.002,.004,.012)));
          // Corners sink into the night.
          const offset = uv.sub(0.5).mul(TSL.vec2(TSL.screenSize.x.div(TSL.screenSize.y), 1));
          color.assign(color.mul(TSL.float(1).sub(TSL.smoothstep(0.35, 1.05, offset.length()).mul(finish.vignette))));
          return TSL.vec4(color, sharp.a);
        });
        return finishStage() as unknown as Node;
      },
    };
  }

  override applyWebGPUConfig(): void { /* Driven by the `finish` uniforms. */ }
  override dispose(): void { this.releasePasses(); super.dispose(); }
}

/** Release the finish's render targets when a session ends. */
export function uninstallFinish(world: ENGINE.World | null | undefined): void {
  const manager = world?.postProcessManager;
  const current = manager?.getEffect(ENGINE.PostProcessPass.Bloom);
  if (current instanceof CandleFinishEffect) {
    current.dispose();
    manager?.unregisterEffect(ENGINE.PostProcessPass.Bloom);
  }
  finish.paused.value = 0;
  rendererState = undefined;
  resetPrePassState();
}

/** Swap the engine's bloom for the candle finish once the pipeline exists; true when done. */
export function installFinish(world: ENGINE.World): boolean {
  const manager = world.postProcessManager;
  const current = manager.getEffect(ENGINE.PostProcessPass.Bloom);
  if (!current) return false;
  if (!(current instanceof CandleFinishEffect)) {
    manager.unregisterEffect(ENGINE.PostProcessPass.Bloom);
    manager.registerEffect(new CandleFinishEffect());
  }
  // `selectiveEmissive` keeps the pipeline from drawing the scene a second time as a bloom source; the finish
  // reads the scene pass itself. Our materials do their own tone curve: no tone mapping, and the finish smooths edges.
  // KI-30: keep `mode: THREE.NoToneMapping` and `exposure: 1` explicit while ToneMapping is disabled so
  // `WebGPUPipeline.applyPostProcessRendererToneMappingState()` leaves `renderer.toneMapping = NoToneMapping`
  // instead of reverting to `DefaultPostprocessEffectConfigs[ToneMapping]` (`LinearToneMapping` @ exposure 0.3).
  // `AntiAliasing` stays disabled because `CandleFinishEffect` smooths edges inline and writes straight to the swapchain.
  world.updatePostProcessConfiguration({
    effects: [
      { type: ENGINE.PostProcessPass.Bloom, enabled: true, selectiveEmissive: true, ignoreBackground: false } as ENGINE.BloomEffectConfig,
      { type: ENGINE.PostProcessPass.ToneMapping, enabled: false, mode: THREE.NoToneMapping, exposure: 1, skipNonToneMappedMaterials: false } as ENGINE.ToneMappingEffectConfig,
      { type: ENGINE.PostProcessPass.AntiAliasing, enabled: false } as ENGINE.AntiAliasingEffectConfig,
    ],
  });
  world.setPostProcessingEnabled(true);
  return true;
}
