import * as THREE from 'three';
import * as TSL from 'three/tsl';
import { MeshBasicNodeMaterial, RenderTarget, type Node, type TextureNode, type WebGPURenderer } from 'three/webgpu';
import { PrePassNode } from './pre-pass.js';
import { handheld } from './device-tier.js';
import { warmUp } from './instanced.js';

/**
 * The Keeper and the Wicks seen through what stands in front of them, as a soft golden outline each (Oct 6 2026,
 * Ricardo: "just the golden outlines, and a bit blurred, less sharp"; a dark filled shape before). How far in front of
 * them something must stand to hide them (metres; `foot` near their feet, so the grass at their feet never counts), the
 * heights above their feet over which that eases (metres), how far from the lens they still show (metres, fading out),
 * and the outline: a band along the shape's edge inside it and a fainter glow just outside, `width` and `spread` pixels
 * at 1080p (two rings of taps, so it blurs rather than draws a line), in a warm gold (the Keeper's a touch deeper).
 */
const SILHOUETTE = {
  bias: 0.3, foot: 1.0, footHeight: [0.1, 0.38], fade: [22, 34],
  /**
   * What hides a figure must stand this high above the ground where the lens meets it (metres, eased over the pair):
   * grass, flowers, low plants and stones in front of the crew never outline it (Oct 14 2026, Ricardo: "the outline
   * system, we love. But we now see it for everything! Could we not outline our party through grass").
   */
  occluder: [0.45, 0.75],
  /**
   * The bare ground hides a figure all the same (Oct 14 2026, Ricardo: "the terrain (without the foliage) should count"):
   * a pixel within `soil` metres (full … none) of the soil as its mesh draws it (`silhouettes.ground` is
   * `groundExact`; its half-float heights are good to about a centimetre) is the ground itself, a crest or a bank
   * between the lens and the crew. Grass, flowers and stones stand above it.
   */
  soil: [0.035, 0.07],
  width: 2.2, spread: 5.6, glow: 0.7,
  /**
   * The mask's size as a share of the scene's image (1 full, 0.5 half: a quarter of the pixels). The finish samples it by
   * screen position with offsets in screen pixels, so the outline's width does not change; its edge steps in coarser
   * texels (the mask is read unfiltered: a distance cannot be blended across an edge).
   */
  scale: (handheld() ? 0.5 : 1) as number,
  keeper: { rim: [0.95, 0.62, 0.24] },
  wick: { rim: [1.0, 0.74, 0.3] },
} as const;

/**
 * Maximum mask height on >1080p desktop viewports: keeps 1080p texel density (2.2-texel inner ring, 5.6-texel outer
 * ring) without rasterizing a 1440p/4K mask target or dropping discontinuously to half-height right above 1080p.
 */
export const SILHOUETTE_MAX_HEIGHT = 1080;

/** Computes the silhouette mask target dimensions, smoothly capping >1080p desktop targets at 1080p density. */
export function resolveSilhouetteMaskSize(
  width: number,
  height: number,
  scale: number,
  override = false,
): { width: number; height: number } {
  const effectiveScale = !override && scale > 0.5 && height > SILHOUETTE_MAX_HEIGHT
    ? Math.max(0.5, Math.min(scale, SILHOUETTE_MAX_HEIGHT / height))
    : scale;
  return {
    width: Math.max(1, Math.round(width * effectiveScale)),
    height: Math.max(1, Math.round(height * effectiveScale)),
  };
}

/**
 * The hour's goal outlined the same way (Oct 14 2026, Ricardo: "please also improve the highlight for goals"; an
 * inverted hull before, a thick striped band in metres that read as a flat ring up close, ringed the ground under a
 * pumpkin and thinned to nothing far off): a soft warm-white rim along its own edge (`inner`) and a halo just outside
 * it (`glow`), the same width in pixels at any distance, and a faint warm sheen over all of it (`sheen`), breathing
 * (`SilhouetteMask.goalPulse`); seen through what stands in front of it, fainter (`through`), so it can be found; gone
 * past `fade` metres.
 */
export const GOAL_OUTLINE = { rim: [1.0, 0.84, 0.5], inner: 1.9, glow: 1.35, sheen: 0.11, through: 0.45, fade: [42, 64] } as const;

