import {graniteTile} from './granite.js';
import * as THREE from 'three';
import {diffuseSky,winterIBL} from './winter-light.js';
import * as TSL from 'three/tsl';
import { shared } from './shared-uniform.js';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import { LIGHT } from '../config.js';
import type { LightField, LightLayer } from '../light/light-field.js';
import type { ForestMap } from '../world/forest-map.js';
import { surfaceTexture } from './ground-detail.js';
import { woodTexture } from './wood-texture.js';
import { KeeperShadow } from './keeper-shadow.js';
import { crownsOf } from './canopy-shadows.js';
import { propShadowMask } from './prop-shadows.js';
import { pavedRoutes } from '../world/props.js';
import { NearLights } from './near-lights.js';
import { ShadeBake } from './shade-bake.js';
import { dataTexture } from './data-texture.js';
import { releaseSourceOnUpload } from './memory-budget.js';

/** How a surface takes the night's light (`NightRender.lit`): a material's options without its shape. */
type LitOptions = Pick<NightMaterialOptions, 'roughness' | 'diffuseFill' | 'moon' | 'emissive' | 'gloss' | 'sharpness' | 'bump' | 'bumpDepth' | 'candle' | 'sheen' | 'fuzz' | 'rim'
  | 'candleOcclusion' | 'shade' | 'near' | 'translucent' | 'wrap' | 'normal'>;

interface NightMaterialOptions {
  roughness?:Node<'float'>;
  name: string;
  /** Daylight albedo: any node, else the vertex colours (else white). */
  albedo?: Node<'vec3'>;
  vertexColors?: boolean;
  /** Added after lighting, unaffected by darkness: glowing eyes, embers inside wax. */
  emissive?: Node<'vec3'>;
  /** Replaces the vertex position (wind sway, procedural motion). */
  position?: Node<'vec3'>;
  /** Alpha-tested shape (fern leaflets, leaf outlines): kept where above one half. */
  opacity?: Node<'float'>;
  /**
   * Dissolve instead of popping: fully there nearer than `from` metres from the camera (across the ground), gone past
   * `to`, in an even fine dither between; or a node giving how much is there (0..1, a creature arriving).
   */
  fade?: { from: number; to: number } | Node<'float'>;
  side?: THREE.Side;
  /** How much the moon reaches this surface (canopies 1, ground 1, creatures less). */
  moon?: number;
  /** How much of the candle light this surface takes (wax, lit from inside, takes less from the crowd around it). */
  candle?: number;
  /** Indirect light mixed into diffuse surfaces before adding window emission. */
  diffuseFill?: number;
  /** A glossy highlight where candle light glances off (pumpkin skin, wet stone): its strength, or a node. */
  gloss?: number | Node<'float'>;
  /** How tight that highlight is (a specular exponent): broad sheen low, wet glitter high. */
  sharpness?: number;
  /** A second, broad highlight: the soft sheen of a wet surface around the tight glints (its strength, or a node). */
  sheen?: number | Node<'float'>;
  /** Cloth fuzz: fibres at the silhouette catch the candle light and the moon in a soft glowing edge (strength). */
  fuzz?: number | Node<'float'>;
  /** Light caught at the silhouette, even on dark cloth; candle edges still depend on the shared light field. */
  rim?: number | Node<'float'>;
  /** Surface relief: a height (0..1) per pixel, and how deep it is in metres. Candle light rakes across it. */
  bump?: Node<'float'>;
  bumpDepth?: number;
  /** Optional world-space tangent-map normal for imported, baked character surfaces. */
  normal?: Node<'vec3'>;
  /** Fraction of candle light blocked at this surface; moonlight remains in the shadow. */
  candleOcclusion?: Node<'float'>;
  /** The buildings' and canopies' shade on the ground (see `NightRender.shade`): x contact darkening, y the moon's shadow. */
  shade?: Node<'vec2'>;
  /**
   * Lit by the nearest flames per pixel too (see LIGHT.near): the hero surfaces (ground, crew, Keeper, pumpkins, rocks,
   * props, Old Jack). Foliage and trees, drawn many layers deep, keep the light map alone: it costs them far more than
   * it shows.
   */
  near?: boolean;
  /** Thin leaves let the near flames' light through: lit from behind, they glow (its strength; needs `near`). */
  translucent?: number;
  /**
   * How far candle light wraps round the surface past its edge (0 a true terminator … 0.4, the soft default): hewn
   * timber takes less, so its shape and grooves read in the light instead of a soft even glow.
   */
  wrap?: number;
}

/**
 * The moon sits in the open northern vista, beside the cottage's silhouette and low enough for the trail camera.
 * The sky draws it, the fog scatters its blue light, and the water mirrors it.
 */
export const MOON_DIRECTION = new THREE.Vector3(0.06, 0.17, -1).normalize();
/** How far candle light wraps round a surface past its edge, unless a material says (`NightMaterialOptions.wrap`). */
const WRAP = 0.4;

/** Linear-space colour constants of the night, and of the dawn the finale ends on. */
const MOON = new THREE.Color(0.235, 0.33, 0.67);
const CANDLE = new THREE.Color(1.36, 0.625, 0.119);
const FOG = new THREE.Color(0.022, 0.047, 0.135);
/** The void behind the trees (the scene background). */
const NIGHT_SKY = new THREE.Color('#05060a');
const DAWN_SKY = new THREE.Color(0.5, 0.4, 0.46);
const DAWN_FOG = new THREE.Color(0.26, 0.17, 0.22);

