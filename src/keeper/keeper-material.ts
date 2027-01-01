import * as TSL from 'three/tsl';
import type { DataTexture } from 'three';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import type { NightRender } from '../render/night-material.js';
import type { KeeperTextures } from './keeper-textures.js';
import { KIND } from './keeper-geometry.js';
import { fibreFuzz } from '../render/cloth-fibres.js';

/** Cream and gold embroidery thread. */
const CREAM = TSL.vec3(0.6, 0.48, 0.3);
const GOLD = TSL.vec3(0.62, 0.4, 0.13);

/**
 * Lamp eyes that light the dark face round them: the eyes' centre (in the geometry's own space, following blinks and
 * glances), each eye `spread` to either side of it, how far their haze reaches (metres), how strong it is, and how open
 * they are (0 shut in a blink).
 */
export interface LampEyes { centre: Node<'vec3'>; spread: number; reach: number; strength: number; open: Node<'float'> }

/**
 * The Keeper's surfaces in one night material, chosen per vertex by `keeperPart.x`: fuzzy wool with a mottled dye
 * and a fine twill; scrollwork embroidery in raised cream and gold thread on its bands; pebbled, creased, scratched
 * leather; brass; polished wood; the glossy dark of the face; amber glass; red velvet that glows when the box plays.
 * Textures are projected in the part's own space (from three sides), so they ride along with the cloth and the box.
 */