/** What kind of figure a pixel of the mask belongs to (its whole part, plus the height above its feet); a goal's is `goal`. */
const KIND = { wick: 0, keeper: 2, goal: 4 } as const;

/** A goal in the mask (`SilhouetteMask.addGoal`): drawn while `active`. */
export interface GoalHighlight { active: boolean; dispose(): void }

interface Figure {
  readonly root: THREE.Object3D;
  readonly floor: { value: number };
  readonly proxies: { source: THREE.Mesh; proxy: THREE.Mesh }[];
}

/**
 * The figures' front surfaces, drawn on their own each frame into a small target (only their nearest surface: the box
 * behind the Keeper's body or a Wick behind another is never there), with how far each pixel is from the lens and how
 * high above its feet it is. The finish compares that distance with the scene's depth: wherever the scene is nearer, the
 * figure is hidden there and shows as one flat shadow shape with a rim round its outline (`silhouetteLayer`).
 * Proxies share the figures' geometry and vertex motion (the cloak's flutter, the hood's swing, every Wick's pose).
 */
export class SilhouetteMask {
  readonly scene = new THREE.Scene();
  readonly target = new RenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: true });
  /** 0 hides every silhouette (a cutscene), 1 shows them; eased by the game toward `enabled` (false: none at all). */
  readonly strength = TSL.uniform(1);
  /** The mask's size as a share of the image (`SILHOUETTE.scale`), to try in a running game. */
  get scale(): number { return SILHOUETTE.scale; }
  set scale(value: number) { (SILHOUETTE as { scale: number }).scale = value; this.scaleOverride = true; }
  enabled = true;
  /** The ground's height under a world position (the night's `groundAt`), for `SILHOUETTE.occluder`; set before the finish is built. */
  ground: ((position: Node<'vec3'>) => Node<'float'>) | null = null;
  private readonly figures: Figure[] = [];
  private readonly crowds: { source: THREE.InstancedMesh; proxy: THREE.InstancedMesh }[] = [];
  /** What stands in front of the crew without hiding them from the player (`addHoles`). */
  private readonly holes: { source: THREE.Mesh; proxy: THREE.Mesh }[] = [];
  /** The goals (`addGoal`), each with its proxies. */
  private readonly goals: { highlight: GoalHighlight; proxies: { source: THREE.Mesh; proxy: THREE.Mesh }[] }[] = [];
  /** The goals' rim breathing (0..1), set each frame by the game. */
  readonly goalPulse = TSL.uniform(1);
  private cleared = false;
  private scaleOverride = false;

  constructor() {
    this.scene.name = 'Silhouette mask';
    this.target.texture.name = 'Silhouette mask';
    this.target.texture.minFilter = THREE.NearestFilter; this.target.texture.magFilter = THREE.NearestFilter;
    this.target.texture.generateMipmaps = false;
  }

  /** The Keeper: every mesh under `root` (but those marked `userData.silhouette === false`). Returns a dispose. */
  addFigure(root: THREE.Object3D): () => void {
    const floor = TSL.uniform(0), figure: Figure = { root, floor, proxies: [] };
    const materials = new Map<Node | null, MeshBasicNodeMaterial>();
    root.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.silhouette === false) return;
      const source = mesh.material as MeshBasicNodeMaterial, position = source.positionNode ?? null;
      let material = materials.get(position);
      if (!material) {
        material = maskMaterial(position, TSL.positionWorld.y.sub(floor), KIND.keeper, source.side);
        materials.set(position, material);
      }
      const proxy = proxyOf(mesh, material, 'Figure');
      proxy.name = `${mesh.name || 'Figure'} silhouette`;
      proxy.matrixAutoUpdate = false; proxy.matrixWorldAutoUpdate = false; proxy.frustumCulled = false;
      this.scene.add(proxy);
      figure.proxies.push({ source: mesh, proxy });
    });
    this.figures.push(figure);
    return () => {
      for (const { proxy } of figure.proxies) { proxy.removeFromParent(); proxy.dispatchEvent({ type: 'dispose' }); }
      for (const material of materials.values()) material.dispose();
      this.figures.splice(this.figures.indexOf(figure), 1);
    };
  }

  /**
   * The crew: one instanced draw, posed by `position` (its material's own vertex node), `height` metres above its feet;
   * `geometry` a coarser stand-in for the source's own, carrying the same per-instance streams. An instance whose
   * `alive` (per instance) is out is not drawn here (Oct 14 2026, Ricardo: a Wick put out or lost "we still see their
   * outline. Which doesn't make sense").
   */
  addCrowd(source: THREE.InstancedMesh, position: Node, height: Node<'float'>, geometry: THREE.BufferGeometry = source.geometry, alive: Node<'float'> | null = null): () => void {
    const shown = alive ? (position as Node<'vec3'>).mul(TSL.step(0.05, alive)) : position;
    const material = maskMaterial(shown, height, KIND.wick, (source.material as THREE.Material).side);
    const proxy = new THREE.InstancedMesh(geometry, material, 0);
    proxy.instanceMatrix = source.instanceMatrix;
    proxy.name = `${source.name} silhouette`;
    proxy.matrixAutoUpdate = false; proxy.matrixWorldAutoUpdate = false; proxy.frustumCulled = false; proxy.count = 0;
    this.scene.add(proxy);
    const entry = { source, proxy };
    this.crowds.push(entry);
    return () => {
      disposeProxy(proxy);
      material.dispose();
      this.crowds.splice(this.crowds.indexOf(entry), 1);
    };
  }

  /**
   * The foes (the Gloam, its brood, the crows, the Snuffer): every opaque mesh under `root` (but those marked
   * `userData.silhouette === false`) drawn into the mask as a hole, no distance in it, so a figure behind one shows no
   * outline there (Oct 14 2026, Ricardo: "and also not through enemies"). Shares their geometry, vertex motion,
   * skeletons and instances. Returns a dispose.
   */
  addHoles(root: THREE.Object3D): () => void {
    const entries: { source: THREE.Mesh; proxy: THREE.Mesh }[] = [], materials = new Map<string, MeshBasicNodeMaterial>();
    root.traverse(object => {
      const mesh = object as THREE.Mesh, source = mesh.material as MeshBasicNodeMaterial;
      if (!mesh.isMesh || mesh.userData.silhouette === false || Array.isArray(source) || source.transparent) return;
      const position = source.positionNode ?? null, key = `${position?.id ?? -1}:${source.side}`;
      let material = materials.get(key);
      if (!material) { material = maskMaterial(position, TSL.float(0), 0, source.side, true); materials.set(key, material); }
      const proxy = proxyOf(mesh, material, `${mesh.name || 'Foe'} hole`);
      this.scene.add(proxy);
      entries.push({ source: mesh, proxy });
    });
    this.holes.push(...entries);
    return () => {
      for (const entry of entries) { disposeProxy(entry.proxy); this.holes.splice(this.holes.indexOf(entry), 1); }
      for (const material of materials.values()) material.dispose();
    };
  }

  /**
   * A goal: every opaque mesh in `meshes` (and under them) drawn into the mask as a goal while its handle is `active`
   * (or in the warm-up, so its shader compiles behind the cover). An instanced one draws only the instances whose
   * `goal` attribute is above 0 (`GoalOutline`). Shares geometry, vertex motion (and the per-mesh values it reads,
   * `userData`), skeletons, instances and an alpha-cut shape. (Not for thorns: their cards' painted canes are all gaps
   * and fringe, which the rim traced as a gold scribble however loosely cut; `GoalRing` marks those.)
   */
  addGoal(meshes: readonly THREE.Object3D[]): GoalHighlight {
    const proxies: { source: THREE.Mesh; proxy: THREE.Mesh }[] = [], materials: MeshBasicNodeMaterial[] = [];
    for (const root of meshes) {
      root.traverse(object => {
        const mesh = object as THREE.Mesh, source = mesh.material as MeshBasicNodeMaterial;
        if (!mesh.isMesh || mesh.userData.silhouette === false || Array.isArray(source) || source.transparent) return;
        const instanced = (mesh as THREE.InstancedMesh).isInstancedMesh ? mesh as THREE.InstancedMesh : null;
        const material = goalMaterial(source, !!instanced && !!mesh.geometry.getAttribute('goal'));
        materials.push(material);
        const proxy = proxyOf(mesh, material, `${mesh.name || 'Goal'} goal`);
        this.scene.add(proxy);
        proxies.push({ source: mesh, proxy });
      });
    }
    const entry = { highlight: { active: false, dispose: () => {
      for (const { proxy } of proxies) disposeProxy(proxy);
      for (const material of materials) material.dispose();
      this.goals.splice(this.goals.indexOf(entry), 1);
    } }, proxies };
    this.goals.push(entry);
    return entry.highlight;
  }

  /** Hidden and already cleared: `render` would do nothing. */
  get idle(): boolean { return this.strength.value <= 0.001 && this.cleared; }

  /** Shrink the mask target and drop session references when a session ends. */
  reset(): void {
    this.ground = null;
    this.strength.value = 1;
    this.goalPulse.value = 1;
    this.enabled = true;
    for (const child of [...this.scene.children]) disposeProxy(child);
    this.figures.length = 0;
    this.crowds.length = 0;
    this.holes.length = 0;
    this.goals.length = 0;
    if (this.target.width !== 1 || this.target.height !== 1) this.target.setSize(1, 1);
    this.target.dispose();
    this.cleared = false;
    this.scaleOverride = false;
  }

  /** Draw the figures' front surfaces at the size of the scene's image (capped at 1080p density on >1080p desktop). */
  render(renderer: WebGPURenderer, camera: THREE.Camera, width: number, height: number): void {
    const active = this.strength.value > 0.001;
    if (!active && this.cleared) return;
    if (active) {
      const size = resolveSilhouetteMaskSize(width, height, SILHOUETTE.scale, this.scaleOverride);
      if (this.target.width !== size.width || this.target.height !== size.height) {
        this.target.setSize(size.width, size.height);
        this.cleared = false;
      }
    }
    const shown = active && this.sync();
    if (!shown && this.cleared) return;
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    if (shown) renderer.render(this.scene, camera); else renderer.clear();
    this.cleared = !shown;
  }

  /** Move every proxy onto its figure; false when nothing is there to draw. */
  private sync(): boolean {
    let any = false;
    for (const figure of this.figures) {
      figure.root.updateWorldMatrix(true, false);
      figure.floor.value = figure.root.matrixWorld.elements[13];
      for (const { source, proxy } of figure.proxies) {
        proxy.visible = shownInWorld(source);
        if (!proxy.visible) continue;
        follow(source, proxy);
        any = true;
      }
    }
    for (const { source, proxy } of this.crowds) {
      proxy.count = source.count;
      proxy.visible = source.count > 0 && shownInWorld(source);
      if (!proxy.visible) continue;
      proxy.matrix.copy(source.matrixWorld); proxy.matrixWorld.copy(source.matrixWorld);
      any = true;
    }
    const anyGoal = this.syncGoals();
    // (The holes only when some figure is there to be cut.)
    for (const { source, proxy } of this.holes) {
      const instanced = (source as THREE.InstancedMesh).isInstancedMesh ? source as THREE.InstancedMesh : null;
      if (instanced) (proxy as THREE.InstancedMesh).count = instanced.count;
      // (An empty pool's hole still drawn in the warm-up, so its shader compiles behind the cover.)
      proxy.visible = any && (!instanced || instanced.count > 0 || warmUp.on) && shownInWorld(source);
      if (proxy.visible) follow(source, proxy);
    }
    return any || anyGoal;
  }

  /** Move every active goal's proxies onto it; whether any is drawn. */
  private syncGoals(): boolean {
    let any = false;
    for (const { highlight, proxies } of this.goals) {
      for (const { source, proxy } of proxies) {
        const instanced = (source as THREE.InstancedMesh).isInstancedMesh ? source as THREE.InstancedMesh : null;
        if (instanced) (proxy as THREE.InstancedMesh).count = instanced.count > 0 ? instanced.count : warmUp.on ? Math.min(1, instanced.instanceMatrix.count) : 0;
        proxy.visible = (highlight.active || warmUp.on) && (!instanced || (proxy as THREE.InstancedMesh).count > 0) && shownInWorld(source);
        if (!proxy.visible) continue;
        follow(source, proxy);
        // (The values a shared material reads per mesh: a thorn knot's heat and fall.)
        Object.assign(proxy.userData, source.userData);
        any = true;
      }
    }
    return any;
  }
}