function layerTexture(layer: LightLayer): THREE.DataTexture {
  return dataTexture(layer.data, layer.texels, layer.texels, THREE.RGBAFormat, THREE.HalfFloatType);
}

/**
 * Cubic B-spline filtering from four bilinear taps (GPU Gems 2, ch. 20). Plain bilinear filtering joins the
 * light falloff from straight pieces, and on a wide smooth pool every change of slope showed as a band.
 */
function smoothSample(texture: THREE.DataTexture, uv: Node<'vec2'>, texels: number): Node<'vec4'> {
  const coord = uv.mul(texels).sub(0.5);
  const index = coord.floor();
  const f = coord.sub(index), g = TSL.float(1).sub(f);
  const w0 = g.mul(g).mul(g).div(6);
  const w1 = TSL.float(2 / 3).sub(f.mul(f).mul(TSL.float(2).sub(f)).mul(0.5));
  const w2 = TSL.float(2 / 3).sub(g.mul(g).mul(TSL.float(2).sub(g)).mul(0.5));
  const w3 = f.mul(f).mul(f).div(6);
  const g0 = w0.add(w1), g1 = w2.add(w3);
  // Tap positions in texel units where texel i's centre is i + 0.5: the pairs (index - 1, index) and (index + 1, index + 2).
  const h0 = w1.div(g0).sub(0.5).add(index).div(texels);
  const h1 = w3.div(g1).add(1.5).add(index).div(texels);
  const a = TSL.texture(texture, TSL.vec2(h0.x, h0.y)), b = TSL.texture(texture, TSL.vec2(h1.x, h0.y));
  const c = TSL.texture(texture, TSL.vec2(h0.x, h1.y)), d = TSL.texture(texture, TSL.vec2(h1.x, h1.y));
  return a.mul(g0.x).add(b.mul(g1.x)).mul(g0.y).add(c.mul(g0.x).add(d.mul(g1.x)).mul(g1.y));
}


/** The forest floor's height as a half-float texture, so a shader knows how high a fragment is above the ground. */
function groundTexture(map: ForestMap): THREE.DataTexture {
  // R: the ground's height at each sample. G: the twist of the cell whose corner it is (a - b - c + d over its four
  // corners), what tells the drawn triangles from the filtered patch (see `NightRender.groundExact`).
  const columns = map.heightColumns, rows = map.heightRows, data = new Uint16Array(columns * rows * 2);
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const i = (row * columns + column) * 2, inside = column < columns - 1 && row < rows - 1;
    data[i] = THREE.DataUtils.toHalfFloat(map.sample(column, row));
    data[i + 1] = THREE.DataUtils.toHalfFloat(inside ? map.sample(column, row) - map.sample(column + 1, row) - map.sample(column, row + 1) + map.sample(column + 1, row + 1) : 0);
  }
  return dataTexture(data, columns, rows, THREE.RGFormat, THREE.HalfFloatType, { onceUploaded: true });
}

/**
 * The look of the night: every lit surface is its albedo times faint moonlight plus the candle light that the
 * light field says reaches it, then fog. These are unlit three materials doing their own lighting, so no
 * three.js light (and no light-count shader variant) is ever involved.
 */
export class NightRender {
  readonly keeperShadow: KeeperShadow;
  readonly windowTexture: THREE.DataTexture;
  readonly bounceTexture: THREE.DataTexture;
  /** The static lights as drawn: the light field's render-only layer, with the trees' shadows in it (gameplay reads the other). */
  readonly staticTexture: THREE.DataTexture;
  readonly groundTexture: THREE.DataTexture;
  /** Tiling relief for stone, bark and old wood (see surfaceTexture). */
  readonly surface: THREE.DataTexture;
  /** Where the buildings and canopies shade the ground from the moon (see propShadowMask), and its (originX, originZ, 1 / width, 1 / depth). */
  readonly shadeTexture: THREE.DataTexture;
  readonly shadeParams = shared(TSL.uniform(new THREE.Vector4()));
  /** (originX, originZ, 1 / width, 1 / depth) of the ground height grid; texel centres sit on whole metres. */
  readonly groundParams = shared(TSL.uniform(new THREE.Vector4()));
  /** (originX, originZ, 1 / size, unused) of each layer. */
  readonly windowParams = shared(TSL.uniform(new THREE.Vector4()));
  readonly bounceParams = shared(TSL.uniform(new THREE.Vector4()));
  readonly staticParams = shared(TSL.uniform(new THREE.Vector4()));
  readonly time = shared(TSL.uniform(0));
  readonly moonColor = shared(TSL.uniform(MOON.clone()));
  readonly candleColor = shared(TSL.uniform(CANDLE.clone()));
  readonly fogColor = shared(TSL.uniform(FOG.clone()));
  /** The sky behind the trees: near black all night, the rose haze at dawn. The root copies it to the scene background. */
  readonly sky = NIGHT_SKY.clone();
  /** Fog starts this far from the camera and thickens at `fogDensity` per metre beyond. */
  readonly fogStart = shared(TSL.uniform(20));
  readonly fogDensity = shared(TSL.uniform(0.029));
  /** 0 night … 1 dawn, for the sky. */
  readonly dawn = shared(TSL.uniform(0));
  /** Scales all candle light: midnight swallows the woods. */
  readonly candleScale = shared(TSL.uniform(1));
  /** 0 calm … 1 full gust: trees lean with it. */
  readonly wind = shared(TSL.uniform(0));
  /** Direction the wind blows toward (x, z). */
  readonly windDirection = shared(TSL.uniform(new THREE.Vector2(1, 0)));
  /**
   * The lights lit per pixel this frame (see LIGHT.near): where each flame is (xyz) and how strong its heart (w); and
   * what stands under it and shades what lies below from it (x its radius, y its top: a candle's own body, a lantern's
   * iron floor; x 0 for none). Unused slots sit far below the world.
   */
  readonly near = shared(TSL.uniformArray(Array.from({ length: LIGHT.near.count }, () => new THREE.Vector4(0, -1e4, 0, 0)), 'vec4'));
  readonly nearBody = shared(TSL.uniformArray(Array.from({ length: LIGHT.near.count }, () => new THREE.Vector4()), 'vec4'));
  /** Scales every near light (1 as configured; for tuning while the game runs). */
  readonly nearScale = shared(TSL.uniform(1));
  /** A sphere round every near light's reach (centre xyz, radius w): a pixel outside it skips them all. */
  readonly nearBounds = shared(TSL.uniform(new THREE.Vector4(0, -1e4, 0, 0)));
  /** The moon's direct light, silver rim, glint and sheen (LIGHT.moon; uniforms, for tuning while the game runs). */
  readonly moonLight = shared(TSL.uniform(new THREE.Vector4(LIGHT.moon.direct, LIGHT.moon.rim, LIGHT.moon.glint, LIGHT.moon.sheen)));
  private windowVersion = -1;
  private bounceVersion = -1;
  private staticVersion = -1;
  private readonly materials: MeshBasicNodeMaterial[] = [];
  private graniteMap:THREE.DataTexture|null=null;
  get granite(){return this.graniteMap ??= graniteTile();}
  private woodMap: THREE.DataTexture | null = null;
  /** Old timber for the props (see `woodTexture`), made the first time a material asks for it. */
  get wood(): THREE.DataTexture { return this.woodMap ??= woodTexture(); }
  private readonly nearLights: NearLights;
  private readonly bake: ShadeBake;