export function keeperMaterial(night: NightRender, textures: KeeperTextures, name: string, options: { position?: Node<'vec3'>; glow?: Node<'float'>; candle?: number; eyes?: LampEyes } = {}): MeshBasicNodeMaterial {
  const part = TSL.attribute<'vec3'>('keeperPart', 'vec3'), kind = part.x, repeats = part.y;
  const is = (k: number): Node<'float'> => TSL.float(1).sub(kind.sub(k).abs().mul(2).min(1));
  const local = TSL.positionGeometry, normal = TSL.normalGeometry, base = TSL.vertexColor().rgb;
  const weights = normal.abs().pow(4), weightSum = weights.x.add(weights.y).add(weights.z);
  const project = (texture: DataTexture, scale: number): Node<'vec4'> => {
    const p = local.div(scale);
    return TSL.texture(texture, p.zy).mul(weights.x).add(TSL.texture(texture, p.xz).mul(weights.y)).add(TSL.texture(texture, p.xy).mul(weights.z)).div(weightSum) as Node<'vec4'>;
  };
  const wool = project(textures.wool, 0.22), leather = project(textures.leather, 0.12), wood = project(textures.wood, 0.2);
  const band = TSL.texture(textures.embroidery, TSL.vec2(TSL.uv().x.mul(repeats), TSL.uv().y));
  // Albedo per kind.
  const woolColor = base.mul(wool.r.mul(0.5).add(0.74)).mul(wool.g.mul(0.14).add(0.93)).add(TSL.vec3(0.012).mul(wool.a));
  const threads = TSL.mix(TSL.mix(woolColor, CREAM.mul(band.a.mul(0.18).add(0.86)), band.r), GOLD.mul(band.a.mul(0.2).add(0.85)), band.g);
  const leatherColor = base.mul(leather.r.mul(0.42).add(0.79)).mul(TSL.float(1).sub(leather.b.mul(0.32))).add(TSL.vec3(0.05, 0.04, 0.03).mul(leather.a));
  const brassColor = base.mul(wool.r.mul(0.3).add(0.82));
  const woodColor = base.mul(wood.r.mul(0.62).add(0.6));
  const velvet = base.mul(wool.r.mul(0.3).add(0.85));
  const albedo = woolColor.mul(is(KIND.wool)).add(threads.mul(is(KIND.band))).add(leatherColor.mul(is(KIND.leather))).add(brassColor.mul(is(KIND.brass)))
    .add(woodColor.mul(is(KIND.wood))).add(base.mul(is(KIND.face).add(is(KIND.glass)))).add(velvet.mul(is(KIND.lining)));
  // Shine: satin thread, rubbed leather (dull in its creases), polished brass and wood, the glossy face, glass.
  const thread = band.r.add(band.g).min(1);
  const gloss = thread.mul(0.3).mul(is(KIND.band)).add(TSL.float(1).sub(leather.b).mul(leather.g.mul(0.08).add(0.06)).mul(is(KIND.leather))).add(is(KIND.brass).mul(1.3))
    .add(is(KIND.wood).mul(0.6)).add(is(KIND.face).mul(0.1)).add(is(KIND.glass).mul(1.2)).add(is(KIND.wool).mul(0.03));
  // The face is a dark hollow: only a small, soft highlight, no broad sheen (it would read as a bronze ball).
  const sheen = is(KIND.brass).mul(0.18).add(is(KIND.glass).mul(0.12)).add(is(KIND.leather).mul(0.04)).add(is(KIND.wood).mul(0.06));
  // Relief, in metres: the weave and fuzz, the raised thread, the leather's pebbles and creases, the wood's grain.
  const bump = wool.b.mul(0.4).add(wool.g.mul(0.6)).mul(0.0012).mul(is(KIND.wool).add(is(KIND.lining)))
    .add(band.b.mul(0.0035).add(wool.g.mul(0.0006)).mul(is(KIND.band)))
    .add(leather.g.mul(0.5).sub(leather.b.mul(0.7)).mul(0.0022).mul(is(KIND.leather)))
    .add(wood.g.mul(0.3).sub(wood.b.mul(0.5)).mul(0.0008).mul(is(KIND.wood)));
  // Cloth catches the light on its silhouette; velvet most of all.
  const cloth = is(KIND.wool).add(is(KIND.band).mul(TSL.float(1).sub(thread)));
  const fuzz = fibreFuzz(wool.g, cloth, 0.36).add(is(KIND.lining).mul(0.6));
  const rim = is(KIND.wool).mul(0.48).add(is(KIND.band).mul(0.42)).add(is(KIND.leather).mul(0.18)).add(is(KIND.brass).mul(0.3));
  const glow = options.glow ? TSL.vec3(1.0, 0.62, 0.3).mul(options.glow.mul(is(KIND.lining)).mul(0.7)) : undefined;
  // The lamp eyes warm the dark face round them (and a nose under them), a trace of it on the cloth of the hood.
  let lamp: Node<'vec3'> | undefined;
  if (options.eyes) {
    const eyes = options.eyes, from = local.sub(eyes.centre);
    const near = (side: number): Node<'float'> => TSL.exp(from.sub(TSL.vec3(side * eyes.spread, 0, 0)).length().div(eyes.reach).pow(2).negate());
    lamp = TSL.vec3(1.0, 0.6, 0.3).mul(near(-1).add(near(1))).mul(is(KIND.face).mul(0.8).add(0.2)).mul(eyes.open.mul(eyes.strength));
  }
  const emissive = glow && lamp ? glow.add(lamp) : glow ?? lamp;
  return night.createMaterial({ name, albedo, near: true, gloss, sharpness: 36, sheen, bump, bumpDepth: 1, fuzz, rim, emissive, position: options.position, moon: 1.15, candle: options.candle });
}

/** Turn a point (or a direction, about the origin) about the X axis, then the Z axis. */
export function turnXZ(point: Node<'vec3'>, x: Node<'float'>, z: Node<'float'>): Node<'vec3'> {
  const cx = TSL.cos(x), sx = TSL.sin(x), cz = TSL.cos(z), sz = TSL.sin(z);
  const y1 = point.y.mul(cx).sub(point.z.mul(sx)), z1 = point.y.mul(sx).add(point.z.mul(cx));
  return TSL.vec3(point.x.mul(cz).sub(y1.mul(sz)), point.x.mul(sz).add(y1.mul(cz)), z1);
}