const DETACHED_MATRIX = new THREE.InstancedBufferAttribute(new Float32Array(16), 16);

/** Detaches shared `instanceMatrix` before firing `dispose` so the source `InstancedMesh` keeps its GPU buffer. */
function disposeProxy(proxy: THREE.Object3D): void {
  proxy.removeFromParent();
  if ((proxy as THREE.InstancedMesh).isInstancedMesh) {
    (proxy as THREE.InstancedMesh).instanceMatrix = DETACHED_MATRIX;
    (proxy as THREE.InstancedMesh).dispose();
    return;
  }
  proxy.dispatchEvent({ type: 'dispose' });
}

/**
 * A stand-in for `mesh` in the mask, drawn with `material`: the same geometry, its skeleton or its instances (none drawn
 * until it is synced). Hidden, and placed by hand (`follow`).
 */
function proxyOf(mesh: THREE.Mesh, material: THREE.Material, name: string): THREE.Mesh {
  let proxy: THREE.Mesh;
  // (A mesh may carry a coarser stand-in for the mask, `userData.maskGeometry`: the mask only needs its outline.)
  const geometry = (mesh.userData.maskGeometry as THREE.BufferGeometry | undefined) ?? mesh.geometry;
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
    const skinned = mesh as THREE.SkinnedMesh, own = new THREE.SkinnedMesh(mesh.geometry, material);
    own.bind(skinned.skeleton, skinned.bindMatrix); own.bindMode = skinned.bindMode;
    proxy = own;
  } else if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
    const instanced = mesh as THREE.InstancedMesh, own = new THREE.InstancedMesh(geometry, material, 0);
    own.instanceMatrix = instanced.instanceMatrix; own.count = 0;
    proxy = own;
  } else proxy = new THREE.Mesh(geometry, material);
  proxy.name = name;
  proxy.matrixAutoUpdate = false; proxy.matrixWorldAutoUpdate = false; proxy.frustumCulled = false; proxy.visible = false;
  return proxy;
}