  constructor(private readonly light: LightField, map: ForestMap) {
    this.keeperShadow = new KeeperShadow(light);
    this.windowTexture = layerTexture(light.drawnWindow);
    this.bounceTexture = layerTexture(light.bounce);
    this.staticTexture = layerTexture(light.drawn);
    this.groundTexture = groundTexture(map);
    this.surface = surfaceTexture();
    // The mask covers the whole map, apron included: the trees grow to its edge.
    // Join the three short courtyard approaches without moving the authored paths or props.
    const shade = propShadowMask(map.props.footprints, pavedRoutes(map.trails), MOON_DIRECTION, map.heightOrigin.x, map.heightOrigin.z, map.heightOrigin.x + map.heightColumns, map.heightOrigin.z + map.heightRows, crownsOf(map));
    this.shadeTexture = shade.texture; this.shadeParams.value.copy(shade.params);
    this.nearLights = new NearLights(light, map);
    this.bake = new ShadeBake(this.shadeTexture, this.shadeParams.value, MOON_DIRECTION);
    this.bake.terrainMoon(map);
    // Sample i sits at origin + i metres: shift by half a texel so bilinear filtering lands on the samples.
    this.groundParams.value.set(map.heightOrigin.x - 0.5, map.heightOrigin.z - 0.5, 1 / map.heightColumns, 1 / map.heightRows);
  }

  /** 0 night … 1 dawn: the sky pales to rose and the fog lifts (the finale's ending). */
  setDawn(amount: number): void {
    const t = Math.max(0, Math.min(1, amount));
    this.moonColor.value.copy(MOON).lerp(DAWN_SKY, t);
    this.fogColor.value.copy(FOG).lerp(DAWN_FOG, t);
    this.sky.copy(NIGHT_SKY).lerp(DAWN_FOG, t);
    this.dawn.value = t;
  }

  /** Copy the light field into the textures and uniforms; once per rendered frame, after the frame's moving lights are in. */
  sync(time: number): void {
    // The static flames' flicker rides in the bounce texture (see candles), so it is written before that is uploaded.
    this.light.shimmer(time);
    const { drawnWindow: window, bounce, drawn } = this.light;
    this.windowParams.value.set(window.originX, window.originZ, 1 / window.size, 0);
    this.bounceParams.value.set(bounce.originX, bounce.originZ, 1 / bounce.size, 0);
    this.staticParams.value.set(drawn.originX, drawn.originZ, 1 / drawn.size, 0);
    if (window.version !== this.windowVersion) { this.windowVersion = window.version; this.windowTexture.needsUpdate = true; }
    if (bounce.version !== this.bounceVersion) { this.bounceVersion = bounce.version; this.bounceTexture.needsUpdate = true; }
    if (drawn.version !== this.staticVersion) { this.staticVersion = drawn.version; this.staticTexture.needsUpdate = true; }
    this.time.value = time;
    this.nearLights.pick(window.originX + window.size / 2, window.originZ + window.size / 2, time, this.near.array as THREE.Vector4[], this.nearBody.array as THREE.Vector4[], this.nearBounds.value);
  }