/** Put a `proxyOf` where its mesh is drawn (a skin bound to its mesh follows it through the inverse bind, which only the mesh's own update keeps). */
function follow(source: THREE.Mesh, proxy: THREE.Mesh): void {
  proxy.matrix.copy(source.matrixWorld); proxy.matrixWorld.copy(source.matrixWorld);
  if ((source as THREE.SkinnedMesh).isSkinnedMesh) {
    const skinned = source as THREE.SkinnedMesh, own = proxy as THREE.SkinnedMesh;
    own.bindMatrix.copy(skinned.bindMatrix); own.bindMatrixInverse.copy(skinned.bindMatrixInverse);
  }
}

/** Visible, and so is everything it hangs from (the Keeper's box can be hidden, the whole Keeper in a cutscene). */
function shownInWorld(object: THREE.Object3D): boolean {
  for (let at: THREE.Object3D | null = object; at; at = at.parent) if (!at.visible) return false;
  return true;
}

/**
 * The mask's material: the figure's own vertex motion; out go the distance from the lens and kind + height (a hole:
 * nothing, but it stands in front of what is behind it).
 */
function maskMaterial(position: Node | null, height: Node<'float'>, kind: number, side: THREE.Side, hole = false): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ name: hole ? 'Silhouette hole' : 'Silhouette mask', side });
  material.toneMapped = false; material.fog = false;
  if (position) material.positionNode = position;
  material.fragmentNode = hole ? TSL.vec4(0, 0, 0, 1) : TSL.vec4(TSL.positionView.z.negate(), height.clamp(0, 0.99).add(kind), 0, 1);
  return material;
}

/**
 * A goal's mask material: its source's vertex motion and alpha-cut shape (`opacityNode`, `alphaTest`); an instance whose
 * `goal` is 0 (`instanced`) collapses to nothing. Out go the distance from the lens and the goal's kind.
 */
function goalMaterial(source: MeshBasicNodeMaterial, instanced: boolean): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ name: 'Silhouette goal', side: source.side });
  material.toneMapped = false; material.fog = false;
  const position = (source.positionNode ?? TSL.positionLocal) as Node<'vec3'>;
  if (instanced || source.positionNode) material.positionNode = instanced ? position.mul(TSL.step(0.001, TSL.attribute<'float'>('goal', 'float'))) : position;
  // (Through the colour, not a fragment node, so the alpha cut still discards.)
  material.colorNode = TSL.vec3(TSL.positionView.z.negate(), KIND.goal + 0.5, 0);
  if (source.opacityNode && source.alphaTest > 0) { material.opacityNode = source.opacityNode; material.alphaTest = source.alphaTest; }
  return material;
}

/**
 * How much what the scene shows at this pixel (`depth`, the scene's own) can hide a figure: 1 standing
 * `SILHOUETTE.occluder` above the ground or lying on it (`SILHOUETTE.soil`: the ground itself), 0 between (grass,
 * flowers, stones).
 */