  /**
   * Candle light reaching a surface from one layer: the light at the ground there, carried to the surface's own height
   * by the square of its distance to the flames (a post by a lantern blazes level with its flame and dims toward its
   * foot; a canopy far over a crowd stays dark), turned by how the surface faces where the flames really are. `nearMax`
   * caps how much brighter than the ground a surface close to and level with a flame gets.
   */
  private layer(sample: Node<'vec4'>, normal: Node<'vec3'>, above: Node<'float'>, nearMax: number, wrap = WRAP): Node<'float'> {
    const intensity = sample.r, offset = sample.gb, height = sample.a;
    // Both heights are above the local ground: the light's, and this fragment's.
    const rise = height.sub(above), reach = offset.dot(offset);
    const near = reach.add(height.mul(height)).div(reach.add(rise.mul(rise)).max(0.03)).clamp(LIGHT.nearField.least, nearMax);
    // Light comes from the flames' real place: low and to the side for the ground near them, from below for a hood above.
    const direction = TSL.normalize(TSL.vec3(offset.x, rise.add(0.02), offset.y));
    const facing = TSL.dot(normal, direction).mul(1 - wrap).add(wrap).max(0);
    return intensity.mul(near).mul(facing);
  }

  /** The crew's light as drawn at `position` (four taps: see smoothSample): one sample serves a surface's light and its glints. */
  private windowSample(position: Node<'vec3'>): Node<'vec4'> {
    return smoothSample(this.windowTexture, position.xz.sub(this.windowParams.xy).mul(this.windowParams.z), this.light.drawnWindow.texels);
  }

  /**
   * The crowd's warm spill (the bounce layer's R, in `strength`): soft fill from every side, reaching the plants,
   * trunks and ground well beyond the pools, fading a few metres up.
   */
  private spill(strength: Node<'float'>, normal: Node<'vec3'>, above: Node<'float'>): Node<'float'> {
    // It saturates: a crowd of sixty spills a little more than eight do, not seven times as much.
    const rise = above.div(3.2);
    const spill = TSL.float(1).sub(TSL.exp(strength.div(-1.6))).mul(1.6);
    return spill.div(rise.mul(rise).add(1)).mul(normal.y.mul(0.2).add(0.8));
  }

  /**
   * Candle light from all layers reaching a surface at `position` facing `normal`, `above` metres over the ground. The
   * static flames shimmer and breathe, each at its own rhythm, in the bounce texture's G channel (see
   * `LightField.shimmer`): one tap serves the spill and the flicker, and the gameplay light is untouched.
   */
  candles(position: Node<'vec3'>, normal: Node<'vec3'>, above: Node<'float'>, window = this.windowSample(position), wrap = WRAP): Node<'float'> {
    // One bilinear tap: the spill is broad and faint, so the straight pieces between texels never show as bands.
    const bounce = TSL.texture(this.bounceTexture, position.xz.sub(this.bounceParams.xy).mul(this.bounceParams.z));
    // The clamp is only a guard: the flicker never strays beyond a few percent, and a frame without it must not blow out the pools.
    const flicker = bounce.g.clamp(-0.2, 0.2).add(1);
    const still = smoothSample(this.staticTexture, position.xz.sub(this.staticParams.xy).mul(this.staticParams.z), this.light.drawn.texels);
    return this.layer(window, normal, above, LIGHT.nearField.moving, wrap)
      .add(this.layer(still, normal, above, LIGHT.nearField.static, wrap).mul(flicker))
      .add(this.spill(bounce.r, normal, above)).mul(this.candleScale);
  }

  /**
   * The end of every night shader: a soft shoulder instead of a hard clip, then the fog. `edge` (the moon's silver rim)
   * is added after the fog, dimmed by only part of it, so a far moonlit edge still shows in the haze.
   */
  /** How much of what stands `distance` metres from the lens shows through the fog (1 clear … toward 0 lost in it). */
  fogClear(distance: Node<'float'>): Node<'float'> { return TSL.exp(distance.sub(this.fogStart).max(0).mul(this.fogDensity).negate()); }