function occluding(camera: THREE.Camera, depth: Node<'float'>): Node<'float'> {
  const ground = silhouettes.ground;
  if (!ground) return TSL.float(1);
  const inverse = TSL.uniform(new THREE.Matrix4()).onRenderUpdate(() => (camera as THREE.PerspectiveCamera).projectionMatrixInverse);
  const world = TSL.uniform(new THREE.Matrix4()).onRenderUpdate(() => camera.matrixWorld);
  const point = world.mul(TSL.vec4(TSL.getViewPosition(TSL.screenUV, depth, inverse), 1)).xyz;
  const above = point.y.sub(ground(point));
  const soil = TSL.float(1).sub(TSL.smoothstep(SILHOUETTE.soil[0], SILHOUETTE.soil[1], above.abs()));
  return TSL.max(soil, TSL.smoothstep(SILHOUETTE.occluder[0], SILHOUETTE.occluder[1], above)) as Node<'float'>;
}

/** The one mask every figure draws into. */
export const silhouettes = new SilhouetteMask();

/**
 * The hidden figures laid over the finished colour as soft golden outlines: where the mask has a figure and the scene
 * stands more than the bias in front of it (more near its feet), the pixels near the shape's own edge (the figure's
 * outline, not the edge of what hides it) glow, most at the edge and fading inward over two rings of taps; just outside
 * the shape a fainter glow, where hidden figure lies within the outer ring.
 */
export function silhouetteLayer(
  color: Node<'vec3'>,
  source: TextureNode,
  camera: THREE.Camera,
  sceneDistance: Node<'float'>,
  sceneDepth: Node<'float'>,
  disposables?: { dispose(): void }[],
): Node<'vec3'> {
  const pass = new PrePassNode(source, silhouettes.target.texture, (renderer, width, height) => silhouettes.render(renderer, camera, width, height), () => silhouettes.idle);
  disposables?.push(pass);
  const mask = pass.texture;
  const apply = TSL.Fn(([colorIn, maskIn, distanceIn, depthIn]: [Node<'vec3'>, TextureNode, Node<'float'>, Node<'float'>]) => {
    const out = colorIn.toVar('silhouetteOut');
    // Dynamically uniform branch on `silhouettes.strength`: skips all 17 mask taps and ground projection when hidden.
    TSL.If(silhouettes.strength.greaterThan(0.001), () => {
      const uv = TSL.screenUV, here = maskIn.sample(uv), solid = occluding(camera, depthIn);
      const distance = here.r, code = here.g, goal = TSL.step(KIND.goal - 0.5, code), cover = TSL.step(0.001, distance).mul(TSL.float(1).sub(goal));
      const keeper = TSL.step(1, code).mul(TSL.float(1).sub(goal)), height = code.sub(keeper.mul(KIND.keeper)).max(0);
      const bias = TSL.mix(TSL.float(SILHOUETTE.foot), TSL.float(SILHOUETTE.bias), TSL.smoothstep(SILHOUETTE.footHeight[0], SILHOUETTE.footHeight[1], height));
      const fade = TSL.float(1).sub(TSL.smoothstep(SILHOUETTE.fade[0], SILHOUETTE.fade[1], distance));
      const hidden = cover.mul(TSL.step(bias, distance.sub(distanceIn))).mul(fade).mul(silhouettes.strength).mul(solid);
      // Two rings round the pixel: how much of each holds no figure (inside the shape, near its edge) and how much holds a
      // hidden figure (outside it, near the shape); the same for the goal (its edge: neither goal nor a figure before it).
      const pixel = TSL.vec2(1).div(TSL.screenSize.xy).mul(TSL.screenSize.y.div(1080).max(0.6));
      let emptyNear: Node<'float'> = TSL.float(0), emptyFar: Node<'float'> = TSL.float(0), near: Node<'float'> = TSL.float(0);
      let edgeNear: Node<'float'> = TSL.float(0), edgeFar: Node<'float'> = TSL.float(0), goalNear: Node<'float'> = TSL.float(0), goalAt: Node<'float'> = TSL.float(1e4);
      const ring = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071]];
      for (const [x, y] of ring) {
        for (const [offset, weight] of [[TSL.vec2(x, y).mul(SILHOUETTE.width), 0], [TSL.vec2(x * 0.92 - y * 0.38, y * 0.92 + x * 0.38).mul(SILHOUETTE.spread), 1]] as const) {
          const tap = maskIn.sample(uv.add(pixel.mul(offset))), at = tap.r, isGoal = TSL.step(KIND.goal - 0.5, tap.g);
          const isFigure = TSL.step(0.001, at).mul(TSL.float(1).sub(isGoal));
          // (A figure standing before the goal is not the goal's edge.)
          const goalEdge = TSL.float(1).sub(isGoal).mul(TSL.float(1).sub(isFigure.mul(TSL.step(at.add(SILHOUETTE.bias), distance))));
          if (weight === 0) { emptyNear = emptyNear.add(TSL.float(1).sub(isFigure)) as Node<'float'>; edgeNear = edgeNear.add(goalEdge) as Node<'float'>; }
          else { emptyFar = emptyFar.add(TSL.float(1).sub(isFigure)) as Node<'float'>; edgeFar = edgeFar.add(goalEdge) as Node<'float'>; }
          // (Outside the shape: a neighbour that is figure, standing behind what is here; a goal there, seen or behind something.)
          near = near.add(isFigure.mul(TSL.step(SILHOUETTE.bias, at.sub(distanceIn))).mul(0.5)) as Node<'float'>;
          const behind = TSL.step(SILHOUETTE.bias, at.sub(distanceIn)).mul(solid);
          goalNear = goalNear.add(isGoal.mul(TSL.mix(TSL.float(1), TSL.float(GOAL_OUTLINE.through), behind)).mul(0.5)) as Node<'float'>;
          goalAt = TSL.min(goalAt, TSL.mix(TSL.float(1e4), at, isGoal)) as Node<'float'>;
        }
      }
      // (Gentle ramps over both rings: a band that blurs away from the edge, not a drawn line.)
      const band = (closer: Node<'float'>, farther: Node<'float'>): Node<'float'> =>
        TSL.smoothstep(0.3, 4.5, closer).mul(0.5).add(TSL.smoothstep(0.2, 6.5, farther).mul(0.5)) as Node<'float'>;
      const inner = band(emptyNear, emptyFar).mul(hidden);
      const outer = TSL.float(1).sub(cover).mul(TSL.smoothstep(0.05, 5, near)).mul(SILHOUETTE.glow).mul(silhouettes.strength).mul(solid)
        .mul(TSL.float(1).sub(TSL.smoothstep(SILHOUETTE.fade[0], SILHOUETTE.fade[1], distanceIn)));
      const rimColor = TSL.mix(TSL.vec3(...SILHOUETTE.wick.rim), TSL.vec3(...SILHOUETTE.keeper.rim), keeper);
      // The goal: its rim, full where it is seen, fainter where something stands in front of it, and its halo outside.
      const seen = goal.mul(TSL.mix(TSL.float(1), TSL.float(GOAL_OUTLINE.through), TSL.step(SILHOUETTE.bias, distance.sub(distanceIn)).mul(solid)));
      const goalFade = TSL.float(1).sub(TSL.smoothstep(GOAL_OUTLINE.fade[0], GOAL_OUTLINE.fade[1], TSL.min(TSL.mix(TSL.float(1e4), distance, goal), goalAt)));
      const goalRim = band(edgeNear, edgeFar).mul(GOAL_OUTLINE.inner).add(GOAL_OUTLINE.sheen).mul(seen)
        .add(TSL.float(1).sub(goal).mul(TSL.smoothstep(0.05, 5, goalNear)).mul(GOAL_OUTLINE.glow));
      const goalLight = TSL.vec3(...GOAL_OUTLINE.rim).mul(goalRim).mul(goalFade).mul(silhouettes.goalPulse).mul(silhouettes.strength);
      out.assign(out.add(rimColor.mul(inner.add(outer))).add(goalLight));
    });
    return out;
  });
  return apply(color, mask, sceneDistance, sceneDepth) as unknown as Node<'vec3'>;
}