  finish(color: Node<'vec3'>, position: Node<'vec3'>, edge?: Node<'vec3'>): Node<'vec3'> {
    // Deep shadows stay as they are; a crowd of flames rolls off to gold.
    const shoulder = color.mul(1.15).div(color.mul(.37).add(1));
    const toward = position.sub(TSL.cameraPosition), distance = toward.length();
    const fog = TSL.float(1).sub(this.fogClear(distance));
    // Moonlight scattered in the haze: far woods in front of the moon glow with its halo, so the moon is there
    // even where trees hide its face.
    const moonward = TSL.dot(toward.div(distance.max(0.001)), TSL.vec3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z)).max(0);
    const glow = TSL.pow(moonward, 24).mul(0.22).add(TSL.pow(moonward, 300).mul(0.5)).mul(TSL.float(1).sub(this.dawn));
    const haze = TSL.vec3(0.09, 0.19, 0.46).mul(glow).add(this.fogColor);
    const fogged = TSL.mix(shoulder, haze, fog);
    return edge ? fogged.add(edge.mul(TSL.float(1).sub(fog.mul(0.55)))) : fogged;
  }

  /**
   * Relief from the surface texture, projected from the three axes in world space and blended by the normal, so
   * any shape wears it without uvs: rolling height with thin cracks cut in. `scale` is metres per tile.
   */
  surfaceRelief(scale: number, cracks = 1): Node<'float'> {
    const p = TSL.positionWorld.div(scale), n = TSL.normalWorld.abs().pow(4);
    const weights = n.div(n.x.add(n.y).add(n.z));
    const side = TSL.texture(this.surface, p.zy), top = TSL.texture(this.surface, p.xz), front = TSL.texture(this.surface, p.xy);
    const height = side.r.mul(weights.x).add(top.r.mul(weights.y)).add(front.r.mul(weights.z));
    if (cracks >= 1) return height as Node<'float'>;
    // R has the cracks cut in (by 0.18 of G): fill them back part way where a surface should be smoother.
    const crack = side.g.mul(weights.x).add(top.g.mul(weights.y)).add(front.g.mul(weights.z));
    return height.add(crack.mul(0.18 * (1 - cracks))) as Node<'float'>;
  }

  /**
   * Smooth relief (0..1) projected onto any shape from the three axes of the given space, `scale` metres per tile: the
   * surface texture's rolling height, cracks filled. Cheap (three taps), for shapes that sway, in their own space.
   */
  relief(position: Node<'vec3'>, normal: Node<'vec3'>, scale: number): Node<'float'> {
    const p = position.div(scale), n = normal.abs().pow(4);
    const weights = n.div(n.x.add(n.y).add(n.z));
    const side = TSL.texture(this.surface, p.zy), top = TSL.texture(this.surface, p.xz), front = TSL.texture(this.surface, p.xy);
    const smooth = (sample: Node<'vec4'>): Node<'float'> => sample.r.add(sample.g.mul(0.18)) as Node<'float'>;
    return smooth(side).mul(weights.x).add(smooth(top).mul(weights.y)).add(smooth(front).mul(weights.z)) as Node<'float'>;
  }

  /** The forest floor's height under a world position, in the vertex stage too (for roots that hug the ground). */
  groundAt(position: Node<'vec3'>): Node<'float'> {
    const uv = position.xz.sub(this.groundParams.xy).mul(this.groundParams.zw);
    return TSL.texture(this.groundTexture, uv).level(TSL.int(0)).r as Node<'float'>;
  }

  /**
   * The ground exactly as its mesh draws it: the metre grid's two triangles in each cell, split along alternating
   * diagonals (as `ForestMap.ground`). `groundAt`'s bilinear patch differs from it by up to a decimetre where the ground
   * bends hard (a pond's bank); the triangles are that patch plus the cell's twist (the texture's G) times a weight that
   * depends on which triangle the point is in, so this is one filtered read and one texel read: for what must lie on
   * the soil itself (plants' feet, grass roots).
   */
  groundExact(position: Node<'vec3'>): Node<'float'> {
    const params = this.groundParams, size = TSL.vec2(TSL.float(1).div(params.z), TSL.float(1).div(params.w));
    const grid = position.xz.sub(params.xy.add(0.5)).clamp(TSL.vec2(0), size.sub(1.001));
    const cell = TSL.floor(grid), fx = grid.x.sub(cell.x), fz = grid.y.sub(cell.y);
    const twist = TSL.textureLoad(this.groundTexture, TSL.ivec2(cell)).g;
    const odd = TSL.mod(cell.x.add(cell.y), 2).greaterThan(0.5);
    const across = TSL.select(fx.add(fz).lessThanEqual(1), fx.mul(fz).negate(), TSL.float(1).sub(fx).mul(TSL.float(1).sub(fz)).negate());
    const along = TSL.select(fx.greaterThanEqual(fz), fz.mul(TSL.float(1).sub(fx)), fx.mul(TSL.float(1).sub(fz)));
    return this.groundAt(position).add(twist.mul(TSL.select(odd, across, along))) as Node<'float'>;
  }

  /** Bend `normal` by the slope of `height` (metres) across the pixel: bump mapping by surface gradients (Mikkelsen). */
  private bumped(position: Node<'vec3'>, normal: Node<'vec3'>, height: Node<'float'>): Node<'vec3'> {
    const dpdx = TSL.dFdx(position), dpdy = TSL.dFdy(position);
    const r1 = TSL.cross(dpdy, normal), r2 = TSL.cross(normal, dpdx), det = TSL.dot(dpdx, r1);
    const gradient = TSL.sign(det).mul(r1.mul(TSL.dFdx(height)).add(r2.mul(TSL.dFdy(height))));
    return TSL.normalize(det.abs().mul(normal).sub(gradient));
  }

  /**
   * How squarely a surface mirrors the candle light toward the eye: from where the crew's flames really are (the
   * window layer's mean offset and height), so wet ground glints on the line from each flame toward the camera.
   */
  private mirror(position: Node<'vec3'>, normal: Node<'vec3'>, above: Node<'float'>, window = this.windowSample(position)): Node<'float'> {
    const toward = TSL.normalize(TSL.vec3(window.g, window.a.sub(above).max(0.05), window.b));
    const half = TSL.normalize(toward.add(TSL.normalize(TSL.cameraPosition.sub(position))));
    return TSL.dot(normal, half).max(0);
  }

  /** Candle light mirrored off a surface toward the eye (water, glass): a highlight of `sharpness` times the light there. */
  specular(position: Node<'vec3'>, normal: Node<'vec3'>, above: Node<'float'>, sharpness: number): Node<'float'> {
    const window = this.windowSample(position);
    return TSL.pow(this.mirror(position, normal, above, window), sharpness).mul(this.candles(position, normal, above, window));
  }

  /**
   * Albedo lit by moon and candles, fogged, and gently compressed so a crowd of flames never clips harshly (the
   * surface's options as a material's: `NightMaterialOptions`).
   */
  lit(albedo: Node<'vec3'>, options: LitOptions = {}): Node<'vec3'> {
    const { moon: moonLight = 1, emissive, gloss = 0, sharpness = 28, bump, bumpDepth = 0.03, candle = 1, sheen = 0, fuzz = 0, rim: rimLight = 0,
      candleOcclusion, shade, near: nearLit = false, translucent = 0, wrap = WRAP, normal: surfaceNormal } = options;
    return TSL.Fn(() => {
      // In a building's shadow the moon is (mostly) hidden; right against its walls every light is a little dimmer.
      const moon: Node<'float'> | number = shade ? TSL.float(moonLight).mul(TSL.float(1).sub(TSL.max(shade.x, shade.y))) : moonLight;
      const position = TSL.positionWorld.toVar('nightPosition');
      const baseNormal = surfaceNormal ?? TSL.normalWorld;
      const normal = (bump ? this.bumped(position, baseNormal, bump.mul(bumpDepth)) : baseNormal).toVar('nightNormal');
      const groundUv = position.xz.sub(this.groundParams.xy).mul(this.groundParams.zw);
      const above = position.y.sub(TSL.texture(this.groundTexture, groundUv).r).toVar('nightAbove');
      const shiny = typeof gloss !== 'number' || gloss > 0;
      const near = (nearLit ? this.nearLight(position, normal, sharpness, shiny, translucent > 0, wrap).mul(this.nearScale).mul(this.candleScale) : TSL.vec3(0, 0, 0)).toVar('nightNearLight');
      // (One sample of the crew's light serves the pools and the glints.)
      const window = this.windowSample(position);
      const direct = this.candles(position, normal, above, window, wrap).add(near.x).mul(candle);
      const blocked = candleOcclusion ? direct.mul(TSL.float(1).sub(candleOcclusion)) : direct;
      // (Above 0.75, only right at the foot of what stands on the ground, it darkens much more: no flame reaches under there.)
      const contact = shade ? shade.x.mul(0.45).add(TSL.smoothstep(0.75, 1, shade.x).mul(0.42)) : null;
      const candles = (contact ? blocked.mul(TSL.float(1).sub(contact)) : blocked).toVar('nightCandles');
      const sky = this.moonColor.mul(normal.y.mul(0.45).add(0.55)).mul(moon);
      // Moonlight catches the edges that turn away from the eye: a cool rim that lifts shapes out of the dark.
      const eye = TSL.normalize(TSL.cameraPosition.sub(position)).toVar('nightEye');
      const facing = TSL.dot(normal, eye).abs();
      const rim = TSL.pow(TSL.float(1).sub(facing), 3).mul(normal.y.mul(0.35).add(0.65)).mul(moon);
      // The moon itself, low in the north (see LIGHT.moon): it lights what faces it and silvers the edges seen against it.
      const moonward = TSL.vec3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z);
      const facingMoon = TSL.dot(normal, moonward).max(0), against = TSL.dot(eye, moonward).negate().max(0);
      const silver = TSL.pow(TSL.float(1).sub(facing), 3.5).mul(facingMoon.mul(0.7).add(0.3)).mul(against.mul(0.8).add(0.2)).mul(moon);
      // Pools deepen to ember orange at their rim and turn golden toward the flames: the hue follows the light.
      const pool = TSL.mix(TSL.vec3(1, 0.72, 0.55), TSL.vec3(1, 1.18, 1.3), TSL.smoothstep(0.06, 1.3, candles)).mul(this.candleColor);
      // A little warmth in the air itself, so a light pool glows even on dark moss.
      let color: Node<'vec3'> = albedo.mul(sky.add(pool.mul(candles))).add(pool.mul(candles.mul(0.035)))
        .add(this.moonColor.mul(rim).mul(albedo.mul(0.9).add(0.12)))
        .add(albedo.mul(this.moonColor).mul(facingMoon.mul(moon).mul(this.moonLight.x)));
      // The silver edge is light on the eye's side of the haze: it glows partly through the fog (see finish), so far
      // ridges, roofs and leaves stand out against the moonlit sky.
      const silverEdge = this.moonColor.mul(2.6).add(TSL.vec3(0.05, 0.06, 0.08)).mul(silver.mul(this.moonLight.y)).mul(albedo.mul(0.5).add(0.5)).mul(TSL.float(1).sub(this.dawn));
      const wet = typeof sheen !== 'number' || sheen > 0;
      if (shiny || wet) {
        const mirror = this.mirror(position, normal, above, window).toVar('nightMirror');
        let shine: Node<'float'> = TSL.float(0);
        if (shiny) shine = shine.add(TSL.pow(mirror, sharpness).mul(gloss));
        if (wet) shine = shine.add(TSL.pow(mirror, 6).mul(sheen));
        // Golden, like the flames it mirrors: a white highlight read as a hole in the ground.
        color = color.add(TSL.vec3(1, 0.6, 0.26).mul(shine.mul(candles)));
        // Each near flame's own glint on wet stone and glossy skin.
        if (shiny && nearLit) color = color.add(TSL.vec3(1, 0.66, 0.34).mul(near.y.mul(gloss)));
        // And the moon's, cold: brightest looking toward it, a path of glints over the wet ground.
        const moonMirror = TSL.dot(normal, TSL.normalize(moonward.add(eye))).max(0);
        let moonShine: Node<'float'> = TSL.float(0);
        if (shiny) moonShine = moonShine.add(TSL.pow(moonMirror, sharpness).mul(gloss).mul(this.moonLight.z));
        if (wet) moonShine = moonShine.add(TSL.pow(moonMirror, 8).mul(sheen).mul(this.moonLight.w));
        color = color.add(this.moonColor.mul(moonShine.mul(moon)));
      }
      if (typeof fuzz !== 'number' || fuzz > 0) {
        const edge = TSL.pow(TSL.float(1).sub(facing), 2.5).mul(fuzz);
        color = color.add(this.candleColor.mul(candles).add(this.moonColor.mul(0.6)).mul(albedo.mul(2.2)).mul(edge));
      }
      if (typeof rimLight !== 'number' || rimLight > 0) {
        // Use the smooth silhouette normal: fine weave should roughen the surface, not fragment its outline.
        const edge = TSL.float(1).sub(TSL.normalWorld.dot(TSL.cameraPosition.sub(position).normalize()).abs()).pow(3).mul(rimLight);
        const moonward = TSL.normalWorld.dot(TSL.vec3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z)).max(0).mul(0.75).add(0.25);
        color = color.add(this.candleColor.mul(candles.mul(0.9)).add(this.moonColor.mul(moonward).mul(moon)).mul(edge));
      }
      // Leaves lit from behind by a flame glow through: warm and a little greener than the light (it passed the leaf).
      if (nearLit && translucent > 0) color = color.add(albedo.mul(TSL.vec3(2.2, 1.7, 0.7)).mul(this.candleColor).mul(near.z.mul(translucent)));
      if (options.diffuseFill) color = TSL.mix(color, albedo, options.diffuseFill);
      const rough=options.roughness??TSL.float(Math.min(.95,Math.max(.22,Math.sqrt(2/(sharpness+2))+.32)));
      const indirect=options.roughness||shiny||surfaceNormal? winterIBL(albedo,normal,rough):albedo.mul(diffuseSky(normal));
      color=color.mul(.82).add(indirect.mul(TSL.vec3(.105,.145,.214)).mul(moon));
      if (emissive) {
        color = color.add(emissive);
        // Keep the brightest brass-yellow emitters above the HDR bloom threshold.
        // Ordinary painted surfaces and dim, unlit windows retain the normal shoulder.
        const gold = TSL.smoothstep(.32,1.15,emissive.g.sub(emissive.b)).mul(TSL.step(emissive.g,emissive.r));
        return this.finish(color,position,silverEdge.add(emissive.mul(gold).mul(TSL.vec3(.33,.32,.1))));
      }
      return this.finish(color, position, silverEdge);
    })();
  }

  /**
   * The nearest flames, lit per pixel (see LIGHT.near and `NearLights.pick`): each a hot heart falling off with the square of
   * the distance (soft within the flame's own size), gone at the reach, turned by how the surface faces it; and, before
   * the surface's gloss, its glint. What stands under a flame shades what lies below and around it: the cone its edge
   * casts down from the flame. Returns (light, glint, light through a thin leaf from behind).
   */
  private nearLight(position: Node<'vec3'>, normal: Node<'vec3'>, sharpness: number, glossy: boolean, translucent: boolean, wrap = WRAP): Node<'vec3'> {
    const sum = TSL.vec3(0, 0, 0).toVar('nearLight');
    const eye = TSL.normalize(TSL.cameraPosition.sub(position)).toVar('nearEye');
    // (Turned to the eye: a leaf seen from its back is lit from behind when the flame is on the far side.)
    const facingEye = normal.mul(TSL.sign(TSL.dot(normal, eye)).add(0.001)).toVar('nearFacingEye');
    const reach = LIGHT.near.reach, soft = LIGHT.near.softness * LIGHT.near.softness, bounds = this.nearBounds;
    const fromBounds = position.sub(bounds.xyz);
    TSL.If(fromBounds.dot(fromBounds).lessThan(bounds.w.mul(bounds.w)), () => {
    TSL.Loop(LIGHT.near.count, ({ i }) => {
      const light = this.near.element(i) as unknown as Node<'vec4'>, offset = light.xyz.sub(position), distance = offset.dot(offset);
      TSL.If(distance.lessThan(reach * reach), () => {
        const toward = offset.mul(TSL.inverseSqrt(distance.max(1e-4)));
        const fade = TSL.float(1).sub(distance.div(reach * reach));
        const body = this.nearBody.element(i) as unknown as Node<'vec4'>;
        // The shadow's radius at this height: the body's edge seen from the flame, widening downward.
        const cone = body.x.mul(light.y.sub(position.y)).div(light.y.sub(body.y).max(0.02));
        const shaded = TSL.smoothstep(0, 0.03, body.y.sub(position.y)).mul(TSL.float(1).sub(TSL.smoothstep(cone.mul(0.8), cone.mul(1.15), offset.xz.length())))
          .mul(TSL.step(0.001, body.x));
        const heart = light.w.mul(fade.mul(fade)).div(distance.add(soft)).mul(TSL.float(1).sub(shaded));
        const facing = TSL.dot(normal, toward).mul(1 - wrap).add(wrap).max(0);
        const glint = glossy ? TSL.pow(TSL.dot(normal, TSL.normalize(toward.add(eye))).max(0), sharpness) : TSL.float(0);
        const through = translucent ? TSL.dot(facingEye, toward).negate().max(0) : TSL.float(0);
        sum.addAssign(TSL.vec3(heart.mul(facing), heart.mul(glint), heart.mul(through)));
      });
    });
    });
    return sum;
  }

  /** Interleaved gradient noise per pixel (0..1): an even, fine dither (the distance fades), never read as static. */
  dither(): Node<'float'> {
    const pixel = TSL.screenCoordinate.xy.floor();
    return TSL.fract(TSL.fract(pixel.x.mul(0.06711056).add(pixel.y.mul(0.00583715))).mul(52.9829189));
  }

  /** 1 where something `amount` (0..1) there still shows at this pixel, 0 where it has dissolved: an even dither of how much is there. */
  dissolveBy(amount: Node<'float'>): Node<'float'> { return TSL.step(this.dither().mul(0.98).add(0.01), amount) as Node<'float'>; }

  /** `dissolveBy` for a material's `fade`: by metres from the lens across the ground, or a 0..1 node. */
  private dissolve(fade: { from: number; to: number } | Node<'float'>): Node<'float'> {
    return this.dissolveBy('from' in fade
      ? TSL.float(1).sub(TSL.smoothstep(fade.from, fade.to, TSL.positionWorld.xz.sub(TSL.cameraPosition.xz).length())) as Node<'float'>
      : fade);
  }

  releaseMaterial(material: MeshBasicNodeMaterial): void {
    const index=this.materials.indexOf(material);
    if(index>=0)this.materials.splice(index,1);
    material.dispose();
  }

  createMaterial(options: NightMaterialOptions): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({ name: options.name, side: options.side ?? THREE.FrontSide });
    material.toneMapped = false;
    material.fog = false;
    const albedo: Node<'vec3'> = options.albedo ?? (options.vertexColors ? TSL.vertexColor().rgb : TSL.vec3(1, 1, 1));
    if (options.position) material.positionNode = options.position;
    material.colorNode = this.lit(albedo, options);
    if (options.opacity || options.fade) {
      const shape = options.opacity ?? TSL.float(1);
      material.opacityNode = options.fade ? shape.mul(this.dissolve(options.fade)) : shape;
      material.alphaTest = 0.5;
    }
    this.materials.push(material);
    return material;
  }

  /**
   * Darken the ground a little under each of these (plants, stones): `strength` at the centre, gone at `radius`. Into
   * the shade mask's contact channel (it dims all light there), once, after the mask is built.
   */
  stampContact(spots: readonly { x: number; z: number; radius: number; strength: number }[]): void { this.bake.contact(spots); }

  /** The low moon's shadow of round things (rocks), with a little contact darkening round their foot; see `ShadeBake.moonShadow`. */
  stampMoonShadow(casters: readonly { x: number; z: number; radius: number; height: number; strength?: number }[]): void { this.bake.moonShadow(casters); }

  /** What stands on the ground (props, Old Jack): a contact ring at its foot and the low moon's shadow; see `ShadeBake.standing`. */
  stampStanding(casters: readonly { x: number; z: number; radius: number; height: number; strength?: number; foot?: number }[]): void { this.bake.standing(casters); }

  /** Let the shade mask's CPU byte buffer go once all flora, trunks and props have stamped into it and Three has uploaded the final mask. */
  sealShadeMask(): void {
    releaseSourceOnUpload(this.shadeTexture);
    this.shadeTexture.needsUpdate = true;
  }

  /**
   * The shade mask as something standing on the ground takes it (props, Old Jack): read a little out from the surface
   * along its normal (in the mask's 0.4 m texels a wall facing the moon would otherwise sit in its own building's
   * shadow), the contact darkening only toward its foot (`reach` metres up), the moon's shadow only on faces that do not
   * look up at the sky.
   */
  standingShade(reach = 0.9): Node<'vec2'> {
    const position = TSL.positionWorld, normal = TSL.normalWorld;
    const shade = this.shade(position.add(TSL.vec3(normal.x, 0, normal.z).mul(0.32)));
    const above = position.y.sub(this.groundAt(position)).max(0);
    return TSL.vec2(shade.x.mul(TSL.float(1).sub(TSL.smoothstep(0, reach, above))), shade.y.mul(TSL.float(1).sub(TSL.smoothstep(0.55, 0.92, normal.y))));
  }

  /**
   * The shade mask at `position`: R contact darkening, G the moon's shadow (the canopies' dapple in it), B the village
   * footpaths. One tap: a surface that needs more than one channel reads them all from it.
   */
  shadeSample(position: Node<'vec3'>): Node<'vec4'> {
    return TSL.texture(this.shadeTexture, position.xz.sub(this.shadeParams.xy).mul(this.shadeParams.zw));
  }

  /** The village footpaths at `position` (0 off a path … 1 on it). */
  paths(position: Node<'vec3'>): Node<'float'> { return this.shadeSample(position).b; }

  /** How the buildings and trees shade the ground at `position`: x contact darkening, y the moon's shadow (0..1 each; the canopies' dapple is in y). */
  shade(position: Node<'vec3'>): Node<'vec2'> { return this.shadeSample(position).rg; }

  dispose(): void {
    this.shadeTexture.dispose();
    for (const material of this.materials) material.dispose();
    this.materials.length = 0;
    this.windowTexture.dispose(); this.bounceTexture.dispose(); this.staticTexture.dispose(); this.groundTexture.dispose(); this.surface.dispose();
    this.graniteMap?.dispose(); this.graniteMap=null;
    this.woodMap?.dispose(); this.woodMap = null;
  }
}
